// Ported from the stray colocated translator tests (issue #2300):
//   open-sse/translator/request/openai-to-claude.test.js
//   open-sse/translator/response/openai-responses-nonstream.test.js
// The originals were node:test files outside the vitest suite, so they never ran.
// The cases below keep their original intent; the four assertions that encoded a
// contract the translator has since changed are noted inline.
import { describe, expect, it } from "vitest";
import { openaiToClaudeRequest } from "open-sse/translator/request/openai-to-claude.js";
import { claudeToOpenAIRequest } from "open-sse/translator/request/claude-to-openai.js";
import { prepareClaudeRequest } from "open-sse/translator/formats/claude.js";
import {
  openAIResponsesBodyToClaude,
  openAIResponsesBodyToGemini,
  openAIResponsesBodyToOpenAI,
} from "open-sse/translator/response/openai-responses-nonstream.js";

describe("OpenAI request to Claude request conversion", () => {
  it("maps OpenAI json_schema to Claude output_config without losing effort", () => {
    const schema = { type: "object", properties: { answer: { type: "string" } }, required: ["answer"] };
    const out = openaiToClaudeRequest("claude-sonnet-5", {
      messages: [{ role: "user", content: "answer" }],
      output_config: { effort: "high" },
      response_format: { type: "json_schema", json_schema: { name: "answer", strict: true, schema } }
    }, false);

    expect(out.output_config).toStrictEqual({
      effort: "high",
      format: { type: "json_schema", schema }
    });
    // The native json_schema format replaces prompting, so no system block may
    // claim the schema is enforced by instructions.
    const systemBlocks = Array.isArray(out.system) ? out.system : [];
    expect(systemBlocks.some((block) => block?.text?.includes("strictly follows"))).toBe(false);
  });

  it("keeps json_object as instruction instead of claiming native schema enforcement", () => {
    const out = openaiToClaudeRequest("claude-sonnet-5", {
      messages: [{ role: "user", content: "answer" }],
      response_format: { type: "json_object" }
    }, false);

    expect(out.output_config).toBeUndefined();
    expect(out.system.at(-1).text).toMatch(/valid JSON/);
  });

  it("bridges PDF data URLs and URLs but never OpenAI file IDs", () => {
    const out = openaiToClaudeRequest("claude-sonnet-5", {
      messages: [{ role: "user", content: [
        { type: "file", file: { file_data: "data:application/pdf;base64,cGRm" } },
        { type: "file", file: { file_url: "https://example.test/file.pdf" } },
        { type: "file", file: { file_id: "file-openai-local" } },
        { type: "document", source: { type: "file", file_id: "file_native_anthropic" } }
      ] }]
    }, false);

    expect(out.messages[0].content).toStrictEqual([
      { type: "document", source: { type: "base64", media_type: "application/pdf", data: "cGRm" } },
      { type: "document", source: { type: "url", url: "https://example.test/file.pdf" } },
      { type: "document", source: { type: "file", file_id: "file_native_anthropic" } }
    ]);
  });

  it("preserves native server and client tool metadata on Anthropic routes", () => {
    const tools = [
      { type: "web_search_20250305", name: "web_search", max_uses: 3 },
      { type: "computer_20250124", name: "computer", display_width_px: 1280, display_height_px: 720, display_number: 1 }
    ];
    const body = { model: "claude-sonnet-5", max_tokens: 128, messages: [{ role: "user", content: "hi" }], tools };
    prepareClaudeRequest(body, "anthropic-compatible-example");

    expect(body.tools.map(({ cache_control, ...tool }) => tool)).toStrictEqual(tools);
  });

  it("keeps M3.1 native output_config but strips it for older MiniMax models", () => {
    const output_config = { effort: "high", format: { type: "json_schema", schema: { type: "object" } } };
    const m31 = { model: "MiniMax-M3.1-Flash-Preview", max_tokens: 128, messages: [{ role: "user", content: "hi" }], output_config: structuredClone(output_config) };
    const m31Ga = { model: "MiniMax-M3.1-Flash", max_tokens: 128, messages: [{ role: "user", content: "hi" }], output_config: structuredClone(output_config) };
    const m31Cn = { model: "MiniMax-M3.1-Flash-Preview", max_tokens: 128, messages: [{ role: "user", content: "hi" }], output_config: structuredClone(output_config) };
    const m2 = { model: "MiniMax-M2.7", max_tokens: 128, messages: [{ role: "user", content: "hi" }], output_config: structuredClone(output_config) };

    prepareClaudeRequest(m31, "minimax");
    prepareClaudeRequest(m31Ga, "minimax");
    prepareClaudeRequest(m31Cn, "minimax-cn");
    prepareClaudeRequest(m2, "minimax");

    expect(m31.output_config).toStrictEqual(output_config);
    expect(m31Ga.output_config).toStrictEqual(output_config);
    expect(m31Cn.output_config).toStrictEqual(output_config);
    expect(m2.output_config).toBeUndefined();
  });

  it("restores Claude-native blocks, metadata, and server tools across an in-process pivot", () => {
    const nativeTool = { type: "web_search_20250305", name: "web_search", max_uses: 2 };
    const nativeContent = [
      { type: "document", source: { type: "url", url: "https://example.test/spec.pdf" }, citations: { enabled: true } },
      { type: "server_tool_use", id: "srvtoolu_1", name: "web_search", input: { query: "Claude" } },
      { type: "web_search_tool_result", tool_use_id: "srvtoolu_1", content: [{ type: "web_search_result", url: "https://example.test" }] }
    ];
    const source = {
      max_tokens: 128,
      messages: [{ role: "user", content: nativeContent }],
      tools: [nativeTool],
      output_config: { effort: "high" },
      context_management: { edits: [{ type: "clear_tool_uses_20250919" }] },
    };
    const pivot = claudeToOpenAIRequest("claude-sonnet-5", source, false);
    const out = openaiToClaudeRequest("claude-sonnet-5", pivot, false);

    expect(out.messages).toStrictEqual([{ role: "user", content: nativeContent }]);
    expect(out.tools.map(({ cache_control, ...tool }) => tool)).toStrictEqual([nativeTool]);
    expect(out.output_config).toStrictEqual({ effort: "high" });
    expect(out.context_management).toStrictEqual(source.context_management);
  });
});

