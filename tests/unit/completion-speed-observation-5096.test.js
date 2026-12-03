import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../translator/registerAll.js";
import { buildOnStreamComplete, buildTransformStream } from "../../open-sse/handlers/chatCore/streamingHandler.js";
import { handleNonStreamingResponse } from "../../open-sse/handlers/chatCore/nonStreamingHandler.js";
import { handleForcedSSEToJson } from "../../open-sse/handlers/chatCore/sseToJsonHandler.js";
import { getModelSpeed, resetModelSpeeds, SPEED_MODE } from "../../open-sse/services/modelSpeed.js";
import { rankModelsBySpeed } from "../../open-sse/services/combo/speedRanking.js";
import { saveRequestDetail, saveRequestUsage } from "@/lib/usageDb.js";
import { FORMATS } from "../../open-sse/translator/formats.js";
import { chatCoreRuntime } from "../../src/sse/services/chatCoreRuntime.js";

vi.mock("@/lib/usageDb.js", () => ({
  appendRequestLog: vi.fn(async () => {}),
  saveRequestDetail: vi.fn(async () => {}),
  saveRequestUsage: vi.fn(async () => {}),
}));

const start = Date.parse("2026-01-01T00:00:00Z");
const completion = (finish = "stop", tokens = 100, content = "A measured answer") => ({
  id: "chat-speed", object: "chat.completion", model: "speed-model",
  choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: finish }],
  usage: { prompt_tokens: 10, completion_tokens: tokens, total_tokens: 10 + tokens },
});
const context = (overrides = {}) => ({
  provider: "openai", model: "speed-model", sourceFormat: FORMATS.OPENAI, targetFormat: FORMATS.OPENAI,
  body: { model: "speed-model", messages: [], stream: false }, stream: false, streamToClient: false,
  requestStartTime: start, reqLogger: { logProviderResponse: vi.fn(), logConvertedResponse: vi.fn() },
  trackDone: vi.fn(), appendLog: vi.fn(), onRequestSuccess: vi.fn(async () => {}),
  terminalProvenance: "upstream", runtime: chatCoreRuntime, ...overrides,
});
const speed = (mode = SPEED_MODE.JSON, model = "speed-model") => getModelSpeed("openai", model, mode);
const jsonResponse = (value) => new Response(JSON.stringify(value), { headers: { "content-type": "application/json" } });
const chatSse = (value) => `data: ${JSON.stringify({ ...value, choices: value.choices.map(({ message, ...choice }) => ({ ...choice, delta: message })) })}\n\ndata: [DONE]\n\n`;
const eventResponse = (raw) => new Response(raw, { headers: { "content-type": "text/event-stream" } });

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(start + 2000);
  resetModelSpeeds();
  vi.clearAllMocks();
});
afterEach(() => vi.useRealTimers());

