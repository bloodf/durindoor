import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  isNonAdminApiKeyCaller: vi.fn(),
  getProviderConnectionById: vi.fn(),
  getUsageHistory: vi.fn(),
  getConnectionUsageSummary: vi.fn(),
  fetchXaiQuota: vi.fn(),
  getUsageForProvider: vi.fn(),
  resolveConnectionProxyConfig: vi.fn(),
  backfillCursorConnectionIdentity: vi.fn(async (connection) => connection),
  refreshAndUpdateCredentials: vi.fn(),
}));

vi.mock("open-sse/index.js", () => ({}));
vi.mock("@/lib/usage/xaiQuotaAdapter.js", () => ({ fetchXaiQuota: mocks.fetchXaiQuota }));
vi.mock("@/lib/db/repos/monitoringUsageRepo.js", () => ({ getConnectionUsageSummary: mocks.getConnectionUsageSummary }));

vi.mock("@/dashboardGuard", () => ({ isNonAdminApiKeyCaller: mocks.isNonAdminApiKeyCaller }));
vi.mock("@/lib/localDb", () => ({ getProviderConnectionById: mocks.getProviderConnectionById }));
vi.mock("@/lib/db/repos/usageRepo.js", () => ({ getUsageHistory: mocks.getUsageHistory }));
vi.mock("open-sse/services/usage.js", () => ({ getUsageForProvider: mocks.getUsageForProvider }));
// The route forwards the app usage runtime as options.runtime. This suite pins the
// route's own boundary (connection, proxy options, force), so the DB-backed adapter
// stays out of it; its persistence binding is covered by usage-runtime-ports-v5.
vi.mock("@/sse/services/usage.js", () => ({ usageRuntime: undefined }));
vi.mock("@/lib/network/connectionProxy", () => ({ resolveConnectionProxyConfig: mocks.resolveConnectionProxyConfig }));
vi.mock("@/shared/constants/providers", () => ({ USAGE_APIKEY_PROVIDERS: ["glm", "gemini", "xai"] }));
vi.mock("@/lib/oauth/services/cursorLocalStore.js", () => ({
  backfillCursorConnectionIdentity: mocks.backfillCursorConnectionIdentity,
}));
vi.mock("@/shared/services/providerCredentials", () => ({
  refreshAndUpdateCredentials: mocks.refreshAndUpdateCredentials,
}));

