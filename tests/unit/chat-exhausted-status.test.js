import { describe, expect, it, vi } from "vitest";
import { handleComboChat } from "../../open-sse/services/combo.js";

vi.mock("open-sse/index.js", () => ({}), { virtual: true });
const chatMocks = vi.hoisted(() => ({
  execute: vi.fn(),
  getSettings: vi.fn(async () => ({})),
  getModelInfo: vi.fn(async () => ({ provider: "status-test", model: "model" })),
  getProviderCredentials: vi.fn(),
  markAccountUnavailable: vi.fn(async () => ({ shouldFallback: true })),
  handleChatCore: vi.fn(),
}));
vi.mock("@/lib/localDb", () => ({
  getSettings: chatMocks.getSettings, getApiKeyByKey: vi.fn(), getApiKeyUsageLimitStatus: vi.fn(),
  getProviderConnections: vi.fn(async () => []), getQuotaReservationPressure: vi.fn(async () => new Map()),
}));
vi.mock("../../src/sse/services/model.js", async (importOriginal) => ({
  ...(await importOriginal()), getModelInfo: chatMocks.getModelInfo, getComboModels: vi.fn(async () => null), loadCustomCapabilities: vi.fn(async () => null),
}));
vi.mock("../../src/sse/services/auth.js", () => ({
  getProviderCredentialsWithQuotaPreflight: chatMocks.getProviderCredentials,
  projectProviderCredentials: vi.fn(), markAccountUnavailable: chatMocks.markAccountUnavailable,
  clearAccountError: vi.fn(), resolveClientApiKey: vi.fn(async () => ({ apiKey: null, auth: { ok: true } })),
  isProviderConnectionModelLocked: vi.fn(() => false), providerAllowsPublicNoAuthFallback: vi.fn(() => false),
}));
vi.mock("../../open-sse/handlers/chatCore.js", () => ({ handleChatCore: chatMocks.handleChatCore }));
// The app token-refresh adapter keeps its real public surface. The chat-core
// runtime binding (src/sse/services/chatCoreRuntime.js) reads `refreshRuntime`
// at module scope, so a two-export stub broke collection with
// `No "refreshRuntime" export is defined on the ... mock` and this whole file
// never ran a case. The partial mock below preserves every real export
// (TOKEN_EXPIRY_BUFFER_MS, the frozen refreshRuntime callback object,
// runtimeOptions, ...) and stubs only the one entrypoint this suite must not
// execute: the durable credential write, which would touch localDb. The real
// adapter is import-side-effect free — its app callbacks load lazily on first
// use — so loading it here performs no credential or network access, and the
// app-owned Codex claim, xAI exchange and Antigravity lease callbacks stay
// bound and offline.
vi.mock("../../src/sse/services/tokenRefresh.js", async (importOriginal) => ({
  ...(await importOriginal()),
  updateProviderCredentials: vi.fn(),
}));
vi.mock("@/shared/services/providerCredentials", () => ({ refreshAndUpdateCredentials: vi.fn() }));
vi.mock("../../open-sse/services/projectId.js", () => ({ getProjectIdForConnection: vi.fn() }));
vi.mock("../../src/sse/services/apiKeyPolicy.js", () => ({ enforceApiKeyModelPolicy: vi.fn(async () => null) }));
vi.mock("../../open-sse/executors/index.js", () => ({
  getExecutor: () => ({ noAuth: true, execute: chatMocks.execute }),
}));
vi.mock("../../open-sse/utils/requestLogger.js", () => ({
  createRequestLogger: async () => ({
    logClientRawRequest: vi.fn(), logRawRequest: vi.fn(), logTargetRequest: vi.fn(),
    logProviderResponse: vi.fn(), logConvertedResponse: vi.fn(), logError: vi.fn(),
  }),
}));
vi.mock("@/lib/usageDb.js", () => ({
  trackPendingRequest: vi.fn(), finishActiveSession: vi.fn(), appendRequestLog: vi.fn(async () => {}),
  saveRequestDetail: vi.fn(async () => {}), saveRequestUsage: vi.fn(),
}));

