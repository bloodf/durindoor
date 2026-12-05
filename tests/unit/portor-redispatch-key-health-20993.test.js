// A non-OK redispatch of an empty Antigravity stream records the status the
// dispatched credential was rejected with.
import "../translator/registerAll.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  // The app refresh runtime's three core callback ports
  // (`open-sse/handlers/chatCore/runtime.js`): the host's immutable object the
  // provider dispatch hands to an executor's own refresh fallback.
  const refreshRuntime = Object.freeze({
    exchangeAntigravityRefresh: vi.fn(async () => null),
    claimCodexRefreshAttempt: vi.fn(async () => null),
    refreshXaiAccessToken: vi.fn(async () => null),
  });
  return {
    execute: vi.fn(),
    parseRetryFromErrorMessage: vi.fn(),
    handleStreamingResponse: vi.fn(),
    parseUpstreamError: vi.fn(),
    markAccountUnavailable: vi.fn(async () => ({ shouldFallback: true })),
    refreshCredentials: vi.fn(async () => null),
    // The executor says it needs no auth, so the core never refreshes. A
    // focused case flips this to reach the executor's refresh fallback.
    executorOptions: { noAuth: true },
    refreshRuntime,
    runtimeOptions: Object.freeze({ runtime: refreshRuntime }),
  };
});

