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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "yuanbao-flow-"));
  process.env.DATA_DIR = dir;
  return { dir, original, adapter: vi.fn(), sync: vi.fn(), access: vi.fn(), operator: vi.fn(), origin: vi.fn() };
});
vi.mock("@/lib/db/driver.js", () => ({ getAdapter: state.adapter, getAdapterSync: state.sync }));
vi.mock("@/dashboardGuard", () => ({ canAccessManagementApi: state.access, isOperatorRequest: state.operator, hasExactRequestOrigin: state.origin }));
vi.mock("@/lib/localDb", async () => ({
  ...(await import("../../src/lib/db/repos/connectionsRepo.js")),
  getProviderNodeById: vi.fn(), getProviderNodes: vi.fn(), getProxyPoolById: vi.fn(),
}));
vi.mock("open-sse/utils/proxyFetch.js", async (original) => ({ ...await original(), proxyAwareFetch: (url, options) => globalThis.fetch(url, options) }));

import registry from "open-sse/providers/registry/yuanbao-web.js";
import { POST as pair } from "../../src/app/api/providers/cookie-import/pairing/route.js";
import { POST as importCookies } from "../../src/app/api/providers/cookie-import/route.js";
import { getCookieImportContract } from "../../src/lib/providers/cookieImport/contract.js";
import { clearPairings } from "../../src/lib/providers/cookieImport/pairing.js";
import { getProviderConnectionById, createProviderConnection } from "../../src/lib/db/repos/connectionsRepo.js";
import { prepareCapture, runCapture, confirmationFor } from "../../extensions/provider-cookie-capture/capture.js";
import { parseCookieHeaderValue, parseCurlCommand, parseHarDocument, buildImportCandidates, candidatesAreAmbiguous } from "../../src/shared/utils/cookieImportParser.js";
import { getExecutor } from "open-sse/executors/index.js";

