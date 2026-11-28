/**
 * Refs #2034. Real public OpenAI Chat Completions and Anthropic Messages routes,
 * imported accounts, strict proxies, executors, saveRequestUsage and private SQLite.
 * Vendor transport is synthetic. A receipt here is a possible-billing marker for
 * that mocked transport. It is not a measured charge and it is not evidence a
 * live vendor accepted the turn. MIT repository test fixtures.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { cookiePublicFlow2034 } from "./helpers/cookiePublicFlow2034.js";

const ANSWER = "fixture answer";
const sse = (payload) => new Response(payload, { headers: { "content-type": "text/event-stream" } });
const jsonCompletion = () => Response.json({
  id: "synthetic", object: "chat.completion", choices: [{ index: 0, message: { role: "assistant", content: ANSWER }, finish_reason: "stop" }],
});
const tinySse = () => sse('data: {"id":"synthetic","object":"chat.completion.chunk","choices":[{"index":0,"delta":{"content":"fixture answer"},"finish_reason":null}]}\n\ndata: {"choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
const hanging = () => new Response(new ReadableStream({ start() {} }), { headers: { "content-type": "text/event-stream" } });
const hangingJson = () => new Response(new ReadableStream({ start() {} }), { headers: { "content-type": "application/json" } });
const brokenStream = (head) => {
  let sent = false;
  return new Response(new ReadableStream({
    pull(controller) {
      if (!sent) { sent = true; controller.enqueue(new TextEncoder().encode(head)); return; }
      controller.error(new TypeError("synthetic body reset"));
    },
  }), { headers: { "content-type": "text/event-stream" } });
};
const malformedBody = () => new Response("{broken", { headers: { "content-type": "application/json" } });
const htmlBody = () => new Response("<html>sign in</html>", { headers: { "content-type": "text/html" } });
const jwt = (tag) => `e.${Buffer.from(JSON.stringify({ iss: "enrich-token", exp: 4102444800, "https://promptql.hasura.io": { "x-hasura-project-id": `project-${tag}` } })).toString("base64url")}.acct-${tag}`;
const cookie = (names, domain, tag) => names.map((name, index) => ({ name, value: `synthetic-${tag}-${index}`, domain, secure: true }));

const SPECS = [
  {
    id: "blackbox-web", model: "blackbox-web/gpt-4", origin: "https://app.blackbox.ai",
    candidate: (tag) => ({ origin: "https://app.blackbox.ai", cookies: [{ name: "next-auth.session-token", value: `synthetic-blackbox-${tag}`, domain: "app.blackbox.ai", secure: true }] }),
    secret: (tag) => `synthetic-blackbox-${tag}`,
    refusalStep: "setup", setupStep: "setup",
    step: (url) => (String(url).endsWith("/api/chat") ? "billable" : "setup"),
    ok: (_step, _who, url) => (String(url).endsWith("/api/chat") ? new Response(ANSWER) : Response.json({})),
    malformed: htmlBody,
  },
  {
    id: "yuanbao-web", model: "yuanbao-web/deepseek-v3", origin: "https://yuanbao.tencent.com",
    candidate: (tag) => ({ origin: "https://yuanbao.tencent.com", cookies: ["hy_user", "hy_token"].map((name) => ({ name, value: `synthetic-yuanbao-${tag}-${name}`, domain: "yuanbao.tencent.com", secure: true })) }),
    secret: (tag) => `synthetic-yuanbao-${tag}-hy_token`,
    refusalStep: "setup", setupStep: "setup",
    step: (url) => (String(url).endsWith("/create") ? "setup" : "billable"),
    ok: (step) => (step === "setup" ? Response.json({ id: "synthetic-conversation" }) : sse('data: {"type":"text","msg":"fixture answer"}\n\n')),
  },
  {
    id: "tinycms-web", model: "tinycms-web/gpt-5.5", origin: "https://site.tinycms.xyz", storage: "local",
    candidate: (tag) => ({ origin: "https://site.tinycms.xyz", localStorage: { "app-config-uuid": `Rsynthetic-tinycms-${tag}` } }),
    secret: (tag) => `Rsynthetic-tinycms-${tag}`,
    refusalStep: "billable", setupStep: "setup",
    // A silent JSON body hits the provider body deadline. An event-stream stall waits on the
    // first-chunk peek, which this fixture does not shorten.
    stall: hangingJson,
    step: (url) => {
      const target = String(url);
      if (target.includes("ipify")) return "prep";
      if (target.endsWith("/api/challenge")) return "setup";
      if (target.endsWith("/chat/completions")) return "billable";
      return "other";
    },
    ok: (step, _who, url, init) => {
      if (String(url).includes("ipify")) return Response.json({ ip: "203.0.113.9" });
      if (step === "setup") return Response.json({ challenge: "synthetic", challengeId: "challenge", difficulty: 0, version: "1", expiresAt: 4102444800000 });
      return JSON.parse(init.body).stream === true ? tinySse() : jsonCompletion();
    },
  },
  {
    id: "notrack-web", model: "notrack-web/notrack-c", origin: "https://notrack.ai",
    candidate: (tag) => ({ origin: "https://notrack.ai", cookies: ["uid", "si_usr_id", "si_ses_id"].map((name) => ({ name, value: `synthetic-notrack-${tag}-${name}`, domain: "notrack.ai", secure: true })) }),
    secret: (tag) => `synthetic-notrack-${tag}-si_ses_id`,
    refusalStep: "billable", setupStep: "billable", setupKind: "unsent",
    step: () => "billable",
    ok: () => sse('data: {"type":"delta","chunk":"fixture answer"}\n\n'),
  },
  {
    id: "notion-web", model: "notion-web/notion-ai", origin: "https://app.notion.com",
    candidate: (tag) => ({ origin: "https://app.notion.com", cookies: [{ name: "token_v2", value: `synthetic-notion-${tag}`, domain: "app.notion.com", secure: true }] }),
    secret: (tag) => `synthetic-notion-${tag}`,
    refusalStep: "setup", setupStep: "setup",
    step: (url) => (String(url).endsWith("/runInferenceTranscript") ? "billable" : "setup"),
    ok: (step) => (step === "billable"
      ? new Response('{"value":{"text":"fixture answer"}}\n', { headers: { "content-type": "application/x-ndjson" } })
      : Response.json(String(step) && { user: { space: { "space-a": {} } }, models: [] })),
  },
  {
    id: "poe-web", model: "poe-web/gpt-4o", origin: "https://www.poe.com",
    candidate: (tag) => ({ origin: "https://www.poe.com", cookies: [{ name: "p-b", value: `synthetic-poe-${tag}`, domain: "poe.com", secure: true }] }),
    secret: (tag) => `synthetic-poe-${tag}`,
    refusalStep: "billable", setupStep: "billable", setupKind: "401",
    step: () => "billable",
    ok: () => Response.json({ data: { chatWithBot: { messageId: "synthetic", text: ANSWER, state: "complete" } } }),
  },
  {
    id: "promptql", model: "pql/gpt-5.6-sol", origin: "https://prompt.ql.app", poll: true,
    candidate: (tag) => ({ origin: "https://prompt.ql.app", cookies: cookie(["__Host-next-auth.csrf-token", "next-auth.session-token"], "prompt.ql.app", `pql-${tag}`) }),
    secret: (tag) => `synthetic-pql-${tag}-1`,
    // GraphQL hops send the exchanged bearer. The signature is the account mark.
    accountMark: (tag) => `acct-${tag}`,
    refusalStep: "setup", setupStep: "setup",
    step: (url, init) => {
      if (String(url).includes("/ddn/project/token")) return "setup";
      const op = JSON.parse(init.body).operationName;
      if (op === "FetchLlmConfigs") return "setup";
      if (op === "QueryThreadEvents") return "poll";
      if (op === "StartThreadWithModel" || op === "StartThreadRoomless") return "billable";
      return "other";
    },
    ok: (step, who, url) => {
      if (String(url).includes("/ddn/project/token")) return Response.json({ token: jwt(who) });
      if (step === "setup") return Response.json({ data: { llm_config: [{ id: "cfg-sol", display_label: "Sol", model_reference: "gpt-5.6-sol", model_id: "gpt-5.6-sol" }] } });
      if (step === "billable") return Response.json({ data: { start_thread: { thread_id: `thread-${who}`, thread_events: [] } } });
      return Response.json({ data: { thread_events: [{ thread_event_id: 1, event_data: { type: "final_response", message: ANSWER } }] } });
    },
  },
  {
    id: "conol-web", model: "cnl/claude-fable-5", origin: "https://conol.ai", poll: true,
    malformedStep: "poll", partialStep: "poll", stallStep: "poll",
    candidate: (tag) => ({ origin: "https://conol.ai", cookies: [{ name: "__Secure-better-auth.session_token", value: `synthetic-conol-${tag}`, domain: "conol.ai", secure: true }] }),
    secret: (tag) => `synthetic-conol-${tag}`,
    refusalStep: "setup", setupStep: "setup",
    step: (url) => {
      const path = String(url);
      if (path.endsWith("/api/sessions")) return "setup";
      if (path.endsWith("/model")) return "setup";
      if (path.includes("logDeltas")) return "poll";
      if (path.endsWith("/messages")) return "billable";
      return "other";
    },
    ok: (step) => {
      if (step === "setup") return Response.json({ sessionId: "synthetic-session" }, { status: 201 });
      if (step === "billable") return new Response(null, { status: 202 });
      return new Response('{"type":"assistant","text":"fixture answer"}\n{"type":"done"}\n');
    },
    malformed: () => new Response("{broken"),
    partial: () => new Response('{"type":"stream_event","delta":{"text":"partial fixture"}}\n'),
  },
];

function failStep(spec, mode) {
  if (mode === "success") return null;
  if (mode === "fallback") return spec.refusalStep;
  if (mode === "setup") return spec.setupStep;
  if (mode === "poll") return "poll";
  if (mode === "malformed" && spec.malformedStep) return spec.malformedStep;
  if (mode === "partial" && spec.partialStep) return spec.partialStep;
  if (mode === "stall" && spec.stallStep) return spec.stallStep;
  return "billable";
}
function failKind(spec, mode) {
  if (mode === "fallback") return "401";
  if (mode === "setup") return spec.setupKind || "503";
  if (mode === "poll") return "502";
  return mode;
}
function failureBody(spec, kind) {
  if (kind === "502" || kind === "503" || kind === "401") return new Response("synthetic failure", { status: Number(kind) });
  if (kind === "reset") throw new TypeError("synthetic connection reset");
  if (kind === "unsent") throw new Error("[ProxyFetch] Proxy required but unavailable (strictProxy=true)");
  if (kind === "malformed") return (spec.malformed || malformedBody)();
  if (kind === "partial") return (spec.partial || (() => brokenStream('data: {"type":"text","msg":"partial fixture"}\n\n')))();
  if (kind === "stall") return (spec.stall || hanging)();
  throw new Error(`unhandled failure ${kind}`);
}
function headerGet(init, name) {
  const headers = init?.headers;
  if (!headers) return "";
  try {
    const value = new Headers(headers).get(name);
    if (value) return value;
  } catch { /* A malformed header bag still has the plain fields below. */ }
  if (Object.prototype.toString.call(headers) !== "[object Object]") return "";
  const found = Object.entries(headers).find(([key]) => key.toLowerCase() === name.toLowerCase());
  return found ? String(found[1] ?? "") : "";
}
function modesFor(spec) {
  const rows = [
    ["502", false, false], ["reset", true, true], ["malformed", false, true], ["partial", true, false], ["stall", false, false],
    ["success", false, false], ["success", true, true], ["fallback", false, true], ["setup", true, false],
  ];
  if (spec.poll) rows.push(["poll", true, true]);
  return rows;
}

