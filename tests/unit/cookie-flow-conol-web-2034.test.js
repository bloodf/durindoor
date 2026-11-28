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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conol-2034-"));
  process.env.DATA_DIR = dir;
  return { original, dir, getAdapter: vi.fn(), getAdapterSync: vi.fn(), access: vi.fn(), operator: vi.fn(), origin: vi.fn() };
});
vi.mock("@/lib/db/driver.js", () => ({ getAdapter: state.getAdapter, getAdapterSync: state.getAdapterSync }));
vi.mock("@/dashboardGuard", () => ({ canAccessManagementApi: state.access, isOperatorRequest: state.operator, hasExactRequestOrigin: state.origin }));
vi.mock("@/lib/localDb", async () => ({
  ...(await import("../../src/lib/db/repos/connectionsRepo.js")),
  getProviderNodeById: vi.fn(), getProviderNodes: vi.fn(), getProxyPoolById: vi.fn(),
}));

import { POST as pair } from "../../src/app/api/providers/cookie-import/pairing/route.js";
import { POST as importCookies } from "../../src/app/api/providers/cookie-import/route.js";
import { clearPairings } from "../../src/lib/providers/cookieImport/pairing.js";
import { getCookieImportContract } from "../../src/lib/providers/cookieImport/contract.js";
import { createProviderConnection, getProviderConnectionById } from "../../src/lib/db/repos/connectionsRepo.js";
import { prepareCapture, runCapture, confirmationFor } from "../../extensions/provider-cookie-capture/capture.js";
import { parseCookieHeaderValue, parseCurlCommand, parseHarDocument, buildImportCandidates } from "../../src/shared/utils/cookieImportParser.js";
import { ConolWebExecutor } from "../../open-sse/executors/conol-web.js";

