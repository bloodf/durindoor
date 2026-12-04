// Entra ID inference gateway admission (#1113) and the operator re-provision
// route. Real: clientApiKeys, entraAuth, settings service and parser, token
// verifier (with locally signed RS256 tokens), principal repository, apiKeys
// repository, usage-limit lookup, billing-epoch capture, batch identity,
// dashboard guard and the security-critical settings guard. Inert mocks: an
// in-memory better-sqlite3 database behind the real NUL bind sanitizer, the
// settings row, the JWKS transport, the machine id, the dashboard session
// verifier, the trusted-peer header check and next/headers cookies. No
// network, files, listeners or real credentials.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Database from "better-sqlite3";
import { exportJWK, generateKeyPair, SignJWT } from "jose";

const state = vi.hoisted(() => ({ db: null, fail: false, failOn: null, settingsFail: false, settings: {}, cookie: undefined }));
const mocks = vi.hoisted(() => ({ guard: vi.fn(), proxy: vi.fn(), verifyDashboardAuthToken: vi.fn(), hasTrustedPeerHeaders: vi.fn() }));

vi.mock("@/lib/db/driver.js", async () => {
  const { withNullByteSafeParams } = await import("../../src/lib/db/helpers/nullBytes.js");
  const guard = (fn) => (...args) => {
    if (state.fail || state.failOn?.test(args[0])) throw new Error("disk I/O error at /secret/path sk-raw-value");
    return fn(...args);
  };
  return {
    getAdapter: async () => withNullByteSafeParams({
      driver: "better-sqlite3",
      all: guard((sql, params = []) => state.db.prepare(sql).all(...params)),
      get: guard((sql, params = []) => state.db.prepare(sql).get(...params)),
      run: guard((sql, params = []) => state.db.prepare(sql).run(...params)),
      exec: (sql) => state.db.exec(sql),
      transaction: (fn) => state.db.transaction(fn)(),
    }),
  };
});
vi.mock("@/lib/db/repos/settingsRepo.js", async (original) => ({
  ...(await original()),
  getSettings: async () => {
    if (state.fail || state.settingsFail) throw new Error("private settings detail");
    return structuredClone(state.settings);
  },
}));
vi.mock("open-sse/utils/outboundUrlGuard.js", () => ({ guardedProbeFetch: mocks.guard }));
vi.mock("open-sse/utils/proxyFetch.js", () => ({ proxyAwareFetch: mocks.proxy }));
vi.mock("@/lib/entra/verifyToken.js", async (original) => {
  const real = await original();
  return { ...real, verifyEntraAccessToken: vi.fn(real.verifyEntraAccessToken) };
});
vi.mock("@/shared/utils/machineId", () => ({ getConsistentMachineId: vi.fn(async () => "cli-proof") }));
vi.mock("@/lib/auth/dashboardSession", () => ({ verifyDashboardAuthToken: mocks.verifyDashboardAuthToken }));
vi.mock("@/lib/auth/trustedPeer", () => ({ hasTrustedPeerHeaders: mocks.hasTrustedPeerHeaders }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name) => (name === "auth_token" && state.cookie ? { value: state.cookie } : undefined) }),
}));

const { TABLES, buildCreateTableSql } = await import("../../src/lib/db/schema.js");
const migration041 = (await import("../../src/lib/db/migrations/041-entra-principals.js")).default;
const { resolveClientApiKey, evaluateApiKeyAuth, extractApiKeyCandidates } = await import("../../src/sse/services/auth/clientApiKeys.js");
const { isEntraTokenCandidate, isReservedEntraCredential, resolveEntraCredential } = await import("../../src/sse/services/entraAuth.js");
const { bindBatchRequestKey, getAdmittedRequestKeyId } = await import("../../src/sse/services/batchKeyIdentity.js");
const { getApiKeyByKey, getApiKeyUsageLimitStatus } = await import("../../src/lib/db/repos/apiKeysRepo.js");
const { verifyEntraAccessToken } = await import("../../src/lib/entra/verifyToken.js");
const { POST } = await import("../../src/app/api/auth/entra-settings/principals/route.js");

const NOW = Date.parse("2026-06-01T12:00:00.000Z");
const TENANT = "11111111-aaaa-4aaa-8aaa-111111111111";
const OTHER_TENANT = "99999999-aaaa-4aaa-8aaa-999999999999";
const OID = "22222222-bbbb-4bbb-8bbb-222222222222";
const CLIENT = "33333333-cccc-4ccc-8ccc-333333333333";
const GROUP = "aaaaaaaa-1111-4111-8111-111111111111";
const UNMAPPED = "cccccccc-3333-4333-8333-333333333333";
const AUDIENCE = "api://durindoor-inference";
const STATIC = "sk-static-template-secret";
const ADMIN = "sk-admin-secret";
const ORIGIN = "https://gateway.example";
const SHADOW_KEY = /^entra:[0-9a-f-]{36}$/;
const policy = { allowedModels: ["openai/gpt-a"], rpmLimit: 10, modelAccess: { mode: "allow", patterns: ["openai/*"] } };

const pair = await generateKeyPair("RS256", { extractable: true });
const jwk = { ...(await exportJWK(pair.publicKey)), kid: "key1", alg: "RS256", use: "sig" };

