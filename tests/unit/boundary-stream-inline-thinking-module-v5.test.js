// Executes the real inline-thinking projection module with synthetic chunks
// and fake accounting ports. No stream, network, provider, or data dir is used.
import { describe, expect, it } from "vitest";

import { createInlineThinkingProjection } from "../../open-sse/utils/streamStages/inlineThinkingProjection.js";

function makeProjection(overrides = {}) {
  const effects = [];
  let chunkMeta = null;
  let totalContentLength = 0;
  const projection = createInlineThinkingProjection({
    extractInlineThinking: true,
    model: "synthetic-model",
    getChunkMeta: () => chunkMeta,
    addContentLength: (n) => {
      totalContentLength += n;
      effects.push(["length", n]);
    },
    appendContent: (text) => effects.push(["content", text]),
    appendThinking: (text) => effects.push(["thinking", text]),
    ...overrides
  });
  return {
    projection,
    effects,
    setChunkMeta: (value) => { chunkMeta = value; },
    total: () => totalContentLength
  };
}

// Mirrors how the passthrough stage feeds one content delta through a choice.
function feed(projection, choiceIndex, content) {
  const state = projection.getInlineThinkingState(choiceIndex);
  const out = state.extractor.process(content);
  let reasoning;
  if (out.reasoning) {
    reasoning = projection.appendInlineThinkingReasoning(state, undefined, out.reasoning);
  }
  projection.trackInlineThinkingReasoning(state, reasoning, reasoning ? "inline" : null);
  return { content: out.content, reasoning };
}

const parseFlush = (frame) => {
  expect(frame.startsWith("data: ")).toBe(true);
  expect(frame.endsWith("\n\n")).toBe(true);
  return JSON.parse(frame.slice(6, -2));
};

describe("createInlineThinkingProjection state ownership", () => {
  it("owns the injected map and returns one isolated state per choice", () => {
    const states = new Map();
    const { projection } = makeProjection({ states });
    expect(projection.inlineThinkingStates).toBe(states);

    const a = projection.getInlineThinkingState(0);
    const b = projection.getInlineThinkingState(1);
    expect(projection.getInlineThinkingState(0)).toBe(a);
    expect(a).not.toBe(b);
    expect(a.extractor).not.toBe(b.extractor);
    expect(a).toMatchObject({ bypass: false, reasoningSeen: false, reasoningEndsWithNewline: false, lastReasoningSource: null });
    expect([...states.keys()]).toEqual([0, 1]);

    // The passthrough stage deletes finished choices directly from the map.
    states.delete(0);
    expect(projection.getInlineThinkingState(0)).not.toBe(a);
  });

  it("creates its own map when none is injected, separate per projection", () => {
    const first = makeProjection().projection;
    const second = makeProjection().projection;
    first.getInlineThinkingState(0);
    expect(first.inlineThinkingStates.size).toBe(1);
    expect(second.inlineThinkingStates.size).toBe(0);
  });
});

describe("split markers and interleaved choices", () => {
  it("buffers markers split across fragments without leaking them into content", () => {
    const { projection } = makeProjection();
    const parts = ["Hi <thi", "nk>plan", " A</th", "ink> done"].map((part) => feed(projection, 0, part));
    const content = parts.map((part) => part.content).join("");
    expect(content).toBe("Hi  done");
    expect(content).not.toContain("<");
    expect(parts.map((part) => part.reasoning).filter(Boolean)).toEqual(["plan A"]);
    expect(projection.getInlineThinkingState(0)).toMatchObject({ reasoningSeen: true, lastReasoningSource: "inline" });
  });

  it("keeps interleaved choices isolated", () => {
    const { projection } = makeProjection();
    const c0a = feed(projection, 0, "<think>zero");
    const c1a = feed(projection, 1, "plain <th");
    const c0b = feed(projection, 0, "</think>Z");
    const c1b = feed(projection, 1, "ink>one</think>Y");
    expect(c0a).toEqual({ content: "", reasoning: undefined });
    expect(c1a.content).toBe("plain ");
    expect(c0b).toEqual({ content: "Z", reasoning: "zero" });
    expect(c1b).toEqual({ content: "Y", reasoning: "one" });
    expect(projection.getInlineThinkingState(0).reasoningEndsWithNewline).toBe(false);
  });
});

