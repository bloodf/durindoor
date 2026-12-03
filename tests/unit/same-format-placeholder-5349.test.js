const chatCoreRuntime = { appendRequestLog: async () => {}, saveRequestDetail: async () => {}, saveRequestUsage: async () => {}, resolveConnectionTimeoutMs: () => undefined };
import "../translator/registerAll.js";
import { describe, expect, it } from "vitest";
import { initState, translateResponse } from "../../open-sse/translator/index.js";
import { FORMATS } from "../../open-sse/translator/formats.js";
import { ROLE } from "../../open-sse/translator/schema/roles.js";
import { buildTransformStream } from "../../open-sse/handlers/chatCore/streamingHandler.js";

const placeholder = { index: 0, id: null, function: { name: null, arguments: null } };
const chunk = (delta, finish_reason = null) => ({
  id: "chatcmpl-5349", object: "chat.completion.chunk", model: "deepseek-chat",
  choices: [{ index: 0, delta, finish_reason }],
});
const translate = (input, state) => translateResponse(FORMATS.OPENAI, FORMATS.OPENAI, input, state);

describe("same-format OpenAI placeholder filtering (#5349)", () => {
  it("filters the null placeholder before allocating an opening id, and keeps continuations id-less", () => {
    const state = initState(FORMATS.OPENAI);
    expect(translate(chunk({ content: "hello", tool_calls: [structuredClone(placeholder)] }), state)[0].choices[0].delta).toEqual({ content: "hello" });
    const opening = chunk({ tool_calls: [{ index: 0, type: "function", function: { name: "read", arguments: "{" } }] });
    expect(translate(opening, state)[0].choices[0].delta.tool_calls[0].id).toMatch(/^call_0_0_/);
    const continuation = chunk({ tool_calls: [{ index: 0, function: { arguments: "}" } }] });
    expect(translate(continuation, state)[0].choices[0].delta.tool_calls[0]).toEqual({ index: 0, function: { arguments: "}" } });
  });

  it("preserves role, empty startup/control, usage, finish and error frames", () => {
    const inputs = [chunk({ role: ROLE.ASSISTANT }), chunk({}),
      { ...chunk({}, "stop"), usage: { prompt_tokens: 4, completion_tokens: 0, total_tokens: 4 } },
      { choices: [], usage: { prompt_tokens: 4, completion_tokens: 2, total_tokens: 6 } },
      { error: { message: "provider failure", type: "server_error" } }];
    const state = initState(FORMATS.OPENAI);
    for (const input of inputs) expect(translate(structuredClone(input), state)).toEqual([input]);
    expect(translate(null, state)).toEqual([]);
  });

  it("retains custom tools, provider metadata and real id-only or argument-only fragments", () => {
    const calls = [{ index: 0, type: "custom", custom: { input: "" } },
      { index: 1, function: { provider_metadata: "opaque" } },
      { index: 2, id: "call_existing" }, { index: 3, function: { arguments: "{}" } }];
    const result = translate(chunk({ tool_calls: structuredClone(calls) }), initState(FORMATS.OPENAI));
    expect(result[0].choices[0].delta.tool_calls).toHaveLength(calls.length);
    calls.forEach((call, i) => expect(result[0].choices[0].delta.tool_calls[i]).toMatchObject(call));
  });

  it.each([false, true])("filters on the real DeepSeek same-format route (fragmented: %s)", async fragmented => {
    const inputs = [chunk({ role: ROLE.ASSISTANT }),
      chunk({ tool_calls: [structuredClone(placeholder)] }),
      chunk({ tool_calls: [{ index: 0, id: "call_real", type: "function", function: { name: "read", arguments: "{" } }] }),
      chunk({ tool_calls: [structuredClone(placeholder), { index: 0, function: { arguments: "}" } }] }),
      { ...chunk({}, "tool_calls"), usage: { prompt_tokens: 4, completion_tokens: 2, total_tokens: 6 } }];
    const { stream, emittedFormat } = buildTransformStream({ runtime: chatCoreRuntime, provider: "deepseek", model: "deepseek-chat",
      targetFormat: FORMATS.OPENAI, sourceFormat: FORMATS.OPENAI });
    expect(emittedFormat).toBe(FORMATS.OPENAI);
    const output = new Response(stream.readable).text();
    const writer = stream.writable.getWriter();
    const bytes = new TextEncoder().encode(inputs.map(c => `data: ${JSON.stringify(c)}\n\n`).join("") + "data: [DONE]\n\n");
    const step = fragmented ? 7 : bytes.length;
    for (let i = 0; i < bytes.length; i += step) await writer.write(bytes.subarray(i, i + step));
    await writer.close();
    const text = await output;
    const frames = text.split("\n").filter(s => s.startsWith("data: ") && !s.includes("[DONE]")).map(s => JSON.parse(s.slice(6)));
    const calls = frames.flatMap(f => f.choices?.flatMap(c => c.delta?.tool_calls || []) || []);
    expect(calls).toHaveLength(2);
    expect(calls.map(c => c.id)).toEqual(["call_real", undefined]);
    expect(calls.map(c => c.function.arguments).join("")).toBe("{}");
    expect(frames.some(f => f.choices?.some(c => c.delta?.role === ROLE.ASSISTANT))).toBe(true);
    expect(frames.some(f => f.choices?.some(c => c.finish_reason === "tool_calls"))).toBe(true);
    expect(frames.some(f => f.usage?.total_tokens === 6)).toBe(true);
    expect(text).toContain("data: [DONE]");
  });
});