const entraConfig = (extra = {}) => ({
  enabled: true, tenantId: TENANT, audience: AUDIENCE, requiredScope: "Inference.Call",
  allowedClientIds: [CLIENT], groupMappings: [{ groupId: GROUP, apiKeyId: "tpl" }], ...extra,
});

function sign(claims = {}, key = pair.privateKey) {
  return new SignJWT({
    ver: "2.0", tid: TENANT, oid: OID, azp: CLIENT, groups: [GROUP, UNMAPPED], scp: "Inference.Call",
    iss: `https://login.microsoftonline.com/${TENANT}/v2.0`, aud: AUDIENCE,
    iat: NOW / 1000 - 30, nbf: NOW / 1000 - 30, exp: NOW / 1000 + 600, ...claims,
  }).setProtectedHeader({ alg: "RS256", kid: "key1" }).sign(key);
}

function inference(headers = {}, { query = "", signal } = {}) {
  return new Request(`http://localhost/v1/chat/completions${query}`, { method: "POST", headers, signal });
}
const bearer = (token) => ({ authorization: `Bearer ${token}` });
const resolve = (request, options = {}) => resolveClientApiKey(request, { now: NOW, ...options });

function insertKey(id, overrides = {}) {
  const row = {
    id, key: `sk-${id}-secret`, name: id, machineId: "machine", isActive: 1,
    allowedCombos: JSON.stringify(["fast"]), dailyLimitTokens: 100, policy: JSON.stringify(policy),
    expiresAt: "2027-01-01T00:00:00.000Z", isAdmin: 0, createdAt: "2026-01-01T00:00:00.000Z", ...overrides,
  };
  state.db.prepare(`INSERT INTO apiKeys(${Object.keys(row).join(", ")}) VALUES(${Object.keys(row).map(() => "?").join(", ")})`).run(...Object.values(row));
}
const bindingCount = () => state.db.prepare("SELECT COUNT(*) AS n FROM entraPrincipals").get().n;
const keyRow = (id) => state.db.prepare("SELECT * FROM apiKeys WHERE id = ?").get(id);
const setKey = (id, column, value) => state.db.prepare(`UPDATE apiKeys SET ${column} = ? WHERE id = ?`).run(value, id);
/** Every stored text value in the database, for "never persisted" checks. */
function databaseText() {
  const tables = state.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((t) => t.name);
  return tables.map((name) => JSON.stringify(state.db.prepare(`SELECT * FROM "${name}"`).all())).join("\n");
}

beforeEach(() => {
  vi.clearAllMocks();
  state.fail = false;
  state.failOn = null;
  state.settingsFail = false;
  state.cookie = undefined;
  state.settings = { requireLogin: true };
  state.db = new Database(":memory:");
  for (const name of ["providerConnections", "apiKeys", "apiKeyProviderConnections", "apiKeyUsageTotals", "usageHistory", "kv"]) {
    state.db.exec(buildCreateTableSql(name, TABLES[name]));
  }
  migration041.up({ driver: "better-sqlite3", exec: (sql) => state.db.exec(sql) });
  state.db.prepare("INSERT INTO kv(scope, key, value) VALUES('billing', 'epoch', ?)").run(JSON.stringify("epoch-1"));
  state.db.prepare("INSERT INTO providerConnections(id, provider, authType, data, createdAt, updatedAt) VALUES('conn-1', 'openai', 'apikey', '{}', 'now', 'now')").run();
  insertKey("tpl", { key: STATIC });
  state.db.prepare("INSERT INTO apiKeyProviderConnections(apiKeyId, connectionId) VALUES('tpl', 'conn-1')").run();
  insertKey("admin", { key: ADMIN, isAdmin: 1 });
  mocks.proxy.mockImplementation(async () => new Response(JSON.stringify({ keys: [jwk] })));
  mocks.guard.mockImplementation((url, init, _guard, fetcher) => fetcher(url, init));
  mocks.verifyDashboardAuthToken.mockImplementation(async (token) => token === "session-cookie");
  mocks.hasTrustedPeerHeaders.mockReturnValue(false);
});

afterEach(() => {
  state.db.close();
});

const DENIED = { apiKey: null, auth: { ok: false, reason: "invalid", stored: false, billingEpoch: "epoch-1" } };

describe("credential shape helpers", () => {
  it("recognises compact JWTs and the reserved sentinel, including the NUL alias", () => {
    expect(isEntraTokenCandidate("a.b.c")).toBe(true);
    expect(isEntraTokenCandidate(STATIC)).toBe(false);
    expect(isEntraTokenCandidate("a.b.")).toBe(false);
    expect(isReservedEntraCredential("entra:x")).toBe(true);
    expect(isReservedEntraCredential("ENTRA:x")).toBe(true);
    expect(isReservedEntraCredential("en\0tra:x")).toBe(true);
    expect(isReservedEntraCredential("sk-entra:x")).toBe(false);
  });
});

