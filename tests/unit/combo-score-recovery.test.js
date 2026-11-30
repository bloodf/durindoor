import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

import {
  SCORE_CFG,
  getComboModelScore,
  getComboModelQuotaHealth,
  updateComboModelScore,
  resetComboScoring,
} from "../../open-sse/services/combo/scoring.js";
import { getComboRuntimeState } from "../../open-sse/services/combo/runtimeState.js";

const COMBO = "combo-recovery";
const MODEL = "provider/model";
const MINUTE = 60_000;

/**
 * The stored entry of a model, so a test can assert the materialized score
 * and the instant its recovery baseline points at.
 */
function storedEntry(comboName = COMBO, modelStr = MODEL) {
  return getComboRuntimeState().scoring.get(comboName)?.get(modelStr);
}

describe("combo smart-scoring passive recovery baseline (#2825)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // A nonzero epoch on purpose: the recovery baseline is read with a
    // truthiness check, so a zero baseline would silently switch passive
    // recovery off and hide the behavior under test.
    vi.setSystemTime(100);
    resetComboScoring();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("keeps the materialized score and its recovery baseline on the same instant after a success", () => {
    // 401 at t=100 -> 100 - 50 = 50, recovery baseline at t=100.
    updateComboModelScore(COMBO, MODEL, false, 401);
    expect(getComboModelScore(COMBO, MODEL)).toBe(50);

    // 10 idle minutes -> 50 + 10 * 3/min = 80.
    vi.advanceTimersByTime(10 * MINUTE);
    expect(getComboModelScore(COMBO, MODEL)).toBe(80);

    // Success -> 80 + 5 = 85 is stored, and the baseline moves to the success
    // instant so the recovery accrued since the error is not counted twice.
    updateComboModelScore(COMBO, MODEL, true, null);
    expect(storedEntry().score).toBe(85);
    expect(storedEntry().lastErrorMs).toBe(100 + 10 * MINUTE);

    // The decisive read: 85, not 100 (85 + 10min * 3/min, clamped to max).
    expect(getComboModelScore(COMBO, MODEL)).toBe(85);
    expect(getComboModelQuotaHealth(COMBO, MODEL)).toBe("degraded");

    // Passive recovery keeps running after the partial success.
    vi.advanceTimersByTime(10 * MINUTE);
    expect(getComboModelScore(COMBO, MODEL)).toBe(100);
  });

  it("does not count the same recovery twice when two successes land on the same instant", () => {
    updateComboModelScore(COMBO, MODEL, false, 401);
    vi.advanceTimersByTime(10 * MINUTE);

    updateComboModelScore(COMBO, MODEL, true, null);
    expect(getComboModelScore(COMBO, MODEL)).toBe(85);

    // Same clock instant: no recovery has accrued since the baseline, so the
    // second success adds its delta to 85 and nothing else.
    updateComboModelScore(COMBO, MODEL, true, null);
    expect(storedEntry().score).toBe(90);
    expect(getComboModelScore(COMBO, MODEL)).toBe(90);
    expect(getComboModelQuotaHealth(COMBO, MODEL)).toBe("degraded");
  });

  it("re-baselines the recovery window on a failure too", () => {
    updateComboModelScore(COMBO, MODEL, false, 401);
    vi.advanceTimersByTime(10 * MINUTE);
    expect(getComboModelScore(COMBO, MODEL)).toBe(80);

    // 429 -> 80 - 30 = 50, and the recovery window restarts here, so the read
    // is 50 and not 50 + 10min * 3/min.
    updateComboModelScore(COMBO, MODEL, false, 429);
    expect(storedEntry().score).toBe(50);
    expect(getComboModelScore(COMBO, MODEL)).toBe(50);

    vi.advanceTimersByTime(MINUTE);
    expect(getComboModelScore(COMBO, MODEL)).toBe(53);
  });

  it("keeps the min and max caps while the recovery accrues", () => {
    // Two 401s in a row drop the score to the floor: 50 - 50 = 0 -> 10.
    updateComboModelScore(COMBO, MODEL, false, 401);
    updateComboModelScore(COMBO, MODEL, false, 401);
    expect(storedEntry().score).toBe(SCORE_CFG.min);
    expect(getComboModelScore(COMBO, MODEL)).toBe(SCORE_CFG.min);

    // The floor is the floor: another failure cannot push the score lower.
    updateComboModelScore(COMBO, MODEL, false, 429);
    expect(storedEntry().score).toBe(SCORE_CFG.min);

    // Recovery from the floor climbs at the configured rate: 10 + 3 = 13.
    vi.advanceTimersByTime(MINUTE);
    expect(getComboModelScore(COMBO, MODEL)).toBe(13);

    // A success adds its delta to the recovered score (13 + 5 = 18) and the
    // recovery still accrues after it: 18 + 3 = 21.
    updateComboModelScore(COMBO, MODEL, true, null);
    expect(storedEntry().score).toBe(18);
    expect(getComboModelScore(COMBO, MODEL)).toBe(18);
    vi.advanceTimersByTime(MINUTE);
    expect(getComboModelScore(COMBO, MODEL)).toBe(21);

    // The ceiling holds: the recovery cannot push the score past max.
    vi.advanceTimersByTime(60 * MINUTE);
    expect(getComboModelScore(COMBO, MODEL)).toBe(SCORE_CFG.max);
  });

  it("starts no recovery window for a model that never failed", () => {
    updateComboModelScore(COMBO, MODEL, true, null);
    expect(storedEntry().score).toBe(SCORE_CFG.max);
    expect(storedEntry().lastErrorMs).toBeNull();

    // Without a pending failure there is nothing to recover from.
    vi.advanceTimersByTime(60 * MINUTE);
    expect(getComboModelScore(COMBO, MODEL)).toBe(SCORE_CFG.max);
    expect(getComboModelQuotaHealth(COMBO, MODEL)).toBe("healthy");
  });

  it("keeps the score of an unknown model at the initial value and clears on reset", () => {
    expect(getComboModelScore(COMBO, "provider/unknown")).toBe(SCORE_CFG.initial);

    updateComboModelScore(COMBO, MODEL, false, 403);
    expect(getComboModelScore(COMBO, MODEL)).toBe(50);

    // The state is process-local and a reset clears it.
    resetComboScoring(COMBO);
    expect(getComboModelScore(COMBO, MODEL)).toBe(SCORE_CFG.initial);
    expect(storedEntry()).toBeUndefined();
  });
});
