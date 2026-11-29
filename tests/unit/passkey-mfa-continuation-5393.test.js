import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SignJWT } from "jose";

const state = vi.hoisted(() => ({ settings: {}, jar: new Map(), admitted: true, onConsume: null, onAdmission: null, syncEpoch: null }));
vi.mock("next/headers", () => ({ cookies: async () => ({
  get: (key) => state.jar.has(key) ? { value: state.jar.get(key) } : undefined,
  set: (key, value) => state.jar.set(key, value), delete: (key) => state.jar.delete(key),
}) }));
vi.mock("@/lib/localDb", () => ({
  getSettings: async () => ({ ...state.settings }),
  getSettingsSync: () => ({ ...state.settings, passwordSessionEpoch: state.syncEpoch ?? state.settings.passwordSessionEpoch }),
  updateSettings: async (patch) => {
    Object.assign(state.settings, typeof patch === "function" ? patch(state.settings) : patch);
    state.onConsume?.();
  },
}));
vi.mock("@/lib/db/repos/settingsRepo.js", () => ({
  consumeBackupCodeAtomic: async (code) => {
    const matched = code === "ABCDE-FGHIJ" && state.settings.mfaBackupCodes.length > 0;
    if (matched) { state.settings.mfaBackupCodes = []; state.onConsume?.(); }
    return { matched, backupCodesRemaining: state.settings.mfaBackupCodes.length };
  },
}));
vi.mock("@/lib/db/repos/passkeysRepo", () => ({
  countPasskeys: async () => 1, countRemotePasskeys: async () => 1,
  passkeySessionAllows: async ({ passkeyId }) => {
    state.onAdmission?.();
    return { allowed: state.admitted && passkeyId === "Y3JlZA" };
  },
}));
vi.mock("@/dashboardGuard", () => ({ isLocalRequest: () => false }));
vi.mock("@/lib/auth/oidc", () => ({ isPasswordLoginAllowed: (settings) => settings.authMode !== "sso" }));

import { POST } from "../../src/app/api/auth/mfa/verify/route.js";
import {
  createMfaPendingToken, getMfaPendingSession, getDashboardAuthSession,
  __resetJwtSecretForTests,
} from "../../src/lib/auth/dashboardSession.js";
import { generateTotpSecret, generateTotpCode, totpCounter } from "../../src/lib/auth/totp.js";
import { recordSuccess, recordFail } from "../../src/lib/auth/loginLimiter.js";

const identity = { passkey: true, passkeyId: "Y3JlZA", passkeyName: "Synthetic key", passwordSessionEpoch: "epoch" };
const request = (code, origin = "https://admin.example") => new Request("https://admin.example/api/auth/mfa/verify", {
  method: "POST", headers: { origin, host: "admin.example" }, body: JSON.stringify({ code, passkeyId: "attacker", oidc: true }),
});
const code = () => generateTotpCode(state.settings.mfaSecret, totpCounter());
async function pending(claims = identity) { state.jar.set("mfa_pending", await createMfaPendingToken(claims)); }
async function denied(response, status) {
  expect(response.status).toBe(status);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(state.jar.has("auth_token")).toBe(false);
  await expect(getDashboardAuthSession(state.jar.get("auth_token"))).resolves.toBeNull();
}

beforeEach(() => {
  vi.stubEnv("JWT_SECRET", "synthetic-passkey-mfa-test-secret");
  vi.stubEnv("BASE_URL", "https://admin.example");
  vi.stubEnv("PASSKEY_MODE_OVERRIDE", "");
  __resetJwtSecretForTests(); recordSuccess("unknown"); state.jar.clear();
  state.settings = { passwordSessionEpoch: "epoch", passkeyMode: "on", authMode: "password",
    mfaEnabled: true, mfaSecret: generateTotpSecret(), mfaLastTotpCounter: -1, mfaBackupCodes: ["synthetic-hash"] };
  state.admitted = true; state.onConsume = null; state.onAdmission = null; state.syncEpoch = null;
});
afterEach(() => { vi.unstubAllEnvs(); __resetJwtSecretForTests(); recordSuccess("unknown"); });

