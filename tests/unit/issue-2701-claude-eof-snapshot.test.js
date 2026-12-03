import "../translator/registerAll.js";
import { describe, expect, it, vi } from "vitest";
import { FORMATS } from "../../open-sse/translator/formats.js";
import { createSSETransformStreamWithLogger } from "../../open-sse/utils/stream.js";
import { chatCoreRuntime } from "../../src/sse/services/chatCoreRuntime.js";

// Map the old positional test-call arguments (index -> name per the former
// signature) onto the factory's options object; unset ones keep their defaults.
const POSITIONAL_FIELDS = {
  13: ["provider", "reqLogger", "toolNameMap", "model", "connectionId", "body", "onStreamComplete", "apiKey", "targetFormat", "onCoherentTerminal", "providerBody", "claudeCloaked", "credentials"],
  16: ["targetFormat", "sourceFormat", "provider", "reqLogger", "toolNameMap", "model", "connectionId", "body", "onStreamComplete", "apiKey", "claudeClassifierCompat", "onCoherentTerminal", "providerBody", "credentials", "claudeCloaked", "nativeGemini"]
};
const withRuntime = (factory, position) => (...args) =>
  factory({ ...Object.fromEntries(POSITIONAL_FIELDS[position].map((name, index) => [name, args[index]])), runtime: chatCoreRuntime });
const translateStream = withRuntime(createSSETransformStreamWithLogger, 16);

vi.mock("@/lib/usageDb.js", () => ({
  appendRequestLog: vi.fn(() => Promise.resolve()), trackPendingRequest: vi.fn(),
}));
const delta = (text) => `data: ${JSON.stringify({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text } })}`;
async function run({ ending = "", bytewise = false, text = "world", usage = false, tail, beforeTail = "" } = {}) {
  const onStreamComplete = vi.fn();
  const input = (usage ? 'data: {"type":"message_start","message":{"id":"msg_fixture","usage":{"input_tokens":80,"output_tokens":0}}}\n\ndata: {"type":"message_delta","delta":{},"usage":{"output_tokens":9}}\n\n' : "") +
    `${delta("Hello ")}\n\n${beforeTail}${tail ?? delta(text)}${ending}`;
  const stream = translateStream(
    FORMATS.CLAUDE, FORMATS.OPENAI, null, null, null,
    "fixture-model", null, null, onStreamComplete,
  );
  const bytes = new TextEncoder().encode(input);
  const source = new ReadableStream({ start(controller) {
    if (bytewise) for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
    else controller.enqueue(bytes);
    controller.close();
  } });
  const wire = await new Response(source.pipeThrough(stream)).text();
  const chunks = wire.split("\n").filter((line) => line.startsWith("data: ") && line !== "data: [DONE]")
    .map((line) => JSON.parse(line.slice(6)));
  expect(onStreamComplete).toHaveBeenCalledTimes(1);
  expect(wire.match(/data: \[DONE\]/g) ?? []).toHaveLength(1);
  return { wire, chunks, snapshot: onStreamComplete.mock.calls[0][0], usage: onStreamComplete.mock.calls[0][1] };
}

describe("issue #2701 Claude EOF call-log text", () => {
  for (const ending of ["\n\n", "\n", "", "\r\n"]) {
    for (const bytewise of [false, true]) {
      it(`counts visible text once at ${JSON.stringify(ending)}, bytewise=${bytewise}`, async () => {
        const result = await run({ ending, bytewise });
        expect(result.chunks.map((chunk) => chunk.choices?.[0]?.delta?.content ?? "").join("")).toBe("Hello world");
        expect(result.snapshot.content).toBe("Hello world");
        expect(result.usage.completion_tokens).toBe(2);
        expect(result.chunks.filter((chunk) => chunk.choices?.[0]?.finish_reason === "stop")).toHaveLength(0);
      });
    }
  }
  it.each(["", "\n", "\n\n"])("emits one provider-backed completion at %j", async (ending) => {
    const result = await run({ ending, beforeTail: `${delta("world")}\n\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn"}}\n\n`,
      tail: 'data: {"type":"message_stop"}' });
    expect(result.snapshot.content).toBe("Hello world");
    expect(result.chunks.map((chunk) => chunk.choices?.[0]?.delta?.content ?? "").join("")).toBe("Hello world");
    expect(result.chunks.filter((chunk) => chunk.choices?.[0]?.finish_reason === "stop")).toHaveLength(1);
    expect(result.usage.completion_tokens).toBe(2);
  });
  it("retains an authoritative usage receipt at EOF", async () => {
    const result = await run({ usage: true, beforeTail: `${delta("world")}\n\n`,
      tail: 'data: {"type":"message_delta","delta":{},"usage":{"output_tokens":12}}' });
    expect(result.snapshot.content).toBe("Hello world");
    expect(result.usage).toMatchObject({ prompt_tokens: 80, completion_tokens: 12, total_tokens: 92 });
  });
  it("estimates the complete unterminated answer", async () => {
    expect((await run()).usage.completion_tokens).toBe(2);
  });
  it("ignores partial invalid JSON at EOF", async () => {
    const result = await run({ tail: 'data: {"type":"content_block_delta","delta":{' });
    expect(result.snapshot.content).toBe("Hello ");
    expect(result.chunks.map((chunk) => chunk.choices?.[0]?.delta?.content ?? "").join("")).toBe("Hello ");
    expect(result.usage.completion_tokens).toBe(1);
    expect(result.chunks.some((chunk) => chunk.choices?.[0]?.finish_reason === "stop")).toBe(false);
  });
  it("preserves split UTF-8 text and uses the full fallback length", async () => {
    const result = await run({ text: "世界🌍", bytewise: true });
    expect(result.chunks.map((chunk) => chunk.choices?.[0]?.delta?.content ?? "").join("")).toBe("Hello 世界🌍");
    expect(result.snapshot.content).toBe("Hello 世界🌍");
    expect(result.usage.completion_tokens).toBe(2);
  });
  it.each(["", "\n\n"])("keeps actual provider usage authoritative at %j", async (ending) => {
    const result = await run({ ending, usage: true });
    expect(result.snapshot.content).toBe("Hello world");
    expect(result.usage).toMatchObject({ prompt_tokens: 80, completion_tokens: 9, total_tokens: 89 });
  });
  it("forwards an EOF error without adding text or successful completion", async () => {
    const result = await run({ tail: 'data: {"type":"error","error":{"type":"overloaded_error","message":"fixture failure"}}' });
    expect(result.snapshot.content).toBe("Hello ");
    expect(result.wire).toContain("fixture failure");
    expect(result.chunks.some((chunk) => chunk.choices?.[0]?.finish_reason === "stop")).toBe(false);
  });
});
