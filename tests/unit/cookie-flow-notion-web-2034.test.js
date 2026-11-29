import fs from "node:fs";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { createBetterSqliteAdapter } from "../../src/lib/db/adapters/betterSqliteAdapter.js";
import { MIGRATIONS } from "../../src/lib/db/migrations/index.js";
import { applyVersionedMigrations } from "../../src/lib/db/migrate.js";

const state = await vi.hoisted(async () => {
  const fs = await import("node:fs");
  const os = await import("node:os");
  const path = await import("node:path");
  const original = process.env.DATA_DIR;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "notion-cookie-2034-"));
  process.env.DATA_DIR = dir;
  return { original, dir, getAdapter: vi.fn(), getAdapterSync: vi.fn(), access: vi.fn(), operator: vi.fn(), origin: vi.fn() };
});
vi.mock("@/lib/db/driver.js", () => ({ getAdapter: state.getAdapter, getAdapterSync: state.getAdapterSync }));
vi.mock("@/dashboardGuard", () => ({ canAccessManagementApi: state.access, isOperatorRequest: state.operator, hasExactRequestOrigin: state.origin }));
vi.mock("@/lib/localDb", async () => ({ ...(await import("../../src/lib/db/repos/connectionsRepo.js")), getProviderNodeById: vi.fn(), getProviderNodes: vi.fn(), getProxyPoolById: vi.fn() }));

import { POST as pair } from "../../src/app/api/providers/cookie-import/pairing/route.js";
import { POST as ingest } from "../../src/app/api/providers/cookie-import/route.js";
import { getProviderConnectionById } from "../../src/lib/db/repos/connectionsRepo.js";
import { clearPairings } from "../../src/lib/providers/cookieImport/pairing.js";
import { PAIRING_HEADER } from "../../src/lib/providers/cookieImport/handlers.js";
import { getCookieImportContract, buildImportedCookieHeader } from "../../src/lib/providers/cookieImport/contract.js";
import { buildImportCandidates, parseCookieHeaderValue, parseCurlCommand, parseHarDocument } from "../../src/shared/utils/cookieImportParser.js";
import { parsePairing, preflightPermissions, runCapture, confirmationFor } from "../../extensions/provider-cookie-capture/capture.js";
import { NotionWebExecutor } from "../../open-sse/executors/notion-web.js";

