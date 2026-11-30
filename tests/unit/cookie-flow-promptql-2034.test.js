import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { createBetterSqliteAdapter } from "../../src/lib/db/adapters/betterSqliteAdapter.js";
import { MIGRATIONS } from "../../src/lib/db/migrations/index.js";
import { applyVersionedMigrations } from "../../src/lib/db/migrate.js";
import { prepareCapture, runCapture, confirmationFor } from "../../extensions/provider-cookie-capture/capture.js";
import { getCookieImportContract } from "../../src/lib/providers/cookieImport/contract.js";
import { parseCookieHeaderValue, parseCurlCommand, parseHarDocument, buildImportCandidates, candidatesAreAmbiguous } from "../../src/shared/utils/cookieImportParser.js";
import { PromptQlExecutor } from "../../open-sse/executors/promptql.js";

const state = vi.hoisted(() => ({ getAdapter: vi.fn(), getAdapterSync: vi.fn(), access: vi.fn() }));
vi.mock("@/lib/db/driver.js", () => ({ getAdapter: state.getAdapter, getAdapterSync: state.getAdapterSync }));
vi.mock("@/dashboardGuard", () => ({ canAccessManagementApi: state.access, isOperatorRequest: async () => true, hasExactRequestOrigin: () => true }));
vi.mock("@/lib/localDb", async () => ({ ...(await import("../../src/lib/db/repos/connectionsRepo.js")), getProviderNodeById: vi.fn(), getProviderNodes: vi.fn(), getProxyPoolById: vi.fn() }));
import { POST as pair } from "../../src/app/api/providers/cookie-import/pairing/route.js";
import { POST as submit } from "../../src/app/api/providers/cookie-import/route.js";
import { clearPairings } from "../../src/lib/providers/cookieImport/pairing.js";
import { getProviderConnectionById, createProviderConnection } from "../../src/lib/db/repos/connectionsRepo.js";

