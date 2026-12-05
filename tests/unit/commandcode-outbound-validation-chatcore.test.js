// Command Code through chatCore: the outbound validation gate must accept the
// { memory, config, params } envelope that openai-to-commandcode produces.
import "../translator/registerAll.js";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  execute: vi.fn(),
  parseRetryFromErrorMessage: vi.fn(),
  handleStreamingResponse: vi.fn(),
  refreshWithRetry: vi.fn(),
}));

vi.mock("../../open-sse/executors/index.js", () => ({
  getExecutor: vi.fn(() => ({
    noAuth: true,
    execute: mocks.execute,
    refreshCredentials: vi.fn().mockResolvedValue(null),
    parseRetryFromErrorMessage: mocks.parseRetryFromErrorMessage,
  })),
}));

vi.mock("../../open-sse/utils/requestLogger.js", () => ({
  createRequestLogger: vi.fn(async () => ({
    logClientRawRequest: vi.fn(),
    logRawRequest: vi.fn(),
    logTargetRequest: vi.fn(),
    logProviderResponse: vi.fn(),
    logConvertedResponse: vi.fn(),
    logError: vi.fn(),
  })),
}));

vi.mock("../../open-sse/utils/clientDetector.js", () => ({
  detectClientTool: vi.fn(() => null),
  isNativePassthrough: vi.fn(() => false),
  isCodexOriginatedHeaders: vi.fn(() => false),
}));

vi.mock("../../open-sse/utils/bypassHandler.js", () => ({
  handleBypassRequest: vi.fn(() => null),
}));

vi.mock("../../open-sse/utils/streamHandler.js", () => ({
  createStreamController: vi.fn(() => ({
    signal: undefined,
    startTime: Date.now(),
    isConnected: () => true,
    handleComplete: vi.fn(),
    handleError: vi.fn(),
    handleDisconnect: vi.fn(),
    abort: vi.fn(),
  })),
}));

// The core token-refresh module is mocked partially.
//
// The app adapter (src/sse/services/tokenRefresh.js) binds the core export
// shape at module scope — TOKEN_EXPIRY_BUFFER_MS, getRefreshLeadMs and the
// provider refresh functions — and the chat-core app binding
// (src/sse/services/chatCoreRuntime.js) imports that adapter for its frozen
// `refreshRuntime`. A bare factory mock left those bindings undefined, so the
// whole file failed during collection with `No "TOKEN_EXPIRY_BUFFER_MS" export
// is defined on the ... mock` and none of the cases below ran.
//
// Keep the real export shape so the constants, the lead-time helper and the
// error classifiers stay the real ones the app adapter re-exports, and close
// only the retry wrapper: it is the one binding that could reach a provider
// token endpoint. The app adapter itself is not mocked, so its frozen
// `refreshRuntime` keeps the real app callbacks bound to the chat core; the
// mocked executor accepts the refresh boundary instead, so those callbacks
// stay offline.
vi.mock("../../open-sse/services/tokenRefresh.js", async (importOriginal) => ({
  ...(await importOriginal()),
  refreshWithRetry: mocks.refreshWithRetry,
}));

vi.mock("../../open-sse/providers/capabilities.js", async (importOriginal) => ({
  ...(await importOriginal()),
  getCapabilitiesForModel: vi.fn(() => ({})),
  // Unknown limits: the preflight must stay out of the way of these tests.
  resolveModelLimits: vi.fn(() => ({ contextWindow: 0, maxOutput: 0, known: false, source: "default" })),
}));

vi.mock("../../open-sse/translator/concerns/modality.js", () => ({
  stripUnsupportedModalities: vi.fn(() => false),
  hasMediaBlocks: vi.fn(() => false),
}));

vi.mock("../../open-sse/translator/concerns/prefetch.js", () => ({
  prefetchRemoteImages: vi.fn(async () => 0),
}));

vi.mock("../../open-sse/handlers/chatCore/requestDetail.js", () => ({
  buildRequestDetail: vi.fn((d) => d),
  extractRequestConfig: vi.fn((body, stream) => ({ body, stream })),
  extractUsageFromResponse: vi.fn(() => ({ prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 })),
  saveUsageStats: vi.fn(),
}));

vi.mock("../../open-sse/utils/error.js", () => ({
  createErrorResult: vi.fn((status, message) => ({ success: false, status, error: message })),
  formatProviderError: vi.fn((error) => error?.message || String(error)),
  parseUpstreamError: vi.fn(async () => ({ statusCode: 429, message: "quota", resetsAtMs: undefined })),
}));

vi.mock("../../open-sse/handlers/chatCore/streamingHandler.js", () => ({
  buildOnStreamComplete: vi.fn(() => vi.fn()),
  handleStreamingResponse: mocks.handleStreamingResponse,
}));

vi.mock("@/lib/usageDb.js", () => ({
  trackPendingRequest: vi.fn(),
  appendRequestLog: vi.fn(() => Promise.resolve()),
  saveRequestDetail: vi.fn(() => Promise.resolve()),
  finishActiveSession: vi.fn(),
}));

const { handleAppChatCore: handleChatCore, chatCoreRuntime } = await import("../../src/sse/services/chatCoreRuntime.js");
const { validateOutboundPayload } = await import("../../open-sse/translator/validate.js");
const { FORMATS } = await import("../../open-sse/translator/formats.js");
const { HTTP_STATUS } = await import("../../open-sse/config/runtimeConfig.js");
const { ROLE } = await import("../../open-sse/translator/schema/index.js");

