import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// Inert: real route, guard, caller resolution and voice policy; the stores,
// session verifier and transport are mocked. No DB, listeners or network.
const m = vi.hoisted(() => ({
  connections: vi.fn(), keyByKey: vi.fn(), allowed: vi.fn(), settings: vi.fn(), proxyPool: vi.fn(),
  epoch: vi.fn(), readOwner: vi.fn(), fetch: vi.fn(), session: vi.fn(),
}));
vi.mock("@/lib/localDb", () => ({
  getProviderConnections: m.connections,
  getApiKeyByKey: m.keyByKey,
  getApiKeyById: async () => null,
  validateApiKey: async (key) => (await m.keyByKey(key))?.isActive === true,
  validateGatewayKey: async () => null,
  getApiKeyProviderConnectionIds: m.allowed,
  getSettings: m.settings,
  getProxyPoolById: m.proxyPool,
}));
vi.mock("@/lib/db/repos/usageRepo.js", () => ({ getBillingEpoch: m.epoch }));
vi.mock("@/sse/services/nativeResourceOwners.js", () => ({
  readNativeResourceOwner: m.readOwner,
  createNativeResourceOwner: () => { throw new Error("catalog reads must never create owners"); },
}));
vi.mock("open-sse/utils/proxyFetch.js", () => ({ proxyAwareFetch: m.fetch }));
vi.mock("@/shared/utils/machineId", () => ({ getConsistentMachineId: async () => "cli-token-value" }));
vi.mock("@/lib/auth/dashboardSession", () => ({ verifyDashboardAuthToken: m.session }));

const { GET } = await import("../../src/app/api/media-providers/tts/minimax/voices/route.js");

const PEER_TOKEN = "peer-proof";
const SECRET = "sk-upstream-secret";
const PROXY_URL = "http://proxy-user:proxy-pass@proxy.internal:3128";
const ROUTE = "/api/media-providers/tts/minimax/voices";
const bearer = (key) => ({ authorization: `Bearer ${key}` });

const KEYS = {
  "key-a": { id: "id-a", key: "key-a", isActive: true },
  "key-b": { id: "id-b", key: "key-b", isActive: true },
  "key-admin": { id: "id-admin", key: "key-admin", isActive: true, isAdmin: true },
  "key-off": { id: "id-off", key: "key-off", isActive: false },
  "key-expired": { id: "id-expired", key: "key-expired", isActive: true, expiresAt: "2000-01-01T00:00:00.000Z" },
};
const connection = (id, extra = {}) => ({ id, provider: "minimax", apiKey: `${SECRET}-${id}`, providerSpecificData: {}, ...extra });
const catalog = () => ({
  base_resp: { status_code: 0 },
  system_voice: [{ voice_id: "English_narrator", voice_name: "Narrator" }],
  voice_cloning: [
    { voice_id: "clone-a", voice_name: "A" },
    { voice_id: "clone-b", voice_name: "B" },
    { voice_id: "console-only", voice_name: "Console" },
    { voiceId: "camel-private", voice_name: "Camel" },
    "bare-string",
    null,
  ],
  voice_generation: [{ voice_id: "gen-local", voice_name: "Local" }],
  music_generation: { voice_id: "not-a-list" },
});
const ALL_CUSTOM = ["clone-a", "clone-b", "console-only", "gen-local"];

let records;
let epoch;
const ownerKey = (provider, connectionId, voiceId) => `${provider}|${connectionId}|${voiceId}`;
function own(voiceId, ownerId, { provider = "minimax", connectionId = "conn-1", billingEpoch = "e1" } = {}) {
  records.set(ownerKey(provider, connectionId, voiceId), { ownerId, provider, connectionId, resourceId: voiceId, billingEpoch, usageEventId: "u" });
}