let flow;
let accounts;
let calls;
let apiKey;
let currentSpec;

async function open(spec) {
  if (flow) await flow.close();
  flow = await cookiePublicFlow2034(spec.id);
  accounts = [];
  for (const tag of ["a", "b"]) {
    const row = await flow.imported({ action: "create", name: tag }, spec.candidate(tag));
    const stored = await flow.db.getProviderConnectionById(row.id);
    await flow.db.updateProviderConnection(row.id, {
      priority: tag === "a" ? 1 : 2,
      providerSpecificData: { ...stored.providerSpecificData, ...(spec.extra || {}) },
    });
    accounts.push({ tag, row, dispatcher: await flow.bind(row.id, tag), secret: spec.secret(tag) });
  }
  apiKey = await flow.db.createApiKey(`${spec.id} caller`, "synthetic-machine", [], null, null, { providerConnectionIds: accounts.map((account) => account.row.id) });
  await flow.db.updateSettings({ requireApiKey: true });
}
async function history(provider) {
  const { getAdapter } = await import("@/lib/db/driver.js");
  const db = await getAdapter();
  return db.all("SELECT * FROM usageHistory WHERE provider = ? ORDER BY id", [provider]).map((row) => ({ ...row, meta: JSON.parse(row.meta || "{}") }));
}
async function settle() {
  await Promise.all(flow.usage.mock.results.map((result) => result.value).filter(Boolean));
}
function whoOf(init) {
  return accounts.find((account) => account.dispatcher === init?.dispatcher)?.tag || "other";
}
function credentialOf(init) {
  return ["cookie", "uuid", "authorization", "userid"].map((name) => headerGet(init, name)).join("\n");
}
function install(spec, mode) {
  currentSpec = spec;
  calls = [];
  const stepName = failStep(spec, mode);
  const kind = failKind(spec, mode);
  flow.network.mockImplementation(async (url, init) => {
    const step = spec.step(url, init);
    const who = whoOf(init);
    calls.push({ step, who, url: String(url), dispatcher: init?.dispatcher, credential: credentialOf(init) });
    if (step === "other") throw new Error(`unexpected vendor request ${url}`);
    if (who === "a" && step === stepName) return failureBody(spec, kind);
    if (step === "prep") return spec.ok("prep", who, url, init);
    return spec.ok(step, who, url, init);
  });
}
function authHeaders(anthropic) {
  return anthropic ? { "x-api-key": apiKey.key } : { authorization: `Bearer ${apiKey.key}` };
}
async function readBody(response) {
  if (!response.body) return "";
  const reader = response.body.getReader();
  let text = "";
  try {
    for (;;) {
      const next = await reader.read();
      if (next.done) break;
      text += new TextDecoder().decode(next.value);
    }
  } catch { /* A broken synthetic body is part of the uncertain outcome. */ }
  return text;
}
function noSecrets(text) {
  const logs = JSON.stringify(flow.logs.flatMap((spy) => spy.mock.calls));
  for (const account of accounts) {
    expect(text).not.toContain(account.secret);
    expect(logs).not.toContain(account.secret);
    expect(JSON.stringify(flow.usage.mock.calls)).not.toContain(account.secret);
  }
}
function expectSelected(tag) {
  const account = accounts.find((item) => item.tag === tag);
  expect(calls.length).toBeGreaterThan(0);
  let proved = false;
  for (const call of calls) {
    expect(call.who).toBe(tag);
    expect(call.dispatcher).toBe(account.dispatcher);
    const [cookieHeader, uuidHeader, authorization, userid] = call.credential.split("\n");
    for (const other of accounts) {
      if (other.tag === tag) continue;
      expect(call.credential).not.toContain(other.secret);
      if (currentSpec.accountMark) expect(call.credential).not.toContain(currentSpec.accountMark(other.tag));
    }
    // The public IP lookup carries no account material.
    if (call.step === "prep") {
      expect(cookieHeader).toBe("");
      expect(uuidHeader).toBe("");
      expect(authorization).toBe("");
      continue;
    }
    if (authorization.startsWith("Bearer ") && currentSpec.accountMark) {
      expect(authorization).toContain(currentSpec.accountMark(tag));
      proved = true;
      continue;
    }
    expect(`${cookieHeader}\n${uuidHeader}\n${userid}`).toContain(account.secret);
    proved = true;
  }
  expect(proved).toBe(true);
}
function since(rows, beforeId) {
  return rows.filter((row) => row.id > beforeId);
}
async function unknownOn(provider, tag, beforeId = 0) {
  const account = accounts.find((item) => item.tag === tag);
  let rows = [];
  await vi.waitFor(async () => {
    await settle();
    rows = since(await history(provider), beforeId).filter((row) => row.connectionId === account.row.id && row.meta?.outcome === "unknown");
    expect(rows).toHaveLength(1);
  });
  expect(rows[0]).toMatchObject({
    provider, connectionId: account.row.id, apiKeyId: apiKey.id, cost: null, status: "error",
    promptTokens: 0, completionTokens: 0,
  });
  expect(rows[0].meta).toMatchObject({
    outcome: "unknown", tokenStatus: "unknown", costStatus: "unknown", costSource: `${provider}-unknown-outcome`,
  });
  expect(since(await history(provider), beforeId).filter((row) => row.meta?.outcome === "unknown")).toHaveLength(1);
  return rows[0];
}