const dashboard = "https://dashboard.example";
const origin = "https://app.notion.com";
const secret = "synthetic-notion-session-A";
const replacement = "synthetic-notion-session-B";
const cookie = (value = secret, extra = {}) => ({ name: "token_v2", value, domain: "app.notion.com", secure: true, ...extra });
const request = (url, body, headers = {}) => new NextRequest(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
const pairRequest = (body) => request(`${dashboard}/api/providers/cookie-import/pairing`, body, { origin: dashboard, "x-9r-cli-token": "synthetic-operator" });
const importRequest = (token, body) => request(`${dashboard}/api/providers/cookie-import`, body, { [PAIRING_HEADER]: token, origin: "chrome-extension://synthetic" });
let db;
async function issue(target) {
  const res = await pair(pairRequest({ provider: "notion-web", ...target }));
  expect(res.status).toBe(201);
  return (await res.json()).pairing;
}
async function create(name, value = secret) {
  const p = await issue({ action: "create", name });
  const res = await ingest(importRequest(p.token, { provider: "notion-web", origin, cookies: [cookie(value)] }));
  expect(res.status).toBe(201);
  const text = await res.text();
  expect(text).not.toContain(value);
  return JSON.parse(text).connection;
}
beforeEach(() => {
  clearPairings();
  vi.stubEnv("BASE_URL", dashboard);
  vi.stubEnv("NEXT_PUBLIC_BASE_URL", "");
  vi.stubEnv("DURINDOOR_WEB_LOGIN_ORIGIN", "https://login.example");
  db = createBetterSqliteAdapter(":memory:");
  db.exec("CREATE TABLE _meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
  applyVersionedMigrations(db, MIGRATIONS);
  state.getAdapter.mockReset().mockResolvedValue(db);
  state.getAdapterSync.mockReset().mockReturnValue(db);
  state.access.mockReset().mockResolvedValue(true);
  state.operator.mockReset().mockResolvedValue(true);
  state.origin.mockReset().mockReturnValue(true);
  for (const method of ["log", "info", "warn", "error", "debug"]) vi.spyOn(console, method).mockImplementation(() => {});
});
afterEach(() => { db.close(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });
afterAll(() => { if (state.original === undefined) delete process.env.DATA_DIR; else process.env.DATA_DIR = state.original; fs.rmSync(state.dir, { recursive: true, force: true }); });

describe("notion-web real cookie flow", () => {
  it("filters Cookie, cURL and HAR inputs using the registered contract", () => {
    const contract = getCookieImportContract("notion-web");
    expect(contract).toMatchObject({ origin, cookieNames: ["token_v2"], cookiePrefixes: [], extensionCapture: true });
    expect(contract.optionalCookies || []).toEqual([]);
    expect(contract.localStorageKeys || []).toEqual([]);
    const header = `token_v2=${secret}; space_id=synthetic-space`;
    const inputs = [
      { kind: "header", parsed: parseCookieHeaderValue(header) },
      { kind: "curl", parsed: parseCurlCommand(`curl '${origin}/api/v3/getSpaces' -H 'cookie: ${header}'`) },
      { kind: "har", parsed: parseHarDocument(JSON.stringify({ log: { entries: [{ request: { url: `${origin}/`, headers: [{ name: "cookie", value: header }] } }] } })) },
    ];
    for (const input of inputs) expect(buildImportCandidates(input, contract)).toMatchObject({ ok: true, candidates: [{ cookies: [{ name: "token_v2", value: secret }], dropped: ["space_id"] }] });
    expect(buildImportCandidates({ kind: "curl", parsed: parseCurlCommand(`curl 'https://evil.example/' -H 'cookie: ${header}'`) }, contract).ok).toBe(false);
    expect(buildImportedCookieHeader(contract, [cookie("x", { name: "token_v2.0" })]).ok).toBe(false);
    expect(buildImportedCookieHeader(contract, [cookie("x", { expirationDate: 1 })]).ok).toBe(false);
    expect(buildImportedCookieHeader(contract, [cookie("x", { domain: "evil.example" })]).ok).toBe(false);
  });

  it("captures the selected tab's approved cookie and imports it with a one-use authenticated pairing", async () => {
    const p = await issue({ action: "create", name: "Notion A" });
    const parsed = parsePairing(JSON.stringify({ pairing: p }), Date.now());
    expect(parsed.ok).toBe(true);
    const plan = parsed.plan; plan.tabId = 7;
    const held = new Set();
    const permissions = (q) => [...(q.permissions || []), ...(q.origins || [])];
    const get = vi.fn(async ({ name }) => name === "token_v2" ? cookie() : null);
    const chrome = { tabs: { get: async () => ({ id: 7, url: `${origin}/` }) }, permissions: {
      contains: async (q) => permissions(q).every((v) => held.has(v)),
      request: async (q) => { permissions(q).forEach((v) => held.add(v)); return true; },
      remove: async () => true,
    }, cookies: { getAllCookieStores: async () => [{ id: "selected", tabIds: [7] }], get, getAll: vi.fn() } };
    await preflightPermissions(chrome, plan);
    const send = vi.fn(async (url, init) => ingest(new NextRequest(url, init)));
    const result = await runCapture({ chrome, fetch: send, plan, confirmed: confirmationFor(plan) });
    expect(result.ok).toBe(true);
    expect(get).toHaveBeenCalledWith({ url: `${origin}/`, name: "token_v2", storeId: "selected" });
    expect(chrome.cookies.getAll).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledTimes(1);
    expect((await getProviderConnectionById(result.connection.id)).apiKey).toBe(`token_v2=${secret}`);
    expect((await ingest(importRequest(p.token, { provider: "notion-web", origin, cookies: [cookie()] }))).status).toBe(401);
    expect(JSON.stringify(result)).not.toContain(secret);
  });

  it("selects and replaces one connection, refuses foreign targets and unsafe imports, and sends stored credentials to the executor", async () => {
    state.access.mockResolvedValueOnce(false);
    expect((await pair(pairRequest({ provider: "notion-web", action: "create", name: "Denied" }))).status).toBe(403);
    const a = await create("Notion A");
    const b = await create("Notion B", "synthetic-notion-session-C");
    const update = await issue({ action: "update", connectionId: a.id });
    expect((await ingest(importRequest(update.token, { provider: "notion-web", origin, connectionId: b.id, cookies: [cookie()] }))).status).toBe(409);
    const selected = await issue({ action: "update", connectionId: a.id });
    const res = await ingest(importRequest(selected.token, { provider: "notion-web", origin, connectionId: a.id, cookies: [cookie(replacement)] }));
    expect(res.status).toBe(200);
    expect(await res.text()).not.toContain(replacement);
    expect((await getProviderConnectionById(b.id)).apiKey).toBe("token_v2=synthetic-notion-session-C");
    for (const body of [{ origin: "https://evil.example", cookies: [cookie()] }, { origin, cookies: [cookie(secret, { expirationDate: 1 })] }]) {
      const p = await issue({ action: "create", name: "Rejected" });
      const denied = await ingest(importRequest(p.token, { provider: "notion-web", ...body }));
      expect(denied.status).toBe(400);
      expect(await denied.text()).not.toContain(secret);
    }
    const stored = await getProviderConnectionById(a.id);
    const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ user: { space: { "space-a": {} } } })).mockResolvedValueOnce(Response.json({ models: [] })).mockResolvedValueOnce(new Response('{"value":{"text":"ok"}}\n'));
    const proxyOptions = { proxyUrl: "http://proxy.example:8080" };
    const output = await new NotionWebExecutor({ fetcher }).execute({ model: "notion-ai", body: { model: "notion-ai", messages: [{ role: "user", content: "hello" }] }, credentials: { apiKey: stored.apiKey, connectionId: stored.id }, proxyOptions });
    expect(output.response.status).toBe(200);
    expect(fetcher).toHaveBeenCalledTimes(3);
    for (const [, init, proxy] of fetcher.mock.calls) { expect(init.headers.cookie).toBe(`token_v2=${replacement}`); expect(proxy).toEqual(proxyOptions); }
    expect(JSON.stringify(output.headers)).not.toContain(replacement);
    for (const method of ["log", "info", "warn", "error", "debug"]) expect(JSON.stringify(console[method].mock.calls)).not.toContain(secret);
  });
});