describe("Entra disabled (default)", () => {
  it("keeps the placeholder and static behavior for JWT-shaped values and never verifies", async () => {
    const token = await sign();
    expect(await resolve(inference(bearer(token)))).toEqual({
      apiKey: token, auth: { ok: true, reason: null, stored: false, billingEpoch: "epoch-1" },
    });
    expect((await resolve(inference(bearer(token)), { required: true })).auth).toMatchObject({ ok: false, reason: "invalid" });
    const admitted = await resolve(inference({ ...bearer(token), "x-api-key": STATIC }));
    expect(admitted.apiKey).toBe(STATIC);
    expect(admitted.auth).toMatchObject({ ok: true, stored: true, apiKeyId: "tpl" });
    expect(verifyEntraAccessToken).not.toHaveBeenCalled();
    expect(mocks.proxy).not.toHaveBeenCalled();
    expect(bindingCount()).toBe(0);
  });

  it("treats a disabled config with leftover fields as disabled", async () => {
    state.settings.entraInference = { enabled: false, tenantId: TENANT };
    expect((await resolve(inference(bearer(await sign())))).auth.ok).toBe(true);
    expect(verifyEntraAccessToken).not.toHaveBeenCalled();
  });

  it("denies the reserved entra: namespace whatever the setting, even beside a valid static key", async () => {
    // Provision a real shadow, then switch Entra off and present its sentinel.
    state.settings.entraInference = entraConfig();
    const { apiKey: sentinel } = await resolve(inference(bearer(await sign())));
    expect(sentinel).toMatch(SHADOW_KEY);
    for (const settings of [{ enabled: false }, entraConfig()]) {
      state.settings.entraInference = settings;
      for (const required of [false, true]) {
        expect(await resolve(inference(bearer(sentinel)), { required })).toEqual(DENIED);
        // The sentinel never authenticates, but an independent valid static key beside it wins.
        for (const headers of [{ ...bearer(STATIC), "x-api-key": sentinel }, { ...bearer("entra:unused"), "x-api-key": STATIC }]) {
          expect(await resolve(inference(headers), { required })).toEqual({
            apiKey: STATIC, auth: { ok: true, reason: null, stored: true, apiKeyId: "tpl", billingEpoch: "epoch-1" },
          });
        }
        expect(await resolve(inference({ ...bearer(sentinel), "x-api-key": "local-placeholder" }), { required })).toEqual(DENIED);
        expect(await resolve(inference({ ...bearer("entra:unused"), "x-api-key": "sk-unknown" }), { required })).toEqual(DENIED);
        expect(await resolve(inference({}, { query: `?key=${encodeURIComponent(`en\0tra:${sentinel.slice(6)}`)}` }), { required })).toEqual(DENIED);
        expect(await resolve(inference({ "x-api-key": "entra:unknown" }), { required })).toEqual(DENIED);
      }
    }
    // The request-free evaluation path refuses it as well.
    expect(await evaluateApiKeyAuth(sentinel, { now: NOW })).toMatchObject({ ok: false, reason: "invalid", stored: false });
  });
});

