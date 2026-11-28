import { describe, it, expect, vi } from "vitest";
import { providerCheckin, LIMITS } from "../../open-sse/services/providerCheckin/adapters.js";
import { createCheckinController, checkinDay } from "../../open-sse/services/providerCheckin/controller.js";
const account = { id: "account-secret", provider: "codebuddy-cn", accessToken: "secret-marker", providerSpecificData: { machineId: "machine-secret" } };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
const call = (provider, mode, body, status = 200, extra = {}) => {
  const fetchImpl = vi.fn(async () => json(body, status));
  return { fetchImpl, promise: providerCheckin(provider, account, mode, { fetchImpl, timezoneId: "Asia/Shanghai", ...extra }) };
};
describe("frozen check-in adapters (synthetic evidence only)", () => {
  it.each(["codebuddy-cn", "codebuddy-intl"])("%s regional endpoint and auth", async provider => {
    const t = call(provider, "probe", { code: 0, data: { active: true, today_checked_in: false } });
    expect((await t.promise).kind).toBe("claimable");
    const [url, init] = t.fetchImpl.mock.calls[0];
    expect(url).toBe(`https://${provider.endsWith("cn") ? "copilot.tencent.com" : "www.codebuddy.ai"}/v2/billing/meter/checkin-activity-status`);
    expect(init.headers.Authorization).toBe("Bearer secret-marker"); expect(init.headers["X-Domain"]).toBe(new URL(url).hostname);
    expect(init.body).toBe("{}"); expect(init.redirect).toBe("error");
  });
  it.each([10001, 1001])("CodeBuddy 400 %s already", async code => {
    expect((await call("codebuddy-cn", "claim", { code }, 400).promise).kind).toBe("already-claimed");
  });
  it.each(["qoder", "qoder-cn"])("%s probes never claim VIEW_DETAILS", async provider => {
    const t = call(provider, "probe", { campaigns: [{ actionType: "VIEW_DETAILS", claimStatus: "CLAIMED" }] });
    expect((await t.promise).kind).toBe("inactive"); expect(t.fetchImpl).toHaveBeenCalledTimes(1);
    expect(t.fetchImpl.mock.calls[0][0]).toBe(`https://${provider === "qoder" ? "openapi.qoder.sh" : "openapi.qoder.com.cn"}/sash/api/v1/me/campaigns`);
    expect(t.fetchImpl.mock.calls[0][1].headers["Cosy-MachineToken"]).toBe("machine-secret");
  });
  it("Qoder positive claimed predicate", async () => {
    expect((await call("qoder-cn", "claim", { campaigns: [{ actionType: "CLAIM_BENEFIT", claimStatus: "CLAIMED" }] }).promise).kind).toBe("already-claimed");
  });
  it.each([{ replayed: true }, { data: { benefit: { amount: 12 } } }, {}])("Qoder claim envelope %j", async body => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(json({ campaigns: [{ actionType: "CLAIM_BENEFIT", claimStatus: "CLAIMABLE", campaignId: "a/b" }] })).mockResolvedValueOnce(json(body));
    const r = await providerCheckin("qoder", account, "claim", { fetchImpl });
    expect(r.kind).toBe(body.replayed ? "already-claimed" : body.data ? "claimed" : "unknown");
    expect(fetchImpl.mock.calls[1][0]).toContain("/a%2Fb/claim"); expect(fetchImpl).toHaveBeenCalledTimes(2);
    if (r.kind === "unknown") expect(r).not.toHaveProperty("credit");
  });
  it.each([1, 2])("MiniMax envelope %s", async claim_result => {
    const t = call("minimax", "claim", { data: { claim_result, points: 800 } });
    expect((await t.promise).kind).toBe(claim_result === 2 ? "already-claimed" : "claimed");
    expect(t.fetchImpl.mock.calls[0][0]).toBe("https://agent.minimax.cn/minimax-cloud/api/v1/signin/claim?timezone_id=Asia%2FShanghai");
  });
  it("MiniMax read-only today and business error", async () => {
    expect((await call("minimax", "probe", { panel: { days: [{ isToday: true, status: 3 }] } }).promise).kind).toBe("already-claimed");
    expect((await call("minimax", "claim", { base_resp: { status_code: 1004 }, data: { claim_result: 1 } }).promise).kind).toBe("failed");
  });
  it.each([401, 403, 500])("HTTP %s never credits", async status => {
    const r = await call("minimax", "claim", { data: { claim_result: 1, points: 800 } }, status).promise;
    expect(r).not.toHaveProperty("credit"); expect(["failed", "unknown"]).toContain(r.kind);
  });
  it.each(["<secret-marker>", "x".repeat(LIMITS.bodyBytes + 1), "{}"])("malformed/oversize/ambiguous is redacted", async text => {
    const fetchImpl = vi.fn(async () => new Response(text));
    const r = await providerCheckin("codebuddy-cn", account, "claim", { fetchImpl });
    expect(r.kind).toBe("unknown"); expect(JSON.stringify(r)).not.toContain("secret-marker"); expect(r).not.toHaveProperty("credit");
  });
  it("stalled transport and body obey caller abort", async () => {
    for (const fetchImpl of [() => new Promise(() => {}), async () => new Response(new ReadableStream({ start() {} }))]) {
      const c = new AbortController();
      const p = providerCheckin("minimax", account, "claim", { fetchImpl, signal: c.signal, timezoneId: "UTC" });
      c.abort(); expect((await p).kind).toBe("unknown");
    }
  });
  it("finite timeout without caller abort", async () => {
    vi.useFakeTimers();
    try {
      const p = providerCheckin("minimax", account, "claim", { fetchImpl: () => new Promise(() => {}), timezoneId: "UTC" });
      await vi.advanceTimersByTimeAsync(LIMITS.timeoutMs); expect((await p).kind).toBe("unknown");
    } finally { vi.useRealTimers(); }
  });
  it("selected proxy strict, failures safe, no fallback", async () => {
    const fetchImpl = vi.fn(async () => { throw new Error("secret-marker"); });
    const r = await providerCheckin("codebuddy-cn", account, "claim", { fetchImpl, proxyOptions: { connectionProxyEnabled: true, connectionProxyUrl: "http://selected" } });
    expect(fetchImpl.mock.calls[0][2].strictProxy).toBe(true); expect(fetchImpl).toHaveBeenCalledTimes(1); expect(JSON.stringify(r)).not.toContain("secret-marker");
  });
  it.each(["cline", "workbuddy", "raccoon", "other"])("%s unsupported zero outbound", async provider => {
    const fetchImpl = vi.fn(); expect((await providerCheckin(provider, account, "claim", { fetchImpl })).kind).toBe("unsupported"); expect(fetchImpl).not.toHaveBeenCalled();
  });
});
describe("inert opt-in controller", () => {
  function setup(body = { code: 0, data: { credit: 5 } }) {
    const reserved = new Set(); const marks = []; const schedule = vi.fn(() => 123); const unschedule = vi.fn();
    const fetchImpl = vi.fn(async () => json(body));
    const c = createCheckinController({ getAccounts: async () => [account, { ...account, id: "second" }, { ...account, provider: "codebuddy-intl" }],
      reserve: async key => { if (reserved.has(key)) return false; reserved.add(key); return true; }, mark: async (...args) => marks.push(args),
      now: () => Date.UTC(2026, 10, 28), schedule, unschedule, transport: { fetchImpl } });
    return { c, schedule, unschedule, fetchImpl, marks, reserved };
  }
  const settings = { enabled: true, selections: [{ provider: account.provider, accountId: account.id }] };
  it("default/import/disabled no outbound and no timer; explicit selection required", async () => {
    const t = setup(); await t.c.run(); t.c.configure({ enabled: true }); await t.c.run();
    expect(t.schedule).not.toHaveBeenCalled(); expect(t.fetchImpl).not.toHaveBeenCalled();
    t.c.configure(settings); expect(t.schedule).toHaveBeenCalledTimes(1); t.c.stop();
    expect(t.unschedule).toHaveBeenCalledWith(123); await t.c.run(); expect(t.fetchImpl).not.toHaveBeenCalled();
  });
  it("daily concurrent account/region isolation", async () => {
    const t = setup(); t.c.configure({ enabled: true, selections: [...settings.selections, { provider: account.provider, accountId: "second" }, { provider: "codebuddy-intl", accountId: account.id }] });
    await Promise.all([t.c.run(), t.c.run()]); await t.c.run();
    expect(t.fetchImpl).toHaveBeenCalledTimes(3); expect(t.marks).toHaveLength(3); expect(t.reserved.size).toBe(3); t.c.stop();
  });
  it("unknown is fenced without success mark or replay", async () => {
    const t = setup({}); t.c.configure(settings); expect((await t.c.run())[0].kind).toBe("unknown");
    await t.c.run(); expect(t.marks).toHaveLength(0); expect(t.fetchImpl).toHaveBeenCalledTimes(1); t.c.stop();
  });
  it("probe never reserves or claims", async () => {
    const t = setup({ code: 0, data: { active: true, today_checked_in: false } }); t.c.configure(settings);
    await t.c.run({ mode: "probe" }); expect(t.reserved.size).toBe(0); expect(t.fetchImpl.mock.calls[0][0]).toContain("activity-status"); t.c.stop();
  });
  it("UTC+8 and MiniMax zone boundaries", () => {
    const now = Date.UTC(2026, 10, 28, 17); expect(checkinDay("qoder", now)).toBe("2026-11-29"); expect(checkinDay("minimax", now, "UTC")).toBe("2026-11-28");
  });
});

