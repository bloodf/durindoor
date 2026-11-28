import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../open-sse/utils/proxyFetch.js", () => ({ proxyAwareFetch: vi.fn() }));
import { proxyAwareFetch } from "../../open-sse/utils/proxyFetch.js";
import { getUsageForProvider } from "../../open-sse/services/usage.js";
import { getCloudflareUsage } from "../../open-sse/services/usage/cloudflare.js";

const connection = { provider: "cloudflare-ai", apiKey: "fixture-token", providerSpecificData: { accountId: "account-a", baseUrl: "https://evil.example" } };
const payload = (groups) => ({ data: { viewer: { accounts: [{ aiInferenceAdaptiveGroups: groups }] } } });

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-16T23:59:59Z"));
});
afterEach(() => vi.useRealTimers());

describe("Cloudflare Workers AI usage", () => {
  it("dispatches account and proxy to the fixed endpoint and preserves fractional usage", async () => {
    proxyAwareFetch.mockResolvedValue(Response.json(payload([{ count: 4, sum: { totalNeurons: 2500.25 } }])));
    const proxy = { url: "http://proxy.fixture", strictProxy: true };
    const usage = await getUsageForProvider(connection, proxy);
    const [url, init, selectedProxy] = proxyAwareFetch.mock.calls[0];
    expect(url).toBe("https://api.cloudflare.com/client/v4/graphql");
    expect(selectedProxy).toBe(proxy);
    expect(init.headers.Authorization).toBe("Bearer fixture-token");
    const body = JSON.parse(init.body);
    expect(body.variables).toEqual({ accountTag: "account-a", since: "2026-10-16T00:00:00.000Z" });
    expect(body.query).toContain("aiInferenceAdaptiveGroups");
    expect(body.query).toContain("sum { totalNeurons }");
    expect(usage).toEqual({ plan: "Workers AI · daily free allocation", requests: 4, resetDate: "2026-10-17T00:00:00.000Z", quotas: { neurons: { name: "Daily free allocation", used: 2500.25, total: 10000, unit: "neurons", unlimited: false, remainingPercentage: 75, resetAt: "2026-10-17T00:00:00.000Z" } } });
  });
  it("reports empty authorized usage as zero and rolls over at UTC midnight", async () => {
    proxyAwareFetch.mockResolvedValue(Response.json(payload([])));
    vi.setSystemTime(new Date("2026-10-17T00:00:00Z"));
    const usage = await getUsageForProvider(connection);
    expect(usage.quotas.neurons.used).toBe(0);
    expect(usage.quotas.neurons.remainingPercentage).toBe(100);
    expect(usage.resetDate).toBe("2026-10-18T00:00:00.000Z");
    expect(JSON.parse(proxyAwareFetch.mock.calls[0][1].body).variables.since).toBe("2026-10-17T00:00:00.000Z");
  });
  it("retains over-allocation usage", async () => {
    proxyAwareFetch.mockResolvedValue(Response.json(payload([{ count: 20, sum: { totalNeurons: 15000.5 } }])));
    expect((await getUsageForProvider(connection)).quotas.neurons).toMatchObject({ used: 15000.5, total: 10000, remainingPercentage: 0 });
  });
  it("refuses missing account or token without a request", async () => {
    expect(await getUsageForProvider({ ...connection, providerSpecificData: {} })).toEqual({ message: "Missing Cloudflare Account ID" });
    expect(await getCloudflareUsage("", { accountId: "account-a" })).toEqual({ message: "No Cloudflare API token available" });
    expect(proxyAwareFetch).not.toHaveBeenCalled();
  });
  it.each([
    { errors: [{ message: "fixture-token denied" }], data: null },
    { data: { viewer: { accounts: [] } } },
    payload([{ count: 2, sum: {} }]),
    payload([{ count: 2, sum: { totalNeurons: "" } }]),
  ])("does not turn unavailable or malformed analytics into zero", async (body) => {
    proxyAwareFetch.mockResolvedValue(Response.json(body));
    const usage = await getUsageForProvider(connection);
    expect(usage.message).toContain("unavailable");
    expect(JSON.stringify(usage)).not.toContain("fixture-token");
    expect(usage).not.toHaveProperty("quotas");
  });
  it("reports permission and transport failures without exposing secrets", async () => {
    proxyAwareFetch.mockResolvedValueOnce(new Response("fixture-token denied", { status: 403 }));
    expect(await getUsageForProvider(connection)).toEqual({ message: "Cloudflare analytics error: 403" });
    proxyAwareFetch.mockRejectedValueOnce(new Error("fixture-token"));
    expect(await getUsageForProvider(connection)).toEqual({ message: "Failed to fetch Cloudflare usage" });
  });
  it("uses each selected account and proxy independently", async () => {
    proxyAwareFetch.mockImplementation(async () => Response.json(payload([])));
    const proxyA = { url: "http://proxy-a" };
    const proxyB = { url: "http://proxy-b" };
    await getUsageForProvider(connection, proxyA);
    await getUsageForProvider({ ...connection, apiKey: "token-b", providerSpecificData: { accountId: "account-b" } }, proxyB);
    expect(JSON.parse(proxyAwareFetch.mock.calls[1][1].body).variables.accountTag).toBe("account-b");
    expect(proxyAwareFetch.mock.calls[1][1].headers.Authorization).toBe("Bearer token-b");
    expect(proxyAwareFetch.mock.calls[1][2]).toBe(proxyB);
    expect(proxyAwareFetch.mock.calls[0][2]).toBe(proxyA);
  });
});