describe("Entra enabled", () => {
  beforeEach(() => {
    state.settings.entraInference = entraConfig();
  });

  it("admits a valid token through a stable per-person key and propagates identity, epoch and policy", async () => {
    const token = await sign();
    const request = inference(bearer(token));
    const first = await resolve(request);
    expect(first.apiKey).toMatch(SHADOW_KEY);
    expect(first.auth).toEqual({
      ok: true, reason: null, stored: true, apiKeyId: expect.any(String), billingEpoch: "epoch-1",
      entra: { tid: TENANT, oid: OID, clientId: CLIENT },
    });
    expect(getAdmittedRequestKeyId(request)).toBe(first.auth.apiKeyId);
    expect(JSON.stringify(first)).not.toContain(token);

    // Same person, new request: same key, no new provisioning.
    const second = await resolve(inference({ "x-api-key": token }));
    expect(second.apiKey).toBe(first.apiKey);
    expect(second.auth.apiKeyId).toBe(first.auth.apiKeyId);
    expect(bindingCount()).toBe(1);

    // Downstream policy lookup by the sentinel sees the template's restrictions.
    const record = await getApiKeyByKey(first.apiKey);
    expect(record).toMatchObject({ id: first.auth.apiKeyId, isActive: true, isAdmin: false, allowedCombos: ["fast"], dailyLimitTokens: 100 });
    expect(record.policy).toMatchObject({ allowedModels: ["openai/gpt-a"], rpmLimit: 10 });
    expect(state.db.prepare("SELECT connectionId FROM apiKeyProviderConnections WHERE apiKeyId = ?").all(record.id)).toEqual([{ connectionId: "conn-1" }]);

    // The daily budget is counted per person, not shared with the template.
    state.db.prepare("INSERT INTO usageHistory(timestamp, provider, model, apiKeyId, promptTokens, completionTokens, tokens) VALUES(?, 'openai', 'gpt-a', ?, 80, 40, ?)")
      .run(new Date(NOW).toISOString(), record.id, JSON.stringify({ prompt_tokens: 80, completion_tokens: 40 }));
    expect(await getApiKeyUsageLimitStatus(first.apiKey, new Date(NOW), record.id)).toMatchObject({ enforced: true, exceeded: true });
    expect(await getApiKeyUsageLimitStatus(STATIC, new Date(NOW), "tpl")).toMatchObject({ enforced: true, exceeded: false });

    // The raw token is never persisted anywhere.
    expect(databaseText()).not.toContain(token);
  });

  it("prefers a valid stored static key over a valid Entra token in either header", async () => {
    const token = await sign();
    for (const headers of [{ ...bearer(token), "x-api-key": STATIC }, { ...bearer(STATIC), "x-api-key": token }]) {
      const result = await resolve(inference(headers));
      expect(result.apiKey).toBe(STATIC);
      expect(result.auth).toMatchObject({ ok: true, stored: true, apiKeyId: "tpl" });
    }
    expect(verifyEntraAccessToken).not.toHaveBeenCalled();
    expect(bindingCount()).toBe(0);
  });

  it("tries every distinct JWT candidate and verifies a duplicated one once", async () => {
    const token = await sign();
    const stale = await sign({ exp: NOW / 1000 - 5 });
    const admitted = await resolve(inference({ ...bearer(stale), "x-api-key": token }));
    expect(admitted.apiKey).toMatch(SHADOW_KEY);
    expect(verifyEntraAccessToken).toHaveBeenCalledTimes(2);

    verifyEntraAccessToken.mockClear();
    const duplicate = inference({ ...bearer(token), "x-api-key": token });
    expect(extractApiKeyCandidates(duplicate)).toEqual([token]);
    expect((await resolve(duplicate)).auth.ok).toBe(true);
    expect(verifyEntraAccessToken).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["a wrong tenant", { tid: OTHER_TENANT, iss: `https://login.microsoftonline.com/${OTHER_TENANT}/v2.0` }],
    ["a wrong audience", { aud: "api://other" }],
    ["an expired token", { exp: NOW / 1000 - 1 }],
    ["a missing scope", { scp: "Other.Scope" }],
    ["a disallowed client", { azp: OID }],
    ["only unmapped groups", { groups: [UNMAPPED] }],
    ["a groups overage", { _claim_names: { groups: "src1" } }],
  ])("denies %s even with requireApiKey off and never falls back", async (_name, claims) => {
    const token = await sign(claims);
    for (const required of [false, true]) {
      expect(await resolve(inference(bearer(token)), { required })).toEqual(DENIED);
      // A placeholder beside the failed token does not rescue it.
      expect(await resolve(inference({ ...bearer(token), "x-api-key": "local-placeholder" }), { required })).toEqual(DENIED);
    }
    expect(bindingCount()).toBe(0);
  });

  it("denies a token signed by an unknown key and an unverifiable JWT-shaped value", async () => {
    const other = await generateKeyPair("RS256");
    for (const token of [await sign({}, other.privateKey), "abc.def.ghi"]) {
      expect(await resolve(inference(bearer(token)))).toEqual(DENIED);
    }
    expect(bindingCount()).toBe(0);
  });

  it("leaves requests without a JWT on the existing static and placeholder path", async () => {
    expect((await resolve(inference({}))).auth).toMatchObject({ ok: true, stored: false });
    expect((await resolve(inference({ "x-api-key": "local-placeholder" }))).auth).toMatchObject({ ok: true, stored: false });
    expect((await resolve(inference({ "x-api-key": STATIC }))).auth).toMatchObject({ ok: true, apiKeyId: "tpl" });
    expect(verifyEntraAccessToken).not.toHaveBeenCalled();
  });

  it("never hands a raw token to an operator CLI request", async () => {
    const token = await sign();
    const result = await resolve(inference({ ...bearer(token), "x-9r-cli-token": "cli-proof" }));
    expect(result).toEqual({ apiKey: null, auth: { ok: true, reason: null, stored: false, operator: true, billingEpoch: "epoch-1" } });
  });

  it("denies a cancelled request before any principal is provisioned", async () => {
    const controller = new AbortController();
    controller.abort();
    expect(await resolve(inference(bearer(await sign()), { signal: controller.signal }))).toEqual(DENIED);
    expect(bindingCount()).toBe(0);
    expect(mocks.proxy).not.toHaveBeenCalled();
  });

  it("rechecks revocation, expiry and template drift on every request", async () => {
    const token = await sign();
    const { auth } = await resolve(inference(bearer(token)));
    const shadow = auth.apiKeyId;

    setKey(shadow, "isActive", 0);
    expect(await resolve(inference(bearer(token)))).toEqual(DENIED);
    setKey(shadow, "isActive", 1);
    expect((await resolve(inference(bearer(token)))).auth.ok).toBe(true);

    setKey(shadow, "expiresAt", "2026-06-01T11:00:00.000Z");
    expect(await resolve(inference(bearer(token)))).toEqual(DENIED);
    // Extending the shortened expiry again stays denied (monotonic ceiling).
    setKey(shadow, "expiresAt", "2027-01-01T00:00:00.000Z");
    expect(await resolve(inference(bearer(token)))).toEqual(DENIED);
  });

  it("denies template drift and disabled templates until an explicit re-provision", async () => {
    const token = await sign();
    const { auth } = await resolve(inference(bearer(token)));
    setKey("tpl", "policy", JSON.stringify({ ...policy, rpmLimit: 99 }));
    expect(await resolve(inference(bearer(token)))).toEqual(DENIED);
    setKey("tpl", "isActive", 0);
    expect(await resolve(inference(bearer(token)))).toEqual(DENIED);
    setKey("tpl", "isActive", 1);
    // Re-provision in place through the protected route.
    state.cookie = "session-cookie";
    const response = await POST(principalRequest({ tid: TENANT, oid: OID }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ apiKeyId: auth.apiKeyId });
    const again = await resolve(inference(bearer(token)));
    expect(again.auth.apiKeyId).toBe(auth.apiKeyId);
    expect((await getApiKeyByKey(again.apiKey)).policy.rpmLimit).toBe(99);
  });

  it("keeps a batch row bound to the shadow only while Entra stays enabled and the shadow active", async () => {
    const { apiKey, auth } = await resolve(inference(bearer(await sign())));
    const batchRow = () => {
      const request = inference(bearer(apiKey));
      bindBatchRequestKey(request, auth.apiKeyId);
      return resolve(request);
    };
    expect(await batchRow()).toEqual({ apiKey, auth: { ok: true, reason: null, stored: true, apiKeyId: auth.apiKeyId, billingEpoch: "epoch-1" } });
    state.settings.entraInference = { enabled: false };
    expect((await batchRow()).auth.ok).toBe(false);
    state.settings.entraInference = entraConfig();
    setKey(auth.apiKeyId, "isActive", 0);
    expect((await batchRow()).auth.ok).toBe(false);
  });

  it("denies JWTs when the stored enabled config is invalid, without touching static keys", async () => {
    state.settings.entraInference = { ...entraConfig(), tenantId: "common" };
    const token = await sign();
    for (const required of [false, true]) expect(await resolve(inference(bearer(token)), { required })).toEqual(DENIED);
    expect((await resolve(inference({ "x-api-key": STATIC }))).auth).toMatchObject({ ok: true, apiKeyId: "tpl" });
    expect((await resolve(inference({}))).auth.ok).toBe(true);
    expect(verifyEntraAccessToken).not.toHaveBeenCalled();
    expect(await resolveEntraCredential(token, { now: NOW })).toBeNull();
  });
});

