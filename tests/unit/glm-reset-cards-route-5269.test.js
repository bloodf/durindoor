import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ authorize: vi.fn(), connection: vi.fn(), proxy: vi.fn(), fetch: vi.fn() }));
vi.mock("@/dashboardGuard", () => ({ canAccessManagementApi: mocks.authorize }));
vi.mock("@/lib/localDb", () => ({ getProviderConnectionById: mocks.connection }));
vi.mock("@/lib/network/connectionProxy", () => ({ resolveConnectionProxyConfig: mocks.proxy }));
vi.mock("../../open-sse/utils/proxyFetch.js", () => ({ proxyAwareFetch: mocks.fetch }));
// The GET, inventory helper, credential selector and timeout wrapper are real.
import * as route from "../../src/app/api/usage/[connectionId]/glm-reset-cards/route.js";

const saved = { id: "a", provider: "glm", authType: "apikey", apiKey: "synthetic-key-a", providerSpecificData: { proxyPoolId: "pool-a" } };
const selected = { connectionProxyEnabled: true, connectionProxyUrl: "http://selected-a.test:8080", connectionNoProxy: "", strictProxy: true, disableEnvProxy: true, vercelRelayUrl: "" };
const inventory = (fiveHourResets = [], weekResets = []) => ({ success: true, code: 200, data: { fiveHourResets, weekResets } });
const reply = (payload, status = 200) => new Response(JSON.stringify(payload), { status });
const get = (id = "a", query = "") => route.GET(new Request(`http://localhost/api/usage/${id}/glm-reset-cards${query}`), { params: Promise.resolve({ connectionId: id }) });

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-11-28T00:00:00Z"));
  mocks.authorize.mockResolvedValue(true);
  mocks.connection.mockResolvedValue(structuredClone(saved));
  mocks.proxy.mockResolvedValue(selected);
  mocks.fetch.mockImplementation(async () => reply(inventory()));
});
afterEach(() => vi.restoreAllMocks());