vi.mock("../../open-sse/executors/index.js", () => ({
  getExecutor: vi.fn(() => ({
    noAuth: mocks.executorOptions.noAuth,
    execute: mocks.execute,
    refreshCredentials: mocks.refreshCredentials,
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

// The core refresh module's public export surface
// (`open-sse/services/tokenRefresh.js`), mirrored name for name: it is in the
// import graph, so a missing export is a collection error rather than a
// silent undefined. Every callback here is inert — no network, no
// credentials, no persistence.
vi.mock("../../open-sse/services/tokenRefresh.js", () => ({
  TOKEN_EXPIRY_BUFFER_MS: 5 * 60 * 1000,
  refreshAccessToken: vi.fn(async () => null),
  refreshClaudeOAuthToken: vi.fn(async () => null),
  refreshGoogleToken: vi.fn(async () => null),
  refreshQwenToken: vi.fn(async () => null),
  refreshCodexToken: vi.fn(async () => null),
  refreshKiroToken: vi.fn(async () => null),
  refreshIflowToken: vi.fn(async () => null),
  refreshGitHubToken: vi.fn(async () => null),
  refreshCopilotToken: vi.fn(async () => null),
  refreshCodebuddyToken: vi.fn(async () => null),
  refreshGitLabDuoToken: vi.fn(async () => null),
  refreshClineToken: vi.fn(async () => null),
  classifyOAuthRefreshError: vi.fn(() => false),
  isUnrecoverableRefreshError: vi.fn(() => false),
  getRefreshLeadMs: vi.fn(() => 5 * 60 * 1000),
  parseVertexSaJson: vi.fn(() => null),
  VERTEX_CREDENTIAL: {
    NONE: "none",
    SERVICE_ACCOUNT: "service_account",
    ADC: "authorized_user",
    API_KEY: "api_key",
    UNSUPPORTED: "unsupported",
  },
  classifyVertexCredential: vi.fn(() => ({ kind: "none", json: null, error: null })),
  validateVertexSaKey: vi.fn(() => false),
  refreshVertexToken: vi.fn(async () => null),
  getAccessToken: vi.fn(async () => null),
  refreshTokenByProvider: vi.fn(async () => null),
  formatProviderCredentials: vi.fn(() => ({})),
  getAllAccessTokens: vi.fn(async () => ({})),
  refreshWithRetry: vi.fn(async () => null),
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
  formatProviderError: vi.fn((error, _provider, _model, status) => `[${status}]: ${error.message}`),
  parseUpstreamError: mocks.parseUpstreamError,
  errorResponse: vi.fn(),
}));

vi.mock("../../open-sse/handlers/chatCore/streamingHandler.js", () => ({
  buildOnStreamComplete: vi.fn(() => vi.fn()),
  handleStreamingResponse: mocks.handleStreamingResponse,
}));

vi.mock("@/lib/usageDb.js", () => ({
  trackPendingRequest: vi.fn(),
  appendRequestLog: vi.fn(() => Promise.resolve()),
  saveRequestDetail: vi.fn(() => Promise.resolve()),
}));

const { handleAppChatCore: handleChatCore } = await import("../../src/sse/services/chatCoreRuntime.js");

vi.mock("../../src/sse/services/auth.js", () => ({
  projectProviderCredentials: vi.fn(),
  markAccountUnavailable: mocks.markAccountUnavailable,
  clearAccountError: vi.fn(),
}));
vi.mock("@/lib/localDb", () => ({ getSettings: vi.fn(async () => ({})), updateProviderConnection: vi.fn() }));
// The app refresh module's public export surface
// (`src/sse/services/tokenRefresh.js`), mirrored name for name: the chat-core
// runtime adapter binds `refreshRuntime` and the dispatch path calls
// `updateProviderCredentials`, so a missing export is a collection error
// rather than a silent undefined. Every callback here is inert — no network,
// no credentials, no persistence.
vi.mock("../../src/sse/services/tokenRefresh.js", () => ({
  TOKEN_EXPIRY_BUFFER_MS: 5 * 60 * 1000,
  refreshRuntime: mocks.refreshRuntime,
  runtimeOptions: mocks.runtimeOptions,
  refreshAccessToken: vi.fn(async () => null),
  refreshClaudeOAuthToken: vi.fn(async () => null),
  refreshGoogleToken: vi.fn(async () => null),
  refreshQwenToken: vi.fn(async () => null),
  refreshCodexToken: vi.fn(async () => null),
  refreshIflowToken: vi.fn(async () => null),
  refreshGitHubToken: vi.fn(async () => null),
  refreshCopilotToken: vi.fn(async () => null),
  refreshKiroToken: vi.fn(async () => null),
  getAccessToken: vi.fn(async () => null),
  refreshTokenByProvider: vi.fn(async () => null),
  shouldRefreshCredentials: vi.fn(() => false),
  releaseConnection: vi.fn(),
  updateProviderCredentials: vi.fn(async () => true),
  checkAndRefreshToken: vi.fn(async (_provider, credentials) => credentials),
  refreshGitHubAndCopilotTokens: vi.fn(async () => null),
}));
vi.mock("@/shared/services/providerCredentials", () => ({ refreshAndUpdateCredentials: vi.fn() }));
vi.mock("../../src/sse/handlers/chat/singleModel/providerHooks.js", () => ({ onProviderRequestSuccess: vi.fn() }));
vi.mock("@/lib/routing/connectionRecovery.js", () => ({
  runWithConnectionRecovery: vi.fn((core, options) => core(options)),
}));

const emptySse = () => 'data: {"response":{"candidates":[{"finishReason":"STOP"}]}}\n\n';
const contentSse = () => 'data: {"response":{"candidates":[{"content":{"parts":[{"text":"ok"}]},"finishReason":"STOP"}]}}\n\n';
const providerResult = (response) => ({ response, url: "https://antigravity.test/stream", headers: {}, transformedBody: null });
const emptyAttempt = () => providerResult(new Response(emptySse(), { status: 200 }));

async function drainWithRejectedRetry(status, onUpstreamEmptyExhausted) {
  const body = { model: "agy/gemini-2.5-pro", stream: true, messages: [{ role: "user", content: "hi" }] };
  mocks.execute
    .mockResolvedValueOnce(emptyAttempt())
    .mockResolvedValueOnce(providerResult(new Response("rejected", { status })));
  mocks.parseUpstreamError.mockResolvedValue({ statusCode: status, message: "rejected by upstream" });
  const result = await handleChatCore({
    body,
    modelInfo: { provider: "agy", model: "gemini-2.5-pro" },
    credentials: { accessToken: "tok", connectionId: "agy-conn", providerSpecificData: {} },
    clientRawRequest: { endpoint: "/v1/chat/completions", body, headers: { accept: "text/event-stream" } },
    connectionId: "agy-conn",
    onUpstreamEmptyExhausted,
    log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  });
  const text = result.response.text();
  await vi.runAllTimersAsync();
  return text;
}

describe("OmniRoute #20993 — redispatched stream credential outcome", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.execute.mockReset();
    mocks.handleStreamingResponse.mockImplementation(async ({ providerResponse }) => ({ success: true, response: providerResponse }));
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  it.each([401, 429])("reports a %i retry once and keeps the in-stream error", async (status) => {
    const onExhausted = vi.fn();

    const text = await drainWithRejectedRetry(status, onExhausted);

    expect(onExhausted).toHaveBeenCalledExactlyOnceWith(
      `[${status}]: [${status}] rejected by upstream`, undefined, status);
    expect(text).toContain(`[${status}] rejected by upstream`);
    expect(text).toContain('"code":502');
  });

  it("keeps a server error retry as an empty-response 502", async () => {
    const onExhausted = vi.fn();

    await drainWithRejectedRetry(500, onExhausted);

    expect(onExhausted).toHaveBeenCalledExactlyOnceWith("[502]: [500] rejected by upstream", undefined, 502);
  });

  it.each([[429, 429], [undefined, 502]])("records status %s against the dispatched credential as %i", async (status, recorded) => {
    const { dispatchAttempt } = await import("../../src/sse/handlers/chat/singleModel/dispatch.js");
    const { handleAppChatCore: handleChatCore } = await import("../../src/sse/services/chatCoreRuntime.js");
    const core = { handleChatCore };
    const spy = vi.fn(async (options) => {
      await options.onUpstreamEmptyExhausted("retry rejected", undefined, status);
      return { success: false };
    });
    const { runWithConnectionRecovery } = await import("@/lib/routing/connectionRecovery.js");
    runWithConnectionRecovery.mockImplementationOnce((handler, options) => {
      expect(handler).toBe(core.handleChatCore);
      return spy(options);
    });
    const ctx = { provider: "agy", model: "gemini-2.5-pro", body: {}, request: null, requestSignal: null };
    const attempt = {
      credentials: { connectionId: "agy-conn" },
      refreshedCredentials: { connectionId: "agy-conn" },
      dispatchedCredential: "fingerprint-1",
      latestAttemptStartedAt: 1000,
    };

    await dispatchAttempt(ctx, { excludeConnectionIds: new Set() }, attempt);

    expect(mocks.markAccountUnavailable).toHaveBeenCalledExactlyOnceWith(
      "agy-conn", recorded, "retry rejected", "agy", "gemini-2.5-pro", undefined,
      expect.objectContaining({ credentialFingerprint: "fingerprint-1" }));
  });
});

// The refresh module is mocked here, so the app's own refresh runtime never
// loads. This case pins the seam the mock stands in for: the runtime the chat
// core binds must reach an executor's own refresh callback, or the host's
// refresh callbacks stay unreachable and the refresh fails closed.
describe("OmniRoute #20993 — the app refresh runtime reaches the executor fallback", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.execute.mockReset();
    mocks.refreshCredentials.mockReset();
    mocks.refreshCredentials.mockResolvedValue(null);
    mocks.handleStreamingResponse.mockImplementation(async ({ providerResponse }) => ({ success: true, response: providerResponse }));
    vi.useFakeTimers();
  });
  afterEach(() => {
    mocks.executorOptions.noAuth = true;
    vi.useRealTimers();
  });

  it("hands the bound refresh runtime to the executor's own refresh callback", async () => {
    // The executor says it needs no auth, so the core never refreshes and the
    // host's refresh runtime would stay unreachable. With auth required, the
    // 401 reaches the executor fallback and the refreshed credential is retried
    // on the same route.
    mocks.executorOptions.noAuth = false;
    mocks.refreshCredentials.mockResolvedValueOnce({ accessToken: "fresh-tok" });
    const body = { model: "agy/gemini-2.5-pro", stream: true, messages: [{ role: "user", content: "hi" }] };
    mocks.execute
      .mockResolvedValueOnce(providerResult(new Response("rejected", { status: 401 })))
      .mockResolvedValueOnce(providerResult(new Response(contentSse(), { status: 200 })));
    mocks.parseUpstreamError.mockResolvedValue({ statusCode: 401, message: "rejected by upstream" });

    const result = await handleChatCore({
      body,
      modelInfo: { provider: "agy", model: "gemini-2.5-pro" },
      credentials: { accessToken: "tok", connectionId: "agy-conn", providerSpecificData: {} },
      clientRawRequest: { endpoint: "/v1/chat/completions", body, headers: { accept: "text/event-stream" } },
      connectionId: "agy-conn",
      onUpstreamEmptyExhausted: vi.fn(),
      log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    });
    await vi.runAllTimersAsync();

    expect(mocks.refreshCredentials).toHaveBeenCalledOnce();
    expect(mocks.refreshCredentials.mock.calls[0][3]).toEqual({ runtime: mocks.refreshRuntime });
    // The three core callback ports are the whole runtime: an executor that
    // receives a runtime without them fails closed instead of refreshing.
    expect(Object.keys(mocks.refreshRuntime).sort()).toEqual([
      "claimCodexRefreshAttempt",
      "exchangeAntigravityRefresh",
      "refreshXaiAccessToken",
    ]);
    expect(result.success).toBe(true);
  });
});
