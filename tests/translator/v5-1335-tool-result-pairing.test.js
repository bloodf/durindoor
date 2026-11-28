/**
 * #1335 — pair tool results with tool calls by call id within the current
 * assistant turn. Cross-turn stray results are dropped; real current-turn
 * results are preserved even when a stray precedes them.
 */
import { describe, expect, it } from "vitest";
import "./registerAll.js";
import { translateRequest } from "../../open-sse/translator/index.js";
import { fixMissingToolResponses } from "../../open-sse/translator/concerns/toolCall.js";
import { FORMATS } from "../../open-sse/translator/formats.js";
import {
  CLAUDE_BLOCK,
  OPENAI_BLOCK,
  RESPONSES_ITEM,
  ROLE,
} from "../../open-sse/translator/schema/index.js";

const CHAT = FORMATS.OPENAI;
const CLAUDE = FORMATS.CLAUDE;
const GEMINI = FORMATS.GEMINI;
const RESPONSES = FORMATS.OPENAI_RESPONSES;

const tools = [
  { type: OPENAI_BLOCK.FUNCTION, function: { name: "a", parameters: { type: "object" } } },
  { type: OPENAI_BLOCK.FUNCTION, function: { name: "b", parameters: { type: "object" } } },
];

const call = (id, name) => ({
  id,
  type: OPENAI_BLOCK.FUNCTION,
  function: { name, arguments: "{}" },
});

const chatRequest = (target, messages) =>
  translateRequest(CHAT, target, target === CLAUDE ? "claude-sonnet-4-5" : target === GEMINI ? "gemini-2.5-pro" : "m", {
    messages: structuredClone(messages),
    tools,
  }, false);

const responsesRequest = (body, target = CHAT) =>
  translateRequest(RESPONSES, target, "m", structuredClone(body), false);