describe("operator CLI requests with a JWT-shaped first credential", () => {
  const OPERATOR = { apiKey: null, auth: { ok: true, reason: null, stored: false, operator: true, billingEpoch: "epoch-1" } };
  const CONFIG_STATES = [
    ["disabled (default)", () => { delete state.settings.entraInference; }],
    ["disabled with leftover fields", () => { state.settings.entraInference = { enabled: false, tenantId: TENANT }; }],
    ["enabled and valid", () => { state.settings.entraInference = entraConfig(); }],
    ["enabled but invalid", () => { state.settings.entraInference = { ...entraConfig(), tenantId: "common" }; }],
    ["unreadable settings", () => { state.settings.entraInference = entraConfig(); state.settingsFail = true; }],
  ];
  const cli = (headers = {}, options) => inference({ ...headers, "x-9r-cli-token": "cli-proof" }, options);

  it.each(CONFIG_STATES)("returns no API key for a JWT-shaped first value when Entra is %s", async (_label, configure) => {
    const token = await sign();
    configure();
    for (const required of [false, true]) {
      for (const jwt of ["abc.def.ghi", token]) {
        for (const request of [
          cli(bearer(jwt)),
          cli({ "x-api-key": jwt }),
          cli({}, { query: `?key=${encodeURIComponent(jwt)}` }),
          cli({ ...bearer(jwt), "x-api-key": STATIC }),
          cli({ ...bearer(jwt), "x-api-key": "local-placeholder" }),
        ]) {
          const result = await resolve(request, { required });
          expect(result).toEqual(OPERATOR);
          const text = JSON.stringify(result);
          expect(text).not.toContain(jwt);
          expect(text).not.toContain(STATIC);
          expect(text).not.toMatch(/entra:/);
        }
      }
      // The reserved sentinel and its NUL alias stay null too.
      expect(await resolve(cli(bearer("entra:unused")), { required })).toEqual(OPERATOR);
      expect(await resolve(cli({}, { query: `?key=${encodeURIComponent("en\0tra:unused")}` }), { required })).toEqual(OPERATOR);
    }
    expect(verifyEntraAccessToken).not.toHaveBeenCalled();
    expect(mocks.proxy).not.toHaveBeenCalled();
    expect(mocks.guard).not.toHaveBeenCalled();
    state.settingsFail = false;
    expect(bindingCount()).toBe(0);
    expect(databaseText()).not.toContain(token);
    expect(databaseText()).not.toContain("abc.def.ghi");
  });

  it.each(CONFIG_STATES)("keeps ordinary static and placeholder operator values when Entra is %s", async (_label, configure) => {
    configure();
    for (const value of [STATIC, "local-placeholder", "sk-unknown"]) {
      expect(await resolve(cli({ "x-api-key": value }))).toEqual({ ...OPERATOR, apiKey: value });
      // A later JWT-shaped value does not change the first ordinary value.
      expect(await resolve(cli({ ...bearer(value), "x-api-key": "abc.def.ghi" }))).toEqual({ ...OPERATOR, apiKey: value });
    }
    expect(await resolve(cli({}))).toEqual(OPERATOR);
    expect(verifyEntraAccessToken).not.toHaveBeenCalled();
    state.settingsFail = false;
    expect(bindingCount()).toBe(0);
  });

  it("requires the real CLI proof: a wrong proof never takes the operator path", async () => {
    const result = await resolve(inference({ ...bearer("abc.def.ghi"), "x-9r-cli-token": "wrong-proof" }));
    expect(result.auth.operator).toBeUndefined();
  });
});