describe("#5269 authenticated read-only GLM route with real inventory parsing", () => {
  it("returns an empty inventory with no-store and the saved connection's credential/proxy", async () => {
    const response = await get();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ availableCount: 0, cards: [] });
    expect(mocks.authorize).toHaveBeenCalledWith(expect.any(Request));
    expect(mocks.connection).toHaveBeenCalledExactlyOnceWith("a");
    expect(mocks.proxy).toHaveBeenCalledExactlyOnceWith(saved.providerSpecificData);
    expect(mocks.fetch).toHaveBeenCalledExactlyOnceWith(
      "https://api.z.ai/api/biz/customer-package-reset/list?targetType=PERSONAL",
      expect.objectContaining({ method: "GET", headers: expect.objectContaining({ Authorization: "Bearer synthetic-key-a" }), redirect: "error", strictTls: true }),
      selected,
    );
  });

  it("returns only normalized eligible cards and excludes expired and used cards", async () => {
    mocks.fetch.mockResolvedValue(reply(inventory([
      { recordId: 1, available: true, expireTime: "2099-01-01 08:00:00", secret: "private-card" },
      { recordId: 2, available: true, expireTime: "2000-01-01 08:00:00" },
      { recordId: 3, available: false, expireTime: "invalid" },
    ])));
    expect(await (await get()).json()).toEqual({ availableCount: 1, cards: [{ recordId: 1, type: "FIVE_HOUR", expiresAt: "2099-01-01T00:00:00.000Z" }] });
  });

  it("refuses unauthorized callers before resolving a connection, proxy or provider", async () => {
    mocks.authorize.mockResolvedValue(false);
    const response = await get("private-account");
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "Unauthorized", code: "unauthorized" });
    expect(mocks.connection).not.toHaveBeenCalled();
    expect(mocks.proxy).not.toHaveBeenCalled();
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it.each([
    [null, 404, "not_found"],
    [{ ...saved, provider: "glm-cn" }, 400, "unsupported_provider"],
    [{ ...saved, provider: "zai" }, 400, "unsupported_provider"],
    [{ ...saved, authType: "cookie" }, 400, "unsupported_auth"],
    [{ ...saved, apiKey: "", accessToken: "" }, 401, "missing_credential"],
  ])("refuses unsupported or missing connections before egress: %j", async (connection, status, code) => {
    mocks.connection.mockResolvedValue(connection);
    const response = await get();
    expect(response.status).toBe(status);
    expect(await response.json()).toMatchObject({ code });
    expect(mocks.proxy).not.toHaveBeenCalled();
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it.each(["apikey", "api_key", "auth_token", "oauth"])("uses canonical stored credentials for %s without refreshing or rewriting", async (authType) => {
    const connection = { ...saved, authType, apiKey: null, accessToken: "stored-plan-key", refreshToken: "never-use-refresh" };
    const original = structuredClone(connection);
    mocks.connection.mockResolvedValue(connection);
    expect((await get()).status).toBe(200);
    expect(mocks.fetch.mock.calls[0][1].headers.Authorization).toBe("Bearer stored-plan-key");
    expect(connection).toEqual(original);
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
  });

  it("uses the canonical nested credential fallback and API-key precedence", async () => {
    mocks.connection.mockResolvedValue({ ...saved, apiKey: undefined, accessToken: "other", providerSpecificData: { apiKey: " nested-key " } });
    expect((await get()).status).toBe(200);
    expect(mocks.fetch.mock.calls[0][1].headers.Authorization).toBe("Bearer nested-key");
  });

  it("isolates simultaneous accounts and ignores caller URL, credential and proxy overrides", async () => {
    const secondProxy = { ...selected, connectionProxyUrl: "http://selected-b.test:8080" };
    mocks.connection.mockImplementation(async (id) => ({ ...saved, id, apiKey: `key-${id}`, providerSpecificData: { proxyPoolId: id } }));
    mocks.proxy.mockImplementation(async (data) => data.proxyPoolId === "a" ? selected : secondProxy);
    mocks.fetch.mockImplementation(async (_url, init) => reply(inventory([{ recordId: init.headers.Authorization.endsWith("a") ? "a" : "b", available: true, expireTime: "2099-01-01 08:00:00" }])));
    const responses = await Promise.all([get("a", "?url=https://evil.test&apiKey=caller&proxyUrl=http://evil.test&refresh=1"), get("b")]);
    expect((await responses[0].json()).cards[0].recordId).toBe("a");
    expect((await responses[1].json()).cards[0].recordId).toBe("b");
    expect(mocks.fetch.mock.calls.map(([url, init, proxy]) => [url, init.headers.Authorization, proxy.connectionProxyUrl])).toEqual([
      ["https://api.z.ai/api/biz/customer-package-reset/list?targetType=PERSONAL", "Bearer key-a", "http://selected-a.test:8080"],
      ["https://api.z.ai/api/biz/customer-package-reset/list?targetType=PERSONAL", "Bearer key-b", "http://selected-b.test:8080"],
    ]);
  });

  it.each([[401, "unauthorized"], [403, "permission_denied"], [404, "unavailable"], [429, "rate_limited"], [500, "provider_error"]])(
    "preserves HTTP %s without leaking raw provider text or retrying OAuth", async (status, code) => {
      mocks.connection.mockResolvedValue({ ...saved, authType: "oauth", refreshToken: "never-use-refresh" });
      mocks.fetch.mockResolvedValue(reply({ message: "private-token private-card" }, status));
      const response = await get();
      expect(response.status).toBe(status === 500 ? 502 : status);
      expect(await response.json()).toMatchObject({ code });
      expect(mocks.fetch).toHaveBeenCalledTimes(1);
    },
  );

  it.each([null, {}, inventory(null), inventory([{ recordId: 1, available: true, expireTime: "2099-02-30 00:00:00" }])])(
    "reports malformed provider data as failure rather than empty inventory: %j", async (payload) => {
      mocks.fetch.mockResolvedValue(reply(payload));
      const response = await get();
      expect(response.status).toBe(502);
      expect(await response.json()).toEqual({ error: "Invalid GLM reset-card inventory.", code: "malformed" });
    },
  );

  it("redacts transport, database and proxy exceptions without logging secrets", async () => {
    const logs = ["warn", "error", "log"].map((name) => vi.spyOn(console, name).mockImplementation(() => {}));
    mocks.fetch.mockRejectedValue(new Error("private-token private-card"));
    let response = await get();
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: "GLM reset-card request failed.", code: "transport_error" });
    mocks.connection.mockRejectedValueOnce(new Error("private-token private-db"));
    response = await get();
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "Could not load GLM reset-card inventory.", code: "internal_error" });
    mocks.proxy.mockRejectedValueOnce(new Error("private-proxy-password"));
    response = await get();
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "Could not load GLM reset-card inventory.", code: "internal_error" });
    for (const log of logs) expect(log).not.toHaveBeenCalled();
  });

  it("exports GET only, so no consuming method is exposed", () => {
    expect(Object.keys(route)).toEqual(["GET"]);
  });
});
