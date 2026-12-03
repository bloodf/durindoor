const runtime = { appendRequestLog: vi.fn().mockResolvedValue(undefined) };
// Offline proof for the frozen upstream 9router #5349 head
// (b106700c2ee78c18c0eeac09072a7ef10f9f2e07, base 1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d).
//
// The upstream head adds the empty function-call placeholder filter to
// open-sse/utils/streamHelpers.js#ensureStreamToolCallIds and proves it in
// tests/unit/stream-empty-tool-call-delta.test.js. This file proves the same
// contract against current DurinDoor code, on the real modules (no mocks of
// the code under test; the provider stream is synthesized locally).
//
// Named contract proved here (frozen-packet row for #5349):
//   1. the empty tool-call placeholder filter drops the known empty shapes and
//      leaves every payload it does not understand alone;
//   2. the filter still holds for FRAGMENTED deltas - a placeholder interleaved
//      with a tool call that arrives in several argument fragments, over both a
//      whole-buffer and a byte-fragmented transport;
//   3. the filter still holds for TRANSLATED streams - an OpenAI provider stream
//      rendered for a Claude client and for an OpenAI Responses client.
//
// Fork note: DurinDoor's ensureStreamToolCallIds tracks opened (choice, index)
// pairs in a Set of "choice:index" keys and mints an id only on the fragment
// that OPENS a call (open-sse/utils/streamHelpers.js:145-155), while upstream
// keeps a Map of index -> id and back-fills that id onto every continuation
// fragment. The fork's contract is asserted as implemented (continuations carry
// no id of their own); see internal/docs/port-reports/qual-5349.md.
import { describe, expect, it, vi } from "vitest";
import "../translator/registerAll.js";
import { ensureStreamToolCallIds } from "../../open-sse/utils/streamHelpers.js";
import { createSSEStream } from "../../open-sse/utils/stream.js";
import { FORMATS } from "../../open-sse/translator/formats.js";

const chunk = (delta, finishReason = null, usage) => ({
  id: "chatcmpl-empty-tool-test",
  object: "chat.completion.chunk",
  created: 1700000000,
  model: "test-model",
  choices: [{ index: 0, delta, finish_reason: finishReason }],
  ...(usage ? { usage } : {}),
});

// The upstream placeholder shape: an all-null function call with no id, name or
// argument delta. It carries no start metadata, so it must never become a tool
// call on the wire.
const placeholder = (index) => ({
  ...(index === undefined ? {} : { index }),
  id: null,
  function: { name: null, arguments: null },
});

// Drive a real SSE transform with a synthesized provider stream. `splitBytes`
// cuts the transport into 7-byte writes so every SSE frame arrives fragmented.
async function runStream(options, chunks, splitBytes) {
  const bytes = new TextEncoder().encode(
    chunks.map(c => `data: ${JSON.stringify(c)}\n\n`).join("") + "data: [DONE]\n\n",
  );
  const stream = createSSEStream({ ...options, runtime: runtime });
  const read = new Response(stream.readable).text();
  const writer = stream.writable.getWriter();
  const stride = splitBytes ? 7 : bytes.length;
  for (let i = 0; i < bytes.length; i += stride) {
    await writer.write(bytes.subarray(i, i + stride));
  }
  await writer.close();
  const text = await read;
  return text.split("\n").filter(line => line.startsWith("data: ")).map((line) => {
    const payload = line.slice(6);
    return payload === "[DONE]" ? payload : JSON.parse(payload);
  });
}

// Claude frames carry their event name in an "event:" line; the payload itself
// is the second half of the pair.
function claudeFrames(text) {
  const frames = [];
  for (const line of text.split("\n")) {
    if (!line.startsWith("data: ")) continue;
    const payload = line.slice(6);
    if (payload === "[DONE]") { frames.push(payload); continue; }
    frames.push(JSON.parse(payload));
  }
  return frames;
}

async function runClaudeStream(options, chunks, splitBytes) {
  const bytes = new TextEncoder().encode(
    chunks.map(c => `data: ${JSON.stringify(c)}\n\n`).join("") + "data: [DONE]\n\n",
  );
  const stream = createSSEStream({ ...options, runtime: runtime });
  const read = new Response(stream.readable).text();
  const writer = stream.writable.getWriter();
  const stride = splitBytes ? 7 : bytes.length;
  for (let i = 0; i < bytes.length; i += stride) {
    await writer.write(bytes.subarray(i, i + stride));
  }
  await writer.close();
  return claudeFrames(await read);
}