function call({ headers = {}, query = "", local = false, signal } = {}) {
  const peer = local ? { host: "localhost:20128", "x-9r-peer-token": PEER_TOKEN, "x-9r-real-ip": "127.0.0.1" } : { host: "gateway.example" };
  return GET(new NextRequest(`http://${peer.host}${ROUTE}${query}`, { headers: { ...peer, ...headers }, signal }));
}
async function customIds(response) {
  expect(response.status).toBe(200);
  const body = await response.json();
  expect(body.byLang.English.voices.map((v) => v.id)).toEqual(["English_narrator"]);
  return (body.byLang.Custom?.voices || []).map((v) => v.id).sort();
}
async function failure(response, status) {
  expect(response.status).toBe(status);
  const text = await response.text();
  expect(text).not.toContain(SECRET);
  expect(text).not.toContain("proxy-pass");
  return JSON.parse(text).error;
}
const sentAuthorization = () => m.fetch.mock.calls.map(([, options]) => options.headers.Authorization);

beforeEach(() => {
  vi.stubEnv("NINEROUTER_PEER_TOKEN", PEER_TOKEN);
  records = new Map();
  epoch = "e1";
  m.epoch.mockReset().mockImplementation(async () => epoch);
  m.readOwner.mockReset().mockImplementation(async (...args) => records.get(ownerKey(...args)) ?? null);
  m.connections.mockReset().mockImplementation(async () => [connection("conn-1"), connection("conn-2")]);
  m.keyByKey.mockReset().mockImplementation(async (key) => KEYS[key] ?? null);
  m.allowed.mockReset().mockResolvedValue([]);
  m.settings.mockReset().mockResolvedValue({ requireApiKey: true, requireLogin: true });
  m.proxyPool.mockReset().mockResolvedValue(null);
  m.session.mockReset().mockImplementation(async (token) => token === "good-session");
  m.fetch.mockReset().mockImplementation(async () => new Response(JSON.stringify(catalog()), { status: 200 }));
  own("clone-a", "id-a");
  own("clone-b", "id-b");
  own("gen-local", "local");
});

