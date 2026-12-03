// Registration of TokenRouter Management Key quota tracking (9router #3047).
//
// Covers the four activation surfaces: the encrypted top-level credential on
// create/update, the registry usage flags and dispatcher wiring, and the quota
// rows the dashboard renders. Every Management API read is mocked; no provider
// call, no inference request and no real credential is involved.
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../open-sse/utils/proxyFetch.js", () => ({ proxyAwareFetch: vi.fn() }));
vi.mock("@/dashboardGuard", () => ({
  isOperatorRequest: vi.fn(async () => true),
  canManageAccessConfig: vi.fn(async () => true),
  isNonAdminApiKeyCaller: vi.fn(async () => false),
}));
vi.mock("@/lib/localDb", () => ({
  getProviderConnections: vi.fn(),
  getProviderConnectionById: vi.fn(),
  getProviderNodes: vi.fn(() => []),
  getProviderNodeById: vi.fn(),
  getProxyPoolById: vi.fn(),
  createProviderConnection: vi.fn(async (data) => ({ id: "tokenrouter-fixture", ...data })),
  updateProviderConnection: vi.fn(async (id, data) => ({ id, provider: "tokenrouter", authType: "apikey", ...data })),
  deleteProviderConnection: vi.fn(),
}));

const { proxyAwareFetch } = await import("../../open-sse/utils/proxyFetch.js");
const { getUsageForProvider } = await import("../../open-sse/services/usage.js");
const { USAGE_SUPPORTED_PROVIDERS, USAGE_APIKEY_PROVIDERS } = await import("../../src/shared/constants/providers.js");
const { parseQuotaData } = await import("../../src/app/(dashboard)/dashboard/usage/components/ProviderLimits/utils.js");
const { sanitizeProviderConnectionForClient } = await import("@/lib/providers/sanitizeProviderConnectionForClient.js");
const models = await import("@/lib/localDb");
const { POST: create } = await import("@/app/api/providers/route.js");
const { PUT: update } = await import("@/app/api/providers/[id]/route.js");