function principalRequest(body, { origin = ORIGIN, host = "gateway.example", contentType = "application/json", raw, ...headers } = {}) {
  const url = "http://localhost/api/auth/entra-settings/principals";
  const result = new Request(url, {
    method: "POST",
    headers: { host, ...(origin ? { origin } : {}), ...(contentType ? { "content-type": contentType } : {}), ...headers },
    body: raw ?? JSON.stringify(body),
  });
  Object.defineProperty(result, "nextUrl", { value: new URL(url) });
  Object.defineProperty(result, "cookies", { value: { get: () => (state.cookie ? { value: state.cookie } : undefined) } });
  return result;
}

describe("POST /api/auth/entra-settings/principals", () => {
  let shadowId;
  beforeEach(async () => {
    state.settings.entraInference = entraConfig();
    shadowId = (await resolve(inference(bearer(await sign())))).auth.apiKeyId;
    state.cookie = undefined;
  });

  it.each([
    ["an anonymous remote caller", {}, 401],
    ["an admin-scoped API key", { authorization: `Bearer ${ADMIN}` }, 401],
    ["a foreign Origin", { origin: "https://evil.example", session: true }, 403],
    ["a session without Origin", { origin: null, session: true }, 403],
  ])("denies %s even with requireLogin false", async (_name, { session, ...headers }, status) => {
    for (const requireLogin of [true, false]) {
      state.settings.requireLogin = requireLogin;
      state.cookie = session ? "session-cookie" : undefined;
      const response = await POST(principalRequest({ tid: TENANT, oid: OID }, headers));
      expect(response.status).toBe(status);
      expect(response.headers.get("cache-control")).toBe("no-store");
    }
  });

  it("denies a credential-free loopback caller even when login is disabled", async () => {
    state.settings.requireLogin = false;
    mocks.hasTrustedPeerHeaders.mockReturnValue(true);
    const local = { "x-9r-real-ip": "127.0.0.1", host: "localhost:20128", origin: "http://localhost:20128" };
    expect((await POST(principalRequest({ tid: TENANT, oid: OID }, local))).status).toBe(401);
  });

  it("re-provisions in place for a session or CLI token and returns only the key id", async () => {
    state.db.prepare("INSERT INTO usageHistory(timestamp, provider, model, apiKeyId, promptTokens, completionTokens, tokens) VALUES(?, 'openai', 'gpt-a', ?, 1, 1, '{}')")
      .run(new Date(NOW).toISOString(), shadowId);
    const before = keyRow(shadowId);
    state.cookie = "session-cookie";
    const response = await POST(principalRequest({ tid: TENANT.toUpperCase(), oid: OID }));
    expect(response.status).toBe(200);
    const text = await response.text();
    expect(JSON.parse(text)).toEqual({ apiKeyId: shadowId });
    expect(text).not.toContain("entra:");
    expect(keyRow(shadowId)).toMatchObject({ id: before.id, key: before.key, isActive: 1 });
    expect(state.db.prepare("SELECT COUNT(*) AS n FROM usageHistory WHERE apiKeyId = ?").get(shadowId).n).toBe(1);

    state.cookie = undefined;
    const cli = await POST(principalRequest({ tid: TENANT, oid: OID }, { origin: null, "x-9r-cli-token": "cli-proof" }));
    expect(cli.status).toBe(200);
  });

  it.each([
    ["an extra field", { tid: TENANT, oid: OID, key: "do-not-echo" }],
    ["a non-GUID oid", { tid: TENANT, oid: "do-not-echo" }],
    ["a missing tid", { oid: OID }],
    ["an array", [TENANT, OID]],
    ["a NUL-padded GUID", { tid: TENANT, oid: `${OID}\0` }],
  ])("rejects %s", async (_name, body) => {
    state.cookie = "session-cookie";
    const response = await POST(principalRequest(body));
    expect(response.status).toBe(400);
    expect(await response.text()).not.toContain("do-not-echo");
  });

  it("checks content type, body size and JSON", async () => {
    state.cookie = "session-cookie";
    expect((await POST(principalRequest(null, { contentType: "text/plain", raw: "{}" }))).status).toBe(415);
    expect((await POST(principalRequest(null, { raw: "{not json" }))).status).toBe(400);
    expect((await POST(principalRequest(null, { raw: JSON.stringify({ tid: "a".repeat(5000) }) }))).status).toBe(413);
  });

  it("refuses without a valid enabled config, for an unknown person and for a deleted key", async () => {
    state.cookie = "session-cookie";
    state.settings.entraInference = { enabled: false };
    let response = await POST(principalRequest({ tid: TENANT, oid: OID }));
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: "ENTRA_CONFIG_UNAVAILABLE" });

    state.settings.entraInference = entraConfig();
    response = await POST(principalRequest({ tid: TENANT, oid: "44444444-dddd-4ddd-8ddd-444444444444" }));
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "Re-provision refused", code: "ENTRA_BINDING_MISSING" });

    state.db.prepare("DELETE FROM apiKeys WHERE id = ?").run(shadowId);
    response = await POST(principalRequest({ tid: TENANT, oid: OID }));
    expect(await response.json()).toMatchObject({ code: "ENTRA_SHADOW_MISSING" });
    expect(keyRow(shadowId)).toBeUndefined();
  });

  it("sanitizes a storage failure", async () => {
    state.cookie = "session-cookie";
    state.fail = true;
    const response = await POST(principalRequest({ tid: TENANT, oid: OID }, { "x-9r-cli-token": "cli-proof" }));
    expect(response.status).toBe(503);
    const text = await response.text();
    expect(JSON.parse(text)).toEqual({ error: "Entra re-provision unavailable" });
    expect(text).not.toContain("secret");
  });
});