describe("MiniMax dashboard voice catalog ownership (#2814)", () => {
  it("shows each stored key only its own recorded voices", async () => {
    expect(await customIds(await call({ headers: bearer("key-a") }))).toEqual(["clone-a"]);
    expect(await customIds(await call({ headers: { "x-api-key": "key-b" } }))).toEqual(["clone-b"]);
    expect(await customIds(await call({ headers: { "x-goog-api-key": "key-a" } }))).toEqual(["clone-a"]);
    expect(await customIds(await call({ query: "?key=key-b" }))).toEqual(["clone-b"]);
  });

  it("keeps a stored key scoped on an open local dashboard", async () => {
    m.settings.mockResolvedValue({ requireApiKey: false, requireLogin: false });
    expect(await customIds(await call({ headers: bearer("key-a"), local: true }))).toEqual(["clone-a"]);
    expect(await customIds(await call({ query: "?key=key-a", local: true }))).toEqual(["clone-a"]);
  });

  it("hides records from another connection, provider or billing epoch", async () => {
    records.clear();
    own("clone-a", "id-a", { connectionId: "conn-2" });
    own("clone-b", "id-a", { provider: "minimax-cn" });
    own("console-only", "id-a", { billingEpoch: "e0" });
    expect(await customIds(await call({ headers: bearer("key-a") }))).toEqual([]);
    expect(await customIds(await call({ headers: { ...bearer("key-a"), "x-connection-id": "conn-2" } }))).toEqual(["clone-a"]);
    expect(await customIds(await call({ headers: bearer("key-a"), query: "?provider=minimax-cn" }))).toEqual(["clone-b"]);
    expect(m.fetch.mock.calls.at(-1)[0]).toBe("https://api.minimaxi.com/v1/get_voice");
  });

  it.each([
    ["dashboard session", { headers: { cookie: "auth_token=good-session" } }],
    ["CLI token", { headers: { "x-9r-cli-token": "cli-token-value" } }],
    ["bearer admin key", { headers: bearer("key-admin") }],
    ["x-api-key admin key", { headers: { "x-api-key": "key-admin" } }],
  ])("%s sees the whole account catalog, including unrecorded entries", async (_name, request) => {
    expect(await customIds(await call(request))).toEqual(ALL_CUSTOM);
  });

  it("treats an open local dashboard without credentials as the operator", async () => {
    m.settings.mockResolvedValue({ requireApiKey: false, requireLogin: false });
    expect(await customIds(await call({ local: true }))).toEqual(ALL_CUSTOM);
  });

  it("never grants the admin scope to a query key", async () => {
    expect(await customIds(await call({ query: "?key=key-admin" }))).toEqual([]);
    m.settings.mockResolvedValue({ requireApiKey: false, requireLogin: false });
    expect(await customIds(await call({ query: "?key=key-admin", local: true }))).toEqual([]);
  });

  it("limits a keyless non-operator to voices recorded for the local owner", async () => {
    m.settings.mockResolvedValue({ requireApiKey: false, requireLogin: true });
    expect(await customIds(await call({ local: true }))).toEqual(["gen-local"]);
    expect(await customIds(await call({ headers: bearer("unknown-placeholder") }))).toEqual(["gen-local"]);
  });

  it.each([
    ["missing", {}, "Missing API key"],
    ["unknown", { headers: bearer("nope") }, "Invalid API key"],
    ["revoked", { headers: bearer("key-off") }, "Invalid API key"],
    ["expired", { headers: bearer("key-expired") }, "Invalid API key"],
    ["bad session", { headers: { cookie: "auth_token=forged" } }, "Missing API key"],
  ])("rejects a %s credential before any account or upstream work", async (_name, request, message) => {
    expect(await failure(await call(request), 401)).toBe(message);
    expect(m.connections).not.toHaveBeenCalled();
    expect(m.fetch).not.toHaveBeenCalled();
  });

  it("reads only accounts the key may use and honors a readable pin", async () => {
    m.allowed.mockResolvedValue(["conn-2"]);
    own("clone-a", "id-a", { connectionId: "conn-2" });
    expect(await customIds(await call({ headers: bearer("key-a") }))).toEqual(["clone-a"]);
    expect(sentAuthorization()).toEqual([`Bearer ${SECRET}-conn-2`]);

    m.allowed.mockResolvedValue([]);
    await call({ headers: { ...bearer("key-a"), "x-connection-id": "conn-2" } });
    expect(sentAuthorization().at(-1)).toBe(`Bearer ${SECRET}-conn-2`);
  });

  it.each([["restricted away", "conn-1"], ["unknown", "conn-9"]])("does not switch accounts when the pin is %s", async (_name, pin) => {
    m.allowed.mockResolvedValue(["conn-2"]);
    expect(await failure(await call({ headers: { ...bearer("key-a"), "x-connection-id": pin } }), 400)).toBe("No minimax connection found");
    expect(m.fetch).not.toHaveBeenCalled();
  });

  it("sends the fixed catalog read through the account proxy with the caller signal", async () => {
    const controller = new AbortController();
    m.connections.mockResolvedValue([connection("conn-1", { providerSpecificData: { connectionProxyEnabled: true, connectionProxyUrl: PROXY_URL } })]);
    expect((await call({ headers: bearer("key-a"), query: "?voice_type=voice_cloning", signal: controller.signal })).status).toBe(200);
    const [url, options, proxyOptions] = m.fetch.mock.calls[0];
    expect(url).toBe("https://api.minimax.io/v1/get_voice");
    expect(options).toMatchObject({ method: "POST", redirect: "error", body: JSON.stringify({ voice_type: "voice_cloning" }) });
    expect(proxyOptions).toMatchObject({ connectionProxyEnabled: true, connectionProxyUrl: PROXY_URL });
    expect(options.signal.aborted).toBe(false);
    controller.abort();
    expect(options.signal.aborted).toBe(true);
  });

  it("resolves a pooled proxy before the upstream read", async () => {
    m.connections.mockResolvedValue([connection("conn-1", { providerSpecificData: { proxyPoolId: "pool-1" } })]);
    m.proxyPool.mockResolvedValue({ id: "pool-1", isActive: true, proxyUrl: PROXY_URL, strictProxy: true });
    expect((await call({ headers: bearer("key-a") })).status).toBe(200);
    expect(m.fetch.mock.calls[0][2]).toMatchObject({ connectionProxyEnabled: true, connectionProxyUrl: PROXY_URL, strictProxy: true });
  });

  it("answers 499 and releases no catalog when the caller aborts", async () => {
    const controller = new AbortController();
    m.fetch.mockImplementation(async () => {
      controller.abort();
      throw new DOMException(`aborted via ${PROXY_URL}`, "AbortError");
    });
    expect(await failure(await call({ headers: bearer("key-a"), signal: controller.signal }), 499)).toBe("Request aborted");
  });

  it("does not leak proxy or key material from transport and upstream errors", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    m.connections.mockResolvedValue([connection("conn-1", { providerSpecificData: { connectionProxyEnabled: true, connectionProxyUrl: PROXY_URL } })]);
    m.fetch.mockRejectedValueOnce(new Error(`connect ${PROXY_URL} with ${SECRET}-conn-1 failed`));
    expect(await failure(await call({ headers: bearer("key-a") }), 502)).toBe("Failed to fetch MiniMax voices");
    expect(JSON.stringify(log.mock.calls)).not.toContain("proxy-pass");
    expect(JSON.stringify(log.mock.calls)).not.toContain(SECRET);

    m.fetch.mockResolvedValueOnce(new Response(JSON.stringify({ message: `bad key ${SECRET}-conn-1 via ${PROXY_URL}` }), { status: 401 }));
    expect(await failure(await call({ headers: bearer("key-a") }), 502)).toContain("MiniMax API 401");

    m.fetch.mockResolvedValueOnce(new Response(`<html>${SECRET}-conn-1</html>`, { status: 500 }));
    expect(await failure(await call({ headers: bearer("key-a") }), 502)).toBe("MiniMax API 500: Failed");

    m.fetch.mockResolvedValueOnce(new Response(JSON.stringify({ base_resp: { status_code: 1004, status_msg: "auth failed" } }), { status: 200 }));
    expect(await failure(await call({ headers: bearer("key-a") }), 502)).toBe("auth failed");
    log.mockRestore();
  });

  it.each([
    ["unparsable", "not json"],
    ["empty", ""],
    ["non-object", "[]"],
    ["wrong system list", JSON.stringify({ system_voice: { voice_id: "x" } })],
  ])("fails closed on a %s catalog", async (_name, payload) => {
    m.fetch.mockResolvedValue(new Response(payload, { status: 200 }));
    await failure(await call({ headers: bearer("key-a") }), 502);
  });

  it("drops an unrecognized private category for a key", async () => {
    m.fetch.mockResolvedValue(new Response(JSON.stringify({ ...catalog(), future_private: [{ voice_id: "secret-future" }] }), { status: 200 }));
    const response = await call({ headers: bearer("key-a") });
    expect(await response.clone().text()).not.toContain("secret-future");
    expect(await customIds(response)).toEqual(["clone-a"]);
  });

  it("applies the same filter to a lang query", async () => {
    const response = await call({ headers: bearer("key-a"), query: "?lang=Custom" });
    expect((await response.json()).voices.map((v) => v.id)).toEqual(["clone-a"]);
  });

  it.each([
    ["account lookup", () => m.connections.mockImplementation(async () => { epoch = "e2"; return [connection("conn-1")]; }), 0],
    ["catalog read", () => m.fetch.mockImplementation(async () => { epoch = "e2"; return new Response(JSON.stringify(catalog())); }), 1],
    ["ownership filter", () => m.readOwner.mockImplementation(async (...args) => { const found = records.get(ownerKey(...args)); epoch = "e2"; return found ?? null; }), 1],
  ])("keeps the admitted epoch when it is retired during the %s", async (_name, arrange, dispatches) => {
    arrange();
    expect(await failure(await call({ headers: bearer("key-a") }), 403)).toBe("Stale or missing billing epoch");
    expect(m.fetch).toHaveBeenCalledTimes(dispatches);
  });

  it("fences the operator catalog against the admitted epoch too", async () => {
    m.fetch.mockImplementation(async () => { epoch = "e2"; return new Response(JSON.stringify(catalog())); });
    await failure(await call({ headers: bearer("key-admin") }), 403);
  });
});
