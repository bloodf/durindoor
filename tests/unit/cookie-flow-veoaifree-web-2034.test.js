// Offline integration for #2034: real Veo descriptor, extension, handlers and repository.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { createBetterSqliteAdapter } from "../../src/lib/db/adapters/betterSqliteAdapter.js";
import { MIGRATIONS } from "../../src/lib/db/migrations/index.js";
import { applyVersionedMigrations } from "../../src/lib/db/migrate.js";
import { parsePairing, preflightPermissions, runCapture, confirmationFor } from "../../extensions/provider-cookie-capture/capture.js";
import { getVideoGenerationAdapter } from "../../open-sse/handlers/videoProviders/index.js";
import { createVeoAiFreeVideoAdapter } from "../../open-sse/services/providerParity/native-veoaifree-web-video/index.js";

const state = vi.hoisted(() => ({ getAdapter: vi.fn(), getAdapterSync: vi.fn(), access: vi.fn(), operator: vi.fn(), origin: vi.fn() }));
vi.mock("@/lib/db/driver.js", () => ({ getAdapter: state.getAdapter, getAdapterSync: state.getAdapterSync }));
vi.mock("@/dashboardGuard", () => ({ canAccessManagementApi: state.access, isOperatorRequest: state.operator, hasExactRequestOrigin: state.origin }));
vi.mock("@/lib/localDb", async () => ({ ...(await import("../../src/lib/db/repos/connectionsRepo.js")), getProviderNodeById: vi.fn(), getProviderNodes: vi.fn(), getProxyPoolById: vi.fn() }));
import { POST as pair } from "../../src/app/api/providers/cookie-import/pairing/route.js";
import { POST as importCookies } from "../../src/app/api/providers/cookie-import/route.js";
import { clearPairings } from "../../src/lib/providers/cookieImport/pairing.js";
import { getProviderConnectionById } from "../../src/lib/db/repos/connectionsRepo.js";

