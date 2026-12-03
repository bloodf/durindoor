import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// #2814 public MiniMax voice list. Every request walks the real outer proxy and
// dashboard guard, then the real public route, admission, owner resolution,
// catalog loader and voice policy. Only the key/connection catalog, billing
// epoch, owner records, session verifier and transports are inert mocks. No
// listener, DB or network.
const m = vi.hoisted(() => ({
  keys: new Map(), scopes: new Map(), connections: [], records: new Map(), settings: {}, epoch: "e1",
  fetch: vi.fn(), loopback: vi.fn(), lookups: vi.fn(), proxyPool: vi.fn(),
}));
vi.mock("@/lib/localDb", () => ({
  getSettings: async () => m.settings,
  getApiKeyByKey: async (secret) => m.keys.get(secret) ?? null,
  getApiKeyById: async (id) => [...m.keys.values()].find((key) => key.id === id) ?? null,
  validateApiKey: async (secret) => {
    const key = m.keys.get(secret);
    return !!key?.isActive && (!key.expiresAt || Date.parse(key.expiresAt) > Date.now());
  },
  validateGatewayKey: async () => false,
  getApiKeyProviderConnectionIds: async (id) => m.scopes.get(id) ?? [],
  getProviderConnections: async (query = {}) => {
    m.lookups(query);
    const rows = m.connections.filter((row) => (!query.provider || row.provider === query.provider) && (query.isActive === undefined || row.isActive === query.isActive));
    if (m.onLookup) m.onLookup();
    return rows;
  },
  getProxyPoolById: m.proxyPool,
}));
vi.mock("@/lib/db/repos/usageRepo.js", () => ({ getBillingEpoch: async () => m.epoch }));
vi.mock("@/sse/services/nativeResourceOwners.js", () => ({
  readNativeResourceOwner: async (provider, connectionId, voiceId) => {
    const record = m.records.get(`${provider}|${connectionId}|${voiceId}`) ?? null;
    if (m.onOwnerRead) m.onOwnerRead();
    return record;
  },
  createNativeResourceOwner: () => { throw new Error("catalog reads must never create owners"); },
}));
vi.mock("open-sse/utils/proxyFetch.js", () => ({ proxyAwareFetch: m.fetch }));
vi.mock("open-sse/handlers/ttsCore.js", () => ({ fetchElevenLabsVoices: async () => [] }));
vi.mock("@/shared/utils/machineId", () => ({ getConsistentMachineId: async () => "cli-token-value" }));
vi.mock("@/lib/auth/dashboardSession", () => ({ verifyDashboardAuthToken: async (token) => token === "good-session" }));

const { default: proxy } = await import("../../src/proxy.js");
const routes = {
  "/api/v1/audio/voices": await import("../../src/app/api/v1/audio/voices/route.js"),
  "/api/media-providers/tts/minimax/voices": await import("../../src/app/api/media-providers/tts/minimax/voices/route.js"),
};

const PEER_TOKEN = "peer-proof";
const SECRET = "sk-upstream-secret";
const PROXY_URL = "http://proxy-user:proxy-pass@proxy.internal:3128";
const KEYS = [
  { id: "id-a", key: "key-a", isActive: true },
  { id: "id-b", key: "key-b", isActive: true },
  { id: "id-admin", key: "key-admin", isActive: true, isAdmin: true },
  { id: "id-off", key: "key-off", isActive: false },
  { id: "id-expired", key: "key-expired", isActive: true, expiresAt: "2000-01-01T00:00:00.000Z" },
];
const connection = (id, provider = "minimax", extra = {}) => ({ id, provider, isActive: true, apiKey: `${SECRET}-${id}`, providerSpecificData: {}, ...extra });
const catalog = () => ({
  base_resp: { status_code: 0 },
  system_voice: [{ voice_id: "English_narrator", voice_name: "Narrator" }],
  voice_cloning: [
    { voice_id: "clone-a", voice_name: "A" },
    { voice_id: "clone-b", voice_name: "B" },
    { voice_id: "clone-admin", voice_name: "Admin" },
    { voice_id: "console-only", voice_name: "Console" },
  ],
  voice_generation: [{ voice_id: "gen-local", voice_name: "Local" }],
});
function own(voiceId, ownerId, { provider = "minimax", connectionId = "conn-1", billingEpoch = "e1" } = {}) {
  m.records.set(`${provider}|${connectionId}|${voiceId}`, { ownerId, provider, connectionId, resourceId: voiceId, billingEpoch, usageEventId: "u" });
}

