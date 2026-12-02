// Issue #2807: a login body without a usable string password is a failed attempt.
// bcrypt.compare rejects non-strings, which previously produced a 500 that only
// released the limiter reservation and never counted toward the lockout.
// The limiter, origin checks, and bcrypt are real; settings, cookies, sessions,
// passkey state, and network are inert.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import bcrypt from "bcryptjs";

const mocks = vi.hoisted(() => ({
  getSettings: vi.fn(),
  compare: vi.fn(),
  cookies: vi.fn(),
  setDashboardAuthCookie: vi.fn(),
  setMfaPendingCookie: vi.fn(),
  isUsingDefaultPassword: vi.fn(),
  isMfaEnabled: vi.fn(),
  issuePasswordChangeProof: vi.fn(),
  isPasswordLoginAllowed: vi.fn(),
  loginState: vi.fn(),
  isLocalRequest: vi.fn(),
  recordFail: vi.fn(),
  recordSuccess: vi.fn(),
  releaseReservation: vi.fn(),
}));

vi.mock("next/server", () => ({
  NextResponse: { json: (body, init = {}) => ({ body, status: init.status || 200, headers: init.headers || {} }) },
}));
vi.mock("next/headers", () => ({ cookies: mocks.cookies }));
vi.mock("@/lib/localDb", () => ({ getSettings: mocks.getSettings }));
vi.mock("bcryptjs", async (importOriginal) => {
  const real = (await importOriginal()).default;
  mocks.compare.mockImplementation((...args) => real.compare(...args));
  return { default: { ...real, compare: mocks.compare } };
});
vi.mock("@/lib/auth/dashboardSession", () => ({
  isUsingDefaultPassword: mocks.isUsingDefaultPassword,
  setDashboardAuthCookie: mocks.setDashboardAuthCookie,
  setMfaPendingCookie: mocks.setMfaPendingCookie,
}));
vi.mock("@/lib/auth/mfa", () => ({ isMfaEnabled: mocks.isMfaEnabled }));
vi.mock("@/lib/auth/passwordChangeProof", () => ({ issuePasswordChangeProof: mocks.issuePasswordChangeProof }));
vi.mock("@/lib/auth/oidc", () => ({ isPasswordLoginAllowed: mocks.isPasswordLoginAllowed }));
vi.mock("../../src/app/api/auth/passkey/service", () => ({ loginState: mocks.loginState }));
vi.mock("@/dashboardGuard", () => ({ isLocalRequest: mocks.isLocalRequest }));
vi.mock("@/lib/auth/loginLimiter", async (importOriginal) => {
  const real = await importOriginal();
  mocks.recordFail.mockImplementation(real.recordFail);
  mocks.recordSuccess.mockImplementation(real.recordSuccess);
  mocks.releaseReservation.mockImplementation(real.releaseReservation);
  return {
    ...real,
    recordFail: mocks.recordFail,
    recordSuccess: mocks.recordSuccess,
    releaseReservation: mocks.releaseReservation,
  };
});

const { POST } = await import("../../src/app/api/auth/login/route.js");
const { resetLoginLimiter, getTrackedIpCount } = await import("../../src/lib/auth/loginLimiter.js");

const PASSWORD = "synthetic-password-2807";
const STORED_HASH = bcrypt.hashSync(PASSWORD, 4);

const UNUSABLE_BODIES = [
  ["a missing password", "{}"],
  ["a null password", '{"password":null}'],
  ["a number password", '{"password":123456}'],
  ["an object password", '{"password":{"value":"123456"}}'],
  ["an array password", '{"password":["123456"]}'],
  ["a boolean password", '{"password":true}'],
  ["a null body", "null"],
  ["a string body", '"123456"'],
];

const PASSWORD_SOURCES = [
  ["a stored hash", { password: STORED_HASH }],
  ["the initial password", {}],
];

function send(body, { host = "localhost:20128", origin = `http://${host}` } = {}) {
  return POST(new Request(`http://${host}/api/auth/login`, { method: "POST", headers: { host, origin }, body }));
}

const sendPassword = (password, options) => send(JSON.stringify({ password }), options);

function expectNoSessionOrProof() {
  expect(mocks.cookies).not.toHaveBeenCalled();
  expect(mocks.setDashboardAuthCookie).not.toHaveBeenCalled();
  expect(mocks.setMfaPendingCookie).not.toHaveBeenCalled();
  expect(mocks.issuePasswordChangeProof).not.toHaveBeenCalled();
  expect(mocks.recordSuccess).not.toHaveBeenCalled();
}

