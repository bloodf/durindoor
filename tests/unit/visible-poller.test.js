import { afterEach, describe, expect, it, vi } from "vitest";
import { createVisiblePoller } from "@/shared/utils/visiblePoller.js";

describe("visible poller", () => {
  afterEach(() => vi.useRealTimers());

  it("recovers from a thrown timer callback and a rejected resume without duplicating the next tick", async () => {
    vi.useFakeTimers();
    let resume;
    const documentRef = {
      hidden: false,
      addEventListener: (_, fn) => { resume = fn; },
      removeEventListener: vi.fn(),
    };
    const callback = vi.fn()
      .mockImplementationOnce(() => { throw new Error("offline"); })
      .mockRejectedValueOnce(new Error("unavailable"))
      .mockResolvedValue(undefined);
    const poller = createVisiblePoller({ callback, intervalMs: 100, jitter: 0, documentRef });
    poller.start();
    await vi.advanceTimersByTimeAsync(100);
    documentRef.hidden = true;
    resume();
    expect(vi.getTimerCount()).toBe(0);
    documentRef.hidden = false;
    resume();
    await vi.advanceTimersByTimeAsync(100);
    expect(callback).toHaveBeenCalledTimes(3);
    expect(vi.getTimerCount()).toBe(1);
    poller.stop();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not overlap a running read or restart a stopped timer when that read finishes", async () => {
    vi.useFakeTimers();
    let resume;
    let resolve;
    const documentRef = {
      hidden: false,
      addEventListener: (_, fn) => { resume = fn; },
      removeEventListener: vi.fn(),
    };
    const callback = vi.fn(() => new Promise((done) => { resolve = done; }));
    const poller = createVisiblePoller({ callback, intervalMs: 100, jitter: 0, documentRef });
    poller.start();
    await vi.advanceTimersByTimeAsync(100);
    resume();
    await vi.advanceTimersByTimeAsync(300);
    expect(callback).toHaveBeenCalledOnce();
    poller.stop();
    resolve();
    await vi.advanceTimersByTimeAsync(300);
    expect(callback).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });
  it("pauses while hidden and refreshes on visibility resume", async () => {
    vi.useFakeTimers();
    const listeners = new Map();
    const documentRef = {
      hidden: true,
      addEventListener: (name, fn) => listeners.set(name, fn),
      removeEventListener: (name) => listeners.delete(name),
    };
    const callback = vi.fn();
    const poller = createVisiblePoller({ callback, intervalMs: 1000, jitter: 0, documentRef });
    poller.start();
    await vi.advanceTimersByTimeAsync(2000);
    expect(callback).not.toHaveBeenCalled();
    documentRef.hidden = false;
    listeners.get("visibilitychange")();
    expect(callback).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(callback).toHaveBeenCalledTimes(2);
    poller.stop();
  });
});
