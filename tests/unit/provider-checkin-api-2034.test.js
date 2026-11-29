import { beforeEach, afterEach, describe, it, expect, vi } from "vitest";
import { mkdtemp, rm, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NextRequest } from "next/server";
const state = vi.hoisted(() => ({ settings: {}, rows: [], dir: "", valid: false, proxy: {}, fetch: vi.fn() }));
vi.mock("@/lib/localDb", () => ({
  getSettings: async () => state.settings,
  updateSettings: async patch => { state.settings = { ...state.settings, ...patch }; return state.settings; },
  getProviderConnectionById: async id => state.rows.find(r => r.id === id),
  getApiKeyByKey: async () => null, validateApiKey: async () => false, validateGatewayKey: async () => false,
}));
vi.mock("@/lib/auth/dashboardSession", () => ({ verifyDashboardAuthToken: async token => state.valid && token === "session" }));
vi.mock("@/shared/utils/machineId", () => ({ getConsistentMachineId: async () => "machine-token" }));
vi.mock("@/lib/auth/trustedPeer", () => ({ hasTrustedPeerHeaders: () => false }));
vi.mock("@/lib/dataDir.js", () => ({ get DATA_DIR() { return state.dir; } }));
vi.mock("@/lib/network/connectionProxy.js", () => ({ resolveConnectionProxyConfig: vi.fn(async () => state.proxy) }));
vi.mock("../../open-sse/utils/proxyFetch.js", () => ({ proxyAwareFetch: (...args) => state.fetch(...args) }));
import { GET, PATCH, POST } from "../../src/app/api/checkin/route.js";
import { validateCheckinConfig } from "../../src/lib/providerCheckin/config.js";
const config = { enabled: true, selections: [{ provider: "codebuddy-cn", accountId: "account-one" }] };
const json = body => new Response(JSON.stringify(body));
function request(method, body, { origin = "http://localhost", cookie = true, signal } = {}) {
  return new NextRequest("http://localhost/api/checkin", { method, signal, headers: {
    host: "localhost", "content-type": "application/json", ...(origin ? { origin } : {}), ...(cookie ? { cookie: "auth_token=session" } : {}),
  }, ...(body !== undefined ? { body: typeof body === "string" ? body : JSON.stringify(body) } : {}) });
}
beforeEach(async () => {
  state.dir = await mkdtemp(join(tmpdir(), "checkin-api-"));
  state.settings = {}; state.valid = true; state.proxy = {};
  state.rows = [{ id: "account-one", provider: "codebuddy-cn", isActive: true, accessToken: "secret-marker", providerSpecificData: { machineId: "private-machine" } }];
  state.fetch.mockReset().mockImplementation(async () => json({ code: 0, data: { credit: 5 } }));
});
afterEach(async () => { await rm(state.dir, { recursive: true, force: true }); });
describe("authenticated explicit check-in API", () => {
  it("rejects missing/invalid session outside middleware and forged identity", async () => {
    state.valid = false;
    for (const handler of [GET, PATCH, POST]) expect((await handler(request(handler === GET ? "GET" : "POST", handler === GET ? undefined : config))).status).toBe(401);
    expect(state.fetch).not.toHaveBeenCalled(); expect(await readdir(state.dir)).toEqual([]);
  });
  it("foreign origin fails closed for mutations", async () => {
    for (const handler of [PATCH, POST]) expect((await handler(request("POST", config, { origin: "https://evil.example" }))).status).toBe(401);
    expect(state.settings).toEqual({}); expect(state.fetch).not.toHaveBeenCalled();
  });
  it("GET default/import/disabled is status only, never persists or schedules", async () => {
    for (const autoCheckin of [undefined, { enabled: true }, { enabled: false, selections: [] }]) {
      state.settings = { autoCheckin };
      const before = JSON.stringify(state.settings);
      expect((await GET(request("GET"))).status).toBe(200);
      expect((await POST(request("POST", { mode: "claim" }))).status).toBe(409);
      expect(JSON.stringify(state.settings)).toBe(before);
    }
    expect(state.fetch).not.toHaveBeenCalled(); expect(await readdir(state.dir)).toEqual([]);
  });
  it("unrelated providerCheckin opt-in cannot enable status or dispatch", async () => {
    state.settings = { providerCheckin: config };
    expect(await (await GET(request("GET"))).json()).toEqual({ config: { enabled: false, selections: [] }, lifecycle: "stopped" });
    for (const mode of ["probe", "claim"]) expect((await POST(request("POST", { mode }))).status).toBe(409);
    expect(state.settings).toEqual({ providerCheckin: config });
    expect(state.fetch).not.toHaveBeenCalled(); expect(await readdir(state.dir)).toEqual([]);
  });
  it.each(["{", "null", "[]", "true", "42", '"claim"', JSON.stringify({ mode: "claim", force: true }), "x".repeat(32769)])("rejects invalid action body", async body => {
    expect((await POST(request("POST", body))).status).toBe(400); expect(state.fetch).not.toHaveBeenCalled();
  });
  it.each([null, [], true, 42, "settings", { enabled: 1, selections: [] }, { enabled: true, selections: [] }, { ...config, force: true }, { ...config, selections: [...config.selections, ...config.selections] }, { enabled: true, selections: [{ provider: "minimax", accountId: "a" }] }])("strict bounded config validation", async body => {
    expect((await PATCH(request("PATCH", body))).status).toBe(400); expect(state.fetch).not.toHaveBeenCalled();
  });
  it("persists explicit opt-in via existing settings API; probe never reserves", async () => {
    state.fetch.mockImplementation(async () => json({ code: 0, data: { active: true, today_checked_in: false } }));
    expect((await PATCH(request("PATCH", config))).status).toBe(200);
    expect(state.settings.autoCheckin).toEqual(config);
    expect(state.settings).not.toHaveProperty("providerCheckin");
    const response = await POST(request("POST", { mode: "probe" }));
    expect((await response.json()).results[0].kind).toBe("claimable");
    expect(state.fetch.mock.calls[0][0]).toContain("activity-status");
    expect(await readdir(join(state.dir, "provider-checkin-reservations"))).toEqual([]);
  });
  it("claim survives new handler/controller instances with one durable fence", async () => {
    state.settings.autoCheckin = config;
    expect((await (await POST(request("POST", { mode: "claim" }))).json()).results[0].kind).toBe("claimed");
    await POST(request("POST", { mode: "claim" })); expect(state.fetch).toHaveBeenCalledTimes(1);
    expect(await readdir(join(state.dir, "provider-checkin-reservations"))).toHaveLength(1);
  });
  it("parallel claims share the production filesystem reservation", async () => {
    state.settings.autoCheckin = config;
    await Promise.all(Array.from({ length: 8 }, () => POST(request("POST", { mode: "claim" }))));
    expect(state.fetch).toHaveBeenCalledTimes(1);
  });
  it("unknown never credits or replays; upstream text and credentials stay private", async () => {
    state.settings.autoCheckin = config; state.fetch.mockResolvedValue(new Response("secret-marker campaign-private"));
    const response = JSON.stringify(await (await POST(request("POST", { mode: "claim" }))).json());
    expect(response).toContain("unknown"); expect(response).not.toMatch(/secret-marker|campaign-private|credit/);
    await POST(request("POST", { mode: "claim" })); expect(state.fetch).toHaveBeenCalledTimes(1);
  });
  it.each([null, {}, "bad\r\nsecret"])("malformed token has no outbound or false success", async accessToken => {
    state.settings.autoCheckin = config; state.rows[0].accessToken = accessToken;
    const response = await (await POST(request("POST", { mode: "claim" }))).json();
    expect(JSON.stringify(response)).not.toContain("claimed"); expect(state.fetch).not.toHaveBeenCalled();
  });
  it("respects exact regional provider, account id and active state", async () => {
    for (const patch of [{ provider: "codebuddy-intl" }, { id: "other" }, { isActive: false }]) {
      const original = state.rows[0]; state.rows[0] = { ...original, ...patch };
      expect((await PATCH(request("PATCH", config))).status).toBe(400); state.rows[0] = original;
    }
    expect(state.fetch).not.toHaveBeenCalled();
  });
  it("account and regional claims are isolated", async () => {
    state.rows.push({ ...state.rows[0], id: "account-two" }, { ...state.rows[0], id: "intl", provider: "codebuddy-intl" });
    state.settings.autoCheckin = { enabled: true, selections: state.rows.map(r => ({ provider: r.provider, accountId: r.id })) };
    await POST(request("POST", { mode: "claim" }));
    expect(state.fetch).toHaveBeenCalledTimes(3);
    expect(await readdir(join(state.dir, "provider-checkin-reservations"))).toHaveLength(3);
  });
  it("forwards caller-selected effective proxy strictly without replay", async () => {
    state.settings.autoCheckin = config; state.proxy = { connectionProxyEnabled: true, connectionProxyUrl: "http://selected" };
    await POST(request("POST", { mode: "claim" }));
    expect(state.fetch.mock.calls[0][2]).toMatchObject({ ...state.proxy, strictProxy: true });
    expect(state.fetch.mock.calls[0][1].noTransportReplay).toBe(true);
  });
  it("failed selected proxy and relay are never bypassed", async () => {
    for (const proxy of [{ source: "error" }, { vercelRelayUrl: "https://relay" }]) {
      state.proxy = proxy; state.settings.autoCheckin = config;
      await POST(request("POST", { mode: "probe" }));
    }
    expect(state.fetch).not.toHaveBeenCalled();
  });
  it("disable between Qoder discovery and claim cancels dispatch", async () => {
    state.rows[0].provider = "qoder";
    state.settings.autoCheckin = { enabled: true, selections: [{ provider: "qoder", accountId: "account-one" }] };
    state.fetch.mockImplementation(async () => {
      state.settings.autoCheckin = { enabled: false, selections: [] };
      return json({ campaigns: [{ actionType: "CLAIM_BENEFIT", claimStatus: "CLAIMABLE", campaignId: "private" }] });
    });
    await POST(request("POST", { mode: "claim" })); expect(state.fetch).toHaveBeenCalledTimes(1);
  });
  it("aborted request remains stopped with zero dispatch", async () => {
    state.settings.autoCheckin = config; const c = new AbortController(); c.abort();
    await POST(request("POST", { mode: "claim" }, { signal: c.signal })); expect(state.fetch).not.toHaveBeenCalled();
  });
  it("disable aborts a pending transport and never permits replay", async () => {
    state.settings.autoCheckin = config;
    state.fetch.mockImplementation(() => new Promise(() => {}));
    const pending = POST(request("POST", { mode: "claim" }));
    await vi.waitFor(() => expect(state.fetch).toHaveBeenCalledTimes(1));
    state.settings.autoCheckin = { enabled: false, selections: [] };
    const result = JSON.stringify(await (await pending).json());
    expect(result).not.toMatch(/credit|"kind":"claimed"/);
    state.settings.autoCheckin = config;
    await POST(request("POST", { mode: "claim" }));
    expect(state.fetch).toHaveBeenCalledTimes(1);
  });
  it("parallel probes use an exclusive request lease without claims", async () => {
    state.settings.autoCheckin = config;
    let release;
    state.fetch.mockImplementation(() => new Promise(resolve => { release = resolve; }));
    const first = POST(request("POST", { mode: "probe" }));
    await vi.waitFor(() => expect(state.fetch).toHaveBeenCalledTimes(1));
    expect((await POST(request("POST", { mode: "probe" }))).status).toBe(503);
    release(json({ code: 0, data: { active: true, today_checked_in: false } }));
    await first;
    expect(state.fetch).toHaveBeenCalledTimes(1);
    expect(await readdir(join(state.dir, "provider-checkin-reservations"))).toEqual([]);
  });
  it("account deactivation during Qoder discovery blocks its claim", async () => {
    state.rows[0].provider = "qoder";
    state.settings.autoCheckin = { enabled: true, selections: [{ provider: "qoder", accountId: "account-one" }] };
    state.fetch.mockImplementation(async () => {
      state.rows[0].isActive = false;
      return json({ campaigns: [{ actionType: "CLAIM_BENEFIT", claimStatus: "CLAIMABLE", campaignId: "private" }] });
    });
    const result = JSON.stringify(await (await POST(request("POST", { mode: "claim" }))).json());
    expect(result).not.toContain("claimed"); expect(state.fetch).toHaveBeenCalledTimes(1);
  });
  it("machine-bound CLI uses existing origin exception; identity headers do not", async () => {
    state.valid = false;
    const cli = request("PATCH", config, { cookie: false, origin: "https://elsewhere.example" });
    cli.headers.set("x-9r-cli-token", "machine-token");
    expect((await PATCH(cli)).status).toBe(200);
    const forged = request("POST", { mode: "probe" }, { cookie: false });
    forged.headers.set("x-user-id", "operator");
    expect((await POST(forged)).status).toBe(401);
    expect(state.fetch).not.toHaveBeenCalled();
  });
  it("stalled request reads have a fixed deadline", async () => {
    vi.useFakeTimers();
    try {
      const req = new NextRequest("http://localhost/api/checkin", { method: "POST", duplex: "half", headers: {
        host: "localhost", origin: "http://localhost", cookie: "auth_token=session", "content-type": "application/json",
      }, body: new ReadableStream({ start() {} }) });
      const result = POST(req);
      await vi.advanceTimersByTimeAsync(2001);
      expect((await result).status).toBe(400); expect(state.fetch).not.toHaveBeenCalled();
    } finally { vi.useRealTimers(); }
  });
  it("maps only opted-in CN MiniMax Code accounts to the frozen CN adapter", async () => {
    const selection = { enabled: true, selections: [{ provider: "minimax-code", accountId: "account-one" }], timezoneId: "Asia/Shanghai" };
    state.rows[0] = { ...state.rows[0], provider: "minimax-code", providerSpecificData: { region: "cn", enableSessionDispatch: true } };
    expect((await PATCH(request("PATCH", selection))).status).toBe(200);
    state.fetch.mockImplementation(async () => json({ data: { claim_result: 1, points: 12 } }));
    const response = await (await POST(request("POST", { mode: "claim" }))).json();
    expect(response.results[0]).toMatchObject({ provider: "minimax-code", kind: "claimed", credit: 12 });
    expect(state.fetch.mock.calls[0][0]).toContain("https://agent.minimax.cn/");
    // Each timezone has its own permanent fence; returning to the first cannot replay.
    state.settings.autoCheckin = { ...selection, timezoneId: "UTC" };
    await POST(request("POST", { mode: "claim" }));
    state.settings.autoCheckin = selection;
    await POST(request("POST", { mode: "claim" }));
    expect(state.fetch).toHaveBeenCalledTimes(2);
  });
  it.each([{ region: "en", enableSessionDispatch: true }, { region: "cn", enableSessionDispatch: false }, {}])("rejects global or disabled MiniMax accounts", async metadata => {
    state.rows[0] = { ...state.rows[0], provider: "minimax-code", providerSpecificData: metadata };
    expect((await PATCH(request("PATCH", { enabled: true, selections: [{ provider: "minimax-code", accountId: "account-one" }], timezoneId: "UTC" }))).status).toBe(400);
    expect(state.fetch).not.toHaveBeenCalled();
  });
  it("MiniMax API-key provider cannot cross into the CN account host", async () => {
    state.rows[0] = { ...state.rows[0], provider: "minimax", apiKey: "api-secret" };
    expect((await PATCH(request("PATCH", { enabled: true, selections: [{ provider: "minimax", accountId: "account-one" }], timezoneId: "UTC" }))).status).toBe(400);
    expect(state.fetch).not.toHaveBeenCalled();
  });
  it("timezone validation is bounded", () => {
    expect(validateCheckinConfig({ ...config, timezoneId: "x".repeat(101) })).toBeNull();
    expect(validateCheckinConfig({ ...config, selections: Array(101).fill(config.selections[0]) })).toBeNull();
  });
});
