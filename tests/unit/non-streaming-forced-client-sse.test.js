import { chatCoreRuntime } from "../../src/sse/services/chatCoreRuntime.js";
// Guards handleNonStreamingResponse's synthetic SSE fallback (forced non-streaming
// providers whose client asked for streaming). Previously always emitted raw OpenAI
// chat.completion.chunk frames regardless of client format, breaking non-OpenAI
// clients (e.g. Claude Messages API streaming) whose SSE parsers expect
// `event: content_block_delta` etc. See review PRRT_kwDOTM9Pps6OxECd.
import { describe, expect, it, vi } from "vitest";
import "../translator/registerAll.js";
import { handleNonStreamingResponse, translateNonStreamingResponse } from "../../open-sse/handlers/chatCore/nonStreamingHandler.js";
import { handleForcedSSEToJson } from "../../open-sse/handlers/chatCore/sseToJsonHandler.js";
import { FORMATS } from "../../open-sse/translator/formats.js";
import { getDefaultModel } from "../../open-sse/config/providerModels.js";
import { PROVIDERS } from "../../open-sse/config/providers.js";
import { INCOHERENT_NON_STREAMING_RESPONSE_MESSAGE } from "../../open-sse/config/errorConfig.js";
import { REASONING_HEADER } from "../../open-sse/config/runtimeConfig.js";
import { CLAUDE_BLOCK } from "../../open-sse/translator/schema/blocks.js";
import { CLAUDE_STOP, GEMINI_FINISH, OPENAI_FINISH } from "../../open-sse/translator/schema/finishReasons.js";
import { GEMINI_ROLE, ROLE } from "../../open-sse/translator/schema/roles.js";

vi.mock("@/lib/usageDb.js", () => ({
  appendRequestLog: vi.fn(() => Promise.resolve()),
  saveRequestDetail: vi.fn(() => Promise.resolve()),
  saveRequestUsage: vi.fn(() => Promise.resolve()),
}));

const GALADRIEL_MODEL = getDefaultModel("galadriel");
const ROUTED_MODEL = "MiniMax-M3";
const GEMINI_MODELS = {
  [FORMATS.GEMINI]: getDefaultModel("gemini"),
  [FORMATS.ANTIGRAVITY]: getDefaultModel("ag"),
};

function makeProviderResponse(body) {
  const clone = JSON.parse(JSON.stringify(body));
  return {
    headers: new Map([["content-type", "application/json"]]),
    text: () => Promise.resolve(JSON.stringify(clone)),
    json: () => Promise.resolve(clone),
    status: 200,
    statusText: "OK",
  };
}

function baseOptions(overrides) {
  return {
    provider: "galadriel",
    model: "galadriel-latest",
    body: { model: "galadriel-latest", messages: [] },
    stream: false,
    streamToClient: true,
    requestStartTime: Date.now(),
    reqLogger: { logProviderResponse: vi.fn(), logConvertedResponse: vi.fn() },
    toolNameMap: null,
    trackDone: vi.fn(),
    appendLog: vi.fn(),
    ...overrides,
  };
}

