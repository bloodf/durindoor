import { describe, expect, it, vi } from "vitest";
import { parseSSEToOpenAIResponse } from "../../open-sse/handlers/chatCore/sseToJsonHandler.js";
import { OPENAI_FINISH } from "../../open-sse/translator/schema/finishReasons.js";

vi.mock("@/lib/usageDb.js", () => ({ appendRequestLog: vi.fn(), saveRequestDetail: vi.fn(), saveRequestUsage: vi.fn() }));
const frame = (delta, finish_reason = null, index = 0) => ({ choices: [{ index, delta, finish_reason }] });
const tool = (id, name, args) => frame({ tool_calls: [{ index: 0, ...(id ? { id } : {}), function: { ...(name ? { name } : {}), arguments: args } }] });
const wire = frames => frames.map(value => `data: ${JSON.stringify(value)}\n\n`).join("") + "data: [DONE]\n\n";
const calls = frames => parseSSEToOpenAIResponse(wire([...frames, frame({}, OPENAI_FINISH.TOOL_CALLS)]), "fixture").choices[0].message.tool_calls;

describe("OmniRoute #22221 buffered tool identities", () => {
  it("starts a distinct call when an index is reused and the new name arrives later", () => {
    const result = calls([
      tool("first", "alpha", '{"a":1}'),
      tool("second", null, '{"b":'),
      tool(null, "beta", "2}"),
    ]);
    expect(result.map(call => [call.id, call.function.name, call.function.arguments])).toEqual([
      ["first", "alpha", '{"a":1}'], ["second", "beta", '{"b":2}'],
    ]);
  });
  it("routes a resumed call by its id after another call reused its index", () => {
    const result = calls([
      tool("first", "alpha", '{"a":'), tool("second", "beta", '{"b":2}'),
      tool("first", null, "1}"),
    ]);
    expect(result.map(call => [call.id, call.function.name, call.function.arguments])).toEqual([
      ["first", "alpha", '{"a":1}'], ["second", "beta", '{"b":2}'],
    ]);
  });
  it("keeps a changed fragment id in the same slot while arguments remain incomplete", () => {
    const result = calls([tool("first", "alpha", '{"a":'), tool("replacement", null, "1}")]);
    expect(result).toHaveLength(1);
    expect(result[0].function).toEqual({ name: "alpha", arguments: '{"a":1}' });
  });
});