// Walk the served steps: outer proxy (guard + dispatch), next.config `/v1/*`
// rewrite, then the route handler. A guard denial never reaches a handler.
async function send(target, { headers = {}, local = false, signal, method = "GET" } = {}) {
  const host = local ? "localhost:20128" : "gateway.example";
  const peer = local ? { "x-9r-peer-token": PEER_TOKEN, "x-9r-real-ip": "127.0.0.1" } : {};
  const url = new URL(target, `http://${host}`);
  const init = () => ({ method, headers: { host, ...peer, ...headers }, signal });
  const gate = await proxy(new NextRequest(url, init()));
  const rewrite = gate.headers.get("x-middleware-rewrite");
  if (!rewrite && gate.headers.get("x-middleware-next") !== "1") return gate;
  let pathname = rewrite ? new URL(rewrite).pathname : url.pathname;
  if (pathname.startsWith("/v1/")) pathname = `/api${pathname}`;
  const route = routes[pathname];
  if (!route) throw new Error(`No route fixture for ${pathname}`);
  if (!route[method]) return new Response(null, { status: 405 });
  return route[method](new Request(`http://${host}${pathname}${url.search}`, init()));
}
const publicList = (query, options) => send(`/v1/audio/voices${query}`, options);
const dashboardList = (query, options) => send(`/api/media-providers/tts/minimax/voices${query}`, options);
const bearer = (key) => ({ authorization: `Bearer ${key}` });
const ids = async (response) => {
  expect(response.status).toBe(200);
  expect(response.headers.get("access-control-allow-origin")).toBeTruthy();
  const body = await response.json();
  expect(body.object).toBe("list");
  return body.data.map((voice) => voice.id).sort();
};
const dashboardIds = async (response) => {
  expect(response.status).toBe(200);
  const body = await response.json();
  return Object.values(body.byLang).flatMap((lang) => lang.voices.map((voice) => voice.id)).sort();
};
async function failure(response, status) {
  expect(response.status).toBe(status);
  const text = await response.text();
  expect(text).not.toContain(SECRET);
  expect(text).not.toContain("proxy-pass");
  return JSON.parse(text).error.message;
}
const sentAuthorization = () => m.fetch.mock.calls.map(([, options]) => options.headers.Authorization);

