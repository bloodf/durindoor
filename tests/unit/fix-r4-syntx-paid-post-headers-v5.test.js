import "../translator/registerAll.js";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { disposeLoadedRequestDetailsRepo } from "../utils/requestDetailsCleanup.js";
import { SYNTX_REGISTRY_MODELS } from "../../open-sse/services/providerParity/native-syntx-chat-auth/models.js";

vi.mock("node-machine-id", () => ({ machineIdSync: () => "synthetic-syntx-r4-machine" }));
// Only the outbound transport is a fixture; global fetch refuses every call.
const wire = vi.hoisted(() => ({ send: null }));
vi.mock("../../open-sse/utils/proxyFetch.js", async (importOriginal) => {
  const original = await importOriginal();
  return { ...original, proxyAwareFetch: (...args) => (wire.send ? wire.send(...args) : original.proxyAwareFetch(...args)) };
});

// Synthetic protocol fixtures only; they are not evidence of live SYNTX compatibility.
const jwt = (account) => `${Buffer.from('{"alg":"HS256"}').toString("base64url")}.${Buffer.from(JSON.stringify({ sub: account })).toString("base64url")}.signature`;
const encoder = new TextEncoder();

/**
 * R4: a paid SYNTX turn is never replayed once SYNTX may have accepted the
 * generate, including when the abort lands AFTER the executor answered 200
 * (buffered body read, streamed early-EOF/TTFT hold).
 *
 * Runs the real public OpenAI route, combo resolution, account selection, the
 * real chatCore stages and the real native SYNTX executor (models addressed by
 * the canonical `syntx/` and the `stx/` alias prefix). Only the outbound
 * transport is a fixture and every fixture is closed: nothing opens a socket or
 * reads an account.
 *
 * Every abort is deterministic, never a race:
 *   - a combo member deadline (`comboStrategies[combo].timeoutMs`) fires while a
 *     fixture body stalls and ignores cancellation;
 *   - after an accepted 200, the SSE body's own `cancel()` callback raises the
 *     abort. The executor's bounded reader calls it synchronously once it has
 *     seen `[DONE]`, so the abort lands after the paid generate was accepted and
 *     before chatCore reads (buffered) or the account loop holds (streamed) the
 *     200 body. A caller cancel aborts the client request there; a member
 *     deadline is fired there by advancing the faked `setTimeout` clock to the
 *     combo deadline (only `setTimeout`/`clearTimeout` are faked, and they keep
 *     advancing with real time otherwise).
 *
 * `claudeRequestScoped` is the gateway's existing in-process request-terminal
 * marker. The public route rebuilds the Response, so the marker itself is not
 * observable there; these tests assert what it decides: one paid generate, no
 * sibling account and no next member, and the combo's outcome-unknown 504. It is
 * never read from the client body or headers: every request sends lookalikes,
 * and the negative controls still expect ordinary fallback.
 */