describe("handleNonStreamingResponse: synthetic SSE respects client format", () => {
  const openaiCompletion = {
    id: "chatcmpl-abc",
    object: "chat.completion",
    created: 123,
    model: "galadriel-latest",
    choices: [{ index: 0, message: { role: "assistant", content: "hello" }, finish_reason: "stop" }],
    usage: { prompt_tokens: 2, completion_tokens: 3, total_tokens: 5 },
  };

  it("emits OpenAI chat.completion.chunk SSE frames for an OpenAI client", async () => {
    const result = await handleNonStreamingResponse({ ...(baseOptions({
      providerResponse: makeProviderResponse(openaiCompletion),
      sourceFormat: FORMATS.OPENAI,
      targetFormat: FORMATS.OPENAI,
    })), runtime: chatCoreRuntime });
    const text = await result.response.text();

    expect(text).toContain("data: ");
    expect(text).toContain("chat.completion.chunk");
    expect(text).toContain("\"content\":\"hello\"");
    expect(text).toContain("data: [DONE]");
  });

  it("emits Claude-format SSE events (not raw OpenAI chunks) for a Claude client", async () => {
    const result = await handleNonStreamingResponse({ ...(baseOptions({
      providerResponse: makeProviderResponse(openaiCompletion),
      sourceFormat: FORMATS.CLAUDE,
      targetFormat: FORMATS.OPENAI,
    })), runtime: chatCoreRuntime });
    const text = await result.response.text();

    // Claude SSE frames are named events, never raw chat.completion.chunk objects.
    expect(text).toContain("event: content_block_delta");
    expect(text).toContain("event: message_stop");
    expect(text).not.toContain("chat.completion.chunk");
    expect(text).toContain("hello");
  });

  it("preserves OpenAI usage in synthesized Claude message_delta", async () => {
    const result = await handleNonStreamingResponse({ ...(baseOptions({
      providerResponse: makeProviderResponse(openaiCompletion),
      sourceFormat: FORMATS.CLAUDE,
      targetFormat: FORMATS.OPENAI,
    })), runtime: chatCoreRuntime });
    const text = await result.response.text();

    const messageDelta = text.split("\n\n")
      .map(frame => frame.replace(/^event: message_delta\ndata: /, ""))
      .find(line => line.startsWith("{"));
    expect(messageDelta).toBeDefined();
    const parsed = JSON.parse(messageDelta);
    expect(parsed.delta).toBeDefined();
    expect(parsed.usage).toEqual({ input_tokens: 2, output_tokens: 3 });
  });

  it("omits OpenAI-style [DONE] sentinel for Claude clients", async () => {
    const result = await handleNonStreamingResponse({ ...(baseOptions({
      providerResponse: makeProviderResponse(openaiCompletion),
      sourceFormat: FORMATS.CLAUDE,
      targetFormat: FORMATS.OPENAI,
    })), runtime: chatCoreRuntime });
    const text = await result.response.text();

    expect(text).toContain("event: message_stop");
    expect(text).not.toContain("data: [DONE]");
  });

  it("omits OpenAI-style [DONE] sentinel for Gemini-family clients", async () => {
    const geminiFamily = [FORMATS.GEMINI, FORMATS.ANTIGRAVITY, FORMATS.GEMINI_CLI, FORMATS.VERTEX];
    for (const sourceFormat of geminiFamily) {
      const result = await handleNonStreamingResponse({ ...(baseOptions({
        providerResponse: makeProviderResponse(openaiCompletion),
        sourceFormat,
        targetFormat: FORMATS.OPENAI,
      })), runtime: chatCoreRuntime });
      const text = await result.response.text();
      expect(text, `${sourceFormat} should not emit OpenAI [DONE]`).not.toContain("data: [DONE]");
    }
  });

  it("preserves native Gemini-family candidates, inline data, and metadata", async () => {
    const native = {
      candidates: [{
        content: {
          role: "model",
          parts: [
            { text: "native answer" },
            { inlineData: { mimeType: "application/pdf", data: "JVBERi0=" } },
          ],
        },
        finishReason: "STOP",
      }],
      usageMetadata: { promptTokenCount: 2, candidatesTokenCount: 3, totalTokenCount: 5 },
    };
    for (const sourceFormat of [FORMATS.GEMINI, FORMATS.GEMINI_CLI, FORMATS.VERTEX]) {
      const result = await handleNonStreamingResponse({ ...(baseOptions({
        providerResponse: makeProviderResponse(native),
        sourceFormat,
        targetFormat: sourceFormat,
      })), runtime: chatCoreRuntime });
      const text = await result.response.text();
      expect(text).toContain("native answer");
      expect(text).toContain("inlineData");
      expect(text).toContain("JVBERi0=");
      expect(text).toContain("usageMetadata");
      expect(text).not.toContain("chat.completion.chunk");
      expect(text).not.toContain("data: [DONE]");
    }

    const wrapped = { response: native };
    const result = await handleNonStreamingResponse({ ...(baseOptions({
      providerResponse: makeProviderResponse(wrapped),
      sourceFormat: FORMATS.ANTIGRAVITY,
      targetFormat: FORMATS.ANTIGRAVITY,
    })), runtime: chatCoreRuntime });
    const text = await result.response.text();
    expect(text).toContain("native answer");
    expect(text).toContain("inlineData");
    expect(text).not.toContain("chat.completion.chunk");
  });

  it("preserves reasoning content when synthesizing Claude SSE", async () => {
    const reasoningCompletion = {
      ...openaiCompletion,
      choices: [{
        index: 0,
        message: {
          role: "assistant",
          reasoning_content: "I think therefore I am",
          content: "therefore I am",
        },
        finish_reason: "stop",
      }],
      usage: { prompt_tokens: 4, completion_tokens: 6, total_tokens: 10 },
    };
    const result = await handleNonStreamingResponse({ ...(baseOptions({
      providerResponse: makeProviderResponse(reasoningCompletion),
      sourceFormat: FORMATS.CLAUDE,
      targetFormat: FORMATS.OPENAI,
    })), runtime: chatCoreRuntime });
    const text = await result.response.text();

    expect(text).toContain("event: content_block_start");
    expect(text).toContain("thinking_delta");
    expect(text).toContain("I think therefore I am");
    expect(text).toContain("event: content_block_delta");
    expect(text).toContain("therefore I am");
  });

  it("keeps reasoning_content by default and strips it only on direct-response opt-out", async () => {
    const completion = {
      ...openaiCompletion,
      choices: [{
        index: 0,
        message: { role: "assistant", reasoning_content: "private work", content: "answer" },
        finish_reason: "stop",
      }],
    };
    const request = async (headers = {}) => {
      const result = await handleNonStreamingResponse({ ...(baseOptions({
        providerResponse: makeProviderResponse(completion),
        sourceFormat: FORMATS.OPENAI,
        targetFormat: FORMATS.OPENAI,
        streamToClient: false,
        clientRawRequest: { endpoint: "/v1/chat/completions", headers },
      })), runtime: chatCoreRuntime });
      return (await result.response.json()).choices[0].message;
    };

    await expect(request()).resolves.toHaveProperty("reasoning_content", "private work");
    await expect(request({ [REASONING_HEADER]: "off" })).resolves.not.toHaveProperty("reasoning_content");
  });

  it("extracts <think> reasoning into reasoning_content for OpenAI non-streaming clients", async () => {
    const thinkCompletion = {
      ...openaiCompletion,
      choices: [{
        index: 0,
        message: {
          role: "assistant",
          content: "<think>planning step</think>visible answer",
        },
        finish_reason: "stop",
      }],
    };
    const result = await handleNonStreamingResponse({ ...(baseOptions({
      providerResponse: makeProviderResponse(thinkCompletion),
      provider: "minimax-cn",
      model: "MiniMax-M3",
      body: { model: "MiniMax-M3", messages: [] },
      sourceFormat: FORMATS.OPENAI,
      targetFormat: FORMATS.OPENAI,
      streamToClient: false,
    })), runtime: chatCoreRuntime });
    const body = await result.response.json();
    const msg = body.choices[0].message;
    expect(msg.reasoning_content).toBe("planning step");
    expect(msg.content).toBe("visible answer");
  });

  it("preserves routed Claude metadata, mixed content order, and reasoning usage", async () => {
    const thinkCompletion = {
      ...openaiCompletion,
      id: "chatcmpl-combo-response",
      model: "upstream-model",
      choices: [{
        index: 0,
        message: { role: ROLE.ASSISTANT, reasoning_content: "planning step", content: "visible answer" },
        finish_reason: OPENAI_FINISH.STOP,
      }],
      usage: {
        prompt_tokens: 4,
        completion_tokens: 7,
        total_tokens: 11,
        completion_tokens_details: { reasoning_tokens: 5 },
        prompt_tokens_details: { cached_tokens: 3 },
      },
    };
    const result = await handleNonStreamingResponse({ ...(baseOptions({
      providerResponse: makeProviderResponse(thinkCompletion),
      provider: "minimax-cn",
      model: ROUTED_MODEL,
      body: { model: ROUTED_MODEL, messages: [] },
      sourceFormat: FORMATS.CLAUDE,
      targetFormat: FORMATS.OPENAI,
      streamToClient: false,
    })), runtime: chatCoreRuntime });
    const body = await result.response.json();
    expect(body).toMatchObject({
      id: "msg_combo-response",
      type: "message",
      role: ROLE.ASSISTANT,
      model: ROUTED_MODEL,
      stop_reason: CLAUDE_STOP.END_TURN,
    });
    expect(body.id).toMatch(/^msg_/);
    expect(body.content).toEqual([
      { type: CLAUDE_BLOCK.THINKING, thinking: "planning step" },
      { type: CLAUDE_BLOCK.TEXT, text: "visible answer" },
    ]);
    // #2753: OpenAI counts the reasoning subset INSIDE completion_tokens, so the
    // Claude output total is the completion total (7) itself. Adding the 5
    // reasoning tokens on top of it reported 12 and billed them twice.
    expect(body.usage).toEqual({ input_tokens: 1, output_tokens: 7, cache_read_input_tokens: 3 });
  });

  it("passes an existing Claude message through the full handler unchanged", async () => {
    const claudeMessage = {
      id: "msg-native",
      type: "message",
      role: ROLE.ASSISTANT,
      model: "claude-native",
      content: [{ type: CLAUDE_BLOCK.TEXT, text: "native answer" }],
      stop_reason: CLAUDE_STOP.END_TURN,
      usage: { input_tokens: 2, output_tokens: 3 },
    };
    const result = await handleNonStreamingResponse({ ...(baseOptions({
      providerResponse: makeProviderResponse(claudeMessage),
      sourceFormat: FORMATS.CLAUDE,
      targetFormat: FORMATS.CLAUDE,
      streamToClient: false,
    })), runtime: chatCoreRuntime });
    const response = await result.response.json();

    expect(response.id).toBe(claudeMessage.id);
    expect(response.model).toBe(claudeMessage.model);
    expect(response.content).toEqual(claudeMessage.content);
    expect(response.stop_reason).toBe(claudeMessage.stop_reason);
    expect(response.usage).toEqual(claudeMessage.usage);
  });

  it("rejects an upstream response with no choices through the full handler", async () => {
    const upstreamResponse = { id: "chatcmpl-empty" };
    const options = baseOptions({
      providerResponse: makeProviderResponse(upstreamResponse),
      sourceFormat: FORMATS.CLAUDE,
      targetFormat: FORMATS.OPENAI,
      streamToClient: false,
    });

    const result = await handleNonStreamingResponse({ ...(options), runtime: chatCoreRuntime });

    expect(result.success).toBe(false);
    expect(result.status).toBe(502);
    expect(result.error).toBe(INCOHERENT_NON_STREAMING_RESPONSE_MESSAGE);
    expect(options.trackDone).toHaveBeenCalledOnce();
  });

  it("validates before running the SenseNova response normalizer", async () => {
    const normalizeResponse = vi.spyOn(PROVIDERS.sensenova, "normalizeResponse");
    try {
      const malformed = await handleNonStreamingResponse({ ...(baseOptions({
        providerResponse: makeProviderResponse({}),
        provider: "sensenova",
        sourceFormat: FORMATS.OPENAI,
        targetFormat: FORMATS.OPENAI,
        streamToClient: false,
      })), runtime: chatCoreRuntime });

      expect(malformed.success).toBe(false);
      expect(malformed.status).toBe(502);
      expect(malformed.error).toBe(INCOHERENT_NON_STREAMING_RESPONSE_MESSAGE);
      expect(normalizeResponse).not.toHaveBeenCalled();

      const valid = await handleNonStreamingResponse({ ...(baseOptions({
        providerResponse: makeProviderResponse({
          choices: [{ message: { role: "assistant", content: "", reasoning: "why" }, finish_reason: "stop" }],
        }),
        provider: "sensenova",
        sourceFormat: FORMATS.OPENAI,
        targetFormat: FORMATS.OPENAI,
        streamToClient: false,
      })), runtime: chatCoreRuntime });

      expect(valid.success).toBe(true);
      expect(normalizeResponse).toHaveBeenCalledOnce();
      expect((await valid.response.json()).choices[0].message.reasoning_content).toBe("why");
    } finally {
      normalizeResponse.mockRestore();
    }
  });

  it("normalizes NVIDIA message.reasoning on OpenAI passthrough", () => {
    const body = {
      choices: [{ message: { role: "assistant", content: "42", reasoning: "think step by step" }, finish_reason: "stop" }],
    };

    expect(translateNonStreamingResponse(body, FORMATS.OPENAI, FORMATS.OPENAI).choices[0].message).toEqual({
      role: "assistant",
      content: "42",
      reasoning_content: "think step by step",
    });
  });

  it("synthesizes extracted reasoning into SSE exactly once", async () => {
    const thinkCompletion = {
      ...openaiCompletion,
      model: "MiniMax-M3",
      choices: [{
        index: 0,
        message: { role: "assistant", content: "<think>once only</think>visible answer" },
        finish_reason: "stop",
      }],
    };
    const result = await handleNonStreamingResponse({ ...(baseOptions({
      providerResponse: makeProviderResponse(thinkCompletion),
      provider: "minimax",
      model: "MiniMax-M3",
      body: { model: "MiniMax-M3", messages: [] },
      sourceFormat: FORMATS.OPENAI,
      targetFormat: FORMATS.OPENAI,
      streamToClient: true,
    })), runtime: chatCoreRuntime });
    const text = await result.response.text();
    expect(text.match(/once only/g)).toHaveLength(1);
    expect(text).toContain('"reasoning_content":"once only"');
    expect(text).toContain('"content":"visible answer"');
    expect(text).not.toContain("<think>");
  });

  it("preserves every MiniMax choice when synthesizing OpenAI SSE", async () => {
    const multiChoice = {
      ...openaiCompletion,
      model: "MiniMax-M3",
      choices: [
        {
          index: 0,
          message: { role: "assistant", content: "<think>zero reason</think>zero answer" },
          finish_reason: "stop",
        },
        {
          index: 1,
          message: { role: "assistant", content: "<think>one reason</think>one answer" },
          finish_reason: "length",
        },
      ],
    };
    const result = await handleNonStreamingResponse({ ...(baseOptions({
      providerResponse: makeProviderResponse(multiChoice),
      provider: "minimax",
      model: "MiniMax-M3",
      body: { model: "MiniMax-M3", messages: [] },
      sourceFormat: FORMATS.OPENAI,
      targetFormat: FORMATS.OPENAI,
      streamToClient: true,
    })), runtime: chatCoreRuntime });
    const objects = (await result.response.text()).split("\n")
      .filter(line => line.startsWith("data:") && line.slice(5).trim() !== "[DONE]")
      .map(line => JSON.parse(line.slice(5).trim()));
    const collect = (index, field) => objects
      .flatMap(object => object.choices || [])
      .filter(choice => choice.index === index)
      .map(choice => choice.delta?.[field] || "")
      .join("");

    expect(collect(0, "reasoning_content")).toBe("zero reason");
    expect(collect(0, "content")).toBe("zero answer");
    expect(collect(1, "reasoning_content")).toBe("one reason");
    expect(collect(1, "content")).toBe("one answer");
    const terminal = objects.find(object => object.choices?.some(choice => choice.finish_reason));
    expect(terminal.choices).toMatchObject([
      { index: 0, finish_reason: "stop" },
      { index: 1, finish_reason: "length" },
    ]);
  });

  it("leaves literal tags visible for providers without the response quirk", async () => {
    const literalCompletion = {
      ...openaiCompletion,
      choices: [{
        index: 0,
        message: { role: "assistant", content: "<think>visible literal</think>answer" },
        finish_reason: "stop",
      }],
    };
    const result = await handleNonStreamingResponse({ ...(baseOptions({
      providerResponse: makeProviderResponse(literalCompletion),
      sourceFormat: FORMATS.OPENAI,
      targetFormat: FORMATS.OPENAI,
      streamToClient: false,
    })), runtime: chatCoreRuntime });
    const message = (await result.response.json()).choices[0].message;
    expect(message.content).toBe("<think>visible literal</think>answer");
    expect(message.reasoning_content).toBeUndefined();
  });

  it("preserves native structured reasoning for configured M3 responses", async () => {
    const nativeCompletion = {
      ...openaiCompletion,
      model: "MiniMax-M3",
      choices: [{
        index: 0,
        message: { role: "assistant", content: "visible answer", reasoning_content: "native reasoning" },
        finish_reason: "stop",
      }],
    };
    const result = await handleNonStreamingResponse({ ...(baseOptions({
      providerResponse: makeProviderResponse(nativeCompletion),
      provider: "minimax",
      model: "MiniMax-M3",
      body: { model: "MiniMax-M3", messages: [] },
      sourceFormat: FORMATS.OPENAI,
      targetFormat: FORMATS.OPENAI,
      streamToClient: false,
    })), runtime: chatCoreRuntime });
    const message = (await result.response.json()).choices[0].message;
    expect(message).toEqual({ role: "assistant", content: "visible answer", reasoning_content: "native reasoning" });
  });
  it("preserves wrapped Antigravity text and inlineData in native SSE", async () => {
    const responseBody = { response: { candidates: [{ content: { parts: [
      { text: "wrapped caption" },
      { inlineData: { mimeType: "image/png", data: "d3JhcHBlZA==" } },
    ] }, finishReason: "STOP" }] } };
    const result = await handleNonStreamingResponse({ ...(baseOptions({
      providerResponse: makeProviderResponse(responseBody),
      sourceFormat: FORMATS.ANTIGRAVITY,
      targetFormat: FORMATS.ANTIGRAVITY,
    })), runtime: chatCoreRuntime });
    const text = await result.response.text();
    expect(text).toContain("wrapped caption");
    expect(text).toContain("d3JhcHBlZA==");
  });

  it("still returns the client-shaped Claude JSON body (not SSE) for a real non-streaming request", async () => {
    // streamToClient:false — same sourceFormat/targetFormat as the SSE test
    // above, but the client actually asked for JSON. Guards that forcing the
    // OpenAI-normalized intermediate for SSE synthesis didn't leak into the
    // ordinary non-streaming Claude-client path (which must still return the
    // translated Claude message shape, not the OpenAI intermediate).
    const result = await handleNonStreamingResponse({ ...(baseOptions({
      providerResponse: makeProviderResponse(openaiCompletion),
      sourceFormat: FORMATS.CLAUDE,
      targetFormat: FORMATS.OPENAI,
      streamToClient: false,
    })), runtime: chatCoreRuntime });
    expect(result.response.headers.get("Content-Type")).toBe("application/json");
    const body = await result.response.json();
    expect(body.type).toBe("message");
    expect(body.content).toEqual([{ type: "text", text: "hello" }]);
  });

  it("returns Claude JSON when an OpenAI upstream forces SSE", async () => {
    const chunks = [
      {
        id: "chatcmpl-forced",
        object: "chat.completion.chunk",
        created: 123,
        model: "upstream-forced-model",
        choices: [{
          index: 0,
          delta: { role: "assistant", reasoning_content: "considering" },
          finish_reason: null,
        }],
      },
      {
        id: "chatcmpl-forced",
        object: "chat.completion.chunk",
        created: 123,
        model: "upstream-forced-model",
        choices: [{ index: 0, delta: { content: "forced answer" }, finish_reason: null }],
      },
      {
        id: "chatcmpl-forced",
        object: "chat.completion.chunk",
        created: 123,
        model: "upstream-forced-model",
        choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
        usage: {
          prompt_tokens: 4,
          completion_tokens: 7,
          total_tokens: 11,
          completion_tokens_details: { reasoning_tokens: 5 },
        },
      },
    ];
    const raw = `${chunks.map((chunk) => `data: ${JSON.stringify(chunk)}`).join("\n\n")}\n\ndata: [DONE]\n\n`;
    const result = await handleForcedSSEToJson({ runtime: chatCoreRuntime,
      providerResponse: new Response(raw, { headers: { "content-type": "text/event-stream" } }),
      sourceFormat: FORMATS.CLAUDE,
      targetFormat: FORMATS.OPENAI,
      provider: "galadriel",
      model: ROUTED_MODEL,
      body: { model: ROUTED_MODEL, messages: [], stream: false },
      stream: false,
      translatedBody: null,
      finalBody: null,
      requestStartTime: Date.now(),
      connectionId: "connection-test",
      apiKey: null,
      clientRawRequest: { endpoint: "/v1/messages" },
      onRequestSuccess: vi.fn(() => Promise.resolve()),
      trackDone: vi.fn(),
      appendLog: vi.fn(),
      toolNameMap: null,
      reqTag: "test",
      log: null,
      usageEventId: "usage-test",
      terminalProvenance: "upstream",
    });

    expect(result.response.headers.get("Content-Type")).toBe("application/json");
    const responseBody = await result.response.json();
    expect(responseBody).toMatchObject({
      id: "msg_forced",
      type: "message",
      role: ROLE.ASSISTANT,
      model: ROUTED_MODEL,
      stop_reason: CLAUDE_STOP.END_TURN,
    });
    expect(responseBody.content).toEqual([
      { type: CLAUDE_BLOCK.THINKING, thinking: "considering" },
      { type: CLAUDE_BLOCK.TEXT, text: "forced answer" },
    ]);
    expect(responseBody.usage).toEqual({ input_tokens: 4, output_tokens: 12 });
  });

  it.each([FORMATS.GEMINI, FORMATS.ANTIGRAVITY])(
    "returns Claude JSON for a Claude client routed through a %s provider",
    async (targetFormat) => {
      const providerBody = {
        candidates: [{
          content: { role: GEMINI_ROLE.MODEL, parts: [{ text: "combo answer" }] },
          finishReason: GEMINI_FINISH.STOP,
          index: 0,
        }],
        usageMetadata: { promptTokenCount: 4, candidatesTokenCount: 2, totalTokenCount: 6 },
        modelVersion: GEMINI_MODELS[targetFormat],
        responseId: "combo-response",
      };
      const result = await handleNonStreamingResponse({ ...(baseOptions({
        providerResponse: makeProviderResponse(providerBody),
        sourceFormat: FORMATS.CLAUDE,
        targetFormat,
        streamToClient: false,
      })), runtime: chatCoreRuntime });

      const responseBody = await result.response.json();
      expect(responseBody.type).toBe("message");
      expect(responseBody.content).toEqual([{ type: CLAUDE_BLOCK.TEXT, text: "combo answer" }]);
      expect(responseBody.stop_reason).toBe(CLAUDE_STOP.END_TURN);
      expect(responseBody.usage).toEqual({ input_tokens: 4, output_tokens: 2 });
      expect(responseBody.choices).toBeUndefined();
    },
  );

  it("normalizes Claude usage and tool terminal semantics for an OpenAI stream", async () => {
    const claudeCompletion = {
      id: "msg-claude",
      type: "message",
      role: "assistant",
      model: "claude-test",
      content: [
        { type: "thinking", thinking: "considering" },
        { type: "text", text: "calling tool" },
        { type: "tool_use", id: "toolu_1", name: "lookup", input: { q: "x" } },
      ],
      stop_reason: "tool_use",
      usage: { input_tokens: 5, output_tokens: 7 },
    };
    const result = await handleNonStreamingResponse({ ...(baseOptions({
      providerResponse: makeProviderResponse(claudeCompletion),
      sourceFormat: FORMATS.OPENAI,
      targetFormat: FORMATS.CLAUDE,
    })), runtime: chatCoreRuntime });
    const text = await result.response.text();

    expect(text).toContain("considering");
    expect(text).toContain("calling tool");
    expect(text).toContain('"name":"lookup"');
    expect(text).toContain('"finish_reason":"tool_calls"');
    expect(text).toContain('"prompt_tokens":5');
    expect(text).toContain('"completion_tokens":7');
    expect(text).not.toContain('"input_tokens":5');
    expect(text).toContain("data: [DONE]");
  });
});
