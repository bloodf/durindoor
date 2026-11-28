import { describe, expect, it } from "vitest";
import "./registerAll.js";
import { filterToOpenAIFormat } from "../../open-sse/translator/formats/openai.js";
import { claudeToOpenAIResponse } from "../../open-sse/translator/response/claude-to-openai.js";

describe("OpenAI empty tool_calls (#3254)", () => {
  it("treats an empty tool_calls array as no calls", () => {
    const result = filterToOpenAIFormat({
      messages: [
        {
          role: "assistant",
          tool_calls: [],
          content: [
            { type: "thinking", thinking: "hidden" },
            { type: "text", text: "visible" },
          ],
        },
        { role: "assistant", tool_calls: [], content: "   " },
      ],
    });

    expect(result.messages).toEqual([
      { role: "assistant", tool_calls: [], content: "visible" },
    ]);
  });

  it("preserves an assistant message with populated tool_calls", () => {
    const message = {
      role: "assistant",
      tool_calls: [
        {
          id: "call_1",
          type: "function",
          function: { name: "get_weather", arguments: "{}" },
        },
      ],
      content: [{ type: "thinking", thinking: "keep unchanged" }],
    };

    const result = filterToOpenAIFormat({ messages: [message] });

    expect(result.messages).toEqual([message]);
  });
});

/**
 * #2750 — a Claude `tool_use` block that streams no `input_json_delta` closes
 * with `"{}"` on the stop delta. That closing delta must carry the index and
 * the arguments only: the tool id already went out on the block-start delta,
 * and repeating it makes consumers that concatenate id fragments build
 * "toolu_xtoolu_x" instead of "toolu_x".
 */
describe("Claude empty tool-call closure (#2750)", () => {
  // Mirrors the state shape produced by open-sse/translator/index.js — the real
  // pipeline always initializes toolCalls as a Map before streaming begins.
  const freshState = () => ({ messageId: "m1", model: "m", toolCallIndex: 0, toolCalls: new Map() });

  const toolDeltas = (events) => {
    const state = freshState();
    const out = [];
    for (const event of events) {
      for (const chunk of claudeToOpenAIResponse(event, state) || []) {
        // Snapshot the delta as it is emitted: the translator keeps the tool call
        // in its state map and fills in the arguments later, so the wire payload
        // is what the client sees.
        out.push(...JSON.parse(JSON.stringify(chunk?.choices?.[0]?.delta?.tool_calls || [])));
      }
    }
    return out;
  };

  const start = (id, name) => ({
    type: "content_block_start",
    index: 0,
    content_block: { type: "tool_use", id, name, input: {} },
  });

  it("closes an empty tool call with the index and arguments only", () => {
    const deltas = toolDeltas([
      { type: "message_start", message: { id: "m1", model: "m", usage: { input_tokens: 1 } } },
      start("toolu_x", "lookup"),
      { type: "content_block_stop", index: 0 },
    ]);

    expect(deltas).toEqual([
      { index: 0, id: "toolu_x", type: "function", function: { name: "lookup", arguments: "" } },
      { index: 0, function: { arguments: "{}" } },
    ]);
    // A consumer that concatenates id fragments must still see exactly one id.
    expect(deltas.map((delta) => delta.id || "").join("")).toBe("toolu_x");
  });

  it("leaves a streamed argument call untouched", () => {
    const deltas = toolDeltas([
      { type: "message_start", message: { id: "m1", model: "m", usage: { input_tokens: 1 } } },
      start("toolu_y", "lookup"),
      { type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: "{\"q\":1}" } },
      { type: "content_block_stop", index: 0 },
    ]);

    expect(deltas).toEqual([
      { index: 0, id: "toolu_y", type: "function", function: { name: "lookup", arguments: "" } },
      { index: 0, function: { arguments: "{\"q\":1}" } },
    ]);
    // Streamed arguments are never re-closed with "{}".
    expect(deltas.filter((delta) => delta.function.arguments === "{}")).toEqual([]);
    expect(deltas.map((delta) => delta.id || "").join("")).toBe("toolu_y");
  });
});
