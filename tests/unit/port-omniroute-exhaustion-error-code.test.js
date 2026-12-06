import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("open-sse/index.js", () => ({}), { virtual: true });
const chatMocks = vi.hoisted(() => ({
  execute: vi.fn(),
  getSettings: vi.fn(async () => ({})),
  getModelInfo: vi.fn(async () => ({ provider: "status-test", model: "model" })),
  getProviderCredentials: vi.fn(),
  markAccountUnavailable: vi.fn(async () => ({ shouldFallback: true })),
  handleChatCore: vi.fn(),
}));
// The app token-refresh adapter is mocked partially, so this suite keeps its
// real export surface. `actual` holds the untouched adapter module, captured
// inside the mock factory, so the seam assertions below can prove the mocked
// module still hands out the genuine runtime objects.
const refreshMocks = vi.hoisted(() => ({
  actual: null,
  checkAndRefreshToken: vi.fn(async (_provider, credentials) => credentials),
  updateProviderCredentials: vi.fn(async () => {}),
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
// at module scope, so a whole-module stub broke collection with
// `No "refreshRuntime" export is defined on the ... mock` before any assertion
// ran. The partial mock below preserves every real export (TOKEN_EXPIRY_BUFFER_MS,
// refreshRuntime, runtimeOptions, ...) and stubs only the two entrypoints this
// suite must not execute: the proactive refresh, which would reach the
// network, and the durable credential write, which would touch localDb. The
// real adapter is import-side-effect free — its app callbacks load lazily on
// first use — so loading it here performs no credential or network access, and
// the app runtime callbacks stay bound and offline.
vi.mock("../../src/sse/services/tokenRefresh.js", async (importOriginal) => {
  const actual = await importOriginal();
  refreshMocks.actual = actual;
  return {
    ...actual,
    checkAndRefreshToken: refreshMocks.checkAndRefreshToken,
    updateProviderCredentials: refreshMocks.updateProviderCredentials,
  };
});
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

const log = { info() {}, warn() {} };

const exhaust = async (errorBodies) => {
  const queue = [...errorBodies];
  let n = 0;
  chatMocks.getProviderCredentials.mockImplementation(async () => {
    if (n >= errorBodies.length) return null;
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
    const errorBody = queue.shift();
    return {
      success: false,
      status: 401,
      error: "Gemini Web session is signed out",
      ...(errorBody ? { errorBody } : null),
      response: new Response("{}", { status: 401 }),
      attemptStartedAt: options.onProviderAttempt(),
    };
  });
  const { handleChat } = await import("../../src/sse/handlers/chat.js");
  const response = await handleChat(new Request("http://localhost/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model: "openai/test", stream: false, messages: [{ role: "user", content: "hi" }] }),
  }));
  expect(response.status).toBe(401);
  return (await response.json()).error;
};

const signedOut = { error: { message: "signed out", code: "gemini_web_signed_out" } };

describe("OmniRoute #21119 (149516b12d4d) account exhaustion keeps the upstream error code", () => {
  beforeEach(() => {
    chatMocks.markAccountUnavailable.mockResolvedValue({ shouldFallback: true, retryAt: null, retryAtKnown: false });
    refreshMocks.checkAndRefreshToken.mockClear();
    refreshMocks.updateProviderCredentials.mockClear();
  });

  it("keeps the code after every account failed", async () => {
    const error = await exhaust([signedOut, signedOut]);
    expect(error.code).toBe("gemini_web_signed_out");
    expect(error.message).toContain("signed out");
  });

  it("keeps the status default when the last failure sent no code", async () => {
    expect((await exhaust([signedOut, null])).code).toBe("invalid_api_key");
  });

  it("keeps the app refresh runtime bound to the chat core seam", async () => {
    const appRefresh = await import("../../src/sse/services/tokenRefresh.js");
    const { chatCoreRuntime } = await import("../../src/sse/services/chatCoreRuntime.js");

    // The partial mock must have loaded the untouched adapter: the seam below
    // is only meaningful when it compares against the real module.
    expect(refreshMocks.actual, "the partial mock must capture the real adapter module").not.toBeNull();

    // The mocked adapter still exposes the real export shape. A stub that
    // dropped a named export broke collection at the chat-core binding before
    // any assertion could run.
    expect(appRefresh.refreshRuntime).toBe(refreshMocks.actual.refreshRuntime);
    expect(appRefresh.runtimeOptions).toBe(refreshMocks.actual.runtimeOptions);
    expect(appRefresh.TOKEN_EXPIRY_BUFFER_MS).toBe(refreshMocks.actual.TOKEN_EXPIRY_BUFFER_MS);
    expect(appRefresh.TOKEN_EXPIRY_BUFFER_MS).toBe(5 * 60 * 1000);

    // The runtime is the frozen three-port app contract, not a stand-in: the
    // app callbacks (Codex claim, Antigravity lease, xAI exchange) stay real
    // and bound, and they load lazily so nothing reaches a provider here.
    expect(Object.isFrozen(appRefresh.refreshRuntime)).toBe(true);
    expect(Object.keys(appRefresh.refreshRuntime).sort()).toEqual([
      "claimCodexRefreshAttempt",
      "exchangeAntigravityRefresh",
      "refreshXaiAccessToken",
    ]);
    for (const port of Object.values(appRefresh.refreshRuntime)) expect(typeof port).toBe("function");

    // Identity: the chat core binds that exact object, and the adapter's own
    // runtime options carry it too, so both app callers share one authority.
    expect(chatCoreRuntime.refreshRuntime).toBe(appRefresh.refreshRuntime);
    expect(appRefresh.runtimeOptions.runtime).toBe(appRefresh.refreshRuntime);

    // Offline: only the network and persist entrypoints are test doubles, and
    // this suite triggers neither.
    expect(appRefresh.checkAndRefreshToken).toBe(refreshMocks.checkAndRefreshToken);
    expect(appRefresh.updateProviderCredentials).toBe(refreshMocks.updateProviderCredentials);
    expect(refreshMocks.checkAndRefreshToken).not.toHaveBeenCalled();
    expect(refreshMocks.updateProviderCredentials).not.toHaveBeenCalled();
  });
});