const dashboard = "https://dashboard.example";
const origin = "https://veoaifree.com";
const name = `wordpress_logged_in_${"a".repeat(32)}`;
const secret = "synthetic-veo-session";
let db, logs;
const request = (url, body, headers = {}) => new NextRequest(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
async function issue(target) {
  const response = await pair(request(`${dashboard}/api/providers/cookie-import/pairing`, { provider: "veoaifree-web", ...target }, { origin: dashboard, "x-9r-cli-token": "operator-one" }));
  expect(response.status).toBe(201);
  return (await response.json()).pairing;
}
const send = (token, body) => importCookies(request(`${dashboard}/api/providers/cookie-import`, body, { "x-durindoor-pairing-token": token }));
const body = (value = secret) => ({ provider: "veoaifree-web", origin, cookies: [{ name, value, domain: "veoaifree.com", secure: true }] });
beforeEach(() => {
  vi.stubEnv("BASE_URL", dashboard);
  db = createBetterSqliteAdapter(":memory:");
  db.exec("CREATE TABLE _meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
  applyVersionedMigrations(db, MIGRATIONS);
  state.getAdapter.mockResolvedValue(db); state.getAdapterSync.mockReturnValue(db);
  state.access.mockResolvedValue(true); state.operator.mockResolvedValue(true); state.origin.mockReturnValue(true);
  clearPairings();
  logs = ["log", "info", "warn", "error", "debug"].map((method) => vi.spyOn(console, method).mockImplementation(() => {}));
});
afterEach(() => { db.close(); clearPairings(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it("captures through a real pairing into SQLite and sends the selected stored session to the registered video transport", async () => {
  const pairing = await issue({ action: "create", name: "Veo A" });
  expect(pairing.contract).toEqual({ origin, cookieNames: [], cookiePrefixes: [], hashedCookiePrefixes: ["wordpress_logged_in_"] });
  const parsed = parsePairing(JSON.stringify({ pairing }));
  expect(parsed.ok).toBe(true);
  parsed.plan.tabId = 7;
  const held = new Set();
  const permissionNames = (q) => [...(q.permissions || []), ...(q.origins || [])];
  const getAll = vi.fn(async () => [{ ...body().cookies[0], storeId: "store-7" }, { name: "wordpress_test_cookie", value: "synthetic-noise", domain: "veoaifree.com", secure: true, storeId: "store-7" }]);
  const chrome = {
    tabs: { query: async () => [{ id: 7, url: `${origin}/` }], get: async (id) => ({ id, url: `${origin}/` }) },
    permissions: { contains: async (q) => permissionNames(q).every((v) => held.has(v)), request: async (q) => { permissionNames(q).forEach((v) => held.add(v)); return true; }, remove: async () => true },
    cookies: { getAllCookieStores: async () => [{ id: "store-7", tabIds: [7] }], getAll },
  };
  await preflightPermissions(chrome, parsed.plan);
  let imported;
  const capture = await runCapture({ chrome, plan: parsed.plan, confirmed: confirmationFor(parsed.plan), fetch: async (url, init) => {
    imported = await importCookies(new NextRequest(url, init));
    return imported.clone();
  } });
  expect(capture.ok).toBe(true);
  expect(getAll).toHaveBeenCalledWith({ url: `${origin}/`, storeId: "store-7" });
  const result = await imported.json();
  expect(JSON.stringify([capture, result])).not.toContain(secret);
  const saved = await getProviderConnectionById(result.connection.id);
  expect(saved).toMatchObject({ provider: "veoaifree-web", authType: "apikey", apiKey: `${name}=${secret}` });
  expect(db.all("SELECT data FROM providerConnections")[0].data).not.toContain(secret);
  expect(getVideoGenerationAdapter("veoaifree-web")).toBeTruthy();
  const responses = ['nonce":"abc123"', "scene", "https://cdn.example.com/video.mp4"];
  const fetch = vi.fn(async () => new Response(responses.shift()));
  vi.stubGlobal("fetch", fetch);
  // Same implementation as the registered adapter, with polling delay removed for this offline test.
  const video = await createVeoAiFreeVideoAdapter({ pollIntervalMs: 0 }).generate({ model: "veo", body: { prompt: "rain" }, credentials: saved });
  expect(video.success).toBe(true);
  expect(fetch.mock.calls[0][1].headers.Cookie).toBeUndefined();
  expect(fetch.mock.calls[1][1].headers.Cookie).toBe(`${name}=${secret}`);
  expect(fetch.mock.calls[2][1].headers.Cookie).toBe(`${name}=${secret}`);
  expect(JSON.stringify(logs.flatMap((spy) => spy.mock.calls))).not.toContain(secret);
});

it("binds replacement to one Veo connection and refuses foreign or expired input without leaking it", async () => {
  const a = await issue({ action: "create", name: "A" });
  const b = await issue({ action: "create", name: "B" });
  const ar = await (await send(a.token, body("synthetic-a"))).json();
  const br = await (await send(b.token, body("synthetic-b"))).json();
  const update = await issue({ action: "update", connectionId: ar.connection.id });
  const beforeMismatch = db.all("SELECT id, data FROM providerConnections ORDER BY id");
  const mismatch = await send(update.token, { ...body(), connectionId: br.connection.id });
  expect(mismatch.status).toBe(409);
  expect(db.all("SELECT id, data FROM providerConnections ORDER BY id")).toEqual(beforeMismatch);
  const valid = await issue({ action: "update", connectionId: ar.connection.id });
  expect((await send(valid.token, { ...body(), connectionId: ar.connection.id })).status).toBe(200);
  expect((await getProviderConnectionById(ar.connection.id)).apiKey).toBe(`${name}=${secret}`);
  expect((await getProviderConnectionById(br.connection.id)).apiKey).toBe(`${name}=synthetic-b`);
  for (const bad of [{ ...body(), origin: "https://www.veoaifree.com" }, { ...body(), cookies: [{ ...body().cookies[0], expirationDate: 1 }] }]) {
    const p = await issue({ action: "create", name: "Rejected" });
    const before = db.all("SELECT id, data FROM providerConnections ORDER BY id");
    const res = await send(p.token, bad);
    expect(res.status).toBe(400);
    expect(db.all("SELECT id, data FROM providerConnections ORDER BY id")).toEqual(before);
    expect(JSON.stringify(await res.json())).not.toContain(secret);
  }
  expect(JSON.stringify(logs.flatMap((spy) => spy.mock.calls))).not.toContain(secret);
});

it("imports each dashboard input and dispatches the pinned session through the public video route", async () => {
  const { cookiePublicFlow2034 } = await import("./helpers/cookiePublicFlow2034.js");
  const { buildImportCandidates, parseCookieHeaderValue, parseCurlCommand, parseHarDocument } = await import("../../src/shared/utils/cookieImportParser.js");
  const flow = await cookiePublicFlow2034("veoaifree-web");
  try {
    const formats = [
      ["header", parseCookieHeaderValue(`Cookie: ${name}=synthetic-header`)],
      ["curl", parseCurlCommand(`curl '${origin}/' -H 'Cookie: ${name}=synthetic-curl'`)],
      ["har", parseHarDocument(JSON.stringify({ log: { entries: [{ request: { url: `${origin}/`, headers: [], cookies: [{ name, value: "synthetic-har" }] } }] } }))],
    ];
    const accounts = [];
    for (const [kind, parsed] of formats) {
      expect(parsed.ok).toBe(true);
      const pairing = await flow.issue({ action: "create", name: `Veo ${kind}` });
      const candidates = buildImportCandidates({ kind, parsed }, pairing.contract);
      expect(candidates.ok).toBe(true);
      const response = await flow.submit(pairing, { ...candidates.candidates[0], name: `Veo ${kind}` });
      expect(response.status).toBe(201);
      const text = await response.text();
      expect(text).not.toContain(`synthetic-${kind}`);
      const saved = await flow.db.getProviderConnectionById(JSON.parse(text).connection.id);
      expect(saved.apiKey).toBe(`${name}=synthetic-${kind}`);
      accounts.push(saved);
    }
    const client = await flow.db.createApiKey("synthetic client", "synthetic-machine");
    await flow.db.updateSettings({ requireApiKey: true });
    const firstProxy = await flow.bind(accounts[0].id, "veo-a");
    const secondProxy = await flow.bind(accounts[1].id, "veo-b");
    const { POST } = await import("../../src/app/api/v1/video/generations/route.js");
    flow.network.mockResolvedValueOnce(new Response('nonce":"abcdef"')).mockResolvedValueOnce(new Response("rate-limit-exceed"));
    const response = await POST(new Request("https://dashboard.example/api/v1/video/generations", {
      method: "POST", headers: { "content-type": "application/json", "x-connection-id": accounts[1].id, authorization: `Bearer ${client.key}` },
      body: JSON.stringify({ model: "veo-free/veo", prompt: "synthetic rain" }),
    }));
    const output = await response.text();
    expect(response.status).toBe(429);
    expect(response.headers.get("x-durindoor-accepted-job")).toBe("1");
    expect(output).not.toContain("synthetic-curl");
    expect(flow.network).toHaveBeenCalledTimes(2);
    expect(flow.network.mock.calls.every(([, init]) => init.dispatcher === secondProxy)).toBe(true);
    expect(flow.network.mock.calls.some(([, init]) => init.dispatcher === firstProxy)).toBe(false);
    expect(flow.network.mock.calls[1][1].headers.Cookie).toBe(`${name}=synthetic-curl`);
    expect(JSON.stringify(flow.network.mock.calls)).not.toContain("synthetic-header");
    flow.network.mockReset();
    flow.network.mockResolvedValueOnce(new Response('nonce":"abc123"'))
      .mockResolvedValueOnce(new Response("synthetic-scene"))
      .mockResolvedValueOnce(new Response("https://cdn.example.com/video.mp4"));
    const success = await POST(new Request("https://dashboard.example/api/v1/video/generations", {
      method: "POST", headers: { "content-type": "application/json", "x-connection-id": accounts[0].id, authorization: `Bearer ${client.key}` },
      body: JSON.stringify({ model: "veo-free/veo", prompt: "synthetic rain" }),
    }));
    expect(success.status).toBe(200);
    expect(await success.json()).toMatchObject({ data: [{ url: "https://cdn.example.com/video.mp4", type: "video" }] });
    expect(flow.network).toHaveBeenCalledTimes(3);
    expect(flow.network.mock.calls.every(([, init]) => init.dispatcher === firstProxy)).toBe(true);
    expect(flow.network.mock.calls[1][1].headers.Cookie).toBe(`${name}=synthetic-header`);
    expect(flow.network.mock.calls[2][1].headers.Cookie).toBe(`${name}=synthetic-header`);
    expect(new URLSearchParams(flow.network.mock.calls[2][1].body).get("sceneData")).toBe("synthetic-scene");
    const thirdProxy = await flow.bind(accounts[2].id, "veo-c");
    const controller = new AbortController();
    flow.network.mockReset();
    flow.network.mockResolvedValueOnce(new Response('nonce":"abc123"'))
      .mockImplementationOnce(async () => { controller.abort(); throw new Error("synthetic interruption"); });
    const interrupted = await POST(new Request("https://dashboard.example/api/v1/video/generations", {
      method: "POST", headers: { "content-type": "application/json", "x-connection-id": accounts[2].id, authorization: `Bearer ${client.key}` },
      body: JSON.stringify({ model: "veo-free/veo", prompt: "synthetic rain" }), signal: controller.signal,
    }));
    expect(interrupted.status).toBe(499);
    expect(interrupted.headers.get("x-durindoor-accepted-job")).toBe("1");
    expect(flow.network).toHaveBeenCalledTimes(2);
    expect(flow.network.mock.calls.every(([, init]) => init.dispatcher === thirdProxy)).toBe(true);
    expect(flow.network.mock.calls[1][1].headers.Cookie).toBe(`${name}=synthetic-har`);
    const list = await (await flow.list()).text();
    expect(list).not.toContain("synthetic-header");
    expect(list).not.toContain("synthetic-curl");
    expect(list).not.toContain("synthetic-har");
    expect(JSON.stringify(flow.logs.flatMap((spy) => spy.mock.calls))).not.toContain("synthetic-curl");
  } finally { await flow.close(); }
}, 90000);

it("rejects unauthorized video requests and malformed vendor frames without a success terminal or replay", async () => {
  const { cookiePublicFlow2034 } = await import("./helpers/cookiePublicFlow2034.js");
  const flow = await cookiePublicFlow2034("veoaifree-web");
  try {
    const a = await flow.imported({ action: "create", name: "A" }, body("synthetic-private-a"));
    const b = await flow.imported({ action: "create", name: "B" }, body("synthetic-private-b"));
    const proxyA = await flow.bind(a.id, "failure-a");
    await flow.bind(b.id, "failure-b");
    const client = await flow.db.createApiKey("scoped", "machine-a", [], null, null, { providerConnectionIds: [a.id] });
    await flow.db.updateSettings({ requireApiKey: true });
    const { POST } = await import("../../src/app/api/v1/video/generations/route.js");
    const dispatch = (key, id = a.id) => POST(new Request("https://dashboard.example/api/v1/video/generations", {
      method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${key}`, "x-connection-id": id },
      body: JSON.stringify({ model: "veo-free/veo", prompt: "synthetic rain" }),
    }));
    const invalid = await dispatch("synthetic-invalid");
    expect(invalid.status).toBe(401);
    const foreign = await dispatch(client.key, b.id);
    expect(foreign.status).toBeGreaterThanOrEqual(400);
    expect(flow.network).not.toHaveBeenCalled();
    for (const [index, frame] of ["<html>login page</html>", "0", "error synthetic-private-a"].entries()) {
      const row = index === 0 ? a : await flow.imported({ action: "create", name: `failure ${index}` }, body("synthetic-private-a"));
      const route = index === 0 ? proxyA : await flow.bind(row.id, `failure-${index}`);
      const scoped = index === 0 ? client : await flow.db.createApiKey(`scoped ${index}`, `machine-${index}`, [], null, null, { providerConnectionIds: [row.id] });
      flow.network.mockReset();
      flow.network.mockResolvedValueOnce(new Response('nonce":"abcdef"')).mockResolvedValueOnce(new Response(frame));
      const response = await dispatch(scoped.key, row.id);
      const text = await response.text();
      expect(response.status).toBeGreaterThanOrEqual(400);
      expect(response.headers.get("x-durindoor-accepted-job")).toBe("1");
      expect(text).not.toContain("synthetic-private-a");
      expect(text).not.toContain('"data"');
      expect(flow.network).toHaveBeenCalledTimes(2);
      expect(flow.network.mock.calls.every(([, init]) => init.dispatcher === route)).toBe(true);
      expect(flow.network.mock.calls[1][1].headers.Cookie).toBe(`${name}=synthetic-private-a`);
    }
    const stalled = await flow.imported({ action: "create", name: "stalled" }, body("synthetic-stalled"));
    const stalledProxy = await flow.bind(stalled.id, "stalled");
    const stalledKey = await flow.db.createApiKey("stalled", "machine-stalled", [], null, null, { providerConnectionIds: [stalled.id] });
    flow.network.mockReset();
    flow.network.mockResolvedValueOnce(new Response('nonce":"abcdef"'))
      .mockResolvedValueOnce(new Response(new ReadableStream({ start() {} })));
    const timedOut = await dispatch(stalledKey.key, stalled.id);
    expect(timedOut.status).toBe(504);
    expect(timedOut.headers.get("x-durindoor-accepted-job")).toBe("1");
    expect(await timedOut.text()).not.toContain("synthetic-stalled");
    expect(flow.network).toHaveBeenCalledTimes(2);
    expect(flow.network.mock.calls.every(([, init]) => init.dispatcher === stalledProxy)).toBe(true);
    const observable = JSON.stringify([await (await flow.list()).text(), flow.logs.flatMap((spy) => spy.mock.calls)]);
    for (const value of [client.key, "synthetic-private-a", "synthetic-private-b"]) expect(observable).not.toContain(value);
  } finally { await flow.close(); }
}, 90000);

it("attributes an interrupted submit once to the pinned account and refuses foreign operators", async () => {
  const { cookiePublicFlow2034 } = await import("./helpers/cookiePublicFlow2034.js");
  const flow = await cookiePublicFlow2034("veoaifree-web");
  try {
    const a = await flow.imported({ action: "create", name: "receipt A" }, body("synthetic-receipt-a"));
    const b = await flow.imported({ action: "create", name: "receipt B" }, body("synthetic-receipt-b"));
    const proxyA = await flow.bind(a.id, "receipt-a");
    const proxyB = await flow.bind(b.id, "receipt-b");
    const before = global._dbAdapter.instance.all("SELECT id, data FROM providerConnections ORDER BY id");
    for (const target of [{ action: "create", name: "foreign" }, { action: "update", connectionId: a.id }]) {
      const denied = await flow.pairResponse(target, "synthetic-foreign-operator");
      expect(denied.status).toBe(403);
      expect(await denied.text()).not.toContain("synthetic-receipt-a");
    }
    expect(global._dbAdapter.instance.all("SELECT id, data FROM providerConnections ORDER BY id")).toEqual(before);
    const client = await flow.db.createApiKey("receipt client", "receipt machine");
    await flow.db.updateSettings({ requireApiKey: true });
    const { POST } = await import("../../src/app/api/v1/video/generations/route.js");
    const controller = new AbortController();
    flow.network.mockResolvedValueOnce(new Response('nonce":"abc123"'))
      .mockImplementationOnce(async () => { controller.abort(); throw new Error("synthetic-receipt-a"); });
    const response = await POST(new Request("https://dashboard.example/api/v1/video/generations", {
      method: "POST", headers: { "content-type": "application/json", "x-connection-id": a.id, authorization: `Bearer ${client.key}` },
      body: JSON.stringify({ model: "veo-free/veo", prompt: "synthetic rain" }), signal: controller.signal,
    }));
    expect(response.status).toBe(499);
    expect(response.headers.get("x-durindoor-accepted-job")).toBe("1");
    const responseText = await response.text();
    expect(flow.network).toHaveBeenCalledTimes(2);
    expect(flow.network.mock.calls.map(([, init]) => init.method)).toEqual(["GET", "POST"]);
    expect(flow.network.mock.calls.every(([, init]) => init.dispatcher === proxyA)).toBe(true);
    expect(flow.network.mock.calls.some(([, init]) => init.dispatcher === proxyB)).toBe(false);
    const rows = global._dbAdapter.instance.all("SELECT * FROM usageHistory WHERE endpoint = ?", ["/v1/video/generations"]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ connectionId: a.id, cost: null, status: "accepted" });
    expect(JSON.parse(rows[0].meta)).toMatchObject({ costStatus: "unknown", costSource: "accepted-job", jobState: "submit-unknown" });
    expect(rows[0].usageEventId).toBeTruthy();
    const observable = JSON.stringify([responseText, await (await flow.list()).text(), flow.logs.flatMap((spy) => spy.mock.calls)]);
    for (const value of [client.key, "synthetic-receipt-a", "synthetic-receipt-b"]) expect(observable).not.toContain(value);
  } finally { await flow.close(); }
}, 90000);

it("falls back to the second account only after a pre-submit refusal", async () => {
  const { cookiePublicFlow2034 } = await import("./helpers/cookiePublicFlow2034.js");
  const flow = await cookiePublicFlow2034("veoaifree-web");
  try {
    const a = await flow.imported({ action: "create", name: "fallback A" }, body("synthetic-fallback-a"));
    const b = await flow.imported({ action: "create", name: "fallback B" }, body("synthetic-fallback-b"));
    await flow.db.updateProviderConnection(a.id, { priority: 1 });
    await flow.db.updateProviderConnection(b.id, { priority: 2 });
    const proxyA = await flow.bind(a.id, "fallback-a");
    const proxyB = await flow.bind(b.id, "fallback-b");
    const client = await flow.db.createApiKey("fallback client", "fallback machine");
    await flow.db.updateSettings({ requireApiKey: true });
    const { POST } = await import("../../src/app/api/v1/video/generations/route.js");
    flow.network.mockResolvedValueOnce(new Response("refused", { status: 401 }))
      .mockResolvedValueOnce(new Response('nonce":"abc123"'))
      .mockResolvedValueOnce(new Response("synthetic-scene"))
      .mockResolvedValueOnce(new Response("https://cdn.example.com/video.mp4"));
    const response = await POST(new Request("https://dashboard.example/api/v1/video/generations", {
      method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${client.key}` },
      body: JSON.stringify({ model: "veo-free/veo", prompt: "synthetic rain" }),
    }));
    expect(flow.network.mock.calls[0][1]).toMatchObject({ method: "GET", dispatcher: proxyA });
    expect(response.status).toBe(200);
    expect(flow.network.mock.calls.map(([, init]) => init.dispatcher)).toEqual([proxyA, proxyB, proxyB, proxyB]);
    expect(flow.network.mock.calls.map(([, init]) => init.method)).toEqual(["GET", "GET", "POST", "POST"]);
    expect(flow.network.mock.calls[2][1].headers.Cookie).toBe(`${name}=synthetic-fallback-b`);
  } finally { await flow.close(); }
}, 90000);

/**
 * Shared setup for the account-selection cases below: two stored sessions on
 * the real repository, each behind its own strict proxy, A ordered before B,
 * and a stored client key presented on every public video request.
 */
async function twoAccountVideoFlow(label, keyScope = null) {
  const { cookiePublicFlow2034 } = await import("./helpers/cookiePublicFlow2034.js");
  const flow = await cookiePublicFlow2034("veoaifree-web");
  const a = await flow.imported({ action: "create", name: `${label} A` }, body(`synthetic-${label}-a`));
  const b = await flow.imported({ action: "create", name: `${label} B` }, body(`synthetic-${label}-b`));
  await flow.db.updateProviderConnection(a.id, { priority: 1 });
  await flow.db.updateProviderConnection(b.id, { priority: 2 });
  const proxyA = await flow.bind(a.id, `${label}-a`);
  const proxyB = await flow.bind(b.id, `${label}-b`);
  const client = await flow.db.createApiKey(`${label} client`, `machine-${label}`, [], null, null, keyScope ? keyScope(a, b) : undefined);
  await flow.db.updateSettings({ requireApiKey: true });
  const { POST } = await import("../../src/app/api/v1/video/generations/route.js");
  const videos = await import("../../src/app/api/v1/videos/[[...path]]/route.js");
  const { getAdapter } = await import("@/lib/db/driver.js");
  const sql = await getAdapter();
  const responses = [];
  // Every response body and header is kept for the final redaction sweep.
  const keep = async (response) => { responses.push(`${response.status} ${JSON.stringify([...response.headers])} ${await response.clone().text()}`); return response; };
  const generate = ({ id, signal, key = client.key, payload = { model: "veo-free/veo", prompt: "synthetic rain" } } = {}) => POST(new Request("https://dashboard.example/api/v1/video/generations", {
    method: "POST", headers: { "content-type": "application/json", ...(key ? { authorization: `Bearer ${key}` } : {}), ...(id ? { "x-connection-id": id } : {}) },
    body: JSON.stringify(payload), signal,
  })).then(keep);
  const usageRows = () => sql.all("SELECT connectionId, apiKeyId, endpoint, cost, status, meta, model, comboName FROM usageHistory WHERE provider = ? ORDER BY id", ["veoaifree-web"]);
  const calls = () => flow.network.mock.calls.map(([url, init]) => ({ url: String(url), method: init.method, proxy: init.dispatcher?.label ?? null, cookie: init.headers?.Cookie ?? null, action: init.body ? new URLSearchParams(init.body).get("actionType") : null }));
  return { flow, a, b, proxyA, proxyB, client, generate, videos, sql, usageRows, calls, keep, responses };
}

it("moves to B only after A refuses before submission and never resubmits accepted or uncertain work", async () => {
  const ctx = await twoAccountVideoFlow("fallback");
  const { flow, a, b, client, generate, usageRows, calls } = ctx;
  try {
    // A safe refusal: A's nonce page GET is anonymous and nothing billable was sent,
    // so the same unpinned request moves to B. B accepts the submit, then answers
    // with a malformed frame, which ends the request on B.
    flow.network.mockResolvedValueOnce(new Response("synthetic denial", { status: 401 }))
      .mockResolvedValueOnce(new Response('nonce":"abcdef"')).mockResolvedValueOnce(new Response("<html>synthetic</html>"));
    const uncertain = await generate();
    expect(uncertain.status).toBe(502);
    expect(uncertain.headers.get("x-durindoor-accepted-job")).toBe("1");
    expect(await uncertain.clone().text()).not.toContain('"data"');
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(Object.keys(await flow.db.getProviderConnectionById(a.id))).toContain("modelLock_veo");
    expect(calls()).toEqual([
      { url: origin, method: "GET", proxy: "fallback-a", cookie: null, action: null },
      { url: origin, method: "GET", proxy: "fallback-b", cookie: null, action: null },
      { url: "https://veoaifree.com/wp-admin/admin-ajax.php", method: "POST", proxy: "fallback-b", cookie: `${name}=synthetic-fallback-b`, action: "full-video-generate" },
    ]);
    // Exactly one durable usage event, on the account that took the job, with unknown cost.
    const [accepted, ...extra] = usageRows();
    expect(extra).toEqual([]);
    expect(accepted).toMatchObject({ connectionId: b.id, apiKeyId: client.id, endpoint: "/v1/video/generations", status: "accepted", model: "veo" });
    expect(accepted.cost ?? 0).toBe(0);
    expect(JSON.parse(accepted.meta)).toMatchObject({ costStatus: "unknown", costSource: "accepted-job", jobState: "submit-unknown" });

    // Both accounts are now cooling for this model: a further request contacts neither and records nothing.
    flow.network.mockReset();
    const exhausted = await generate();
    expect(exhausted.status).toBeGreaterThanOrEqual(400);
    expect(exhausted.headers.get("x-durindoor-accepted-job")).toBeNull();
    expect(flow.network).not.toHaveBeenCalled();
    expect(usageRows()).toHaveLength(1);

    // A pinned request never substitutes the other account, even when the pinned one is cooling.
    const pinned = await generate({ id: a.id });
    expect(pinned.status).toBeGreaterThanOrEqual(400);
    expect(flow.network).not.toHaveBeenCalled();
    expect(usageRows()).toHaveLength(1);
  } finally { await flow.close(); }
}, 90000);

it("stops the default video route at the first accepted job instead of trying another model or account", async () => {
  const ctx = await twoAccountVideoFlow("route");
  const { flow, a, generate, usageRows, calls } = ctx;
  try {
    await flow.db.updateSettings({ mediaRoutes: { video: ["veo-free/veo", "veo-free/seedance"] } });
    flow.network.mockImplementation(async (url, init) => {
      // The keyless availability probe is the only call without a proxy dispatcher; it carries no session.
      if (!init.dispatcher) return new Response("synthetic probe");
      if (init.method === "GET") return new Response('nonce":"abcdef"');
      return new Response("0");
    });
    const response = await generate({ payload: { prompt: "synthetic rain" } });
    expect(response.status).toBe(502);
    expect(response.headers.get("x-durindoor-accepted-job")).toBe("1");
    const routed = calls().filter((call) => call.proxy);
    expect(routed).toEqual([
      { url: origin, method: "GET", proxy: "route-a", cookie: null, action: null },
      { url: "https://veoaifree.com/wp-admin/admin-ajax.php", method: "POST", proxy: "route-a", cookie: `${name}=synthetic-route-a`, action: "full-video-generate" },
    ]);
    for (const probe of calls().filter((call) => !call.proxy)) expect(probe).toMatchObject({ method: "GET", cookie: null, action: null });
    expect(JSON.stringify(flow.network.mock.calls)).not.toContain("synthetic-route-b");
    const rows = usageRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ connectionId: a.id, status: "accepted", model: "veo", comboName: "media-route:video" });
    expect(JSON.parse(rows[0].meta)).toMatchObject({ costStatus: "unknown", jobState: "submit-unknown" });
  } finally { await ctx.flow.close(); }
}, 90000);

it("records a disconnect during result polling once on the pinned account without polling or resubmitting", async () => {
  const ctx = await twoAccountVideoFlow("poll");
  const { flow, a, generate, usageRows, calls } = ctx;
  try {
    const controller = new AbortController();
    flow.network.mockResolvedValueOnce(new Response('nonce":"abcdef"')).mockImplementationOnce(async () => {
      // The submit is accepted; the caller leaves while the adapter waits to poll.
      setTimeout(() => controller.abort(), 20);
      return new Response("synthetic-scene");
    });
    const response = await generate({ id: a.id, signal: controller.signal });
    expect(response.status).toBe(499);
    expect(response.headers.get("x-durindoor-accepted-job")).toBe("1");
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(calls().map((call) => [call.method, call.proxy, call.action])).toEqual([["GET", "poll-a", null], ["POST", "poll-a", "full-video-generate"]]);
    const rows = usageRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ connectionId: a.id, status: "accepted" });
    expect(JSON.parse(rows[0].meta)).toMatchObject({ costStatus: "unknown", jobState: "accepted" });
    // A caller disconnect says nothing about the account, so it is not cooled.
    expect(Object.keys(await flow.db.getProviderConnectionById(a.id)).some((key) => key.startsWith("modelLock_"))).toBe(false);
  } finally { await flow.close(); }
}, 90000);