describe("persistence boundary using real disposable filesystem", () => {
  it("atomic reservations fence two owners and restart; unknown never marks success", async () => {
    const { mkdtemp, open, rm, readdir } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os"); const { join } = await import("node:path");
    const dir = await mkdtemp(join(tmpdir(), "checkin-"));
    const fetchImpl = vi.fn(async () => json({}));
    const controllers = [];
    try {
      const deps = { getAccounts: async () => [account], reserve: async key => {
        try { const f = await open(join(dir, key), "wx", 0o600); await f.close(); return true; }
        catch (e) { if (e.code === "EEXIST") return false; throw e; }
      }, mark: vi.fn(), schedule: () => 1, unschedule: () => {}, now: () => Date.UTC(2026, 10, 28), transport: { fetchImpl } };
      for (let i = 0; i < 3; i++) {
        const c = createCheckinController(deps); c.configure({ enabled: true, selections: [{ provider: account.provider, accountId: account.id }] }); controllers.push(c);
      }
      await Promise.all(controllers.slice(0, 2).map(c => c.run())); await controllers[2].run();
      expect(fetchImpl).toHaveBeenCalledTimes(1); expect(deps.mark).not.toHaveBeenCalled();
      expect(await readdir(dir)).toHaveLength(1); expect(JSON.stringify(await readdir(dir))).not.toContain(account.id);
    } finally { controllers.forEach(c => c.stop()); await rm(dir, { recursive: true, force: true }); }
  });
  it("disable during pending account read prevents dispatch", async () => {
    let release; const fetchImpl = vi.fn();
    const c = createCheckinController({ getAccounts: () => new Promise(r => { release = r; }), reserve: async () => true, mark: async () => {}, schedule: () => 1, unschedule: () => {}, transport: { fetchImpl } });
    c.configure({ enabled: true, selections: [{ provider: account.provider, accountId: account.id }] });
    const p = c.run(); await Promise.resolve(); c.stop(); release([account]); await p;
    expect(fetchImpl).not.toHaveBeenCalled();
  });
  it("dependency stall releases controller after bounded wait", async () => {
    vi.useFakeTimers();
    try {
      const c = createCheckinController({ getAccounts: () => new Promise(() => {}), schedule: () => 1, unschedule: () => {} });
      c.configure({ enabled: true, selections: [{ provider: account.provider, accountId: account.id }] });
      const p = c.run(); await vi.advanceTimersByTimeAsync(10000); expect((await p)[0].kind).toBe("failed"); expect(c.status().running).toBe(false); c.stop();
    } finally { vi.useRealTimers(); }
  });
});