describe("sentinel beside independent proofs", () => {
  beforeEach(() => {
    state.settings.entraInference = entraConfig();
  });

  it("lets a valid Entra token or CLI proof win, but never the sentinel itself", async () => {
    const token = await sign();
    const admitted = await resolve(inference({ ...bearer("entra:unused"), "x-api-key": token }));
    expect(admitted.apiKey).toMatch(SHADOW_KEY);
    expect(admitted.apiKey).not.toBe("entra:unused");
    expect(admitted.auth).toMatchObject({ ok: true, stored: true, entra: { tid: TENANT, oid: OID, clientId: CLIENT } });

    const operator = { apiKey: null, auth: { ok: true, reason: null, stored: false, operator: true, billingEpoch: "epoch-1" } };
    for (const headers of [{ ...bearer("entra:unused") }, { ...bearer(token), "x-api-key": admitted.apiKey }]) {
      expect(await resolve(inference({ ...headers, "x-9r-cli-token": "cli-proof" }))).toEqual(operator);
    }
    const nulAlias = `?key=${encodeURIComponent(`en\0tra:${admitted.apiKey.slice(6)}`)}`;
    expect(await resolve(inference({ "x-9r-cli-token": "cli-proof" }, { query: nulAlias }))).toEqual(operator);
    for (const required of [false, true]) expect(await resolve(inference({}, { query: nulAlias }), { required })).toEqual(DENIED);
    // A sentinel beside an invalid token is still denied, never a placeholder fallback.
    expect(await resolve(inference({ ...bearer("entra:unused"), "x-api-key": "abc.def.ghi" }))).toEqual(DENIED);
  });
});

