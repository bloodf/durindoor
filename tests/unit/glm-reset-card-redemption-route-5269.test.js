import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ operator: vi.fn(), management: vi.fn(), connection: vi.fn(), proxy: vi.fn(), fetch: vi.fn() }));
vi.mock("@/dashboardGuard", () => ({ isOperatorRequest: m.operator, canAccessManagementApi: m.management }));
vi.mock("@/lib/localDb", () => ({ getProviderConnectionById: m.connection }));
vi.mock("@/lib/network/connectionProxy", () => ({ resolveConnectionProxyConfig: m.proxy }));
vi.mock("../../open-sse/utils/proxyFetch.js", () => ({ proxyAwareFetch: m.fetch }));
import { POST } from "../../src/app/api/usage/[connectionId]/glm-reset-cards/redeem/route.js";

const saved = { id: "a", provider: "glm", authType: "oauth", accessToken: "synthetic-secret", refreshToken: "never-refresh", providerSpecificData: { proxyPoolId: "selected" } };
const proxy = { connectionProxyEnabled: true, connectionProxyUrl: "http://selected.test:8080", strictProxy: true, disableEnvProxy: true };
const card = { recordId: 7, type: "FIVE_HOUR", expiresAt: "2099-01-01T00:00:00.000Z" };
const reply = (body, status = 200) => new Response(JSON.stringify(body), { status });
const list = () => reply({ success: true, code: 200, data: { fiveHourResets: [{ recordId: 7, available: true, expireTime: card.expiresAt }], weekResets: [] } });
const post = (body = { recordId: 7, type: "FIVE_HOUR" }, headers = {}) => POST(new Request("http://localhost/api/usage/a/glm-reset-cards/redeem", { method: "POST", headers: { host: "localhost", origin: "http://localhost", "content-type": "application/json", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) }), { params: Promise.resolve({ connectionId: "a" }) });
beforeEach(() => {
  vi.resetAllMocks();
  m.operator.mockResolvedValue(true); m.management.mockResolvedValue(true);
  m.connection.mockResolvedValue(structuredClone(saved)); m.proxy.mockResolvedValue(proxy);
  m.fetch.mockImplementation(async (_url, options) => options.method === "GET" ? list() : reply({ success: true, code: 200 }));
});
afterEach(() => vi.restoreAllMocks());

describe("frozen5269 consuming boundary with real helper", () => {
  it("checks the selected inventory then sends exact frozen payload once through the selected proxy", async () => {
    const response = await post();
    expect(response.status).toBe(200); expect(await response.json()).toEqual({ reset: true, uncertain: false });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(m.fetch).toHaveBeenCalledTimes(2);
    const [url, options, egress] = m.fetch.mock.calls[1];
    expect(url).toBe("https://api.z.ai/api/biz/customer-package-reset/use"); expect(egress).toBe(proxy);
    expect(options).toMatchObject({ method: "POST", redirect: "error", strictTls: true, noTransportReplay: true, forceFreshSocket: true, headers: { Authorization: "Bearer synthetic-secret" } });
    expect(JSON.parse(options.body)).toEqual({ targetType: "PERSONAL", resetType: "FIVE_HOUR", recordId: 7, requestId: expect.stringMatching(/^[0-9a-f-]{36}$/) });
    await expect(m.connection.mock.results[0].value).resolves.toEqual(saved);
  });
  it.each(["operator", "management"])("denies missing %s authority before lookup (including inference-key clients)", async (gate) => {
    m[gate].mockResolvedValue(false);
    expect((await post(undefined, { authorization: "Bearer inference-key" })).status).toBe(403);
    expect(m.connection).not.toHaveBeenCalled(); expect(m.fetch).not.toHaveBeenCalled();
  });
  it.each([{ origin: "https://foreign.test" }, { origin: "null" }, { "sec-fetch-site": "cross-site" }])("denies foreign origin metadata %j", async (headers) => {
    expect((await post(undefined, headers)).status).toBe(403); expect(m.connection).not.toHaveBeenCalled();
  });
  it.each(["{", null, [], {}, { recordId: " ", type: "WEEK" }, { recordId: 7, type: "OTHER" }, { recordId: 7, type: "WEEK", url: "https://foreign.test" }])("rejects malformed body %j before lookup", async (body) => {
    expect((await post(body)).status).toBe(400); expect(m.connection).not.toHaveBeenCalled();
  });
  it.each([[null,404], [{ ...saved, provider: "glm-cn" },400], [{ ...saved, authType: "cookie" },400], [{ ...saved, accessToken: "" },401]])("rejects unsupported saved connection %j", async (connection, status) => {
    m.connection.mockResolvedValue(connection); expect((await post()).status).toBe(status); expect(m.fetch).not.toHaveBeenCalled();
  });
  it.each([{ recordId: "7", type: "FIVE_HOUR" }, { recordId: 7, type: "WEEK" }, { recordId: 99, type: "FIVE_HOUR" }])("requires exact typed card identity in this account %j", async (body) => {
    expect((await post(body)).status).toBe(409); expect(m.fetch).toHaveBeenCalledTimes(1);
  });
  it("refuses expired cards before consuming", async () => {
    m.fetch.mockResolvedValue(reply({ success: true, code: 0, data: { fiveHourResets: [{ recordId: 7, available: true, expireTime: "2000-01-01T00:00:00Z" }], weekResets: [] } }));
    expect((await post()).status).toBe(409); expect(m.fetch).toHaveBeenCalledTimes(1);
  });
  it.each(["timeout", "malformed", "rejected", "false_success"])("reports %s as unknown without replay or secret disclosure", async (mode) => {
    m.fetch.mockImplementation(async (_url, options) => {
      if (options.method === "GET") return list();
      if (mode === "timeout") throw new Error("synthetic-secret provider-private");
      if (mode === "malformed") return new Response("private invalid JSON");
      return reply({ success: mode === "false_success", code: 500, error: "synthetic-secret" }, mode === "rejected" ? 401 : 200);
    });
    const response = await post(); expect(response.status).toBe(502);
    const result = await response.json(); expect(result).toMatchObject({ reset: false, uncertain: true, code: "unknown_outcome" });
    expect(JSON.stringify(result)).not.toContain("synthetic-secret"); expect(m.fetch).toHaveBeenCalledTimes(2);
  });
  it("excludes concurrent submissions on the same connection", async () => {
    let release; m.fetch.mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }));
    const first = post(); await vi.waitFor(() => expect(release).toBeTypeOf("function"));
    expect((await post()).status).toBe(409); release(list()); expect((await first).status).toBe(200);
  });
});
