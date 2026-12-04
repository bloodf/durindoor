import "../translator/registerAll.js";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { disposeLoadedRequestDetailsRepo } from "../utils/requestDetailsCleanup.js";
import registry from "../../open-sse/providers/registry/index.js";
import { PROVIDERS, PROVIDER_MODELS } from "../../open-sse/providers/index.js";
import definition from "../../open-sse/providers/registry/syntx.js";
import { getExecutor, hasSpecializedExecutor } from "../../open-sse/executors/index.js";
import { SYNTX_REGISTRY_MODELS } from "../../open-sse/services/providerParity/native-syntx-chat-auth/models.js";

vi.mock("node-machine-id", () => ({ machineIdSync: () => "synthetic-syntx-machine" }));
// Only the gateway block below installs a sender; elsewhere the real transport is used.
const wire = vi.hoisted(() => ({ send: null }));
vi.mock("../../open-sse/utils/proxyFetch.js", async (importOriginal) => {
  const original = await importOriginal();
  return { ...original, proxyAwareFetch: (...args) => (wire.send ? wire.send(...args) : original.proxyAwareFetch(...args)) };
});

// Synthetic protocol fixture only; it is not evidence of live compatibility.
const jwt = (account) => `${Buffer.from('{"alg":"HS256"}').toString("base64url")}.${Buffer.from(JSON.stringify({ sub: account })).toString("base64url")}.signature`;

describe("SYNTX native chat leaf", () => {
  const executor = getExecutor("syntx");
  const originalFetch = executor.fetchImpl;
  const originalLookup = executor.lookup;
  afterEach(() => { executor.fetchImpl = originalFetch; executor.lookup = originalLookup; });

  it("dispatches selected credentials to the native flow without replay or stream leakage", async () => {
    expect(definition).toMatchObject({ id: "syntx", alias: "stx", authType: "apikey", transport: { executor: "syntx" } });
    // Media capabilities sit beside chat; the chat rows are the exact checkpoint subset and stay first.
    expect(definition.serviceKinds).toEqual(["llm", "image", "video", "tts", "stt", "music"]);
    const chatRows = (models) => models.filter((model) => !model.kind);
    expect(chatRows(definition.models)).toEqual(SYNTX_REGISTRY_MODELS);
    expect(definition.models[0]).toBe(SYNTX_REGISTRY_MODELS[0]);
    expect(registry.filter((entry) => entry.id === "syntx")).toEqual([definition]);
    expect(PROVIDERS.syntx.executor).toBe("syntx");
    expect(chatRows(PROVIDER_MODELS.stx)).toEqual(SYNTX_REGISTRY_MODELS);
    expect(hasSpecializedExecutor("syntx")).toBe(true);
    expect(getExecutor("stx")).toBe(executor);
    const calls = [];
    executor.lookup = async () => { throw new Error("unexpected DNS lookup"); };
    executor.fetchImpl = async (url, init = {}) => {
      const address = String(url);
      calls.push({ address, init });
      if (address === "https://api.syntx.ai/api/v1/chats") return Response.json({ uuid: `synthetic-chat-${calls.length}` });
      if (address.startsWith("https://api.syntx.ai/api/v1/llm/generate?")) return Response.json({ stream_url: "https://sse.syntx.ai/stream/synthetic" });
      if (address === "https://sse.syntx.ai/stream/synthetic") return new Response('data: {"type":"error","message":"synthetic failure"}\n\ndata: [DONE]\n\n', { headers: { "content-type": "text/event-stream" } });
      throw new Error(`Unexpected request: ${address}`);
    };
    const tokens = [jwt("selected-a"), jwt("selected-b")];
    for (const [index, token] of tokens.entries()) {
      const result = await executor.execute({ model: "syntx/claude-sonnet-4-6", body: { messages: [{ role: "user", content: `hello ${index}` }] }, stream: false, credentials: { apiKey: token, connectionId: `synthetic-${index}` } });
      expect(result.acceptedTurn).toMatchObject({ state: "accepted" });
      expect(await result.response.text()).not.toContain(token);
    }
    expect(calls).toHaveLength(6);
    for (const [index, token] of tokens.entries()) {
      const turn = calls.slice(index * 3, index * 3 + 3);
      expect(turn[0].address).toBe("https://api.syntx.ai/api/v1/chats");
      expect(turn[1].address).toMatch(/^https:\/\/api\.syntx\.ai\/api\/v1\/llm\/generate\?/);
      for (const call of turn.slice(0, 2)) expect(new Headers(call.init.headers).get("authorization")).toBe(`Bearer ${token}`);
      expect(new Headers(turn[2].init.headers).get("authorization")).toBeNull();
      expect(JSON.stringify(turn)).not.toContain(tokens[1 - index]);
    }
  });
});

