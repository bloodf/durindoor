import { resolveFallbackModelScope } from "../../open-sse/services/fallbackScope.js";

import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  execute: vi.fn(),
  getKimiUsage: vi.fn(),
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

vi.mock("../../open-sse/utils/clientDetector.js", () => ({
  detectClientTool: vi.fn(() => null),
  isNativePassthrough: vi.fn(() => false),
  isCodexOriginatedHeaders: vi.fn(() => false),
}));

// Mock only the leaf adapter that performs the HTTP call. The registered
// provider lookup in open-sse/services/usage.js stays real, so a provider id
// without a quota handler still resolves to "Usage API not implemented"
// exactly like production instead of being masked by a blanket stub.
vi.mock("../../open-sse/services/usage/kimi.js", () => ({
  getKimiUsage: mocks.getKimiUsage,
}));

// Spy on the real dispatcher instead of replacing it. The spy keeps the
// registered-provider lookup, so the assertions below can observe which
// provider identity actually reached the registry.
vi.mock("../../open-sse/services/usage.js", async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, getUsageForProvider: vi.fn(actual.getUsageForProvider) };
});

vi.mock("../../open-sse/executors/index.js", () => ({
  getExecutor: vi.fn(() => ({
    noAuth: true,
    execute: mocks.execute,
    refreshCredentials: vi.fn().mockResolvedValue(null),
  })),
}));

vi.mock("../../open-sse/utils/requestLogger.js", () => ({
  maskSensitiveUrl: vi.fn((url) => url),
  createRequestLogger: vi.fn(async () => ({
    logClientRawRequest: vi.fn(),
    logRawRequest: vi.fn(),
    logTargetRequest: vi.fn(),
    logProviderResponse: vi.fn(),
    logConvertedResponse: vi.fn(),
    logError: vi.fn(),
  })),
}));

vi.mock("@/lib/usageDb.js", () => ({
  trackPendingRequest: vi.fn(),
  finishActiveSession: vi.fn(),
  appendRequestLog: vi.fn(() => Promise.resolve()),
  saveRequestDetail: vi.fn(() => Promise.resolve()),
}));

const { handleAppChatCore: handleChatCore } = await import("../../src/sse/services/chatCoreRuntime.js");
const { getUsageForProvider } = await import("../../open-sse/services/usage.js");

const RESET_AT = "2030-01-01T01:00:00.000Z";

// Provider ids that register a Kimi Coding quota handler. The Kimi Platform
// id "kimi" is deliberately absent: it has no usage handler at all.
const KIMI_QUOTA_PROVIDERS = ["kimi-coding", "kimi-coding-apikey"];

// Model ids the temporary 403 branch is scoped to.
const KIMI_CODING_MODELS = ["k3", "k3-256k", "kimi-for-coding", "kimi-for-coding-highspeed"];

const LIMIT_MESSAGE = "Request limit reached for current billing cycle";

function options(provider = "kimi-coding", model = "kimi-for-coding") {
  const body = { model, stream: false, messages: [{ role: "user", content: "hi" }] };
  return {
    body,
    modelInfo: { provider, model },
    credentials: { accessToken: "token", providerSpecificData: {} },
    connectionId: "kimi-connection",
    clientRawRequest: { endpoint: "/v1/chat/completions", body, headers: { accept: "application/json" } },
    log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), errorLine: vi.fn() },
  };
}

function quotaExhausted(message = LIMIT_MESSAGE) {
  return {
    response: new Response(JSON.stringify({ error: { message } }), {
      status: 403,
      headers: { "content-type": "application/json" },
    }),
    url: "https://api.kimi.com/coding/v1/chat/completions",
    headers: {},
    transformedBody: null,
  };
}

/** Quota snapshot shaped like the Kimi Coding usage adapter output. */
function quotaSnapshot({ rolling = 0, weekly = 50, resetAt = RESET_AT } = {}) {
  return {
    quotas: {
      "Rolling 5-hour": { remainingPercentage: rolling, resetAt },
      Weekly: { remainingPercentage: weekly },
    },
  };
}

