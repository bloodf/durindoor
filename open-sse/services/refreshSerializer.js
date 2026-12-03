/**
 * Global OAuth refresh serialization, keyed by rotation group.
 *
 * Port of OmniRoute commits 697946381d + 6d2e695882 (Front 1 of the Codex
 * multi-account refresh_token family-revocation fix, openai/codex#9648).
 *
 * Why this exists: providers that share a single Auth0 client_id — notably
 * OpenAI Codex and the `openai` provider — enforce "single active session per
 * client_id" and mint a single-use refresh_token on every refresh. When two
 * *sibling* accounts under that client refresh at nearly the same time, Auth0
 * treats it as token reuse and revokes the WHOLE refresh_token family, so
 * previously-healthy accounts suddenly fail with
 * `refresh_token_invalidated` / `refresh_token_reused`.
 *
 * The per-connection inflight dedup in
 * src/shared/services/providerCredentials.js does NOT help: the colliding
 * refreshes happen on DIFFERENT connections. This serializer forces the actual
 * network refresh to concurrency=1 across every connection in a rotation
 * group, so two siblings never POST to /oauth/token concurrently.
 *
 * Rotation-group semantics:
 * - Providers mapped to the same group string share one serialized lane. Codex
 *   and the raw `openai` provider use the same Auth0 backend, so they MUST
 *   share a lane.
 * - Different groups run fully concurrently.
 * - Providers with no group entry (Google, GitHub, etc.) are NOT serialized —
 *   their refresh_tokens are permanent and there is no cascade.
 *
 * Settle gap: when a sibling is already queued behind the current refresh, a
 * small gap (default 2000ms, tunable via CODEX_REFRESH_SPACING_MS, "0" opts
 * out) is inserted before releasing the lane, giving Auth0 time to settle the
 * rotation before the next sibling presents its (now superseded) token. A lone
 * refresh — nobody queued — is released immediately, so the reactive request
 * path pays zero added latency.
 */

import { AsyncLocalStorage } from "node:async_hooks";
import { refreshCapabilities } from "./tokenRefresh/capabilities.js";
import { isFunction } from "../../src/shared/utils/typeChecks.js";

// ponytail: `groupTail` below is a process-local in-memory Map keyed by
// rotation group. The ceiling is single-process: a multi-process deployment
// (cluster / worker_threads / separate Node processes behind a load balancer)
// would race, because each process owns its own `groupTail` and siblings in
// different processes could POST to /oauth/token concurrently — reintroducing
// the Auth0 family-revocation cascade this module exists to prevent.
// DurinDoor is safe today: custom-server.js is single-process (it never
// imports cluster, worker_threads, or child_process; the CLI's
// DURINDOOR_WORKER_NONCE only verifies spawned-worker identity, it does not
// split serving across processes). Upgrade path if we ever multi-process:
// persist groupTail to a shared store (Redis SETNX + TTL, or a SQLite
// advisory lock keyed by rotation-group).

// Protective settle gap (ms) between two consecutive sibling refreshes when
// the env var is unset. Conservative by default; bursts are rare and
// correctness (not revoking the family) outweighs the extra wall-clock on a
// queued refresh.
const DEFAULT_REFRESH_SPACING_MS = 2000;

/**
 * Gap (ms) inserted between two consecutive refreshes in the same rotation
 * group. Only paid when a sibling is already queued behind the current
 * refresh — a lone refresh is released immediately. Tunable via
 * CODEX_REFRESH_SPACING_MS; set it to "0" to opt out entirely.
 */
export function getRefreshSpacingMs() {
  const rawEnv = process.env.CODEX_REFRESH_SPACING_MS;
  if (rawEnv === undefined || rawEnv === "") return DEFAULT_REFRESH_SPACING_MS;
  const raw = Number(rawEnv);
  // Explicit "0" opts out; anything unparseable falls back to the safe default.
  return Number.isFinite(raw) && raw >= 0 ? raw : DEFAULT_REFRESH_SPACING_MS;
}

// Tail promise per group — each new refresh chains after the previous one.
const groupTail = new Map();

// Tracks, per ASYNC CALL CHAIN, which rotation groups that chain already
// holds the lane for. Two independent call paths reach serializeRefresh for
// the same rotation group: the Codex/Qwen executors' refreshCredentials()
// delegates to oauthCredentialManager's refreshProviderCredentials(), which
// calls serializeRefresh itself; and src/shared/services/providerCredentials.js
// also wraps the whole executor.refreshCredentials() call in serializeRefresh,
// for providers whose executors do their own refresh with no inner locking.
// When both wrap the SAME operation (Codex/Qwen), the inner call would queue
// behind the outer call's own tail — a tail that can only resolve after the
// inner call returns. That is a guaranteed deadlock, and every sibling
// connection queued behind it hangs forever too, since their onLaneAcquired
// never fires and their own caller-side timeout never arms (durindoor#951 —
// the Codex dashboard page spinning forever).
//
// A plain module-level `Set` of held groups is NOT enough: two *unrelated*
// concurrent connections both refreshing the same group would incorrectly see
// each other as "already held" and both skip the lane, defeating the whole
// point of this file. AsyncLocalStorage scopes the held-group set to the
// await chain actually running inside `laneContext.run()`, so it only reads
// as "held" for code that is genuinely nested inside an in-flight fn() call —
// never for a sibling running in a separate, merely-concurrent chain.
const laneContext = new AsyncLocalStorage();