/**
 * Through the real gateway: isolated SQLite data dir, the public OpenAI route, combo
 * resolution, account selection and fallback, chatCore dispatch (auth refresh), the outer
 * transient retry and the real native SYNTX executor. Only the outbound transport
 * (`proxyAwareFetch`) is a fixture; global fetch refuses every call. Tokens are synthetic.
 *
 * Once SYNTX may have accepted the paid generate (a send that failed without proof of
 * refusal, a 5xx, a valid stream_url followed by a broken or empty stream), the turn is
 * terminal: one generate, no sibling account, no refresh, no transient retry, no next
 * combo member. Failures proven before generate and explicit refusals keep fallback.
 */
describe("SYNTX native chat through the gateway fallback seams", () => {
  const SYNTX = "https://api.syntx.ai";
  const SSE = "https://sse.syntx.ai";
  const OPENAI = "https://api.openai.com";
  const COMBO = "syntx-replay-combo";
  const MODEL = `syntx/${SYNTX_REGISTRY_MODELS[0].id}`;
  const OPENAI_KEY = "sk-synthetic-openai-next-member";
  const tokenA = jwt("gateway-account-a");
  const tokenB = jwt("gateway-account-b");
  let root, repos, chat, calls, plan, refreshes;

  /** Per-account fixture behavior, keyed by the bearer the executor sent. */
  const answer = (label) => `data: {"type":"content","content":"${label}"}\n\ndata: [DONE]\n\n`;
  const sse = (body) => new Response(body, { headers: { "content-type": "text/event-stream" } });
  async function upstream(url, init = {}) {
    const target = new URL(String(url));
    const auth = new Headers(init.headers).get("authorization");
    const account = auth === `Bearer ${tokenA}` ? "a" : auth === `Bearer ${tokenB}` ? "b" : null;
    calls.push({ origin: target.origin, pathname: target.pathname, account, auth, body: init.body });
    if (target.origin === OPENAI && target.pathname === "/v1/chat/completions") {
      return Response.json({ id: "chatcmpl-next", object: "chat.completion", created: 1, model: "gpt-4", choices: [{ index: 0, message: { role: "assistant", content: "next member answer" }, finish_reason: "stop" }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } });
    }
    if (target.origin === SSE && target.pathname.startsWith("/stream/")) return plan.stream(target.pathname.slice("/stream/".length));
    if (target.origin !== SYNTX || !account) throw new Error(`closed boundary: unexpected ${target.origin}${target.pathname}`);
    const step = plan[account] ?? {};
    if (target.pathname === "/api/v1/chats") return step.chat ? step.chat() : Response.json({ uuid: `synthetic-chat-${account}` });
    if (target.pathname === "/api/v1/llm/generate") return step.generate ? step.generate(init) : Response.json({ stream_url: `${SSE}/stream/${account}` });
    throw new Error(`closed boundary: unexpected ${target.pathname}`);
  }
  const generates = () => calls.filter((call) => call.pathname === "/api/v1/llm/generate");
  const openaiCalls = () => calls.filter((call) => call.origin === OPENAI);

  beforeEach(async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "syntx-chat-replay-"));
    vi.stubEnv("DATA_DIR", path.join(root, "data"));
    vi.stubEnv("HOME", path.join(root, "home"));
    vi.stubEnv("DURINDOOR_DATABASE_ENGINE", "sqlite");
    for (const key of ["DURINDOOR_PG_URL", "DURINDOOR_PG_SSLMODE", "DURINDOOR_DATABASE_ENV_SOURCE_JSON"]) vi.stubEnv(key, undefined);
    fs.mkdirSync(process.env.HOME, { recursive: true });
    delete global._dbAdapter;
    vi.resetModules();
    calls = [];
    plan = { stream: (account) => sse(answer(`answer ${account}`)) };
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
    await repos.connections.createProviderConnection({ provider: "syntx", authType: "apikey", name: "syntx-a", apiKey: tokenA, priority: 1, isActive: true });
    await repos.connections.createProviderConnection({ provider: "syntx", authType: "apikey", name: "syntx-b", apiKey: tokenB, priority: 2, isActive: true });
    await repos.connections.createProviderConnection({ provider: "openai", authType: "apikey", name: "openai", apiKey: OPENAI_KEY, priority: 1, isActive: true });
    await repos.combos.createCombo({ name: COMBO, models: [MODEL, "openai/gpt-4"] });
  }, 60000);

  afterEach(async () => {
    wire.send = null;
    await disposeLoadedRequestDetailsRepo();
    await global._dbAdapter?.instance?.close?.();
    delete global._dbAdapter;
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    fs.rmSync(root, { recursive: true, force: true });
  });

  /** Client body and header lookalikes of the internal markers carry no authority. */
  async function send({ model = COMBO, stream = false, signal } = {}) {
    const response = await chat(new Request("http://localhost/v1/chat/completions", {
      method: "POST",
      signal,
      headers: { "content-type": "application/json", "x-durindoor-accepted-job": "1", "x-claude-request-scoped": "true" },
      body: JSON.stringify({ model, stream, messages: [{ role: "user", content: "hello" }], claudeRequestScoped: false, upstreamPartialOutput: false, acceptedTurn: null }),
    }));
    const text = await response.text();
    await new Promise((resolve) => setTimeout(resolve, 50));
    return { response, text };
  }
  function expectSingleAcceptedTurn(text) {
    expect(generates().map((call) => call.account)).toEqual(["a"]);
    expect(calls.some((call) => call.account === "b")).toBe(false);
    expect(openaiCalls()).toEqual([]);
    expect(refreshes).not.toHaveBeenCalled();
    expect(text).not.toContain(tokenA);
    expect(text).not.toContain("next member answer");
    // The SSE leg never carries the account token.
    expect(calls.filter((call) => call.origin === SSE).every((call) => call.auth === null)).toBe(true);
  }

  const acceptedCases = [
    ["generate send fails after dispatch (uncertain)", false, () => { plan.a = { generate: () => { throw new TypeError("synthetic socket reset"); } }; }],
    ["generate answers 503 (uncertain)", false, () => { plan.a = { generate: () => new Response("busy", { status: 503 }) }; }],
    ["generate returns no valid stream_url (accepted)", false, () => { plan.a = { generate: () => Response.json({ stream_url: "https://evil.invalid/x" }) }; }],
    ["stream ends without [DONE] (accepted)", false, () => { plan.stream = () => sse('data: {"type":"content","content":"partial"}\n\n'); }],
    ["stream reports an error event (accepted)", false, () => { plan.stream = () => sse('data: {"type":"error","message":"synthetic"}\n\ndata: [DONE]\n\n'); }],
    ["stream completes with no output (accepted)", false, () => { plan.stream = () => sse("data: [DONE]\n\n"); }],
    ["streaming: stream truncated before any delta (accepted)", true, () => { plan.stream = () => sse(""); }],
    ["streaming: stream completes with no output (accepted)", true, () => { plan.stream = () => sse("data: [DONE]\n\n"); }],
  ];
  it.each(acceptedCases)("combo: %s sends one paid generate and no sibling, refresh or combo replay", async (_label, stream, arrange) => {
    arrange();
    const { response, text } = await send({ stream });
    expect(response.ok).toBe(false);
    expectSingleAcceptedTurn(text);
  }, 60000);

  it("direct model: an uncertain generate is not replayed on the sibling account", async () => {
    plan.a = { generate: () => new Response("bad gateway", { status: 502 }) };
    const { response, text } = await send({ model: MODEL });
    expect(response.ok).toBe(false);
    expectSingleAcceptedTurn(text);
  }, 60000);

  it("streaming: a failure after visible output ends in-band, once", async () => {
    plan.stream = () => sse('data: {"type":"content","content":"partial"}\n\n');
    const { response, text } = await send({ stream: true });
    expect(response.status).toBe(200);
    expect(text).toContain("partial");
    expect(text).toContain('"finish_reason":"error"');
    expectSingleAcceptedTurn(text);
  }, 60000);

  it("positive control: a create-chat failure before generate falls to the sibling account", async () => {
    plan.a = { chat: () => new Response("down", { status: 502 }) };
    const { response, text } = await send();
    expect(response.status).toBe(200);
    expect(JSON.parse(text).choices[0].message.content).toBe("answer b");
    expect(generates().map((call) => call.account)).toEqual(["b"]);
    expect(openaiCalls()).toEqual([]);
  }, 60000);

  it.each([
    ["401", () => new Response("no", { status: 401 })],
    ["429", () => new Response("slow", { status: 429, headers: { "retry-after": "30" } })],
  ])("positive control: an explicit generate %s refusal falls to the sibling account", async (_label, generate) => {
    plan.a = { generate };
    const { response, text } = await send();
    expect(response.status).toBe(200);
    expect(JSON.parse(text).choices[0].message.content).toBe("answer b");
    expect(generates().map((call) => call.account)).toEqual(["a", "b"]);
    expect(openaiCalls()).toEqual([]);
    // Each account's token stays on its own requests.
    for (const call of calls.filter((entry) => entry.origin === SYNTX)) expect(call.auth).toBe(`Bearer ${call.account === "a" ? tokenA : tokenB}`);
  }, 60000);

  it("positive control: when both accounts refuse before generate, the combo tries its next member", async () => {
    plan.a = { chat: () => new Response("down", { status: 502 }) };
    plan.b = { chat: () => new Response("down", { status: 502 }) };
    const { response, text } = await send();
    expect(response.status).toBe(200);
    expect(JSON.parse(text).choices[0].message.content).toBe("next member answer");
    expect(generates()).toEqual([]);
    expect(openaiCalls()).toHaveLength(1);
  }, 60000);
  /**
   * Combo member deadline (comboStrategies[combo].timeoutMs). The fixture's generate is
   * delayed past the deadline, so the paid send is in flight when the combo aborts the
   * member. Before the fix the combo raced the member and moved straight to the next
   * member after the deadline, while SYNTX could still accept the first generate.
   */
  const MEMBER_DEADLINE_MS = 200;
  const GENERATE_DELAY_MS = 600;
  const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  async function useMemberDeadline(combo = COMBO) {
    const { updateSettings } = await import("../../src/lib/db/repos/settingsRepo.js");
    await updateSettings({ comboStrategies: { [combo]: { timeoutMs: MEMBER_DEADLINE_MS } } });
  }
  // Headers arrive before the deadline; the body never ends and ignores cancellation.
  const stalledBody = (status) => () => new Response(new ReadableStream({ start() {} }), { status });
  it.each([
    ["a transport that ignores the abort", () => delay(GENERATE_DELAY_MS).then(() => Response.json({ stream_url: `${SSE}/stream/a` }))],
    ["a transport that honors the abort", (init) => new Promise((resolve, reject) => {
      const timer = setTimeout(() => resolve(Response.json({ stream_url: `${SSE}/stream/a` })), GENERATE_DELAY_MS);
      init.signal?.addEventListener("abort", () => { clearTimeout(timer); reject(new DOMException("synthetic abort", "AbortError")); }, { once: true });
    })],
    // Bounded cleanup: the combo stops waiting for a send that never settles.
    ["a transport that never settles", () => new Promise(() => {})],
    // A 5xx that lands after the deadline may still be an accepted job.
    ["a late 5xx answer", () => delay(GENERATE_DELAY_MS).then(() => new Response("busy", { status: 503 }))],
    ["a 5xx whose error body stalls", stalledBody(503)],
    ["a 200 whose body stalls", stalledBody(200)],
  ])("combo deadline after the paid generate was sent (%s) ends the turn without sibling or next member", async (_label, generate) => {
    await useMemberDeadline();
    plan.a = { generate };
    const started = Date.now();
    const { response, text } = await send();
    // Let the delayed generate land; nothing may be sent after it.
    await delay(GENERATE_DELAY_MS + 100);
    expect(response.ok).toBe(false);
    expect(response.status).toBe(504);
    expect(Date.now() - started).toBeLessThan(10000);
    expectSingleAcceptedTurn(text);
    expect(calls.map((call) => `${call.origin}${call.pathname}:${call.account}`)).toEqual([
      `${SYNTX}/api/v1/chats:a`,
      `${SYNTX}/api/v1/llm/generate:a`,
    ]);
    // No output reached the gateway, so the failure is not reported as partial output.
    expect(response.upstreamPartialOutput).not.toBe(true);
    expect(text).not.toContain("Request aborted");
  }, 60000);

  it("nested combo: the outer member deadline after the inner SYNTX generate was sent ends the turn", async () => {
    const OUTER = "syntx-replay-outer";
    await repos.combos.createCombo({ name: OUTER, models: [COMBO, "openai/gpt-4"] });
    await useMemberDeadline(OUTER);
    plan.a = { generate: () => new Promise(() => {}) };
    const { response, text } = await send({ model: OUTER });
    await delay(GENERATE_DELAY_MS);
    expect(response.ok).toBe(false);
    expect(response.status).toBe(504);
    expectSingleAcceptedTurn(text);
  }, 60000);

  it("a member saved with spaces around the provider slash still ends the turn after the paid generate", async () => {
    const SPACED = "syntx-replay-spaced";
    await repos.combos.createCombo({ name: SPACED, models: [`syntx /${SYNTX_REGISTRY_MODELS[0].id}`, "openai/gpt-4"] });
    await useMemberDeadline(SPACED);
    plan.a = { generate: () => new Promise(() => {}) };
    const { response, text } = await send({ model: SPACED });
    await delay(GENERATE_DELAY_MS);
    expect(response.status).toBe(504);
    expectSingleAcceptedTurn(text);
  }, 60000);

  it("a stream GET whose error body stalls past the deadline ends the turn", async () => {
    await useMemberDeadline();
    plan.stream = () => new Response(new ReadableStream({ start() {} }), { status: 502 });
    const { response, text } = await send();
    await delay(GENERATE_DELAY_MS);
    expect(response.status).toBe(504);
    expectSingleAcceptedTurn(text);
  }, 60000);

  it("positive control: a generate 429 refusal whose body stalls past the deadline still falls to the next member", async () => {
    await useMemberDeadline();
    plan.a = { generate: stalledBody(429) };
    const { response, text } = await send();
    await delay(GENERATE_DELAY_MS);
    expect(response.status).toBe(200);
    expect(JSON.parse(text).choices[0].message.content).toBe("next member answer");
    expect(generates().map((call) => call.account)).toEqual(["a"]);
    expect(openaiCalls()).toHaveLength(1);
  }, 60000);

  it("caller cancellation once the paid generate was sent keeps the 499 and sends nothing else", async () => {
    await useMemberDeadline();
    const client = new AbortController();
    plan.a = { generate: () => { client.abort(); return new Promise(() => {}); } };
    const { response, text } = await send({ signal: client.signal });
    await delay(GENERATE_DELAY_MS);
    expect(response.status).toBe(499);
    expect(JSON.parse(text).error.message).toBe("Request aborted");
    expectSingleAcceptedTurn(text);
  }, 60000);

  it.each([
    ["delayed", () => delay(GENERATE_DELAY_MS).then(() => Response.json({ uuid: "synthetic-chat-late" }))],
    // A pre-generate step that never settles must not be mistaken for an accepted turn.
    ["never settling", () => new Promise(() => {})],
  ])("positive control: a combo deadline during %s chat creation still falls to the next member", async (_label, createChat) => {
    await useMemberDeadline();
    plan.a = { chat: createChat };
    const { response, text } = await send();
    await delay(GENERATE_DELAY_MS + 100);
    expect(response.status).toBe(200);
    expect(JSON.parse(text).choices[0].message.content).toBe("next member answer");
    expect(generates()).toEqual([]);
    expect(openaiCalls()).toHaveLength(1);
  }, 60000);
});