// Public-route evidence: the shared helper unloads the legacy adapter mocks used above and
// replaces only operator authority and the external network. Storage, pairing, import,
// account selection, proxy resolution, the registry and NotionWebExecutor stay real.
import { cookiePublicFlow2034 } from "./helpers/cookiePublicFlow2034.js";
describe("notion-web imported accounts through public chat routes (#2034)", () => {
  const A = "synthetic-notion-public-A";
  const B = "synthetic-notion-public-B";
  const SPACES = `${origin}/api/v3/getSpaces`;
  const MODELS = `${origin}/api/v3/getAvailableModels`;
  const INFERENCE = `${origin}/api/v3/runInferenceTranscript`;
  let flow;
  beforeEach(async () => {
    flow = await cookiePublicFlow2034("notion-web");
    const dispatch = flow.dispatch;
    flow.dispatch = (options) => dispatch({ model: "notion-web/notion-ai", ...options });
  });
  afterEach(async () => { await flow?.close(); });
  const candidate = (value) => ({ origin, cookies: [cookie(value)] });
  const ndjson = (text = "fixture answer") => new Response(`{"value":{"text":"${text}"}}\n`, { headers: { "content-type": "application/x-ndjson" } });
  /** Synthetic Notion vendor: workspace discovery, model discovery, then the inference send. */
  const vendor = ({ spaces = () => Response.json({ user: { space: { "space-a": {} } } }), inference = () => ndjson() } = {}) => async (url, init) => {
    const target = String(url);
    if (target === SPACES) return spaces(init);
    if (target === MODELS) return Response.json({ models: [] });
    if (target === INFERENCE) return inference(init);
    throw Error(`Unexpected vendor request ${target}`);
  };
  const calls = () => flow.network.mock.calls.map(([url, init]) => ({ url: String(url), cookie: new Headers(init.headers).get("cookie"), route: init.dispatcher?.label }));
  const inferenceCalls = () => calls().filter((call) => call.url === INFERENCE);
  async function accounts() {
    const a = await flow.imported({ action: "create", name: "Public A" }, candidate(A));
    const b = await flow.imported({ action: "create", name: "Public B" }, candidate(B));
    expect(a.apiKey).toBe(`token_v2=${A}`);
    expect(b.apiKey).toBe(`token_v2=${B}`);
    await flow.db.updateProviderConnection(a.id, { priority: 1 });
    await flow.db.updateProviderConnection(b.id, { priority: 2 });
    return { a, b, da: await flow.bind(a.id, "a"), db: await flow.bind(b.id, "b") };
  }
  /** Every vendor call of one dispatch used one stored cookie and that account's strict proxy. */
  function snapshot(value, dispatcher) {
    const seen = calls();
    expect(seen.map((call) => call.url), JSON.stringify(seen)).toEqual([SPACES, MODELS, INFERENCE]);
    for (const [, init] of flow.network.mock.calls) {
      expect(new Headers(init.headers).get("cookie")).toBe(`token_v2=${value}`);
      expect(new Headers(init.headers).get("origin")).toBe(origin);
      expect(init.dispatcher).toBe(dispatcher);
    }
    const [, sent] = flow.network.mock.calls[2];
    expect(new Headers(sent.headers).get("x-notion-space-id")).toBe("space-a");
    const payload = JSON.parse(sent.body);
    expect(payload).toMatchObject({ spaceId: "space-a", createThread: true });
    expect(payload.transcript.at(-1)).toEqual({ type: "step", value: { type: "user", content: "synthetic question" } });
  }
  async function readAll(response) {
    let text = "";
    const reader = response.body.getReader();
    try { for (;;) { const { done, value } = await reader.read(); if (done) break; text += new TextDecoder().decode(value); } } catch { /* Keep text delivered before a failure. */ }
    return text;
  }
  function noSuccessTerminal(text) {
    expect(text).not.toContain("[DONE]");
    expect(text).not.toContain('"finish_reason":"stop"');
    expect(text).not.toContain("event: message_stop");
    expect(text).not.toContain("end_turn");
    expect(text).not.toContain("fixture answer");
  }
  async function redacted(...texts) {
    const output = JSON.stringify({ texts, listing: await (await flow.list()).text(), logs: flow.logs.flatMap((spy) => spy.mock.calls) });
    for (const value of [A, B, "synthetic-replacement"]) expect(output).not.toContain(value);
  }

  it.each([false, true].flatMap((anthropic) => [false, true].flatMap((stream) => ["a", "b"].map((label) => [anthropic, stream, label]))))("pins the chosen imported account and proxy anthropic=%s stream=%s account=%s", async (anthropic, stream, label) => {
    const { a, b, da, db: dbDispatcher } = await accounts();
    flow.network.mockImplementation(vendor());
    const response = await flow.dispatch({ anthropic, stream, id: label === "a" ? a.id : b.id });
    const text = await response.text();
    expect(response.status, text).toBe(200);
    expect(text).toContain("fixture answer");
    if (stream) expect(text).toContain(anthropic ? "event: message_stop" : "[DONE]");
    snapshot(label === "a" ? A : B, label === "a" ? da : dbDispatcher);
    await redacted(text);
  });

  it.each(["header", "curl", "har"])("submits parsed %s input through pairing import and persistence before dispatch", async (kind) => {
    const header = `token_v2=${A}; space_id=synthetic-space`;
    const parsed = kind === "header" ? parseCookieHeaderValue(`Cookie: ${header}`)
      : kind === "curl" ? parseCurlCommand(`curl '${SPACES}' -H 'Cookie: ${header}'`)
        : parseHarDocument(JSON.stringify({ log: { entries: [{ request: { url: `${origin}/`, headers: [{ name: "Cookie", value: header }] } }] } }));
    expect(parsed.ok).toBe(true);
    const p = await flow.issue({ action: "create", name: `Parsed ${kind}` });
    const built = buildImportCandidates({ kind, parsed }, p.contract);
    expect(built).toMatchObject({ ok: true, candidates: [{ dropped: ["space_id"] }] });
    const response = await flow.submit(p, { ...built.candidates[0], name: `Parsed ${kind}` });
    const body = await response.text();
    expect(response.status, body).toBe(201);
    expect(body).not.toContain(A);
    const row = await flow.db.getProviderConnectionById(JSON.parse(body).connection.id);
    expect(row.apiKey).toBe(`token_v2=${A}`);
    const dispatcher = await flow.bind(row.id, kind);
    flow.network.mockImplementation(vendor());
    const chat = await flow.dispatch({ id: row.id });
    expect(chat.status, await chat.clone().text()).toBe(200);
    snapshot(A, dispatcher);
    await redacted(await chat.text());
  });

  it.each([
    ["localStorage alternative", { localStorage: { token_v2: A } }],
    ["chunked cookie", { cookies: [cookie(A, { name: "token_v2.0" })] }],
    ["foreign origin", { origin: "https://evil.example" }],
    ["expired metadata", { cookies: [cookie(A, { expirationDate: 1 })] }],
  ])("refuses %s at the import endpoint without changing either stored account", async (_label, change) => {
    const { a, b } = await accounts();
    const before = await Promise.all([a.id, b.id].map(flow.db.getProviderConnectionById));
    const p = await flow.issue({ action: "update", connectionId: a.id });
    const response = await flow.submit(p, { ...candidate("synthetic-replacement"), connectionId: a.id, ...change });
    const text = await response.text();
    expect(response.status, text).toBe(400);
    expect(text).not.toContain(A);
    expect(text).not.toContain("synthetic-replacement");
    expect(await Promise.all([a.id, b.id].map(flow.db.getProviderConnectionById))).toEqual(before);
    expect(flow.network).not.toHaveBeenCalled();
    await redacted(text);
  });

  it("updates only the paired connection, refuses a foreign target and dispatches the replacement", async () => {
    const { a, b, db: dispatcher } = await accounts();
    const before = await flow.db.getProviderConnectionById(a.id);
    const p = await flow.issue({ action: "update", connectionId: a.id });
    const conflict = await flow.submit(p, { ...candidate("synthetic-replacement"), connectionId: b.id });
    expect(conflict.status).toBe(409);
    expect(await flow.db.getProviderConnectionById(a.id)).toEqual(before);
    expect((await flow.db.getProviderConnectionById(b.id)).apiKey).toBe(`token_v2=${B}`);
    await flow.imported({ action: "update", connectionId: b.id }, candidate("synthetic-replacement"));
    expect(await flow.db.getProviderConnectionById(a.id)).toEqual(before);
    flow.network.mockImplementation(vendor());
    const response = await flow.dispatch({ id: b.id });
    expect(response.status).toBe(200);
    snapshot("synthetic-replacement", dispatcher);
    await redacted(await response.text(), await conflict.text());
  });

  it("refuses a foreign operator at pairing without writing", async () => {
    const { a, b } = await accounts();
    const before = await Promise.all([a.id, b.id].map(flow.db.getProviderConnectionById));
    const response = await flow.pairResponse({ action: "update", connectionId: a.id }, "synthetic-foreign-owner");
    expect(response.status).toBe(403);
    expect(await Promise.all([a.id, b.id].map(flow.db.getProviderConnectionById))).toEqual(before);
    expect(flow.network).not.toHaveBeenCalled();
  });

  it.each([false, true].flatMap((anthropic) => [[401, "expired"], [429, "quota"], [500, "error"]].map(([status, label]) => [anthropic, status, label])))("returns pinned upstream refusal anthropic=%s status=%s (%s) without success terminal or rotation", async (anthropic, status) => {
    const { a, da } = await accounts();
    flow.network.mockImplementation(vendor({ inference: () => Response.json({ error: "synthetic refusal" }, { status }) }));
    const response = await flow.dispatch({ anthropic, stream: true, id: a.id });
    const text = await response.text();
    expect(response.status, text).toBeGreaterThanOrEqual(400);
    noSuccessTerminal(text);
    snapshot(A, da);
    await redacted(text);
  });

  it("falls back to the other account only after a workspace-discovery 401 that precedes any inference", async () => {
    const { a, da, db: dispatcher } = await accounts();
    flow.network.mockImplementation(vendor({ spaces: (init) => (new Headers(init.headers).get("cookie") === `token_v2=${A}` ? Response.json({}, { status: 401 }) : Response.json({ user: { space: { "space-a": {} } } })) }));
    const response = await flow.dispatch();
    const text = await response.text();
    expect(response.status, text).toBe(200);
    expect(text).toContain("fixture answer");
    expect(calls()).toEqual([
      { url: SPACES, cookie: `token_v2=${A}`, route: da.label },
      { url: SPACES, cookie: `token_v2=${B}`, route: dispatcher.label },
      { url: MODELS, cookie: `token_v2=${B}`, route: dispatcher.label },
      { url: INFERENCE, cookie: `token_v2=${B}`, route: dispatcher.label },
    ]);
    expect(a.id).toBeTruthy();
    await redacted(text);
  });

  it("falls back after an explicit inference 401 refusal", async () => {
    const { da, db: dispatcher } = await accounts();
    flow.network.mockImplementation(vendor({ inference: (init) => (new Headers(init.headers).get("cookie") === `token_v2=${A}` ? Response.json({}, { status: 401 }) : ndjson()) }));
    const response = await flow.dispatch();
    const text = await response.text();
    expect(response.status, text).toBe(200);
    expect(inferenceCalls()).toEqual([
      { url: INFERENCE, cookie: `token_v2=${A}`, route: da.label },
      { url: INFERENCE, cookie: `token_v2=${B}`, route: dispatcher.label },
    ]);
  });

  // An accepted inference send whose outcome is unknown must never be replayed on account B.
  it.each([
    ["HTML sign-in page", false, () => new Response("<html>sign in</html>", { headers: { "content-type": "text/html" } })],
    ["malformed NDJSON", false, () => new Response("{broken\n", { headers: { "content-type": "application/x-ndjson" } })],
    ["network reset after send", false, () => { throw new TypeError("synthetic connection reset after dispatch"); }],
    ["partial text then broken body", true, () => {
      let sent = false;
      return new Response(new ReadableStream({ pull(controller) {
        if (!sent) { sent = true; controller.enqueue(new TextEncoder().encode('{"value":{"text":"partial fixture"}}\n')); } else controller.error(new TypeError("synthetic body failure"));
      } }), { headers: { "content-type": "application/x-ndjson" } });
    }],
  ])("does not replay uncertain accepted work: %s (stream=%s)", async (_label, stream, inference) => {
    const { da } = await accounts();
    flow.network.mockImplementation(vendor({ inference }));
    const response = await flow.dispatch({ stream });
    const text = await readAll(response);
    expect(response.status, text).toBeGreaterThanOrEqual(400);
    noSuccessTerminal(text);
    expect(inferenceCalls(), JSON.stringify(calls())).toEqual([{ url: INFERENCE, cookie: `token_v2=${A}`, route: da.label }]);
    await redacted(text);
  });

  /**
   * The helper sets RESPONSE_BODY_TIMEOUT_MS and PROVIDER_BODY_TIMEOUT_MS to 100 ms. A stalled
   * inference body must settle as an error well inside 2 s, on account A only. The race keeps the
   * reproduction bounded: afterwards every synthetic body is failed so no request outlives the test.
   */
  it("bounds a stalled inference body by the body deadline without replay", async () => {
    const { da } = await accounts();
    const bodies = [];
    let released = false;
    flow.network.mockImplementation(vendor({ inference: () => new Response(new ReadableStream({ start(controller) { if (released) controller.error(new TypeError("synthetic test cleanup")); else bodies.push(controller); } }), { headers: { "content-type": "application/x-ndjson" } }) }));
    const pending = flow.dispatch().then(async (response) => ({ status: response.status, text: await readAll(response) }));
    let timer;
    const settled = await Promise.race([pending, new Promise((resolve) => { timer = setTimeout(() => resolve("still pending after 2000 ms"), 2000); })]);
    clearTimeout(timer);
    released = true;
    for (const body of bodies) body.error(new TypeError("synthetic test cleanup"));
    const result = await pending;
    expect(settled, JSON.stringify(calls())).not.toBe("still pending after 2000 ms");
    expect(result.status, result.text).toBeGreaterThanOrEqual(400);
    noSuccessTerminal(result.text);
    expect(inferenceCalls()).toEqual([{ url: INFERENCE, cookie: `token_v2=${A}`, route: da.label }]);
  }, 15000);

  it("honors caller abort after the inference send without replay", async () => {
    const { da } = await accounts();
    const controller = new AbortController();
    flow.network.mockImplementation(vendor({ inference: (init) => { controller.abort(); throw init.signal.reason; } }));
    const response = await flow.dispatch({ signal: controller.signal });
    const text = await readAll(response);
    expect(response.status, text).toBeGreaterThanOrEqual(400);
    noSuccessTerminal(text);
    expect(inferenceCalls()).toEqual([{ url: INFERENCE, cookie: `token_v2=${A}`, route: da.label }]);
  });
});
