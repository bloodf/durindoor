import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSettings: vi.fn(),
  getComboForModel: vi.fn(),
  getComboByName: vi.fn(),
  getComboModels: vi.fn(),
  getModelInfo: vi.fn(),
  getProviderCredentials: vi.fn(),
  getProviderConnections: vi.fn(),
  getQuotaReservationPressure: vi.fn(),
  markAccountUnavailable: vi.fn(),
  clearAccountError: vi.fn(),
  extractApiKey: vi.fn(),
  evaluateApiKeyAuth: vi.fn(),
  hasValidCliToken: vi.fn(),
  handleChatCore: vi.fn(),
}));

// The real app token-refresh adapter is captured here so the mock seam below
// can prove it kept the untouched module instead of a stand-in.
const refreshMocks = vi.hoisted(() => ({
  actual: null,
  checkAndRefreshToken: vi.fn(async (_provider, credentials) => credentials),
  updateProviderCredentials: vi.fn(),
}));

vi.mock("@/lib/localDb", () => ({
  getSettings: mocks.getSettings,
  getComboForModel: mocks.getComboForModel,
  getComboByName: mocks.getComboByName,
  getProviderConnections: mocks.getProviderConnections,
  getQuotaReservationPressure: mocks.getQuotaReservationPressure,
}));


vi.mock("../../open-sse/index.js", () => ({}));

vi.mock("../../open-sse/utils/kimchiUserAgent.js", () => ({
  getKimchiUserAgent: () => "kimchi/0.1.01",
  updateKimchiUserAgent: async () => "kimchi/0.1.01",
}));
vi.mock("../../src/sse/services/model.js", () => ({
  getComboModels: mocks.getComboModels,
  getModelInfo: mocks.getModelInfo,
  getComboCanonicalName: async (model) => model === "combo-ag" ? "combo-ag" : null,
  createRoutableModelIdChecker: () => () => true,
  loadCustomCapabilities: async () => null,
  parseModel: (model) => {
    const [providerAlias, ...parts] = model.split("/");
    return { providerAlias: parts.length ? providerAlias : null, model: parts.length ? parts.join("/") : providerAlias };
  },
}));

vi.mock("../../src/sse/services/auth.js", () => ({
  getProviderCredentials: mocks.getProviderCredentials,
  getProviderCredentialsWithQuotaPreflight: mocks.getProviderCredentials,
  markAccountUnavailable: mocks.markAccountUnavailable,
  clearAccountError: mocks.clearAccountError,
  extractApiKey: mocks.extractApiKey,
  evaluateApiKeyAuth: mocks.evaluateApiKeyAuth,
  resolveClientApiKey: async (request, options) => ({
    apiKey: mocks.extractApiKey(request),
    auth: await mocks.evaluateApiKeyAuth(mocks.extractApiKey(request), { ...options, request }),
  }),
  hasValidCliToken: mocks.hasValidCliToken,
}));

// The app token-refresh adapter keeps its real public surface. The chat-core
// runtime binding (src/sse/services/chatCoreRuntime.js) reads
// `refreshRuntime` at module scope, so a two-export whole-module stub broke
// collection with `No "refreshRuntime" export is defined on the ... mock`
// before a single assertion ran. The partial mock below preserves every real
// export (TOKEN_EXPIRY_BUFFER_MS, refreshRuntime, runtimeOptions, ...) and
// stubs only the two entrypoints this suite must not execute: the proactive
// refresh, which would reach the provider token endpoint, and the durable
// credential write, which would touch localDb. The real adapter is
// import-side-effect free — its app callbacks load lazily on first use — so
// loading it here performs no credential or network access, and the frozen
// adapter identity the runtime binds stays the authoritative one.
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

function makeRequest(model = "combo-ag") {
  return new Request("http://localhost/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      messages: [{ role: "user", content: "hello" }],
    }),
  });
}

function capacityError(model = "claude-opus-4-6-thinking") {
  return JSON.stringify({
    error: {
      code: 503,
      message: `No capacity available for model ${model} on the server`,
      status: "UNAVAILABLE",
      details: [{
        "@type": "type.googleapis.com/google.rpc.ErrorInfo",
        reason: "MODEL_CAPACITY_EXHAUSTED",
        domain: "cloudcode-pa.googleapis.com",
        metadata: { model },
      }],
    },
  });
}