describe("provider usage route credential service integration", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    mocks.resolveConnectionProxyConfig.mockResolvedValue({});
    mocks.isNonAdminApiKeyCaller.mockResolvedValue(false);
  });

  it("uses the refreshed OAuth connection and retries one forced refresh after an auth-expired result", async () => {
    const connection = {
      id: "conn-1", provider: "github", authType: "oauth", accessToken: "old-token", refreshToken: "refresh-token", providerSpecificData: {},
    };
    const refreshed = { ...connection, accessToken: "new-token" };
    const forced = { ...connection, accessToken: "forced-token" };
    mocks.getProviderConnectionById.mockResolvedValue(connection);
    mocks.refreshAndUpdateCredentials
      .mockResolvedValueOnce({ connection: refreshed, refreshed: true })
      .mockResolvedValueOnce({ connection: forced, refreshed: true });
    mocks.getUsageForProvider
      .mockResolvedValueOnce({ message: "Unauthorized 401; re-authorize" })
      .mockResolvedValueOnce({ plan: "Business", quotas: { chat: { remaining: 10 } } });
    const { GET } = await import("../../src/app/api/usage/[connectionId]/route.js");

    const response = await GET(new Request("http://localhost/api/usage/conn-1"), {
      params: Promise.resolve({ connectionId: "conn-1" }),
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ plan: "Business" });
    expect(mocks.refreshAndUpdateCredentials).toHaveBeenNthCalledWith(1, connection, false, expect.any(Object));
    expect(mocks.refreshAndUpdateCredentials).toHaveBeenNthCalledWith(2, refreshed, true, expect.any(Object));
    expect(mocks.getUsageForProvider).toHaveBeenNthCalledWith(1, refreshed, expect.any(Object), { force: false });
    expect(mocks.getUsageForProvider).toHaveBeenNthCalledWith(2, forced, expect.any(Object), { force: false });
  });

  it("never invokes OAuth refresh for an eligible API-key provider", async () => {
    const connection = { id: "conn-glm", provider: "glm", authType: "apikey", apiKey: "key", providerSpecificData: {} };
    mocks.getProviderConnectionById.mockResolvedValue(connection);
    mocks.getUsageForProvider.mockResolvedValue({ plan: "Pro", quotas: {} });
    const { GET } = await import("../../src/app/api/usage/[connectionId]/route.js");

    const response = await GET(new Request("http://localhost/api/usage/conn-glm"), {
      params: Promise.resolve({ connectionId: "conn-glm" }),
    });

    expect(response.status).toBe(200);
    expect(mocks.refreshAndUpdateCredentials).not.toHaveBeenCalled();
    expect(mocks.getUsageForProvider).toHaveBeenCalledWith(connection, expect.any(Object), { force: false });
  });

  it("forwards force=1 to both initial and OAuth-retry usage calls", async () => {
    const connection = {
      id: "conn-1", provider: "github", authType: "oauth", accessToken: "old", refreshToken: "refresh", providerSpecificData: {},
    };
    const refreshed = { ...connection, accessToken: "new" };
    const forced = { ...connection, accessToken: "forced" };
    mocks.getProviderConnectionById.mockResolvedValue(connection);
    mocks.refreshAndUpdateCredentials.mockResolvedValueOnce({ connection: refreshed }).mockResolvedValueOnce({ connection: forced });
    mocks.getUsageForProvider.mockResolvedValueOnce({ message: "Unauthorized 401" }).mockResolvedValueOnce({ quotas: {} });
    const { GET } = await import("../../src/app/api/usage/[connectionId]/route.js");

    await GET(new Request("http://localhost/api/usage/conn-1?force=1"), { params: Promise.resolve({ connectionId: "conn-1" }) });

    expect(mocks.getUsageForProvider).toHaveBeenNthCalledWith(1, refreshed, expect.any(Object), { force: true });
    expect(mocks.getUsageForProvider).toHaveBeenNthCalledWith(2, forced, expect.any(Object), { force: true });
  });

  it("redacts refresh failures in both the response and log", async () => {
    const canary = "sk-usageroutesecret123456";
    mocks.getProviderConnectionById.mockResolvedValue({
      id: "conn-1", provider: "github", authType: "oauth", accessToken: "old-token", providerSpecificData: {},
    });
    mocks.refreshAndUpdateCredentials.mockRejectedValue(new Error(`upstream ${canary}`));
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    const { GET } = await import("../../src/app/api/usage/[connectionId]/route.js");

    try {
      const response = await GET(new Request("http://localhost/api/usage/conn-1"), {
        params: Promise.resolve({ connectionId: "conn-1" }),
      });
      const body = await response.json();
      expect(response.status).toBe(401);
      expect(JSON.stringify(body)).not.toContain(canary);
      expect(JSON.stringify(body)).toContain("[redacted]");
      expect(JSON.stringify(errorLog.mock.calls)).not.toContain(canary);
    } finally {
      errorLog.mockRestore();
    }
  });
  it("refuses an OAuth credential refresh to an API key without the admin scope", async () => {
    mocks.isNonAdminApiKeyCaller.mockResolvedValue(true);
    mocks.getProviderConnectionById.mockResolvedValue({ id: "conn-1", provider: "github", authType: "oauth", accessToken: "t", refreshToken: "r", providerSpecificData: {} });
    const { GET } = await import("../../src/app/api/usage/[connectionId]/route.js");
    const response = await GET(new Request("http://localhost/api/usage/conn-1"), {
      params: Promise.resolve({ connectionId: "conn-1" }),
    });
    expect(response.status).toBe(403);
    expect(mocks.refreshAndUpdateCredentials).not.toHaveBeenCalled();
  });
  it("routes Gemini API-key connections to the usage dispatcher without OAuth refresh", async () => {
    const connection = { id: "g", provider: "gemini", authType: "apikey", apiKey: "inference" };
    mocks.getProviderConnectionById.mockResolvedValue(connection);
    mocks.getUsageForProvider.mockResolvedValue({ outcome: "unknown", quotas: {} });
    const { GET } = await import("../../src/app/api/usage/[connectionId]/route.js");
    const res = await GET(new Request("http://localhost/api/usage/g"), { params: Promise.resolve({ connectionId: "g" }) });
    expect(await res.json()).toMatchObject({ outcome: "unknown", quotas: {} });
    expect(mocks.getUsageForProvider).toHaveBeenCalledWith(connection, expect.any(Object), { force: false });
    expect(mocks.refreshAndUpdateCredentials).not.toHaveBeenCalled();
  });
  it("adds xAI management prepaid credit through the real route", async () => {
    const connection = { id: "x", provider: "xai", authType: "apikey", apiKey: "inference", managementApiKey: "management", providerSpecificData: { teamId: "t" } };
    mocks.getProviderConnectionById.mockResolvedValue(connection);
    mocks.getConnectionUsageSummary.mockResolvedValue({ requests: 0 });
    mocks.fetchXaiQuota.mockResolvedValue({ outcome: "success", quotas: { "Prepaid credit (USD)": { total: 10, isCreditBalance: true } } });
    const { GET } = await import("../../src/app/api/usage/[connectionId]/route.js");
    const res = await GET(new Request("http://localhost/api/usage/x"), { params: Promise.resolve({ connectionId: "x" }) });
    expect(await res.json()).toMatchObject({ outcome: "success", quotas: { "Prepaid credit (USD)": { total: 10 } } });
    expect(mocks.fetchXaiQuota).toHaveBeenCalledWith({ connection, proxyOptions: expect.any(Object) });
    expect(mocks.refreshAndUpdateCredentials).not.toHaveBeenCalled();
  });

  it("serves usage for a saved Codex access_token connection without refreshing it", async () => {
    const connection = {
      id: "conn-codex", provider: "codex", authType: "access_token",
      accessToken: "codex-saved-token", refreshToken: "stale-refresh-token",
      providerSpecificData: { authMethod: "access_token" },
    };
    mocks.getProviderConnectionById.mockResolvedValue(connection);
    mocks.resolveConnectionProxyConfig.mockResolvedValue({
      connectionProxyEnabled: true, connectionProxyUrl: "http://proxy.invalid:8080",
      connectionNoProxy: "localhost", strictProxy: true, disableEnvProxy: true,
    });
    mocks.getUsageForProvider.mockResolvedValue({ plan: "ChatGPT Plus", quotas: { primary: { remaining: 40 } } });
    const { GET } = await import("../../src/app/api/usage/[connectionId]/route.js");

    const response = await GET(new Request("http://localhost/api/usage/conn-codex?refresh=1"), {
      params: Promise.resolve({ connectionId: "conn-codex" }),
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ plan: "ChatGPT Plus" });
    // The saved connection is forwarded unchanged, with the durable proxy and
    // its strict/no-env options, and with force=1 from ?refresh=1.
    expect(mocks.getUsageForProvider).toHaveBeenCalledTimes(1);
    expect(mocks.getUsageForProvider).toHaveBeenCalledWith(connection, expect.any(Object), { force: true });
    const [, proxyOptions] = mocks.getUsageForProvider.mock.calls[0];
    expect(proxyOptions).toMatchObject({
      connectionProxyEnabled: true,
      connectionProxyUrl: "http://proxy.invalid:8080",
      connectionNoProxy: "localhost",
      strictProxy: true,
      disableEnvProxy: true,
    });
    // A token-only connection is never refreshable, and is never rewritten.
    expect(mocks.refreshAndUpdateCredentials).not.toHaveBeenCalled();
    expect(connection.accessToken).toBe("codex-saved-token");
    expect(connection.authType).toBe("access_token");
  });

  it("neither refreshes nor replays a saved Codex access_token connection that reports auth expiry", async () => {
    const connection = {
      id: "conn-codex-expired", provider: "codex", authType: "access_token",
      accessToken: "expired-token", refreshToken: "stale-refresh-token",
      providerSpecificData: {},
    };
    mocks.getProviderConnectionById.mockResolvedValue(connection);
    mocks.getUsageForProvider.mockResolvedValue({ message: "Unauthorized 401; re-authorize" });
    const { GET } = await import("../../src/app/api/usage/[connectionId]/route.js");

    const response = await GET(new Request("http://localhost/api/usage/conn-codex-expired"), {
      params: Promise.resolve({ connectionId: "conn-codex-expired" }),
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ message: "Unauthorized 401; re-authorize" });
    // No OAuth retry, no credential refresh, and no write back to the
    // stored token/authType.
    expect(mocks.getUsageForProvider).toHaveBeenCalledTimes(1);
    expect(mocks.refreshAndUpdateCredentials).not.toHaveBeenCalled();
    expect(connection.accessToken).toBe("expired-token");
    expect(connection.authType).toBe("access_token");
    expect(connection.refreshToken).toBe("stale-refresh-token");
  });

  it("keeps an unsupported access_token provider unavailable for usage", async () => {
    const connection = { id: "conn-github", provider: "github", authType: "access_token", accessToken: "gh-token", providerSpecificData: {} };
    mocks.getProviderConnectionById.mockResolvedValue(connection);
    const { GET } = await import("../../src/app/api/usage/[connectionId]/route.js");

    const response = await GET(new Request("http://localhost/api/usage/conn-github"), {
      params: Promise.resolve({ connectionId: "conn-github" }),
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ message: "Usage not available for this connection" });
    expect(mocks.getUsageForProvider).not.toHaveBeenCalled();
    expect(mocks.refreshAndUpdateCredentials).not.toHaveBeenCalled();
  });

});