// chatCore persists, reads settings and formats its request line only through
// the injected runtime; the usageDb members stay the mocked ones and
// updateProviderConnection comes from the real module the mock does not cover.
// refreshRuntime is the adapter's own frozen callback object, the same one the
// app binding (src/sse/services/chatCoreRuntime.js) installs, so the injected
// runtime keeps the real adapter identity instead of an absent member.
const usageDb = await import("@/lib/usageDb.js");
const { updateProviderConnection } = await vi.importActual("@/lib/localDb.js");
const { resolveConnectionTimeoutMs } = await import("@/lib/providers/requestTimeout");
const { formatRequestLine } = await import("../../src/sse/utils/logger.js");
const { resolveCompressionConfig } = await import("@/shared/utils/compressionConfig.js");
const { resolveProviderPrefix } = await import("@/shared/utils/providerPrefix.js");
const { refreshRuntime } = await import("../../src/sse/services/tokenRefresh.js");

const runtime = {
  startTimelineTrace: () => null,
  recordTimelineEvent: () => {},
  finishTimelineTrace: () => {},
  trackPendingRequest: usageDb.trackPendingRequest,
  finishActiveSession: usageDb.finishActiveSession,
  appendRequestLog: usageDb.appendRequestLog,
  saveRequestDetail: usageDb.saveRequestDetail,
  saveRequestUsage: usageDb.saveRequestUsage,
  updateProviderConnection,
  getSettings: chatMocks.getSettings,
  resolveConnectionTimeoutMs,
  formatRequestLine,
  resolveCompressionConfig,
  resolveProviderPrefix,
  refreshRuntime,
};

const log = { info() {}, warn() {} };

describe("exhausted response status", () => {
  it("keeps a non-model 4xx through combo exhaustion", async () => {
    const response = await handleComboChat({
      body: { stream: false },
      models: ["openai/first", "openai/second"],
      comboName: "status-test",
      comboStrategy: "fallback",
      log,
      handleSingleModel: async () => new Response(
        JSON.stringify({ error: { message: "invalid temperature" } }),
        { status: 400, headers: { "Content-Type": "application/json" } }
      ),
    });

    expect(response.status).toBe(400);
    expect((await response.json()).error.message).toBe("invalid temperature");
  });

  it("preserves the existing Retry-After behavior for a retryable exhaustion", async () => {
    const retryAfter = new Date(Date.now() + 45_000).toISOString();
    const response = await handleComboChat({
      body: { stream: false },
      models: ["openai/first", "openai/second"],
      comboName: "status-test-retry",
      comboStrategy: "fallback",
      log,
      handleSingleModel: async () => new Response(
        JSON.stringify({ error: { message: "rate limit reached" }, retryAfter }),
        { status: 429, headers: { "Content-Type": "application/json" } }
      ),
    });

    expect(response.status).toBe(429);
    const retryAfterSec = Number(response.headers.get("Retry-After"));
    expect(retryAfterSec).toBeGreaterThan(0);
    expect(retryAfterSec).toBeLessThanOrEqual(45);
  });
});