describe("successful completion speed observation", () => {
  it("records full JSON latency with unchanged body, status, finalization and billed usage", async () => {
    const ctx = context({ providerResponse: jsonResponse(completion()) });
    const result = await handleNonStreamingResponse(ctx);
    expect(result.success).toBe(true);
    expect(result.response.status).toBe(200);
    const body = await result.response.json();
    expect(body.choices).toEqual(completion().choices);
    expect(body.id).toBe("chat-speed");
    expect(speed()).toBe(50);
    expect(speed(SPEED_MODE.STREAM)).toBeNull();
    expect(ctx.trackDone).toHaveBeenCalledTimes(1);
    expect(ctx.onRequestSuccess).toHaveBeenCalledTimes(1);
    expect(saveRequestUsage).toHaveBeenCalledTimes(1);
    expect(saveRequestUsage.mock.calls[0][0]).toMatchObject({ tokens: { prompt_tokens: 10, completion_tokens: 100 }, latencyMs: 2000, ttftMs: 0 });
    expect(saveRequestDetail.mock.calls.at(-1)[0].status).toBe("success");
  });

  it("uses the whole request for provider-forced SSE delivered as JSON", async () => {
    const ctx = context({ stream: true, providerResponse: eventResponse(chatSse(completion())) });
    const result = await handleForcedSSEToJson(ctx);
    expect(result.success).toBe(true);
    expect(result.response.headers.get("content-type")).toBe("application/json");
    expect((await result.response.json()).choices).toEqual(completion().choices);
    expect(speed()).toBe(50);
    expect(speed(SPEED_MODE.STREAM)).toBeNull();
    expect(ctx.trackDone).toHaveBeenCalledTimes(1);
    expect(ctx.onRequestSuccess).toHaveBeenCalledTimes(1);
    expect(saveRequestUsage).toHaveBeenCalledTimes(1);
  });

  it.each([FORMATS.OPENAI_RESPONSES, FORMATS.OPENAI])("observes the Responses usage branch projected to %s", async (sourceFormat) => {
    const document = { id: "resp-speed", object: "response", status: "completed", model: "speed-model",
      output: [{ id: "msg-speed", type: "message", role: "assistant", status: "completed", content: [{ type: "output_text", text: "A measured answer", annotations: [] }] }],
      usage: { input_tokens: 10, output_tokens: 100, total_tokens: 110 } };
    const result = await handleForcedSSEToJson(context({ sourceFormat, targetFormat: FORMATS.OPENAI_RESPONSES,
      providerResponse: eventResponse(`event: response.completed\ndata: ${JSON.stringify({ type: "response.completed", response: document })}\n\n`) }));
    expect(result.success).toBe(true);
    expect(result.response.status).toBe(200);
    const body = await result.response.json();
    expect(sourceFormat === FORMATS.OPENAI ? body.choices[0].message.content : body.output[0].content[0].text).toBe("A measured answer");
    expect(speed()).toBe(50);
    expect(speed(SPEED_MODE.STREAM)).toBeNull();
  });

  it("keeps JSON converted to client SSE out of both speed buckets", async () => {
    const ctx = context({ streamToClient: true, providerResponse: jsonResponse(completion()) });
    const result = await handleNonStreamingResponse(ctx);
    expect(result.success).toBe(true);
    expect(result.response.headers.get("content-type")).toBe("text/event-stream");
    const raw = await result.response.text();
    expect(raw).toContain("A measured answer");
    expect(raw).toContain('"finish_reason":"stop"');
    expect(raw).toContain("[DONE]");
    expect(speed()).toBeNull();
    expect(speed(SPEED_MODE.STREAM)).toBeNull();
    expect(ctx.trackDone).toHaveBeenCalledTimes(1);
    expect(saveRequestUsage).toHaveBeenCalledTimes(1);
  });

  it("uses actual first-token timing from the stream transform and changes ranking", async () => {
    const ctx = context({ stream: true });
    const callbacks = buildOnStreamComplete(ctx);
    const { stream } = buildTransformStream({ ...ctx, onStreamComplete: callbacks.onStreamComplete });
    const writer = stream.writable.getWriter();
    const reader = stream.readable.getReader();
    const received = [];
    const drain = (async () => { for (;;) { const next = await reader.read(); if (next.done) break; received.push(new TextDecoder().decode(next.value)); } })();
    vi.setSystemTime(start + 1000);
    await writer.write(new TextEncoder().encode('data: {"choices":[{"index":0,"delta":{"role":"assistant","content":"A measured answer"},"finish_reason":null}]}\n\n'));
    vi.setSystemTime(start + 2000);
    await writer.write(new TextEncoder().encode('data: {"choices":[{"index":0,"delta":{},"finish_reason":"stop"}],"usage":{"prompt_tokens":10,"completion_tokens":100,"total_tokens":110}}\n\ndata: [DONE]\n\n'));
    await writer.close();
    await drain;
    expect(received.join("")).toContain("A measured answer");
    expect(speed(SPEED_MODE.STREAM)).toBe(100);
    expect(speed()).toBeNull();
    // A repeated callback with a different token count must not smooth a second sample.
    callbacks.onStreamComplete({ content: "Duplicate" }, { completion_tokens: 500 }, start + 1000, { providerResponse: completion() });
    expect(speed(SPEED_MODE.STREAM)).toBe(100);
    expect(saveRequestUsage).toHaveBeenCalledTimes(1);
    const slow = buildOnStreamComplete(context({ model: "slow", stream: true }));
    slow.onStreamComplete({ content: "Slow answer" }, { completion_tokens: 20 }, start + 1000, { providerResponse: completion() });
    const rows = await rankModelsBySpeed(["openai/slow", "openai/speed-model"], (name) => ({ provider: "openai", model: name.slice(7) }), SPEED_MODE.STREAM);
    expect(rows.map((row) => row.model)).toEqual(["openai/speed-model", "openai/slow"]);
  });

  it.each(["error", "cancelled", "truncated", "refused", "estimated", "unknown", "short", "fast", "no-ttft", "empty", "no-terminal", "refusal-text", "token-limit-terminal", "string-tokens"])("does not observe %s stream callbacks", (kind) => {
    const callbacks = buildOnStreamComplete(context({ stream: true }));
    const content = { content: "A measured answer" };
    let usage = { completion_tokens: 100 };
    let ttft = start + 1000;
    const summary = { providerResponse: completion() };
    if (kind === "error") content.upstreamError = { message: "Provider failed" };
    if (kind === "truncated") summary.providerResponse.choices[0].finish_reason = "length";
    if (kind === "refused") summary.providerResponse = { stop_reason: "refusal" };
    if (kind === "estimated") usage.estimated = true;
    if (kind === "unknown") usage = null;
    if (kind === "short") usage.completion_tokens = 19;
    if (kind === "fast") ttft = start + 1900;
    if (kind === "no-ttft") ttft = null;
    if (kind === "empty") content.content = "";
    if (kind === "no-terminal") summary.providerResponse.choices[0].finish_reason = null;
    if (kind === "refusal-text") summary.providerResponse.choices[0].message.refusal = "Declined";
    if (kind === "token-limit-terminal") summary.hasTokenLimitTerminal = true;
    if (kind === "string-tokens") usage.completion_tokens = "100";
    if (kind === "cancelled") callbacks.onStreamAbandoned("client_disconnected");
    callbacks.onStreamComplete(content, usage, ttft, summary);
    expect(speed(SPEED_MODE.STREAM)).toBeNull();
    expect(speed()).toBeNull();
    expect(saveRequestUsage).toHaveBeenCalledTimes(["cancelled", "unknown"].includes(kind) ? 0 : 1);
  });

  it("keeps successful callback accounting when observation metadata is malformed", () => {
    const callbacks = buildOnStreamComplete(context({ stream: true }));
    expect(() => callbacks.onStreamComplete({ content: "A measured answer" }, { completion_tokens: 100 }, start + 1000,
      { providerResponse: { choices: { length: 1 } } })).not.toThrow();
    expect(speed(SPEED_MODE.STREAM)).toBeNull();
    expect(saveRequestDetail.mock.calls.at(-1)[0].status).toBe("success");
    expect(saveRequestUsage).toHaveBeenCalledTimes(1);
  });

  it("does not use provider stream flags when the explicit JSON client choice is absent", async () => {
    const result = await handleNonStreamingResponse(context({ streamToClient: undefined, stream: false, providerResponse: jsonResponse(completion()) }));
    expect(result.success).toBe(true);
    expect((await result.response.json()).choices).toEqual(completion().choices);
    expect(speed()).toBeNull();
  });

  it("does not treat truncated SSE EOF as a successful timing sample", async () => {
    const result = await handleForcedSSEToJson(context({ providerResponse: eventResponse('data: {"choices":[{"index":0,"delta":{"content":"Partial answer"}}],"usage":{"prompt_tokens":10,"completion_tokens":100}}\n\n') }));
    expect(speed()).toBeNull();
    await result.response.text();
  });

  it.each(["json", "sse"])("excludes unsuccessful or unmeasured %s responses", async (transport) => {
    for (const kind of ["error", "truncated", "refused", "estimated", "unknown", "short", "fast", "empty", "cancelled"]) {
      resetModelSpeeds();
      vi.setSystemTime(start + (kind === "fast" ? 200 : 2000));
      const value = completion();
      if (kind === "error") value.error = { message: "Provider failed", type: "server_error" };
      if (kind === "truncated") value.choices[0].finish_reason = "length";
      if (kind === "refused") value.choices[0].finish_reason = "content_filter";
      if (kind === "estimated") value.usage.estimated = true;
      if (kind === "unknown") delete value.usage;
      if (kind === "short") value.usage.completion_tokens = 19;
      if (kind === "empty") value.choices[0].message.content = "";
      const ctx = context({ signal: kind === "cancelled" ? AbortSignal.abort() : null,
        providerResponse: transport === "json" ? jsonResponse(value) : eventResponse(chatSse(value)) });
      try {
        const result = await (transport === "json" ? handleNonStreamingResponse(ctx) : handleForcedSSEToJson(ctx));
        await result.response.text();
      } catch (error) {
        expect(kind).toBe("cancelled");
        expect(error.name).toBe("AbortError");
      }
      expect(speed(), kind).toBeNull();
      expect(speed(SPEED_MODE.STREAM), kind).toBeNull();
      expect(ctx.trackDone, kind).toHaveBeenCalledTimes(1);
    }
  });
});
