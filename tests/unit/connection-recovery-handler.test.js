import { beforeEach, describe, expect, it, vi } from "vitest";
import { quotaIdentityKey } from "../../src/shared/utils/quotaSnapshot.js";
import { checkFallbackError } from "../../open-sse/services/accountFallback.js";

vi.mock("open-sse/index.js", () => ({}), { virtual: true });

const mocks = vi.hoisted(() => ({
  retrySleep: vi.fn(async () => {}),
  resolveConnectionProxyConfig: vi.fn(async () => ({})),
  execute: vi.fn(),
  getProviderConnections: vi.fn(),
  updateProviderConnection: vi.fn(),
  getSettings: vi.fn(),
  getApiKeyByKey: vi.fn(),
  getApiKeyUsageLimitStatus: vi.fn(),
  getComboModels: vi.fn(),
  getModelInfo: vi.fn(),
  getProviderCredentials: vi.fn(),
  projectProviderCredentials: vi.fn(),
  markAccountUnavailable: vi.fn(),
  clearAccountError: vi.fn(),
  evaluateApiKeyAuth: vi.fn(),
  handleChatCore: vi.fn(),
  refreshAndUpdateCredentials: vi.fn(),
  refreshProviderQuota: vi.fn(),
}));

vi.mock("@/lib/localDb", () => ({
  getProviderConnections: mocks.getProviderConnections,
  updateProviderConnection: mocks.updateProviderConnection,
  getProviderConnectionById: vi.fn(), getProxyPools: async () => [],
  getQuotaReservationPressure: async () => null,
  getApiKeyProviderConnectionIds: async () => [],
  listProviderQuotaSnapshots: async () => [], getQuotaFetchState: async () => null,
  validateApiKey: vi.fn(),
  getSettings: mocks.getSettings,
  getApiKeyByKey: mocks.getApiKeyByKey,
  getApiKeyUsageLimitStatus: mocks.getApiKeyUsageLimitStatus,
}));

vi.mock("../../src/sse/services/model.js", async (importOriginal) => ({
  ...(await importOriginal()),
  getComboModels: mocks.getComboModels,
  getModelInfo: mocks.getModelInfo,
  loadCustomCapabilities: async () => null,
}));

vi.mock("../../src/sse/services/auth.js", async (importOriginal) => ({
  ...(await importOriginal()),
  markAccountUnavailable: mocks.markAccountUnavailable,
  extractApiKey: vi.fn(() => null),
  evaluateApiKeyAuth: mocks.evaluateApiKeyAuth,
  resolveClientApiKey: async () => ({ apiKey: null, auth: { ok: true, stored: false } }),
}));
vi.mock("@/lib/network/connectionProxy", () => ({
  resolveConnectionProxyConfig: mocks.resolveConnectionProxyConfig, pickProxyPoolId: () => null,
}));
vi.mock("@/shared/services/providerRateLimitEvidence", async (importOriginal) => ({
  ...(await importOriginal()),
  clearProviderRateLimitEvidence: async () => {}, recordProviderRateLimitEvidence: vi.fn(),
}));

vi.mock("@/shared/services/providerCredentials", () => ({
  refreshAndUpdateCredentials: mocks.refreshAndUpdateCredentials,
}));

vi.mock("@/shared/services/providerQuotaTracker", () => ({
  refreshProviderQuota: mocks.refreshProviderQuota,
}));

// The app token-refresh adapter keeps its real public surface. The chat
// runtime binding (src/sse/services/chatCoreRuntime.js) reads `refreshRuntime`
// at module scope, so the old two-export stub broke collection with
// `No "refreshRuntime" export is defined on the ... mock` and this whole file
// never ran a case. The partial mock below preserves every real export
// (TOKEN_EXPIRY_BUFFER_MS, refreshRuntime, runtimeOptions, ...) — including the
// adapter's own frozen `refreshRuntime`, so the runtime binding keeps the
// adapter identity instead of a rebuilt copy — and stubs only the two
// entrypoints this suite must not execute: the proactive refresh, which would
// reach the provider token endpoint, and the durable credential write, which
// would touch localDb. The real adapter is import-side-effect free (its app
// callbacks load lazily on first use), so loading it here performs no
// credential or network access.
vi.mock("../../src/sse/services/tokenRefresh.js", async (importOriginal) => ({
  ...(await importOriginal()),
  checkAndRefreshToken: vi.fn(async (_provider, credentials) => credentials),
  updateProviderCredentials: vi.fn(),
}));

