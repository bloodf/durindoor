import { describe, expect, it, vi } from "vitest";
import "../translator/registerAll.js";
import { FORMATS } from "../../open-sse/translator/formats.js";
import { GEMINI_FINISH, ROLE } from "../../open-sse/translator/schema/index.js";
import { buildOnStreamComplete, handleStreamingResponse } from "../../open-sse/handlers/chatCore/streamingHandler.js";
import { createStreamController } from "../../open-sse/utils/streamHandler.js";
import { chatCoreRuntime } from "../../src/sse/services/chatCoreRuntime.js";
vi.mock("@/lib/usageDb.js", () => ({ appendRequestLog: vi.fn(async () => {}), trackPendingRequest: vi.fn(), saveRequestDetail: vi.fn(async () => {}), saveRequestUsage: vi.fn(async () => {}) }));
import { saveUsageStats } from "../../open-sse/handlers/chatCore/requestDetail.js";
import { createSSEStream } from "../../open-sse/utils/stream.js";

const frame = (usage = 5, terminal = true) => ({ response: {
  candidates: [{ content: { role: ROLE.MODEL, parts: terminal ? [{ text: "answer" }] : [] }, ...(terminal ? { finishReason: GEMINI_FINISH.STOP } : {}) }],
  usageMetadata: { promptTokenCount: 3, candidatesTokenCount: usage - 3, totalTokenCount: usage },
} });
const encode = value => new TextEncoder().encode(`data: ${JSON.stringify(value)}\n\n`);
const runtime = () => ({ appendRequestLog: vi.fn(async () => {}) });

async function replay(provider, trailing, suffix = "\n\n") {
  const onStreamComplete = vi.fn();
  const first = frame();
  const text = `data: ${JSON.stringify(first)}\n\ndata: ${JSON.stringify(trailing)}${suffix}`;
  const transform = createSSEStream({ targetFormat: FORMATS.ANTIGRAVITY, sourceFormat: FORMATS.OPENAI,
    provider, runtime: runtime(), onStreamComplete });
  const output = await new Response(new Response(text).body.pipeThrough(transform)).text();
  return { output, onStreamComplete, transform };
}

describe("Antigravity completion uses the last observed provider receipt", () => {
  it.each(["antigravity", "agy"])("commits updated repeated-terminal usage once (%s)", async provider => {
    const trailing = frame(12); trailing.response.candidates[0].content.parts = [];
    const { onStreamComplete, transform } = await replay(provider, trailing);
    expect(onStreamComplete).toHaveBeenCalledTimes(1);
    expect(onStreamComplete.mock.calls[0][1]).toMatchObject({ prompt_tokens: 3, completion_tokens: 9, total_tokens: 12 });
    transform.finalizeReceivedTerminal();
    expect(onStreamComplete).toHaveBeenCalledTimes(1);
  });
  it.each(["\n\n", ""])("includes a metadata-only trailer (suffix %j)", async suffix => {
    const trailing = frame(12); delete trailing.response.candidates;
    const { onStreamComplete } = await replay("antigravity", trailing, suffix);
    expect(onStreamComplete).toHaveBeenCalledTimes(1);
    expect(onStreamComplete.mock.calls[0][1]).toMatchObject({ total_tokens: 12 });
  });
  it("waits for drain completion but can finalize once on client disconnect", async () => {
    const onStreamComplete = vi.fn();
    const source = new ReadableStream({ start(controller) { controller.enqueue(encode(frame())); } });
    const transform = createSSEStream({ targetFormat: FORMATS.ANTIGRAVITY, sourceFormat: FORMATS.OPENAI,
      provider: "antigravity", runtime: runtime(), onStreamComplete });
    const reader = source.pipeThrough(transform).getReader();
    try {
      let wire = "";
      while (!wire.includes('"finish_reason":"stop"')) {
        const { value, done } = await reader.read();
        expect(done).toBe(false); wire += new TextDecoder().decode(value);
      }
      expect(onStreamComplete).not.toHaveBeenCalled();
      expect(transform.finalizeReceivedTerminal()).toBe(true);
      expect(transform.finalizeReceivedTerminal()).toBe(true);
      expect(onStreamComplete).toHaveBeenCalledTimes(1);
      expect(onStreamComplete.mock.calls[0][1]).toMatchObject({ total_tokens: 5 });
    } finally { await reader.cancel(); reader.releaseLock(); }
  });
  it("does not upgrade an incomplete turn to completion", async () => {
    const onStreamComplete = vi.fn();
    const source = new ReadableStream({ start(controller) { controller.enqueue(encode(frame(5, false))); } });
    const transform = createSSEStream({ targetFormat: FORMATS.ANTIGRAVITY, sourceFormat: FORMATS.OPENAI,
      provider: "antigravity", runtime: runtime(), onStreamComplete });
    const reader = source.pipeThrough(transform).getReader();
    try {
      await reader.read();
      expect(transform.finalizeReceivedTerminal()).toBe(false);
      expect(onStreamComplete).not.toHaveBeenCalled();
    } finally { await reader.cancel(); reader.releaseLock(); }
  });
});

