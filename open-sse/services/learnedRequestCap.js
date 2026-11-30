// Learn hard request caps stated in 429 prose ("Maximum 5 requests within 1
// minute") and pace future selection under them. Providers such as
// TokenRouter reject bursts this way and send no rate-limit headers, so
// rpmLimiter.js never learns the ceiling on its own and keeps racing into it
// (#13594 / #13895 upstream).
//
// Deliberately per-connection and in-process only, mirroring rpmLimiter.js's
// own storage shape: one account's learned prose cap never pins a sibling
// account on the same provider, and nothing here needs to survive a restart
// (a fresh 429 relearns it quickly if it still applies).
// ponytail: process-local, TTL-expired only; move to shared storage only if
// multi-instance routing needs the same cap honoured across processes.

import { parseRequestCapFromBody } from "./rateLimitManager/requestCap.js";

export const LEARNED_CAP_WINDOW_MS = 60_000;
const LEARNED_CAP_TTL_MS = 60 * 60_000;
const MAX_TRACKED_CONNECTIONS = 10_000;

/** @type {Map<string, {rpm: number, interval: number, learnedAt: number, lastRequest: number | null}>} */
const learnedCaps = new Map();

/**
 * Parse a 429 body for a stated request cap and record it for this
 * connection, normalized to requests-per-minute so it composes with
 * rpmLimiter's fixed 60s window. Sub-one RPM hints retain a spacing interval
 * instead of rounding up. Returns the learned RPM, or null for no cap.
 */
export function learnRequestCapFromBody(connectionId, body, now = Date.now()) {
  if (!connectionId) return null;
  const cap = parseRequestCapFromBody(body);
  if (!cap) return null;
  const rate = (cap.requests * LEARNED_CAP_WINDOW_MS) / cap.windowMs;
  const rpm = rate < 1 ? rate : Math.floor(rate);
  const interval = rate < 1 ? Math.ceil(cap.windowMs / cap.requests) : 0;
  const previous = getLearnedRequestCap(connectionId, now);
  if (!learnedCaps.has(connectionId) && learnedCaps.size >= MAX_TRACKED_CONNECTIONS) {
    learnedCaps.delete(learnedCaps.keys().next().value);
  }
  learnedCaps.set(connectionId, { rpm, interval, learnedAt: now, lastRequest: previous?.lastRequest ?? null });
  return rpm;
}

/** Learned RPM for this connection, or 0 when none is recorded or it has gone stale. */
export function getLearnedRpmCap(connectionId, now = Date.now()) {
  return getLearnedRequestCap(connectionId, now)?.rpm ?? 0;
}

/**
 * Keep the one-hour learning horizon; after it elapses, retain only an
 * unfinished slow interval following an actual admission. Unused hints and
 * completed intervals expire, including at the admission deadline.
 */
export function getLearnedRequestCap(connectionId, now = Date.now()) {
  if (!connectionId) return null;
  const entry = learnedCaps.get(connectionId);
  if (!entry) return null;
  const pending = entry.lastRequest !== null && now < entry.lastRequest + entry.interval;
  if (now > entry.learnedAt + LEARNED_CAP_TTL_MS && !pending) {
    learnedCaps.delete(connectionId);
    return null;
  }
  return entry;
}

/** Test reset for admission history, without forgetting learned hints. */
export function _resetLearnedRequestHistory() {
  for (const entry of learnedCaps.values()) entry.lastRequest = null;
}

/** Forget a connection's learned cap (e.g. the operator cleared its cooldown/limits). */
export function clearLearnedRequestCap(connectionId) {
  learnedCaps.delete(connectionId);
}

/** Test-only bounded-state snapshot. */
export function _learnedRequestCapState() {
  return { connections: learnedCaps.size };
}

/** Test-only reset. */
export function _resetLearnedRequestCaps() {
  learnedCaps.clear();
}
