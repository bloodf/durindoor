// Usage runtime callback boundary (#2255/#2314): open-sse usage readers take
// their persistence through injected callbacks, and the app adapter owns one
// stable SenseNova instance. Fully synthetic: no DB, credentials or network.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  proxyAwareFetch: vi.fn(),
  getProviderConnectionById: vi.fn(),
  compareAndSwapProviderSpecificData: vi.fn(),
  getUsageHistory: vi.fn()
}));

vi.mock("../../open-sse/utils/proxyFetch.js", () => ({ proxyAwareFetch: mocks.proxyAwareFetch }));
vi.mock("@/lib/localDb", () => ({
  getProviderConnectionById: mocks.getProviderConnectionById,
  compareAndSwapProviderSpecificData: mocks.compareAndSwapProviderSpecificData
}));
vi.mock("@/lib/db/repos/usageRepo.js", () => ({ getUsageHistory: mocks.getUsageHistory }));

import { getXaiUsage } from "../../open-sse/services/usage/misc.js";
import { getUsageForProvider } from "../../open-sse/services/usage.js";
import {
  createSensenovaUsage, getSensenovaUsage,
  PSD_ACCESS, PSD_ACCESS_EXPIRES, PSD_LEASE, PSD_REFRESH,
  SENSENOVA_POOL_USAGE_URL, SENSENOVA_TOKEN_URL
} from "../../open-sse/services/usage/sensenova.js";

const NOW = 1_800_000_000_000;
const DAY = 24 * 60 * 60 * 1000;
const POOL = { pools: [{ pool_type: "default", window_5h: { limit: 10, used: 4 } }] };
const json = (status, body = {}) => new Response(JSON.stringify(body), { status });

// In-memory provider row with a real compare-and-swap so leases/rotations behave.
function memoryStore(psd) {
  const row = { id: "sn-1", provider: "sensenova", providerSpecificData: { ...psd } };
  const swaps = [];
  return {
    row,
    swaps,
    readConnection: vi.fn(async (id) => (id === row.id ? structuredClone(row) : null)),
    swap: vi.fn(async (id, expected, next) => {
      swaps.push({ expected, next });
      const current = row.providerSpecificData;
      const matches = Object.entries(expected).every(([k, v]) => (current[k] ?? null) === (v ?? null));
      if (id !== row.id || !matches) return { applied: false };
      row.providerSpecificData = { ...current, ...next };
      return { applied: true };
    })
  };
}

function sensenovaTransport({ exchange = () => json(200, { access_token: "access-1", refresh_token: "refresh-2", expires_in: 3600 }), gate } = {}) {
  return vi.fn(async (url) => {
    if (url === SENSENOVA_TOKEN_URL) {
      if (gate) await gate;
      return exchange();
    }
    if (url === SENSENOVA_POOL_USAGE_URL) return json(200, POOL);
    throw new Error(`unexpected url ${url}`);
  });
}

const tokenCalls = (fetch) => fetch.mock.calls.filter(([url]) => url === SENSENOVA_TOKEN_URL).length;

