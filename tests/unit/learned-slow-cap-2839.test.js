import { beforeEach, describe, expect, it } from "vitest";
import { _learnedRequestCapState, _resetLearnedRequestCaps, clearLearnedRequestCap, learnRequestCapFromBody } from "open-sse/services/learnedRequestCap.js";
import { _resetRpmLimiter, _rpmLimiterState, isOverLimit, recordRequest, retryAfterMs } from "@/sse/services/rpmLimiter.js";

const NOW = 1_700_000_000_000;

describe("slow learned request caps (#2839)", () => {
  beforeEach(() => { _resetLearnedRequestCaps(); _resetRpmLimiter(); });

  it.each([["Maximum 5 requests within 1 hour", 720_000], ["Maximum 1 requests within 24 hours", 86_400_000]])("paces %s", (hint, interval) => {
    learnRequestCapFromBody("a", hint, NOW);
    recordRequest("a", 0, NOW);
    expect(isOverLimit("a", 0, NOW + 60_000)).toBe(true);
    expect(retryAfterMs("a", 0, NOW + 60_000)).toBe(NOW + interval);
    expect(isOverLimit("a", 0, NOW + interval - 1)).toBe(true);
    expect(isOverLimit("a", 0, NOW + interval)).toBe(false);
  });

  it("keeps configured minute limits and ordinary learned bursts", () => {
    learnRequestCapFromBody("a", "Maximum 20 requests within 1 minute", NOW);
    recordRequest("a", 2, NOW);
    recordRequest("a", 2, NOW + 1);
    expect(isOverLimit("a", 2, NOW + 2)).toBe(true);
    expect(retryAfterMs("a", 2, NOW + 2)).toBe(NOW + 60_000);
    expect(isOverLimit("a", 2, NOW + 60_000)).toBe(false);
  });

  it("honors an already spent configured budget alongside slow pacing", () => {
    recordRequest("a", 1, NOW);
    learnRequestCapFromBody("a", "Maximum 5 requests within 1 hour", NOW + 1);
    expect(isOverLimit("a", 1, NOW + 2)).toBe(true);
    expect(retryAfterMs("a", 1, NOW + 2)).toBe(NOW + 60_000);
    recordRequest("a", 1, NOW + 60_000);
    expect(retryAfterMs("a", 1, NOW + 60_001)).toBe(NOW + 780_000);
  });

  it("isolates connections, preserves pacing on relearn, and clears it", () => {
    const hint = "Maximum 5 requests within 1 hour";
    learnRequestCapFromBody("a", hint, NOW);
    recordRequest("a", 0, NOW);
    expect(isOverLimit("b", 0, NOW + 1)).toBe(false);
    learnRequestCapFromBody("a", hint, NOW + 60_000);
    expect(isOverLimit("a", 0, NOW + 60_000)).toBe(true);
    clearLearnedRequestCap("a");
    expect(isOverLimit("a", 0, NOW + 60_000)).toBe(false);
  });

  it("bounds repeated records and expires slow hints after their pending interval", () => {
    learnRequestCapFromBody("a", "Maximum 1 requests within 24 hours", NOW);
    for (let i = 0; i < 1000; i++) {
      recordRequest("a", 0, NOW + i);
      learnRequestCapFromBody("a", "Maximum 1 requests within 24 hours", NOW + i);
    }
    expect(_rpmLimiterState().timestamps).toBe(1);
    expect(_learnedRequestCapState().connections).toBe(1);
    expect(isOverLimit("a", 0, NOW + 86_400_000 - 1)).toBe(true);
    expect(isOverLimit("a", 0, NOW + 86_400_000 + 1000)).toBe(false);
    expect(_learnedRequestCapState().connections).toBe(0);
  });
});