describe("#1335 turn-scoped tool-result pairing", () => {
  it("leaves a plain single-turn call/result pair unchanged", () => {
    const messages = [
      { role: ROLE.USER, content: "go" },
      { role: ROLE.ASSISTANT, content: null, tool_calls: [call("c1", "a")] },
      { role: ROLE.TOOL, tool_call_id: "c1", content: "done" },
    ];

    expect(chatRequest(CHAT, messages).messages).toEqual(messages);

    expect(chatRequest(CLAUDE, messages).messages).toEqual([
      { role: ROLE.USER, content: [{ type: CLAUDE_BLOCK.TEXT, text: "go" }] },
      {
        role: ROLE.ASSISTANT,
        content: [{
          type: CLAUDE_BLOCK.TOOL_USE,
          id: "c1",
          name: "a",
          input: {},
          cache_control: { type: "ephemeral" },
        }],
      },
      {
        role: ROLE.USER,
        content: [{ type: CLAUDE_BLOCK.TOOL_RESULT, tool_use_id: "c1", content: "done" }],
      },
    ]);

    expect(chatRequest(RESPONSES, messages).input).toEqual([
      { type: RESPONSES_ITEM.MESSAGE, role: ROLE.USER, content: [{ type: RESPONSES_ITEM.INPUT_TEXT, text: "go" }] },
      { type: RESPONSES_ITEM.FUNCTION_CALL, call_id: "c1", name: "a", arguments: "{}" },
      { type: RESPONSES_ITEM.FUNCTION_CALL_OUTPUT, call_id: "c1", output: "done" },
    ]);
  });

  it("pairs out-of-order results to the current turn by call id", () => {
    const messages = [
      { role: ROLE.USER, content: "go" },
      { role: ROLE.ASSISTANT, content: null, tool_calls: [call("c1", "a"), call("c2", "b")] },
      { role: ROLE.TOOL, tool_call_id: "c2", content: "second" },
      { role: ROLE.TOOL, tool_call_id: "c1", content: "first" },
    ];

    const body = { messages: structuredClone(messages) };
    fixMissingToolResponses(body);
    expect(body.messages).toEqual(messages);

    // Claude's prepare pass reorders tool_result blocks to match tool_use order;
    // content must still sit under the correct call id.
    expect(chatRequest(CLAUDE, messages).messages.at(-1)).toEqual({
      role: ROLE.USER,
      content: [
        { type: CLAUDE_BLOCK.TOOL_RESULT, tool_use_id: "c1", content: "first" },
        { type: CLAUDE_BLOCK.TOOL_RESULT, tool_use_id: "c2", content: "second" },
      ],
    });

    expect(chatRequest(RESPONSES, messages).input.filter((item) => item.type === RESPONSES_ITEM.FUNCTION_CALL_OUTPUT)).toEqual([
      { type: RESPONSES_ITEM.FUNCTION_CALL_OUTPUT, call_id: "c2", output: "second" },
      { type: RESPONSES_ITEM.FUNCTION_CALL_OUTPUT, call_id: "c1", output: "first" },
    ]);
  });

  it("synthesizes a missing current-turn result and does not invent extras", () => {
    const messages = [
      { role: ROLE.USER, content: "go" },
      { role: ROLE.ASSISTANT, content: null, tool_calls: [call("c1", "a"), call("c2", "b")] },
      { role: ROLE.TOOL, tool_call_id: "c1", content: "only-first" },
    ];

    const body = { messages: structuredClone(messages) };
    fixMissingToolResponses(body);
    expect(body.messages).toEqual([
      { role: ROLE.USER, content: "go" },
      { role: ROLE.ASSISTANT, content: null, tool_calls: [call("c1", "a"), call("c2", "b")] },
      { role: ROLE.TOOL, tool_call_id: "c1", content: "only-first" },
      { role: ROLE.TOOL, tool_call_id: "c2", content: "[No response received]" },
    ]);
  });

  it("drops a duplicate cross-turn call id and keeps the current-turn result", () => {
    const messages = [
      { role: ROLE.USER, content: "first" },
      { role: ROLE.ASSISTANT, content: null, tool_calls: [call("old", "a")] },
      { role: ROLE.TOOL, tool_call_id: "old", content: "old-result" },
      { role: ROLE.ASSISTANT, content: "mid" },
      { role: ROLE.USER, content: "second" },
      { role: ROLE.ASSISTANT, content: null, tool_calls: [call("new", "b")] },
      { role: ROLE.TOOL, tool_call_id: "old", content: "wrong-cross-turn" },
      { role: ROLE.TOOL, tool_call_id: "new", content: "new-result" },
    ];

    const body = { messages: structuredClone(messages) };
    fixMissingToolResponses(body);
    expect(body.messages).toEqual([
      { role: ROLE.USER, content: "first" },
      { role: ROLE.ASSISTANT, content: null, tool_calls: [call("old", "a")] },
      { role: ROLE.TOOL, tool_call_id: "old", content: "old-result" },
      { role: ROLE.ASSISTANT, content: "mid" },
      { role: ROLE.USER, content: "second" },
      { role: ROLE.ASSISTANT, content: null, tool_calls: [call("new", "b")] },
      { role: ROLE.TOOL, tool_call_id: "new", content: "new-result" },
    ]);

    const claude = chatRequest(CLAUDE, messages);
    const toolResults = claude.messages.flatMap((message) =>
      Array.isArray(message.content) ? message.content.filter((block) => block.type === CLAUDE_BLOCK.TOOL_RESULT) : []);
    expect(toolResults).toEqual([
      { type: CLAUDE_BLOCK.TOOL_RESULT, tool_use_id: "old", content: "old-result" },
      { type: CLAUDE_BLOCK.TOOL_RESULT, tool_use_id: "new", content: "new-result" },
    ]);
    expect(JSON.stringify(claude.messages)).not.toContain("[No response received]");
    expect(JSON.stringify(claude.messages)).not.toContain("wrong-cross-turn");

    const gemini = chatRequest(GEMINI, messages);
    const responses = gemini.contents.flatMap((entry) =>
      (entry.parts || []).filter((part) => part.functionResponse).map((part) => part.functionResponse));
    expect(responses).toEqual([
      {
        id: "old",
        name: "a",
        response: { result: "old-result" },
      },
      {
        id: "new",
        name: "b",
        response: { result: "new-result" },
      },
    ]);
    expect(JSON.stringify(gemini.contents)).not.toContain("wrong-cross-turn");
    expect(JSON.stringify(gemini.contents)).not.toContain("[No response received]");

    const responsesOut = chatRequest(RESPONSES, messages);
    expect(responsesOut.input.filter((item) => item.type === RESPONSES_ITEM.FUNCTION_CALL_OUTPUT)).toEqual([
      { type: RESPONSES_ITEM.FUNCTION_CALL_OUTPUT, call_id: "old", output: "old-result" },
      { type: RESPONSES_ITEM.FUNCTION_CALL_OUTPUT, call_id: "new", output: "new-result" },
    ]);
  });

  it("flushes a Responses tool-only turn and relocates a late real output by call id", () => {
    const out = responsesRequest({
      input: [
        { type: RESPONSES_ITEM.MESSAGE, role: ROLE.USER, content: [{ type: RESPONSES_ITEM.INPUT_TEXT, text: "hi" }] },
        { type: RESPONSES_ITEM.FUNCTION_CALL, call_id: "c1", name: "lookup", arguments: "{}" },
        {
          type: RESPONSES_ITEM.MESSAGE,
          role: ROLE.ASSISTANT,
          content: [{ type: RESPONSES_ITEM.OUTPUT_TEXT, text: "running" }],
        },
        { type: RESPONSES_ITEM.FUNCTION_CALL_OUTPUT, call_id: "c1", output: "REAL" },
      ],
    }, CHAT);

    expect(out.messages).toEqual([
      { role: ROLE.USER, content: "hi" },
      { role: ROLE.ASSISTANT, content: null, tool_calls: [call("c1", "lookup")] },
      { role: ROLE.TOOL, tool_call_id: "c1", content: "REAL" },
      { role: ROLE.ASSISTANT, content: "running" },
    ]);
    expect(JSON.stringify(out.messages)).not.toContain("[No response received]");
  });

  it("relocates parallel late Responses outputs after an intervening assistant message", () => {
    const out = responsesRequest({
      input: [
        { type: RESPONSES_ITEM.FUNCTION_CALL, call_id: "c1", name: "a", arguments: "{}" },
        { type: RESPONSES_ITEM.FUNCTION_CALL, call_id: "c2", name: "b", arguments: "{}" },
        {
          type: RESPONSES_ITEM.MESSAGE,
          role: ROLE.ASSISTANT,
          content: [{ type: RESPONSES_ITEM.OUTPUT_TEXT, text: "running" }],
        },
        { type: RESPONSES_ITEM.FUNCTION_CALL_OUTPUT, call_id: "c2", output: "REAL_2" },
        { type: RESPONSES_ITEM.FUNCTION_CALL_OUTPUT, call_id: "c1", output: "REAL_1" },
      ],
    }, CHAT);

    expect(out.messages).toEqual([
      {
        role: ROLE.ASSISTANT,
        content: null,
        tool_calls: [call("c1", "a"), call("c2", "b")],
      },
      { role: ROLE.TOOL, tool_call_id: "c2", content: "REAL_2" },
      { role: ROLE.TOOL, tool_call_id: "c1", content: "REAL_1" },
      { role: ROLE.ASSISTANT, content: "running" },
    ]);
    expect(JSON.stringify(out.messages)).not.toContain("[No response received]");
  });

  it("synthesizes only when a Responses tool-only turn has no output anywhere", () => {
    const out = responsesRequest({
      input: [
        { type: RESPONSES_ITEM.FUNCTION_CALL, call_id: "c1", name: "lookup", arguments: "{}" },
        {
          type: RESPONSES_ITEM.MESSAGE,
          role: ROLE.ASSISTANT,
          content: [{ type: RESPONSES_ITEM.OUTPUT_TEXT, text: "new turn" }],
        },
      ],
    }, CHAT);

    expect(out.messages).toEqual([
      { role: ROLE.ASSISTANT, content: null, tool_calls: [call("c1", "lookup")] },
      { role: ROLE.TOOL, tool_call_id: "c1", content: "[No response received]" },
      { role: ROLE.ASSISTANT, content: "new turn" },
    ]);
  });

  it("relocates a Chat tool result that arrives after a later assistant turn", () => {
    const messages = [
      { role: ROLE.ASSISTANT, content: null, tool_calls: [call("a", "fn_a")] },
      { role: ROLE.ASSISTANT, content: null, tool_calls: [call("b", "fn_b")] },
      { role: ROLE.TOOL, tool_call_id: "a", content: "REAL_A" },
      { role: ROLE.TOOL, tool_call_id: "b", content: "REAL_B" },
    ];

    const body = { messages: structuredClone(messages) };
    fixMissingToolResponses(body);
    expect(body.messages).toEqual([
      { role: ROLE.ASSISTANT, content: null, tool_calls: [call("a", "fn_a")] },
      { role: ROLE.TOOL, tool_call_id: "a", content: "REAL_A" },
      { role: ROLE.ASSISTANT, content: null, tool_calls: [call("b", "fn_b")] },
      { role: ROLE.TOOL, tool_call_id: "b", content: "REAL_B" },
    ]);
    expect(JSON.stringify(body.messages)).not.toContain("[No response received]");
  });

  it("keeps Claude tool_result leftovers (and cache_control) at their original position", () => {
    const messages = [
      { role: ROLE.USER, content: "hi" },
      {
        role: ROLE.ASSISTANT,
        content: [{ type: CLAUDE_BLOCK.TOOL_USE, id: "c1", name: "a", input: {} }],
      },
      {
        role: ROLE.USER,
        content: [
          { type: CLAUDE_BLOCK.TOOL_RESULT, tool_use_id: "c1", content: "R1" },
          { type: CLAUDE_BLOCK.TEXT, text: "CONTINUE", cache_control: { type: "ephemeral" } },
        ],
      },
      { role: ROLE.ASSISTANT, content: "ok" },
      { role: ROLE.USER, content: "NEXT" },
    ];

    const body = { messages: structuredClone(messages) };
    fixMissingToolResponses(body);
    expect(body.messages).toEqual(messages);
  });

  it("keeps orphan tool results at their original position", () => {
    const messages = [
      { role: ROLE.USER, content: "hi" },
      { role: ROLE.TOOL, tool_call_id: "gone", content: "ORPH" },
      { role: ROLE.USER, content: "NEXT" },
    ];

    const body = { messages: structuredClone(messages) };
    fixMissingToolResponses(body);
    expect(body.messages).toEqual(messages);
  });

  it("keeps role:tool messages without tool_call_id in place", () => {
    const messages = [
      { role: ROLE.USER, content: "hi" },
      { role: ROLE.TOOL, content: "no-id" },
      { role: ROLE.USER, content: "NEXT" },
    ];

    const body = { messages: structuredClone(messages) };
    fixMissingToolResponses(body);
    expect(body.messages).toEqual(messages);
  });

  it("still merges same-turn trailing assistant text before tool outputs", () => {
    const out = responsesRequest({
      input: [
        {
          type: RESPONSES_ITEM.MESSAGE,
          role: ROLE.ASSISTANT,
          content: [{ type: RESPONSES_ITEM.OUTPUT_TEXT, text: "first" }],
        },
        { type: RESPONSES_ITEM.FUNCTION_CALL, call_id: "c1", name: "lookup", arguments: "{}" },
        {
          type: RESPONSES_ITEM.MESSAGE,
          role: ROLE.ASSISTANT,
          content: [{ type: RESPONSES_ITEM.OUTPUT_TEXT, text: "second" }],
        },
        { type: RESPONSES_ITEM.FUNCTION_CALL_OUTPUT, call_id: "c1", output: "done" },
      ],
    }, CHAT);

    expect(out.messages).toEqual([
      {
        role: ROLE.ASSISTANT,
        content: "first\nsecond",
        tool_calls: [call("c1", "lookup")],
      },
      { role: ROLE.TOOL, tool_call_id: "c1", content: "done" },
    ]);
  });
});