describe("Antigravity combo capacity cycling", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getSettings.mockResolvedValue({
      requireApiKey: false,
      comboStrategy: "fallback",
      comboStickyRoundRobinLimit: 1,
      rtkEnabled: false,
      headroomEnabled: false,
      cavemanEnabled: false,
      ponytailEnabled: false,
    });
    mocks.getComboForModel.mockImplementation(async (model) => (
      model === "combo-ag"
        ? { name: "combo-ag", models: ["ag/claude-opus-4-6-thinking", "kiro/claude-sonnet-4.5"] }
        : null
    ));
    mocks.getComboByName.mockImplementation(async (name) => (
      name === "combo-ag"
        ? { id: "combo-ag-id", name: "combo-ag", allowedConnectionIds: [] }
        : null
    ));
    mocks.getComboModels.mockImplementation(async (model) => (
      model === "combo-ag"
        ? ["ag/claude-opus-4-6-thinking", "kiro/claude-sonnet-4.5"]
        : null
    ));
    mocks.getModelInfo.mockImplementation(async (modelStr) => {
      if (modelStr === "ag/claude-opus-4-6-thinking") {
        return { provider: "antigravity", model: "claude-opus-4-6-thinking" };
      }
      if (modelStr === "kiro/claude-sonnet-4.5") {
        return { provider: "kiro", model: "claude-sonnet-4.5" };
      }
      return { provider: null, model: modelStr };
    });
    mocks.getProviderConnections.mockResolvedValue([]);
    mocks.getQuotaReservationPressure.mockResolvedValue(new Map());
    mocks.markAccountUnavailable.mockResolvedValue({ shouldFallback: true, cooldownMs: 0 });
    mocks.evaluateApiKeyAuth.mockResolvedValue({ ok: true, reason: null, stored: false });
    mocks.hasValidCliToken.mockResolvedValue(false);
  });

  it("restarts the Antigravity account sweep after all accounts report model capacity before trying the next combo model", async () => {
    const excludeSnapshots = [];

    let antigravityEmptySweepCount = 0;
    mocks.getProviderCredentials.mockImplementation(async (provider, excludeConnectionIds) => {
      const excluded = [...(excludeConnectionIds || [])];
      excludeSnapshots.push({ provider, excluded });

      if (provider === "kiro") {
        return { connectionId: "kiro-1", connectionName: "Kiro 1" };
      }

      if (excluded.length === 0) {
        antigravityEmptySweepCount += 1;
        return { connectionId: "ag-1", connectionName: `AG 1 sweep ${antigravityEmptySweepCount}` };
      }

      if (excluded.length === 1 && excluded[0] === "ag-1") {
        return { connectionId: "ag-2", connectionName: "AG 2" };
      }

      return null;
    });

    mocks.handleChatCore.mockImplementation(async ({ modelInfo }) => {
      if (modelInfo.provider === "kiro") {
        return { success: true, response: new Response("kiro-ok", { status: 200 }) };
      }
      if (antigravityEmptySweepCount >= 2) {
        return { success: true, response: new Response("ag-ok", { status: 200 }) };
      }
      return { success: false, status: 503, error: capacityError() };
    });

    const response = await handleChat(makeRequest());

    expect(response.status, await response.clone().text()).toBe(200);
    expect(await response.text()).toBe("ag-ok");
    expect(excludeSnapshots).toEqual([
      { provider: "antigravity", excluded: [] },
      { provider: "antigravity", excluded: ["ag-1"] },
      { provider: "antigravity", excluded: ["ag-1", "ag-2"] },
      { provider: "antigravity", excluded: [] },
    ]);
    expect(mocks.handleChatCore).not.toHaveBeenCalledWith(
      expect.objectContaining({
        modelInfo: expect.objectContaining({ provider: "kiro" }),
      }),
    );

    // The core dispatch carries the credential object the core derives its
    // egress proxy contract from (buildChatProxyOptions in
    // open-sse/handlers/chatCore.js), so the mandatory proxy context is
    // asserted exactly per attempt — never as "any object". The sweep
    // restarts with ag-1 after ag-2 reported capacity, so the third attempt
    // is ag-1 again with the second sweep's credential name.
    expect(mocks.handleChatCore.mock.calls.map(([options]) => options.credentials)).toEqual([
      { connectionId: "ag-1", connectionName: "AG 1 sweep 1" },
      { connectionId: "ag-2", connectionName: "AG 2" },
      { connectionId: "ag-1", connectionName: "AG 1 sweep 2" },
    ]);
    for (const [options] of mocks.handleChatCore.mock.calls) {
      expect(options.modelInfo).toEqual({ provider: "antigravity", model: "claude-opus-4-6-thinking" });
      expect(options.connectionId).toBe(options.credentials.connectionId);
    }

    // Offline: this sweep neither reached a provider token endpoint nor wrote
    // credentials, so the two stubbed entrypoints stayed uncalled.
    expect(refreshMocks.checkAndRefreshToken).not.toHaveBeenCalled();
    expect(refreshMocks.updateProviderCredentials).not.toHaveBeenCalled();
  }, 10000);

  // Regression for the checkpoint 8e8 failure: the whole-module token-refresh
  // stub dropped `refreshRuntime`, so the chat-core runtime binding threw
  // `No "refreshRuntime" export is defined on the ... mock` while the module
  // graph was still loading and no assertion of this file could run. The seam
  // must stay a partial mock that keeps the real adapter surface.
  it("keeps the real frozen refreshRuntime binding the chat-core runtime reads", async () => {
    const appRefresh = await import("../../src/sse/services/tokenRefresh.js");
    const { chatCoreRuntime } = await import("../../src/sse/services/chatCoreRuntime.js");

    // The partial mock must have loaded the untouched adapter: the seam below
    // is only meaningful when it compares against the real module.
    expect(refreshMocks.actual, "the partial mock must capture the real adapter module").not.toBeNull();

    // The mocked adapter still exposes the real export shape. A stub that
    // dropped a named export broke collection at the chat-core binding.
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
    for (const [name, port] of Object.entries(appRefresh.refreshRuntime)) {
      expect(typeof port, `refreshRuntime.${name} must stay callable`).toBe("function");
      expect(vi.isMockFunction(port), `refreshRuntime.${name} must stay the real adapter port`).toBe(false);
    }

    // Identity: the chat core binds that exact object, and the adapter's own
    // runtime options carry it too, so both app callers share one authority.
    expect(chatCoreRuntime.refreshRuntime).toBe(appRefresh.refreshRuntime);
    expect(appRefresh.runtimeOptions.runtime).toBe(appRefresh.refreshRuntime);

    // Only the two entrypoints this suite must not execute are test doubles —
    // the proactive refresh (provider token endpoint) and the durable
    // credential write (localDb).
    expect(appRefresh.checkAndRefreshToken).toBe(refreshMocks.checkAndRefreshToken);
    expect(appRefresh.updateProviderCredentials).toBe(refreshMocks.updateProviderCredentials);
  });
});
