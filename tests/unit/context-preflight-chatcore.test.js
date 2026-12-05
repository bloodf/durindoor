// Ingress context-limit preflight (C1/C2) in chatCore.
//
// Before this guard, an oversize request was translated, compressed, and shipped
// upstream purely to come back as a 400. The preflight rejects it locally using
// the SAME output reservation the executor would clamp to, and stays silent when
// the model's real window is unknown.
import "../translator/registerAll.js";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  execute: vi.fn(),
  resolveModelLimits: vi.fn(),
  estimateTokens: vi.fn(),
  countInputTokens: vi.fn(),
  proxyAwareFetch: vi.fn(),
  appendRequestLog: vi.fn(() => Promise.resolve()),
  startTrace: vi.fn(() => "trace-preflight"),
  record: vi.fn(),
  finishTrace: vi.fn(),
  getOpenRouterModelCapabilities: vi.fn(() => null),
  // The only network callback the core refresh module may stub: the retry
  // wrapper stays a double so no real token refresh ever runs.
  refreshWithRetry: vi.fn(),
}));

// Real BaseExecutor reservation logic — the point of the test is that the
// preflight and the clamp agree, so this must NOT be stubbed.
const { BaseExecutor } = await import("../../open-sse/executors/base.js");
const realExecutor = new BaseExecutor("test", {});

vi.mock("../../open-sse/executors/index.js", () => ({
  getExecutor: vi.fn(() => ({
    noAuth: true,
    execute: mocks.execute,
    refreshCredentials: vi.fn().mockResolvedValue(null),
    resolveEffectiveOutputReservation: (body, ctx) => realExecutor.resolveEffectiveOutputReservation(body, ctx),
  })),
}));

vi.mock("../../open-sse/providers/capabilities.js", async (importOriginal) => ({
  ...(await importOriginal()),
  getCapabilitiesForModel: vi.fn(() => ({ maxOutput: 1000 })),
  resolveModelLimits: mocks.resolveModelLimits,
}));

vi.mock("../../open-sse/services/catalogs/openrouterCatalog.js", () => ({
  getOpenRouterModelCapabilities: mocks.getOpenRouterModelCapabilities,
}));

