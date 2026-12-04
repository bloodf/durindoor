/**
 * Entra inference settings route and service (#1113). The route, service, config
 * parser and dashboard guard are real; persistence and credential primitives are
 * inert mocks.
 * The security-critical settings guard is real as well; `next/headers`
 * cookies() mirrors the cookie of the request under test.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSettings: vi.fn(),
  updateSettings: vi.fn(),
  getApiKeyById: vi.fn(),
  validateApiKey: vi.fn(),
  getApiKeyByKey: vi.fn(),
  verifyDashboardAuthToken: vi.fn(),
  hasTrustedPeerHeaders: vi.fn(),
  cookie: undefined,
}));

vi.mock("@/lib/db/repos/settingsRepo.js", () => ({ getSettings: mocks.getSettings, updateSettings: mocks.updateSettings }));
vi.mock("@/lib/db/repos/apiKeysRepo.js", () => ({ getApiKeyById: mocks.getApiKeyById }));
vi.mock("@/lib/localDb", () => ({
  getSettings: mocks.getSettings,
  validateApiKey: mocks.validateApiKey,
  validateGatewayKey: vi.fn(async () => false),
  getApiKeyByKey: mocks.getApiKeyByKey,
}));
vi.mock("@/shared/utils/machineId", () => ({ getConsistentMachineId: vi.fn(async () => "cli-proof") }));
vi.mock("@/lib/auth/dashboardSession", () => ({ verifyDashboardAuthToken: mocks.verifyDashboardAuthToken }));
vi.mock("@/lib/auth/trustedPeer", () => ({ hasTrustedPeerHeaders: mocks.hasTrustedPeerHeaders }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name) => (name === "auth_token" && mocks.cookie ? { value: mocks.cookie } : undefined) }),
}));

const { GET, PUT } = await import("../../src/app/api/auth/entra-settings/route.js");
const { getEntraSettings } = await import("../../src/lib/entra/settings.js");
const { parseEntraConfig } = await import("../../src/lib/entra/config.js");

const TENANT = "11111111-1111-4111-8111-111111111111";
const CLIENT = "22222222-2222-4222-8222-222222222222";
const GROUP = "33333333-3333-4333-8333-333333333333";
const ORIGIN = "https://gateway.example";
const SESSION = { host: "gateway.example", origin: ORIGIN, session: true };
const SECRET = "sk-template-secret-value";

const config = (extra = {}) => ({
  enabled: true,
  tenantId: TENANT,
  audience: "44444444-4444-4444-8444-444444444444",
  requiredScope: "access_as_user",
  allowedClientIds: [CLIENT],
  groupMappings: [{ groupId: GROUP, apiKeyId: "template-1" }],
  ...extra,
});
const template = (extra = {}) => ({ id: "template-1", key: SECRET, isActive: true, isAdmin: false, expiresAt: null, ...extra });

let store;

function request(method, { session = false, body, raw, ...headers } = {}) {
  const url = "http://localhost/api/auth/entra-settings";
  const payload = raw ?? (body === undefined ? undefined : JSON.stringify(body));
  const result = new Request(url, {
    method,
    headers: { ...(method === "PUT" ? { "content-type": "application/json" } : {}), ...headers },
    body: payload,
  });
  Object.defineProperty(result, "nextUrl", { value: new URL(url) });
  Object.defineProperty(result, "cookies", { value: { get: () => (session ? { value: "session-cookie" } : undefined) } });
  mocks.cookie = session ? "session-cookie" : undefined;
  return result;
}
const put = (body, headers = SESSION) => PUT(request("PUT", { ...headers, body }));
const get = (headers = SESSION) => GET(request("GET", headers));

beforeEach(() => {
  vi.resetAllMocks();
  store = { requireLogin: true, password: "stored-hash", oidcClientSecret: "oidc-secret" };
  mocks.getSettings.mockImplementation(async () => structuredClone(store));
  mocks.updateSettings.mockImplementation(async (patch) => Object.assign(store, structuredClone(patch)));
  mocks.getApiKeyById.mockImplementation(async () => template());
  mocks.validateApiKey.mockImplementation(async (key) => key === "admin-key");
  mocks.getApiKeyByKey.mockImplementation(async () => ({ isAdmin: true }));
  mocks.verifyDashboardAuthToken.mockImplementation(async (token) => token === "session-cookie");
  mocks.hasTrustedPeerHeaders.mockReturnValue(false);
});

describe.each([
  ["GET", (headers) => get(headers)],
  ["PUT", (headers) => put(config(), headers)],
])("%s /api/auth/entra-settings gates", (method, call) => {
  it.each([
    ["an anonymous remote caller", { host: "gateway.example", origin: ORIGIN }, 401],
    ["an admin-scoped API key", { host: "gateway.example", origin: ORIGIN, authorization: "Bearer admin-key" }, 401],
    ["a foreign Origin with a session", { ...SESSION, origin: "https://login.gateway.example" }, 403],
  ])("denies %s even with requireLogin false", async (_name, headers, status) => {
    for (const requireLogin of [true, false]) {
      store.requireLogin = requireLogin;
      const response = await call(headers);
      expect(response.status).toBe(status);
      expect(response.headers.get("cache-control")).toBe("no-store");
    }
    expect(mocks.updateSettings).not.toHaveBeenCalled();
    expect(mocks.getApiKeyById).not.toHaveBeenCalled();
  });

  it("denies a local open dashboard reached through a foreign Host or Origin", async () => {
    store.requireLogin = false;
    mocks.hasTrustedPeerHeaders.mockReturnValue(true);
    const local = { "x-9r-real-ip": "127.0.0.1" };
    expect((await call({ ...local, host: "localhost:20128", origin: "https://evil.example" })).status).toBe(403);
    expect((await call({ ...local, host: "evil.example", origin: "http://evil.example" })).status).toBe(401);
    expect(mocks.updateSettings).not.toHaveBeenCalled();
  });

  it("admits a same-origin session and the CLI token", async () => {
    expect((await call(SESSION)).status).toBe(200);
    expect((await call({ host: "gateway.example", "x-9r-cli-token": "cli-proof" })).status).toBe(200);
  });

  it("applies the established loopback operator policy only when login is disabled", async () => {
    mocks.hasTrustedPeerHeaders.mockReturnValue(true);
    const local = { "x-9r-real-ip": "127.0.0.1", host: "localhost:20128", origin: "http://localhost:20128" };
    expect((await call(local)).status).toBe(401);
    store.requireLogin = false;
    // requireLogin false alone no longer admits: a credential-free loopback
    // caller is refused, and the loopback operator still needs a session.
    expect((await call({ ...local })).status).toBe(401);
    expect(mocks.updateSettings).not.toHaveBeenCalled();
    local.session = true;
    expect((await call(local)).status).toBe(200);
  });
});

describe("Origin presence", () => {
  it("allows a same-origin GET without Origin but refuses a write without one", async () => {
    const headers = { host: "gateway.example", session: true };
    expect((await get(headers)).status).toBe(200);
    expect((await put(config(), headers)).status).toBe(403);
    expect(mocks.updateSettings).not.toHaveBeenCalled();
  });
});

describe("reading", () => {
  it("is off by default and exposes no other setting", async () => {
    const response = await get();
    await expect(response.json()).resolves.toEqual({ enabled: false });
    expect(parseEntraConfig(await getEntraSettings())).toEqual({ state: "disabled" });
  });

  it("does not echo or launder a damaged stored value", async () => {
    store.entraInference = { ...config(), clientSecret: "leaked-secret" };
    const body = await (await get()).json();
    expect(body).toEqual({ enabled: true, configurationInvalid: true });
    expect(parseEntraConfig(body).state).toBe("invalid");

    store.entraInference = "garbage";
    expect(parseEntraConfig(await getEntraSettings()).state).toBe("invalid");
  });

  it("sanitizes a storage failure", async () => {
    mocks.getSettings.mockRejectedValue(new Error("private database detail"));
    const response = await get({ host: "gateway.example", "x-9r-cli-token": "cli-proof" });
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({ error: "Entra settings unavailable" });
  });
});

describe("writing", () => {
  it("stores only the entraInference key and never a template secret", async () => {
    const response = await put(config());
    expect(response.status).toBe(200);
    const text = await response.text();
    expect(JSON.parse(text)).toEqual(config());
    expect(text).not.toContain(SECRET);
    expect(mocks.updateSettings.mock.calls).toEqual([[{ entraInference: config() }]]);
    expect(JSON.stringify(store.entraInference)).not.toContain(SECRET);
    expect(store.password).toBe("stored-hash");
    expect(store.oidcClientSecret).toBe("oidc-secret");
    await expect((await get()).json()).resolves.toEqual(config());
    expect(parseEntraConfig(await getEntraSettings()).state).toBe("enabled");
  });

  it.each([
    ["a non-object", [config()], "enabled"],
    ["a missing enabled flag", { tenantId: TENANT }, "enabled"],
    ["an unknown field", config({ clientSecret: "do-not-echo" }), "configuration"],
    ["an enabled config without a tenant", config({ tenantId: undefined }), "tenantId"],
    ["a disabled config with a bad tenant", { enabled: false, tenantId: "do-not-echo" }, "tenantId"],
    ["a scope list", config({ requiredScope: "a b" }), "requiredScope"],
    ["an oversized audience", config({ audience: "a".repeat(2049) }), "audience"],
    ["no mappings", config({ groupMappings: [] }), "groupMappings"],
    ["an extra mapping field", config({ groupMappings: [{ groupId: GROUP, apiKeyId: "template-1", key: "do-not-echo" }] }), "groupMappings"],
    ["an empty client allowlist", config({ allowedClientIds: [] }), "allowedClientIds"],
  ])("rejects %s", async (_name, body, field) => {
    const response = await put(body);
    expect(response.status).toBe(400);
    const text = await response.text();
    expect(JSON.parse(text).fields).toContain(field);
    expect(text).not.toContain("do-not-echo");
    expect(mocks.updateSettings).not.toHaveBeenCalled();
  });

  it.each([
    ["missing", null],
    ["a different row", template({ id: "other" })],
    ["inactive", template({ isActive: false })],
    ["admin", template({ isAdmin: true })],
    ["expired", template({ expiresAt: "2000-01-01T00:00:00.000Z" })],
    ["malformed in expiry", template({ expiresAt: "someday" })],
    ["an Entra per-person key", template({ key: "entra:55555555" })],
  ])("rejects a template that is %s", async (_name, row) => {
    mocks.getApiKeyById.mockResolvedValue(row);
    const response = await put(config());
    expect(response.status).toBe(400);
    const text = await response.text();
    expect(JSON.parse(text).fields).toEqual(["groupMappings"]);
    expect(text).not.toContain(SECRET);
    expect(mocks.updateSettings).not.toHaveBeenCalled();
  });

  it("can switch off after revocation but cannot add or re-enable a revoked template", async () => {
    store.entraInference = config();
    mocks.getApiKeyById.mockResolvedValue(template({ isActive: false }));

    expect((await put(config({ enabled: false }))).status).toBe(200);
    expect(store.entraInference.enabled).toBe(false);
    expect((await put(config())).status).toBe(400);
    const changed = config({ enabled: false, groupMappings: [{ groupId: GROUP, apiKeyId: "template-2" }] });
    expect((await put(changed)).status).toBe(400);
    expect((await put({ enabled: false })).status).toBe(200);
    expect(store.entraInference).toEqual({ enabled: false });
  });

  it("bounds and type-checks the request body", async () => {
    const cases = [
      [{ ...SESSION, raw: "{}", "content-type": "text/plain" }, 415],
      [{ ...SESSION, raw: "{not json" }, 400],
      [{ ...SESSION, raw: JSON.stringify({ enabled: false, audience: "a".repeat(70_000) }) }, 413],
    ];
    for (const [options, status] of cases) {
      expect((await PUT(request("PUT", options))).status).toBe(status);
    }
    expect(mocks.updateSettings).not.toHaveBeenCalled();
  });
});