// Keep the real core/admission path, but fail before any external dispatch.
vi.mock("../../open-sse/executors/index.js", () => ({
  getExecutor: () => ({ noAuth: false, execute: mocks.execute }),
}));

vi.mock("../../open-sse/handlers/chatCore.js", () => ({
  handleChatCore: mocks.handleChatCore,
}));

// Closed boundary, kept complete: the app adapter's `releaseConnection`
// needs `removeConnection` alongside the network fetch, so the boundary
// serves both. The fetch is the network callback and stays stubbed; the
// eviction only drops an in-memory cache entry the stubbed fetch never
// populates.
vi.mock("../../open-sse/services/projectId.js", () => ({
  getProjectIdForConnection: vi.fn(),
  removeConnection: vi.fn(),
}));

vi.mock("../../src/sse/services/apiKeyPolicy.js", () => ({
  enforceApiKeyModelPolicy: vi.fn(async () => null),
}));


const { handleChat, rankComboModelsByQuota, __resetAntigravity429StrikesForTests } = await import("../../src/sse/handlers/chat.js");


import { globalCircuitManager } from "../../src/lib/routing/connectionCircuitState.js";
import { getProviderCredentials } from "../../src/sse/services/auth.js";
import { acquireSlot, releaseSlot, _resetGates, getGateStats } from "../../open-sse/services/concurrencyGate.js";
import { resetPayloadAdmission } from "../../open-sse/services/payloadAdmission.js";
import "../translator/registerAll.js";

// Exercise the real outer retry policy while observing any backoff directly.
vi.mock("../../open-sse/services/transientBackendRetry.js", async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, runWithTransientBackendRetry: (action, options) =>
    actual.runWithTransientBackendRetry(action, { ...options, sleep: mocks.retrySleep }) };
});

vi.mock("@/lib/usageDb.js", () => ({
  trackPendingRequest: vi.fn(), finishActiveSession: vi.fn(),
  appendRequestLog: vi.fn(async () => {}), saveRequestDetail: vi.fn(async () => {}),
  recordTokenSaverEvent: vi.fn(async () => {}),
}));
vi.mock("../../open-sse/utils/requestLogger.js", () => ({
  createRequestLogger: async () => ({ logClientRawRequest: vi.fn(), logRawRequest: vi.fn(),
    logTargetRequest: vi.fn(), logProviderResponse: vi.fn(), logConvertedResponse: vi.fn(), logError: vi.fn() }),
}));

let row;
function request(model = "gpt-5.4", pinned = false) {
  return new Request("http://localhost/v1/chat/completions", {
    method: "POST", headers: { "content-type": "application/json", ...(pinned ? { "x-connection-id": row.id } : {}) },
    body: JSON.stringify({ model: `codex/${model}`, stream: true, messages: [{ role: "user", content: "hi" }] }),
  });
}
beforeEach(() => {
  vi.clearAllMocks();
  mocks.resolveConnectionProxyConfig.mockReset().mockResolvedValue({});
  globalCircuitManager.reset("recovery-caller-account");
  _resetGates(); resetPayloadAdmission();
  row = { id: "recovery-caller-account", provider: "codex", authType: "apikey", apiKey: "fixture-only", isActive: true,
    "modelLock_gpt-5.4": new Date(Date.now() - 1000).toISOString() };
  mocks.getProviderConnections.mockImplementation(async () => [structuredClone(row)]);
  mocks.updateProviderConnection.mockImplementation(async (_id, patch) => { Object.assign(row, patch); return structuredClone(row); });
  mocks.getSettings.mockResolvedValue({ requireApiKey: false });
  mocks.getApiKeyByKey.mockResolvedValue(null);
  mocks.getApiKeyUsageLimitStatus.mockResolvedValue({ exceeded: false });
  mocks.getComboModels.mockResolvedValue(null);
  mocks.getModelInfo.mockImplementation(async (name) => ({ provider: "codex", model: name.split("/").at(-1) }));
  mocks.markAccountUnavailable.mockResolvedValue({ shouldFallback: true, cooldownMs: 2000 });
});