it.each(["terminal", "metadata", "repeated", "done", "throw"])("the real HTTP bridge completes after %s and cancellation without abandonment", async kind => {
  const onStreamComplete = vi.fn();
  const onStreamAbandoned = vi.fn();
  if (kind === "throw") onStreamComplete.mockImplementation(() => { throw new Error("fixture persistence failure"); });
  const finishTimelineTrace = vi.fn();
  const bridgeRuntime = { ...chatCoreRuntime, finishTimelineTrace, recordTimelineEvent: vi.fn() };
  const trailing = frame(12);
  trailing.response.candidates[0].content.parts = [];
  if (kind === "metadata") delete trailing.response.candidates;
  const frames = [frame(), ...(kind === "terminal" ? [] : [trailing])];
  const bytes = new TextEncoder().encode(frames.map(value => `data: ${JSON.stringify(value)}\n\n`).join("") + (kind === "done" ? "data: [DONE]\n\n" : ""));
  const upstream = new ReadableStream({ start(controller) { controller.enqueue(bytes); } });
  const streamController = createStreamController({});
  const result = await handleStreamingResponse({
    providerResponse: new Response(upstream, { headers: { "content-type": "text/event-stream" } }),
    provider: "antigravity", model: "gemini-fixture", targetFormat: FORMATS.ANTIGRAVITY,
    sourceFormat: FORMATS.OPENAI, body: { messages: [] }, stream: true,
    requestStartTime: Date.now(), streamController, onStreamComplete, onStreamAbandoned,
    runtime: bridgeRuntime, traceId: "fixture-terminal-usage",
  });
  const reader = result.response.body.getReader();
  try {
    let wire = "";
    while (!wire.includes('"finish_reason":"stop"')) {
      const { value, done } = await reader.read();
      expect(done).toBe(false); wire += new TextDecoder().decode(value);
    }
    expect(onStreamComplete).not.toHaveBeenCalled();
    await reader.cancel();
    expect(onStreamComplete).toHaveBeenCalledTimes(1);
    expect(onStreamComplete.mock.calls[0][1]).toMatchObject({ total_tokens: kind === "terminal" ? 5 : 12 });
    if (kind === "throw") {
      expect(onStreamAbandoned).toHaveBeenCalledTimes(1);
      expect(onStreamAbandoned.mock.calls[0][1].usage).toMatchObject({ total_tokens: 12 });
    } else {
      expect(onStreamAbandoned).not.toHaveBeenCalled();
    }
    expect(finishTimelineTrace).toHaveBeenCalledWith("fixture-terminal-usage", { status: kind === "throw" ? "aborted" : "ok" });
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); streamController.abort("fixture cleanup"); }
});


