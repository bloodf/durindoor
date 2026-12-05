/**
 * #2302 production boundary: createSSEStream (open-sse/utils/stream.js) owns no
 * copy of the Claude usage or inline-thinking routines any more. It creates one
 * claudeUsageProjection and one inlineThinkingProjection per stream and wires
 * their routines into the passthrough/translate stages. These tests drive the
 * real exported stream factories end to end; the stage modules are wrapped with
 * spies that delegate to the real implementations, so each assertion observes
 * the wired production seam, and synthetic faults exercise failure/cleanup.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import "../translator/registerAll.js";

const seam = vi.hoisted(() => ({
  claude: [],
  inline: [],
  failClaudeFactory: null,
  failInlineFactory: null,
  failInlineFlush: null
}));

vi.mock("../../open-sse/utils/streamStages/claudeUsageProjection.js", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    createClaudeUsageProjection: vi.fn((ports) => {
      if (seam.failClaudeFactory) throw seam.failClaudeFactory;
      const real = actual.createClaudeUsageProjection(ports);
      const instance = {
        ports,
        real,
        accumulateClaudeText: vi.fn(real.accumulateClaudeText),
        recordReceipt: vi.fn(real.recordReceipt),
        projectClaudeOutput: vi.fn(real.projectClaudeOutput),
        getReceipt: real.getReceipt
      };
      seam.claude.push(instance);
      return instance;
    })
  };
});

vi.mock("../../open-sse/utils/streamStages/inlineThinkingProjection.js", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    createInlineThinkingProjection: vi.fn((ports) => {
      if (seam.failInlineFactory) throw seam.failInlineFactory;
      const real = actual.createInlineThinkingProjection(ports);
      const instance = {
        ports,
        real,
        inlineThinkingStates: real.inlineThinkingStates,
        getInlineThinkingState: vi.fn(real.getInlineThinkingState),
        appendInlineThinkingReasoning: vi.fn(real.appendInlineThinkingReasoning),
        trackInlineThinkingReasoning: vi.fn(real.trackInlineThinkingReasoning),
        normalizeNativeReasoningAfterInline: vi.fn(real.normalizeNativeReasoningAfterInline),
        flushInlineThinkingStates: vi.fn(() => {
          if (seam.failInlineFlush) throw seam.failInlineFlush;
          return real.flushInlineThinkingStates();
        })
      };
      seam.inline.push(instance);
      return instance;
    })
  };
});

const { FORMATS } = await import("../../open-sse/translator/formats.js");
const { createClaudeUsageProjection } = await import("../../open-sse/utils/streamStages/claudeUsageProjection.js");
const { createInlineThinkingProjection } = await import("../../open-sse/utils/streamStages/inlineThinkingProjection.js");
const {
  createSSEStream,
  createPassthroughStreamWithLogger,
  createSSETransformStreamWithLogger
} = await import("../../open-sse/utils/stream.js");

const encoder = new TextEncoder();
const runtime = { appendRequestLog: vi.fn(async () => {}) };

afterEach(() => {
  seam.claude.length = 0;
  seam.inline.length = 0;
  seam.failClaudeFactory = null;
  seam.failInlineFactory = null;
  seam.failInlineFlush = null;
  createClaudeUsageProjection.mockClear();
  createInlineThinkingProjection.mockClear();
  runtime.appendRequestLog.mockClear();
  vi.restoreAllMocks();
});

function sourceOf(text) {
  return new ReadableStream({ start(c) { c.enqueue(encoder.encode(text)); c.close(); } });
}

async function drain(stream) {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let text = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}

const dataObjects = (sse) => sse.split("\n")
  .filter((line) => line.startsWith("data:") && line.slice(5).trim() !== "[DONE]")
  .map((line) => JSON.parse(line.slice(5).trim()));

const choiceText = (objects, index, field) => objects
  .flatMap((object) => object.choices || [])
  .filter((choice) => choice.index === index)
  .map((choice) => choice.delta?.[field] || "")
  .join("");

const openaiChunk = (choices, id = "chunk-1") =>
  ({ id, object: "chat.completion.chunk", created: 7, model: "MiniMax-M3", choices });

function minimaxPassthrough(onStreamComplete = null, model = "MiniMax-M3", provider = "minimax") {
  return createPassthroughStreamWithLogger({
    provider,
    model,
    body: { model, messages: [{ role: "user", content: "hi" }], n: 2 },
    onStreamComplete,
    targetFormat: FORMATS.OPENAI,
    runtime
  });
}

function claudeEvents({ start = 1, delta = 4, text = "OK" } = {}) {
  const startUsage = { input_tokens: 40, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, output_tokens: start };
  const events = [
    { type: "message_start", message: { id: "msg_1", model: "claude-x", role: "assistant", content: [], usage: startUsage } },
    { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
    { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } },
    { type: "content_block_stop", index: 0 },
    {
      type: "message_delta",
      delta: { stop_reason: "end_turn", stop_sequence: null },
      ...(delta === null ? {} : { usage: { output_tokens: delta } })
    },
    { type: "message_stop" }
  ];
  return events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join("");
}

function claudeTranslate(onStreamComplete) {
  return createSSETransformStreamWithLogger({
    targetFormat: FORMATS.CLAUDE,
    sourceFormat: FORMATS.OPENAI,
    provider: "claude",
    model: "claude-x",
    onStreamComplete,
    runtime
  });
}

describe("stream.js creates exactly one projection of each kind per stream", () => {
  it("wires live ports, the extractor gate and the model into the stage modules", () => {
    minimaxPassthrough();
    expect(createClaudeUsageProjection).toHaveBeenCalledTimes(1);
    expect(createInlineThinkingProjection).toHaveBeenCalledTimes(1);
    const inlinePorts = createInlineThinkingProjection.mock.calls[0][0];
    expect(inlinePorts.extractInlineThinking).toBe(true);
    expect(inlinePorts.model).toBe("MiniMax-M3");
    for (const name of ["getChunkMeta", "addContentLength", "appendContent", "appendThinking"]) {
      expect(typeof inlinePorts[name]).toBe("function");
    }
    // The stream exposes no meta before an upstream chunk has been seen.
    expect(inlinePorts.getChunkMeta()).toBe(null);
    const claudePorts = createClaudeUsageProjection.mock.calls[0][0];
    expect(claudePorts.getOutputChars()).toBe(0);
  });

  it("disables inline extraction outside the provider quirk and forwards <think> bytes unchanged", async () => {
    const out = await drain(sourceOf(
      `data: ${JSON.stringify(openaiChunk([{ index: 0, delta: { content: "<think>raw</think>x" }, finish_reason: null }]))}\n\n`
    ).pipeThrough(minimaxPassthrough(null, "gpt-x", "openai")));
    expect(createInlineThinkingProjection.mock.calls[0][0].extractInlineThinking).toBe(false);
    expect(choiceText(dataObjects(out), 0, "content")).toBe("<think>raw</think>x");
    expect(seam.inline[0].getInlineThinkingState).not.toHaveBeenCalled();
    expect(seam.inline[0].real.flushInlineThinkingStates()).toBe("");
  });

  it("gives concurrent streams isolated per-choice state", async () => {
    const a = minimaxPassthrough();
    const b = minimaxPassthrough();
    expect(seam.inline).toHaveLength(2);
    expect(seam.inline[0].inlineThinkingStates).not.toBe(seam.inline[1].inlineThinkingStates);
    const outA = drain(sourceOf(
      `data: ${JSON.stringify(openaiChunk([{ index: 0, delta: { content: "<think>only-a</think>a<" }, finish_reason: null }]))}\n\n`
    ).pipeThrough(a));
    const outB = drain(sourceOf(
      `data: ${JSON.stringify(openaiChunk([{ index: 0, delta: { content: "plain-b" }, finish_reason: null }]))}\n\n`
    ).pipeThrough(b));
    const [textA, textB] = await Promise.all([outA, outB]);
    expect(choiceText(dataObjects(textA), 0, "reasoning_content")).toBe("only-a");
    expect(choiceText(dataObjects(textB), 0, "reasoning_content")).toBe("");
    expect(choiceText(dataObjects(textB), 0, "content")).toBe("plain-b");
  });
});

describe("inline thinking projection in the passthrough pipeline", () => {
  it("keeps per-choice state, native precedence, EOF flush and byte accounting", async () => {
    const onStreamComplete = vi.fn();
    const transform = minimaxPassthrough(onStreamComplete);
    const frames = [
      openaiChunk([
        // A closed think block followed by a possible tag prefix stays held.
        { index: 0, delta: { content: "<think>alpha</think>ans<" }, finish_reason: null },
        { index: 1, delta: { content: "<think>beta</think>answer-1" }, finish_reason: null }
      ], "chunk-meta"),
      openaiChunk([{ index: 1, delta: { reasoning_content: "native-1" }, finish_reason: null }], "chunk-2")
    ];
    // No [DONE] and no finish: choice 0 still holds its transaction at EOF.
    const out = await drain(sourceOf(frames.map((f) => `data: ${JSON.stringify(f)}\n\n`).join(""))
      .pipeThrough(transform));
    const objects = dataObjects(out);
    const inline = seam.inline[0];

    // Choice 1: inline reasoning, then native reasoning separated on a new line.
    expect(choiceText(objects, 1, "content")).toBe("answer-1");
    expect(choiceText(objects, 1, "reasoning_content")).toBe("beta\nnative-1");
    expect(inline.normalizeNativeReasoningAfterInline).toHaveBeenCalled();

    // Choice 0: held reasoning is released only by the EOF flush chunk, whose
    // metadata is read live from the latest upstream chunk (not snapshotted).
    expect(inline.flushInlineThinkingStates).toHaveBeenCalledTimes(1);
    const flushChunk = objects.find((o) => o.choices?.some((c) => c.index === 0 && c.delta?.content === "ans<"));
    expect(flushChunk.id).toBe("chunk-2");
    expect(flushChunk.model).toBe("MiniMax-M3");
    expect(flushChunk.choices.map((c) => c.index)).toContain(0);
    expect(choiceText(objects, 0, "reasoning_content")).toBe("alpha");
    expect(choiceText(objects, 0, "content")).toBe("ans<");

    // The unfinished upstream is still reported after the flushed output.
    expect(objects.at(-1).error.code).toBe("incomplete_upstream_stream");
    expect(objects.indexOf(flushChunk)).toBeLessThan(objects.length - 1);

    // Cleanup: the shared map is emptied by the flush.
    expect(inline.inlineThinkingStates.size).toBe(0);

    // Saved text and the content-length estimate include the flushed bytes.
    expect(onStreamComplete).toHaveBeenCalledTimes(1);
    const [completion, usage] = onStreamComplete.mock.calls[0];
    // The EOF flush appends through the content/thinking ports last. (Live
    // multi-choice saved text is recorded by recordCompletionData and is
    // unchanged by this boundary; only the flushed tail is asserted here.)
    expect(completion.content.endsWith("ans<")).toBe(true);
    expect(completion.thinking.endsWith("alpha")).toBe(true);
    expect(completion.thinking).toContain("native-1");
    const snapshot = transform.getStreamSnapshot();
    expect(snapshot.content).toBe(completion.content);
    expect(snapshot.thinking).toBe(completion.thinking);
    expect(usage?.completion_tokens).toBeGreaterThan(0);
  });

  it("flushes pending inline state before [DONE] and never twice", async () => {
    const out = await drain(sourceOf(
      `data: ${JSON.stringify(openaiChunk([{ index: 0, delta: { content: "<think>tail</think>x<" }, finish_reason: null }]))}\n\n` +
      "data: [DONE]\n\n"
    ).pipeThrough(minimaxPassthrough()));
    const doneAt = out.indexOf("data: [DONE]");
    expect(doneAt).toBeGreaterThan(-1);
    expect(out.indexOf("tail")).toBeLessThan(doneAt);
    expect(out.match(/data: \[DONE\]/g)).toHaveLength(1);
    expect(choiceText(dataObjects(out), 0, "reasoning_content")).toBe("tail");
    expect(seam.inline[0].inlineThinkingStates.size).toBe(0);
  });

  it("contains an EOF flush fault for OpenAI passthrough and still closes the stream", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    seam.failInlineFlush = new Error("synthetic flush fault");
    const out = await drain(sourceOf(
      `data: ${JSON.stringify(openaiChunk([{ index: 0, delta: { content: "<think>held</think>x<" }, finish_reason: null }]))}\n\n`
    ).pipeThrough(minimaxPassthrough()));
    expect(seam.inline[0].flushInlineThinkingStates).toHaveBeenCalledTimes(1);
    expect(out).not.toContain("held");
    expect(log).toHaveBeenCalledWith("Error in flush:", seam.failInlineFlush);
  });

  it("propagates a projection construction fault instead of returning a half-wired stream", () => {
    seam.failInlineFactory = new TypeError("synthetic inline factory fault");
    expect(() => minimaxPassthrough()).toThrow(seam.failInlineFactory);
    seam.failInlineFactory = null;
    seam.failClaudeFactory = new TypeError("synthetic claude factory fault");
    expect(() => createSSEStream({ mode: "passthrough", targetFormat: FORMATS.OPENAI, runtime }))
      .toThrow(seam.failClaudeFactory);
    expect(seam.inline).toHaveLength(0);
  });
});

describe("Claude usage projection in the translate pipeline", () => {
  it("records the provider receipt and projects its output into the final usage", async () => {
    const onStreamComplete = vi.fn();
    const transform = claudeTranslate(onStreamComplete);
    const out = await drain(sourceOf(claudeEvents({ start: 1, delta: 4 })).pipeThrough(transform));
    const projection = seam.claude[0];

    expect(projection.recordReceipt).toHaveBeenCalled();
    expect(projection.accumulateClaudeText).toHaveBeenCalled();
    expect(projection.getReceipt().completion_tokens).toBe(4);
    expect(projection.projectClaudeOutput.mock.calls.some(([, final]) => final === true)).toBe(true);

    expect(onStreamComplete).toHaveBeenCalledTimes(1);
    const [completion, usage] = onStreamComplete.mock.calls[0];
    expect(completion.content).toBe("OK");
    expect(usage.completion_tokens).toBe(4);
    expect(usage.prompt_tokens).toBe(40);
    expect(choiceText(dataObjects(out), 0, "content")).toBe("OK");
    expect(transform.getStreamSnapshot().usage.completion_tokens).toBe(4);
  });

  it("resolves a provisional message_start count from live output chars at finalization", async () => {
    const onStreamComplete = vi.fn();
    const text = "x".repeat(40);
    await drain(sourceOf(claudeEvents({ start: 1, delta: null, text })).pipeThrough(claudeTranslate(onStreamComplete)));
    const projection = seam.claude[0];
    expect(projection.ports.getOutputChars()).toBe(text.length);
    const [, usage] = onStreamComplete.mock.calls[0];
    expect(usage.completion_tokens).toBeGreaterThan(1);
    expect(usage.completion_tokens).toBe(projection.getReceipt().completion_tokens);
    // Finalization is idempotent: projecting again yields the same output count.
    expect(projection.real.projectClaudeOutput({ prompt_tokens: 40 }, true).completion_tokens)
      .toBe(usage.completion_tokens);
  });

  it("does not record a translated receipt for Claude passthrough", async () => {
    const onStreamComplete = vi.fn();
    await drain(sourceOf(claudeEvents({ start: 1, delta: 4 })).pipeThrough(createPassthroughStreamWithLogger({
      provider: "claude", model: "claude-x", targetFormat: FORMATS.CLAUDE, onStreamComplete, runtime
    })));
    expect(seam.claude[0].recordReceipt).not.toHaveBeenCalled();
    expect(seam.claude[0].getReceipt()).toBe(null);
    expect(onStreamComplete.mock.calls[0][1].completion_tokens).toBe(4);
  });
});
