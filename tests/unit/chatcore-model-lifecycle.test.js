import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FORMATS } from "../../open-sse/translator/formats.js";

const mocks = vi.hoisted(() => ({
  execute: vi.fn(),
  handleNonStreamingResponse: vi.fn(),
  startTrace: vi.fn(() => "trace-lifecycle"),
  record: vi.fn(),
  finishTrace: vi.fn(),
  createRequestLogger: vi.fn(async () => ({
    logClientRawRequest: vi.fn(), logRawRequest: vi.fn(), logTargetRequest: vi.fn(),
    logProviderResponse: vi.fn(), logConvertedResponse: vi.fn(), logError: vi.fn(),
  })),
}));

vi.mock("../../open-sse/executors/index.js", () => ({
  getExecutor: vi.fn(() => ({ noAuth: false, execute: mocks.execute })),
}));
vi.mock("../../open-sse/utils/requestLogger.js", () => ({
  createRequestLogger: mocks.createRequestLogger,
}));
vi.mock("open-sse/providers/shared.js", async (importOriginal) => ({
  ...(await importOriginal()),
  ANTIGRAVITY_OAUTH_CLIENT: {},
  GOOGLE_OAUTH_CLIENT: {},
  CLAUDE_CLI_SPOOF_HEADERS: {},
}));
vi.mock("open-sse/providers/index.js", async (importOriginal) => ({
  ...(await importOriginal()),
  PROVIDER_OAUTH: {},
}));
vi.mock("../../open-sse/utils/bypassHandler.js", () => ({ handleBypassRequest: vi.fn(() => null) }));
vi.mock("../../open-sse/utils/clientDetector.js", () => ({
  detectClientTool: vi.fn(() => null), isNativePassthrough: vi.fn(() => false),
  isCodexOriginatedHeaders: vi.fn(() => false),
}));
vi.mock("../../open-sse/utils/streamHandler.js", () => ({
  createStreamController: vi.fn(() => ({ signal: undefined, startTime: Date.now(), isConnected: () => true, handleComplete: vi.fn(), handleError: vi.fn(), handleDisconnect: vi.fn(), abort: vi.fn() })),
}));
vi.mock("../../open-sse/handlers/chatCore/streamingHandler.js", () => ({ buildOnStreamComplete: vi.fn(() => vi.fn()), handleStreamingResponse: vi.fn() }));
vi.mock("../../open-sse/handlers/chatCore/nonStreamingHandler.js", () => ({ handleNonStreamingResponse: mocks.handleNonStreamingResponse }));
vi.mock("../../open-sse/handlers/chatCore/proxyTimeline.js", () => ({
  startTrace: mocks.startTrace,
  record: mocks.record,
  finishTrace: mocks.finishTrace,
  attachClientFrameTap: vi.fn(),
}));
vi.mock("@/lib/usageDb.js", () => ({
  trackPendingRequest: vi.fn(),
  finishActiveSession: vi.fn(),
  appendRequestLog: vi.fn(() => Promise.resolve()),
  saveRequestDetail: vi.fn(),
}));

const { handleAppChatCore: handleChatCore, chatCoreRuntime } = await import("../../src/sse/services/chatCoreRuntime.js");

// The timeline seam identifies one trace and one originating request, so the
// fixture carries real values: the trace id the seam hands back, the client
// request id the OTel context carries (#1128) and the connection the request
// was routed on. A wildcard here would hide a dropped request detail.
const TRACE_ID = "trace-lifecycle";
const REQUEST_ID = "req-lifecycle-1";
const CONNECTION_ID = "conn-lifecycle-1";

