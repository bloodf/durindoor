import { beforeEach, describe, expect, it, vi } from "vitest";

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

  it("releases a subscription returned after a synchronous abort", async () => {
    const controller = new AbortController();
    const originalOn = mocks.statsEmitter.on;
    const on = vi.spyOn(mocks.statsEmitter, "on").mockImplementation((event, listener) => {
      originalOn(event, listener);
      controller.abort();
    });
    try {
      const response = await GET(request(null, controller));
      expect(await response.body.getReader().read()).toEqual({ value: undefined, done: true });
      expect(mocks.getUsageStats).not.toHaveBeenCalled();
      expect(mocks.listeners.update.size).toBe(0);
      expect(mocks.listeners.pending.size).toBe(0);
    } finally {
      on.mockRestore();
    }
  });

  it("terminates initial aggregation failures and recovers all admission slots", async () => {
    const controllers = Array.from({ length: 4 }, () => new AbortController());
    const removals = controllers.map((controller) => vi.spyOn(controller.signal, "removeEventListener"));
    let rejectStats;
    mocks.getUsageStats.mockReturnValueOnce(new Promise((_, reject) => { rejectStats = reject; }));
    const responses = await Promise.all(controllers.map((controller) => GET(request(null, controller))));
    expect((await GET(request(null))).status).toBe(429);
    const readers = responses.map((response) => response.body.getReader());
    const reads = readers.map((reader) => reader.read());
    rejectStats(new Error("initial aggregation failed"));
    expect(await Promise.all(reads)).toEqual(Array(4).fill({ value: undefined, done: true }));
    controllers.forEach((controller) => { controller.abort(); controller.abort(); });
    await Promise.all(readers.map((reader) => reader.cancel()));
    removals.forEach((remove) => expect(remove).toHaveBeenCalledTimes(1));
    expect(mocks.listeners.update.size).toBe(0);
    expect(mocks.listeners.pending.size).toBe(0);

    const recovered = await Promise.all(controllers.map(() => GET(request(null))));
    expect(recovered.map((response) => response.status)).toEqual([200, 200, 200, 200]);
    expect((await GET(request(null))).status).toBe(429);
    await Promise.all(recovered.map((response) => response.body.cancel()));
  });

  it("terminates a later aggregation failure and clears keepalive and abort listeners", async () => {
    vi.useFakeTimers();
    try {
      const controller = new AbortController();
      const remove = vi.spyOn(controller.signal, "removeEventListener");
      const response = await GET(request(null, controller));
      const reader = response.body.getReader();
      await reader.read();
      mocks.getUsageStats.mockRejectedValue(new Error("subsequent aggregation failed"));
      const read = reader.read();
      for (const listener of mocks.listeners.update) listener();
      for (const listener of mocks.listeners.pending) listener();
      await vi.advanceTimersByTimeAsync(1000);
      expect(await read).toEqual({ value: undefined, done: true });
      controller.abort();
      await reader.cancel();
      expect(remove).toHaveBeenCalledTimes(1);
      expect(mocks.listeners.update.size).toBe(0);
      expect(mocks.listeners.pending.size).toBe(0);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("cancels immediately during aggregation and ignores its later failure", async () => {
    let rejectStats;
    mocks.getUsageStats.mockReturnValueOnce(new Promise((_, reject) => { rejectStats = reject; }));
    const controller = new AbortController();
    const remove = vi.spyOn(controller.signal, "removeEventListener");
    const response = await GET(request(null, controller));
    const reader = response.body.getReader();
    await reader.cancel();
    controller.abort();
    rejectStats(new Error("cancelled aggregation"));
    await Promise.resolve();
    await Promise.resolve();
    expect(await reader.read()).toEqual({ value: undefined, done: true });
    expect(remove).toHaveBeenCalledTimes(1);
    expect(mocks.listeners.update.size).toBe(0);
    expect(mocks.listeners.pending.size).toBe(0);
  });

  it("keeps successful streams open with the existing ping format", async () => {
    vi.useFakeTimers();
    try {
      const response = await GET(request(null));
      const reader = response.body.getReader();
      expect((await reader.read()).done).toBe(false);
      const ping = reader.read();
      await vi.advanceTimersByTimeAsync(25000);
      expect(new TextDecoder().decode((await ping).value)).toBe(": ping\n\n");
      await reader.cancel();
      expect(vi.getTimerCount()).toBe(0);
      expect(mocks.listeners.update.size).toBe(0);
      expect(mocks.listeners.pending.size).toBe(0);
    } finally {
      vi.useRealTimers();
    }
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
});