describe("verified passkey pending MFA upgrade", () => {
  it("keeps the verified identity and epoch, omits pending scope and ignores body claims", async () => {
    await pending({ ...identity, oidc: true, mfa: "forged", arbitrary: "discard" });
    await expect(getDashboardAuthSession(state.jar.get("mfa_pending"))).resolves.toBeNull();
    expect((await POST(request(code()))).status).toBe(200);
    const session = await getDashboardAuthSession(state.jar.get("auth_token"));
    expect(session).toMatchObject({ ...identity, authenticated: true, mfa: "totp" });
    for (const key of ["scope", "oidc", "arbitrary"]) expect(session).not.toHaveProperty(key);
    expect(state.jar.has("mfa_pending")).toBe(false);
    state.admitted = false;
    await expect(getDashboardAuthSession(state.jar.get("auth_token"))).resolves.toBeNull();
  });

  it.each(["totp", "backup"])("preserves single-use %s consumption even with a replayed pending cookie", async (method) => {
    await pending(); const token = state.jar.get("mfa_pending");
    const factor = method === "totp" ? code() : "ABCDE-FGHIJ";
    expect((await POST(request(factor))).status).toBe(200);
    expect(await getDashboardAuthSession(state.jar.get("auth_token"))).toMatchObject({ ...identity, mfa: method });
    state.jar.delete("auth_token"); state.jar.set("mfa_pending", token);
    await denied(await POST(request(factor)), 401);
  });

  it.each(["epoch", "revoked", "missing-id"])("rejects %s pending claims", async (failure) => {
    await pending(failure === "missing-id" ? { ...identity, passkeyId: undefined } : identity);
    if (failure === "epoch") state.settings.passwordSessionEpoch = "new-epoch";
    if (failure === "revoked") state.admitted = false;
    await denied(await POST(request(code())), 401);
  });

  it.each(["off", "override", "sso", "tunnel"])("rejects current %s policy", async (policy) => {
    await pending();
    if (policy === "off") state.settings.passkeyMode = "off";
    if (policy === "override") vi.stubEnv("PASSKEY_MODE_OVERRIDE", "off");
    if (policy === "sso") state.settings.authMode = "sso";
    if (policy === "tunnel") state.settings.tunnelUrl = "https://admin.example";
    await denied(await POST(request(code())), 403);
  });

  it.each(["epoch", "revoked", "off", "sso", "tunnel"])("fails closed when %s changes during factor consumption", async (change) => {
    await pending();
    state.onConsume = () => {
      if (change === "epoch") state.settings.passwordSessionEpoch = "new-epoch";
      if (change === "revoked") state.admitted = false;
      if (change === "off") state.settings.passkeyMode = "off";
      if (change === "sso") state.settings.authMode = "sso";
      if (change === "tunnel") state.settings.tailscaleUrl = "https://admin.example";
    };
    await denied(await POST(request(code())), 409);
    expect(state.jar.has("mfa_pending")).toBe(false);
  });

  it("keeps the final synchronous epoch fence", async () => {
    await pending(); state.syncEpoch = "rotated-at-cookie-write";
    await denied(await POST(request(code())), 409);
  });

  it("fails closed on an admission backend error", async () => {
    await pending(); state.onAdmission = () => { throw new Error("synthetic backend unavailable"); };
    await denied(await POST(request(code())), 401);
  });

  it("fails closed on an admission backend error after consuming the factor", async () => {
    await pending();
    state.onConsume = () => { state.onAdmission = () => { throw new Error("synthetic backend unavailable"); }; };
    await denied(await POST(request(code())), 409);
  });

  it("reads current policy after rechecking pending admission", async () => {
    await pending(); let admissions = 0;
    state.onAdmission = () => { if (++admissions === 2) state.settings.authMode = "sso"; };
    await denied(await POST(request(code())), 409);
  });

  it("rejects malformed, tampered and expired pending tokens", async () => {
    for (const token of ["invalid", `${await createMfaPendingToken(identity)}tampered`,
      await new SignJWT({ ...identity, scope: "mfa_pending" }).setProtectedHeader({ alg: "HS256" })
        .setExpirationTime(1).sign(new TextEncoder().encode(process.env.JWT_SECRET))]) {
      state.jar.set("mfa_pending", token);
      await denied(await POST(request(code())), 401);
    }
  });

  it("retains origin, invalid-factor and limiter rejection", async () => {
    await pending();
    await denied(await POST(request(code(), "https://attacker.example")), 403);
    await denied(await POST(request("bad-code")), 401);
    for (let index = 0; index < 5; index++) recordFail("unknown");
    await denied(await POST(request(code())), 429);
  });

  it.each([{}, { oidc: true }])("keeps the existing non-passkey upgrade for %j", async (claims) => {
    await pending(claims);
    expect((await POST(request(code()))).status).toBe(200);
    const session = await getDashboardAuthSession(state.jar.get("auth_token"));
    expect(session).toMatchObject({ authenticated: true, mfa: "totp", passwordSessionEpoch: "epoch" });
    expect(session).not.toHaveProperty("passkey");
  });
});
