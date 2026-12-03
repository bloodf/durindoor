/**
 * Shared in-process usage runtime state and the debounced stats emitter.
 *
 * Concern boundary: this module owns the process-global objects that the usage
 * concerns (request tracking, the billing ledger, retention and the token
 * saver) read or mutate. It holds no SQL and no business rules, and imports no
 * other usage module, so every concern can depend on it without a cycle.
 *
 * Invariants:
 * - Each `global._*` key below is created at most once per process and is
 *   shared by every module instance (Next.js may bundle this file more than
 *   once). Consumers mutate fields, for example `recentRing.items = [...]`;
 *   they never replace the exported objects, so identity is stable.
 * - `statsEmitter` is the single EventEmitter of the process.
 * - `scheduleStatsEvent` coalesces bursts per event kind through the shared
 *   `global._statsEmitTimers` slots, so concurrent writers emit once per delay.
 */
import { EventEmitter } from "events";

// In-memory state shared across Next.js modules
if (!global._pendingRequests) global._pendingRequests = { byModel: {}, byAccount: {}, byKey: {} };
global._pendingRequests.byKey ||= {};
if (!global._lastErrorProvider) global._lastErrorProvider = { provider: "", ts: 0 };
if (!global._statsEmitter) {
  global._statsEmitter = new EventEmitter();
  global._statsEmitter.setMaxListeners(50);
}
if (!global._pendingTimers) global._pendingTimers = {};
if (!global._pendingCalls) global._pendingCalls = new Map();
if (!global._recentRing) global._recentRing = { items: [], initialized: false };
if (!global._connectionMapCache) global._connectionMapCache = { map: {}, ts: 0 };
if (!global._statsEmitTimers) global._statsEmitTimers = { pending: null, update: null, tokenSaver: null };
global._statsEmitTimers.tokenSaver ??= null;
if (!global._activeSessions) global._activeSessions = new Map();
if (!global._activeSessionTimers) global._activeSessionTimers = {};

/** Pending counters by model, by account/model and by account/model/key name. */
export const pendingRequests = global._pendingRequests;
/** Provider of the most recent failed request, surfaced for 10 seconds. */
export const lastErrorProvider = global._lastErrorProvider;
/** Live pending calls by request id; each owns one timeout and one decrement. */
export const pendingCalls = global._pendingCalls;
/** Timeout handles of pending calls by request id (same handles as pendingCalls). */
export const pendingTimers = global._pendingTimers;
/** Bounded ring of recently persisted usage rows for the live dashboard. */
export const recentRing = global._recentRing;
/** Cached connection id → display name map for live dashboard labels. */
export const connCache = global._connectionMapCache;
/** Debounce timer slots shared by every stats event emitter. */
export const statsEmitTimers = global._statsEmitTimers;
/** Live Sessions tab entries by request id. */
export const activeSessions = global._activeSessions;
/** Eviction timers of activeSessions by request id. */
export const activeSessionTimers = global._activeSessionTimers;

export const statsEmitter = global._statsEmitter;

/**
 * Emit `event` once after `delayMs`, ignoring further requests for the same
 * kind ("pending", "update" or "token-saver") until it fires.
 */

export function scheduleStatsEvent(event, delayMs = 150) {
  const key = event === "update" ? "update" : event === "token-saver" ? "tokenSaver" : "pending";
  if (statsEmitTimers[key]) return;
  statsEmitTimers[key] = setTimeout(() => {
    statsEmitTimers[key] = null;
    statsEmitter.emit(event);
  }, delayMs);
  statsEmitTimers[key]?.unref?.();
}