describe("R4: SYNTX paid acceptance survives a post-headers abort", () => {
  const SYNTX = "https://api.syntx.ai";
  const SSE = "https://sse.syntx.ai";
  const OPENAI = "https://api.openai.com";
  const MODEL_ID = SYNTX_REGISTRY_MODELS[0].id;
  const PREFIXES = [["canonical syntx", "syntx"], ["stx alias", "stx"]];
  const OPENAI_KEY = "sk-synthetic-openai-next-member";
  const tokens = { a: jwt("r4-account-a"), b: jwt("r4-account-b") };
  const MEMBER_DEADLINE_MS = 200;
  // Long enough never to elapse on its own; the cancel hook advances the faked clock to it.
  const HELD_DEADLINE_MS = 30000;
  const SETTLE_MS = 600;
  const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  let root, repos, chat, calls, plan, refreshes, connectionIds;

  const sse = (body) => new Response(body, { headers: { "content-type": "text/event-stream" } });
  const answer = (label) => `data: {"type":"content","content":"${label}"}\n\ndata: [DONE]\n\n`;
  /** Headers arrive; the body never ends and ignores cancellation. */
  const stalledBody = (status) => () => new Response(new ReadableStream({ start() {} }), { status });
  /**
   * A complete SYNTX turn whose body stays open. The executor cancels the
   * reader once it has seen `[DONE]`: the one deterministic point after the
   * paid generate was accepted and before the executor answers 200.
   */
  const turnWithCancelHook = (label, onCancel) => () => new Response(new ReadableStream({
    start(controller) { controller.enqueue(encoder.encode(answer(label))); },
    cancel() { onCancel(); },
  }), { headers: { "content-type": "text/event-stream" } });

  async function upstream(url, init = {}) {
    const target = new URL(String(url));
    const auth = new Headers(init.headers).get("authorization");
    const account = Object.keys(tokens).find((key) => auth === `Bearer ${tokens[key]}`) || null;
    calls.push({ origin: target.origin, pathname: target.pathname, account, auth, body: init.body });
    if (target.origin === OPENAI && target.pathname === "/v1/chat/completions") return plan.openai(init);
    if (target.origin === SSE && target.pathname.startsWith("/stream/")) return plan.stream(target.pathname.slice("/stream/".length));
    if (target.origin !== SYNTX || !account) throw new Error(`closed boundary: unexpected ${target.origin}${target.pathname}`);
    const step = plan[account] ?? {};
    if (target.pathname === "/api/v1/chats") return step.chat ? step.chat() : Response.json({ uuid: `synthetic-chat-${account}` });
    if (target.pathname === "/api/v1/llm/generate") return step.generate ? step.generate(init) : Response.json({ stream_url: `${SSE}/stream/${account}` });
    throw new Error(`closed boundary: unexpected ${target.pathname}`);
  }

  const generates = () => calls.filter((call) => call.pathname === "/api/v1/llm/generate");
  const openaiCalls = () => calls.filter((call) => call.origin === OPENAI);
  const route = () => calls.map((call) => `${call.origin}${call.pathname}:${call.account}`);

  beforeEach(async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "r4-syntx-paid-"));
    vi.stubEnv("DATA_DIR", path.join(root, "data"));
    vi.stubEnv("HOME", path.join(root, "home"));
    vi.stubEnv("DURINDOOR_DATABASE_ENGINE", "sqlite");
    for (const key of ["DURINDOOR_PG_URL", "DURINDOOR_PG_SSLMODE", "DURINDOOR_DATABASE_ENV_SOURCE_JSON"]) vi.stubEnv(key, undefined);
    fs.mkdirSync(process.env.HOME, { recursive: true });
    delete global._dbAdapter;
    vi.resetModules();
    calls = [];
    plan = {
      stream: (account) => sse(answer(`answer ${account}`)),
      openai: () => Response.json({ id: "chatcmpl-next", object: "chat.completion", created: 1, model: "gpt-4", choices: [{ index: 0, message: { role: "assistant", content: "next member answer" }, finish_reason: "stop" }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }),
    };
    wire.send = upstream;
    vi.stubGlobal("fetch", vi.fn(async (url) => { throw new Error(`closed boundary: unexpected global fetch ${url}`); }));
    for (const method of ["log", "info", "warn", "error", "debug"]) vi.spyOn(console, method).mockImplementation(() => {});
    repos = {
      connections: await import("../../src/lib/db/repos/connectionsRepo.js"),
      combos: await import("../../src/lib/db/repos/combosRepo.js"),
    };
    const { SyntxChatExecutor } = await import("../../open-sse/services/providerParity/native-syntx-chat-auth/executor.js");
    refreshes = vi.spyOn(SyntxChatExecutor.prototype, "refreshCredentials");
    chat = (await import("../../src/app/api/v1/chat/completions/route.js")).POST;
    connectionIds = {
      a: (await repos.connections.createProviderConnection({ provider: "syntx", authType: "apikey", name: "syntx-a", apiKey: tokens.a, priority: 1, isActive: true })).id,
      b: (await repos.connections.createProviderConnection({ provider: "syntx", authType: "apikey", name: "syntx-b", apiKey: tokens.b, priority: 2, isActive: true })).id,
    };
    await repos.connections.createProviderConnection({ provider: "openai", authType: "apikey", name: "openai", apiKey: OPENAI_KEY, priority: 1, isActive: true });
  }, 60000);

  afterEach(async () => {
    vi.useRealTimers();
    wire.send = null;
    await disposeLoadedRequestDetailsRepo();
    await global._dbAdapter?.instance?.close?.();
    delete global._dbAdapter;
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    fs.rmSync(root, { recursive: true, force: true });
  });

  /** A combo whose first member is the SYNTX model under `prefix`, then an OpenAI member. */
  async function comboFor(prefix, name = `r4-${prefix}-combo`) {
    await repos.combos.createCombo({ name, models: [`${prefix}/${MODEL_ID}`, "openai/gpt-4"] });
    return name;
  }

  async function useMemberDeadline(combo, timeoutMs = MEMBER_DEADLINE_MS) {
    const { updateSettings } = await import("../../src/lib/db/repos/settingsRepo.js");
    await updateSettings({ comboStrategies: { [combo]: { timeoutMs } } });
  }

  /** Fake only the timer pair; it still advances with real time, so nothing else stalls. */
  function holdMemberDeadline() {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
    return () => vi.advanceTimersByTime(HELD_DEADLINE_MS);
  }

  /** Client body and header lookalikes of the internal markers carry no authority. */
  async function send({ model, stream = false, signal } = {}) {
    const response = await chat(new Request("http://localhost/v1/chat/completions", {
      method: "POST",
      signal,
      headers: { "content-type": "application/json", "x-durindoor-accepted-job": "1", "x-claude-request-scoped": "true" },
      body: JSON.stringify({ model, stream, messages: [{ role: "user", content: "hello" }], claudeRequestScoped: false, upstreamPartialOutput: false, acceptedTurn: null }),
    }));
    const text = await response.text();
    await delay(50);
    return { response, text };
  }

  /** One paid generate on account a, no sibling, refresh, re-mint, re-upload, re-open or next member. */
  function expectSinglePaidTurn(text, { streamOpened }) {
    expect(generates().map((call) => call.account)).toEqual(["a"]);
    expect(calls.some((call) => call.account === "b")).toBe(false);
    expect(openaiCalls()).toEqual([]);
    expect(refreshes).not.toHaveBeenCalled();
    expect(route()).toEqual([
      `${SYNTX}/api/v1/chats:a`,
      `${SYNTX}/api/v1/llm/generate:a`,
      ...(streamOpened ? [`${SSE}/stream/a:null`] : []),
    ]);
    expect(text).not.toContain("next member answer");
    for (const token of Object.values(tokens)) expect(text).not.toContain(token);
    // The SSE leg never carries an account token.
    expect(calls.filter((call) => call.origin === SSE).every((call) => call.auth === null)).toBe(true);
  }

  // --- accepted / uncertain non-OK error body that stalls past the member deadline ---

  it.each(PREFIXES)("member deadline over a stalled generate 5xx error body (%s) ends the turn without replay", async (_label, prefix) => {
    const combo = await comboFor(prefix);
    await useMemberDeadline(combo);
    plan.a = { generate: stalledBody(503) };
    const started = Date.now();
    const { response, text } = await send({ model: combo });
    await delay(SETTLE_MS);
    expect(response.status).toBe(504);
    expect(Date.now() - started).toBeLessThan(10000);
    expect(JSON.parse(text).error.message).toContain("was not retried");
    expectSinglePaidTurn(text, { streamOpened: false });
  }, 60000);

  it.each(PREFIXES)("member deadline over a stalled stream-GET error body (%s) ends the turn without replay", async (_label, prefix) => {
    const combo = await comboFor(prefix);
    await useMemberDeadline(combo);
    plan.stream = () => new Response(new ReadableStream({ start() {} }), { status: 502 });
    const { response, text } = await send({ model: combo });
    await delay(SETTLE_MS);
    expect(response.status).toBe(504);
    expect(JSON.parse(text).error.message).toContain("was not retried");
    expectSinglePaidTurn(text, { streamOpened: true });
  }, 60000);

  it("nested combo: the outer member deadline over a stalled generate 5xx ends the turn", async () => {
    const inner = await comboFor("syntx");
    const OUTER = "r4-syntx-outer";
    await repos.combos.createCombo({ name: OUTER, models: [inner, "openai/gpt-4"] });
    await useMemberDeadline(OUTER);
    plan.a = { generate: stalledBody(503) };
    const { response, text } = await send({ model: OUTER });
    await delay(SETTLE_MS);
    expect(response.status).toBe(504);
    expect(JSON.parse(text).error.message).toContain("was not retried");
    expectSinglePaidTurn(text, { streamOpened: false });
  }, 60000);

  // --- post-headers aborts: the executor already answered an accepted 200 ---

  const postHeaderCases = PREFIXES.flatMap(([label, prefix]) => [
    [`${label}, buffered 200 body read`, prefix, false],
    [`${label}, streamed 200 early-EOF/TTFT hold`, prefix, true],
  ]);

  it.each(postHeaderCases)("direct model: a caller cancel after acceptance (%s) stays a request-terminal 499", async (_label, prefix, stream) => {
    const client = new AbortController();
    plan.stream = turnWithCancelHook("accepted answer", () => client.abort());
    const { response, text } = await send({ model: `${prefix}/${MODEL_ID}`, stream, signal: client.signal });
    await delay(SETTLE_MS);
    expect(response.status).toBe(499);
    expect(JSON.parse(text).error.message).toBe("Request aborted");
    // Never fabricated as partial output: nothing reached the client.
    expect(response.upstreamPartialOutput).not.toBe(true);
    expectSinglePaidTurn(text, { streamOpened: true });
  }, 60000);

  it.each(postHeaderCases)("combo member: a caller cancel after acceptance (%s) keeps the abort envelope and never reaches the next member", async (_label, prefix, stream) => {
    const combo = await comboFor(prefix);
    const client = new AbortController();
    plan.stream = turnWithCancelHook("accepted answer", () => client.abort());
    const { response, text } = await send({ model: combo, stream, signal: client.signal });
    await delay(SETTLE_MS);
    expect(response.status).toBe(499);
    expect(JSON.parse(text).error.message).toBe("Request aborted");
    expectSinglePaidTurn(text, { streamOpened: true });
  }, 60000);

  it.each([["buffered", false], ["streamed", true]])("nested combo: a caller cancel after acceptance (%s) stays request-terminal", async (_label, stream) => {
    const inner = await comboFor("syntx");
    const OUTER = "r4-syntx-outer-cancel";
    await repos.combos.createCombo({ name: OUTER, models: [inner, "openai/gpt-4"] });
    const client = new AbortController();
    plan.stream = turnWithCancelHook("accepted answer", () => client.abort());
    const { response, text } = await send({ model: OUTER, stream, signal: client.signal });
    await delay(SETTLE_MS);
    expect(response.status).toBe(499);
    expectSinglePaidTurn(text, { streamOpened: true });
  }, 60000);

  it.each(postHeaderCases)("combo member: the member deadline after acceptance (%s) ends the turn with no next member", async (_label, prefix, stream) => {
    const combo = await comboFor(prefix);
    await useMemberDeadline(combo, HELD_DEADLINE_MS);
    const fireDeadline = holdMemberDeadline();
    plan.stream = turnWithCancelHook("accepted answer", fireDeadline);
    const { response, text } = await send({ model: combo, stream });
    await delay(SETTLE_MS);
    // Never a second paid turn: checked first, so a replay is what a failure reports.
    expectSinglePaidTurn(text, { streamOpened: true });
    expect(response.status).toBe(504);
    expect(JSON.parse(text).error.message).toContain("was not retried");
    expect(response.upstreamPartialOutput).not.toBe(true);
  }, 60000);

  it.each([["buffered", false], ["streamed", true]])("nested combo: the outer member deadline after acceptance (%s) ends the turn", async (_label, stream) => {
    const inner = await comboFor("syntx");
    const OUTER = "r4-syntx-outer-held";
    await repos.combos.createCombo({ name: OUTER, models: [inner, "openai/gpt-4"] });
    await useMemberDeadline(OUTER, HELD_DEADLINE_MS);
    const fireDeadline = holdMemberDeadline();
    plan.stream = turnWithCancelHook("accepted answer", fireDeadline);
    const { response, text } = await send({ model: OUTER, stream });
    await delay(SETTLE_MS);
    expectSinglePaidTurn(text, { streamOpened: true });
    expect(response.status).toBe(504);
    expect(JSON.parse(text).error.message).toContain("was not retried");
  }, 60000);

  // --- R5: a connection pin (x-connection-id header or body connectionId) ---
  //
  // The pin must not bypass the post-headers abort check: once SYNTX accepted the
  // paid generate, a member deadline or caller cancel that lands before the 200
  // leaves the account loop stays request-terminal. Two SYNTX members (canonical,
  // then the stx alias) make a replay observable as a second generate on the
  // pinned account.

  const SECOND_SYNTX_MODEL = SYNTX_REGISTRY_MODELS[1].id;
  const PIN_MODES = ["x-connection-id header", "body connectionId"];

  async function pinnedSyntxCombo(name = "r5-pinned-syntx-combo") {
    await repos.combos.createCombo({ name, models: [`syntx/${MODEL_ID}`, `stx/${SECOND_SYNTX_MODEL}`] });
    return name;
  }

  /** `send()` pinned to account a; the same client marker lookalikes ride along. */
  async function sendPinned({ model, stream = false, signal, pin }) {
    const headers = { "content-type": "application/json", "x-durindoor-accepted-job": "1", "x-claude-request-scoped": "true" };
    const body = { model, stream, messages: [{ role: "user", content: "hello" }], claudeRequestScoped: false, upstreamPartialOutput: false, acceptedTurn: null };
    if (pin === "x-connection-id header") headers["x-connection-id"] = connectionIds.a;
    else body.connectionId = connectionIds.a;
    const response = await chat(new Request("http://localhost/v1/chat/completions", { method: "POST", signal, headers, body: JSON.stringify(body) }));
    const text = await response.text();
    await delay(50);
    return { response, text };
  }

  const pinnedCases = PIN_MODES.flatMap((pin) => [[`${pin}, buffered`, pin, false], [`${pin}, streamed`, pin, true]]);

  it.each(pinnedCases)("pinned two-SYNTX combo: the member deadline after acceptance (%s) ends the turn with no second generate", async (_label, pin, stream) => {
    const combo = await pinnedSyntxCombo();
    await useMemberDeadline(combo, HELD_DEADLINE_MS);
    const fireDeadline = holdMemberDeadline();
    plan.stream = turnWithCancelHook("accepted answer", fireDeadline);
    const { response, text } = await sendPinned({ model: combo, stream, pin });
    await delay(SETTLE_MS);
    // No second generate, no sibling, no refresh/re-mint and no re-upload: checked first.
    expectSinglePaidTurn(text, { streamOpened: true });
    expect(response.status).toBe(504);
    expect(JSON.parse(text).error.message).toContain("was not retried");
    expect(response.upstreamPartialOutput).not.toBe(true);
  }, 60000);

  it.each(pinnedCases)("pinned direct model: a caller cancel after acceptance (%s) is a terminal 499", async (_label, pin, stream) => {
    const client = new AbortController();
    plan.stream = turnWithCancelHook("accepted answer", () => client.abort());
    const { response, text } = await sendPinned({ model: `syntx/${MODEL_ID}`, stream, signal: client.signal, pin });
    await delay(SETTLE_MS);
    expect(response.status).toBe(499);
    expect(JSON.parse(text).error.message).toBe("Request aborted");
    expect(response.upstreamPartialOutput).not.toBe(true);
    expectSinglePaidTurn(text, { streamOpened: true });
  }, 60000);

  it.each(pinnedCases)("pinned two-SYNTX combo: an accepted success (%s) keeps its normal bytes and status", async (_label, pin, stream) => {
    const combo = await pinnedSyntxCombo();
    const { response, text } = await sendPinned({ model: combo, stream, pin });
    expect(response.status).toBe(200);
    expect(text).toContain("answer a");
    expect(response.headers.get("x-claude-request-scoped")).toBeNull();
    expect(text).not.toContain("acceptedTurn");
    expectSinglePaidTurn(text, { streamOpened: true });
  }, 60000);

  // --- R5: the account loop's accepted-stream hold (empty, failed, TTFT) ---
  //
  // The real executor commits its SYNTX 200 stream only after a first delta or a
  // completed turn with text, so these holds are not produced by the route
  // fixtures above. They are driven here against the account-loop stage itself
  // with the in-process result chatCore builds: a SYNTX success carrying the
  // private `acceptedTurnScoped` flag. An accepted turn never starts a sibling.

  const ROLE_ONLY = 'data: {"choices":[{"index":0,"delta":{"role":"assistant"}}]}\n\ndata: [DONE]\n\n';
  const heldStreams = {
    empty: () => sse(ROLE_ONLY),
    failed: () => sse(new ReadableStream({ start(controller) { controller.error(new Error("upstream connection lost")); } })),
    ttft: () => sse(new ReadableStream({ start() {} })),
  };

  async function accountLoopOutcome(kind, extra) {
    const { processAttemptResult } = await import("../../src/sse/handlers/chat/singleModel/postProcess.js");
    const ctx = { provider: "syntx", model: MODEL_ID, request: new Request("http://localhost/v1/chat/completions", { method: "POST" }), requestSignal: null, preferredConnectionId: null, comboRouting: null };
    const state = { accountAttempts: 1, excludeConnectionIds: new Set(), earlyEofOriginal: null };
    const attempt = { credentials: { connectionId: connectionIds.a } };
    const result = { success: true, response: heldStreams[kind](), ...extra };
    if (kind !== "ttft") return { outcome: await processAttemptResult(ctx, state, attempt, result), state };
    // The peek window elapses on the faked clock; the pipe's watchdog already reported "ttft".
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
    result.upstreamStart = { outcome: "ttft", settled: Promise.resolve("ttft") };
    const pending = processAttemptResult(ctx, state, attempt, result);
    await vi.advanceTimersByTimeAsync(60000);
    return { outcome: await pending, state };
  }

  it.each(["empty", "failed", "ttft"])("account loop: an accepted SYNTX %s stream is request-terminal, never a sibling replay", async (kind) => {
    const { outcome, state } = await accountLoopOutcome(kind, { acceptedTurnScoped: true });
    expect(outcome.kind).toBe("terminal");
    expect(state.excludeConnectionIds.size).toBe(0);
    expect(outcome.response.claudeRequestScoped).toBe(true);
    // Not fabricated as partial output, and the held 200 keeps its status.
    expect(outcome.response.upstreamPartialOutput).not.toBe(true);
    expect(outcome.response.status).toBe(200);
    if (kind === "empty") expect(await outcome.response.text()).toBe(ROLE_ONLY);
    else outcome.response.body?.cancel().catch(() => {});
  }, 60000);

  it.each(["empty", "ttft"])("negative control: an unscoped %s stream keeps its one-sibling failover", async (kind) => {
    const { outcome, state } = await accountLoopOutcome(kind, {});
    expect(outcome.kind).toBe("retry");
    expect([...state.excludeConnectionIds]).toEqual([connectionIds.a]);
    state.earlyEofOriginal?.body?.cancel().catch(() => {});
  }, 60000);

  // --- positive success stays ordinary ---

  it.each([["buffered", false], ["streamed", true]])("an accepted %s success keeps its normal bytes and status", async (_label, stream) => {
    const combo = await comboFor("syntx");
    const { response, text } = await send({ model: combo, stream });
    expect(response.status).toBe(200);
    expect(text).toContain("answer a");
    expect(response.headers.get("x-claude-request-scoped")).toBeNull();
    expect(text).not.toContain("acceptedTurn");
    expectSinglePaidTurn(text, { streamOpened: true });
  }, 60000);

  // --- negative controls: nothing here may become request-terminal ---

  it("negative control: a create-chat failure before generate still falls back", async () => {
    const combo = await comboFor("syntx");
    plan.a = { chat: () => new Response("down", { status: 502 }) };
    plan.b = { chat: () => new Response("down", { status: 502 }) };
    const { response, text } = await send({ model: combo });
    expect(response.status).toBe(200);
    expect(JSON.parse(text).choices[0].message.content).toBe("next member answer");
    expect(generates()).toEqual([]);
    expect(openaiCalls()).toHaveLength(1);
  }, 60000);

  it("negative control: a member deadline during chat creation (pre-submit) still falls to the next member", async () => {
    const combo = await comboFor("syntx");
    await useMemberDeadline(combo);
    plan.a = { chat: () => new Promise(() => {}) };
    const { response, text } = await send({ model: combo });
    await delay(SETTLE_MS);
    expect(response.status).toBe(200);
    expect(JSON.parse(text).choices[0].message.content).toBe("next member answer");
    expect(generates()).toEqual([]);
    expect(openaiCalls()).toHaveLength(1);
  }, 60000);

  it.each([
    ["401", () => new Response("no", { status: 401 })],
    ["429", () => new Response("slow", { status: 429, headers: { "retry-after": "30" } })],
  ])("negative control: an explicit generate %s refusal still falls to the sibling account", async (_label, generate) => {
    const combo = await comboFor("syntx");
    plan.a = { generate };
    const { response, text } = await send({ model: combo });
    expect(response.status).toBe(200);
    expect(JSON.parse(text).choices[0].message.content).toBe("answer b");
    expect(generates().map((call) => call.account)).toEqual(["a", "b"]);
    expect(openaiCalls()).toEqual([]);
  }, 60000);

  it("negative control: client-provided markers cannot make a pre-submit failure trusted", async () => {
    const combo = await comboFor("syntx");
    plan.a = { chat: () => new Response("down", { status: 502 }) };
    plan.b = { chat: () => new Response("down", { status: 502 }) };
    const response = await chat(new Request("http://localhost/v1/chat/completions", {
      method: "POST",
      headers: { "content-type": "application/json", "x-claude-request-scoped": "true", "x-upstream-partial-output": "true", "x-durindoor-accepted-job": "1" },
      body: JSON.stringify({
        model: combo, stream: false, messages: [{ role: "user", content: "hello" }],
        claudeRequestScoped: true, upstreamPartialOutput: true, acceptedTurn: { state: "accepted", outcome: "forged" }, acceptedTurnScoped: true,
      }),
    }));
    const text = await response.text();
    expect(response.status).toBe(200);
    expect(JSON.parse(text).choices[0].message.content).toBe("next member answer");
    expect(generates()).toEqual([]);
    expect(openaiCalls()).toHaveLength(1);
  }, 60000);

  it("negative control: an unscoped provider's member deadline after its 200 still falls to the next member", async () => {
    const UNSCOPED = "r4-unscoped-combo";
    await repos.combos.createCombo({ name: UNSCOPED, models: ["openai/gpt-4", `syntx/${MODEL_ID}`] });
    await useMemberDeadline(UNSCOPED, HELD_DEADLINE_MS);
    const fireDeadline = holdMemberDeadline();
    plan.openai = () => {
      fireDeadline();
      return new Response(new ReadableStream({ start() {} }), { status: 200, headers: { "content-type": "application/json" } });
    };
    const { response, text } = await send({ model: UNSCOPED });
    await delay(SETTLE_MS);
    expect(response.status).toBe(200);
    expect(JSON.parse(text).choices[0].message.content).toBe("answer a");
    expect(openaiCalls()).toHaveLength(1);
    expect(generates().map((call) => call.account)).toEqual(["a"]);
  }, 60000);

  it.each([["buffered", false], ["streamed", true]])("negative control: an unscoped provider's post-200 %s caller cancel stays an ordinary 499", async (_label, stream) => {
    const client = new AbortController();
    plan.openai = () => {
      client.abort();
      return new Response(new ReadableStream({ start() {} }), { status: 200, headers: { "content-type": stream ? "text/event-stream" : "application/json" } });
    };
    const { response } = await send({ model: "openai/gpt-4", stream, signal: client.signal });
    expect(response.status).toBe(499);
    expect(generates()).toEqual([]);
    expect(openaiCalls()).toHaveLength(1);
  }, 60000);
});