const dashboard = "https://dashboard.example";
const origin = "https://yuanbao.tencent.com";
const values = { hy_user: "synthetic-user-a", hy_token: "synthetic-token-a" };
const cookies = (v = values) => Object.entries(v).map(([name, value]) => ({ name, value, domain: "yuanbao.tencent.com", secure: true }));
const request = (url, body, headers = {}) => new NextRequest(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
const pairRequest = (body) => request(`${dashboard}/api/providers/cookie-import/pairing`, body, { origin: dashboard, "x-9r-cli-token": "operator-one" });
const send = (token, body) => importCookies(request(`${dashboard}/api/providers/cookie-import`, body, { "x-durindoor-pairing-token": token }));
const body = (extra = {}) => ({ provider: "yuanbao-web", origin, cookies: cookies(), ...extra });
let db, logs;
async function issue(target) {
  const response = await pair(pairRequest({ provider: "yuanbao-web", ...target }));
  expect(response.status).toBe(201);
  return (await response.json()).pairing;
}
function browser(jar = values, tabUrl = `${origin}/chat`) {
  const reads = [];
  return { reads, chrome: {
    tabs: { query: async () => [{ id: 7, url: tabUrl }], get: async () => ({ id: 7, url: tabUrl }) },
    permissions: { contains: async () => true, request: vi.fn(), remove: vi.fn() },
    cookies: { getAllCookieStores: async () => [{ id: "other", tabIds: [8] }, { id: "chosen", tabIds: [7] }], get: async (q) => { reads.push(q); return jar[q.name] ? { name: q.name, value: jar[q.name], domain: "yuanbao.tencent.com", secure: true } : null; }, getAll: vi.fn() },
    scripting: { executeScript: vi.fn() },
  } };
}
beforeEach(() => {
  clearPairings();
  vi.stubEnv("BASE_URL", dashboard);
  vi.stubEnv("NEXT_PUBLIC_BASE_URL", "");
  db = createBetterSqliteAdapter(":memory:");
  db.exec("CREATE TABLE _meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
  applyVersionedMigrations(db, MIGRATIONS);
  state.adapter.mockReset().mockResolvedValue(db); state.sync.mockReset().mockReturnValue(db);
  state.access.mockReset().mockResolvedValue(true); state.operator.mockReset().mockResolvedValue(true); state.origin.mockReset().mockReturnValue(true);
  logs = ["log", "info", "warn", "error", "debug"].map((key) => vi.spyOn(console, key).mockImplementation(() => {}));
});
afterEach(() => { db.close(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
afterAll(() => { if (state.original === undefined) delete process.env.DATA_DIR; else process.env.DATA_DIR = state.original; fs.rmSync(state.dir, { recursive: true, force: true }); });

describe("real Yuanbao capture and import", () => {
  it("captures the tab's two named cookies through a real pairing, stores them, and dispatches the selected account", async () => {
    expect(registry.cookieImport).toEqual({ origin, cookieNames: ["hy_user", "hy_token"] });
    state.access.mockResolvedValueOnce(false);
    expect((await pair(pairRequest({ provider: "yuanbao-web", action: "create", name: "A" }))).status).toBe(403);
    const pairing = await issue({ action: "create", name: "A" });
    expect(pairing.contract).toEqual({ origin, cookieNames: ["hy_user", "hy_token"], cookiePrefixes: [] });
    const b = browser();
    const prepared = await prepareCapture({ chrome: b.chrome, text: JSON.stringify({ pairing }) });
    expect(prepared.ok).toBe(true);
    const transport = vi.fn((url, init) => importCookies(new NextRequest(url, init)));
    expect((await runCapture({ chrome: b.chrome, fetch: transport, plan: prepared.plan, confirmed: confirmationFor(prepared.plan) })).ok).toBe(true);
    expect(b.reads.map((r) => [r.name, r.storeId])).toEqual([["hy_user", "chosen"], ["hy_token", "chosen"]]);
    expect(b.chrome.cookies.getAll).not.toHaveBeenCalled();
    expect(b.chrome.scripting.executeScript).not.toHaveBeenCalled();
    const rows = db.all("SELECT id FROM providerConnections");
    expect(rows).toHaveLength(1);
    const selected = await getProviderConnectionById(rows[0].id);
    const other = await createProviderConnection({ provider: "yuanbao-web", authType: "cookie", name: "B", apiKey: "hy_user=synthetic-user-b; hy_token=synthetic-token-b", isActive: true }, { createOnly: true });
    expect(selected.apiKey).toContain(values.hy_user);
    const outbound = vi.fn(async (url) => String(url).endsWith("/create") ? Response.json({ id: "synthetic-conversation" }) : new Response('data: {"type":"text","msg":"ok"}\n\n'));
    vi.stubGlobal("fetch", outbound);
    const result = await getExecutor("yuanbao-web").execute({ model: "deepseek-v3", body: { messages: [{ role: "user", content: "hello" }] }, stream: false, credentials: selected });
    expect(result.response.status).toBe(200);
    expect(outbound).toHaveBeenCalledTimes(2);
    for (const [, options] of outbound.mock.calls) expect(options.headers.Cookie).toBe(`hy_source=web; hy_user=${values.hy_user}; hy_token=${values.hy_token}`);
    expect((await getProviderConnectionById(other.id)).apiKey).toContain("synthetic-token-b");
    const exposed = JSON.stringify([await result.response.json(), logs.flatMap((spy) => spy.mock.calls)]);
    for (const secret of [...Object.values(values), pairing.token]) expect(exposed).not.toContain(secret);
  });

  it("binds replacement to its connection, rejects foreign ownership and unsafe cookies", async () => {
    const a = await createProviderConnection({ provider: "yuanbao-web", authType: "cookie", name: "A", apiKey: "hy_user=old; hy_token=old", isActive: true }, { createOnly: true });
    const b = await createProviderConnection({ provider: "yuanbao-web", authType: "cookie", name: "B", apiKey: "hy_user=b; hy_token=b", isActive: true }, { createOnly: true });
    const foreign = await createProviderConnection({ provider: "tencent", authType: "apikey", name: "C", apiKey: "synthetic", isActive: true }, { createOnly: true });
    expect((await pair(pairRequest({ provider: "yuanbao-web", action: "update", connectionId: foreign.id }))).status).toBe(409);
    let p = await issue({ action: "update", connectionId: a.id });
    expect((await send(p.token, body({ connectionId: b.id }))).status).toBe(409);
    for (const bad of [body({ origin: "https://yuanbao.tencent.com.evil.example" }), body({ cookies: cookies().map((c) => ({ ...c, expirationDate: 1 })) }), body({ cookies: [{ name: "hy_token", value: "synthetic" }] }), body({ cookies: [...cookies(), { name: "hy_token.0", value: "synthetic" }] }), body({ localStorage: { token: "synthetic" } })]) {
      p = await issue({ action: "create", name: "Rejected" });
      const response = await send(p.token, bad);
      expect(response.status).toBe(400);
      expect(JSON.stringify(await response.json())).not.toContain("synthetic");
    }
    p = await issue({ action: "update", connectionId: a.id });
    const response = await send(p.token, body({ connectionId: a.id }));
    expect(response.status).toBe(200);
    expect(JSON.stringify(await response.json())).not.toContain(values.hy_token);
    expect((await getProviderConnectionById(a.id)).apiKey).toContain(values.hy_token);
    expect((await getProviderConnectionById(b.id)).apiKey).toBe("hy_user=b; hy_token=b");
    expect((await send(p.token, body({ connectionId: a.id }))).status).toBe(401);
  });

  it("selects only Yuanbao candidates from Cookie, cURL and HAR input", () => {
    const contract = getCookieImportContract("yuanbao-web");
    const header = `hy_user=${values.hy_user}; hy_token=${values.hy_token}; tracking=synthetic-noise`;
    const inputs = [
      ["header", parseCookieHeaderValue(header)],
      ["curl", parseCurlCommand(`curl '${origin}/api/chat' -H 'Cookie: ${header}'`)],
      ["har", parseHarDocument(JSON.stringify({ log: { entries: [{ request: { url: `${origin}/api/chat`, headers: [{ name: "Cookie", value: header }], cookies: [] } }, { request: { url: "https://evil.example/", headers: [{ name: "Cookie", value: header }], cookies: [] } }] } }))],
    ];
    for (const [kind, parsed] of inputs) {
      expect(parsed.ok).toBe(true);
      const result = buildImportCandidates({ kind, parsed }, contract);
      expect(result.ok).toBe(true);
      expect(result.candidates).toHaveLength(1);
      expect(result.candidates[0].cookies.map((c) => c.name)).toEqual(["hy_user", "hy_token"]);
      expect(candidatesAreAmbiguous(result.candidates)).toBe(false);
    }
    const foreign = parseCurlCommand(`curl 'https://evil.example/' -H 'Cookie: ${header}'`);
    expect(buildImportCandidates({ kind: "curl", parsed: foreign }, contract)).toMatchObject({ ok: false });
    expect(buildImportCandidates({ kind: "header", parsed: parseCookieHeaderValue("hy_user.0=a; hy_token=b") }, contract)).toMatchObject({ ok: false });
  });
});

// Exercise the public gateway with its real account selection and strict proxy routing.
import { cookiePublicFlow2034 } from "./helpers/cookiePublicFlow2034.js";
describe("Yuanbao imports through public chat routes", () => {
  let flow;
  const otherValues = { hy_user: "synthetic-user-b", hy_token: "synthetic-token-b" };
  const candidate = (v) => ({ origin, cookies: cookies(v) });
  const cookie = (v) => `hy_source=web; hy_user=${v.hy_user}; hy_token=${v.hy_token}`;
  beforeEach(async () => {
    vi.doUnmock("open-sse/utils/proxyFetch.js");
    flow = await cookiePublicFlow2034("yuanbao-web");
  });
  afterEach(async () => { await flow?.close(); });
  async function accounts() {
    const a = await flow.imported({ action: "create", name: "Public A" }, candidate(values));
    const b = await flow.imported({ action: "create", name: "Public B" }, candidate(otherValues));
    return { a, b, da: await flow.bind(a.id, "a"), db: await flow.bind(b.id, "b") };
  }
  function success() {
    flow.network.mockImplementation(async (url) => String(url).endsWith("/create")
      ? Response.json({ id: "synthetic-conversation" })
      : new Response('data: {"type":"text","msg":"fixture answer"}\n\n', { headers: { "content-type": "text/event-stream" } }));
  }
  function snapshot(v, dispatcher) {
    expect(flow.network).toHaveBeenCalledTimes(2);
    for (const [url, init] of flow.network.mock.calls) {
      expect(String(url)).toMatch(/^https:\/\/yuanbao\.tencent\.com\/api\//);
      expect(init.headers.Cookie).toBe(cookie(v));
      expect(init.dispatcher).toBe(dispatcher);
      expect(init.redirect).toBe("error");
    }
    expect(String(flow.network.mock.calls[0][0]).endsWith("/create")).toBe(true);
    expect(String(flow.network.mock.calls[1][0]).endsWith("/api/chat/synthetic-conversation")).toBe(true);
  }
  const dispatch = (options = {}) => flow.dispatch({ model: "yuanbao-web/deepseek-v3", ...options });
  it.each([false, true].flatMap((anthropic) => [false, true].flatMap((stream) => ["a", "b"].map((label) => [anthropic, stream, label]))))(
    "routes the pinned imported account anthropic=%s stream=%s account=%s", async (anthropic, stream, label) => {
      const { a, b, da, db: dbDispatcher } = await accounts();
      success();
      const response = await dispatch({ anthropic, stream, id: label === "a" ? a.id : b.id });
      const text = await response.text();
      expect(response.status, text).toBe(200);
      expect(text).toContain("fixture answer");
      snapshot(label === "a" ? values : otherValues, label === "a" ? da : dbDispatcher);
      const listed = await (await flow.list()).text();
      const exposed = JSON.stringify([listed, text, flow.logs.flatMap((spy) => spy.mock.calls)]);
      for (const secret of [...Object.values(values), ...Object.values(otherValues)]) expect(exposed).not.toContain(secret);
    });
  it.each(["header", "curl", "har"])("imports parsed %s before public dispatch", async (kind) => {
    const header = `hy_user=${values.hy_user}; hy_token=${values.hy_token}`;
    const parsed = kind === "header" ? parseCookieHeaderValue(header) : kind === "curl"
      ? parseCurlCommand(`curl '${origin}/api/chat' -H 'Cookie: ${header}'`)
      : parseHarDocument(JSON.stringify({ log: { entries: [{ request: { url: `${origin}/api/chat`, headers: [{ name: "Cookie", value: header }] } }] } }));
    const built = buildImportCandidates({ kind, parsed }, getCookieImportContract("yuanbao-web"));
    expect(built.ok).toBe(true);
    expect(built.candidates).toHaveLength(1);
    const row = await flow.imported({ action: "create", name: `Parsed ${kind}` }, built.candidates[0]);
    expect(row.apiKey).toContain(values.hy_token);
    const dispatcher = await flow.bind(row.id, kind);
    success();
    const response = await dispatch({ id: row.id });
    expect(response.status, await response.text()).toBe(200);
    snapshot(values, dispatcher);
  });
  it("updates only its paired connection and rejects an attempt to change its target", async () => {
    const { a, b, da } = await accounts();
    const beforeA = await flow.db.getProviderConnectionById(a.id);
    const beforeB = await flow.db.getProviderConnectionById(b.id);
    const p = await flow.issue({ action: "update", connectionId: a.id });
    expect((await flow.submit(p, { ...candidate(values), connectionId: b.id })).status).toBe(409);
    expect(await flow.db.getProviderConnectionById(a.id)).toEqual(beforeA);
    expect(await flow.db.getProviderConnectionById(b.id)).toEqual(beforeB);
    await flow.imported({ action: "update", connectionId: a.id }, candidate(otherValues));
    expect((await flow.db.getProviderConnectionById(a.id)).apiKey).toContain(otherValues.hy_token);
    expect(await flow.db.getProviderConnectionById(b.id)).toEqual(beforeB);
    success();
    const response = await dispatch({ id: a.id });
    expect(response.status, await response.text()).toBe(200);
    snapshot(otherValues, da);
  });
  it.each([
    ["wrong origin", { origin: "https://foreign.example" }],
    ["expired metadata", { cookies: cookies().map((c) => ({ ...c, expirationDate: 1 })) }],
    ["unsupported localStorage", { localStorage: { token: "synthetic-local-storage" } }],
  ])("rejects %s without a write", async (_label, change) => {
    const { a, b } = await accounts();
    const before = await Promise.all([a.id, b.id].map(flow.db.getProviderConnectionById));
    const p = await flow.issue({ action: "update", connectionId: a.id });
    const response = await flow.submit(p, { ...candidate(values), connectionId: a.id, ...change });
    expect(response.status).toBe(400);
    expect(await response.text()).not.toContain(values.hy_token);
    expect(await Promise.all([a.id, b.id].map(flow.db.getProviderConnectionById))).toEqual(before);
    expect(flow.network).not.toHaveBeenCalled();
  });
  it("refuses a foreign operator without a write", async () => {
    const { a, b } = await accounts();
    const before = await Promise.all([a.id, b.id].map(flow.db.getProviderConnectionById));
    expect((await flow.pairResponse({ action: "update", connectionId: a.id }, "synthetic-foreign-owner")).status).toBe(403);
    expect(await Promise.all([a.id, b.id].map(flow.db.getProviderConnectionById))).toEqual(before);
  });
  it.each([401, 429, 502])("returns create refusal %s without a success terminal on the pinned account", async (status) => {
    const { a, da } = await accounts();
    flow.network.mockImplementation(() => Response.json({ error: "synthetic refusal" }, { status }));
    const response = await dispatch({ id: a.id, stream: true });
    const text = await response.text();
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(text).not.toContain("[DONE]");
    expect(text).not.toContain('"finish_reason":"stop"');
    expect(flow.network.mock.calls.length).toBeGreaterThan(0);
    for (const [url, init] of flow.network.mock.calls) {
      expect(String(url).endsWith("/create")).toBe(true);
      expect(init.headers.Cookie).toBe(cookie(values));
      expect(init.dispatcher).toBe(da);
    }
  });
  it("does not replay or emit success after partial chat text and a broken stream", async () => {
    const { a } = await accounts();
    let sent = false;
    flow.network.mockImplementation(async (url) => String(url).endsWith("/create")
      ? Response.json({ id: "synthetic-conversation" })
      : new Response(new ReadableStream({
        pull(controller) {
          if (!sent) { sent = true; controller.enqueue(new TextEncoder().encode('data: {"type":"text","msg":"partial fixture"}\n\n')); }
          else controller.error(new TypeError("synthetic body failure"));
        },
      }), { headers: { "content-type": "text/event-stream" } }));
    const response = await dispatch({ id: a.id, stream: true });
    let text = "";
    const reader = response.body.getReader();
    try { for (;;) { const { done, value } = await reader.read(); if (done) break; text += new TextDecoder().decode(value); } } catch { /* Retain any delivered text. */ }
    expect(sent).toBe(true);
    expect(text).not.toContain("[DONE]");
    expect(text).not.toContain('"finish_reason":"stop"');
    expect(flow.network).toHaveBeenCalledTimes(2);
  });

  it("falls back after a conversation-create 401 refusal", async () => {
    const { a, b, da, db: dispatcher } = await accounts();
    await flow.db.updateProviderConnection(a.id, { priority: 1 });
    await flow.db.updateProviderConnection(b.id, { priority: 2 });
    flow.network.mockResolvedValueOnce(Response.json({ error: "expired" }, { status: 401 }));
    flow.network.mockImplementationOnce(() => Response.json({ id: "synthetic-conversation" }));
    flow.network.mockImplementationOnce(() => new Response('data: {"type":"text","msg":"fixture answer"}\n\n'));
    const response = await dispatch();
    const text = await response.text();
    expect(response.status, text).toBe(200);
    expect(text).toContain("fixture answer");
    expect(flow.network.mock.calls.map(([, init]) => [init.headers.Cookie, init.dispatcher])).toEqual([
      [cookie(values), da], [cookie(otherValues), dispatcher], [cookie(otherValues), dispatcher],
    ]);
  });
  it.each(["<html>sign in</html>", 'data: {broken}\n\n', 'data: {"error":{"message":"synthetic quota refusal"}}\n\n'])
  ("does not turn an unusable chat response into a success terminal: %s", async (payload) => {
    const { a } = await accounts();
    flow.network.mockImplementation(async (url) => String(url).endsWith("/create")
      ? Response.json({ id: "synthetic-conversation" })
      : new Response(payload, { headers: { "content-type": "text/event-stream" } }));
    const response = await dispatch({ id: a.id, stream: true });
    const text = await response.text();
    expect(text).not.toContain("[DONE]");
    expect(text).not.toContain('"finish_reason":"stop"');
    expect(flow.network).toHaveBeenCalledTimes(2);
  });

  it.each(["reset", "abort", "deadline"])("does not replay an uncertain chat send on %s", async (mode) => {
    await accounts();
    const abort = new AbortController();
    flow.network.mockImplementation(async (url) => {
      if (String(url).endsWith("/create")) return Response.json({ id: "synthetic-conversation" });
      if (mode === "abort") { abort.abort(); throw new DOMException("aborted", "AbortError"); }
      if (mode === "reset") throw new TypeError("synthetic connection reset");
      return new Response(new ReadableStream({ start(controller) { setTimeout(() => { try { controller.close(); } catch {} }, 2000); } }), { headers: { "content-type": "text/event-stream" } });
    });
    const response = await dispatch({ signal: abort.signal });
    const text = await response.text();
    expect(response.status, text).toBeGreaterThanOrEqual(400);
    expect(text).not.toContain("[DONE]");
    expect(flow.network.mock.calls.map(([url, init]) => [String(url), init.headers.Cookie, init.dispatcher?.label])).toHaveLength(2);
  });

});

// The raw executor must not fabricate success from a reply it cannot use, and must
// tag every failure after the chat POST may have been accepted as request-scoped.
describe("Yuanbao executor outcomes after the chat send", () => {
  const credentials = { apiKey: `hy_user=${values.hy_user}; hy_token=${values.hy_token}` };
  const sse = (payload) => new Response(payload, { headers: { "content-type": "text/event-stream" } });
  function upstream(chat) {
    const outbound = vi.fn(async (url) => String(url).endsWith("/create") ? Response.json({ id: "synthetic-conversation" }) : chat());
    vi.stubGlobal("fetch", outbound);
    return outbound;
  }
  const run = (stream) => getExecutor("yuanbao-web").execute({ model: "deepseek-v3", body: { messages: [{ role: "user", content: "hello" }] }, stream, credentials });
  async function drain(response) {
    let text = "";
    const reader = response.body.getReader();
    try { for (;;) { const { done, value } = await reader.read(); if (done) return { text, failed: false }; text += new TextDecoder().decode(value); } } catch { return { text, failed: true }; }
  }
  it.each([false, true].flatMap((stream) => ["<html>sign in</html>", "data: {broken}\n\n", 'data: {"error":{"message":"synthetic quota refusal"}}\n\n', 'data: {"type":"error","msg":"synthetic quota refusal"}\n\n', "data: [TRACEID:synthetic]\n\n"].map((payload) => [stream, payload])))(
    "returns a terminal fixed error instead of success stream=%s for %j", async (stream, payload) => {
      const outbound = upstream(() => sse(payload));
      const result = await run(stream);
      const text = await result.response.text();
      expect(result.response.status).toBe(502);
      expect(result.claudeRequestScoped).toBe(true);
      expect(result.response.upstreamPartialOutput).toBe(true);
      expect(JSON.parse(text).error).toMatchObject({ message: "Yuanbao stream returned an unusable or failed frame", code: "upstream_outcome_unknown" });
      for (const forbidden of ["[DONE]", "finish_reason", "usage", "synthetic quota refusal", "sign in"]) expect(text).not.toContain(forbidden);
      expect(outbound).toHaveBeenCalledTimes(2);
    });
  it("keeps a valid stream, skipping framing markers, with one success terminal", async () => {
    upstream(() => sse('data: [TRACEID:synthetic]\n\ndata: {"type":"think","content":"plan"}\n\ndata: {"type":"text","msg":"fixture "}\n\ndata: {"type":"text","msg":"answer"}\n\ndata: [DONE]\n\n'));
    const result = await run(true);
    expect(result.response.status).toBe(200);
    expect(result.claudeRequestScoped).toBeUndefined();
    const { text, failed } = await drain(result.response);
    expect(failed).toBe(false);
    const frames = text.trim().split("\n\n");
    expect(frames.at(-1)).toBe("data: [DONE]");
    expect(frames.filter((frame) => frame.includes('"finish_reason":"stop"'))).toHaveLength(1);
    expect(text).toContain('"reasoning_content":"plan"');
    expect(text).toContain('"content":"answer"');
  });
  it("keeps a valid buffered reply with its content and usage", async () => {
    upstream(() => sse('data: [TRACEID:synthetic]\n\ndata: {"type":"text","msg":"fixture answer"}\n\n'));
    const result = await run(false);
    const json = await result.response.json();
    expect(json.choices[0]).toMatchObject({ message: { content: "fixture answer" }, finish_reason: "stop" });
    expect(json.usage.completion_tokens).toBeGreaterThan(0);
  });
  it.each(["data: {broken}\n\n", 'data: {"error":{"message":"synthetic quota refusal"}}\n\n'])("errors a stream after partial text without a success terminal: %j", async (tail) => {
    upstream(() => sse(`data: {"type":"text","msg":"partial fixture"}\n\n${tail}data: {"type":"text","msg":"after failure"}\n\n`));
    const result = await run(true);
    expect(result.response.status).toBe(200);
    const { text, failed } = await drain(result.response);
    expect(failed).toBe(true);
    expect(text).toContain("partial fixture");
    for (const forbidden of ["after failure", "[DONE]", '"finish_reason":"stop"', "synthetic quota refusal"]) expect(text).not.toContain(forbidden);
  });
  it.each([
    ["reset", () => { throw new TypeError("synthetic connection reset"); }, 502, true],
    ["5xx", () => Response.json({ error: "synthetic" }, { status: 503 }), 503, true],
    ["auth refusal", () => Response.json({ error: "synthetic" }, { status: 401 }), 401, false],
    ["quota refusal", () => Response.json({ error: "synthetic" }, { status: 429 }), 429, false],
  ])("classifies a chat %s", async (_label, chat, status, scoped) => {
    upstream(chat);
    const result = await run(false);
    expect(result.response.status).toBe(status);
    expect(result.claudeRequestScoped === true).toBe(scoped);
    expect(result.response.upstreamPartialOutput === true).toBe(scoped);
  });
  it("keeps a conversation-create failure eligible for fallback", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "synthetic" }, { status: 502 })));
    const result = await run(false);
    expect(result.response.status).toBe(502);
    expect(result.claudeRequestScoped).toBeUndefined();
  });
});

describe("Yuanbao public routes after an uncertain chat send", () => {
  let flow;
  const otherValues = { hy_user: "synthetic-user-b", hy_token: "synthetic-token-b" };
  const cookie = (v) => `hy_source=web; hy_user=${v.hy_user}; hy_token=${v.hy_token}`;
  const CREATE = "https://yuanbao.tencent.com/api/user/agent/conversation/create";
  const CHAT = "https://yuanbao.tencent.com/api/chat/synthetic-conversation";
  const model = "yuanbao-web/deepseek-v3";
  beforeEach(async () => {
    vi.doUnmock("open-sse/utils/proxyFetch.js");
    flow = await cookiePublicFlow2034("yuanbao-web");
  });
  afterEach(async () => { await flow?.close(); flow = undefined; });
  async function accounts() {
    const a = await flow.imported({ action: "create", name: "First" }, { origin, cookies: cookies(values) });
    const b = await flow.imported({ action: "create", name: "Second" }, { origin, cookies: cookies(otherValues) });
    await flow.db.updateProviderConnection(a.id, { priority: 1 });
    await flow.db.updateProviderConnection(b.id, { priority: 2 });
    return { a, b, da: await flow.bind(a.id, "a"), db: await flow.bind(b.id, "b") };
  }
  // Every physical send: exact URL, wire cookie, strict proxy dispatcher and redirect policy.
  const sent = () => flow.network.mock.calls.map(([url, init]) => [String(url), init.headers.Cookie, init.dispatcher, init.redirect]);
  const onA = (da) => [[CREATE, cookie(values), da, "error"], [CHAT, cookie(values), da, "error"]];
  function chatReturns(chat) {
    flow.network.mockImplementation(async (url, init) => String(url).endsWith("/create") ? Response.json({ id: "synthetic-conversation" }) : chat(init));
  }
  async function read(response) {
    let text = "";
    const reader = response.body.getReader();
    try { for (;;) { const { done, value } = await reader.read(); if (done) return text; text += new TextDecoder().decode(value); } } catch { return text; }
  }
  function noSuccess(text, anthropic) {
    // message_start carries a zero usage placeholder; final usage would arrive in message_delta.
    for (const forbidden of ['"finish_reason":"stop"', "end_turn", "message_stop", "message_delta", "completion_tokens"]) expect(text).not.toContain(forbidden);
    if (anthropic) expect(text).not.toContain("[DONE]");
  }
  const routes = [false, true].flatMap((anthropic) => [false, true].map((stream) => [anthropic, stream]));

  it.each(routes.flatMap(([anthropic, stream]) => ["<html>sign in</html>", "data: {broken}\n\n", 'data: {"error":{"message":"synthetic quota refusal"}}\n\n'].map((payload) => [anthropic, stream, payload])))(
    "returns an explicit error for an unusable reply without replay anthropic=%s stream=%s %j", async (anthropic, stream, payload) => {
      const { da } = await accounts();
      chatReturns(() => new Response(payload, { headers: { "content-type": "text/event-stream" } }));
      const response = await flow.dispatch({ model, anthropic, stream });
      const text = await read(response);
      expect(response.status, text).toBe(502);
      expect(text).toContain("unusable or failed frame");
      expect(text).not.toContain("synthetic quota refusal");
      noSuccess(text, anthropic);
      expect(sent()).toEqual(onA(da));
      const exposed = JSON.stringify([text, await (await flow.list()).text(), flow.logs.flatMap((spy) => spy.mock.calls)]);
      for (const secret of [...Object.values(values), ...Object.values(otherValues)]) expect(exposed).not.toContain(secret);
    });

  it.each(routes.flatMap(([anthropic, stream]) => ["reset", "5xx", "deadline"].map((mode) => [anthropic, stream, mode])))(
    "does not replay anthropic=%s stream=%s after a chat %s", async (anthropic, stream, mode) => {
      const { da } = await accounts();
      chatReturns(() => {
        if (mode === "reset") throw new TypeError("synthetic connection reset");
        if (mode === "5xx") return Response.json({ error: "synthetic" }, { status: 503 });
        return new Response(new ReadableStream({ start(controller) { setTimeout(() => { try { controller.close(); } catch { /* cancelled */ } }, 2000); } }), { headers: { "content-type": "text/event-stream" } });
      });
      const response = await flow.dispatch({ model, anthropic, stream });
      const text = await read(response);
      expect(response.status, text).toBeGreaterThanOrEqual(500);
      noSuccess(text, anthropic);
      expect(sent()).toEqual(onA(da));
    });

  it.each([false, true])("ends a broken stream after partial text without replay anthropic=%s", async (anthropic) => {
    const { da } = await accounts();
    chatReturns(() => new Response('data: {"type":"text","msg":"partial fixture"}\n\ndata: {broken}\n\n', { headers: { "content-type": "text/event-stream" } }));
    const text = await read(await flow.dispatch({ model, anthropic, stream: true }));
    expect(text).toContain("partial fixture");
    noSuccess(text, anthropic);
    if (!anthropic) expect(text).not.toMatch(/\[DONE\][\s\S]*partial fixture/);
    expect(sent()).toEqual(onA(da));
  });

  it.each([false, true])("does not replay a client abort during the chat send anthropic=%s", async (anthropic) => {
    const { da } = await accounts();
    const abort = new AbortController();
    chatReturns(() => { abort.abort(); throw new DOMException("aborted", "AbortError"); });
    const response = await flow.dispatch({ model, anthropic, signal: abort.signal });
    expect(response.status).toBeGreaterThanOrEqual(400);
    noSuccess(await read(response), anthropic);
    expect(sent()).toEqual(onA(da));
  });

  it.each([401, 429])("falls back to the second account after a proven chat refusal %s", async (status) => {
    const { da, db: dispatcher } = await accounts();
    let chats = 0;
    chatReturns(() => ++chats === 1 ? Response.json({ error: "synthetic" }, { status }) : new Response('data: {"type":"text","msg":"fixture answer"}\n\n', { headers: { "content-type": "text/event-stream" } }));
    const response = await flow.dispatch({ model });
    const text = await response.text();
    expect(response.status, text).toBe(200);
    expect(text).toContain("fixture answer");
    expect(sent()).toEqual([...onA(da), [CREATE, cookie(otherValues), dispatcher, "error"], [CHAT, cookie(otherValues), dispatcher, "error"]]);
  });

  it.each([false, true])("enforces a real client API key's connection scope anthropic=%s", async (anthropic) => {
    const { a, b, da, db: dispatcher } = await accounts();
    const keyA = await flow.db.createApiKey("first", "synthetic-machine", [], null, null, { providerConnectionIds: [a.id] });
    const keyB = await flow.db.createApiKey("second", "synthetic-machine", [], null, null, { providerConnectionIds: [b.id] });
    await flow.db.updateSettings({ requireApiKey: true });
    chatReturns(() => new Response('data: {"type":"text","msg":"fixture answer"}\n\n', { headers: { "content-type": "text/event-stream" } }));
    for (const headers of [{ authorization: `Bearer ${keyB.key}` }, { authorization: "Bearer synthetic-invalid" }, {}]) {
      const refused = await flow.dispatch({ model, anthropic, id: a.id, headers });
      expect(refused.status).toBeGreaterThanOrEqual(400);
    }
    expect(flow.network).not.toHaveBeenCalled();
    const response = await flow.dispatch({ model, anthropic, id: a.id, headers: { authorization: `Bearer ${keyA.key}` } });
    expect(response.status, await response.text()).toBe(200);
    expect(sent()).toEqual(onA(da));
    flow.network.mockClear();
    const unpinned = await flow.dispatch({ model, anthropic, headers: { authorization: `Bearer ${keyB.key}` } });
    expect(unpinned.status, await unpinned.text()).toBe(200);
    expect(sent()).toEqual([[CREATE, cookie(otherValues), dispatcher, "error"], [CHAT, cookie(otherValues), dispatcher, "error"]]);
  });
});