describe("reasoning append, tracking and native precedence", () => {
  it("joins reasoning with one separator and keeps existing delta reasoning first", () => {
    const { projection } = makeProjection();
    const state = projection.getInlineThinkingState(0);
    expect(projection.appendInlineThinkingReasoning(state, undefined, "first")).toBe("first");
    expect(projection.appendInlineThinkingReasoning(state, "native", "inline")).toBe("native\ninline");
    expect(projection.appendInlineThinkingReasoning(state, "x", "")).toBe("x");
    expect(projection.appendInlineThinkingReasoning(state, "x", null)).toBe("x");

    projection.trackInlineThinkingReasoning(state, "first", "inline");
    expect(projection.appendInlineThinkingReasoning(state, undefined, "second")).toBe("\nsecond");
    expect(projection.appendInlineThinkingReasoning(state, "", "second")).toBe("\nsecond");
    expect(projection.appendInlineThinkingReasoning(state, undefined, "\nsecond")).toBe("\nsecond");
    projection.trackInlineThinkingReasoning(state, "ends\n", "inline");
    expect(projection.appendInlineThinkingReasoning(state, undefined, "third")).toBe("third");
  });

  it("ignores empty or non-string tracking and keeps the previous source when none is given", () => {
    const { projection } = makeProjection();
    const state = projection.getInlineThinkingState(0);
    projection.trackInlineThinkingReasoning(state, "", "inline");
    projection.trackInlineThinkingReasoning(state, { text: "x" }, "inline");
    expect(state).toMatchObject({ reasoningSeen: false, lastReasoningSource: null });
    projection.trackInlineThinkingReasoning(state, "a", "native");
    projection.trackInlineThinkingReasoning(state, "b\n", null);
    expect(state).toMatchObject({ reasoningSeen: true, reasoningEndsWithNewline: true, lastReasoningSource: "native" });
  });

  it("separates native reasoning only when it follows inline reasoning", () => {
    const { projection } = makeProjection();
    const state = projection.getInlineThinkingState(0);
    expect(projection.normalizeNativeReasoningAfterInline(state, "n1")).toBe("n1");
    projection.trackInlineThinkingReasoning(state, "n1", "native");
    expect(projection.normalizeNativeReasoningAfterInline(state, "n2")).toBe("n2");

    projection.trackInlineThinkingReasoning(state, "inline", "inline");
    expect(projection.normalizeNativeReasoningAfterInline(state, "n3")).toBe("\nn3");
    expect(projection.normalizeNativeReasoningAfterInline(state, "\nn3")).toBe("\nn3");
    expect(projection.normalizeNativeReasoningAfterInline(state, "")).toBe("");
    const structured = [{ type: "text", text: "s" }];
    expect(projection.normalizeNativeReasoningAfterInline(state, structured)).toBe(structured);

    projection.trackInlineThinkingReasoning(state, "inline\n", "inline");
    expect(projection.normalizeNativeReasoningAfterInline(state, "n4")).toBe("n4");
  });
});

describe("flushInlineThinkingStates", () => {
  it("returns nothing and keeps state when extraction is disabled", () => {
    const { projection, effects } = makeProjection({ extractInlineThinking: false });
    projection.getInlineThinkingState(0).extractor.process("held <thi");
    expect(projection.flushInlineThinkingStates()).toBe("");
    expect(projection.inlineThinkingStates.size).toBe(1);
    expect(effects).toEqual([]);
  });

  it("returns nothing for an empty map or choices with nothing pending, and clears them", () => {
    const { projection, effects } = makeProjection();
    expect(projection.flushInlineThinkingStates()).toBe("");
    feed(projection, 0, "complete text");
    expect(projection.flushInlineThinkingStates()).toBe("");
    expect(projection.inlineThinkingStates.size).toBe(0);
    expect(effects).toEqual([]);
  });

  it("flushes pending content then reasoning per choice with accounting in order", () => {
    const { projection, effects, setChunkMeta, total } = makeProjection();
    feed(projection, 0, "<think>r0</think>tail<");
    feed(projection, 1, "nothing pending");
    feed(projection, 2, "half <th");
    // Chunk meta is read live at flush time, not when the projection was made.
    setChunkMeta({ id: "chatcmpl-synthetic", object: "chat.completion.chunk", created: 1700000000, model: "meta-model" });

    const chunk = parseFlush(projection.flushInlineThinkingStates());
    expect(chunk).toEqual({
      id: "chatcmpl-synthetic",
      object: "chat.completion.chunk",
      created: 1700000000,
      model: "meta-model",
      choices: [
        { index: 0, delta: { content: "tail<", reasoning_content: "r0" }, finish_reason: null },
        { index: 2, delta: { content: "<th" }, finish_reason: null }
      ]
    });
    expect(effects).toEqual([
      ["length", 5], ["content", "tail<"],
      ["length", 2], ["thinking", "r0"],
      ["length", 3], ["content", "<th"]
    ]);
    expect(total()).toBe(10);
    expect(projection.inlineThinkingStates.size).toBe(0);
  });

  it("separates flushed reasoning from reasoning already emitted for the choice", () => {
    const { projection, effects } = makeProjection();
    expect(feed(projection, 0, "<think>early</think>")).toEqual({ content: "", reasoning: "early" });
    feed(projection, 0, "<think>late</think>x<");
    const state = projection.getInlineThinkingState(0);
    const chunk = parseFlush(projection.flushInlineThinkingStates());
    expect(chunk.choices).toEqual([
      { index: 0, delta: { content: "x<", reasoning_content: "\nlate" }, finish_reason: null }
    ]);
    expect(effects).toContainEqual(["thinking", "\nlate"]);
    expect(state.lastReasoningSource).toBe("inline");
  });

  it("returns an unclosed think block as visible content instead of dropping it", () => {
    const { projection, effects } = makeProjection();
    feed(projection, 0, "a<think>never closed");
    const chunk = parseFlush(projection.flushInlineThinkingStates());
    expect(chunk.choices).toEqual([
      { index: 0, delta: { content: "<think>never closed" }, finish_reason: null }
    ]);
    expect(effects).toEqual([["length", 19], ["content", "<think>never closed"]]);
  });

  it("falls back to the stream model and generated ids without chunk meta", () => {
    const { projection } = makeProjection();
    feed(projection, 0, "x<");
    const chunk = parseFlush(projection.flushInlineThinkingStates());
    expect(chunk.id).toMatch(/^chatcmpl-\d+$/);
    expect(chunk.object).toBe("chat.completion.chunk");
    expect(Number.isInteger(chunk.created)).toBe(true);
    expect(chunk.model).toBe("synthetic-model");

    const anonymous = makeProjection({ model: null }).projection;
    feed(anonymous, 0, "y<");
    expect(parseFlush(anonymous.flushInlineThinkingStates()).model).toBe("unknown");
  });

  it("does not use a receiver, so routines work detached", () => {
    const { projection } = makeProjection();
    const { getInlineThinkingState, flushInlineThinkingStates } = projection;
    getInlineThinkingState(4).extractor.process("<");
    expect(parseFlush(flushInlineThinkingStates()).choices[0]).toMatchObject({ index: 4, delta: { content: "<" } });
  });
});
