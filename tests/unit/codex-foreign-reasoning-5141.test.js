import { describe, expect, it } from "vitest";
import { CodexExecutor, dropForeignReasoningItems } from "../../open-sse/executors/codex.js";

const foreignId = "rs_12345678-1234-1234-1234-123456789abc";
const items = () => [
  { type: "message", role: "user", content: [{ type: "input_text", text: "hello" }] },
  { type: "reasoning", id: foreignId, encrypted_content: "foreign" },
  { type: "reasoning", id: "rs_abcdef123456", encrypted_content: "gAAAAA-openai" },
  { type: "reasoning", encrypted_content: "opaque-idless" },
  { type: "reasoning", id: "rs_unknown", encrypted_content: "opaque-unknown" },
  { type: "reasoning", summary: [{ type: "summary_text", text: "plain" }] },
  { type: "function_call", call_id: "call_1", name: "lookup", arguments: "{}" },
  { type: "function_call_output", call_id: "call_1", output: "result" },
];

function assertRetained(input) {
  expect(input.filter((item) => item.type === "reasoning").map((item) => item.encrypted_content))
    .toEqual(["gAAAAA-openai", "opaque-idless", "opaque-unknown", undefined]);
  expect(input.find((item) => item.type === "reasoning" && item.summary)?.summary[0].text).toBe("plain");
  expect(input.find((item) => item.type === "message")?.content[0].text).toBe("hello");
  expect(input.find((item) => item.type === "function_call")?.call_id).toBe("call_1");
  expect(input.find((item) => item.type === "function_call_output")?.output).toBe("result");
}

describe("Codex foreign reasoning qualification #5141", () => {
  it("filters identified foreign reasoning while preserving unknown provenance", () => {
    const body = { input: items() };
    expect(dropForeignReasoningItems(body)).toBe(1);
    expect(body.input.some((item) => item.id === foreignId)).toBe(false);
    assertRetained(body.input);
  });

  it("filters before transform normalizes replay IDs", () => {
    const body = new CodexExecutor().transformRequest(
      "gpt-6.1-sol", { model: "gpt-6.1-sol", input: items() }, true,
      { connectionId: "fixture", accessToken: "fixture" },
    );
    expect(body.input.some((item) => item.encrypted_content === "foreign")).toBe(false);
    assertRetained(body.input);
  });
});