function chatCoreOptions(messages) {
  const body = { model: "commandcode/deepseek/deepseek-v4-flash", stream: true, messages };
  return {
    body,
    modelInfo: { provider: "commandcode", model: "deepseek/deepseek-v4-flash" },
    credentials: { apiKey: "user_test", connectionId: "cc-conn", providerSpecificData: {} },
    clientRawRequest: { endpoint: "/v1/chat/completions", body, headers: { accept: "text/event-stream" } },
    connectionId: "cc-conn",
    log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  };
}

describe("Command Code outbound validation in chatCore", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.handleStreamingResponse.mockImplementation(async ({ providerResponse }) => ({ success: true, response: providerResponse }));
    mocks.execute.mockResolvedValue({
      response: new Response("data: [DONE]\n\n", { status: 200, headers: { "Content-Type": "text/event-stream" } }),
      url: "https://api.commandcode.ai/alpha/generate",
      headers: {},
      transformedBody: null,
    });
  });

  it("dispatches the envelope instead of rejecting it with 400", async () => {
    const result = await handleChatCore(chatCoreOptions([
      { role: "user", content: "run pwd" },
      { role: "assistant", content: null, tool_calls: [{ id: "call_1", type: "function", function: { name: "Bash", arguments: '{"command":"pwd"}' } }] },
      { role: "tool", tool_call_id: "call_1", content: "/tmp" },
    ]));

    expect(result.status).not.toBe(400);
    expect(mocks.execute).toHaveBeenCalledTimes(1);
    const sent = mocks.execute.mock.calls[0][0].body;
    expect(sent.params.messages.map((message) => message.role)).toEqual(["user", "assistant", "tool"]);
  });

  it("answers a malformed tool history with 400 instead of throwing", async () => {
    const result = await handleChatCore(chatCoreOptions([
      { role: "user", content: "hi" },
      { role: "assistant", content: null, tool_calls: [{ id: "call_1", type: "function", function: { name: "Bash", arguments: "{not json" } }] },
      { role: "tool", tool_call_id: "call_1", content: "/tmp" },
    ]));

    expect(result).toMatchObject({ success: false, status: 400 });
    expect(result.error).toContain("invalid arguments");
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it.each([true, false])("returns 400 before dispatching a capped Kiro request (stream=%s)", async (stream) => {
    const options = chatCoreOptions([{ role: ROLE.USER, content: "hi" }]);
    options.modelInfo = { provider: "kiro", model: "claude-sonnet-4.5" };
    options.body.model = "kiro/claude-sonnet-4.5";
    options.body.stream = stream;
    options.body.max_completion_tokens = 100;

    const result = await handleChatCore(options);

    expect(result).toMatchObject({
      success: false,
      status: HTTP_STATUS.BAD_REQUEST,
      error: expect.stringContaining("Kiro cannot enforce max_completion_tokens"),
    });
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it("still rejects an envelope with no params.messages", () => {
    expect(validateOutboundPayload(FORMATS.COMMANDCODE, { params: { model: "m", messages: [] } })).toMatchObject({ ok: false });
    expect(validateOutboundPayload(FORMATS.COMMANDCODE, { messages: [{ role: "user", content: "x" }] })).toMatchObject({ ok: false });
  });

  // Regression for the faithful boundary this suite depends on. The core
  // token-refresh module is mocked partially, so the real constants, the real
  // lead-time helper and the real error classifiers must survive the mock and
  // keep flowing into the app adapter's re-exports. A future re-narrowing of
  // that mock to a bare factory would break collection of this whole file
  // again, so pin the shape that is actually required.
  it("keeps the real refresh export shape behind the single closed seam", async () => {
    const coreRefresh = await import("../../open-sse/services/tokenRefresh.js");
    const appRefresh = await import("../../src/sse/services/tokenRefresh.js");

    // Real constants and real helpers, not placeholders.
    expect(coreRefresh.TOKEN_EXPIRY_BUFFER_MS).toBe(5 * 60 * 1000);
    expect(appRefresh.TOKEN_EXPIRY_BUFFER_MS).toBe(coreRefresh.TOKEN_EXPIRY_BUFFER_MS);
    expect(coreRefresh.getRefreshLeadMs("unknown-provider")).toBe(coreRefresh.TOKEN_EXPIRY_BUFFER_MS);
    expect(coreRefresh.isUnrecoverableRefreshError({ error: "unrecoverable_refresh_error" })).toBe(true);
    expect(vi.isMockFunction(coreRefresh.TOKEN_EXPIRY_BUFFER_MS)).toBe(false);
    expect(vi.isMockFunction(coreRefresh.getRefreshLeadMs)).toBe(false);

    // Exactly one seam is closed: the retry wrapper that could reach a
    // provider token endpoint.
    expect(coreRefresh.refreshWithRetry).toBe(mocks.refreshWithRetry);
    expect(vi.isMockFunction(coreRefresh.refreshWithRetry)).toBe(true);

    // The app adapter is not mocked, so the chat core still binds the real
    // frozen runtime and the app-owned callbacks stay reachable.
    expect(Object.isFrozen(appRefresh.refreshRuntime)).toBe(true);
    expect(appRefresh.runtimeOptions.runtime).toBe(appRefresh.refreshRuntime);
    expect(chatCoreRuntime.refreshRuntime).toBe(appRefresh.refreshRuntime);
  });
});