it("a synchronous usage persistence failure does not escape completion or retry billing", () => {
  const saveRequestUsage = vi.fn(() => { throw new Error("fixture persistence failure"); });
  expect(() => saveUsageStats({ provider: "antigravity", model: "gemini-fixture", tokens: { prompt_tokens: 3, completion_tokens: 9, total_tokens: 12 }, silent: true, runtime: { ...chatCoreRuntime, saveRequestUsage } })).not.toThrow();
  expect(saveRequestUsage).toHaveBeenCalledTimes(1);
});


it.each(["detail", "usage", "logger"])("real completion callbacks isolate synchronous %s failure", async fault => {
  const saveRequestDetail = vi.fn(async () => {});
  if (fault === "detail") saveRequestDetail.mockImplementationOnce(async () => {}).mockImplementationOnce(() => { throw new Error("detail adapter failure"); });
  const saveRequestUsage = vi.fn(async () => {});
  if (fault === "usage") saveRequestUsage.mockImplementation(() => { throw new Error("usage adapter failure"); });
  const finishTimelineTrace = vi.fn();
  const bridgeRuntime = { ...chatCoreRuntime, saveRequestDetail, saveRequestUsage, finishTimelineTrace, recordTimelineEvent: vi.fn(), appendRequestLog: vi.fn(async () => {}) };
  const log = { line: vi.fn(() => { if (fault === "logger") throw new Error("logger failure"); }) };
  const onRequestSuccess = vi.fn();
  const requestStartTime = Date.now();
  const body = { messages: [] };
  const callbacks = buildOnStreamComplete({ provider: "antigravity", model: "gemini-fixture", requestStartTime, body, stream: true, log, runtime: bridgeRuntime, terminalProvenance: "upstream", onRequestSuccess });
  const onStreamComplete = vi.fn(callbacks.onStreamComplete);
  const onStreamAbandoned = vi.fn(callbacks.onStreamAbandoned);
  const trailing = frame(12); delete trailing.response.candidates;
  const bytes = new TextEncoder().encode([frame(), trailing].map(value => `data: ${JSON.stringify(value)}\n\n`).join(""));
  const upstream = new ReadableStream({ start(controller) { controller.enqueue(bytes); } });
  const streamController = createStreamController({});
  const result = await handleStreamingResponse({
    providerResponse: new Response(upstream, { headers: { "content-type": "text/event-stream" } }),
    provider: "antigravity", model: "gemini-fixture", targetFormat: FORMATS.ANTIGRAVITY,
    sourceFormat: FORMATS.OPENAI, body, stream: true, requestStartTime, streamController,
    ...callbacks, onStreamComplete, onStreamAbandoned, runtime: bridgeRuntime, traceId: "fixture-real-completion",
  });
  const reader = result.response.body.getReader();
  try {
    let wire = "";
    while (!wire.includes('"finish_reason":"stop"')) {
      const { value, done } = await reader.read();
      expect(done).toBe(false); wire += new TextDecoder().decode(value);
    }
    expect(onStreamComplete).not.toHaveBeenCalled();
    await reader.cancel();
    expect(onStreamComplete).toHaveBeenCalledTimes(1);
    expect(onStreamAbandoned).not.toHaveBeenCalled();
    expect(saveRequestDetail).toHaveBeenCalledTimes(2); // Placeholder plus one completion attempt.
    expect(saveRequestUsage).toHaveBeenCalledTimes(1);
    expect(saveRequestUsage.mock.calls[0][0].tokens).toMatchObject({ prompt_tokens: 3, completion_tokens: 9, total_tokens: 12 });
    expect(finishTimelineTrace).toHaveBeenCalledWith("fixture-real-completion", { status: "ok" });
    expect(onRequestSuccess).toHaveBeenCalledTimes(1);
    callbacks.onStreamComplete({ content: "duplicate" }, { total_tokens: 99 });
    callbacks.onStreamAbandoned("late duplicate");
    expect(saveRequestUsage).toHaveBeenCalledTimes(1);
    expect(saveRequestDetail).toHaveBeenCalledTimes(2);
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); streamController.abort("fixture cleanup"); }
});
