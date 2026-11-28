import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getUsageStats: vi.fn() }));
const emitter = vi.hoisted(() => {
  // Created inside hoisted so the mock factory can reference it.
  return { value: null };
});

vi.mock("@/lib/usageDb", async () => {
  const { EventEmitter: Emitter } = await import("node:events");
  emitter.value = new Emitter();
  emitter.value.setMaxListeners(0);
  return { getUsageStats: mocks.getUsageStats, statsEmitter: emitter.value };
});

import { GET } from "@/app/api/usage/stream/route.js";

const request = (period, key, controller) => new Request(
  `http://localhost/api/usage/stream?period=${period}`,
  { headers: { authorization: `Bearer ${key}` }, signal: controller.signal },
);
const decode = (chunk) => JSON.parse(new TextDecoder().decode(chunk.value).replace(/^data: /, ""));

describe("usage stream shares one stats computation per scope", () => {
  let version;
  beforeEach(() => {
    vi.useFakeTimers();
    version = 0;
    // A computation takes 10ms, as a real aggregation takes some time.
    mocks.getUsageStats.mockReset();
    mocks.getUsageStats.mockImplementation((period) => new Promise((resolve) => {
      setTimeout(() => resolve({ period, version: ++version }), 10);
    }));
  });
  afterEach(() => vi.useRealTimers());

  it("computes once per period for 5 subscribers and 20 usage events in one interval", async () => {
    const controller = new AbortController();
    const readers = [];
    // Five distinct principals (per-key caps are unchanged), same period.
    for (let i = 0; i < 5; i++) {
      const pending = GET(request("7d", `key-${i}`, controller));
      await vi.advanceTimersByTimeAsync(10);
      readers.push((await pending).body.getReader());
    }
    for (const reader of readers) expect(decode(await reader.read())).toMatchObject({ period: "7d" });
    expect(mocks.getUsageStats).toHaveBeenCalledTimes(1);

    mocks.getUsageStats.mockClear();
    for (let i = 0; i < 20; i++) {
      emitter.value.emit(i % 2 ? "pending" : "update");
      await vi.advanceTimersByTimeAsync(45);
    }
    await vi.advanceTimersByTimeAsync(2500);

    expect(mocks.getUsageStats).toHaveBeenCalledTimes(1);
    const payloads = [];
    for (const reader of readers) payloads.push(decode(await reader.read()));
    expect(new Set(payloads.map((payload) => payload.version)).size).toBe(1);
    expect(payloads[0].version).toBe(2);

    controller.abort();
    await Promise.all(readers.map((reader) => reader.cancel()));
    expect(emitter.value.listenerCount("update")).toBe(0);
    expect(emitter.value.listenerCount("pending")).toBe(0);
  });

  it("computes once for each distinct period, not once per client", async () => {
    const controller = new AbortController();
    const readers = [];
    for (const [period, key] of [["today", "a"], ["today", "b"], ["7d", "c"], ["7d", "d"], ["7d", "e"]]) {
      const pending = GET(request(period, key, controller));
      await vi.advanceTimersByTimeAsync(10);
      readers.push({ period, reader: (await pending).body.getReader() });
    }
    for (const { reader } of readers) await reader.read();
    mocks.getUsageStats.mockClear();

    for (let i = 0; i < 20; i++) emitter.value.emit("update");
    await vi.advanceTimersByTimeAsync(1100);

    expect(mocks.getUsageStats.mock.calls.map(([period]) => period).sort()).toEqual(["7d", "today"]);
    for (const { period, reader } of readers) expect(decode(await reader.read()).period).toBe(period);

    controller.abort();
    await Promise.all(readers.map(({ reader }) => reader.cancel()));
  });

  // #2758: a shared computation failure has to end every body of that scope,
  // while a single subscriber leaving must not disturb the others.
  it("keeps the shared computation alive when one subscriber cancels", async () => {
    const controller = new AbortController();
    const first = await GET(request("7d", "a", controller));
    const second = await GET(request("7d", "b", controller));
    await vi.advanceTimersByTimeAsync(10);
    const firstReader = first.body.getReader();
    const secondReader = second.body.getReader();
    expect(decode(await firstReader.read())).toMatchObject({ period: "7d" });
    expect(decode(await secondReader.read())).toMatchObject({ period: "7d" });
    expect(mocks.getUsageStats).toHaveBeenCalledTimes(1);

    await firstReader.cancel();

    mocks.getUsageStats.mockClear();
    emitter.value.emit("update");
    await vi.advanceTimersByTimeAsync(1100);

    expect(mocks.getUsageStats).toHaveBeenCalledTimes(1);
    expect(decode(await secondReader.read())).toMatchObject({ period: "7d", version: 2 });

    controller.abort();
    await secondReader.cancel();
    expect(emitter.value.listenerCount("update")).toBe(0);
    expect(emitter.value.listenerCount("pending")).toBe(0);
  });

  it("keeps the shared computation alive when one subscriber aborts", async () => {
    const first = new AbortController();
    const second = new AbortController();
    const firstResponse = await GET(request("7d", "a", first));
    const secondResponse = await GET(request("7d", "b", second));
    await vi.advanceTimersByTimeAsync(10);
    const firstReader = firstResponse.body.getReader();
    const secondReader = secondResponse.body.getReader();
    expect(decode(await firstReader.read())).toMatchObject({ period: "7d" });
    expect(decode(await secondReader.read())).toMatchObject({ period: "7d" });

    first.abort();
    await vi.advanceTimersByTimeAsync(10);

    mocks.getUsageStats.mockClear();
    emitter.value.emit("update");
    await vi.advanceTimersByTimeAsync(1100);

    expect(mocks.getUsageStats).toHaveBeenCalledTimes(1);
    expect(decode(await secondReader.read())).toMatchObject({ period: "7d", version: 2 });

    second.abort();
    await secondReader.cancel();
    expect(emitter.value.listenerCount("update")).toBe(0);
    expect(emitter.value.listenerCount("pending")).toBe(0);
  });

  it("ends every subscriber of a scope when the shared computation fails", async () => {
    const controller = new AbortController();
    const first = await GET(request("7d", "a", controller));
    const second = await GET(request("7d", "b", controller));
    await vi.advanceTimersByTimeAsync(10);
    const firstReader = first.body.getReader();
    const secondReader = second.body.getReader();
    await firstReader.read();
    await secondReader.read();

    mocks.getUsageStats.mockRejectedValue(new Error("shared failure"));
    emitter.value.emit("update");
    await vi.advanceTimersByTimeAsync(1100);

    await expect(firstReader.read()).rejects.toThrow(/shared failure/);
    await expect(secondReader.read()).rejects.toThrow(/shared failure/);
    expect(emitter.value.listenerCount("update")).toBe(0);
    expect(emitter.value.listenerCount("pending")).toBe(0);
  });
});
