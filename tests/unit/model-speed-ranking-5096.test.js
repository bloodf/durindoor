import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getModelSpeed, getSpeedMode, markModelProbed, recordModelSpeed, resetModelSpeeds, SPEED_MODE, wasProbedRecently } from "../../open-sse/services/modelSpeed.js";
import { rankModelsBySpeed } from "../../open-sse/services/combo/speedRanking.js";

const { STREAM, JSON: JSON_MODE } = SPEED_MODE;
const resolve = (name) => name.includes("/") ? { provider: "p", model: name.slice(2) } : null;
const rank = (models, mode = STREAM, resolver = resolve) => rankModelsBySpeed(models, resolver, mode);
const names = (rows) => rows.map((row) => row.model);
const sample = (model, tokens, mode = STREAM) => recordModelSpeed("p", model, mode, tokens, { total: 1000, ttft: 0 });

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
  resetModelSpeeds();
});
afterEach(() => vi.useRealTimers());

describe("frozen #5096 speed state", () => {
  it("uses output time for streams and full latency for JSON, independently", () => {
    recordModelSpeed("p", "a", STREAM, 100, { total: 10000, ttft: 9000 });
    recordModelSpeed("p", "a", JSON_MODE, 100, { total: 10000 });
    expect(getModelSpeed("p", "a", STREAM)).toBe(100);
    expect(getModelSpeed("p", "a", JSON_MODE)).toBe(10);
    expect(getModelSpeed("other", "a", STREAM)).toBeNull();
  });

  it.each([0, 5, 19, NaN, Infinity])("rejects ineligible token count %s", (tokens) => {
    sample("a", tokens);
    expect(getModelSpeed("p", "a", STREAM)).toBeNull();
  });

  it.each([
    [STREAM, { total: 0, ttft: 0 }],
    [STREAM, { total: 1000, ttft: 1000 }],
    [STREAM, { total: 1000, ttft: 1001 }],
    [STREAM, { total: 1000 }],
    [STREAM, { total: 1000, ttft: 701 }],
    [STREAM, { total: Infinity, ttft: 0 }],
    [JSON_MODE, { total: Infinity }],
    [JSON_MODE, { total: NaN }],
    [JSON_MODE, { total: -1000 }],
    [JSON_MODE, { total: 299 }],
  ])("rejects invalid or too-short %s timing %j", (mode, latency) => {
    recordModelSpeed("p", "a", mode, 100, latency);
    expect(getModelSpeed("p", "a", mode)).toBeNull();
  });

  it("accepts the literal 20-token and 300ms boundaries", () => {
    recordModelSpeed("p", "a", STREAM, 20, { total: 800, ttft: 500 });
    expect(getModelSpeed("p", "a", STREAM)).toBeCloseTo(200 / 3);
  });

  it("smooths fresh samples and replaces expired samples", () => {
    sample("a", 100);
    sample("a", 200);
    expect(getModelSpeed("p", "a", STREAM)).toBe(130);
    vi.advanceTimersByTime(600000);
    expect(getModelSpeed("p", "a", STREAM)).toBe(130);
    vi.advanceTimersByTime(1);
    expect(getModelSpeed("p", "a", STREAM)).toBeNull();
    sample("a", 200);
    expect(getModelSpeed("p", "a", STREAM)).toBe(200);
  });

  it("expires probes by mode and clears all state on reset", () => {
    markModelProbed("p", "a", STREAM);
    expect(wasProbedRecently("p", "a", STREAM)).toBe(true);
    expect(wasProbedRecently("p", "a", JSON_MODE)).toBe(false);
    vi.advanceTimersByTime(600001);
    expect(wasProbedRecently("p", "a", STREAM)).toBe(false);
    sample("a", 100);
    markModelProbed("p", "a", STREAM);
    resetModelSpeeds();
    expect(getModelSpeed("p", "a", STREAM)).toBeNull();
    expect(wasProbedRecently("p", "a", STREAM)).toBe(false);
  });

  it("follows explicit client mode, then Accept, then stream default", () => {
    expect(getSpeedMode({ stream: true }, { accept: "application/json" })).toBe(STREAM);
    expect(getSpeedMode({ stream: false }, { accept: "text/event-stream" })).toBe(JSON_MODE);
    expect(getSpeedMode({}, { accept: "application/json" })).toBe(JSON_MODE);
    expect(getSpeedMode({}, { accept: "application/json, text/event-stream" })).toBe(STREAM);
    expect(getSpeedMode({})).toBe(STREAM);
  });
});

describe("frozen #5096 ranking foundation", () => {
  it("preserves combo order within 20% of the fastest remaining model", async () => {
    sample("a", 150); sample("b", 165); sample("c", 200);
    expect(names(await rank(["p/a", "p/b", "p/c"]))).toEqual(["p/b", "p/c", "p/a"]);
  });

  it("includes the exact close-speed boundary", async () => {
    sample("a", 160); sample("b", 200);
    expect(names(await rank(["p/a", "p/b"]))).toEqual(["p/a", "p/b"]);
  });

  it("compares only the requested mode", async () => {
    sample("a", 50); sample("b", 200);
    sample("a", 200, JSON_MODE); sample("b", 50, JSON_MODE);
    expect(names(await rank(["p/a", "p/b"]))).toEqual(["p/b", "p/a"]);
    expect(names(await rank(["p/a", "p/b"], JSON_MODE))).toEqual(["p/a", "p/b"]);
  });

  it.each([false, true])("reserves only one probe per concurrent ranking with async resolver=%s", async (asyncResolver) => {
    sample("fast", 200);
    const models = ["p/new1", "p/new2", "p/fast", "nested", "broken", "p/fast"];
    const resolver = (model) => {
      if (model === "broken") throw new Error("unresolved");
      return asyncResolver ? Promise.resolve(resolve(model)) : resolve(model);
    };
    const rows = await Promise.all([rank(models, STREAM, resolver), rank(models, STREAM, resolver), rank(models, STREAM, resolver)]);
    expect(rows.map((r) => r[0].model)).toEqual(["p/new1", "p/new2", "p/fast"]);
    expect(names(rows[0])).toEqual(["p/new1", "p/new2", "p/fast", "p/fast", "nested", "broken"]);
    expect(names(rows[2])).toEqual(["p/fast", "p/fast", "p/new1", "p/new2", "nested", "broken"]);
    for (const row of rows) expect(names(row).sort()).toEqual([...models].sort());
    expect(rows[2].map((r) => r.tier)).toEqual([1, 1, 2, 2, 3, 3]);
    vi.advanceTimersByTime(600001);
    expect((await rank(models))[0].model).toBe("p/new1");
  });

  it("uses canonical resolver identities without changing candidate strings", async () => {
    sample("canonical", 200); sample("slow", 50);
    const rows = await rank(["alias", "p/slow"], STREAM, (name) => name === "alias" ? { provider: "p", model: "canonical" } : resolve(name));
    expect(names(rows)).toEqual(["alias", "p/slow"]);
    expect(rows[0].info).toEqual({ provider: "p", model: "canonical" });
    expect(await rank(null)).toEqual([]);
  });
});