describe("POST /api/auth/login password shape (#2807)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetLoginLimiter();
    vi.stubEnv("INITIAL_PASSWORD", PASSWORD);
    vi.stubEnv("BASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_BASE_URL", "");
    vi.stubGlobal("fetch", vi.fn(() => { throw new Error("network is trapped"); }));
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.getSettings.mockResolvedValue({ password: STORED_HASH });
    mocks.cookies.mockResolvedValue({ set: vi.fn() });
    mocks.isPasswordLoginAllowed.mockReturnValue(true);
    mocks.loginState.mockResolvedValue({ passwordLoginAllowed: true });
    mocks.isUsingDefaultPassword.mockResolvedValue(false);
    mocks.isMfaEnabled.mockReturnValue(false);
    mocks.isLocalRequest.mockReturnValue(true);
    mocks.issuePasswordChangeProof.mockReturnValue("synthetic-proof");
  });

  afterEach(() => {
    expect(globalThis.fetch).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  describe.each(PASSWORD_SOURCES)("checked against %s", (_source, settings) => {
    beforeEach(() => mocks.getSettings.mockResolvedValue(settings));

    it.each(UNUSABLE_BODIES)("counts %s once as a wrong password", async (_shape, body) => {
      const response = await send(body);

      expect(response.status).toBe(401);
      expect(response.body).toEqual({ error: "Invalid password. 4 attempt(s) left before lockout.", remainingBeforeLock: 4 });
      expect(mocks.recordFail).toHaveBeenCalledTimes(1);
      expect(mocks.releaseReservation).not.toHaveBeenCalled();
      expect(mocks.compare).not.toHaveBeenCalled();
      expectNoSessionOrProof();
    });
  });

  it("shares one lockout budget between malformed and wrong passwords", async () => {
    for (const [index, password] of [undefined, null, 1, "wrong"].entries()) {
      const response = await sendPassword(password);
      expect(response.status).toBe(401);
      expect(response.body.remainingBeforeLock).toBe(4 - index);
    }

    const locking = await sendPassword([]);
    expect(locking.status).toBe(429);
    expect(locking.headers["Retry-After"]).toBe("30");

    // A locked bucket rejects even the right password before reading settings.
    mocks.getSettings.mockClear();
    expect((await sendPassword(PASSWORD)).status).toBe(429);
    expect(mocks.getSettings).not.toHaveBeenCalled();
    expect(mocks.recordFail).toHaveBeenCalledTimes(5);
    expectNoSessionOrProof();
  });

  it.each(PASSWORD_SOURCES)("still signs in with the right password against %s", async (_source, settings) => {
    mocks.getSettings.mockResolvedValue(settings);

    const response = await sendPassword(PASSWORD);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ success: true, mustChangePassword: false });
    expect(response.headers).toEqual({ "Cache-Control": "no-store" });
    expect(mocks.setDashboardAuthCookie).toHaveBeenCalledTimes(1);
    expect(mocks.recordSuccess).toHaveBeenCalledTimes(1);
    expect(mocks.recordFail).not.toHaveBeenCalled();
    expect(getTrackedIpCount()).toBe(0);
  });

  it("still binds the MFA pending proof to the password session epoch", async () => {
    mocks.getSettings.mockResolvedValue({ password: STORED_HASH, passwordSessionEpoch: "epoch-2807" });
    mocks.isMfaEnabled.mockReturnValue(true);

    const response = await sendPassword(PASSWORD);

    expect(response.body).toEqual({ success: false, mfaRequired: true, mustChangePassword: false });
    expect(mocks.setMfaPendingCookie).toHaveBeenCalledWith(expect.anything(), expect.anything(), { passwordSessionEpoch: "epoch-2807" });
    expect(mocks.setDashboardAuthCookie).not.toHaveBeenCalled();
  });

  it("still issues a default-password change proof without a session", async () => {
    mocks.getSettings.mockResolvedValue({});
    mocks.isUsingDefaultPassword.mockResolvedValue(true);

    const response = await sendPassword(PASSWORD);

    expect(response.status).toBe(403);
    expect(response.body).toEqual({ success: true, mustChangePassword: true, requiresPasswordChange: true, proof: "synthetic-proof" });
    expect(mocks.issuePasswordChangeProof).toHaveBeenCalledWith("unknown", "initial");
    expect(mocks.setDashboardAuthCookie).not.toHaveBeenCalled();
  });

  it("rejects a cross-origin malformed login before reserving or counting it", async () => {
    const response = await sendPassword(null, { origin: "https://evil.invalid" });

    expect(response.status).toBe(403);
    expect(mocks.getSettings).not.toHaveBeenCalled();
    expect(mocks.recordFail).not.toHaveBeenCalled();
    expect(getTrackedIpCount()).toBe(0);
    expectNoSessionOrProof();
  });

  it("keeps the disabled-tunnel refusal ahead of the password shape", async () => {
    mocks.getSettings.mockResolvedValue({ password: STORED_HASH, tunnelUrl: "https://tunnel.invalid" });

    const response = await sendPassword(null, { host: "tunnel.invalid" });

    expect(response.status).toBe(403);
    expect(response.body).toEqual({ error: "Dashboard access via tunnel is disabled" });
    expect(mocks.recordFail).not.toHaveBeenCalled();
    expect(getTrackedIpCount()).toBe(0);
    expectNoSessionOrProof();
  });

  it.each([
    ["the auth mode", () => mocks.isPasswordLoginAllowed.mockReturnValue(false)],
    ["the passkey policy", () => mocks.loginState.mockResolvedValue({ passwordLoginAllowed: false })],
  ])("keeps password login disabled by %s ahead of the password shape", async (_reason, disable) => {
    disable();

    const response = await sendPassword(null);

    expect(response.status).toBe(403);
    expect(response.body).toEqual({ error: "Password login is disabled. Use OIDC sign in." });
    expect(mocks.recordFail).not.toHaveBeenCalled();
    expect(getTrackedIpCount()).toBe(0);
    expectNoSessionOrProof();
  });

  it("leaves malformed JSON as an uncounted failure that releases its reservation", async () => {
    const response = await send("{not json");

    expect(response.status).toBe(500);
    expect(response.body).toEqual({ error: "Login failed" });
    expect(mocks.recordFail).not.toHaveBeenCalled();
    expect(mocks.releaseReservation).toHaveBeenCalledTimes(1);
    expect(getTrackedIpCount()).toBe(0);
    expectNoSessionOrProof();
  });
});
