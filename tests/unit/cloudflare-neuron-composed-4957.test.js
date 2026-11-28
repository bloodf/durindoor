import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { proxyAwareFetch } from "../../open-sse/utils/proxyFetch.js";
import { getUsageForProvider } from "../../open-sse/services/usage.js";
import { parseQuotaData } from "../../src/app/(dashboard)/dashboard/usage/components/ProviderLimits/quotaParsers.js";

vi.mock("../../open-sse/utils/proxyFetch.js", () => ({ proxyAwareFetch: vi.fn() }));

const connection = { provider: "cloudflare-ai", apiKey: "fixture-token", providerSpecificData: { accountId: "account-a", baseUrl: "https://invalid.example" } };
const payload = (groups) => ({ data: { viewer: { accounts: [{ aiInferenceAdaptiveGroups: groups }] } } });

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-16T23:59:59Z"));
});
afterEach(() => vi.useRealTimers());

describe("Cloudflare usage to dashboard quota", () => {
  it.each([[2500.25, 75], [15000.5, 0]])("preserves %s neurons through the handler and parser", async (used, remainingPercentage) => {
    proxyAwareFetch.mockResolvedValue(Response.json(payload([{ count: 4, sum: { totalNeurons: used } }])));
    const proxy = { url: "http://proxy.fixture", strictProxy: true };
    const usage = await getUsageForProvider(connection, proxy);
    expect(proxyAwareFetch.mock.calls[0][0]).toBe("https://api.cloudflare.com/client/v4/graphql");
    expect(proxyAwareFetch.mock.calls[0][2]).toBe(proxy);
    expect(usage.requests).toBe(4);
    expect(parseQuotaData("cloudflare-ai", usage)).toEqual([{
      name: "Daily free allocation", used, total: 10000, unit: "neurons", unlimited: false,
      remainingPercentage, resetAt: "2026-10-17T00:00:00.000Z"
    }]);
  });

  it.each([
    [{ errors: [{ message: "denied" }], data: null }, connection],
    [payload([{ count: 2, sum: {} }]), connection],
    [{ data: { viewer: { accounts: [] } } }, connection],
    [null, { ...connection, providerSpecificData: {} }],
  ])("does not invent a zero quota for unavailable data", async (body, selectedConnection) => {
    if (body) proxyAwareFetch.mockResolvedValue(Response.json(body));
    const usage = await getUsageForProvider(selectedConnection);
    expect(usage).toHaveProperty("message");
    expect(parseQuotaData("cloudflare-ai", usage)).toEqual([]);
  });
});
