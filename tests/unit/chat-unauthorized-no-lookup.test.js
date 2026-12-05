import { describe, expect, it, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  getSettings: vi.fn(),
  getApiKeyByKey: vi.fn(),
  getApiKeyUsageLimitStatus: vi.fn(),
  getApiKeyUsageTotals: vi.fn(),
  getComboModels: vi.fn(),
  getModelInfo: vi.fn(),
  getProviderCredentials: vi.fn(),
  handleChatCore: vi.fn(),
  enforceApiKeyModelPolicy: vi.fn(),
  loadCustomCapabilities: vi.fn(),
}));
// The app token-refresh adapter is mocked partially, so this suite keeps its
// real export surface. `actual` holds the untouched adapter module, captured
// inside the mock factory, so the seam assertions can prove the mocked module
// still hands out the genuine runtime objects.
const refreshMocks = vi.hoisted(() => ({
  actual: null,
  checkAndRefreshToken: vi.fn(async (_provider, credentials) => credentials),
  updateProviderCredentials: vi.fn(async () => {}),
}));

vi.mock("@/lib/localDb", () => ({
  getSettings: mocks.getSettings,
  getApiKeyByKey: mocks.getApiKeyByKey,
  getApiKeyUsageLimitStatus: mocks.getApiKeyUsageLimitStatus,
  getApiKeyUsageTotals: mocks.getApiKeyUsageTotals,
}));
vi.mock("../../src/sse/services/model.js", async (importOriginal) => ({
  ...(await importOriginal()),
  getComboModels: mocks.getComboModels,
  getModelInfo: mocks.getModelInfo,
  loadCustomCapabilities: mocks.loadCustomCapabilities,
}));
vi.mock("../../src/sse/services/auth.js", () => ({
  getProviderCredentials: mocks.getProviderCredentials,
  getProviderCredentialsWithQuotaPreflight: mocks.getProviderCredentials,
  markAccountUnavailable: vi.fn(),
  clearAccountError: vi.fn(),
  extractApiKey: vi.fn(() => "sk-test"),
  evaluateApiKeyAuth: vi.fn(async () => ({ ok: true, stored: true })),
  resolveClientApiKey: vi.fn(async () => ({ apiKey: "sk-test", auth: { ok: true, stored: true } })),
}));
vi.mock("../../src/sse/services/apiKeyPolicy.js", () => ({
  enforceApiKeyModelPolicy: mocks.enforceApiKeyModelPolicy,
}));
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
vi.mock("../../open-sse/handlers/chatCore.js", () => ({
  handleChatCore: mocks.handleChatCore,
}));
vi.mock("../../open-sse/services/projectId.js", () => ({
  getProjectIdForConnection: vi.fn(),
}));

const { handleChat } = await import("../../src/sse/handlers/chat.js");

function chatRequest(content, overrides = {}) {
  return new Request("http://localhost/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer sk-test",
      ...(overrides.headers || {}),
    },
    body: JSON.stringify({
      model: overrides.model || "openai/gpt-4o",
      messages: [{ role: "user", content }],
      stream: false,
      ...overrides.body,
    }),
  });
}

describe("unauthorized chat request performs no provider dispatch", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getSettings.mockResolvedValue({
      requireApiKey: true,
      comboStickyRoundRobinLimit: 0,
      hidePaidModels: false,
    });
    mocks.getApiKeyByKey.mockResolvedValue({
      id: "key-id",
      key: "sk-test",
      allowedModels: null,
      allowedCombos: null,
    });
    mocks.getApiKeyUsageLimitStatus.mockResolvedValue({ exceeded: false });
    mocks.getApiKeyUsageTotals.mockResolvedValue({});
    mocks.getComboModels.mockResolvedValue(null);
    mocks.getModelInfo.mockResolvedValue({ provider: "openai", model: "gpt-4o" });
    // Policy denies the resolved model
    mocks.enforceApiKeyModelPolicy.mockResolvedValue(
      new Response(JSON.stringify({ error: "Model not allowed" }), { status: 403 }),
    );
    mocks.loadCustomCapabilities.mockResolvedValue(null);
    mocks.getProviderCredentials.mockResolvedValue({ apiKey: "k" });
    mocks.handleChatCore.mockResolvedValue(new Response("{}", { status: 200 }));
    refreshMocks.checkAndRefreshToken.mockClear();
    refreshMocks.updateProviderCredentials.mockClear();
  });

  it("denied model policy returns 403 without capability lookup, credentials, or dispatch", async () => {
    const res = await handleChat(chatRequest("hello"));

    expect(res.status).toBe(403);

    // Model resolution runs to resolve the policy target.
    expect(mocks.getModelInfo).toHaveBeenCalled();

    // Capability DB lookup must not run for a denied request.
    expect(mocks.loadCustomCapabilities).not.toHaveBeenCalled();
    // Policy was checked exactly once on the resolved target.
    expect(mocks.enforceApiKeyModelPolicy).toHaveBeenCalledOnce();

    // No credentials fetched, no provider dispatch after denial.
    expect(mocks.getProviderCredentials).not.toHaveBeenCalled();
    expect(mocks.handleChatCore).not.toHaveBeenCalled();

    // No credential write and no provider refresh either: the denied request
    // never reaches the token-refresh adapter, so nothing is persisted and
    // nothing is sent upstream.
    expect(refreshMocks.checkAndRefreshToken).not.toHaveBeenCalled();
    expect(refreshMocks.updateProviderCredentials).not.toHaveBeenCalled();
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