const OPENAI_PROVIDER = { provider: "openai", model: "test-model" };
const CLAUDE_CLIENT = { mode: "translate", targetFormat: FORMATS.OPENAI, sourceFormat: FORMATS.CLAUDE, ...OPENAI_PROVIDER };
const RESPONSES_CLIENT = { mode: "translate", targetFormat: FORMATS.OPENAI, sourceFormat: FORMATS.OPENAI_RESPONSES, ...OPENAI_PROVIDER };
const OPENAI_PASSTHROUGH = { mode: "passthrough", targetFormat: FORMATS.OPENAI, ...OPENAI_PROVIDER };

// The clean reference stream: one tool call split over an opening fragment and
// two argument fragments.
const cleanStream = [
  chunk({ role: "assistant" }),
  chunk({ reasoning_content: "checking" }),
  chunk({ tool_calls: [{ index: 0, id: "call_real", type: "function", function: { name: "read", arguments: '{"path":' } }] }),
  chunk({ tool_calls: [{ index: 0, function: { arguments: '"a.txt"}' } }] }),
  chunk({}, "tool_calls", { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12 }),
];

// The same stream with empty placeholders interleaved before and inside the
// tool call.
const placeholderStream = [
  cleanStream[0],
  chunk({ content: null, tool_calls: [placeholder(0)] }),
  chunk({ reasoning_content: "checking", tool_calls: [placeholder(0)] }),
  ...cleanStream.slice(2),
];

const toolCallsOf = (frames) => frames.flatMap((frame) => frame.choices?.[0]?.delta?.tool_calls || []);

describe("empty streamed tool-call placeholders (#5349): the filter itself", () => {
  it.each([
    ["all-null report payload", placeholder()],
    ["indexed null fields", placeholder(0)],
    ["index-only fragment", { index: 0 }],
    ["empty function fields", { index: 0, type: "function", id: "", function: { name: "", arguments: "" } }],
  ])("removes %s without allocating a tool-call id", (_name, call) => {
    const seen = new Set();
    const input = chunk({ content: null, tool_calls: [call] });
    expect(ensureStreamToolCallIds(input, seen)).toBe(true);
    expect(input.choices[0].delta).not.toHaveProperty("tool_calls");
    expect(seen.size).toBe(0);
  });

  it("does not leave an empty tool_calls array beside reasoning", () => {
    const input = chunk({ reasoning_content: "checking", tool_calls: [placeholder(0)] });
    ensureStreamToolCallIds(input, new Set());
    expect(input.choices[0].delta).toEqual({ reasoning_content: "checking" });
  });

  it("keeps a real start with empty arguments and its original index", () => {
    const call = { index: 2, id: "call_real", type: "function", function: { name: "read", arguments: "" } };
    const input = chunk({ tool_calls: [placeholder(0), structuredClone(call)] });
    const seen = new Set();
    ensureStreamToolCallIds(input, seen);
    expect(input.choices[0].delta.tool_calls).toEqual([call]);
    expect(seen.has("0:2")).toBe(true);
  });

  it("keeps argument fragments instead of treating them as empty placeholders", () => {
    const seen = new Set();
    const input = chunk({ tool_calls: [{ index: 2, function: { arguments: '{"path":' } }] });
    ensureStreamToolCallIds(input, seen);
    expect(input.choices[0].delta.tool_calls).toHaveLength(1);
    expect(input.choices[0].delta.tool_calls[0].function.arguments).toBe('{"path":');
    // The fork mints an id on the fragment that OPENS the call.
    expect(input.choices[0].delta.tool_calls[0].id).toMatch(/^call_0_2_/);
  });

  it("retains id-only and name-only fragments rather than demanding a complete start", () => {
    const seen = new Set();
    const idOnly = chunk({ tool_calls: [{ index: 0, id: "call_upstream" }] });
    ensureStreamToolCallIds(idOnly, seen);
    const nameOnly = chunk({ tool_calls: [{ index: 0, function: { name: "read" } }] });
    ensureStreamToolCallIds(nameOnly, seen);
    expect(idOnly.choices[0].delta.tool_calls[0].id).toBe("call_upstream");
    expect(nameOnly.choices[0].delta.tool_calls).toHaveLength(1);
    expect(nameOnly.choices[0].delta.tool_calls[0].function.name).toBe("read");
  });

  it("does not treat a custom tool's input as an empty function delta", () => {
    const call = { index: 0, type: "custom", custom: { name: "shell", input: "ls" } };
    const input = chunk({ tool_calls: [structuredClone(call)] });
    ensureStreamToolCallIds(input, new Set());
    expect(input.choices[0].delta.tool_calls[0]).toMatchObject(call);
  });

  it("retains provider extension data instead of assuming it is empty", () => {
    for (const extension of [
      { extra_content: { google: { thought_signature: "opaque" } } },
      { function: { provider_metadata: "opaque" } },
    ]) {
      const call = { index: 0, ...extension };
      const input = chunk({ tool_calls: [structuredClone(call)] });
      ensureStreamToolCallIds(input, new Set());
      expect(input.choices[0].delta.tool_calls[0]).toMatchObject(call);
    }
  });

  it("removes a no-op continuation without disturbing the recorded id", () => {
    const seen = new Set(["0:0"]);
    const input = chunk({ tool_calls: [placeholder(0)] });
    expect(ensureStreamToolCallIds(input, seen)).toBe(true);
    expect(input.choices[0].delta).not.toHaveProperty("tool_calls");
    expect([...seen]).toEqual(["0:0"]);
  });

  it("normalizes every choice without discarding sibling content or usage", () => {
    const input = chunk({ content: "answer", tool_calls: [placeholder(0)] }, "stop", {
      prompt_tokens: 10, completion_tokens: 2, total_tokens: 12,
    });
    input.choices.push({ index: 1, delta: { reasoning_content: "note", tool_calls: [placeholder(3)] }, finish_reason: null });
    ensureStreamToolCallIds(input, new Set());
    expect(input.choices.map(c => c.delta)).toEqual([{ content: "answer" }, { reasoning_content: "note" }]);
    expect(input.choices[0].finish_reason).toBe("stop");
    expect(input.usage.total_tokens).toBe(12);
  });
});