async function releaseAccounts() {
  for (const account of accounts) {
    const stored = await flow.db.getProviderConnectionById(account.row.id);
    const patch = { testStatus: "active", lastError: null, errorCode: null, rateLimitedUntil: null, backoffLevel: 0, lastErrorAt: null };
    for (const key of Object.keys(stored)) {
      if (key.startsWith("modelLock_") || key.startsWith("modelError_") || key.startsWith("modelUpstream")) patch[key] = null;
    }
    await flow.db.updateProviderConnection(account.row.id, patch);
  }
}
async function preferAccount(primary, secondary) {
  // Fill-first follows priority. Reorder can renumber the accounts while the
  // uncertain cases run, so put the refusal back on the first imported account.
  const health = { testStatus: "active", lastError: null, errorCode: null, rateLimitedUntil: null, backoffLevel: 0, consecutiveUseCount: 0 };
  await flow.db.updateProviderConnection(primary.row.id, { ...health, priority: 1, lastUsedAt: new Date().toISOString() });
  await flow.db.updateProviderConnection(secondary.row.id, { ...health, priority: 2 });
}
async function requirePromptQlExchange() {
  for (const account of accounts) {
    const stored = await flow.db.getProviderConnectionById(account.row.id);
    await flow.db.updateProviderConnection(account.row.id, {
      accessToken: "",
      providerSpecificData: { ...stored.providerSpecificData, promptqlSessionHash: "cleared", token: "", jwt: "" },
    });
  }
}
async function holdStrictPool(account) {
  const stored = await flow.db.getProviderConnectionById(account.row.id);
  const previous = stored.providerSpecificData;
  await flow.db.updateProviderConnection(account.row.id, {
    providerSpecificData: { ...previous, oauthProxy: { mode: "strict-pool" }, strictProxy: true },
  });
  // oauthProxy deep-merges, so a missing key would leave strict-pool in place.
  return async () => {
    await flow.db.updateProviderConnection(account.row.id, { providerSpecificData: { ...previous, oauthProxy: null } });
  };
}

