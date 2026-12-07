import { describe, expect, it, vi } from "vitest";
import "../translator/registerAll.js";
import { FORMATS } from "../../open-sse/translator/formats.js";
import { GEMINI_FINISH, ROLE } from "../../open-sse/translator/schema/index.js";
import { handleStreamingResponse } from "../../open-sse/handlers/chatCore/streamingHandler.js";
import { createStreamController } from "../../open-sse/utils/streamHandler.js";
import { chatCoreRuntime } from "../../src/sse/services/chatCoreRuntime.js";
vi.mock("@/lib/usageDb.js", () => ({ appendRequestLog: vi.fn(async () => {}), trackPendingRequest: vi.fn(), saveRequestDetail: vi.fn(async () => {}), saveRequestUsage: vi.fn(async () => {}) }));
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

it("the real HTTP bridge completes a received terminal on cancellation without abandonment", async () => {
  const onStreamComplete = vi.fn();
  const onStreamAbandoned = vi.fn();
  const upstream = new ReadableStream({ start(controller) { controller.enqueue(encode(frame())); } });
  const streamController = createStreamController({});
  const result = await handleStreamingResponse({
    providerResponse: new Response(upstream, { headers: { "content-type": "text/event-stream" } }),
    provider: "antigravity", model: "gemini-fixture", targetFormat: FORMATS.ANTIGRAVITY,
    sourceFormat: FORMATS.OPENAI, body: { messages: [] }, stream: true,
    requestStartTime: Date.now(), streamController, onStreamComplete, onStreamAbandoned,
    runtime: chatCoreRuntime,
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
    expect(onStreamComplete.mock.calls[0][1]).toMatchObject({ total_tokens: 5 });
    expect(onStreamAbandoned).not.toHaveBeenCalled();
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); streamController.abort("fixture cleanup"); }
});