describe("chatCore provider-error result preserves internal source status while client sees normalized 404", () => {
  it("keeps result.status === 401 internal, surfaces response.status === 404 to the client", async () => {
    chatMocks.execute.mockResolvedValue({
      response: new Response(JSON.stringify({ type: "ModelError", message: "model not found" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      }),
      url: "https://provider.invalid/chat",
      headers: {},
      transformedBody: null,
    });
    const { handleChatCore } = await vi.importActual("../../open-sse/handlers/chatCore.js");
    const body = { model: "test", stream: false, messages: [{ role: "user", content: "hi" }] };
    const result = await handleChatCore({
      body,
      modelInfo: { provider: "openai", model: "test" },
      credentials: { apiKey: "opaque-redacted", providerSpecificData: {} },
      clientRawRequest: { endpoint: "/v1/chat/completions", body, headers: { accept: "application/json" } },
      log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      runtime,
    });

    expect(chatMocks.execute).toHaveBeenCalledOnce();
    expect(result.status).toBe(401);
    expect(result.response.status).toBe(404);
    await expect(result.response.json()).resolves.toMatchObject({
      error: { type: "ModelError", message: "model not found" },
    });
  });
});

describe("exhausted attempt-bound chat.js:995 uses shared helper when prior actionable lastStatus exists", () => {
  it("reaches the 1024-attempt bound after a prior 400 and returns 400 from lastError", async () => {
    const totalCoreCalls = { count: 0 };
    let n = 0;
    chatMocks.getProviderCredentials.mockImplementation(async () => {
      n += 1;
      return {
        connectionId: `conn-${n}`,
        connectionName: `conn-${n}`,
        accessToken: "opaque-redacted",
        providerSpecificData: {},
        _connection: { id: `conn-${n}`, authType: "api_key" },
        _quotaPreflight: { eligible: true, skip: false, reason: "available", freshness: "fresh", shouldRefresh: false },
      };
    });
    chatMocks.handleChatCore.mockImplementation(async (options) => {
      totalCoreCalls.count += 1;
      const attemptStartedAt = options.onProviderAttempt();
      return {
        success: false,
        status: 400,
        error: "model not found",
        response: new Response(JSON.stringify({ error: { message: "model not found" } }), { status: 400 }),
        attemptStartedAt,
      };
    });
    chatMocks.markAccountUnavailable.mockResolvedValue({ shouldFallback: true, retryAt: null, retryAtKnown: false });

    const { handleChat } = await import("../../src/sse/handlers/chat.js");
    const response = await handleChat(new Request("http://localhost/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: "openai/test", stream: false, messages: [{ role: "user", content: "hi" }] }),
    }));

    // The loop dispatches exactly MAX_ACCOUNT_ATTEMPTS_PER_REQUEST times before the
    // bound trips; the 1025th selection never reaches handleChatCore.
    expect(totalCoreCalls.count).toBe(1024);
    // The shared status helper normalizes: stored 400 / lastError "model not found"
    // is a real wrong-model 400 (not the 401-with-ModelError trick), so the helper
    // returns 400 unchanged — clients see the stored actionable class.
    expect(response.status).toBe(400);
    const payload = await response.json();
    expect(payload.error.message).toBe("model not found");
  });
});

// Regression guard for the mock boundary this file depends on. The
// token-refresh adapter is mocked here, but only its durable credential write
// is stubbed: every other export stays the real one, because the chat-core
// runtime binding (src/sse/services/chatCoreRuntime.js) reads the adapter's
// frozen `refreshRuntime` at module scope and a narrowed stub fails
// collection with `No "refreshRuntime" export is defined on the ... mock`.
// Re-stating the contract here keeps the narrowing from returning silently:
// the adapter object must be the real frozen instance, the app binding must
// install that same instance, and only the credential write may be a mock.
describe("token-refresh mock keeps the real app adapter boundary", () => {
  it("preserves the real frozen refreshRuntime and stubs only the credential write", async () => {
    const mocked = await import("../../src/sse/services/tokenRefresh.js");
    const actual = await vi.importActual("../../src/sse/services/tokenRefresh.js");
    const { chatCoreRuntime } = await import("../../src/sse/services/chatCoreRuntime.js");

    // The adapter's callback object is the real frozen instance, not a
    // re-created stand-in, and it is the one the app binding installs.
    expect(mocked.refreshRuntime).toBe(actual.refreshRuntime);
    expect(Object.isFrozen(mocked.refreshRuntime)).toBe(true);
    expect(chatCoreRuntime.refreshRuntime).toBe(actual.refreshRuntime);
    expect(runtime.refreshRuntime).toBe(actual.refreshRuntime);

    // The app-owned callbacks stay bound to the real adapter and stay offline:
    // each one loads its app module lazily on first use.
    for (const name of ["exchangeAntigravityRefresh", "claimCodexRefreshAttempt", "refreshXaiAccessToken"]) {
      expect(typeof mocked.refreshRuntime[name]).toBe("function");
    }

    // The real constant and the real runtime options survive the partial mock.
    expect(mocked.TOKEN_EXPIRY_BUFFER_MS).toBe(actual.TOKEN_EXPIRY_BUFFER_MS);
    expect(mocked.runtimeOptions).toEqual({ runtime: actual.refreshRuntime });

    // Only the durable credential write is stubbed; it is the one entrypoint
    // this suite must not execute, because it would write to localDb.
    expect(mocked.updateProviderCredentials).not.toBe(actual.updateProviderCredentials);
    expect(vi.isMockFunction(mocked.updateProviderCredentials)).toBe(true);
  });
});