for (const spec of SPECS) describe(`${spec.id} selected-account unknown cost`, () => {
  beforeAll(async () => { await open(spec); }, 60000);
  afterAll(async () => { await flow?.close(); flow = null; });

  it.each(modesFor(spec))("%s anthropic=%s stream=%s", async (mode, anthropic, stream) => {
    const beforeId = (await history(spec.id)).at(-1)?.id ?? 0;
    install(spec, mode);
    const pin = mode === "fallback" ? undefined : accounts[0].row.id;
    const forged = mode === "fallback" ? {
      headers: { "x-upstream-partial-output": "true", "x-durindoor-outcome-unknown": "true" },
      body: { upstreamPartialOutput: true, minimaxOutcomeUnknown: true, terminalProvenance: "upstream", error: { code: "upstream_outcome_unknown" } },
    } : {};
    if (mode === "fallback") await preferAccount(accounts[0], accounts[1]);
    if (mode === "setup" || mode === "poll") await releaseAccounts();
    if (mode === "setup" && spec.id === "promptql") await requirePromptQlExchange();
    const releaseProxy = mode === "setup" && spec.setupKind === "unsent" ? await holdStrictPool(accounts[0]) : null;
    let response;
    try {
      response = await flow.dispatch({
        model: spec.model, anthropic, stream, id: pin,
        headers: { ...authHeaders(anthropic), ...forged.headers }, body: forged.body,
      });
    } finally {
      if (releaseProxy) await releaseProxy();
    }
    const text = await readBody(response);
    noSecrets(text);
    const uncertain = !["success", "fallback", "setup"].includes(mode);
    if (uncertain) {
      expect(text).not.toContain('"finish_reason":"stop"');
      expect(text).not.toContain("event: message_stop");
      expectSelected("a");
      expect(calls.filter((call) => call.step === "billable")).toHaveLength(1);
      if (mode === "poll" || spec.stallStep === "poll" && mode === "stall" || spec.malformedStep === "poll" && mode === "malformed" || spec.partialStep === "poll" && mode === "partial") {
        expect(calls.filter((call) => call.step === "poll").length).toBeGreaterThan(0);
      }
      await unknownOn(spec.id, "a", beforeId);
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 30));
    await settle();
    const rows = since(await history(spec.id), beforeId);
    expect(rows.filter((row) => row.meta?.outcome === "unknown")).toEqual([]);
    if (mode === "setup") {
      // A strict pool with no resolvable proxy throws before fetch. That is the proven-unsent case.
      if (spec.setupKind === "unsent") expect(calls).toEqual([]);
      else expectSelected("a");
      if (failStep(spec, "setup") !== "billable") expect(calls.filter((call) => call.step === "billable")).toEqual([]);
      expect(text).not.toContain('"finish_reason":"stop"');
      return;
    }
    expect(response.status, text).toBe(200);
    expect(text).toContain(ANSWER);
    if (mode === "success") {
      expectSelected("a");
      expect(calls.filter((call) => call.step === "billable")).toHaveLength(1);
    } else {
      expect(new Set(calls.map((call) => call.who))).toEqual(new Set(["a", "b"]));
      expect(calls.filter((call) => call.who === "a" && call.step === "billable" && spec.refusalStep !== "billable")).toEqual([]);
    }
    await vi.waitFor(async () => {
      await settle();
      const fresh = since(await history(spec.id), beforeId);
      expect(fresh.filter((row) => row.status !== "error" && row.connectionId === accounts[mode === "fallback" ? 1 : 0].row.id).length).toBeGreaterThan(0);
    });
  }, 20000);

  it("keeps concurrent pinned accounts on separate receipts", async () => {
    await releaseAccounts();
    const before = (await history(spec.id)).length;
    flow.network.mockImplementation(async (url, init) => {
      const step = spec.step(url, init);
      const who = whoOf(init);
      if (step === "billable" || step === "poll") {
        await new Promise((resolve) => setTimeout(resolve, 15));
        throw new TypeError("synthetic connection reset");
      }
      return spec.ok(step, who, url, init);
    });
    const responses = await Promise.all(accounts.map((account) => flow.dispatch({
      model: spec.model, id: account.row.id, headers: authHeaders(false),
    })));
    for (const response of responses) noSecrets(await readBody(response));
    await vi.waitFor(async () => {
      await settle();
      expect((await history(spec.id)).length).toBe(before + 2);
    });
    const added = (await history(spec.id)).slice(before);
    expect(added.map((row) => row.connectionId).sort()).toEqual(accounts.map((account) => account.row.id).sort());
    expect(new Set(added.map((row) => row.usageEventId)).size).toBe(2);
    for (const row of added) {
      expect(row).toMatchObject({ apiKeyId: apiKey.id, cost: null, status: "error", meta: { outcome: "unknown", costStatus: "unknown", tokenStatus: "unknown" } });
    }
  }, 20000);
});