describe("OpenAI Responses non-streaming body conversion", () => {
  it("converts Responses body to Claude message with usage fallback when usage is missing", () => {
    const out = openAIResponsesBodyToClaude({
      id: "resp_1",
      model: "model-a",
      output: [{
        type: "message",
        content: [{ type: "output_text", text: "hello" }],
      }],
    });

    expect(out.type).toBe("message");
    expect(out.role).toBe("assistant");
    expect(out.content).toStrictEqual([{ type: "text", text: "hello" }]);
    expect(out.usage).toStrictEqual({ input_tokens: 0, output_tokens: 0 });
  });

  it("converts Responses usage to Claude fresh input plus cache details", () => {
    const out = openAIResponsesBodyToClaude({
      id: "resp_2",
      model: "model-a",
      output: [{ type: "message", content: [{ type: "output_text", text: "ok" }] }],
      usage: {
        input_tokens: 107,
        output_tokens: 7,
        cached_tokens: 100,
        cache_creation_input_tokens: 2,
        input_tokens_details: { cached_tokens: 100, cache_creation_tokens: 2 },
      },
    });

    expect(out.usage).toStrictEqual({
      input_tokens: 5,
      output_tokens: 7,
      cache_read_input_tokens: 100,
      cache_creation_input_tokens: 2,
    });
  });

  it("converts Responses function call to Claude tool_use", () => {
    const out = openAIResponsesBodyToClaude({
      id: "resp_tool",
      model: "model-a",
      output: [{
        type: "function_call",
        call_id: "call_1",
        name: "Read",
        arguments: '{"file_path":"/tmp/a.txt"}',
      }],
      usage: { input_tokens: 1, output_tokens: 2 },
    });

    expect(out.stop_reason).toBe("tool_use");
    expect(out.content).toStrictEqual([{
      type: "tool_use",
      id: "call_1",
      name: "Read",
      input: { file_path: "/tmp/a.txt" },
    }]);
    expect(out.usage).toStrictEqual({ input_tokens: 1, output_tokens: 2 });
  });

  it("preserves Responses reasoning as Claude thinking", () => {
    const out = openAIResponsesBodyToClaude({
      id: "resp_reasoning",
      model: "model-a",
      output: [
        { type: "reasoning", summary: [{ type: "summary_text", text: "thinking" }] },
        { type: "message", content: [{ type: "output_text", text: "answer" }] },
      ],
    });

    expect(out.content).toStrictEqual([
      { type: "thinking", thinking: "thinking" },
      { type: "text", text: "answer" },
    ]);
  });

  it("preserves Responses failure as explicit Claude error text", () => {
    const out = openAIResponsesBodyToClaude({
      id: "resp_failed",
      model: "model-a",
      status: "failed",
      error: { message: "model unavailable" },
      usage: { input_tokens: 4, output_tokens: 0 },
    });

    expect(out.stop_reason).toBe("end_turn");
    expect(out.content).toStrictEqual([{ type: "text", text: "[Error] model unavailable" }]);
    expect(out.usage).toStrictEqual({ input_tokens: 4, output_tokens: 0 });
  });

  it("maps incomplete Responses status to Claude max_tokens", () => {
    const out = openAIResponsesBodyToClaude({
      id: "resp_incomplete",
      model: "model-a",
      status: "incomplete",
      incomplete_details: { reason: "max_output_tokens" },
    });

    expect(out.stop_reason).toBe("max_tokens");
    expect(out.content).toStrictEqual([{ type: "text", text: "[Error] max_output_tokens" }]);
  });

  it("converts Responses body to OpenAI chat shape with usage fallback", () => {
    const out = openAIResponsesBodyToOpenAI({
      id: "resp_3",
      created_at: 123,
      model: "model-a",
      output: [{ type: "message", content: [{ type: "output_text", text: "hello" }] }],
    });

    expect(out.object).toBe("chat.completion");
    expect(out.created).toBe(123);
    expect(out.choices[0].message.content).toBe("hello");
    expect(out.usage).toStrictEqual({ prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 });
  });

  it("converts Responses cached usage to coherent OpenAI prompt_tokens_details", () => {
    const out = openAIResponsesBodyToOpenAI({
      id: "resp_4",
      model: "model-a",
      output: [{ type: "message", content: [{ type: "output_text", text: "ok" }] }],
      usage: {
        input_tokens: 107,
        output_tokens: 7,
        cached_tokens: 100,
        cache_creation_input_tokens: 2,
        input_tokens_details: { cached_tokens: 100, cache_creation_tokens: 2 },
      },
    });

    expect(out.usage).toStrictEqual({
      prompt_tokens: 107,
      completion_tokens: 7,
      total_tokens: 114,
      prompt_tokens_details: { cached_tokens: 100, cache_creation_tokens: 2 },
    });
  });

  it("preserves Responses reasoning as OpenAI reasoning_content", () => {
    const out = openAIResponsesBodyToOpenAI({
      id: "resp_5",
      model: "model-a",
      output: [
        { type: "reasoning", summary: [{ type: "summary_text", text: "thinking" }] },
        { type: "message", content: [{ type: "output_text", text: "answer" }] },
      ],
    });

    expect(out.choices[0].message.content).toBe("answer");
    expect(out.choices[0].message.reasoning_content).toBe("thinking");
  });

  it("maps Responses refusal to Claude and OpenAI refusal finish semantics", () => {
    const response = {
      id: "resp_refusal",
      model: "model-a",
      output: [{ type: "message", content: [{ type: "refusal", refusal: "blocked" }] }],
    };

    expect(openAIResponsesBodyToClaude(response).stop_reason).toBe("refusal");
    expect(openAIResponsesBodyToOpenAI(response).choices[0].finish_reason).toBe("content_filter");
  });

  it("keeps a refusal block ahead of the incomplete terminal", () => {
    // Since #1411 a refusal outranks an incomplete terminal: only a body
    // without refusal content is reported as a length cutoff.
    const response = {
      id: "resp_incomplete_refusal",
      model: "model-a",
      status: "incomplete",
      incomplete_details: { reason: "max_output_tokens" },
      output: [{ type: "message", content: [{ type: "refusal", refusal: "blocked" }] }],
    };

    expect(openAIResponsesBodyToClaude(response).stop_reason).toBe("refusal");
    expect(openAIResponsesBodyToOpenAI(response).choices[0].finish_reason).toBe("content_filter");
  });

  it("preserves Responses failure as explicit OpenAI error text", () => {
    const out = openAIResponsesBodyToOpenAI({
      id: "resp_6",
      model: "model-a",
      status: "failed",
      error: { message: "model unavailable" },
    });

    expect(out.choices[0].message.content).toBe("[Error] model unavailable");
    expect(out.choices[0].finish_reason).toBe("stop");
  });

  it("appends Responses terminal text after partial OpenAI content", () => {
    const out = openAIResponsesBodyToOpenAI({
      id: "resp_partial_failed",
      model: "model-a",
      status: "failed",
      error: { message: "model unavailable" },
      output: [{ type: "message", content: [{ type: "output_text", text: "partial" }] }],
    });

    expect(out.choices[0].message.content).toBe("partial\n[Error] model unavailable");
  });

  it("maps incomplete Responses status to OpenAI length finish_reason", () => {
    const out = openAIResponsesBodyToOpenAI({
      id: "resp_7",
      model: "model-a",
      status: "incomplete",
      incomplete_details: { reason: "max_output_tokens" },
    });

    expect(out.choices[0].message.content).toBe("[Error] max_output_tokens");
    expect(out.choices[0].finish_reason).toBe("length");
  });

  it("projects Responses text and usage to Gemini generateContent shape", () => {
    const out = openAIResponsesBodyToGemini({
      id: "resp_gemini_text",
      model: "model-a",
      status: "completed",
      output: [{ type: "message", content: [{ type: "output_text", text: "hello" }] }],
      usage: { input_tokens: 5, output_tokens: 2, total_tokens: 7, input_tokens_details: { cached_tokens: 1 } },
    });

    expect(out.candidates[0].content.parts[0].text).toBe("hello");
    expect(out.candidates[0].finishReason).toBe("STOP");
    expect(out.usageMetadata).toStrictEqual({
      promptTokenCount: 5,
      candidatesTokenCount: 2,
      totalTokenCount: 7,
      cachedContentTokenCount: 1,
    });
    expect(out.responseId).toBe("resp_gemini_text");
    expect("status" in out).toBe(false);
  });

  it("projects Responses function_call to Gemini functionCall part", () => {
    const out = openAIResponsesBodyToGemini({
      id: "resp_gemini_tool",
      status: "completed",
      output: [{
        type: "function_call",
        call_id: "c1",
        name: "lookup",
        arguments: "{\"q\":\"a\"}",
      }],
    });

    // Since #1411 a call that carries a real id keeps it in functionCall.id.
    expect(out.candidates[0].content.parts[0].functionCall).toStrictEqual({
      id: "c1",
      name: "lookup",
      args: { q: "a" },
    });
    expect(out.candidates[0].finishReason).toBe("STOP");
  });

  it("maps incomplete Responses body to Gemini MAX_TOKENS with the tool call", () => {
    const out = openAIResponsesBodyToGemini({
      id: "r",
      status: "incomplete",
      incomplete_details: { reason: "max_output_tokens" },
      output: [{
        type: "function_call",
        call_id: "c1",
        name: "lookup",
        arguments: "{\"q\":\"a\"}",
      }],
    });

    expect(out.candidates[0].finishReason).toBe("MAX_TOKENS");
    expect(out.candidates[0].content.parts[0].functionCall).toStrictEqual({
      id: "c1",
      name: "lookup",
      args: { q: "a" },
    });
  });
});