/**
 * #2752 — a Gemini functionResponse that carries an explicit id answers one
 * queued call of the current turn. The queued entry it answers must be
 * consumed, so the next idless result falls to the *next* call instead of
 * reusing the answered id and colliding with it.
 */
describe("#2752 Gemini explicit and idless result pairing", () => {
  const geminiRequest = (contents) =>
    translateRequest(GEMINI, CHAT, "gemini-2.5-pro", { contents }, false);

  const modelTurn = (ids) => ({
    role: "model",
    parts: ids.map((id) => ({ functionCall: { id, name: "run", args: {} } })),
  });

  it("pairs an explicit result and a later idless result with different calls", () => {
    const out = geminiRequest([
      modelTurn(["a", "b"]),
      {
        role: "user",
        parts: [
          { functionResponse: { id: "a", name: "run", response: { result: "first" } } },
          { functionResponse: { name: "run", response: { result: "second" } } },
        ],
      },
    ]);

    const assistant = out.messages.find((message) => message.role === ROLE.ASSISTANT && message.tool_calls);
    expect(assistant.tool_calls.map((toolCall) => toolCall.id)).toEqual(["a", "b"]);
    expect(out.messages.filter((message) => message.role === ROLE.TOOL).map((message) => [
      message.tool_call_id,
      message.content,
    ])).toEqual([["a", "first"], ["b", "second"]]);
    // The second result is a real answer, not a placeholder for an unanswered call.
    expect(JSON.stringify(out.messages)).not.toContain("[No response received]");
  });
});