const DASH = "https://dashboard.example";
const ORIGIN = "https://conol.ai";
const NAME = "__Secure-better-auth.session_token";
const A = "synthetic-conol-account-a";
const B = "synthetic-conol-account-b";
let db, logs;
const request = (url, body, headers = {}) => new NextRequest(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
const issue = async (target) => pair(request(`${DASH}/api/providers/cookie-import/pairing`, { provider: "conol-web", ...target }, { origin: DASH, "x-9r-cli-token": "synthetic-operator" }));
const submit = (p, body, token = p.token) => importCookies(request(p.importUrl, body, { [p.header]: token }));
const cookie = (value, extra = {}) => ({ name: NAME, value, domain: "conol.ai", secure: true, ...extra });
const body = (cookies, extra = {}) => ({ provider: "conol-web", origin: ORIGIN, cookies, ...extra });
const issued = async (target) => { const res = await issue(target); expect(res.status).toBe(201); return (await res.json()).pairing; };

beforeEach(() => {
  clearPairings();
  vi.stubEnv("BASE_URL", DASH);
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
  logs = ["log", "info", "warn", "error", "debug"].map((method) => vi.spyOn(console, method).mockImplementation(() => {}));
});
afterEach(() => { db.close(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });
afterAll(() => { if (state.original === undefined) delete process.env.DATA_DIR; else process.env.DATA_DIR = state.original; fs.rmSync(state.dir, { recursive: true, force: true }); });

function browser(value = A, tabUrl = `${ORIGIN}/`) {
  const get = vi.fn(async () => cookie(value));
  const granted = new Set();
  const names = (q) => [...(q.permissions ?? []), ...(q.origins ?? [])];
  return { get, chrome: {
    tabs: { query: vi.fn(async () => [{ id: 7, url: tabUrl }]), get: vi.fn(async () => ({ id: 7, url: tabUrl })) },
    permissions: { contains: vi.fn(async (q) => names(q).every((n) => granted.has(n))), request: vi.fn(async (q) => { names(q).forEach((n) => granted.add(n)); return true; }), remove: vi.fn(async (q) => { names(q).forEach((n) => granted.delete(n)); return true; }) },
    cookies: { get, getAll: vi.fn(), getAllCookieStores: vi.fn(async () => [{ id: "selected", tabIds: [7] }, { id: "other", tabIds: [8] }]) },
    scripting: { executeScript: vi.fn() },
  } };
}

describe("conol-web real cookie flow (#2034)", () => {
  it("captures the paired tab's exact cookie, stores it and sends the selected account to the executor", async () => {
    const p = await issued({ action: "create", name: "Account A" });
    expect(p.contract).toMatchObject({ origin: ORIGIN, cookieNames: [NAME], cookiePrefixes: [] });
    expect(p.contract.optionalCookies ?? []).toEqual([]);
    expect(p.contract.localStorageKeys ?? []).toEqual([]);
    const b = browser();
    const prepared = await prepareCapture({ chrome: b.chrome, text: JSON.stringify(p) });
    expect(prepared.ok).toBe(true);
    const fetch = vi.fn(async (url, init) => importCookies(new NextRequest(url, init)));
    const result = await runCapture({ chrome: b.chrome, fetch, plan: prepared.plan, confirmed: confirmationFor(prepared.plan) });
    expect(result.ok).toBe(true);
    expect(b.get).toHaveBeenCalledTimes(1);
    expect(b.get).toHaveBeenCalledWith({ url: `${ORIGIN}/`, name: NAME, storeId: "selected" });
    expect(b.chrome.cookies.getAll).not.toHaveBeenCalled();
    expect(b.chrome.scripting.executeScript).not.toHaveBeenCalled();
    const payload = JSON.parse(fetch.mock.calls[0][1].body);
    expect(payload.cookies).toEqual([cookie(A)]);
    const rows = db.all("SELECT * FROM providerConnections");
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain(A);
    const accountA = await getProviderConnectionById(rows[0].id);
    expect(accountA.apiKey).toBe(`${NAME}=${A}`);
    const accountB = await createProviderConnection({ provider: "conol-web", authType: "cookie", name: "Account B", apiKey: `${NAME}=${B}`, isActive: true }, { createOnly: true });
    const seen = [];
    vi.stubGlobal("fetch", vi.fn(async (url, init) => {
      seen.push([String(url), init.headers.Cookie]);
      if (String(url).endsWith("/api/sessions")) return Response.json({ sessionId: "synthetic-session" }, { status: 201 });
      if (String(url).endsWith("/model")) return Response.json({});
      if (String(url).endsWith("?logDeltas=1")) return new Response(`${JSON.stringify({ type: "assistant", text: "synthetic reply" })}\n${JSON.stringify({ type: "done" })}\n`);
      if (String(url).endsWith("/messages")) return new Response(null, { status: 202 });
      throw new Error("unexpected request");
    }));
    const execution = await new ConolWebExecutor().execute({ model: "claude-fable-5", body: { messages: [{ role: "user", content: "hello" }] }, credentials: accountA });
    expect(execution.response.status).toBe(200);
    expect(await execution.response.text()).toContain("synthetic reply");
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every(([, header]) => header === `${NAME}=${A}`)).toBe(true);
    expect((await getProviderConnectionById(accountB.id)).apiKey).toBe(`${NAME}=${B}`);
    const output = JSON.stringify({ result, execution: { headers: execution.headers, body: execution.transformedBody }, logs: logs.flatMap((s) => s.mock.calls) });
    for (const secret of [A, B, p.token]) expect(output).not.toContain(secret);
    vi.unstubAllGlobals();
  });

  it("parses and imports a selected header, cURL and HAR candidate under the real contract", async () => {
    const contract = getCookieImportContract("conol-web");
    const header = `${NAME}=${A}`;
    const inputs = [
      { kind: "header", parsed: parseCookieHeaderValue(header) },
      { kind: "curl", parsed: parseCurlCommand(`curl '${ORIGIN}/api/agent-servers' -H 'Cookie: ${header}'`) },
      { kind: "har", parsed: parseHarDocument(JSON.stringify({ log: { entries: [{ request: { url: `${ORIGIN}/api/agent-servers`, headers: [{ name: "Cookie", value: header }], cookies: [] } }] } })) },
    ];
    for (const [index, input] of inputs.entries()) {
      expect(input.parsed.ok).toBe(true);
      const selected = buildImportCandidates(input, contract);
      expect(selected.ok).toBe(true);
      const p = await issued({ action: "create", name: `Parsed ${index}` });
      const res = await submit(p, body(selected.candidates[0].cookies));
      expect(res.status).toBe(201);
      expect(JSON.stringify(await res.json())).not.toContain(A);
    }
    const foreign = parseCurlCommand(`curl 'https://evil.example/' -H 'Cookie: ${header}'`);
    expect(buildImportCandidates({ kind: "curl", parsed: foreign }, contract)).toMatchObject({ ok: false });
  });

  it("binds updates to the selected provider and refuses foreign, expired and unsupported credentials", async () => {
    state.access.mockResolvedValueOnce(false);
    expect((await issue({ action: "create", name: "Denied" })).status).toBe(403);
    const other = await createProviderConnection({ provider: "grok-web", authType: "cookie", name: "Other", apiKey: "sso=synthetic-other", isActive: true }, { createOnly: true });
    expect((await issue({ action: "update", connectionId: other.id })).status).toBe(409);
    const existing = await createProviderConnection({ provider: "conol-web", authType: "cookie", name: "Existing", apiKey: `${NAME}=${A}`, isActive: true }, { createOnly: true });
    for (const bad of [body([cookie(B)], { origin: "https://conol.ai.evil.example" }), body([cookie(B, { expirationDate: 1 })]), body([cookie(B, { name: `${NAME}.0` })]), body([cookie(B)], { localStorage: { token: B } })]) {
      const p = await issued({ action: "update", connectionId: existing.id });
      const res = await submit(p, { ...bad, connectionId: existing.id });
      expect(res.status).toBe(400);
      expect(JSON.stringify(await res.json())).not.toContain(B);
    }
    expect((await getProviderConnectionById(existing.id)).apiKey).toBe(`${NAME}=${A}`);
    const p = await issued({ action: "update", connectionId: existing.id });
    expect((await submit(p, body([cookie(B)], { connectionId: existing.id }), "ddpair_" + "A".repeat(43))).status).toBe(401);
    const updated = await submit(p, body([cookie(B)], { connectionId: existing.id }));
    expect(updated.status).toBe(200);
    expect(JSON.stringify(await updated.json())).not.toContain(B);
    expect((await getProviderConnectionById(existing.id)).apiKey).toBe(`${NAME}=${B}`);
    expect((await getProviderConnectionById(other.id)).apiKey).toBe("sso=synthetic-other");
    const wrongTab = browser(A, "https://conol.ai.evil.example/");
    const next = await issued({ action: "create", name: "Wrong tab" });
    expect((await prepareCapture({ chrome: wrongTab.chrome, text: JSON.stringify(next) })).code).toBe("wrong_tab");
    expect(wrongTab.get).not.toHaveBeenCalled();
    const logged = JSON.stringify(logs.flatMap((s) => s.mock.calls));
    for (const secret of [A, B, p.token, next.token]) expect(logged).not.toContain(secret);
  });
});

describe("conol-web public route dispatch (#2034)", () => {
  it.each([false, true])("does not rotate a pinned request after vendor refusal (stream=%s)", async (stream) => {
    const { cookiePublicFlow2034 } = await import("./helpers/cookiePublicFlow2034.js");
    const flow = await cookiePublicFlow2034("conol-web");
    try {
      const a = await flow.imported({ action: "create", name: "Refused A" }, { origin: ORIGIN, cookies: [cookie(A)] });
      const b = await flow.imported({ action: "create", name: "Refused B" }, { origin: ORIGIN, cookies: [cookie(B)] });
      const proxyA = await flow.bind(a.id, "refused-a");
      await flow.bind(b.id, "refused-b");
      flow.network.mockResolvedValue(new Response("refused", { status: 401 }));
      const response = await flow.dispatch({ model: "cnl/claude-fable-5", stream, id: a.id });
      const text = await response.text();
      expect(response.status).toBeGreaterThanOrEqual(400);
      expect(text).not.toContain("[DONE]");
      expect(flow.network).toHaveBeenCalledTimes(1);
      const [, init] = flow.network.mock.calls[0];
      expect(new Headers(init.headers).get("cookie")).toBe(`${NAME}=${A}`);
      expect(init.dispatcher).toBe(proxyA);
      expect(text).not.toContain(A);
      expect(text).not.toContain(B);
    } finally {
      await flow.close();
    }
  });
  it.each([
    [false, false, "header"], [false, true, "curl"], [true, false, "har"], [true, true, "header"],
  ])("dispatches pinned imported credentials through the selected proxy (anthropic=%s, stream=%s, input=%s)", async (anthropic, stream, kind) => {
    const { cookiePublicFlow2034 } = await import("./helpers/cookiePublicFlow2034.js");
    const flow = await cookiePublicFlow2034("conol-web");
    try {
      const header = `${NAME}=${A}`;
      const parsed = kind === "header" ? parseCookieHeaderValue(header) : kind === "curl"
        ? parseCurlCommand(`curl '${ORIGIN}/api/agent-servers' -H 'Cookie: ${header}'`)
        : parseHarDocument(JSON.stringify({ log: { entries: [{ request: { url: `${ORIGIN}/api/agent-servers`, headers: [{ name: "Cookie", value: header }], cookies: [] } }] } }));
      const selected = buildImportCandidates({ kind, parsed }, getCookieImportContract("conol-web"));
      expect(selected.ok).toBe(true);
      const a = await flow.imported({ action: "create", name: "Public A" }, { origin: ORIGIN, cookies: selected.candidates[0].cookies });
      expect(a.apiKey).toBe(header);
      const b = await flow.imported({ action: "create", name: "Public B" }, { origin: ORIGIN, cookies: [cookie(B)] });
      const proxyA = await flow.bind(a.id, "a");
      await flow.bind(b.id, "b");
      flow.network.mockImplementation(async (url) => {
        const path = String(url);
        if (path.endsWith("/api/sessions")) return Response.json({ sessionId: "synthetic-session" }, { status: 201 });
        if (path.endsWith("/model")) return Response.json({});
        if (path.endsWith("/messages")) return new Response(null, { status: 202 });
        if (path.endsWith("?logDeltas=1")) return new Response('{"type":"assistant","text":"synthetic reply"}\n{"type":"done"}\n');
        throw Error("Unexpected vendor request");
      });
      const response = await flow.dispatch({ model: "cnl/claude-fable-5", anthropic, stream, id: a.id });
      const text = await response.text();
      expect(response.status, text).toBe(200);
      expect(text).toContain("synthetic reply");
      expect(flow.network).toHaveBeenCalledTimes(6);
      for (const [, init] of flow.network.mock.calls) {
        expect(new Headers(init.headers).get("cookie")).toBe(`${NAME}=${A}`);
        expect(init.dispatcher).toBe(proxyA);
      }
      const output = JSON.stringify({ text, listing: await (await flow.list()).json(), logs: flow.logs.flatMap((spy) => spy.mock.calls) });
      expect(output).not.toContain(A);
      expect(output).not.toContain(B);
    } finally {
      await flow.close();
    }
  });
});

// Vendor frames are synthetic. Selection, admission, imports and quota tickets stay real.
const publicModes = [[false, false], [false, true], [true, false], [true, true]];
function conolVendor(url) {
  const path = String(url);
  if (path.endsWith("/api/sessions")) return Response.json({ sessionId: "synthetic-session" }, { status: 201 });
  if (path.endsWith("/model")) return Response.json({});
  if (path.endsWith("/messages")) return new Response(null, { status: 202 });
  if (path.endsWith("?logDeltas=1")) return new Response('{"type":"assistant","text":"synthetic reply"}\n{"type":"done"}\n');
  throw Error("Unexpected vendor URL");
}
async function publicAccounts(flow) {
  const a = await flow.imported({ action: "create", name: "Ordered A" }, body([cookie(A)]));
  const b = await flow.imported({ action: "create", name: "Ordered B" }, body([cookie(B)]));
  await flow.db.updateProviderConnection(a.id, { priority: 1 });
  await flow.db.updateProviderConnection(b.id, { priority: 2 });
  const da = await flow.bind(a.id, "ordered-a");
  const db = await flow.bind(b.id, "ordered-b");
  const key = await flow.db.createApiKey("public caller", "synthetic-machine", [], null, null, { providerConnectionIds: [a.id, b.id] });
  await flow.db.updateSettings({ requireApiKey: true });
  return { a, b, da, db, key, headers: { authorization: `Bearer ${key.key}` } };
}
function noSuccess(text) {
  for (const marker of ["[DONE]", '"finish_reason":"stop"', "event: message_stop"]) expect(text).not.toContain(marker);
}
async function publicRedaction(flow, text, secrets = []) {
  const output = JSON.stringify({ text, listing: await (await flow.list()).json(), logs: flow.logs.flatMap((spy) => spy.mock.calls) });
  for (const secret of [A, B, ...secrets]) expect(output).not.toContain(secret);
}
function accountSnapshot(flow, value, dispatcher) {
  expect(flow.network.mock.calls.length).toBeGreaterThan(0);
  for (const [, init] of flow.network.mock.calls) {
    expect(new Headers(init.headers).get("cookie")).toBe(`${NAME}=${value}`);
    expect(init.dispatcher).toBe(dispatcher);
    expect(JSON.stringify({ headers: init.headers, body: init.body })).not.toContain("Bearer ");
  }
}
describe("conol authenticated public acceptance (#2034)", () => {
  it.each(publicModes)("enforces stored client ownership (anthropic=%s, stream=%s)", async (anthropic, stream) => {
    const { cookiePublicFlow2034 } = await import("./helpers/cookiePublicFlow2034.js");
    const flow = await cookiePublicFlow2034("conol-web");
    try {
      const { a, b, da } = await publicAccounts(flow);
      const key = await flow.db.createApiKey("only A", "synthetic-machine", [], null, null, { providerConnectionIds: [a.id] });
      flow.network.mockImplementation(conolVendor);
      const headers = anthropic ? { "x-api-key": key.key } : { authorization: `Bearer ${key.key}` };
      const response = await flow.dispatch({ model: "cnl/claude-fable-5", anthropic, stream, id: a.id, headers });
      const text = await response.text();
      expect(response.status, text).toBe(200);
      expect(text).toContain("synthetic reply");
      accountSnapshot(flow, A, da);
      await publicRedaction(flow, text, [key.key]);
      const before = await flow.db.getProviderConnectionById(b.id);
      flow.network.mockClear();
      for (const denied of [headers, { authorization: "Bearer synthetic-invalid" }, {}]) {
        const refusal = await flow.dispatch({ model: "cnl/claude-fable-5", anthropic, stream, id: b.id, headers: denied });
        const wire = await refusal.text();
        expect(refusal.status, wire).toBeGreaterThanOrEqual(400);
        noSuccess(wire);
        expect(flow.network).not.toHaveBeenCalled();
        await publicRedaction(flow, wire, [key.key]);
      }
      expect(await flow.db.getProviderConnectionById(b.id)).toEqual(before);
    } finally { await flow.close(); }
  });

  it("updates only the paired stored account and refuses unsafe metadata or foreign authority without writes", async () => {
    const { cookiePublicFlow2034 } = await import("./helpers/cookiePublicFlow2034.js");
    const flow = await cookiePublicFlow2034("conol-web");
    try {
      const { a, b } = await publicAccounts(flow);
      const before = await Promise.all([a.id, b.id].map(flow.db.getProviderConnectionById));
      expect((await flow.pairResponse({ action: "update", connectionId: a.id }, "synthetic-foreign-owner")).status).toBe(403);
      for (const change of [{ origin: "https://conol.ai.evil.example" }, { cookies: [cookie(B, { expirationDate: 1 })] }, { localStorage: { token: B } }, { connectionId: b.id }]) {
        const p = await flow.issue({ action: "update", connectionId: a.id });
        const refusal = await flow.submit(p, { ...body([cookie(B)]), connectionId: a.id, ...change });
        expect(refusal.status).toBeGreaterThanOrEqual(400);
        await publicRedaction(flow, await refusal.text(), [p.token]);
        expect(await Promise.all([a.id, b.id].map(flow.db.getProviderConnectionById))).toEqual(before);
      }
      await flow.imported({ action: "update", connectionId: a.id }, body([cookie("synthetic-conol-rotated")]));
      expect((await flow.db.getProviderConnectionById(a.id)).apiKey).toBe(`${NAME}=synthetic-conol-rotated`);
      expect(await flow.db.getProviderConnectionById(b.id)).toEqual(before[1]);
    } finally { await flow.close(); }
  });

  it.each([401, 403, 429].flatMap((status) => publicModes.map((mode) => [status, ...mode])))("falls back only after explicit pre-submit %s refusal (anthropic=%s, stream=%s)", async (status, anthropic, stream) => {
    const { cookiePublicFlow2034 } = await import("./helpers/cookiePublicFlow2034.js");
    const flow = await cookiePublicFlow2034("conol-web");
    try {
      const { da, db, headers, key } = await publicAccounts(flow);
      flow.network.mockResolvedValueOnce(new Response("synthetic refusal", { status })).mockImplementation(conolVendor);
      const response = await flow.dispatch({ model: "cnl/claude-fable-5", anthropic, stream, headers });
      const text = await response.text();
      expect(response.status, text).toBe(200);
      expect(text).toContain("synthetic reply");
      expect(flow.network).toHaveBeenCalledTimes(7);
      expect(flow.network.mock.calls.map(([, init]) => [new Headers(init.headers).get("cookie"), init.dispatcher])).toEqual([[`${NAME}=${A}`, da], ...Array.from({ length: 6 }, () => [`${NAME}=${B}`, db])]);
      await publicRedaction(flow, text, [key.key]);
    } finally { await flow.close(); }
  });

  it.each(["malformed", "HTML", "partial EOF", "partial reset", "uncertain submit", "quota refusal", "abort", "body deadline"].flatMap((kind) => publicModes.map((mode) => [kind, ...mode])))("keeps %s terminal without replay (anthropic=%s, stream=%s)", async (kind, anthropic, stream) => {
    const { cookiePublicFlow2034 } = await import("./helpers/cookiePublicFlow2034.js");
    const flow = await cookiePublicFlow2034("conol-web");
    try {
      const { a, da, headers, key } = await publicAccounts(flow);
      const controller = new AbortController();
      const cancel = vi.fn();
      flow.network.mockImplementation(async (url) => {
        const path = String(url);
        if (path.endsWith("/messages")) {
          if (kind === "uncertain submit") throw new TypeError(`synthetic accepted reset ${A}`);
          if (kind === "quota refusal") return new Response("quota", { status: 429 });
        }
        if (!path.endsWith("?logDeltas=1")) return conolVendor(url);
        if (kind === "malformed") return new Response("{broken");
        if (kind === "HTML") return new Response(`<html>${A}</html>`, { headers: { "content-type": "text/html" } });
        if (kind === "partial EOF") return new Response('{"type":"stream_event","delta":{"text":"partial synthetic"}}\n');
        let sent = false;
        return new Response(new ReadableStream({
          pull(c) {
            if (kind === "abort") { controller.abort(); return new Promise(() => {}); }
            if (kind === "body deadline") return new Promise(() => {});
            if (!sent) { sent = true; c.enqueue(new TextEncoder().encode('{"type":"stream_event","delta":{"text":"partial synthetic"}}\n')); }
            else c.error(new TypeError(`synthetic body reset ${A}`));
          }, cancel,
        }));
      });
      const response = await flow.dispatch({ model: "cnl/claude-fable-5", anthropic, stream, headers, signal: controller.signal, ...(kind === "quota refusal" ? { id: a.id } : {}) });
      const text = await response.text();
      expect(response.status, text).toBeGreaterThanOrEqual(400);
      noSuccess(text);
      expect(flow.network).toHaveBeenCalledTimes(["uncertain submit", "quota refusal"].includes(kind) ? 5 : 6);
      accountSnapshot(flow, A, da);
      if (["abort", "body deadline"].includes(kind)) expect(cancel).toHaveBeenCalledTimes(1);
      await publicRedaction(flow, text, [key.key]);
    } finally { await flow.close(); }
  });
});

// Each supported parser mode crosses import and encrypted storage before authenticated dispatch.
it.each(["header", "curl", "har"].flatMap((kind) => publicModes.map((mode) => [kind, ...mode])))("persists %s before authenticated dispatch (anthropic=%s, stream=%s)", async (kind, anthropic, stream) => {
  const { cookiePublicFlow2034 } = await import("./helpers/cookiePublicFlow2034.js");
  const flow = await cookiePublicFlow2034("conol-web");
  try {
    const { a, b, da, headers, key } = await publicAccounts(flow);
    const value = "synthetic-conol-parser-rotated";
    const header = `${NAME}=${value}`;
    const parsed = kind === "header" ? parseCookieHeaderValue(header) : kind === "curl"
      ? parseCurlCommand(`curl '${ORIGIN}/api/agent-servers' -H 'Cookie: ${header}'`)
      : parseHarDocument(JSON.stringify({ log: { entries: [{ request: { url: `${ORIGIN}/api/agent-servers`, headers: [{ name: "Cookie", value: header }], cookies: [] } }] } }));
    const selected = buildImportCandidates({ kind, parsed }, getCookieImportContract("conol-web"));
    expect(selected.ok).toBe(true);
    const before = await flow.db.getProviderConnectionById(b.id);
    const pairing = await flow.issue({ action: "update", connectionId: a.id });
    const response = await flow.submit(pairing, body(selected.candidates[0].cookies, { connectionId: a.id }));
    expect(response.status).toBe(200);
    await publicRedaction(flow, await response.text(), [value, key.key, pairing.token]);
    expect((await flow.db.getProviderConnectionById(a.id)).apiKey).toBe(header);
    expect(await flow.db.getProviderConnectionById(b.id)).toEqual(before);
    flow.network.mockImplementation(conolVendor);
    const result = await flow.dispatch({ model: "cnl/claude-fable-5", anthropic, stream, headers, id: a.id });
    const text = await result.text();
    expect(result.status, text).toBe(200);
    expect(text).toContain("synthetic reply");
    expect(flow.network).toHaveBeenCalledTimes(6);
    accountSnapshot(flow, value, da);
    await publicRedaction(flow, text, [value, key.key, pairing.token]);
  } finally { await flow.close(); }
});