beforeEach(() => {
  vi.stubEnv("NINEROUTER_PEER_TOKEN", PEER_TOKEN);
  m.keys.clear(); m.scopes.clear(); m.records.clear();
  for (const key of KEYS) m.keys.set(key.key, key);
  m.connections = [connection("conn-1"), connection("conn-2"), connection("cn-1", "minimax-cn"), connection("el-1", "elevenlabs")];
  m.settings = { requireApiKey: true, requireLogin: true };
  m.epoch = "e1";
  m.onLookup = null; m.onOwnerRead = null;
  m.lookups.mockReset();
  m.proxyPool.mockReset().mockResolvedValue(null);
  m.fetch.mockReset().mockImplementation(async () => new Response(JSON.stringify(catalog()), { status: 200 }));
  m.loopback.mockReset().mockImplementation(async () => Response.json({ byLang: { en: { voices: [{ id: "el-voice", name: "EL", lang: "en" }] } } }));
  vi.stubGlobal("fetch", m.loopback);
  own("clone-a", "id-a");
  own("clone-b", "id-b");
  own("clone-admin", "id-admin");
  own("gen-local", "local");
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("public /v1/audio/voices MiniMax admission (#2814)", () => {
  it("lists system voices plus each key's own private voices through the real proxy", async () => {
    expect(await ids(await publicList("?provider=minimax", { headers: bearer("key-a") }))).toEqual(["English_narrator", "clone-a"]);
    expect(await ids(await publicList("?provider=minimax", { headers: { "x-api-key": "key-b" } }))).toEqual(["English_narrator", "clone-b"]);
    expect(await ids(await publicList("?provider=minimax&key=key-a"))).toEqual(["English_narrator", "clone-a"]);
    // The catalog is read directly from the selected account, never via a loopback management call.
    expect(m.loopback).not.toHaveBeenCalled();
    expect(m.fetch.mock.calls.map(([url]) => url)).toEqual(Array(3).fill("https://api.minimax.io/v1/get_voice"));
    expect(sentAuthorization()).toEqual(Array(3).fill(`Bearer ${SECRET}-conn-1`));
  });

  it("formats voices with the speech model id and a lang filter", async () => {
    const response = await publicList("?provider=minimax&lang=Custom", { headers: bearer("key-a") });
    expect(response.status).toBe(200);
    const { data } = await response.json();
    expect(data).toHaveLength(1);
    expect(data[0]).toMatchObject({ id: "clone-a", lang: "Custom" });
    expect(data[0].model.endsWith("/clone-a")).toBe(true);
  });

  it("reads the China account from its fixed origin", async () => {
    own("clone-a", "id-a", { provider: "minimax-cn", connectionId: "cn-1" });
    expect(await ids(await publicList("?provider=minimax-cn", { headers: bearer("key-a") }))).toEqual(["English_narrator", "clone-a"]);
    expect(m.fetch.mock.calls[0][0]).toBe("https://api.minimaxi.com/v1/get_voice");
    expect(sentAuthorization()).toEqual([`Bearer ${SECRET}-cn-1`]);
  });

  it.each([
    ["header admin key", { headers: bearer("key-admin") }],
    ["x-api-key admin key", { headers: { "x-api-key": "key-admin" } }],
    ["query admin key", {}, "&key=key-admin"],
  ])("keeps a %s to its own voices; console entries stay hidden", async (_name, options, query = "") => {
    expect(await ids(await publicList(`?provider=minimax${query}`, options))).toEqual(["English_narrator", "clone-admin"]);
  });

  it("lets the CLI see recorded owners but never unrecorded console voices", async () => {
    const cli = { headers: { "x-9r-cli-token": "cli-token-value" } };
    expect(await ids(await publicList("?provider=minimax", cli))).toEqual(["English_narrator", "clone-a", "clone-admin", "clone-b", "gen-local"]);
    // Dashboard catalogue authority is distinct: the management route lists console entries.
    expect(await dashboardIds(await dashboardList("", cli))).toEqual(["English_narrator", "clone-a", "clone-admin", "clone-b", "console-only", "gen-local"]);
  });

  it("uses the credential the resolver accepted, in precedence order", async () => {
    expect(await ids(await publicList("?provider=minimax", { headers: { ...bearer("stale-unknown"), "x-api-key": "key-a" } }))).toEqual(["English_narrator", "clone-a"]);
    expect(await ids(await publicList("?provider=minimax", { headers: { ...bearer("key-b"), "x-api-key": "key-a" } }))).toEqual(["English_narrator", "clone-b"]);
    expect(await ids(await publicList("?provider=minimax&key=key-admin", { headers: bearer("key-a") }))).toEqual(["English_narrator", "clone-a"]);
  });

  it.each([
    ["unknown", bearer("nope"), "Invalid API key"],
    ["revoked", bearer("key-off"), "Invalid API key"],
    ["expired", bearer("key-expired"), "Invalid API key"],
    ["missing", {}, "Missing API key"],
  ])("rejects a remote %s key before any account or catalog work", async (_name, headers, message) => {
    const response = await publicList("?provider=minimax", { headers });
    expect(response.status).toBe(401);
    const text = await response.text();
    expect(text).not.toContain(SECRET);
    // A guard denial may answer first; when the route answers, the reason is exact.
    let body = null;
    try { body = JSON.parse(text); } catch { body = null; }
    if (body?.error?.type === "server_error") expect(body.error.message).toBe(message);
    expect(m.lookups).not.toHaveBeenCalled();
    expect(m.fetch).not.toHaveBeenCalled();
    expect(m.loopback).not.toHaveBeenCalled();
  });

  it("rejects a keyless remote caller even when keys are optional", async () => {
    m.settings = { requireApiKey: false, requireLogin: true };
    const response = await publicList("?provider=minimax");
    expect([401, 403]).toContain(response.status);
    const direct = await routes["/api/v1/audio/voices"].GET(new Request("http://gateway.example/v1/audio/voices?provider=minimax", { headers: { host: "gateway.example" } }));
    expect(await failure(direct, 401)).toBe("Missing API key");
    expect(m.lookups).not.toHaveBeenCalled();
    expect(m.fetch).not.toHaveBeenCalled();
  });

  it("rejects invalid stored keys at the route itself", async () => {
    const { GET } = routes["/api/v1/audio/voices"];
    for (const [headers, message] of [[bearer("key-expired"), "Invalid API key"], [{}, "Missing API key"]]) {
      expect(await failure(await GET(new Request("http://gateway.example/v1/audio/voices?provider=minimax", { headers })), 401)).toBe(message);
    }
    expect(m.lookups).not.toHaveBeenCalled();
    expect(m.fetch).not.toHaveBeenCalled();
  });

  it("keeps a keyless local caller as the local owner when keys are optional", async () => {
    m.settings = { requireApiKey: false, requireLogin: true };
    expect(await ids(await publicList("?provider=minimax", { local: true }))).toEqual(["English_narrator", "gen-local"]);
    m.settings = { requireApiKey: true, requireLogin: true };
    expect(await failure(await routes["/api/v1/audio/voices"].GET(new NextRequest("http://localhost:20128/v1/audio/voices?provider=minimax", {
      headers: { host: "localhost:20128", "x-9r-peer-token": PEER_TOKEN, "x-9r-real-ip": "127.0.0.1" },
    })), 401)).toBe("Missing API key");
  });

  it("selects only accounts the accepted key may read and honors a readable pin", async () => {
    m.scopes.set("id-a", ["conn-2"]);
    own("clone-a", "id-a", { connectionId: "conn-2" });
    expect(await ids(await publicList("?provider=minimax", { headers: bearer("key-a") }))).toEqual(["English_narrator", "clone-a"]);
    expect(sentAuthorization()).toEqual([`Bearer ${SECRET}-conn-2`]);

    m.scopes.clear();
    expect(await ids(await publicList("?provider=minimax", { headers: { ...bearer("key-a"), "x-connection-id": "conn-2" } }))).toEqual(["English_narrator", "clone-a"]);
    expect(sentAuthorization().at(-1)).toBe(`Bearer ${SECRET}-conn-2`);
  });

  it.each([["restricted away", "conn-1"], ["unknown", "conn-9"]])("does not switch accounts when the pin is %s", async (_name, pin) => {
    m.scopes.set("id-a", ["conn-2"]);
    expect(await failure(await publicList("?provider=minimax", { headers: { ...bearer("key-a"), "x-connection-id": pin } }), 400)).toBe("No minimax connection found");
    expect(m.fetch).not.toHaveBeenCalled();
    expect(m.loopback).not.toHaveBeenCalled();
  });

  it("gives the query admin key its relation scope, not every account", async () => {
    m.scopes.set("id-admin", ["conn-2"]);
    await publicList("?provider=minimax&key=key-admin");
    expect(sentAuthorization()).toEqual([`Bearer ${SECRET}-conn-2`]);
    await publicList("?provider=minimax", { headers: bearer("key-admin") });
    expect(sentAuthorization().at(-1)).toBe(`Bearer ${SECRET}-conn-1`);
  });

  it("reads through the selected account proxy with the caller signal and no redirects", async () => {
    const controller = new AbortController();
    m.connections = [connection("conn-1", "minimax", { providerSpecificData: { connectionProxyEnabled: true, connectionProxyUrl: PROXY_URL } })];
    expect((await publicList("?provider=minimax", { headers: bearer("key-a"), signal: controller.signal })).status).toBe(200);
    const [url, options, proxyOptions] = m.fetch.mock.calls[0];
    expect(url).toBe("https://api.minimax.io/v1/get_voice");
    expect(options).toMatchObject({ method: "POST", redirect: "error", body: JSON.stringify({ voice_type: "all" }) });
    expect(proxyOptions).toMatchObject({ connectionProxyEnabled: true, connectionProxyUrl: PROXY_URL });
    expect(options.signal.aborted).toBe(false);
    controller.abort();
    expect(options.signal.aborted).toBe(true);
  });

  it("answers 499 when the caller cancels the catalog read", async () => {
    const controller = new AbortController();
    m.fetch.mockImplementation(async () => {
      controller.abort();
      throw new DOMException(`aborted via ${PROXY_URL}`, "AbortError");
    });
    expect(await failure(await publicList("?provider=minimax", { headers: bearer("key-a"), signal: controller.signal }), 499)).toBe("Request aborted");
  });

  it("does not leak credential, proxy or upstream body material", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    m.connections = [connection("conn-1", "minimax", { providerSpecificData: { connectionProxyEnabled: true, connectionProxyUrl: PROXY_URL } })];
    m.fetch.mockRejectedValueOnce(new Error(`connect ${PROXY_URL} with ${SECRET}-conn-1 failed`));
    expect(await failure(await publicList("?provider=minimax", { headers: bearer("key-a") }), 502)).toBe("Failed to fetch MiniMax voices");
    expect(JSON.stringify(log.mock.calls)).not.toContain("proxy-pass");
    expect(JSON.stringify(log.mock.calls)).not.toContain(SECRET);

    m.fetch.mockResolvedValueOnce(new Response(`<html>${SECRET}-conn-1</html>`, { status: 500 }));
    expect(await failure(await publicList("?provider=minimax", { headers: bearer("key-a") }), 502)).toBe("MiniMax API 500: Failed");
    m.fetch.mockResolvedValueOnce(new Response("not json", { status: 200 }));
    await failure(await publicList("?provider=minimax", { headers: bearer("key-a") }), 502);
    log.mockRestore();
  });

  it.each([
    ["account lookup", () => { m.onLookup = () => { m.epoch = "e2"; }; }, 0],
    ["catalog read", () => m.fetch.mockImplementation(async () => { m.epoch = "e2"; return new Response(JSON.stringify(catalog())); }), 1],
    ["ownership filter", () => { m.onOwnerRead = () => { m.epoch = "e2"; }; }, 1],
  ])("keeps the admitted epoch when it is retired during the %s", async (_name, arrange, dispatches) => {
    arrange();
    expect(await failure(await publicList("?provider=minimax", { headers: bearer("key-a") }), 403)).toBe("Stale or missing billing epoch");
    expect(m.fetch).toHaveBeenCalledTimes(dispatches);
  });

  it("still denies the same ordinary key on dashboard management routes", async () => {
    for (const [target, method] of [
      ["/api/media-providers/tts/minimax/voices", "GET"],
      ["/api/media-providers/tts/elevenlabs/voices", "GET"],
      ["/api/providers", "POST"],
      ["/api/keys", "POST"],
    ]) {
      const response = await send(target, { headers: bearer("key-a"), method });
      expect([401, 403]).toContain(response.status);
    }
    expect(m.lookups).not.toHaveBeenCalled();
    expect(m.fetch).not.toHaveBeenCalled();
  });
});

// Original loopback-forwarding assertions, kept for providers that still use the
// internal list call. MiniMax reads its catalog directly (covered above).
describe("public /v1/audio/voices loopback forwarding for other providers (#2814)", () => {
  const { GET } = routes["/api/v1/audio/voices"];
  const request = (query, init) => new Request(`http://public.example/v1/audio/voices${query}`, init);
  const internalCall = () => global.fetch.mock.calls[0];
  beforeEach(() => {
    global.fetch = vi.fn(async () => Response.json({ byLang: { Custom: { voices: [{ id: "clone-a", name: "A", lang: "Custom" }] } } }));
  });

  it.each(["elevenlabs", "deepgram"])("forwards the account pin and credentials for %s", async (provider) => {
    const headers = {
      authorization: "Bearer key-a", "x-api-key": "key-b", "x-goog-api-key": "key-c", "x-9r-cli-token": "cli",
      "x-connection-id": "conn-2", cookie: "auth_token=session", origin: "http://evil.example",
    };
    const response = await GET(request(`?provider=${provider}&key=query-key`, { headers }));

    expect(response.status).toBe(200);
    expect((await response.json()).data.map((v) => v.id)).toEqual(["clone-a"]);
    const [url, options] = internalCall();
    expect(url.hostname).toBe("127.0.0.1");
    expect(url.pathname).toBe(`/api/media-providers/tts/${provider}/voices`);
    expect(url.searchParams.get("provider")).toBe(null);
    expect(url.searchParams.get("key")).toBe("query-key");
    expect(Object.fromEntries(options.headers)).toEqual({
      authorization: "Bearer key-a", "x-api-key": "key-b", "x-goog-api-key": "key-c", "x-9r-cli-token": "cli", "x-connection-id": "conn-2",
    });
    expect(m.fetch).not.toHaveBeenCalled();
  });

  it("adds no pin or credential the caller did not send", async () => {
    await GET(request("?provider=elevenlabs"));
    expect(Object.fromEntries(internalCall()[1].headers)).toEqual({});
  });

  it("cancels the internal list call with the caller's request", async () => {
    const controller = new AbortController();
    let forwarded;
    global.fetch = vi.fn((_url, options) => new Promise((_resolve, reject) => {
      forwarded = options.signal;
      options.signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true });
      controller.abort();
    }));
    const response = await GET(request("?provider=elevenlabs", { signal: controller.signal }));
    expect(forwarded.aborted).toBe(true);
    expect(response.status).toBe(502);
  });

  it("passes an inaccessible pin error through without retrying another account", async () => {
    global.fetch = vi.fn(async () => Response.json({ error: "No elevenlabs connection found" }, { status: 400 }));
    const response = await GET(request("?provider=elevenlabs", { headers: { "x-connection-id": "conn-9" } }));
    expect(response.status).toBe(400);
    expect((await response.json()).error.message).toBe("No elevenlabs connection found");
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });
});
