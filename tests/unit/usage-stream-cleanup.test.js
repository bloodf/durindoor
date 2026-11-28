import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const listeners = { update: new Set(), pending: new Set() };
  return {
    listeners,
    getUsageStats: vi.fn(),
    getActiveRequests: vi.fn(),
    statsEmitter: {
      on(event, listener) {
        listeners[event].add(listener);
      },
      off(event, listener) {
        listeners[event].delete(listener);
      },
    },
  };
});

vi.mock("@/lib/usageDb", () => ({
  getUsageStats: mocks.getUsageStats,
  getActiveRequests: mocks.getActiveRequests,
  statsEmitter: mocks.statsEmitter,
}));

import { GET } from "@/app/api/usage/stream/route.js";
const request = (period, controller = new AbortController()) => ({
  signal: controller.signal,
  url: `http://localhost/api/usage/stream${period ? `?period=${period}` : ""}`,
});

describe("usage SSE cleanup", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.listeners.update.clear();
    mocks.listeners.pending.clear();
    mocks.getUsageStats.mockResolvedValue({
      totalRequests: 4,
      byProvider: { openai: { requests: 4 } },
      activeRequests: [{ model: "live", provider: "openai", account: "Current", count: 1 }],
      activeSessions: [{ id: "live-session" }],
      recentRequests: [{ model: "live" }],
      errorProvider: "openai",
      pending: { byModel: { live: 1 }, byAccount: {} },
    });
    mocks.getActiveRequests.mockResolvedValue({
      activeRequests: [{ model: "activity-only", provider: "openai", account: "Old", count: 1 }],
      activeSessions: [{ id: "activity-only-session" }],
      recentRequests: [],
      errorProvider: "",
      pending: { byModel: {}, byAccount: {} },
    });
  });

  it("removes emitter listeners when request aborts", async () => {
    const controller = new AbortController();
    const response = await GET(request(null, controller));
    const reader = response.body.getReader();

    await reader.read();
    expect(mocks.listeners.update.size).toBe(1);
    expect(mocks.listeners.pending.size).toBe(1);

    controller.abort();
    await Promise.resolve();

    expect(mocks.listeners.update.size).toBe(0);
    expect(mocks.listeners.pending.size).toBe(0);
    await reader.cancel();
  });

  it("does not attach listeners for an already-aborted request", async () => {
    const controller = new AbortController();
    controller.abort();

    const response = await GET(request(null, controller));
    const reader = response.body.getReader();
    const result = await reader.read();

    expect(result.done).toBe(true);
    expect(mocks.listeners.update.size).toBe(0);
    expect(mocks.listeners.pending.size).toBe(0);
  });

  it("removes listeners when request aborts during initial activity load", async () => {
    let resolveStats;
    mocks.getUsageStats.mockReturnValue(new Promise((resolve) => {
      resolveStats = resolve;
    }));
    const controller = new AbortController();

    await GET(request(null, controller));
    controller.abort();
    resolveStats({ totalRequests: 0, activeRequests: [], activeSessions: [], recentRequests: [], errorProvider: "", pending: {} });
    await Promise.resolve();
    await Promise.resolve();

    expect(mocks.listeners.update.size).toBe(0);
    expect(mocks.listeners.pending.size).toBe(0);
  });

  it("emits a period-filtered full snapshot with the live activity overlay", async () => {
    const response = await GET(request("7d"));
    const reader = response.body.getReader();
    const { value } = await reader.read();
    const payload = JSON.parse(new TextDecoder().decode(value).slice(6));

    expect(mocks.getUsageStats).toHaveBeenCalledWith("7d");
    expect(payload).toMatchObject({
      totalRequests: 4,
      byProvider: { openai: { requests: 4 } },
      activeRequests: [{ model: "live", provider: "openai", account: "Current", count: 1 }],
      activeSessions: [{ id: "live-session" }],
      recentRequests: [{ model: "live" }],
      pending: { byModel: { live: 1 }, byAccount: {} },
    });
    await reader.cancel();
  });

  it("rejects an invalid period before opening the stream", async () => {
    const response = await GET(request("bogus"));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Invalid period" });
    expect(mocks.getUsageStats).not.toHaveBeenCalled();
    expect(mocks.getActiveRequests).not.toHaveBeenCalled();
    expect(mocks.listeners.update.size).toBe(0);
    expect(mocks.listeners.pending.size).toBe(0);
  });

  it("coalesces updates while an activity snapshot is in flight", async () => {
    let resolveFirst;
    mocks.getUsageStats
      .mockReturnValueOnce(new Promise((resolve) => {
        resolveFirst = resolve;
      }))
      .mockResolvedValue({ totalRequests: 1, activeRequests: [], activeSessions: [], recentRequests: [], errorProvider: "", pending: {} });

    const response = await GET(request(null));
    const reader = response.body.getReader();
    await Promise.resolve();

    for (const listener of mocks.listeners.update) listener();
    for (const listener of mocks.listeners.pending) listener();
    expect(mocks.getUsageStats).toHaveBeenCalledTimes(1);

    resolveFirst({ totalRequests: 0, activeRequests: [], activeSessions: [], recentRequests: [], errorProvider: "", pending: {} });
    await reader.read();
    await reader.read();

    expect(mocks.getUsageStats).toHaveBeenCalledTimes(2);
    await reader.cancel();
  });

  // #2758: releasing the resources of a stream and ending its response body
  // are separate steps. A failing aggregation must end the body, otherwise a
  // reader waits forever and EventSource never reconnects.
  describe("server-side termination", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it("ends the stream when the initial stats snapshot fails", async () => {
      mocks.getUsageStats.mockRejectedValue(new Error("aggregation failed"));
      const response = await GET(request("24h"));
      const reader = response.body.getReader();

      let outcome = "pending";
      reader.read().then(
        () => { outcome = "closed"; },
        (error) => { outcome = `failed:${error.message}`; },
      );
      await vi.advanceTimersByTimeAsync(10);

      expect(outcome).toBe("failed:aggregation failed");
      expect(mocks.listeners.update.size).toBe(0);
      expect(mocks.listeners.pending.size).toBe(0);
    });

    it("ends the stream when a later broadcast fails and stops the keepalive", async () => {
      const response = await GET(request("30d"));
      const reader = response.body.getReader();
      await vi.advanceTimersByTimeAsync(0);
      expect((await reader.read()).done).toBe(false);

      mocks.getUsageStats.mockRejectedValue(new Error("later failure"));
      for (const listener of mocks.listeners.update) listener();
      await vi.advanceTimersByTimeAsync(1000);

      let outcome = "pending";
      reader.read().then(
        () => { outcome = "closed"; },
        (error) => { outcome = `failed:${error.message}`; },
      );
      await vi.advanceTimersByTimeAsync(10);

      expect(outcome).toBe("failed:later failure");
      expect(mocks.listeners.update.size).toBe(0);
      expect(mocks.listeners.pending.size).toBe(0);

      // Nothing outlives the failure: no recompute, no keepalive timer.
      const calls = mocks.getUsageStats.mock.calls.length;
      expect(vi.getTimerCount()).toBe(0);
      await vi.advanceTimersByTimeAsync(30000);
      expect(mocks.getUsageStats.mock.calls.length).toBe(calls);
    });

    it("releases exactly one admission slot when a stream terminates", async () => {
      mocks.getUsageStats.mockImplementation((period) => (
        period === "60d"
          ? Promise.reject(new Error("scope failed"))
          : Promise.resolve({ period, totalRequests: 1 })
      ));

      const failing = (await GET(request("60d"))).body.getReader();
      const alive = [];
      for (let i = 0; i < 3; i++) alive.push((await GET(request("90d"))).body.getReader());
      await vi.advanceTimersByTimeAsync(10);
      await expect(failing.read()).rejects.toThrow(/scope failed/);

      // Three live streams hold three of the four per-key slots, so exactly
      // one slot came back with the failed stream.
      const admitted = await GET(request("90d"));
      expect(admitted.status).toBe(200);
      expect((await GET(request("90d"))).status).toBe(429);

      for (const reader of [...alive, admitted.body.getReader()]) await reader.cancel();
    });

    it("releases exactly one admission slot when the consumer cancels the body", async () => {
      const readers = [];
      const open = async () => {
        const response = await GET(request("180d"));
        if (response.status === 200) readers.push(response.body.getReader());
        return response;
      };

      for (let i = 0; i < 4; i++) await open();
      expect((await open()).status).toBe(429);

      await readers[0].cancel();
      expect((await open()).status).toBe(200);
      expect((await open()).status).toBe(429);

      for (const reader of readers) await reader.cancel();
    });

    it("releases exactly one admission slot when the request aborts", async () => {
      const controllers = [];
      const readers = [];
      const open = async () => {
        const controller = new AbortController();
        const response = await GET(request("365d", controller));
        if (response.status === 200) {
          controllers.push(controller);
          readers.push(response.body.getReader());
        }
        return response;
      };

      for (let i = 0; i < 4; i++) await open();
      expect((await open()).status).toBe(429);

      const listenersBefore = mocks.listeners.update.size;
      controllers[0].abort();
      await vi.advanceTimersByTimeAsync(10);

      // The aborted stream left the shared channel of the other three intact.
      expect(mocks.listeners.update.size).toBe(listenersBefore);
      expect((await open()).status).toBe(200);
      expect((await open()).status).toBe(429);

      for (const reader of readers) await reader.cancel();
    });
  });
});