describe("Kimi temporary quota recovery in chatCore", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.execute.mockResolvedValue(quotaExhausted());
  });

  it("uses the exact registered model as fallback scope", () => {
    expect(resolveFallbackModelScope("kimi-coding", "kimi-for-coding")).toBe("kimi-for-coding");
  });

  it.each(KIMI_QUOTA_PROVIDERS)(
    "dispatches the usage lookup through the registered %s provider",
    async (provider) => {
      mocks.getKimiUsage.mockResolvedValue(quotaSnapshot());

      const result = await handleChatCore(options(provider));

      expect(result).toMatchObject({ success: false, status: 403, resetsAtMs: Date.parse(RESET_AT) });
      // The upstream error still surfaces to the caller; only the reset
      // deadline is added by the recovery.
      expect(result.error).toContain("billing cycle");
      expect(getUsageForProvider).toHaveBeenCalledTimes(1);

      const [connection, proxyOptions] = getUsageForProvider.mock.calls[0];
      // The dispatched identity must stay the Coding provider that served the
      // request, and it must be one of the ids that registers a quota handler.
      expect(connection.provider).toBe(provider);
      expect(KIMI_QUOTA_PROVIDERS).toContain(connection.provider);
      expect(connection.accessToken).toBe("token");
      expect(connection.providerSpecificData).toEqual({});
      expect(proxyOptions).toMatchObject({ proxyMode: "legacy" });

      // The real dispatcher resolved a registered handler, so the snapshot
      // really came from the Kimi Coding usage adapter.
      expect(mocks.getKimiUsage).toHaveBeenCalledTimes(1);
    },
  );

  it.each(KIMI_CODING_MODELS)(
    "applies documented rolling-window recovery to %s",
    async (model) => {
      mocks.getKimiUsage.mockResolvedValue(quotaSnapshot());

      const result = await handleChatCore(options("kimi-coding", model));

      expect(result).toMatchObject({ success: false, status: 403, resetsAtMs: Date.parse(RESET_AT) });
      expect(getUsageForProvider).toHaveBeenCalledTimes(1);
    },
  );

  it("leaves an exhausted weekly quota terminal", async () => {
    mocks.getKimiUsage.mockResolvedValue(quotaSnapshot({ weekly: 0 }));

    const result = await handleChatCore(options("kimi-coding-apikey"));

    expect(result).toMatchObject({ success: false, status: 403, resetsAtMs: undefined });
    expect(mocks.getKimiUsage).toHaveBeenCalledTimes(1);
  });

  it("does not probe usage for an unrelated forbidden response", async () => {
    mocks.execute.mockResolvedValue(
      quotaExhausted("This model is not available for your account"),
    );

    const result = await handleChatCore(options("kimi-coding", "kimi-for-coding"));

    expect(result).toMatchObject({ success: false, status: 403, resetsAtMs: undefined });
    expect(getUsageForProvider).not.toHaveBeenCalled();
    expect(mocks.getKimiUsage).not.toHaveBeenCalled();
  });

  it("never dispatches usage through the Kimi Platform provider id", async () => {
    const result = await handleChatCore(options("kimi", "kimi-k3.1-pro"));

    expect(result).toMatchObject({ success: false, status: 403, resetsAtMs: undefined });
    expect(getUsageForProvider).not.toHaveBeenCalled();
    expect(mocks.getKimiUsage).not.toHaveBeenCalled();
  });

  it("keeps the original terminal 403 when the usage lookup is unavailable", async () => {
    mocks.getKimiUsage.mockRejectedValue(new Error("usage probe failed"));

    const result = await handleChatCore(options());

    expect(result).toMatchObject({ success: false, status: 403, resetsAtMs: undefined });
    expect(mocks.getKimiUsage).toHaveBeenCalledTimes(1);
  });

  it("keeps the original terminal 403 when the usage body times out", async () => {
    mocks.getKimiUsage.mockRejectedValue(new DOMException("Request aborted", "AbortError"));

    const result = await handleChatCore(options());

    expect(result).toMatchObject({ success: false, status: 403, resetsAtMs: undefined });
  });

  it("leaves a request limit terminal when the usage body has no usable reset", async () => {
    mocks.getKimiUsage.mockResolvedValue(quotaSnapshot({ resetAt: "not-a-date" }));

    const result = await handleChatCore(options());

    expect(result).toMatchObject({ success: false, status: 403, resetsAtMs: undefined });
  });
});