beforeEach(() => {
  vi.clearAllMocks();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("getXaiUsage history callback", () => {
  it("reads exactly the 30-day xAI window for the connection through the callback", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const getUsageHistory = vi.fn(async () => [
      { model: "grok-4", promptTokens: 100, completionTokens: 50, cost: 0.5 },
      { model: "grok-4", promptTokens: 20, completionTokens: 30, cost: 0.25 },
      { model: "grok-code", promptTokens: 7, completionTokens: 3, cost: 0 }
    ]);

    const result = await getXaiUsage("conn-x", { getUsageHistory });

    expect(getUsageHistory).toHaveBeenCalledTimes(1);
    const [filter] = getUsageHistory.mock.calls[0];
    expect(Object.keys(filter).sort()).toEqual(["connectionId", "provider", "startDate"]);
    expect(filter.provider).toBe("xai");
    expect(filter.connectionId).toBe("conn-x");
    expect(filter.startDate).toBeInstanceOf(Date);
    expect(filter.startDate.getTime()).toBe(NOW - 30 * DAY);
    expect(result.plan).toBe("xAI / Grok Build");
    expect(result.message).toBe("Aggregated 3 requests for this xAI connection.");
    expect(result.quotas["Total tokens (30d)"]).toEqual({ used: 210, limit: null, unit: "tokens" });
    expect(result.quotas["Total spend (30d)"]).toEqual({ used: 0.75, limit: null, unit: "usd" });
    expect(result.quotas["grok-4 (30d)"].used).toBe(200);
    expect(result.quotas["grok-code (30d)"].used).toBe(10);
  });

  it.each([
    ["rejects", vi.fn(async () => { throw new Error("database is locked"); })],
    ["is missing", undefined],
    ["returns a non-array", vi.fn(async () => null)]
  ])("reports an empty window when the history callback %s", async (_label, getUsageHistory) => {
    const result = await getXaiUsage("conn-x", { getUsageHistory });
    expect(result).toEqual({
      message: "No requests recorded for this xAI connection in the last 30 days.",
      plan: "xAI / Grok Build",
      quotas: {}
    });
  });

  it("never reads history without a connection id", async () => {
    const getUsageHistory = vi.fn();
    const result = await getXaiUsage(undefined, { getUsageHistory });
    expect(result.message).toBe("xAI usage requires a connection id.");
    expect(getUsageHistory).not.toHaveBeenCalled();
  });
});

describe("getUsageForProvider passes options.runtime through", () => {
  it("routes SenseNova to the runtime reader with the connection and proxy options", async () => {
    const runtimeUsage = vi.fn(async () => ({ plan: "runtime" }));
    const connection = { id: "sn-1", provider: "sensenova", providerSpecificData: {} };
    const proxyOptions = { strictProxy: true };

    const result = await getUsageForProvider(connection, proxyOptions, { runtime: { getSensenovaUsage: runtimeUsage } });

    expect(result).toEqual({ plan: "runtime" });
    expect(runtimeUsage).toHaveBeenCalledWith(connection, proxyOptions);
  });

  it("routes xAI history reads to the runtime callback", async () => {
    mocks.proxyAwareFetch.mockResolvedValue(json(503));
    const getUsageHistory = vi.fn(async () => [{ model: "grok-4", promptTokens: 1, completionTokens: 1, cost: 0 }]);

    const result = await getUsageForProvider(
      { id: "conn-x", provider: "xai", authType: "apikey", apiKey: "synthetic" }, null, { runtime: { getUsageHistory } }
    );

    expect(getUsageHistory).toHaveBeenCalledWith(expect.objectContaining({ provider: "xai", connectionId: "conn-x" }));
    expect(result.quotas["Total tokens (30d)"].used).toBe(2);
  });

  it("without a runtime, a SenseNova refresh fails closed and spends nothing", async () => {
    const result = await getUsageForProvider({ id: "sn-1", provider: "sensenova", providerSpecificData: { [PSD_REFRESH]: "refresh-1" } });
    expect(result.message).toMatch(/unreachable/);
    expect(mocks.proxyAwareFetch).not.toHaveBeenCalled();
  });
});

describe("createSensenovaUsage", () => {
  it("requires both persistence callbacks", () => {
    expect(() => createSensenovaUsage({ swap: async () => ({ applied: true }) })).toThrow(TypeError);
    expect(() => createSensenovaUsage({ readConnection: async () => null })).toThrow(TypeError);
  });

  it("shares one token exchange across concurrent reads of the same instance and persists the rotation by CAS", async () => {
    const store = memoryStore({ [PSD_REFRESH]: "refresh-1", keep: "me" });
    let release;
    const fetch = sensenovaTransport({ gate: new Promise((r) => { release = r; }) });
    const usage = createSensenovaUsage({ readConnection: store.readConnection, swap: store.swap, fetch, now: () => NOW });

    const first = usage.getSensenovaUsage(structuredClone(store.row));
    const second = usage.getSensenovaUsage(structuredClone(store.row));
    await vi.waitFor(() => expect(tokenCalls(fetch)).toBe(1));
    release();
    const results = await Promise.all([first, second]);

    expect(tokenCalls(fetch)).toBe(1);
    for (const r of results) expect(r.quotas["5h"]).toMatchObject({ used: 4, total: 10 });
    expect(store.readConnection).toHaveBeenCalledTimes(1);
    expect(store.row.providerSpecificData).toEqual({
      [PSD_REFRESH]: "refresh-2", [PSD_ACCESS]: "access-1", [PSD_ACCESS_EXPIRES]: NOW + 3_600_000, [PSD_LEASE]: null, keep: "me"
    });
    // Claim then rotation write, both conditioned on the token that was spent.
    expect(store.swaps.map((s) => s.expected[PSD_REFRESH])).toEqual(["refresh-1", "refresh-1"]);
  });

  it("does not spend the refresh token when the lease claim is rejected", async () => {
    const store = memoryStore({ [PSD_REFRESH]: "refresh-1" });
    store.swap.mockResolvedValueOnce({ applied: false });
    const fetch = sensenovaTransport();
    const usage = createSensenovaUsage({ readConnection: store.readConnection, swap: store.swap, fetch, now: () => NOW });

    const result = await usage.getSensenovaUsage(structuredClone(store.row));

    expect(result.message).toMatch(/refresh in progress/);
    expect(tokenCalls(fetch)).toBe(0);
    expect(store.row.providerSpecificData).toEqual({ [PSD_REFRESH]: "refresh-1" });
  });

  it("treats a rejected rotation write as a replaced credential and keeps no memory rotation", async () => {
    const store = memoryStore({ [PSD_REFRESH]: "refresh-1" });
    const fetch = sensenovaTransport();
    const usage = createSensenovaUsage({ readConnection: store.readConnection, swap: store.swap, fetch, now: () => NOW });
    // Claim succeeds against the real store, then an operator replaces the token
    // before the rotation write lands: the CAS reports applied:false.
    store.swap.mockImplementationOnce(async (id, expected, next) => {
      store.row.providerSpecificData = { ...store.row.providerSpecificData, ...next };
      return { applied: true };
    });
    store.swap.mockImplementationOnce(async () => {
      store.row.providerSpecificData = { [PSD_REFRESH]: "operator-token" };
      return { applied: false };
    });

    const result = await usage.getSensenovaUsage({ id: "sn-1", providerSpecificData: { [PSD_REFRESH]: "refresh-1" } });

    expect(result.message).toMatch(/credential changed during refresh/);
    expect(tokenCalls(fetch)).toBe(1);
    expect(store.row.providerSpecificData).toEqual({ [PSD_REFRESH]: "operator-token" });
    // The operator's token is what the next refresh spends; no stale rotation.
    store.swap.mockClear();
    await usage.getSensenovaUsage(structuredClone(store.row));
    expect(store.swap.mock.calls[0][1][PSD_REFRESH]).toBe("operator-token");
    const exchanges = fetch.mock.calls.filter(([url]) => url === SENSENOVA_TOKEN_URL);
    expect(new URLSearchParams(exchanges[1][1].body).get("refresh_token")).toBe("operator-token");
  });

  it("keeps an unpersisted rotation in memory when the write throws, and reuses it", async () => {
    const store = memoryStore({ [PSD_REFRESH]: "refresh-1" });
    const fetch = sensenovaTransport();
    const usage = createSensenovaUsage({ readConnection: store.readConnection, swap: store.swap, fetch, now: () => NOW });
    store.swap.mockImplementationOnce(async (id, expected, next) => {
      store.row.providerSpecificData = { ...store.row.providerSpecificData, ...next };
      return { applied: true };
    });
    store.swap.mockRejectedValueOnce(new Error("database is locked"));

    const first = await usage.getSensenovaUsage(structuredClone(store.row));
    expect(first.quotas["5h"].used).toBe(4);
    // The row still holds the consumed token; the instance's memory serves the session.
    const second = await usage.getSensenovaUsage({ id: "sn-1", providerSpecificData: { [PSD_REFRESH]: "refresh-1" } });
    expect(second.quotas["5h"].used).toBe(4);
    expect(tokenCalls(fetch)).toBe(1);
    const pools = fetch.mock.calls.filter(([url]) => url === SENSENOVA_POOL_USAGE_URL);
    expect(pools.map(([, init]) => init.headers.Authorization)).toEqual(["Bearer access-1", "Bearer access-1"]);
  });

  it("keeps the module fallback unbound so it never touches persistence", async () => {
    const result = await getSensenovaUsage({ id: "sn-1", providerSpecificData: { [PSD_REFRESH]: "refresh-1" } });
    expect(result.message).toMatch(/unreachable/);
    expect(mocks.getProviderConnectionById).not.toHaveBeenCalled();
    expect(mocks.compareAndSwapProviderSpecificData).not.toHaveBeenCalled();
  });
});

describe("app usage runtime adapter", () => {
  it("binds history and a single stable DB-backed SenseNova instance", async () => {
    const { usageRuntime } = await import("../../src/sse/services/usage.js");
    const { usageRuntime: again } = await import("../../src/sse/services/usage.js");
    expect(again).toBe(usageRuntime);
    expect(Object.isFrozen(usageRuntime)).toBe(true);

    mocks.getUsageHistory.mockResolvedValue([{ id: 1 }]);
    const filter = { provider: "xai", connectionId: "conn-x", startDate: new Date(NOW - 30 * DAY) };
    await expect(usageRuntime.getUsageHistory(filter)).resolves.toEqual([{ id: 1 }]);
    expect(mocks.getUsageHistory).toHaveBeenCalledWith(filter);

    const store = memoryStore({ [PSD_REFRESH]: "refresh-1" });
    mocks.getProviderConnectionById.mockImplementation(store.readConnection);
    mocks.compareAndSwapProviderSpecificData.mockImplementation(store.swap);
    let release;
    const fetch = sensenovaTransport({ gate: new Promise((r) => { release = r; }) });
    mocks.proxyAwareFetch.mockImplementation(fetch);

    // Separate request-level calls must share one in-flight exchange.
    const a = usageRuntime.getSensenovaUsage(structuredClone(store.row), null);
    const b = usageRuntime.getSensenovaUsage(structuredClone(store.row), null);
    await vi.waitFor(() => expect(tokenCalls(fetch)).toBe(1));
    release();
    const [ra, rb] = await Promise.all([a, b]);

    expect(ra.quotas["5h"].used).toBe(4);
    expect(rb.quotas["5h"].used).toBe(4);
    expect(tokenCalls(fetch)).toBe(1);
    expect(mocks.compareAndSwapProviderSpecificData).toHaveBeenCalledTimes(2);
    expect(store.row.providerSpecificData[PSD_REFRESH]).toBe("refresh-2");

    // A rejected claim from the DB callback reaches the core unchanged.
    store.row.providerSpecificData = { [PSD_REFRESH]: "refresh-2" };
    mocks.compareAndSwapProviderSpecificData.mockResolvedValueOnce({ applied: false });
    const busy = await usageRuntime.getSensenovaUsage(structuredClone(store.row), null);
    expect(busy.message).toMatch(/refresh in progress/);
    expect(tokenCalls(fetch)).toBe(1);
  });
});
