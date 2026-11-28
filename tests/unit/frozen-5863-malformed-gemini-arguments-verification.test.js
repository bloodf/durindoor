import { describe, expect, it } from "vitest";
import "../translator/registerAll.js";
import { translateRequest } from "../../open-sse/translator/index.js";
import { FORMATS } from "../../open-sse/translator/formats.js";

function translatedArgs(args, includeArguments = true) {
  const fn = { name: "lookup", ...(includeArguments ? { arguments: args } : {}) };
  const body = { messages: [
    { role: "user", content: "Run lookup" },
    { role: "assistant", tool_calls: [{ id: "call_1", type: "function", function: fn }] },
    { role: "tool", tool_call_id: "call_1", content: "done" },
  ] };
  const result = translateRequest(FORMATS.OPENAI, FORMATS.GEMINI, "gemini-2.5-flash", body, false, null, "gemini");
  return result.contents.flatMap((content) => content.parts).find((part) => part.functionCall).functionCall.args;
}

// Diagnostic assertions record the current route, not an accepted upstream contract.
describe("frozen #5863 OpenAI to Gemini argument diagnostics", () => {
  it("parses object JSON", () => {
    expect(translatedArgs('{"query":"synthetic","limit":2}')).toEqual({ query: "synthetic", limit: 2 });
  });

  it.each(["not json", '{"query":'])("coerces malformed or truncated input %s to an empty object", (args) => {
    expect(translatedArgs(args)).toEqual({});
  });

  it("coerces empty and absent arguments to an empty object", () => {
    expect(translatedArgs("")).toEqual({});
    expect(translatedArgs(undefined, false)).toEqual({});
  });

  it.each([
    ['"text"', "text"],
    ["42", 42],
    ["false", false],
    ["null", null],
    ['[1,"two"]', [1, "two"]],
  ])("passes parsed JSON shape %s through as args", (input, expected) => {
    expect(translatedArgs(input)).toEqual(expected);
  });
});