describe("empty streamed tool-call placeholders (#5349): fragmented deltas", () => {
  it.each([false, true])("reconstructs a real call after a null placeholder (fragmented transport: %s)", async (splitBytes) => {
    const control = await runStream(OPENAI_PASSTHROUGH, cleanStream, splitBytes);
    const out = await runStream(OPENAI_PASSTHROUGH, placeholderStream, splitBytes);

    const calls = toolCallsOf(out);
    // Exactly the two fragments of the real call reach the client: the
    // placeholder never becomes a third (phantom) tool call.
    expect(calls).toHaveLength(2);
    expect(calls.map(c => c.id)).toEqual(["call_real", undefined]);
    expect(calls[0].function.name).toBe("read");
    expect(JSON.parse(calls.map(c => c.function.arguments).join(""))).toEqual({ path: "a.txt" });

    // No fragment carries the empty placeholder shape.
    expect(out.some(frame => JSON.stringify(frame).includes('"id":null'))).toBe(false);

    const reasoning = out.find(frame => frame.choices?.[0]?.delta?.reasoning_content);
    expect(reasoning.choices[0].delta).toEqual({ reasoning_content: "checking" });

    const terminal = out.find(frame => frame.choices?.[0]?.finish_reason);
    expect(terminal.choices[0].finish_reason).toBe("tool_calls");
    // The placeholders must not change the accounting of the clean stream.
    expect(terminal.usage).toEqual(control.find(frame => frame.choices?.[0]?.finish_reason).usage);
    expect(terminal.usage.completion_tokens).toBe(2);
    expect(out).toContain("[DONE]");
    expect(out.filter(frame => frame === "[DONE]")).toEqual(control.filter(frame => frame === "[DONE]"));
  });

  it.each([false, true])("mints an id for a real call that lost the index to a placeholder (fragmented transport: %s)", async (splitBytes) => {
    const out = await runStream(OPENAI_PASSTHROUGH, [
      chunk({ role: "assistant" }),
      // The placeholder opens index 0 first. If the filter did not drop it, the
      // real call would be seen as a continuation and would reach the client
      // without an id, which aborts strict OpenAI-compatible clients.
      chunk({ content: null, tool_calls: [placeholder(0)] }),
      chunk({ tool_calls: [{ index: 0, type: "function", function: { name: "read", arguments: '{"path":' } }] }),
      chunk({ tool_calls: [{ index: 0, function: { arguments: '"a.txt"}' } }] }),
      chunk({}, "tool_calls", { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12 }),
    ], splitBytes);

    const calls = toolCallsOf(out);
    expect(calls).toHaveLength(2);
    expect(calls[0].id).toMatch(/^call_0_0_/);
    expect(calls[0].function.name).toBe("read");
    expect(JSON.parse(calls.map(c => c.function.arguments).join(""))).toEqual({ path: "a.txt" });
  });
});