const WALLET_URL = "https://api.tokenrouter.com/api/management/self/wallet";
const KEYS_URL = "https://api.tokenrouter.com/api/management/api-keys?page=1&page_size=100";
const reply = (body, status = 200) => new Response(JSON.stringify(body), { status });
const wallet = { data: { topUpBalance: 70, voucherEfficientAmount: 30 } };
const limitedKey = { name: "production", used_quota: 2.5, remain_quota: 7.5, unlimited_quota: false, status: 1, expired_time: 1800000000 };
const unlimitedKey = { name: "unlimited", used_quota: 1, unlimited_quota: true, status: 1, expired_time: -1 };
const connection = { id: "tokenrouter-fixture", provider: "tokenrouter", authType: "apikey", name: "fixture", apiKey: "inference-fixture", managementApiKey: "management-fixture", providerSpecificData: { managementApiKey: "nested-fixture" } };
const request = (body, method = "POST") => new Request("http://localhost/api/providers/tokenrouter-fixture", { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const params = { params: Promise.resolve({ id: connection.id }) };
const assertRedacted = (body) => {
  const json = JSON.stringify(body);
  expect(json).not.toContain("management-fixture");
  expect(json).not.toContain("nested-fixture");
  expect(json).not.toContain("inference-fixture");
};
const row = (rows, name) => rows.find((entry) => entry.name === name);

beforeEach(() => {
  vi.clearAllMocks();
  models.getProviderConnections.mockResolvedValue([connection]);
  models.getProviderConnectionById.mockResolvedValue(connection);
});

describe("TokenRouter quota registration", () => {
  it("publishes the provider in both registry-derived quota lists", () => {
    expect(USAGE_SUPPORTED_PROVIDERS).toContain("tokenrouter");
    expect(USAGE_APIKEY_PROVIDERS).toContain("tokenrouter");
  });

  it("reads key quotas and the USD wallet through the usage dispatcher", async () => {
    proxyAwareFetch.mockResolvedValueOnce(reply(wallet)).mockResolvedValueOnce(reply({ data: { items: [limitedKey, unlimitedKey] } }));
    const usage = await getUsageForProvider(connection, null);

    // Two fixed authenticated reads; never an inference request, never the inference key.
    expect(proxyAwareFetch.mock.calls.map(([url]) => url)).toEqual([WALLET_URL, KEYS_URL]);
    for (const [, options] of proxyAwareFetch.mock.calls) expect(options.headers.Authorization).toBe("Bearer management-fixture");
    expect(usage.plan).toBe("TokenRouter");
    expect(usage.message).toBeUndefined();
    expect(usage.quotas["Account Balance"]).toMatchObject({ total: 100, currency: "USD", isCreditBalance: true });
    expect(usage.quotas["Key: production"]).toMatchObject({ used: 2.5, total: 10, remaining: 7.5, neverExpires: false });
    expect(usage.quotas["Key: unlimited"]).toMatchObject({ unlimited: true, neverExpires: true, expiresAt: null });

    const rows = parseQuotaData("tokenrouter", usage);
    expect(row(rows, "Key: production")).toMatchObject({ used: 2.5, total: 10, remainingPercentage: 75, unlimited: false, resetAt: "2027-01-15T08:00:00.000Z", recurring: false });
    expect(row(rows, "Key: production")).not.toHaveProperty("remaining");
    // An unlimited key has no meter, so it must never render as a 0% bar.
    expect(row(rows, "Key: unlimited")).toMatchObject({ used: 1, total: 0, unlimited: true, neverExpires: true, remainingPercentage: 100, resetAt: null });
    expect(row(rows, "Account Balance")).toMatchObject({ total: 100, isCreditBalance: true, currency: "USD" });
  });

  it.each([401, 403])("reports HTTP %s as an unusable Management Key without rows", async (status) => {
    proxyAwareFetch.mockResolvedValueOnce(reply(wallet)).mockResolvedValueOnce(reply({}, status));
    const usage = await getUsageForProvider(connection, null);
    expect(usage).toMatchObject({ plan: "TokenRouter", quotas: {}, message: "TokenRouter Management Key is invalid or lacks access." });
    assertRedacted(usage);
  });

  it("keeps the key rows and reports a failed wallet read beside them", async () => {
    proxyAwareFetch.mockRejectedValueOnce(new Error("management-fixture")).mockResolvedValueOnce(reply({ data: { items: [limitedKey] } }));
    const usage = await getUsageForProvider(connection, null);
    expect(usage.quotas).not.toHaveProperty("Account Balance");
    expect(usage.quotas["Key: production"]).toMatchObject({ used: 2.5, total: 10 });
    // The dashboard hides the whole table while `message` is set, so a partial
    // read must travel as a notice next to the rows it still reported.
    expect(usage.message).toBeUndefined();
    expect(usage.notice).toMatch(/Wallet balance is unavailable/);
    assertRedacted(usage);
  });

  it("refuses a relay without issuing any request", async () => {
    const usage = await getUsageForProvider(connection, { vercelRelayUrl: "https://relay.example" });
    expect(usage).toMatchObject({ quotas: {}, message: "TokenRouter usage is unavailable through a relay." });
    expect(proxyAwareFetch).not.toHaveBeenCalled();
  });

  it("never reads a management credential from plaintext metadata", async () => {
    const usage = await getUsageForProvider({ ...connection, managementApiKey: undefined, providerSpecificData: { managementApiKey: "nested-fixture", managementKey: "nested-fixture" } }, null);
    expect(usage).toMatchObject({ quotas: {}, message: "TokenRouter Management Key is unavailable." });
    expect(proxyAwareFetch).not.toHaveBeenCalled();
  });
});

describe("TokenRouter management credential boundaries", () => {
  it("stores a separate credential on create and redacts the response", async () => {
    const res = await create(request({ provider: "tokenrouter", name: "fixture", apiKey: "inference-fixture", managementApiKey: "  management-fixture  ", providerSpecificData: { managementApiKey: "nested-fixture" } }));
    expect(res.status).toBe(201);
    const saved = models.createProviderConnection.mock.calls[0][0];
    expect(saved.managementApiKey).toBe("management-fixture");
    expect(saved.apiKey).toBe("inference-fixture");
    expect(saved.providerSpecificData.managementApiKey).toBeFalsy();
    assertRedacted(await res.json());
  });

  it("updates and clears the field, and leaves it alone when untouched", async () => {
    for (const managementApiKey of ["management-fixture", ""]) {
      const res = await update(request({ managementApiKey }, "PUT"), params);
      expect(res.status).toBe(200);
      expect(models.updateProviderConnection.mock.calls.at(-1)[1].managementApiKey).toBe(managementApiKey);
      assertRedacted(await res.json());
    }
    const res = await update(request({ name: "renamed" }, "PUT"), params);
    expect(res.status).toBe(200);
    expect(models.updateProviderConnection.mock.calls.at(-1)[1]).not.toHaveProperty("managementApiKey");
  });

  it("keeps the credential out of another provider's connection and the client inventory", async () => {
    models.getProviderConnectionById.mockResolvedValue({ ...connection, provider: "deepseek" });
    const res = await update(request({ managementApiKey: "management-fixture" }, "PUT"), params);
    expect(res.status).toBe(200);
    expect(models.updateProviderConnection.mock.calls.at(-1)[1]).not.toHaveProperty("managementApiKey");
    assertRedacted(sanitizeProviderConnectionForClient(connection));
  });
});