describe("real chat recovery selection", () => {
  it.each([false, true])("returns selection-busy once without outer reselection, sleep or dispatch, pinned=%s", async (pinned) => {
    const lease = globalCircuitManager.acquireRecoveryLease(row.id, "gpt-5.4", row["modelLock_gpt-5.4"]);
    expect(lease.acquired).toBe(true);
    const response = await handleChat(request("gpt-5.4", pinned));
    expect(response.status).toBe(503);
    expect(await response.text()).toContain("Connection recovery in progress");
    expect(mocks.getProviderConnections).toHaveBeenCalledTimes(pinned ? 2 : 1);
    expect(mocks.retrySleep).not.toHaveBeenCalled();
    expect(mocks.handleChatCore).not.toHaveBeenCalled();
    expect(mocks.execute).not.toHaveBeenCalled();
    expect(mocks.markAccountUnavailable).not.toHaveBeenCalled();
    globalCircuitManager.releaseLease(row.id, "gpt-5.4", lease.leaseToken);
  });

  it("returns pinned dispatch-claim contention once without outer reselection, sleep or dispatch", async () => {
    // Acquire after eligibility filtering but before dispatch, during the actual
    // selector's credential projection. This exercises the second busy return.
    let lease;
    mocks.resolveConnectionProxyConfig.mockImplementationOnce(async () => {
      lease = globalCircuitManager.acquireRecoveryLease(row.id, "gpt-5.4", row["modelLock_gpt-5.4"]);
      return {};
    });
    const response = await handleChat(request("gpt-5.4", true));
    expect(lease.acquired).toBe(true);
    expect(response.status).toBe(503);
    expect(await response.text()).toContain("Connection recovery in progress");
    expect(mocks.getProviderConnections).toHaveBeenCalledTimes(2);
    expect(mocks.retrySleep).not.toHaveBeenCalled();
    expect(mocks.handleChatCore).not.toHaveBeenCalled();
    expect(mocks.execute).not.toHaveBeenCalled();
    expect(mocks.markAccountUnavailable).not.toHaveBeenCalled();
    globalCircuitManager.releaseLease(row.id, "gpt-5.4", lease.leaseToken);
  });

  it.each([false, true])("reports a busy probe as 503 after sibling success lazily clears its lock, pinned=%s", async (pinned) => {
    mocks.handleChatCore.mockImplementation(async (options) => {
      if (options.modelInfo.model === "gpt-5.4") {
        return { success: true, response: new Response(new ReadableStream({ start(controller) {
          controller.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"hi"}}]}\n\n'));
        } }), { headers: { "content-type": "text/event-stream" } }) };
      }
      const attemptStartedAt = options.onProviderAttempt();
      await options.onRequestSuccess({ attemptStartedAt });
      return { success: true, response: new Response("ok") };
    });
    const first = await handleChat(request("gpt-5.4", true));
    expect(first.status).toBe(200);
    const sibling = await handleChat(request("gpt-5.3-codex", true));
    expect(sibling.status).toBe(200);
    expect(row["modelLock_gpt-5.4"]).toBeNull();
    const selected = await getProviderCredentials("codex", null, "gpt-5.4", { connectionRecovery: true });
    expect(selected).toEqual({ connectionRecoveryBusy: true });
    const blocked = await handleChat(request("gpt-5.4", pinned));
    expect(blocked.status).toBe(503);
    expect(blocked.headers.has("retry-after")).toBe(false);
    expect(await blocked.text()).toContain("Connection recovery in progress");
    expect(mocks.handleChatCore).toHaveBeenCalledTimes(2);
    expect(mocks.markAccountUnavailable).not.toHaveBeenCalled();
    await first.body.cancel();
    await sibling.body.cancel();
    expect((await getProviderCredentials("codex", null, "gpt-5.4", { connectionRecovery: true })).connectionId).toBe(row.id);
  });

  it("keeps healthy unpinned accounts eligible after real core queue timeout without trying a sibling", async () => {
    const { handleChatCore } = await vi.importActual("../../open-sse/handlers/chatCore.js");
    mocks.handleChatCore.mockImplementation(handleChatCore);
    // Both saved accounts are healthy. The saturated provider gate is local
    // pressure, not evidence against either connection's credentials.
    delete row["modelLock_gpt-5.4"];
    const sibling = { ...row, id: "healthy-sibling-account" };
    mocks.getProviderConnections.mockImplementation(async () => structuredClone([row, sibling]));
    mocks.getSettings.mockResolvedValue({ requireApiKey: false, providerConcurrencyLimits: { codex: 1 } });
    await acquireSlot("codex", 1);
    vi.useFakeTimers();
    try {
      const pending = handleChat(request("gpt-5.4"));
      await vi.waitFor(() => expect(getGateStats().codex?.queued).toBe(1));
      await vi.advanceTimersByTimeAsync(120001);
      const response = await pending;
      expect(response.status).toBe(503);
      expect(await response.text()).toContain("timed out");
      expect(mocks.markAccountUnavailable).not.toHaveBeenCalled();
      expect(mocks.updateProviderConnection).not.toHaveBeenCalled();
      expect(mocks.handleChatCore).toHaveBeenCalledTimes(1);
      expect(mocks.handleChatCore.mock.calls[0][0].connectionId).toBe(row.id);
      expect(mocks.execute).not.toHaveBeenCalled();
      expect(getGateStats().codex).toEqual({ current: 1, queued: 0 });
      const selected = await getProviderCredentials("codex", null, "gpt-5.4", { connectionRecovery: true });
      expect(selected.connectionId).toBe(row.id);
    } finally { vi.useRealTimers(); releaseSlot("codex"); _resetGates(); resetPayloadAdmission(); }
  });

  it("returns real core queue timeout without provider cooldown writes", async () => {
    const { handleChatCore } = await vi.importActual("../../open-sse/handlers/chatCore.js");
    mocks.handleChatCore.mockImplementation(handleChatCore);
    mocks.getSettings.mockResolvedValue({ requireApiKey: false, providerConcurrencyLimits: { codex: 1 } });
    await acquireSlot("codex", 1);
    vi.useFakeTimers();
    try {
      const pending = handleChat(request("gpt-5.4", true));
      await vi.waitFor(() => expect(getGateStats().codex?.queued).toBe(1));
      await vi.advanceTimersByTimeAsync(120001);
      const response = await pending;
      expect(response.status).toBe(503);
      expect(await response.text()).toContain("timed out");
      expect(mocks.markAccountUnavailable).not.toHaveBeenCalled();
      expect(mocks.updateProviderConnection).not.toHaveBeenCalled();
    } finally { vi.useRealTimers(); releaseSlot("codex"); _resetGates(); resetPayloadAdmission(); }
  });

  it("keeps the app adapter's frozen refresh runtime bound to the chat core runtime", async () => {
    // Regression guard for the app/core boundary extraction. The chat runtime
    // binding reads the adapter's `refreshRuntime` at module scope, so an
    // adapter stub without that export broke collection before a single case
    // in this file ran. The adapter identity must survive the mock seam, and
    // only the side-effecting entrypoints stay stubbed.
    const adapter = await import("../../src/sse/services/tokenRefresh.js");
    const { chatCoreRuntime } = await import("../../src/sse/services/chatCoreRuntime.js");

    expect(Object.isFrozen(adapter.refreshRuntime)).toBe(true);
    expect(chatCoreRuntime.refreshRuntime).toBe(adapter.refreshRuntime);
    expect(Object.keys(adapter.refreshRuntime).sort()).toEqual([
      "claimCodexRefreshAttempt",
      "exchangeAntigravityRefresh",
      "refreshXaiAccessToken",
    ]);
    for (const callback of Object.values(adapter.refreshRuntime)) {
      expect(typeof callback).toBe("function");
    }
    // The adapter's real constants and validators survive the seam.
    expect(adapter.TOKEN_EXPIRY_BUFFER_MS).toBe(5 * 60 * 1000);
    expect(Object.isFrozen(adapter.runtimeOptions)).toBe(true);
    expect(adapter.runtimeOptions.runtime).toBe(adapter.refreshRuntime);
    expect(adapter.shouldRefreshCredentials).toBeTypeOf("function");
    expect(adapter.getAccessToken).toBeTypeOf("function");
    // Only the proactive network refresh and the durable credential write are
    // stubbed, so this suite still performs no external call and no DB write.
    expect(vi.isMockFunction(adapter.checkAndRefreshToken)).toBe(true);
    expect(vi.isMockFunction(adapter.updateProviderCredentials)).toBe(true);
  });
});