describe("empty streamed tool-call placeholders (#5349): translated streams", () => {
  it.each([false, true])("OpenAI -> Claude: a placeholder does not open a phantom tool_use block (fragmented transport: %s)", async (splitBytes) => {
    const out = await runClaudeStream(CLAUDE_CLIENT, placeholderStream, splitBytes);

    const toolUses = out.filter(frame => frame.type === "content_block_start" && frame.content_block?.type === "tool_use");
    expect(toolUses).toHaveLength(1);
    expect(toolUses[0].content_block.id).toBe("call_real");
    // The fork normalizes Anthropic built-in tool names (read -> Read).
    expect(toolUses[0].content_block.name.toLowerCase()).toBe("read");

    const json = out
      .filter(frame => frame.type === "content_block_delta" && frame.delta?.type === "input_json_delta")
      .map(frame => frame.delta.partial_json)
      .join("");
    expect(JSON.parse(json)).toEqual({ path: "a.txt" });

    const stop = out.find(frame => frame.type === "message_delta");
    expect(stop.delta.stop_reason).toBe("tool_use");
    expect(out.filter(frame => frame.type === "message_stop")).toHaveLength(1);
  });

  it.each([false, true])("OpenAI -> Claude: a placeholder-only stream ends without a tool_use block (fragmented transport: %s)", async (splitBytes) => {
    const out = await runClaudeStream(CLAUDE_CLIENT, [
      chunk({ role: "assistant" }),
      chunk({ content: null, tool_calls: [placeholder(0)] }),
      chunk({ reasoning_content: "checking", tool_calls: [placeholder(0)] }),
      chunk({}, "stop", { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12 }),
    ], splitBytes);

    expect(out.filter(frame => frame.type === "content_block_start" && frame.content_block?.type === "tool_use")).toHaveLength(0);
    const stop = out.find(frame => frame.type === "message_delta");
    expect(stop.delta.stop_reason).toBe("end_turn");
  });

  it.each([false, true])("OpenAI -> Responses: a placeholder does not open a phantom function_call item (fragmented transport: %s)", async (splitBytes) => {
    const out = await runStream(RESPONSES_CLIENT, placeholderStream, splitBytes);

    const added = out.filter(frame => frame.type === "response.output_item.added" && frame.item?.type === "function_call");
    expect(added).toHaveLength(1);
    expect(added[0].item.call_id).toBe("call_real");
    expect(added[0].item.name).toBe("read");

    const args = out
      .filter(frame => frame.type === "response.function_call_arguments.delta")
      .map(frame => frame.delta)
      .join("");
    expect(JSON.parse(args)).toEqual({ path: "a.txt" });

    const completed = out.find(frame => frame.type === "response.completed");
    const functionCalls = completed.response.output.filter(item => item.type === "function_call");
    expect(functionCalls).toHaveLength(1);
    expect(JSON.parse(functionCalls[0].arguments)).toEqual({ path: "a.txt" });
  });

  it.each([false, true])("OpenAI -> Responses: a placeholder-only stream ends without a function_call item (fragmented transport: %s)", async (splitBytes) => {
    const out = await runStream(RESPONSES_CLIENT, [
      chunk({ role: "assistant" }),
      chunk({ content: null, tool_calls: [placeholder(0)] }),
      chunk({ reasoning_content: "checking", tool_calls: [placeholder(0)] }),
      chunk({}, "stop", { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12 }),
    ], splitBytes);

    const added = out.filter(frame => frame.type === "response.output_item.added" && frame.item?.type === "function_call");
    expect(added).toHaveLength(0);
    const completed = out.find(frame => frame.type === "response.completed");
    expect(completed.response.output.filter(item => item.type === "function_call")).toHaveLength(0);
  });
});