describe("cancellation follows the executor marker", () => {
  afterAll(async () => { await flow?.close(); flow = null; });

  it("records one Blackbox receipt when the chat send is already underway", async () => {
    const spec = SPECS[0];
    await open(spec);
    const controller = new AbortController();
    let opened;
    const started = new Promise((resolve) => { opened = resolve; });
    flow.network.mockImplementation(async (url) => {
      if (!String(url).endsWith("/api/chat")) return Response.json({});
      opened();
      return hanging();
    });
    const pending = flow.dispatch({ model: spec.model, id: accounts[0].row.id, headers: authHeaders(false), signal: controller.signal });
    await started;
    controller.abort();
    const text = await readBody(await pending);
    noSecrets(text);
    expect(text).not.toContain('"finish_reason":"stop"');
    expect(flow.network.mock.calls.map(([url]) => String(url))).toEqual(["https://app.blackbox.ai/api/auth/session", "https://app.blackbox.ai/api/chat"]);
    await unknownOn("blackbox-web", "a");
  }, 20000);

  it("does not invent a PromptQL receipt for an abort the executor leaves unmarked", async () => {
    const spec = SPECS.find((item) => item.id === "promptql");
    await open(spec);
    const controller = new AbortController();
    flow.network.mockImplementation(async (url, init) => {
      const step = spec.step(url, init);
      if (step === "billable") { controller.abort(); throw new DOMException("aborted", "AbortError"); }
      return spec.ok(step, whoOf(init), url, init);
    });
    const response = await flow.dispatch({ model: spec.model, id: accounts[0].row.id, headers: authHeaders(true), signal: controller.signal, anthropic: true });
    noSecrets(await readBody(response));
    await new Promise((resolve) => setTimeout(resolve, 30));
    await settle();
    expect((await history("promptql")).filter((row) => row.meta?.outcome === "unknown")).toEqual([]);
    expect(callsOf(flow).filter((url) => url.includes("graphql")).length).toBeGreaterThan(0);
  }, 20000);

  it("does not invent a Conol receipt for an abort after submit that the executor rethrows unmarked", async () => {
    const spec = SPECS.find((item) => item.id === "conol-web");
    await open(spec);
    const controller = new AbortController();
    flow.network.mockImplementation(async (url, init) => {
      if (String(url).endsWith("/messages")) { controller.abort(); throw new DOMException("aborted", "AbortError"); }
      return spec.ok(spec.step(url, init), whoOf(init), url, init);
    });
    const response = await flow.dispatch({ model: spec.model, id: accounts[0].row.id, headers: authHeaders(false), signal: controller.signal });
    noSecrets(await readBody(response));
    await new Promise((resolve) => setTimeout(resolve, 30));
    await settle();
    expect((await history("conol-web")).filter((row) => row.meta?.outcome === "unknown")).toEqual([]);
    expect(flow.network.mock.calls.filter(([url]) => String(url).endsWith("/messages"))).toHaveLength(1);
  }, 20000);
});

