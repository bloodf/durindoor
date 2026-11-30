import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SignJWT } from "jose";

const state = vi.hoisted(() => ({ settings: {}, jar: new Map(), onFactor: null, onCompare: null, onCookies: null, syncEpoch: null }));
vi.mock("next/headers", () => ({ cookies: async () => (state.onCookies?.(), {
  get: (key) => state.jar.has(key) ? { value: state.jar.get(key) } : undefined,
  set: (key, value) => state.jar.set(key, value), delete: (key) => state.jar.delete(key),
}) }));
vi.mock("@/lib/localDb", () => ({
  getSettings: async () => ({ ...state.settings }),
  getSettingsSync: () => ({ ...state.settings, passwordSessionEpoch: state.syncEpoch ?? state.settings.passwordSessionEpoch }),
}));
vi.mock("bcryptjs", () => ({ default: { compare: async (password) => { if (password === "password") state.onCompare?.(); return password === "password"; } } }));
vi.mock("@/lib/auth/mfa", () => ({
  isMfaEnabled: () => true,
  verifySecondFactor: async () => { state.onFactor?.(); return { ok: true, method: "totp" }; },
}));
vi.mock("@/lib/auth/oidc", () => ({ isPasswordLoginAllowed: () => true }));
vi.mock("@/dashboardGuard", () => ({ isLocalRequest: () => false }));
vi.mock("../../src/app/api/auth/passkey/service", () => ({
  loginState: async () => ({ passwordLoginAllowed: true, passkeyLoginAllowed: true }), tunnelBlocked: () => false,
}));
import { POST as login } from "../../src/app/api/auth/login/route.js";
import { POST as verify } from "../../src/app/api/auth/mfa/verify/route.js";
import { getMfaPendingSession, getDashboardAuthSession, __resetJwtSecretForTests } from "../../src/lib/auth/dashboardSession.js";
import { recordSuccess } from "../../src/lib/auth/loginLimiter.js";

const request = (path, body) => new Request(`https://admin.example/api/auth/${path}`, {
  method: "POST", headers: { origin: "https://admin.example", host: "admin.example" }, body: JSON.stringify(body),
});
const first = () => login(request("login", { password: "password" }));
const second = () => verify(request("mfa/verify", { code: "123456" }));
beforeEach(() => {
  vi.stubEnv("JWT_SECRET", "synthetic-password-mfa-secret");
  vi.stubEnv("BASE_URL", "https://admin.example");
  __resetJwtSecretForTests(); recordSuccess("unknown"); state.jar.clear();
  state.settings = { password: "synthetic-hash", passwordSessionEpoch: "epoch", mfaEnabled: true, mfaSecret: "synthetic" };
  state.onFactor = null; state.onCompare = null; state.onCookies = null; state.syncEpoch = null;
});
afterEach(() => { vi.unstubAllEnvs(); __resetJwtSecretForTests(); recordSuccess("unknown"); });

it("binds the pending token and successful session to the verified password epoch", async () => {
  expect((await first()).status).toBe(200);
  expect(await getMfaPendingSession(state.jar.get("mfa_pending"))).toMatchObject({ passwordSessionEpoch: "epoch" });
  expect(await getDashboardAuthSession(state.jar.get("mfa_pending"))).toBeNull();
  expect((await second()).status).toBe(200);
  expect(await getDashboardAuthSession(state.jar.get("auth_token"))).toMatchObject({ passwordSessionEpoch: "epoch", mfa: "totp" });
});
it("rejects a pending token after a password change even with a valid factor", async () => {
  await first(); state.settings.passwordSessionEpoch = "rotated";
  expect((await second()).status).toBe(401);
  expect(state.jar.has("auth_token")).toBe(false);
});
it("rejects rotation during factor verification", async () => {
  await first(); state.onFactor = () => { state.settings.passwordSessionEpoch = "rotated"; };
  expect((await second()).status).toBe(409);
  expect(state.jar.has("auth_token")).toBe(false);
  expect(state.jar.has("mfa_pending")).toBe(false);
});
it("guards pending and session cookie publication against epoch rotation", async () => {
  state.syncEpoch = "rotated";
  expect((await first()).status).toBe(409);
  expect(state.jar.has("mfa_pending")).toBe(false);
  state.syncEpoch = null; await first(); state.syncEpoch = "rotated";
  expect((await second()).status).toBe(409);
  expect(state.jar.has("auth_token")).toBe(false);
});
it("rejects a previously signed pending token with no epoch", async () => {
  const token = await new SignJWT({ scope: "mfa_pending" }).setProtectedHeader({ alg: "HS256" })
    .setExpirationTime("5m").sign(new TextEncoder().encode(process.env.JWT_SECRET));
  state.jar.set("mfa_pending", token);
  expect(await getMfaPendingSession(token)).toBeNull();
  expect((await second()).status).toBe(401);
  expect(state.jar.has("auth_token")).toBe(false);
});

it("does not recapture a new epoch after the password check yields", async () => {
  state.onCompare = () => { state.settings.passwordSessionEpoch = "rotated"; };
  expect((await first()).status).toBe(409);
  expect(state.jar.has("mfa_pending")).toBe(false);
});
it("rejects epoch rotation while obtaining the pending cookie store", async () => {
  state.onCookies = () => { state.settings.passwordSessionEpoch = "rotated"; };
  expect((await first()).status).toBe(409);
  expect(state.jar.has("mfa_pending")).toBe(false);
});