function options(model, provider = "openai") {
  const body = { model, messages: [{ role: "user", content: "hi" }], stream: false };
  return {
    body, modelInfo: { provider, model }, credentials: { apiKey: "test" },
    connectionId: CONNECTION_ID,
    clientRawRequest: { endpoint: "/v1/chat/completions", body, headers: { accept: "application/json" }, requestId: REQUEST_ID },
    sourceFormatOverride: FORMATS.OPENAI, log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  };
}
describe("chatCore model lifecycle", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-08-11T00:00:00.000Z"));
  });
  afterEach(() => vi.useRealTimers());

  it("rejects shutdown requested model before executor dispatch", async () => {
    const result = await handleChatCore(options("gpt-5.2-codex"));
    expect(mocks.execute).not.toHaveBeenCalled();
    expect(mocks.createRequestLogger).not.toHaveBeenCalled();
    expect(result).toMatchObject({ success: false, status: 410 });
    await expect(result.response.json()).resolves.toMatchObject({ error: { type: "invalid_request_error", code: "model_shutdown", message: expect.stringMatching(/gpt-5.2-codex/) } });
    expect(mocks.startTrace).toHaveBeenCalledTimes(1);
    // The seam takes (fields, otelContext, runtime): the runtime is injected
    // explicitly since the chat-core runtime contract split (#2877). Every
    // field is asserted with its real value — the canonical model identity,
    // the original request details and the runtime the app bound — instead of
    // a wildcard that would accept a dropped field.
    const [traceFields, otelContext, traceRuntime] = mocks.startTrace.mock.calls[0];
    expect(traceFields).toEqual({
      provider: "openai",
      model: "gpt-5.2-codex",
      connection_id: CONNECTION_ID,
      api_key_id: null,
      endpoint: "/v1/chat/completions",
      client_format: FORMATS.OPENAI,
      // The openai provider answers in the openai wire format, so the client
      // and the provider format coincide for this request.
      provider_format: FORMATS.OPENAI,
    });
    expect(otelContext).toEqual({ requestId: REQUEST_ID }); // OTel context (#1128)
    expect(traceRuntime).toBe(chatCoreRuntime);

    // Lifecycle order: the trace is initialised, updated with the route, and
    // closed with the rejection. The error cleanup runs after the route event.
    expect(mocks.record).toHaveBeenCalledTimes(2);
    expect(mocks.record).toHaveBeenNthCalledWith(1, TRACE_ID,
      { type: "route", direction: "internal", summary: `${FORMATS.OPENAI} to ${FORMATS.OPENAI}` }, chatCoreRuntime);
    expect(mocks.record).toHaveBeenNthCalledWith(2, TRACE_ID,
      { type: "error", direction: "internal", summary: "model lifecycle rejected" }, chatCoreRuntime);
    expect(mocks.finishTrace).toHaveBeenCalledTimes(1);
    expect(mocks.finishTrace).toHaveBeenCalledWith(TRACE_ID, { status: "error" }, chatCoreRuntime);
    expect(mocks.record.mock.invocationCallOrder[1]).toBeGreaterThan(mocks.record.mock.invocationCallOrder[0]);
    expect(mocks.finishTrace.mock.invocationCallOrder[0]).toBeGreaterThan(mocks.record.mock.invocationCallOrder[1]);
  });

  it("rejects retired NVIDIA passthrough models before executor dispatch", async () => {
    for (const model of ["deepseek-ai/deepseek-v4-pro", "minimaxai/minimax-m2.7"]) {
      const result = await handleChatCore(options(model, "nvidia"));
      expect(result).toMatchObject({ success: false, status: 410 });
      await expect(result.response.json()).resolves.toMatchObject({
        error: { code: "model_shutdown", message: expect.stringContaining(model) },
      });
    }
    expect(mocks.execute).not.toHaveBeenCalled();
    expect(mocks.createRequestLogger).not.toHaveBeenCalled();
  });

  it("allows active model and only warns for deprecated model", async () => {
    mocks.execute.mockResolvedValue({ response: new Response("{}", { status: 200 }), url: "https://upstream.test", headers: {}, transformedBody: {} });
    mocks.handleNonStreamingResponse.mockResolvedValue({ success: true, response: new Response("{}") });
    const active = options("gpt-4o");
    await handleChatCore(active);
    expect(mocks.execute).toHaveBeenCalledTimes(1);
    const deprecated = options("gpt-3.5-turbo-0125");
    await handleChatCore(deprecated);
    expect(mocks.execute).toHaveBeenCalledTimes(2);
    expect(deprecated.log.warn).toHaveBeenCalledWith("MODEL_LIFECYCLE", expect.stringMatching(/deprecated/));
  });
});