it("refuses foreign operators, foreign targets and the unsupported job API before any write or submit, and redacts every surface", async () => {
  const ctx = await twoAccountVideoFlow("guard", (a) => ({ providerConnectionIds: [a.id] }));
  const { flow, a, b, client, generate, videos, sql, usageRows, keep, responses } = ctx;
  try {
    const rows = () => sql.all("SELECT * FROM providerConnections ORDER BY id");
    const jobs = () => sql.all("SELECT key FROM kv WHERE scope = ?", ["mediaJobs"]);
    const foreign = await flow.db.createProviderConnection({ provider: "claude-web", authType: "cookie", name: "foreign", apiKey: "sessionKey=synthetic-foreign" });
    const before = rows();
    // A caller without operator authority cannot pair, and a pairing never targets another provider's row.
    for (const token of ["synthetic-foreign-operator", ""]) {
      const denied = await keep(await flow.pairResponse({ action: "update", connectionId: a.id }, token));
      expect(denied.status).toBeGreaterThanOrEqual(401);
      expect(denied.status).toBeLessThan(404);
    }
    expect((await keep(await flow.pairResponse({ action: "update", connectionId: foreign.id }))).status).toBe(409);
    expect(rows()).toEqual(before);
    // An update pairing replaces only its own row, and its token cannot be replayed.
    const update = await flow.issue({ action: "update", connectionId: a.id });
    expect((await keep(await flow.submit(update, { ...body("synthetic-guard-rotated"), connectionId: a.id }))).status).toBe(200);
    const afterUpdate = rows();
    expect((await flow.db.getProviderConnectionById(a.id)).apiKey).toBe(`${name}=synthetic-guard-rotated`);
    expect((await flow.db.getProviderConnectionById(b.id)).apiKey).toBe(`${name}=synthetic-guard-b`);
    const replay = await keep(await flow.submit(update, { ...body("synthetic-guard-replayed"), connectionId: a.id }));
    expect(replay.status).toBeGreaterThanOrEqual(400);
    expect(rows()).toEqual(afterUpdate);

    // Client keys: missing, scoped to A while pinning B, and the durable job API this sync provider does not serve.
    expect((await generate({ key: null, id: a.id })).status).toBe(401);
    expect((await generate({ id: b.id })).status).toBeGreaterThanOrEqual(400);
    const create = await keep(await videos.POST(new Request("https://dashboard.example/api/v1/videos/generations", {
      method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${client.key}`, "x-connection-id": a.id },
      body: JSON.stringify({ model: "veo-free/veo", prompt: "synthetic rain" }),
    }), { params: Promise.resolve({ path: ["generations"] }) }));
    expect(create.status).toBe(400);
    const poll = (key, id = a.id) => videos.GET(new Request("https://dashboard.example/api/v1/videos/synthetic-job", {
      headers: { ...(key ? { authorization: `Bearer ${key}` } : {}), "x-connection-id": id },
    }), { params: Promise.resolve({ path: ["synthetic-job"] }) }).then(keep);
    expect((await poll(null)).status).toBe(401);
    expect((await poll(client.key)).status).toBe(404);
    expect((await poll(client.key, b.id)).status).toBeGreaterThanOrEqual(403);
    expect(flow.network).not.toHaveBeenCalled();
    expect(usageRows()).toEqual([]);
    expect(jobs()).toEqual([]);

    // One accepted job through the scoped key, then an error frame naming the session.
    flow.network.mockResolvedValueOnce(new Response('nonce":"abcdef"')).mockResolvedValueOnce(new Response(`error ${name}=synthetic-guard-rotated`));
    const failed = await generate({ id: a.id });
    expect(failed.headers.get("x-durindoor-accepted-job")).toBe("1");
    expect(flow.network).toHaveBeenCalledTimes(2);
    expect(usageRows()).toHaveLength(1);
    const observable = JSON.stringify([
      responses, await (await flow.list()).text(), flow.logs.flatMap((spy) => spy.mock.calls),
      await flow.db.getUsageHistory({ provider: "veoaifree-web" }), sql.all("SELECT * FROM usageHistory"),
    ]);
    for (const value of [client.key, "synthetic-guard-a", "synthetic-guard-b", "synthetic-guard-rotated", "synthetic-guard-replayed", "synthetic-foreign"]) {
      expect(observable).not.toContain(value);
    }
  } finally { await flow.close(); }
}, 90000);

it("retries a proven pre-submit refusal on B in the same request and records only B's finished job", async () => {
  const ctx = await twoAccountVideoFlow("same");
  const { flow, a, b, client, generate, usageRows, calls } = ctx;
  try {
    flow.network.mockResolvedValueOnce(new Response("synthetic denial", { status: 401 }))
      .mockResolvedValueOnce(new Response('nonce":"abcdef"'))
      .mockResolvedValueOnce(new Response("synthetic-scene"))
      .mockResolvedValueOnce(new Response("https://cdn.example.com/video.mp4"));
    const response = await generate();
    expect(response.status).toBe(200);
    expect(response.headers.get("x-durindoor-accepted-job")).toBeNull();
    expect((await response.clone().json()).data).toEqual([{ url: "https://cdn.example.com/video.mp4", type: "video" }]);
    await new Promise((resolve) => setTimeout(resolve, 50));
    // A saw one cookie-less GET; the billable submit and the poll ran once, on B only.
    expect(calls()).toEqual([
      { url: origin, method: "GET", proxy: "same-a", cookie: null, action: null },
      { url: origin, method: "GET", proxy: "same-b", cookie: null, action: null },
      { url: "https://veoaifree.com/wp-admin/admin-ajax.php", method: "POST", proxy: "same-b", cookie: `${name}=synthetic-same-b`, action: "full-video-generate" },
      { url: "https://veoaifree.com/wp-admin/admin-ajax.php", method: "POST", proxy: "same-b", cookie: `${name}=synthetic-same-b`, action: "final-video-results" },
    ]);
    // The refusal on A is account evidence, not work: no usage row names A.
    const rows = usageRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ connectionId: b.id, apiKeyId: client.id, endpoint: "/v1/video/generations", model: "veo" });
    expect(rows[0].status).not.toBe("accepted");
    expect(Object.keys(await flow.db.getProviderConnectionById(a.id))).toContain("modelLock_veo");
    expect(Object.keys(await flow.db.getProviderConnectionById(b.id)).some((key) => key.startsWith("modelLock_"))).toBe(false);
  } finally { await flow.close(); }
}, 90000);

it("keeps pinned, key-scoped, aborted and exhausted requests off any other account and anonymous", async () => {
  const deny = () => new Response("synthetic denial", { status: 401 });
  // Pinned to A: A refuses before submit and the request ends on A.
  let ctx = await twoAccountVideoFlow("pin");
  try {
    ctx.flow.network.mockResolvedValueOnce(deny());
    const pinned = await ctx.generate({ id: ctx.a.id });
    expect(pinned.status).toBe(401);
    expect(ctx.calls().map((call) => [call.method, call.proxy])).toEqual([["GET", "pin-a"]]);
    expect(ctx.usageRows()).toEqual([]);
  } finally { await ctx.flow.close(); }

  // A key scoped to A never widens to B.
  ctx = await twoAccountVideoFlow("scope", (a) => ({ providerConnectionIds: [a.id] }));
  try {
    ctx.flow.network.mockResolvedValueOnce(deny());
    const scoped = await ctx.generate();
    expect(scoped.status).toBe(401);
    expect(ctx.calls().map((call) => [call.method, call.proxy])).toEqual([["GET", "scope-a"]]);
    expect(ctx.usageRows()).toEqual([]);
  } finally { await ctx.flow.close(); }

  // The caller leaves during A's nonce GET: no fallback, no cooling, no receipt.
  ctx = await twoAccountVideoFlow("leave");
  try {
    const controller = new AbortController();
    ctx.flow.network.mockImplementationOnce(async () => { controller.abort(); throw new Error("synthetic-leave-a"); });
    const left = await ctx.generate({ signal: controller.signal });
    expect(left.status).toBe(499);
    expect(left.headers.get("x-durindoor-accepted-job")).toBeNull();
    expect(ctx.calls().map((call) => [call.method, call.proxy])).toEqual([["GET", "leave-a"]]);
    expect(ctx.usageRows()).toEqual([]);
    expect(Object.keys(await ctx.flow.db.getProviderConnectionById(ctx.a.id)).some((key) => key.startsWith("modelLock_"))).toBe(false);
  } finally { await ctx.flow.close(); }

  // Both rows refuse before submit: each is tried once, the last refusal is answered,
  // and the request never falls back to an anonymous call.
  ctx = await twoAccountVideoFlow("both");
  try {
    ctx.flow.network.mockResolvedValueOnce(deny()).mockResolvedValueOnce(new Response("synthetic limit", { status: 429 }));
    const both = await ctx.generate();
    expect(both.status).toBe(429);
    expect(both.headers.get("x-durindoor-accepted-job")).toBeNull();
    expect(ctx.calls().map((call) => [call.method, call.proxy, call.cookie])).toEqual([["GET", "both-a", null], ["GET", "both-b", null]]);
    expect(ctx.usageRows()).toEqual([]);
    ctx.flow.network.mockReset();
    expect((await ctx.generate()).status).toBeGreaterThanOrEqual(400);
    expect(ctx.flow.network).not.toHaveBeenCalled();
    const observable = JSON.stringify([ctx.responses, ctx.flow.logs.flatMap((spy) => spy.mock.calls)]);
    for (const value of [ctx.client.key, "synthetic-both-a", "synthetic-both-b"]) expect(observable).not.toContain(value);
  } finally { await ctx.flow.close(); }
}, 90000);