// Lane-acquisition observer for an outer owner that cannot pass
// `onLaneAcquired` through an API it does not control (#2313: the proactive
// refresh reaches serializeRefresh inside oauthCredentialManager). Observation
// only: it never takes or holds a lane, so it cannot change queueing, spacing
// or reentrancy.
const laneObserverContext = new AsyncLocalStorage();

/**
 * Run `fn` so that every serializeRefresh call nested inside it reports lane
 * acquisition (or the immediate pass-through of an unserialized provider or a
 * reentrant call) to `onLaneAcquired`. The callback may fire more than once and
 * must be idempotent.
 *
 * @template T
 * @param {() => void} onLaneAcquired
 * @param {() => T} fn
 * @returns {T}
 */
export function observeRefreshLane(onLaneAcquired, fn) {
  return laneObserverContext.run(onLaneAcquired, fn);
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Returns the serialization group for a provider, or null when it is not a rotating provider. */
export function rotationGroupFor(provider) {
  return refreshCapabilities(provider).rotationGroup ?? null;
}

/**
 * Run `fn` (the actual network refresh) serialized against every other refresh
 * in the same rotation group. Different groups run concurrently; non-rotating
 * providers run immediately with no locking. When another refresh is already
 * queued behind us, the lane is held for a settle gap (getRefreshSpacingMs,
 * default 2000ms, CODEX_REFRESH_SPACING_MS='0' opts out) before release; a
 * lone refresh releases immediately.
 *
 * `onLaneAcquired` (and any observeRefreshLane observer) fires once, immediately before `fn` runs, so a caller can
 * distinguish "still queued behind siblings" from "my refresh is in flight".
 * Callers budget their own timeout against the refresh itself; without this
 * signal a third sibling burns its entire budget waiting its turn and reports
 * a timeout having never issued a request.
 */
export async function serializeRefresh(provider, fn, { onLaneAcquired: onCallerLaneAcquired = null } = {}) {
  const observer = laneObserverContext.getStore();
  const onLaneAcquired = () => {
    onCallerLaneAcquired?.();
    observer?.();
  };
  const group = rotationGroupFor(provider);
  const heldGroups = laneContext.getStore();
  if (!group || heldGroups?.has(group)) {
    onLaneAcquired();
    return fn();
  }

  const prevTail = groupTail.get(group) ?? Promise.resolve();
  let releaseMine;
  const mine = new Promise((resolve) => {
    releaseMine = resolve;
  });
  const myTail = prevTail.then(() => mine);
  groupTail.set(group, myTail);

  // Wait for our turn. Ignore a predecessor's rejection — its `finally` still
  // releases the lane, so the queue keeps flowing even after a failed refresh.
  await prevTail.catch(() => {});

  try {
    onLaneAcquired();
    const nextHeld = new Set(heldGroups);
    nextHeld.add(group);
    return await laneContext.run(nextHeld, () => fn());
  } finally {
    // Only pay the settle gap when a sibling is already queued behind us — a
    // lone refresh has nobody to collide with, so it must be released
    // immediately (zero added latency on the reactive request path).
    const hasSuccessor = groupTail.get(group) !== myTail;
    if (hasSuccessor) {
      const spacing = getRefreshSpacingMs();
      if (spacing > 0) await delay(spacing);
    }
    releaseMine();
    // Garbage-collect the lane when nobody chained after us.
    if (groupTail.get(group) === myTail) groupTail.delete(group);
  }
}

// Refresh operations whose provider call may already have rotated a single-use
// refresh token and whose store write has not settled yet. Controlled shutdown
// waits for them so process exit cannot drop the only copy of a rotated token.
// Adapted from CLIProxyAPI 32c0c459 (MIT, router-for-me/CLIProxyAPI
// sdk/cliproxy/auth/conductor_refresh.go StopAutoRefreshContext).
const pendingRefreshPersistence = new Set();

/**
 * Register an in-flight refresh-and-persist operation for shutdown draining.
 * The returned promise is the same operation; rejection handling stays with
 * the caller.
 *
 * @template T
 * @param {Promise<T>} operation
 * @returns {Promise<T>}
 */
export function trackRefreshPersistence(operation) {
  if (!isFunction(operation?.then)) return operation;
  pendingRefreshPersistence.add(operation);
  const forget = () => pendingRefreshPersistence.delete(operation);
  operation.then(forget, forget);
  return operation;
}

/**
 * Wait, up to `timeoutMs`, for every tracked refresh persistence to settle,
 * including operations registered while the drain is running. Never rejects
 * and never calls back into refresh code, so a caller nested inside a tracked
 * operation is released by the deadline instead of deadlocking on itself.
 *
 * @param {{ timeoutMs?: number }} [options]
 * @returns {Promise<{ drained: boolean, pending: number }>}
 */
export async function drainRefreshPersistence({ timeoutMs = 5000 } = {}) {
  const budget = Number.isFinite(timeoutMs) && timeoutMs >= 0 ? timeoutMs : 5000;
  const deadline = Date.now() + budget;
  while (pendingRefreshPersistence.size > 0) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) break;
    let timer = null;
    // Not unref'd: the deadline itself must keep the loop alive, or a drain
    // with nothing else pending would never resolve. It is always cleared.
    const expired = new Promise((resolve) => {
      timer = setTimeout(resolve, remaining);
    });
    await Promise.race([Promise.allSettled([...pendingRefreshPersistence]), expired]);
    clearTimeout(timer);
  }
  return { drained: pendingRefreshPersistence.size === 0, pending: pendingRefreshPersistence.size };
}