const origin = "https://prompt.ql.app";
const dashboard = "https://dashboard.example";
const names = ["__Host-next-auth.csrf-token", "next-auth.session-token"];
const cookies = (who) => names.map((name, i) => ({ name, value: `synthetic-${who}-${i}`, domain: "prompt.ql.app", secure: true }));
const header = (who) => cookies(who).map(({ name, value }) => `${name}=${value}`).join("; ");
const request = (url, body, headers = {}) => new NextRequest(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
let db;
const fixtureDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "promptql-import-"));
beforeEach(() => {
  clearPairings();
  vi.stubEnv("BASE_URL", dashboard);
  vi.stubEnv("DATA_DIR", fixtureDataDir);
  db = createBetterSqliteAdapter(":memory:");
  db.exec("CREATE TABLE _meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
  applyVersionedMigrations(db, MIGRATIONS);
  state.getAdapter.mockResolvedValue(db); state.getAdapterSync.mockReturnValue(db); state.access.mockResolvedValue(true);
});
afterEach(() => { db.close(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });
afterAll(() => { fs.rmSync(fixtureDataDir, { recursive: true, force: true }); });
async function pairing(target) {
  const response = await pair(request(`${dashboard}/api/providers/cookie-import/pairing`, { provider: "promptql", ...target }, { origin: dashboard, "x-9r-cli-token": "synthetic-operator" }));
  expect(response.status).toBe(201);
  return (await response.json()).pairing;
}
async function send(p, body) {
  return submit(request(p.importUrl, body, { [p.header]: p.token }));
}
function browser(items, tabUrl = origin + "/") {
  const reads = [];
  const chrome = {
    tabs: { query: async () => [{ id: 7, url: tabUrl }], get: async () => ({ id: 7, url: tabUrl }) },
    permissions: { contains: async () => true, request: vi.fn(), remove: vi.fn() },
    cookies: { getAllCookieStores: async () => [{ id: "other", tabIds: [8] }, { id: "chosen", tabIds: [7] }], get: async (q) => { reads.push(q); return items.find((c) => c.name === q.name) ?? null; }, getAll: vi.fn() },
    scripting: { executeScript: vi.fn() },
  };
  return { chrome, reads };
}

it("captures the real PromptQL contract into the paired account and consumes that stored session", async () => {
  const logs = ["log", "info", "warn", "error", "debug"].map((key) => vi.spyOn(console, key).mockImplementation(() => {}));
  const p = await pairing({ action: "create", name: "Alice" });
  expect(p.contract).toMatchObject({ origin, cookieNames: names, cookiePrefixes: [] });
  const b = browser(cookies("alice"));
  const prepared = await prepareCapture({ chrome: b.chrome, text: JSON.stringify(p) });
  expect(prepared.ok).toBe(true);
  const fetchImport = vi.fn((url, init) => submit(new NextRequest(url, init)));
  const captured = await runCapture({ chrome: b.chrome, fetch: fetchImport, plan: prepared.plan, confirmed: confirmationFor(prepared.plan) });
  expect(captured.ok).toBe(true);
  expect(b.reads.map((r) => [r.name, r.storeId])).toEqual(names.map((n) => [n, "chosen"]));
  expect(b.chrome.cookies.getAll).not.toHaveBeenCalled();
  expect(b.chrome.scripting.executeScript).not.toHaveBeenCalled();
  const stored = await getProviderConnectionById(captured.connection.id);
  expect(stored.apiKey).toBe(header("alice"));
  const token = `e.${Buffer.from(JSON.stringify({ iss: "enrich-token", exp: 4102444800, "https://promptql.hasura.io": { "x-hasura-project-id": "synthetic-project" } })).toString("base64url")}.s`;
  const upstream = vi.fn(async (url, init) => {
    if (String(url).includes("/ddn/project/token")) { expect(new Headers(init.headers).get("cookie")).toBe(header("alice")); return Response.json({ token }); }
    expect(new Headers(init.headers).get("authorization")).toBe(`Bearer ${token}`);
    return Response.json({ data: { llm_config: [] } });
  });
  expect(await new PromptQlExecutor({ fetch: upstream }).execute({ credentials: stored, action: "models", body: {} })).toEqual({ models: [] });
  expect(upstream).toHaveBeenCalledTimes(2);
  const visible = JSON.stringify([captured, logs.flatMap((s) => s.mock.calls)]);
  for (const secret of [p.token, ...cookies("alice").map((c) => c.value), token]) expect(visible).not.toContain(secret);
});

it("parses and selects PromptQL Cookie, cURL and HAR candidates without merging accounts", () => {
  const contract = getCookieImportContract("promptql");
  const parsed = [
    ["header", parseCookieHeaderValue(`Cookie: ${header("alice")}; tracking=noise`)],
    ["curl", parseCurlCommand(`curl '${origin}/' -H 'Cookie: ${header("alice")}'`)],
    ["har", parseHarDocument(JSON.stringify({ log: { entries: ["alice", "bob"].map((who) => ({ request: { url: origin + "/", headers: [{ name: "Cookie", value: header(who) }] } })) } }))],
  ];
  for (const [kind, input] of parsed) {
    expect(input.ok).toBe(true);
    const result = buildImportCandidates({ kind, parsed: input }, contract);
    expect(result.ok).toBe(true);
    expect(result.candidates[0].cookies).toEqual(cookies("alice").map(({ name, value }) => ({ name, value })));
    if (kind === "har") expect(candidatesAreAmbiguous(result.candidates)).toBe(true);
  }
  expect(buildImportCandidates({ kind: "curl", parsed: parseCurlCommand(`curl 'https://evil.example/' -H 'Cookie: ${header("alice")}'`) }, contract).ok).toBe(false);
  expect(buildImportCandidates({ kind: "header", parsed: parseCookieHeaderValue(`${names[0]}=synthetic; ${names[1]}.0=synthetic`) }, contract).ok).toBe(false);
});

it("binds updates to the chosen PromptQL connection and refuses foreign origins and expired cookies", async () => {
  const alice = await createProviderConnection({ provider: "promptql", authType: "cookie", name: "Alice", apiKey: header("alice"), isActive: true }, { createOnly: true });
  const bob = await createProviderConnection({ provider: "promptql", authType: "cookie", name: "Bob", apiKey: header("bob"), isActive: true }, { createOnly: true });
  const p = await pairing({ action: "update", connectionId: alice.id });
  expect((await send(p, { provider: "promptql", connectionId: bob.id, origin, cookies: cookies("new") })).status).toBe(409);
  const update = await pairing({ action: "update", connectionId: alice.id });
  const response = await send(update, { provider: "promptql", connectionId: alice.id, origin, cookies: cookies("new") });
  expect(response.status).toBe(200);
  expect(await response.text()).not.toContain("synthetic-new");
  expect((await getProviderConnectionById(alice.id)).apiKey).toBe(header("new"));
  expect((await getProviderConnectionById(bob.id)).apiKey).toBe(header("bob"));
  for (const body of [{ origin: "https://prompt.ql.app.evil.example", cookies: cookies("x") }, { origin, cookies: cookies("x").map((c) => ({ ...c, expirationDate: 1 })) }]) {
    const fresh = await pairing({ action: "create", name: "Refused" });
    expect((await send(fresh, { provider: "promptql", ...body })).status).toBe(400);
  }
  const wrongTab = browser(cookies("x"), "https://evil.example/");
  const fresh = await pairing({ action: "create", name: "Tab" });
  expect((await prepareCapture({ chrome: wrongTab.chrome, text: JSON.stringify(fresh) })).code).toBe("wrong_tab");
  state.access.mockResolvedValue(false);
  expect((await pair(request(`${dashboard}/api/providers/cookie-import/pairing`, { provider: "promptql", action: "create", name: "Denied" }, { origin: dashboard }))).status).toBe(403);
});

/**
 * Public-route evidence for PromptQL (#2034). Each case imports synthetic cookies
 * through real pairing and import into isolated SQLite, binds each account to its
 * own strict proxy pool, then calls the actual OpenAI or Anthropic public route.
 * Only vendor network frames and the operator boundary are synthetic.
 */
describe("promptql public route dispatch (#2034)", () => {
  const REFRESH = "https://auth.pro.ql.app/ddn/project/token";
  const GQL = "https://data.prompt.ql.app/promptql/playground-v2-hge/v1/graphql";
  const MODEL = "pql/gpt-5.6-sol";
  const jwt = (who) => `e.${Buffer.from(JSON.stringify({ iss: "enrich-token", exp: 4102444800, "https://promptql.hasura.io": { "x-hasura-project-id": `project-${who}` } })).toString("base64url")}.${who}`;
  const accounts = ["alice", "bob", "carol"];
  const byCookie = (value) => accounts.find((who) => value === header(who));
  const byToken = (value) => accounts.find((who) => value === `Bearer ${jwt(who)}`);
  const defaults = {
    exchange: (who) => Response.json({ token: jwt(who) }),
    FetchLlmConfigs: () => Response.json({ data: { llm_config: [{ id: "cfg-sol", display_label: "Sol", model_reference: "gpt-5.6-sol", model_id: "gpt-5.6-sol" }] } }),
    StartThreadWithModel: (who) => Response.json({ data: { start_thread: { thread_id: `thread-${who}`, thread_events: [] } } }),
    QueryThreadEvents: (who) => Response.json({ data: { thread_events: [{ thread_event_id: 1, event_data: { type: "final_response", message: `synthetic reply ${who}` } }] } }),
  };
  /** Network-only vendor: identify the account by the exact credential it sent. */
  function vendor(flow, overrides = {}) {
    const calls = [];
    flow.network.mockImplementation(async (url, init) => {
      const headers = new Headers(init.headers);
      const target = String(url);
      if (target === REFRESH) {
        const who = byCookie(headers.get("cookie"));
        calls.push({ op: "exchange", who, cookie: headers.get("cookie"), authorization: headers.get("authorization"), dispatcher: init.dispatcher?.label });
        return (overrides.exchange ?? defaults.exchange)(who, init);
      }
      if (target === GQL) {
        const who = byToken(headers.get("authorization"));
        const { operationName } = JSON.parse(init.body);
        calls.push({ op: operationName, who, cookie: headers.get("cookie"), authorization: headers.get("authorization"), dispatcher: init.dispatcher?.label });
        return (overrides[operationName] ?? defaults[operationName])(who, init);
      }
      throw Error(`Unexpected vendor request ${target}`);
    });
    return calls;
  }
  const happy = (who, label) => [
    { op: "exchange", who, cookie: header(who), authorization: null, dispatcher: label },
    ...["FetchLlmConfigs", "StartThreadWithModel", "QueryThreadEvents"].map((op) => ({ op, who, cookie: null, authorization: `Bearer ${jwt(who)}`, dispatcher: label })),
  ];
  async function twoAccounts(flow, a = cookies("alice"), b = cookies("bob")) {
    const alice = await flow.imported({ action: "create", name: "Alice" }, { origin, cookies: a });
    const bob = await flow.imported({ action: "create", name: "Bob" }, { origin, cookies: b });
    await flow.bind(alice.id, "alice");
    await flow.bind(bob.id, "bob");
    return { alice, bob };
  }
  async function withFlow(run) {
    const { cookiePublicFlow2034 } = await import("./helpers/cookiePublicFlow2034.js");
    const flow = await cookiePublicFlow2034("promptql");
    try { await run(flow); } finally { await flow.close(); }
  }
  const secrets = () => [...accounts.flatMap((who) => cookies(who).map((c) => c.value)), ...accounts.map(jwt)];
  async function visibleOutput(flow, text) {
    return JSON.stringify({ text, listing: await (await flow.list()).json(), logs: flow.logs.flatMap((spy) => spy.mock.calls) });
  }

  it.each([
    [false, false, "header"], [false, true, "curl"], [true, false, "har"], [true, true, "header"],
    [false, false, "har"], [true, true, "curl"],
  ])("dispatches a pinned import through only its account and proxy (anthropic=%s, stream=%s, input=%s)", async (anthropic, stream, kind) => {
    await withFlow(async (flow) => {
      const value = header("alice");
      const parsed = kind === "header" ? parseCookieHeaderValue(`Cookie: ${value}`) : kind === "curl"
        ? parseCurlCommand(`curl '${origin}/' -H 'Cookie: ${value}'`)
        : parseHarDocument(JSON.stringify({ log: { entries: [{ request: { url: `${origin}/`, headers: [{ name: "Cookie", value }], cookies: [] } }] } }));
      const selected = buildImportCandidates({ kind, parsed }, getCookieImportContract("promptql"));
      expect(selected.ok).toBe(true);
      const { alice, bob } = await twoAccounts(flow, selected.candidates[0].cookies);
      expect(alice.apiKey).toBe(value);
      expect(bob.apiKey).toBe(header("bob"));
      const calls = vendor(flow);
      const response = await flow.dispatch({ model: MODEL, anthropic, stream, id: alice.id });
      const text = await response.text();
      expect(response.status, text).toBe(200);
      expect(text).toContain("synthetic reply alice");
      expect(text).not.toContain("synthetic reply bob");
      expect(calls).toEqual(happy("alice", "alice"));
      const refreshed = await flow.db.getProviderConnectionById(alice.id);
      expect(refreshed.accessToken).toBe(jwt("alice"));
      expect((await flow.db.getProviderConnectionById(bob.id)).accessToken ?? null).toBe(null);
      const output = await visibleOutput(flow, text);
      for (const secret of secrets()) expect(output).not.toContain(secret);
    });
  });
  it.each([false, true])("falls back to the other account only after a safe token-exchange refusal (stream=%s)", async (stream) => {
    await withFlow(async (flow) => {
      await twoAccounts(flow);
      let refused;
      const calls = vendor(flow, { exchange: (who) => { refused ??= who; return who === refused ? new Response("expired", { status: 401 }) : defaults.exchange(who); } });
      const response = await flow.dispatch({ model: MODEL, stream });
      const text = await response.text();
      expect(response.status, text).toBe(200);
      const other = accounts.find((who) => who !== refused && who !== "carol");
      expect(calls).toEqual([{ op: "exchange", who: refused, cookie: header(refused), authorization: null, dispatcher: refused }, ...happy(other, other)]);
      expect(text).toContain(`synthetic reply ${other}`);
      expect(text).not.toContain(`synthetic reply ${refused}`);
      for (const secret of secrets()) expect(await visibleOutput(flow, text)).not.toContain(secret);
    });
  });

  // Only failures that end before or at the single message mutation are listed; see the report
  // for malformed, GraphQL-error, 5xx and stalled-body cases, which currently replay the thread.
  // Historical description above retained verbatim; the additive regressions below
  // now prove those replay defects are repaired. Explicit refusals keep their status.
  // Explicit prework/session/quota refusals retain their existing status contract.
  const failures = [
    ["quota", { StartThreadWithModel: () => new Response("slow down", { status: 429 }) }, ["exchange", "FetchLlmConfigs", "StartThreadWithModel"], 429],
    ["HTML token exchange", { exchange: () => new Response("<html>sign in</html>", { headers: { "content-type": "text/html" } }) }, ["exchange"], 401],
    ["token exchange refusal", { exchange: () => new Response("expired", { status: 403 }) }, ["exchange"], 401],
  ];
  it.each(failures.flatMap(([label, overrides, ops, status]) => [false, true].flatMap((anthropic) => [false, true].map((stream) => [label, anthropic, stream, overrides, ops, status]))))(
    "returns a pinned %s failure without a success terminal or replay (anthropic=%s, stream=%s)", async (_label, anthropic, stream, overrides, ops, status) => {
      await withFlow(async (flow) => {
        const { alice } = await twoAccounts(flow);
        const calls = vendor(flow, overrides);
        const response = await flow.dispatch({ model: MODEL, anthropic, stream, id: alice.id });
        const text = await response.text();
        expect(response.status, text).toBe(status);
        for (const terminal of ["[DONE]", "message_stop", '"finish_reason":"stop"', "end_turn", "synthetic reply"]) expect(text).not.toContain(terminal);
        expect(calls).toEqual(happy("alice", "alice").filter((c) => ops.includes(c.op)));
        expect((await flow.db.getProviderConnectionById(alice.id)).accessToken ?? null).toBe(null);
        for (const secret of secrets()) expect(await visibleOutput(flow, text)).not.toContain(secret);
      });
    });

  it.each([false, true])("stops polling when the caller aborts and does not report success (stream=%s)", async (stream) => {
    await withFlow(async (flow) => {
      const { alice } = await twoAccounts(flow);
      const controller = new AbortController();
      const calls = vendor(flow, { QueryThreadEvents: () => { controller.abort(); return Response.json({ data: { thread_events: [] } }); } });
      let text = "";
      try {
        const response = await flow.dispatch({ model: MODEL, stream, id: alice.id, signal: controller.signal });
        text = await response.text();
        expect(response.status).not.toBe(200);
      } catch (error) {
        expect(error?.name).toBe("AbortError");
      }
      expect(text).not.toContain("[DONE]");
      expect(text).not.toContain("synthetic reply");
      expect(calls).toEqual(happy("alice", "alice"));
    });
  });

  it("refuses unsafe imports without writing and binds an update to only the paired connection", async () => {
    await withFlow(async (flow) => {
      const { alice, bob } = await twoAccounts(flow);
      const before = async () => JSON.stringify(await Promise.all([alice.id, bob.id].map((id) => flow.db.getProviderConnectionById(id))));
      const snapshot = await before();
      const count = (await flow.db.getProviderConnections({ provider: "promptql" })).length;
      const refused = [
        [{ action: "create", name: "Wrong origin" }, { origin: "https://prompt.ql.app.evil.example", cookies: cookies("carol") }, 400],
        [{ action: "create", name: "Expired" }, { origin, cookies: cookies("carol").map((c) => ({ ...c, expirationDate: 1 })) }, 400],
        [{ action: "create", name: "Storage" }, { origin, cookies: cookies("carol"), localStorage: { token: "synthetic-storage" } }, 400],
        [{ action: "create", name: "Chunked" }, { origin, cookies: [cookies("carol")[0], { name: `${names[1]}.0`, value: "synthetic-chunk" }] }, 400],
        [{ action: "update", connectionId: alice.id }, { origin, cookies: cookies("carol"), connectionId: bob.id }, 409],
      ];
      for (const [target, body, status] of refused) {
        const p = await flow.issue(target);
        const response = await flow.submit(p, { ...(target.name ? { name: target.name } : null), ...body });
        const text = await response.text();
        expect(response.status, text).toBe(status);
        for (const secret of [p.token, ...secrets()]) expect(text).not.toContain(secret);
      }
      expect((await flow.pairResponse({ action: "create", name: "Denied" }, "synthetic-stranger")).status).toBe(403);
      expect(await before()).toBe(snapshot);
      expect((await flow.db.getProviderConnections({ provider: "promptql" })).length).toBe(count);

      vendor(flow);
      expect((await (await flow.dispatch({ model: MODEL, id: alice.id })).text())).toContain("synthetic reply alice");
      const updated = await flow.imported({ action: "update", connectionId: alice.id }, { origin, cookies: cookies("carol") });
      expect(updated.apiKey).toBe(header("carol"));
      expect((await flow.db.getProviderConnectionById(bob.id)).apiKey).toBe(header("bob"));
      flow.network.mockClear();
      const calls = vendor(flow);
      const response = await flow.dispatch({ model: MODEL, id: alice.id, stream: true });
      const text = await response.text();
      expect(response.status, text).toBe(200);
      expect(calls).toEqual(happy("carol", "alice"));
      for (const secret of secrets()) expect(await visibleOutput(flow, text)).not.toContain(secret);
    });
  });

  // Additive authority fixture: actual client keys and stored connection scopes,
  // using the shared helper's header hook without replacing authentication.
  async function client(flow, ids) {
    const key = await flow.db.createApiKey("PromptQL public client", "synthetic-machine", [], null, null, { providerConnectionIds: ids });
    await flow.db.updateSettings({ requireApiKey: true });
    return { authorization: `Bearer ${key.key}` };
  }
  const modes = [false, true].flatMap((anthropic) => [false, true].flatMap((stream) => [false, true].map((pinned) => [anthropic, stream, pinned])));
  // Captured before any controlled clock is installed: the pump needs a real
  // macrotask to let host-bound setup finish without spending scheduled time.
  const realSetTimeout = globalThis.setTimeout;
  function noSuccess(text) {
    for (const terminal of ["[DONE]", "message_stop", '"finish_reason":"stop"', "end_turn", "synthetic reply", "partial upstream text"]) expect(text).not.toContain(terminal);
  }
  /**
   * Deterministic scheduler for the token-exchange deadline cases.
   *
   * The real handler, executor, account loop and storage run unchanged; only the
   * clock and the approved retry-jitter source are controlled, so the outcome
   * no longer depends on host CPU load.
   *
   * The gateway does host-bound work before it reaches the vendor (request
   * parsing, credential, proxy and account resolution). That work must not be
   * charged to the clock: on a loaded host it can take longer than the 2 s
   * keepalive threshold, and charging it would reproduce exactly the race this
   * case must stay clear of. The pump therefore yields with a real macrotask
   * until `reachedVendor()` reports the first vendor call, and only then
   * advances the controlled clock. The elapsed time therefore measures the
   * clock is advanced in 1 ms steps after the vendor boundary. The fast-path
   * keepalive contract is observed when dispatch returns its response head;
   * body consumption is a later phase and must not decide whether that head
   * was committed before the threshold.
   */
  async function pumpControlledClock(promise, { reachedVendor, stepMs = 1, maxSteps = 8000 } = {}) {
    let settled = false, value, failure;
    promise.then((v) => { settled = true; value = v; }, (e) => { settled = true; failure = e; });
    for (let step = 0; step < maxSteps && !settled; step++) {
      if (reachedVendor && !reachedVendor()) await new Promise((resolve) => realSetTimeout(resolve, 1));
      else await vi.advanceTimersByTimeAsync(stepMs);
    }
    if (failure) throw failure;
    if (!settled) throw new Error("controlled clock did not settle the request inside its scheduled budget");
    return value;
  }
  /**
   * Run `work` on a controlled clock. `random` reaches only the approved
   * retry-jitter source: 0 selects the real lower bound (200 ms + 200 ms) and a
   * high fraction selects the real upper branch that crosses the keepalive
   * threshold. Real timers are restored even when the case fails.
   */
  async function withControlledClock(random, work) {
    vi.useFakeTimers();
    const jitter = vi.spyOn(Math, "random").mockReturnValue(random);
    try { return await work(); } finally { jitter.mockRestore(); vi.useRealTimers(); }
  }
  it("advances a real timer past the keepalive boundary without compressing its deadline", async () => {
    await withControlledClock(0, async () => {
      const started = Date.now();
      await pumpControlledClock(new Promise((resolve) => setTimeout(resolve, 2001)), { stepMs: 2001 });
      expect(Date.now() - started).toBeGreaterThanOrEqual(2001);
    });
  });
  /** Parse an SSE body into `{ event, data }` frames. */
  function sseFrames(text) {
    return text.split("\n\n").filter((block) => block.trim()).map((block) => {
      const event = /^event:\s*(.+)$/m.exec(block)?.[1]?.trim() ?? null;
      const raw = /^data:\s*(.*)$/m.exec(block)?.[1] ?? null;
      return { event, data: raw === null ? null : JSON.parse(raw) };
    });
  }
  async function failedOnce(flow, overrides, { anthropic, stream, pinned, roomless = false }) {
    const { alice, bob } = await twoAccounts(flow);
    const headers = await client(flow, [alice.id, bob.id]);
    const calls = vendor(flow, overrides);
    const result = await flow.dispatch({ model: MODEL, anthropic, stream, ...(pinned ? { id: alice.id } : {}), headers });
    const text = await result.text();
    expect(result.status, text).toBe(502);
    noSuccess(text);
    expect(text).toContain("PromptQL message outcome is unknown");
    const who = calls[0].who;
    expect(who).toBeDefined();
    if (pinned) expect(who).toBe("alice");
    const operations = calls.map((c) => c.op);
    expect(operations.filter((op) => op.startsWith("StartThread"))).toEqual([roomless ? "StartThreadRoomless" : "StartThreadWithModel"]);
    expect(calls.every((c) => c.who === who && c.dispatcher === who)).toBe(true);
    expect(calls).toEqual(happy(who, who).map((c) => roomless && c.op === "StartThreadWithModel" ? { ...c, op: "StartThreadRoomless" } : c).slice(0, calls.length));
    for (const row of [alice, bob]) expect((await flow.db.getProviderConnectionById(row.id)).accessToken ?? null).toBe(null);
    for (const secret of [...secrets(), headers.authorization.slice(7)]) expect(await visibleOutput(flow, text)).not.toContain(secret);
    return calls;
  }
  const brokenPolls = [
    ["HTTP 500", () => Response.json({ error: "synthetic vendor failure" }, { status: 500 })],
    ["malformed JSON", () => new Response("{broken")],
    ["GraphQL error", () => Response.json({ errors: [{ message: `private ${header("alice")} ${jwt("bob")}` }] })],
    ["partial text then error", () => Response.json({ data: { thread_events: [{ thread_event_id: 1, event_data: { type: "progress", text: "partial upstream text" } }] }, errors: [{ message: "failed after text" }] })],
  ];
  it.each(brokenPolls.flatMap(([label, frame]) => modes.map((mode) => [label, ...mode, frame])))(
    "never replays accepted work after poll %s (anthropic=%s, stream=%s, pinned=%s)", async (_label, anthropic, stream, pinned, frame) => {
      await withFlow(async (flow) => {
        const calls = await failedOnce(flow, { QueryThreadEvents: frame }, { anthropic, stream, pinned });
        expect(calls).toHaveLength(4);
      });
    });
  const ambiguousSubmits = [
    ["HTTP 400 generic model error", () => Response.json({ errors: [{ message: "bad model" }] }, { status: 400 })],
    ["HTTP 500", () => new Response("<html>uncertain</html>", { status: 500 })],
    ["unreadable 200 JSON", () => new Response("{broken")],
    ["unreadable 200 HTML", () => new Response("<html>uncertain</html>")],
    ["GraphQL error", () => Response.json({ errors: [{ message: `private ${header("alice")}` }] })],
    ["network disconnect", () => { throw new TypeError("synthetic disconnect after send"); }],
  ];
  it.each(ambiguousSubmits.flatMap(([label, frame]) => modes.map((mode) => [label, ...mode, frame])))(
    "does not send a second mutation after ambiguous %s (anthropic=%s, stream=%s, pinned=%s)", async (_label, anthropic, stream, pinned, frame) => {
      await withFlow(async (flow) => {
        const calls = await failedOnce(flow, { StartThreadWithModel: frame }, { anthropic, stream, pinned });
        expect(calls).toHaveLength(3);
      });
    });
  // Restores the native previous attempt's ordinary unreadable-200 roomless
  // reproductions: an empty catalog selects the default before any mutation.
  it.each(["{broken", "<html>sign in</html>"].flatMap((payload) => modes.map((mode) => [payload, ...mode])))(
    "does not replay an unreadable accepted roomless mutation %s (anthropic=%s, stream=%s, pinned=%s)", async (payload, anthropic, stream, pinned) => {
      await withFlow(async (flow) => {
        const calls = await failedOnce(flow, { FetchLlmConfigs: () => Response.json({ data: { llm_config: [] } }), StartThreadRoomless: () => new Response(payload) }, { anthropic, stream, pinned, roomless: true });
        expect(calls).toHaveLength(3);
      });
    });
  it.each(["StartThreadWithModel", "QueryThreadEvents"].flatMap((op) => modes.map((mode) => [op, ...mode])))(
    "bounds and cancels stalled %s bodies (anthropic=%s, stream=%s, pinned=%s)", async (op, anthropic, stream, pinned) => {
      await withFlow(async (flow) => {
        const cancelled = vi.fn();
        const started = Date.now();
        const calls = await failedOnce(flow, { [op]: () => new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('{"data":')); }, cancel: cancelled })) }, { anthropic, stream, pinned });
        expect(cancelled).toHaveBeenCalledTimes(1);
        expect(Date.now() - started).toBeLessThan(5000);
        expect(calls).toHaveLength(op === "QueryThreadEvents" ? 4 : 3);
      });
    });
  it.each([false, true].flatMap((anthropic) => [false, true].map((stream) => [anthropic, stream])))(
    "authenticates real client keys and refuses foreign connection scope (anthropic=%s, stream=%s)", async (anthropic, stream) => {
      await withFlow(async (flow) => {
        const { alice, bob } = await twoAccounts(flow);
        const a = await client(flow, [alice.id]);
        const b = await client(flow, [bob.id]);
        const snapshot = await Promise.all([alice.id, bob.id].map(flow.db.getProviderConnectionById));
        const calls = vendor(flow);
        for (const headers of [{}, { authorization: "Bearer synthetic-invalid" }, b]) {
          const response = await flow.dispatch({ model: MODEL, anthropic, stream, id: alice.id, headers });
          expect(response.status).toBeGreaterThanOrEqual(400);
          noSuccess(await response.text());
        }
        expect(calls).toEqual([]);
        expect((await flow.pairResponse({ action: "update", connectionId: alice.id }, b.authorization)).status).toBe(403);
        expect(await Promise.all([alice.id, bob.id].map(flow.db.getProviderConnectionById))).toEqual(snapshot);
        for (const [row, headers, who] of [[alice, a, "alice"], [bob, b, "bob"]]) {
          const response = await flow.dispatch({ model: MODEL, anthropic, stream, id: row.id, headers });
          const text = await response.text();
          expect(response.status, text).toBe(200);
          expect(text).toContain(`synthetic reply ${who}`);
          if (stream) expect(text).toContain(anthropic ? "message_stop" : "[DONE]");
          for (const secret of [...secrets(), a.authorization.slice(7), b.authorization.slice(7)]) expect(await visibleOutput(flow, text)).not.toContain(secret);
        }
        expect(calls).toEqual([...happy("alice", "alice"), ...happy("bob", "bob")]);
      });
    });

  it.each([false, true].flatMap((anthropic) => [false, true].map((stream) => [anthropic, stream])))(
    "uses the default only after a proven model validation refusal (anthropic=%s, stream=%s)", async (anthropic, stream) => {
      await withFlow(async (flow) => {
        const { alice, bob } = await twoAccounts(flow);
        const headers = await client(flow, [alice.id, bob.id]);
        const calls = vendor(flow, {
          StartThreadWithModel: () => Response.json({ errors: [{ message: 'Unknown argument "llmConfigId" on field "Mutation.start_thread".' }] }, { status: 400 }),
          StartThreadRoomless: defaults.StartThreadWithModel,
        });
        const response = await flow.dispatch({ model: MODEL, anthropic, stream, id: alice.id, headers });
        const text = await response.text();
        expect(response.status, text).toBe(200);
        expect(text).toContain("synthetic reply alice");
        const expected = happy("alice", "alice");
        expected.splice(3, 0, { ...expected[2], op: "StartThreadRoomless" });
        expect(calls).toEqual(expected);
      });
    });

  it.each(modes)("does not replay after partial poll text (anthropic=%s, stream=%s, pinned=%s)", async (anthropic, stream, pinned) => {
    await withFlow(async (flow) => {
      const { alice, bob } = await twoAccounts(flow);
      const headers = await client(flow, [alice.id, bob.id]);
      let polls = 0;
      const calls = vendor(flow, { QueryThreadEvents: () => ++polls === 1
        ? Response.json({ data: { thread_events: [{ thread_event_id: 1, event_data: { type: "progress", text: "partial upstream text" } }] } })
        : Response.json({ errors: [{ message: "synthetic failure after progress" }] }) });
      const response = await flow.dispatch({ model: MODEL, anthropic, stream, ...(pinned ? { id: alice.id } : {}), headers });
      const text = await response.text();
      expect(response.status, text).toBe(502);
      noSuccess(text);
      expect(text).toContain("PromptQL message outcome is unknown");
      expect(calls).toEqual([...happy(calls[0].who, calls[0].who), happy(calls[0].who, calls[0].who)[3]]);
    });
  });
  it.each([401, 403, 429].flatMap((status) => [false, true].flatMap((anthropic) => [false, true].map((stream) => [status, anthropic, stream]))))(
    "keeps safe mutation HTTP %s account fallback (anthropic=%s, stream=%s)", async (status, anthropic, stream) => {
      await withFlow(async (flow) => {
        const { alice, bob } = await twoAccounts(flow);
        const headers = await client(flow, [alice.id, bob.id]);
        let refused;
        const calls = vendor(flow, { StartThreadWithModel: (who) => {
          refused ??= who;
          return who === refused ? new Response("synthetic explicit refusal", { status }) : defaults.StartThreadWithModel(who);
        } });
        const response = await flow.dispatch({ model: MODEL, anthropic, stream, headers });
        const text = await response.text();
        expect(response.status, text).toBe(200);
        const other = refused === "alice" ? "bob" : "alice";
        expect(text).toContain(`synthetic reply ${other}`);
        expect(calls).toEqual([...happy(refused, refused).slice(0, 3), ...happy(other, other)]);
      });
    });
  it.each([false, true].flatMap((anthropic) => [false, true].map((stream) => [anthropic, stream])))(
    "cancels an aborted poll body without replay (anthropic=%s, stream=%s)", async (anthropic, stream) => {
      await withFlow(async (flow) => {
        const { alice, bob } = await twoAccounts(flow);
        const headers = await client(flow, [alice.id, bob.id]);
        const controller = new AbortController();
        const cancelled = vi.fn();
        let abortTimer;
        const calls = vendor(flow, { QueryThreadEvents: () => new Response(new ReadableStream({ start(c) {
          c.enqueue(new TextEncoder().encode('{"data":'));
          abortTimer = setTimeout(() => controller.abort(), 10);
        }, cancel: cancelled })) });
        try {
          const response = await flow.dispatch({ model: MODEL, anthropic, stream, headers, signal: controller.signal });
          expect(response.status).toBeGreaterThanOrEqual(400);
          noSuccess(await response.text());
        } finally { clearTimeout(abortTimer); }
        expect(cancelled).toHaveBeenCalledTimes(1);
        expect(calls).toEqual(happy(calls[0].who, calls[0].who));
      });
    });

  it.each([false, true].flatMap((anthropic) => [false, true].map((stream) => [anthropic, stream])))(
    "bounds token-exchange bodies before any message (anthropic=%s, stream=%s)", async (anthropic, stream) => {
      await withFlow(async (flow) => {
        const { alice, bob } = await twoAccounts(flow);
        const headers = await client(flow, [alice.id, bob.id]);
        const cancelled = vi.fn();
        let reachedVendor = false;
        const calls = vendor(flow, { exchange: () => { reachedVendor = true; return new Response(new ReadableStream({ start() {}, cancel: cancelled })); } });
        // The deadline case runs on a controlled clock. The three synthetic
        // 100 ms body deadlines and the two existing retry waits (the real
        // 200 ms lower bound each) always complete before the 2 s keepalive
        // threshold, whatever the host CPU load happens to be. The expected
        // status stays the original 502: the keepalive wrapper must not
        // commit a stream for this request.
        await withControlledClock(0, async () => {
          const started = Date.now();
          const response = await pumpControlledClock(flow.dispatch({ model: MODEL, anthropic, stream, id: alice.id, headers }), { reachedVendor: () => reachedVendor });
          expect(response.status).toBe(502);
          // The status head is the observable fast-path boundary. The
          // scheduled work (three 100 ms body deadlines and two 200 ms retry
          // waits) stays below 2 s, so this wrapper must not commit a stream.
          // Measure before reading the body, which is a separate phase.
          expect(Date.now() - started).toBeLessThan(2000);
          noSuccess(await pumpControlledClock(response.text(), { reachedVendor: () => reachedVendor }));
          // Prework remains retryable on the pinned account, but every body is
          // bounded and cancelled and no message has been submitted anywhere.
          expect(calls).toEqual(Array.from({ length: 3 }, () => happy("alice", "alice")[0]));
          expect(cancelled).toHaveBeenCalledTimes(3);
          // Keep complete response-body consumption under the existing cap.
          expect(Date.now() - started).toBeLessThan(10000);
        });
      });
    });

  /**
   * The same deadline failure, but deliberately scheduled past the 2 s
   * keepalive threshold that only the Anthropic Messages stream carries. The
   * wrapper has already committed a 200 SSE stream, so the handler's failure
   * can only be reported in band. This documents the second legitimate
   * transport contract; it does not replace the strict fast-path 502 above.
   */
  it("commits the Messages keepalive and reports the same 502 in band past the keepalive threshold", async () => {
    await withFlow(async (flow) => {
      const { alice, bob } = await twoAccounts(flow);
      const headers = await client(flow, [alice.id, bob.id]);
      const cancelled = vi.fn();
      let reachedVendor = false;
      const calls = vendor(flow, { exchange: () => { reachedVendor = true; return new Response(new ReadableStream({ start() {}, cancel: cancelled })); } });
      let text = "";
      await withControlledClock(0.999, async () => {
        const started = Date.now();
        const response = await pumpControlledClock(flow.dispatch({ model: MODEL, anthropic: true, stream: true, id: alice.id, headers }), { reachedVendor: () => reachedVendor });
        // The head was committed at the threshold itself, so the handler's
        // failure can no longer travel as a status code.
        expect(Date.now() - started).toBeGreaterThanOrEqual(2000);
        expect(response.status).toBe(200);
        expect(response.headers.get("content-type")).toContain("text/event-stream");
        text = await pumpControlledClock(response.text(), { reachedVendor: () => reachedVendor });
        // The failure is reported in band, after the committed head.
        expect(Date.now() - started).toBeGreaterThan(2000);
        const frames = sseFrames(text);
        expect(frames[0].event).toBe("ping");
        const failures = frames.filter((frame) => frame.event === "error");
        expect(failures).toHaveLength(1);
        const failure = failures[0].data;
        expect(failure.type).toBe("error");
        expect(failure.error.type).toBe("api_error");
        expect(failure.error.status_code).toBe(502);
        expect(failure.error.message).toContain("PromptQL request failed");
        for (const terminal of ["[DONE]", "message_stop", '"finish_reason":"stop"', "end_turn", "synthetic reply", "partial upstream text", "message_start", "usage"]) expect(text).not.toContain(terminal);
        // Same prework contract as the fast path: three bounded and cancelled
        // exchanges on the pinned account, no billable message, no replay and
        // no account leak.
        expect(calls).toEqual(Array.from({ length: 3 }, () => happy("alice", "alice")[0]));
        expect(cancelled).toHaveBeenCalledTimes(3);
        expect(Date.now() - started).toBeLessThan(10000);
      });
      for (const row of [alice, bob]) expect((await flow.db.getProviderConnectionById(row.id)).accessToken ?? null).toBe(null);
      for (const secret of [...secrets(), headers.authorization.slice(7)]) expect(await visibleOutput(flow, text)).not.toContain(secret);
    });
  });

});