function callsOf(current) {
  return current.network.mock.calls.map(([url]) => String(url));
}

describe("muse-spark-web socket outcome", () => {
  const spec = {
    id: "muse-spark-web", model: "muse-spark-web/muse-spark", origin: "https://www.meta.ai",
    candidate: (tag) => ({ origin: "https://www.meta.ai", cookies: [{ name: "ecto_1_sess", value: `synthetic-muse-${tag}`, domain: ".meta.ai", secure: true }] }),
    secret: (tag) => `synthetic-muse-${tag}`,
    extra: { enableSessionDispatch: true },
  };
  let muse;
  let restoreSocket;
  let sockets;
  let socketMode;
  const token = async () => ({ ok: true, token: "synthetic-access-token" });

  class FakeSocket {
    constructor(url, options) {
      this.url = url;
      this.options = options;
      this.frames = 0;
      sockets.push(this);
      queueMicrotask(() => this.onopen?.());
    }
    send() {
      this.frames += 1;
      if (this.frames !== 2) return;
      queueMicrotask(() => {
        if (socketMode === "abnormal") { this.onclose?.({ code: 1006 }); return; }
        this.onmessage?.({ data: JSON.stringify({ type: "full", response: { sections: [{ view_model: { primitive: { text: ANSWER } } }] } }) });
        this.onclose?.({ code: 1000 });
      });
    }
    on() {}
    close() {}
  }

  beforeAll(async () => {
    await open(spec);
    muse = await import("../../open-sse/executors/muse-spark-web.js");
    muse.__setMuseSparkFreshTokenFetcherForTesting(token);
    restoreSocket = muse.__setMuseSparkWebSocketForTesting(FakeSocket);
  }, 60000);
  afterAll(async () => {
    restoreSocket?.();
    muse?.__setMuseSparkFreshTokenFetcherForTesting(undefined);
    muse?.__resetMuseSparkTokenCacheForTesting();
    muse?.__resetMuseSparkConversationCacheForTesting();
    await flow?.close();
    flow = null;
  });
  function arm(mode) {
    sockets = [];
    socketMode = mode;
    muse.__resetMuseSparkTokenCacheForTesting();
    flow.network.mockClear();
    flow.network.mockImplementation(async () => Response.json({}));
  }

  it.each([[false, false], [true, true]])("records one receipt after the prompt socket fails anthropic=%s stream=%s", async (anthropic, stream) => {
    const beforeId = (await history(spec.id)).at(-1)?.id ?? 0;
    arm("abnormal");
    const response = await flow.dispatch({ model: spec.model, anthropic, stream, id: accounts[0].row.id, headers: authHeaders(anthropic) });
    const text = await readBody(response);
    noSecrets(text);
    expect(text).not.toContain('"finish_reason":"stop"');
    expect(sockets).toHaveLength(1);
    expect(flow.network.mock.calls.every(([, init]) => init.dispatcher === accounts[0].dispatcher)).toBe(true);
    expect(flow.network.mock.calls.every(([, init]) => headerGet(init, "cookie").includes(accounts[0].secret))).toBe(true);
    await unknownOn("muse-spark-web", "a", beforeId);
  }, 20000);

  it.each([[false, true], [true, false]])("keeps a finished socket reply out of unknown accounting anthropic=%s stream=%s", async (anthropic, stream) => {
    const beforeId = (await history(spec.id)).at(-1)?.id ?? 0;
    arm("reply");
    const response = await flow.dispatch({ model: spec.model, anthropic, stream, id: accounts[0].row.id, headers: authHeaders(anthropic) });
    const text = await readBody(response);
    expect(response.status, text).toBe(200);
    expect(text).toContain(ANSWER);
    expect(sockets).toHaveLength(1);
    await new Promise((resolve) => setTimeout(resolve, 30));
    await settle();
    expect(since(await history("muse-spark-web"), beforeId).filter((row) => row.meta?.outcome === "unknown")).toEqual([]);
  }, 20000);

  it("writes nothing when GraphQL warmup is refused before the socket", async () => {
    const beforeId = (await history(spec.id)).at(-1)?.id ?? 0;
    arm("reply");
    flow.network.mockImplementation(async () => new Response("refused", { status: 401 }));
    const response = await flow.dispatch({ model: spec.model, id: accounts[0].row.id, headers: authHeaders(false) });
    noSecrets(await readBody(response));
    expect(sockets).toEqual([]);
    await new Promise((resolve) => setTimeout(resolve, 30));
    await settle();
    expect(since(await history("muse-spark-web"), beforeId).filter((row) => row.meta?.outcome === "unknown")).toEqual([]);
  });

  it("writes nothing for a local refresh refusal", async () => {
    const beforeId = (await history(spec.id)).at(-1)?.id ?? 0;
    arm("reply");
    muse.__setMuseSparkFreshTokenFetcherForTesting(async () => ({ ok: false, refused: true, error: "synthetic local refusal" }));
    try {
      const response = await flow.dispatch({ model: spec.model, id: accounts[0].row.id, headers: authHeaders(false) });
      const text = await readBody(response);
      noSecrets(text);
      expect(response.status).toBeGreaterThanOrEqual(400);
      expect(sockets).toEqual([]);
      // Token refusal returns before GraphQL warmup. arm() cleared earlier calls.
      expect(flow.network).not.toHaveBeenCalled();
      await settle();
      expect(since(await history("muse-spark-web"), beforeId).filter((row) => row.meta?.outcome === "unknown")).toEqual([]);
    } finally {
      muse.__setMuseSparkFreshTokenFetcherForTesting(token);
    }
  });

  it("keeps the default session guard at 501 with no receipt", async () => {
    const beforeId = (await history(spec.id)).at(-1)?.id ?? 0;
    const previous = await Promise.all(accounts.map((account) => flow.db.getProviderConnectionById(account.row.id)));
    for (const row of previous) {
      // The connection patch deep-merges providerSpecificData, so omitting the key leaves it on.
      const providerSpecificData = { ...row.providerSpecificData, enableSessionDispatch: false };
      await flow.db.updateProviderConnection(row.id, { providerSpecificData });
      const stored = await flow.db.getProviderConnectionById(row.id);
      expect(stored.providerSpecificData.enableSessionDispatch).toBe(false);
    }
    arm("reply");
    try {
      const response = await flow.dispatch({ model: spec.model, id: accounts[0].row.id, headers: authHeaders(false) });
      const text = await readBody(response);
      expect(response.status, text).toBe(501);
      expect(sockets).toEqual([]);
      expect(flow.network).not.toHaveBeenCalled();
      await settle();
      expect(since(await history("muse-spark-web"), beforeId).filter((row) => row.meta?.outcome === "unknown")).toEqual([]);
    } finally {
      for (const row of previous) await flow.db.updateProviderConnection(row.id, { providerSpecificData: row.providerSpecificData });
    }
  });
});
