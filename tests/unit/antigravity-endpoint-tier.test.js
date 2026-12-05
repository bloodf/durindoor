// Antigravity generation endpoint and tiered model resolution (#1398).
// Ports upstream 9router 783e271c (generation on the daily Cloud Code host,
// discovery on PROD) and 82aeb907 (client effort/budget picks the tier row),
// adapted to the fork's request-scoped suffix intent and clean wire model ids.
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

// The core refresh module is mocked partially. The app adapter
// (src/sse/services/tokenRefresh.js) binds the core export shape at import
// time — TOKEN_EXPIRY_BUFFER_MS, getRefreshLeadMs and the provider refresh
// functions — so the bare factory mock left those bindings undefined and the
// suite failed during collection, before any assertion ran. Keep the real
// core export shape and override only the retry wrapper, the one binding
// that could reach a provider, so this suite stays offline.
vi.mock("../../open-sse/services/tokenRefresh.js", async (importOriginal) => ({
  ...(await importOriginal()),
  refreshWithRetry: mocks.refreshWithRetry,
}));

vi.mock("../../open-sse/providers/capabilities.js", async (importOriginal) => ({
  ...(await importOriginal()),
  // Real capabilities stay so thinking translation is observable; unknown limits
  // keep the preflight out of the way.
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

// Partially mocked for the same reason as the core refresh module: the real
// core refresh graph imports sanitizeErrorMessage and readBoundedResponseText
// from here, so a bare factory mock severed those imports once the real core
// module loaded. The error seams this suite asserts on keep their stubs.
vi.mock("../../open-sse/utils/error.js", async (importOriginal) => ({
  ...(await importOriginal()),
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
}));

const { handleAppChatCore: handleChatCore, chatCoreRuntime } = await import("../../src/sse/services/chatCoreRuntime.js");
const { AntigravityExecutor } = await import("../../open-sse/executors/antigravity.js");
const { default: antigravityRegistry } = await import("../../open-sse/providers/registry/antigravity.js");
const { default: agyRegistry } = await import("../../open-sse/providers/registry/agy.js");
const {
  getModelUpstreamId,
  getModelUpstreamThinkingIntent,
  resolveRequestedModelTier,
  applyProviderThinkingOverride,
  getDispatchUpstreamModelId,
} = await import("../../open-sse/config/providerModels.js");

const DAILY = "https://daily-cloudcode-pa.googleapis.com/";
const PROD = "https://cloudcode-pa.googleapis.com/";

function okResult() {
  return {
    response: new Response(JSON.stringify({ response: { candidates: [] } }), { status: 200, headers: { "Content-Type": "application/json" } }),
    url: "https://antigravity.test/v1internal:generateContent",
    headers: {},
    transformedBody: null,
  };
}

async function dispatch(provider, model, extra = {}, providerThinking = undefined) {
  mocks.execute.mockResolvedValue(okResult());
  const body = { model: `${provider}/${model}`, stream: false, messages: [{ role: "user", content: "hi" }], ...extra };
  await handleChatCore({
    body,
    modelInfo: { provider, model },
    credentials: { accessToken: "tok", refreshToken: "ref", connectionId: `${provider}-conn`, providerSpecificData: {} },
    clientRawRequest: { endpoint: "/v1/chat/completions", body, headers: {} },
    connectionId: `${provider}-conn`,
    providerThinking,
    log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  });
  const call = mocks.execute.mock.calls.at(-1)[0];
  return { model: call.model, body: call.body };
}

describe("Antigravity generation vs discovery endpoints", () => {
  it.each(["antigravity", "agy"])("%s generation uses the daily host", (provider) => {
    const executor = new AntigravityExecutor(provider);
    expect(executor.buildUrl("gemini-3.8-flash-medium", true)).toBe(`${DAILY}v1internal:streamGenerateContent?alt=sse`);
    expect(executor.buildUrl("gemini-3.8-flash-medium", false)).toBe(`${DAILY}v1internal:generateContent`);
  });

  it.each([["antigravity", antigravityRegistry], ["agy", agyRegistry]])("%s discovery stays on PROD", (_id, registry) => {
    const { usage } = registry.transport;
    for (const url of [usage.quotaApiUrl, usage.quotaSummaryApiUrl, usage.loadProjectApiUrl,
      registry.oauth.loadCodeAssistEndpoint, registry.oauth.onboardUserEndpoint]) {
      expect(url.startsWith(PROD), url).toBe(true);
    }
  });
});

describe("tiered catalog resolution", () => {
  it("resolves request tiers with suffix > body effort > budget precedence", () => {
    expect(resolveRequestedModelTier({ mode: "level", level: "low" }, { reasoning_effort: "high" })).toBe("low");
    expect(resolveRequestedModelTier({ mode: "level", level: "xhigh" })).toBe("high");
    expect(resolveRequestedModelTier({ mode: "budget", budget: 2048 })).toBe("low");
    expect(resolveRequestedModelTier({ mode: "none" }, { reasoning_effort: "high" })).toBeNull();
    expect(resolveRequestedModelTier(null, { reasoning_effort: "minimal" })).toBe("low");
    expect(resolveRequestedModelTier(null, { output_config: { effort: "max" } })).toBe("high");
    expect(resolveRequestedModelTier(null, { reasoning: { effort: "medium" } })).toBe("medium");
    expect(resolveRequestedModelTier(null, { thinking: { budget_tokens: 20000 } })).toBe("high");
    expect(resolveRequestedModelTier(null, { thinking: { budget_tokens: 8000 } })).toBe("medium");
    expect(resolveRequestedModelTier(null, {})).toBeNull();
  });

  it.each(["ag", "agy"])("%s returns clean wire ids and exposes catalog presets", (alias) => {
    expect(getModelUpstreamId(alias, "gemini-3.8-flash")).toBe("gemini-3.8-flash-medium");
    expect(getModelUpstreamId(alias, "gemini-3.8-flash", "high")).toBe("gemini-3.8-flash-high");
    expect(getModelUpstreamId(alias, "gemini-3.8-flash(low)")).toBe("gemini-3.8-flash-low");
    expect(getModelUpstreamId(alias, "gemini-3.7-flash-low")).toBe("gemini-3.7-flash-tiered");
    expect(getModelUpstreamThinkingIntent(alias, "gemini-3.7-flash-low")).toEqual({ mode: "level", level: "low" });
    expect(getModelUpstreamThinkingIntent(alias, "gemini-3.8-flash", "high")).toEqual({ mode: "level", level: "high" });
    // Rows without a preset are not tier variants.
    expect(getModelUpstreamId(alias, "gemini-3.1-pro-low")).toBe("gemini-3.1-pro-low");
    expect(getModelUpstreamThinkingIntent(alias, "claude-sonnet-4-6")).toBeNull();
  });

  it("treats preset-catalog rows without a preset as tier variants", () => {
    expect(getModelUpstreamId("ag", "gemini-3.5-flash", "low")).toBe("gemini-3.5-flash-low");
  });

  it("applies the provider thinking override without mutating the body", () => {
    const body = { reasoning_effort: "low", thinking: { type: "enabled" }, reasoning: { effort: "low" } };
    expect(applyProviderThinkingOverride(body, { mode: "none" })).toEqual({});
    expect(body.reasoning_effort).toBe("low");
    expect(applyProviderThinkingOverride({}, { mode: "high" })).toEqual({ reasoning_effort: "high" });
    expect(applyProviderThinkingOverride(body, { mode: "high" })).toBe(body);
    expect(applyProviderThinkingOverride({}, { mode: "on" }).thinking.budget_tokens).toBe(10000);
    expect(applyProviderThinkingOverride({}, { mode: "auto" })).toEqual({});
  });

  it("resolves the dispatched upstream id for quota keys", () => {
    expect(getDispatchUpstreamModelId("ag", "gemini-3.8-flash", { reasoning_effort: "high" })).toBe("gemini-3.8-flash-high");
    expect(getDispatchUpstreamModelId("ag", "gemini-3.8-flash", {}, { mode: "low" })).toBe("gemini-3.8-flash-low");
    expect(getDispatchUpstreamModelId("ag", "gemini-3.8-flash", { reasoning_effort: "high" }, { mode: "low" })).toBe("gemini-3.8-flash-high");
    expect(getDispatchUpstreamModelId("ag", "gemini-3.8-flash(low)", { reasoning_effort: "high" })).toBe("gemini-3.8-flash-low");
    expect(getDispatchUpstreamModelId("ag", "gemini-3.8-flash")).toBe("gemini-3.8-flash-medium");
  });

  it("does not re-route non-Antigravity `<model>-<level>` ids by effort", () => {
    for (const [alias, model] of [["gemini", "gemini-3.8-flash"], ["cx", "gpt-5.3-codex"]]) {
      expect(getModelUpstreamId(alias, model, "high")).toBe(getModelUpstreamId(alias, model));
    }
  });
});

describe("core refresh module seam", () => {
  it("keeps the core refresh export shape the app adapter binds", async () => {
    const coreRefresh = await import("../../open-sse/services/tokenRefresh.js");
    const appRefresh = await import("../../src/sse/services/tokenRefresh.js");
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    try {
      // The buffer is the real five-minute lead, not a mock placeholder. The
      // app adapter re-exports the core value and binds the core lead helper
      // at import time, so the mocked seam must not sever those bindings.
      expect(coreRefresh.TOKEN_EXPIRY_BUFFER_MS).toBe(5 * 60 * 1000);
      expect(vi.isMockFunction(coreRefresh.TOKEN_EXPIRY_BUFFER_MS)).toBe(false);
      expect(appRefresh.TOKEN_EXPIRY_BUFFER_MS).toBe(coreRefresh.TOKEN_EXPIRY_BUFFER_MS);
      expect(coreRefresh.getRefreshLeadMs("unknown-provider")).toBe(coreRefresh.TOKEN_EXPIRY_BUFFER_MS);

      // The provider refresh entrypoints stay the real core functions, not
      // stubs: a partial mock must not hollow them out.
      expect(typeof coreRefresh.refreshAccessToken).toBe("function");
      expect(vi.isMockFunction(coreRefresh.refreshAccessToken)).toBe(false);

      // The dependency direction stays app -> core. The core module carries
      // no app runtime symbols, and the frozen app runtime contract is the
      // exact object chatCore receives.
      expect(Object.keys(coreRefresh)).not.toContain("refreshRuntime");
      expect(Object.keys(coreRefresh)).not.toContain("runtimeOptions");
      expect(Object.isFrozen(appRefresh.refreshRuntime)).toBe(true);
      expect(chatCoreRuntime.refreshRuntime).toBe(appRefresh.refreshRuntime);
      for (const name of ["exchangeAntigravityRefresh", "claimCodexRefreshAttempt", "refreshXaiAccessToken"]) {
        expect(typeof appRefresh.refreshRuntime[name]).toBe("function");
        expect(vi.isMockFunction(appRefresh.refreshRuntime[name])).toBe(false);
      }

      // The retry wrapper remains the test double: no real provider refresh
      // and no outbound request runs in this suite.
      expect(coreRefresh.refreshWithRetry).toBe(mocks.refreshWithRetry);
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
  });
});

describe("chatCore dispatch of tiered Antigravity models", () => {
  beforeEach(() => vi.clearAllMocks());

  it.each(["antigravity", "agy"])("%s sends the preset tier without literal parentheses", async (provider) => {
    const { model, body } = await dispatch(provider, "gemini-3.8-flash");
    expect(model).toBe("gemini-3.8-flash-medium");
    expect(body.model).toBe("gemini-3.8-flash-medium");
    expect(body.request.generationConfig.thinkingConfig.thinkingLevel).toBe("medium");
  });

  it.each(["antigravity", "agy"])("%s picks the tier row from body reasoning effort", async (provider) => {
    const { model, body } = await dispatch(provider, "gemini-3.8-flash", { reasoning_effort: "high" });
    expect(model).toBe("gemini-3.8-flash-high");
    expect(body.request.generationConfig.thinkingConfig.thinkingLevel).toBe("high");
  });

  it("provider-level thinking selects the tier row", async () => {
    const { model, body } = await dispatch("antigravity", "gemini-3.8-flash", {}, { mode: "high" });
    expect(model).toBe("gemini-3.8-flash-high");
    expect(body.request.generationConfig.thinkingConfig.thinkingLevel).toBe("high");
  });

  it.each(["none", "off"])("provider-level thinking %s is not overridden by the catalog preset", async (mode) => {
    const preset = await dispatch("antigravity", "gemini-3.8-flash-high", {});
    expect(preset.body.request.generationConfig.thinkingConfig.thinkingLevel).toBe("high");
    const { body } = await dispatch("antigravity", "gemini-3.8-flash-high", {}, { mode });
    expect(body.request.generationConfig.thinkingConfig?.thinkingLevel).not.toBe("high");
  });

  it("request suffix beats body effort", async () => {
    const { model, body } = await dispatch("antigravity", "gemini-3.8-flash(low)", { reasoning_effort: "high" });
    expect(model).toBe("gemini-3.8-flash-low");
    expect(body.request.generationConfig.thinkingConfig.thinkingLevel).toBe("low");
  });
});