vi.mock("../../open-sse/handlers/countTokensCore.js", () => ({
  estimateTokens: mocks.estimateTokens,
  countInputTokens: mocks.countInputTokens,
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

// The core refresh module is mocked partially. The app adapter
// (src/sse/services/tokenRefresh.js) binds its public exports — including
// TOKEN_EXPIRY_BUFFER_MS — at import time, and the app chat-core runtime
// binding (src/sse/services/chatCoreRuntime.js) pulls that adapter in, so a
// bare factory mock severed the constant binding and this suite failed during
// collection with `No "TOKEN_EXPIRY_BUFFER_MS" export is defined on the
// ... mock` before any assertion ran. Keep the real export shape — the
// constant, the validators and the provider refresh helpers stay authoritative
// — and override only the retry wrapper, which stays a test double so no real
// network refresh runs.
vi.mock("../../open-sse/services/tokenRefresh.js", async (importOriginal) => ({
  ...(await importOriginal()),
  refreshWithRetry: mocks.refreshWithRetry,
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
  parseUpstreamError: vi.fn(async () => ({ statusCode: 502, message: "upstream", resetsAtMs: undefined })),
  sanitizeErrorMessage: vi.fn((m) => m),
}));

vi.mock("../../open-sse/handlers/chatCore/streamingHandler.js", () => ({
  buildOnStreamComplete: vi.fn(() => vi.fn()),
  handleStreamingResponse: vi.fn(async () => ({ success: true })),
}));

// The proxy-timeline seam is deliberately NOT mocked. The core module
// (open-sse/handlers/chatCore/proxyTimeline.js) owns the app/core boundary:
// it validates the injected runtime and dispatches to the host's persistence
// ports. Mocking that module away hid the contract and left a stale
// expectation behind — the core no longer calls a two-argument finish(), it
// passes the runtime explicitly. With the real module in place the assertions
// below check the app-boundary write itself: the trace id and the error
// status reach the persistence callback unchanged.
//
// The host side of that boundary is the DB callback, so only the three
// timeline writes are stubbed here — no row, event or flush reaches the
// database. Every other export of the module stays real.
vi.mock("@/lib/db/repos/proxyTimelineRepo.js", async (importOriginal) => ({
  ...(await importOriginal()),
  startTrace: mocks.startTrace,
  record: mocks.record,
  finishTrace: mocks.finishTrace,
}));

vi.mock("@/lib/usageDb.js", () => ({
  trackPendingRequest: vi.fn(),
  finishActiveSession: vi.fn(),
  appendRequestLog: mocks.appendRequestLog,
  saveRequestDetail: vi.fn(() => Promise.resolve()),
}));

const { handleAppChatCore: handleChatCore } = await import("../../src/sse/services/chatCoreRuntime.js");
const { isDeterministicPayloadError } = await import("../../open-sse/services/modelFallback.js");

const CONTEXT_WINDOW = 200_000;
const OUTPUT_CAP = 1_000;

function makeOptions(overrides = {}) {
  const body = {
    model: "test/model-x",
    stream: false,
    messages: [{ role: "user", content: "hi" }],
    ...overrides.body,
  };
  return {
    body,
    modelInfo: { provider: "test", model: "model-x" },
    credentials: { accessToken: "tok", connectionId: "c1", providerSpecificData: {} },
    clientRawRequest: { endpoint: "/v1/chat/completions", body, headers: {} },
    modelCapabilities: { maxOutput: OUTPUT_CAP },
    ...overrides.options,
  };
}

describe("chatCore ingress context-limit preflight", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.execute.mockResolvedValue({
      response: new Response(JSON.stringify({ choices: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
      url: "https://test.local/v1/chat/completions",
      headers: {},
      transformedBody: null,
    });
    mocks.resolveModelLimits.mockReturnValue({
      contextWindow: CONTEXT_WINDOW,
      maxOutput: OUTPUT_CAP,
      known: true,
      source: "provider",
    });
  });

  // The refresh mock must keep the real export shape. The app adapter binds
  // TOKEN_EXPIRY_BUFFER_MS from the core module at import time, so a bare
  // factory mock severed the constant and the whole suite died during
  // collection — before a single preflight assertion ran. This guard keeps
  // the constant, the validators and the provider refresh helpers real, and
  // pins the retry wrapper as the one allowed double.
  it("keeps the real refresh constant and adapter identity behind the mock", async () => {
    const coreRefresh = await import("../../open-sse/services/tokenRefresh.js");
    const appRefresh = await import("../../src/sse/services/tokenRefresh.js");

    expect(vi.isMockFunction(coreRefresh.TOKEN_EXPIRY_BUFFER_MS)).toBe(false);
    expect(coreRefresh.TOKEN_EXPIRY_BUFFER_MS).toBe(5 * 60 * 1000);
    expect(appRefresh.TOKEN_EXPIRY_BUFFER_MS).toBe(coreRefresh.TOKEN_EXPIRY_BUFFER_MS);
    expect(coreRefresh.getRefreshLeadMs("unknown-provider")).toBe(coreRefresh.TOKEN_EXPIRY_BUFFER_MS);
    expect(vi.isMockFunction(coreRefresh.isUnrecoverableRefreshError)).toBe(false);
    // Only the network retry wrapper is a double: no real refresh may run.
    expect(vi.isMockFunction(coreRefresh.refreshWithRetry)).toBe(true);
  });

  // Three-point boundary: limit-1 and limit pass, limit+1 rejects.
  it("accepts a request one token below the context window", async () => {
    mocks.countInputTokens.mockResolvedValue({ tokens: CONTEXT_WINDOW - OUTPUT_CAP - 1, approximate: true });

    const result = await handleChatCore(makeOptions());

    expect(result?.status).not.toBe(400);
    expect(mocks.execute).toHaveBeenCalled();
  });

  it("accepts a request that lands exactly on the context window", async () => {
    // input + the OUTPUT_CAP reservation sums to exactly contextWindow.
    mocks.countInputTokens.mockResolvedValue({ tokens: CONTEXT_WINDOW - OUTPUT_CAP, approximate: true });

    const result = await handleChatCore(makeOptions());

    expect(result?.status).not.toBe(400);
    expect(mocks.execute).toHaveBeenCalled();
  });

  it("rejects a request one token over the context window without dispatching", async () => {
    mocks.countInputTokens.mockResolvedValue({ tokens: CONTEXT_WINDOW - OUTPUT_CAP + 1, approximate: true });

    const result = await handleChatCore(makeOptions());

    expect(result).toMatchObject({ success: false, status: 400 });
    expect(result.error).toMatch(/input is too long/i);
    expect(mocks.execute).not.toHaveBeenCalled();
    expect(mocks.startTrace).toHaveBeenCalled();
    expect(mocks.finishTrace).toHaveBeenCalledWith("trace-preflight", { status: "error" });
  });

  // A locally-rejected oversize payload must not trigger the fallback chain:
  // no other model would accept it either.
  it("phrases the rejection so the fallback chain treats it as terminal", async () => {
    mocks.countInputTokens.mockResolvedValue({ tokens: CONTEXT_WINDOW * 2, approximate: true });

    const result = await handleChatCore(makeOptions());

    expect(isDeterministicPayloadError(result.status, result.error)).toBe(true);
  });

  // The quota ticket is reserved before translation. A local rejection returns
  // before every dispatch settlement path, so without an explicit settle the
  // reservation holds provider capacity until its lease expires.
  it("releases the quota reservation when it rejects", async () => {
    mocks.countInputTokens.mockResolvedValue({ tokens: CONTEXT_WINDOW * 2, approximate: true });
    const settle = vi.fn(async () => ({ changed: true }));

    const result = await handleChatCore(makeOptions({
      options: { quotaReservation: { tracked: true, settle, heartbeat: vi.fn() } },
    }));

    expect(result).toMatchObject({ success: false, status: 400 });
    expect(settle).toHaveBeenCalledTimes(1);
    expect(settle).toHaveBeenCalledWith({ success: false, reason: "context_limit" });
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  // Never block on a guessed limit: the bare capability floor is not evidence.
  it("does not reject when the model's real limit is unknown", async () => {
    mocks.resolveModelLimits.mockReturnValue({
      contextWindow: CONTEXT_WINDOW,
      maxOutput: OUTPUT_CAP,
      known: false,
      source: "default",
    });
    mocks.countInputTokens.mockResolvedValue({ tokens: CONTEXT_WINDOW * 100, approximate: true });

    const result = await handleChatCore(makeOptions());

    expect(result?.status).not.toBe(400);
    expect(mocks.execute).toHaveBeenCalled();
  });

  // The client's explicit output request is capped by the clamp, so the
  // preflight must charge the clamped value, not the raw one — otherwise a
  // request the provider would accept gets rejected locally.
  it("reserves the clamped output value, not the client's oversized request", async () => {
    mocks.countInputTokens.mockResolvedValue({ tokens: CONTEXT_WINDOW - OUTPUT_CAP, approximate: true });

    const result = await handleChatCore(makeOptions({ body: { max_tokens: 500_000 } }));

    expect(result?.status).not.toBe(400);
    expect(mocks.execute).toHaveBeenCalled();
  });

  // OpenRouter publishes max_completion_tokens near the window (29491 of 32768
  // for z-ai/glm-5.2:free). It is a ceiling, so a request naming no output
  // limit must not be charged it.
  describe("OpenRouter catalog limits", () => {
    const WINDOW = 32_768;
    const CEILING = 29_491;
    const openrouter = (body = {}) => makeOptions({
      body,
      options: { modelInfo: { provider: "openrouter", model: "z-ai/glm-5.2:free" }, modelCapabilities: {} },
    });
    beforeEach(() => {
      mocks.getOpenRouterModelCapabilities.mockReturnValue({ contextWindow: WINDOW, maxOutput: CEILING });
      mocks.resolveModelLimits.mockReturnValue({ contextWindow: WINDOW, maxOutput: CEILING, known: true, source: "live" });
    });

    it("reserves nothing when the client omits max_tokens", async () => {
      mocks.countInputTokens.mockResolvedValue({ tokens: 10_000, approximate: true });
      const result = await handleChatCore(openrouter());
      expect(result?.status).not.toBe(400);
      expect(mocks.execute).toHaveBeenCalled();
    });

    it("still rejects input that alone exceeds the window", async () => {
      mocks.countInputTokens.mockResolvedValue({ tokens: WINDOW + 1, approximate: true });
      const result = await handleChatCore(openrouter());
      expect(result).toMatchObject({ success: false, status: 400 });
      expect(result.error).toMatch(/\+ 0 output reservation/);
    });

    it("still reserves an operator maxOutput that equals the catalog ceiling", async () => {
      mocks.countInputTokens.mockResolvedValue({ tokens: 10_000, approximate: true });
      const modelCapabilities = { maxOutput: CEILING };
      Object.defineProperty(modelCapabilities, "customKeys", { value: new Set(["maxOutput"]), enumerable: false });
      const options = openrouter();
      const result = await handleChatCore({ ...options, modelCapabilities });
      expect(result).toMatchObject({ success: false, status: 400 });
      expect(result.error).toMatch(new RegExp(`\\+ ${CEILING} output reservation`));
    });

    it("reserves an explicit max_tokens clamped to the published ceiling", async () => {
      mocks.countInputTokens.mockResolvedValue({ tokens: WINDOW - CEILING + 1, approximate: true });
      const result = await handleChatCore(openrouter({ max_tokens: 100_000 }));
      expect(result).toMatchObject({ success: false, status: 400 });
      expect(result.error).toMatch(new RegExp(`\\+ ${CEILING} output reservation`));
    });
  });
});