describe("batch rows bound to an Entra shadow", () => {
  let shadow;
  beforeEach(async () => {
    state.settings.entraInference = entraConfig();
    const { apiKey, auth } = await resolve(inference(bearer(await sign())));
    shadow = { apiKey, apiKeyId: auth.apiKeyId };
    verifyEntraAccessToken.mockClear();
  });
  const batchRequest = (keyId = shadow.apiKeyId, headers = {}) => {
    const request = inference(headers);
    bindBatchRequestKey(request, keyId);
    return request;
  };
  const ACCEPTED = () => ({ apiKey: shadow.apiKey, auth: { ok: true, reason: null, stored: true, apiKeyId: shadow.apiKeyId, billingEpoch: "epoch-1" } });
  const BATCH_DENIED = { apiKey: null, auth: { ok: false, reason: "invalid", stored: true, apiKeyId: undefined, billingEpoch: "epoch-1" } };
  const binding = () => state.db.prepare("SELECT * FROM entraPrincipals").get();

  it("keeps an unchanged row admitted with its captured billing epoch and no token reverification", async () => {
    const request = batchRequest();
    expect(await resolve(request)).toEqual(ACCEPTED());
    state.db.prepare("UPDATE kv SET value = ? WHERE scope = 'billing' AND key = 'epoch'").run(JSON.stringify("epoch-2"));
    expect(await resolve(request)).toEqual(ACCEPTED());
    expect(getAdmittedRequestKeyId(request)).toBeNull();
    expect(verifyEntraAccessToken).not.toHaveBeenCalled();
    expect(mocks.proxy).not.toHaveBeenCalled();
    expect((await resolve(batchRequest())).auth.billingEpoch).toBe("epoch-2");
  });

  it.each([
    ["template disabled", () => setKey("tpl", "isActive", 0)],
    ["template deleted", () => state.db.prepare("DELETE FROM apiKeys WHERE id = 'tpl'").run()],
    ["template promoted to admin", () => setKey("tpl", "isAdmin", 1)],
    ["template models drift", () => setKey("tpl", "policy", JSON.stringify({ ...policy, allowedModels: ["openai/gpt-b"] }))],
    ["template policy drift", () => setKey("tpl", "policy", JSON.stringify({ ...policy, rpmLimit: 99 }))],
    ["template budget drift", () => setKey("tpl", "dailyLimitTokens", 1000)],
    ["template provider scope drift", () => state.db.prepare("DELETE FROM apiKeyProviderConnections WHERE apiKeyId = 'tpl'").run()],
    ["template expiry drift", () => setKey("tpl", "expiresAt", "2028-01-01T00:00:00.000Z")],
    ["mapping removed", () => { state.settings.entraInference = entraConfig({ groupMappings: [{ groupId: "dddddddd-4444-4444-8444-444444444444", apiKeyId: "tpl" }] }); }],
    ["group remapped", () => { insertKey("tpl2"); state.settings.entraInference = entraConfig({ groupMappings: [{ groupId: GROUP, apiKeyId: "tpl2" }] }); }],
    ["mapping ambiguous", () => { insertKey("tpl2"); state.settings.entraInference = entraConfig({ groupMappings: [{ groupId: GROUP, apiKeyId: "tpl" }, { groupId: UNMAPPED, apiKeyId: "tpl2" }] }); }],
    ["tenant switched", () => { state.settings.entraInference = entraConfig({ tenantId: OTHER_TENANT }); }],
    ["enabled config invalid", () => { state.settings.entraInference = { ...entraConfig(), tenantId: "common" }; }],
    ["Entra disabled", () => { state.settings.entraInference = { enabled: false }; }],
    ["binding missing", () => state.db.prepare("DELETE FROM entraPrincipals").run()],
    ["shadow manually disabled", () => setKey(shadow.apiKeyId, "isActive", 0)],
    ["shadow provider scope drift", () => state.db.prepare("DELETE FROM apiKeyProviderConnections WHERE apiKeyId = ?").run(shadow.apiKeyId)],
  ])("denies an internal row when the %s, without fallback or token output", async (_name, mutate) => {
    mutate();
    for (const headers of [{}, { "x-api-key": STATIC }, { "x-9r-cli-token": "cli-proof" }]) {
      const result = await resolve(batchRequest(shadow.apiKeyId, headers));
      expect(result).toEqual(BATCH_DENIED);
    }
    expect(verifyEntraAccessToken).not.toHaveBeenCalled();
    // Nothing was provisioned, recreated or re-enabled.
    expect(state.db.prepare("SELECT COUNT(*) AS n FROM apiKeys WHERE key LIKE 'entra:%'").get().n).toBe(1);
  });

  it("denies a deleted shadow row without recreating it", async () => {
    state.db.prepare("DELETE FROM apiKeys WHERE id = ?").run(shadow.apiKeyId);
    expect(await resolve(batchRequest())).toEqual(BATCH_DENIED);
    expect(keyRow(shadow.apiKeyId)).toBeUndefined();
  });

  it("lowers the expiry ceiling monotonically and denies a later extension", async () => {
    setKey(shadow.apiKeyId, "expiresAt", "2026-09-01T00:00:00.000Z");
    expect(await resolve(batchRequest())).toEqual(ACCEPTED());
    expect(binding().shadowExpiresAtCeiling).toBe(JSON.stringify("2026-09-01T00:00:00.000Z"));
    setKey(shadow.apiKeyId, "expiresAt", "2026-10-01T00:00:00.000Z");
    expect(await resolve(batchRequest())).toEqual(BATCH_DENIED);
    setKey(shadow.apiKeyId, "expiresAt", "2026-09-01T00:00:00.000Z");
    expect(await resolve(batchRequest())).toEqual(ACCEPTED());
    // A shortening seen while another check denies is still remembered.
    setKey(shadow.apiKeyId, "expiresAt", "2026-08-01T00:00:00.000Z");
    setKey("tpl", "dailyLimitTokens", 1000);
    expect(await resolve(batchRequest())).toEqual(BATCH_DENIED);
    expect(binding().shadowExpiresAtCeiling).toBe(JSON.stringify("2026-08-01T00:00:00.000Z"));
  });

  it("sanitizes a binding storage failure to a plain denial", async () => {
    state.failOn = /entraPrincipals/;
    const result = await resolve(batchRequest());
    expect(result).toEqual(BATCH_DENIED);
    expect(JSON.stringify(result)).not.toMatch(/secret|disk|sk-raw/);
    state.failOn = null;
    expect(await resolve(batchRequest())).toEqual(ACCEPTED());
  });

  it("keeps ordinary static batch rows on the static path, with active and expiry checks", async () => {
    const token = await sign();
    const request = batchRequest("tpl", bearer(token));
    const expected = { apiKey: STATIC, auth: { ok: true, reason: null, stored: true, apiKeyId: "tpl", billingEpoch: "epoch-1" } };
    expect(await resolve(request)).toEqual(expected);
    state.db.prepare("UPDATE kv SET value = ? WHERE scope = 'billing' AND key = 'epoch'").run(JSON.stringify("epoch-2"));
    expect(await resolve(request)).toEqual(expected);
    expect(getAdmittedRequestKeyId(request)).toBeNull();
    // Static batch rows ignore the Entra settings entirely.
    state.settings.entraInference = { ...entraConfig(), tenantId: "common" };
    expect((await resolve(batchRequest("tpl"))).auth).toMatchObject({ ok: true, apiKeyId: "tpl" });
    setKey("tpl", "expiresAt", "2026-05-01T00:00:00.000Z");
    expect(await resolve(batchRequest("tpl"))).toEqual({ ...BATCH_DENIED, auth: { ...BATCH_DENIED.auth, billingEpoch: "epoch-2" } });
    setKey("tpl", "expiresAt", "2027-01-01T00:00:00.000Z");
    setKey("tpl", "isActive", 0);
    expect((await resolve(batchRequest("tpl"))).auth.ok).toBe(false);
    expect(verifyEntraAccessToken).not.toHaveBeenCalled();
    expect(bindingCount()).toBe(1);
  });
});
