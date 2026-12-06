import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as accountFallback from "../../open-sse/services/accountFallback.js";
import * as modelLocks from "../../open-sse/services/accountFallback/modelLocks.js";

const MODEL = "claude-fable-5";
const NOW = new Date("2026-08-27T12:00:00.000Z");
const PAST = "2026-08-27T11:59:00.000Z";
const FUTURE = "2026-08-27T12:05:00.000Z";
const LATER = "2026-08-27T12:10:00.000Z";

describe("account fallback model-lock helpers (#2314)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("builds lock keys per model and falls back to the account-wide key", () => {
    expect(modelLocks.MODEL_LOCK_PREFIX).toBe("modelLock_");
    expect(modelLocks.MODEL_LOCK_ALL).toBe("modelLock___all");
    expect(modelLocks.getModelLockKey(MODEL)).toBe(`modelLock_${MODEL}`);
    expect(modelLocks.getModelLockKey(null)).toBe("modelLock___all");
    expect(modelLocks.getModelLockKey("")).toBe("modelLock___all");
  });

  it("reports active vs expired exact and account-wide locks at a fixed now", () => {
    expect(modelLocks.isModelLockActive({ [`modelLock_${MODEL}`]: FUTURE }, MODEL)).toBe(true);
    expect(modelLocks.isModelLockActive({ [`modelLock_${MODEL}`]: PAST }, MODEL)).toBe(false);
    // An expired exact lock must not mask an active account-wide lock.
    expect(
      modelLocks.isModelLockActive({ [`modelLock_${MODEL}`]: PAST, [modelLocks.MODEL_LOCK_ALL]: FUTURE }, MODEL)
    ).toBe(true);
    expect(modelLocks.isModelLockActive({ [modelLocks.MODEL_LOCK_ALL]: FUTURE }, null)).toBe(true);
    expect(modelLocks.isModelLockActive({ [modelLocks.MODEL_LOCK_ALL]: PAST }, null)).toBe(false);
    expect(modelLocks.isModelLockActive({}, MODEL)).toBe(false);
  });

  it("returns the later applicable lock and null when none is active", () => {
    const connection = {
      [`modelLock_${MODEL}`]: FUTURE,
      [modelLocks.MODEL_LOCK_ALL]: LATER,
    };
    expect(modelLocks.getActiveModelLockUntil(connection, MODEL, NOW.getTime())).toBe(
      new Date(LATER).toISOString()
    );
    expect(modelLocks.getActiveModelLockUntil({ [`modelLock_${MODEL}`]: PAST }, MODEL, NOW.getTime())).toBeNull();
    expect(modelLocks.getActiveModelLockUntil(null, MODEL, NOW.getTime())).toBeNull();
  });

  it("returns the earliest active lock across all modelLock_* keys", () => {
    const connection = {
      name: "conn",
      [`modelLock_${MODEL}`]: LATER,
      [modelLocks.MODEL_LOCK_ALL]: FUTURE,
      modelLock_other: PAST,
      unrelated: FUTURE,
    };
    expect(modelLocks.getEarliestModelLockUntil(connection)).toBe(new Date(FUTURE).toISOString());
    expect(modelLocks.getEarliestModelLockUntil({ modelLock_other: PAST })).toBeNull();
    expect(modelLocks.getEarliestModelLockUntil(null)).toBeNull();
  });

  it("builds a set update with a cooldown from now", () => {
    expect(modelLocks.buildModelLockUpdate(MODEL, 60_000)).toEqual({
      [`modelLock_${MODEL}`]: new Date(NOW.getTime() + 60_000).toISOString(),
    });
    expect(modelLocks.buildModelLockUpdate(null, 1_000)).toEqual({
      [modelLocks.MODEL_LOCK_ALL]: new Date(NOW.getTime() + 1_000).toISOString(),
    });
  });

  it("clear update nulls every modelLock_* key and leaves other fields alone", () => {
    const connection = {
      id: "conn-1",
      [`modelLock_${MODEL}`]: FUTURE,
      [modelLocks.MODEL_LOCK_ALL]: FUTURE,
      rateLimitedUntil: FUTURE,
    };
    expect(modelLocks.buildClearModelLocksUpdate(connection)).toEqual({
      [`modelLock_${MODEL}`]: null,
      [modelLocks.MODEL_LOCK_ALL]: null,
    });
    expect(modelLocks.buildClearModelLocksUpdate({ id: "conn-1" })).toEqual({});
  });

  it("re-exports the same bindings from accountFallback.js", () => {
    expect(accountFallback.MODEL_LOCK_PREFIX).toBe(modelLocks.MODEL_LOCK_PREFIX);
    expect(accountFallback.MODEL_LOCK_ALL).toBe(modelLocks.MODEL_LOCK_ALL);
    expect(accountFallback.getModelLockKey).toBe(modelLocks.getModelLockKey);
    expect(accountFallback.isModelLockActive).toBe(modelLocks.isModelLockActive);
    expect(accountFallback.getActiveModelLockUntil).toBe(modelLocks.getActiveModelLockUntil);
    expect(accountFallback.getEarliestModelLockUntil).toBe(modelLocks.getEarliestModelLockUntil);
    expect(accountFallback.buildModelLockUpdate).toBe(modelLocks.buildModelLockUpdate);
    expect(accountFallback.buildClearModelLocksUpdate).toBe(modelLocks.buildClearModelLocksUpdate);
  });
});
