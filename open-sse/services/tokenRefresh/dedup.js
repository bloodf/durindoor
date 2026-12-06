import { AsyncLocalStorage } from "node:async_hooks";
import { MEMORY_CONFIG } from "../../config/runtimeConfig.js";
import { digestMemoryKey } from "../../utils/memoryKey.js";
import { isObject } from "../../utils/typeChecks.js";

/**
 * ## Refresh lock order (#2313)
 *
 * One connection's refresh is de-duplicated by exactly one layer: the flight
 * owned by `open-sse/services/refreshCoordinator.js`, keyed by connection +
 * credential epoch + effective proxy route. Everything else either serialises a
 * *different* concern or delegates to that flight. The order, outermost first:
 *
 * 1. **Connection flight** (`refreshCoordinator.js`) — the only per-connection
 *    dedup owner. At most one flight per connection; a same-kind caller with an
 *    identical key joins it, any other caller waits for its durable publication
 *    and re-evaluates the stored row.
 * 2. **Rotation-group lane** (`refreshSerializer.js`) — cross-connection
 *    serialisation for providers sharing one OAuth client. Its
 *    `AsyncLocalStorage` reentrancy set keeps a nested lane call from queueing
 *    behind its own outer lane (durindoor#951); that guard is load-bearing and
 *    must stay.
 * 3. **Credential lock** (`oauthCredentialManager.withCredentialRefreshLock`)
 *    and **token dedup** (this module) — no longer a second and third
 *    per-connection layer. While a flight owns the connection they delegate:
 *    they take no entry of their own, so a connection's refresh cannot be
 *    de-duplicated twice under two different keys. Standalone callers with no
 *    flight (media credentials, executors invoked directly) keep their own
 *    bounded dedup exactly as before.
 * 4. **Publication guards** — the compare-and-swap commit and the Antigravity
 *    lease, which decide whose result is stored.
 *
 * Ownership is published through the AsyncLocalStorage below, so only code
 * genuinely nested inside an owner's flight reads as "already owned"; a sibling
 * refresh running in a separate chain does not.
 */

/** @type {AsyncLocalStorage<Map<string, { provider: string, refreshToken: string|null }>>} */
const connectionOwnership = new AsyncLocalStorage();

/**
 * Run `fn` as the owner of one stored connection's refresh.
 *
 * @param {object} input
 * @param {string|null} input.connectionKey Digest of provider + connection id.
 * @param {string} [input.provider] Provider identifier of the owned connection.
 * @param {string|null} [input.refreshToken] Refresh token the owner presented.
 * @param {() => T} fn
 * @returns {T}
 * @template T
 */
export function withinConnectionRefreshOwnership({ connectionKey, provider = "", refreshToken = null }, fn) {
  const held = connectionOwnership.getStore();
  const owned = new Map(held ?? []);
  if (connectionKey) owned.set(connectionKey, { provider, refreshToken });
  return connectionOwnership.run(owned, fn);
}

/**
 * True when a flight in this call chain already owns `connectionKey`.
 *
 * @param {string|null} connectionKey
 * @returns {boolean}
 */
export function isConnectionRefreshOwned(connectionKey) {
  if (!connectionKey) return false;
  return connectionOwnership.getStore()?.has(connectionKey) === true;
}

/**
 * True when this call chain already owns a connection whose presented refresh
 * token is `oldToken` — i.e. the token dedup below would only be re-keying a
 * refresh the connection flight already de-duplicates.
 *
 * @param {string} oldToken
 * @returns {boolean}
 */
export function ownsConnectionRefreshToken(oldToken) {
  if (!oldToken) return false;
  const owned = connectionOwnership.getStore();
  if (!owned) return false;
  for (const entry of owned.values()) {
    if (entry.refreshToken && entry.refreshToken === oldToken) return true;
  }
  return false;
}

const refreshDedupCache = new Map();
const permanentRefreshErrors = new Set([
  "unrecoverable_refresh_error", "refresh_token_reused", "invalid_request", "invalid_grant"
]);

function normalizeRouteValue(value) {
  if (value === undefined || value === null) return "";
  return String(value);
}

function clearEntryTimer(entry) {
  if (entry?.timer) clearTimeout(entry.timer);
}

function deleteEntry(key, expectedEntry = null) {
  const current = refreshDedupCache.get(key);
  if (!current || expectedEntry && current !== expectedEntry) return false;
  clearEntryTimer(current);
  refreshDedupCache.delete(key);
  return true;
}

function scheduleEntryExpiry(key, entry, ttlMs) {
  entry.expiresAt = Date.now() + ttlMs;
  entry.timer = setTimeout(() => {
    deleteEntry(key, entry);
  }, ttlMs);
  entry.timer.unref?.();
}

function pruneExpiredEntries(now = Date.now()) {
  for (const [key, entry] of refreshDedupCache) {
    if (entry.expiresAt <= now) deleteEntry(key, entry);
  }
}

function makeRoomForEntry() {
  pruneExpiredEntries();
  while (refreshDedupCache.size >= MEMORY_CONFIG.refreshDedupMaxSize) {
    const oldestKey = refreshDedupCache.keys().next().value;
    if (oldestKey === undefined) break;
    deleteEntry(oldestKey);
  }
}

function refreshCacheKey(provider, oldToken, proxyOptions) {
  return digestMemoryKey(
    "oauth-refresh-dedup",
    provider,
    oldToken,
    proxyRouteFingerprint(proxyOptions)
  );
}

function providerLogLabel(provider) {
  return String(provider || "unknown").split(":", 1)[0].replace(/[^a-z0-9_-]/gi, "") || "unknown";
}

/**
 * Build a stable, process-local proxy-route fingerprint for refresh de-duplication.
 *
 * OAuth refresh responses can rotate a token, so identical refreshes should still
 * share one request. They may only share when their egress contract is identical:
 * a direct request must never reuse a result obtained through a strict pool (or
 * vice versa). The digest preserves route isolation without retaining proxy URLs,
 * credentials, or pool identifiers in Map keys.
 *
 * @param {object|null} proxyOptions Effective proxy options for the refresh.
 * @returns {string} SHA-256 fingerprint covering every routing-relevant field.
 */
export function proxyRouteFingerprint(proxyOptions = null) {
  const options = proxyOptions || {};
  const oauthProxy = options.oauthProxy && isObject(options.oauthProxy) ?
  options.oauthProxy :
  {};

  const route = JSON.stringify([
  normalizeRouteValue(oauthProxy.mode || options.proxyMode),
  normalizeRouteValue(
    oauthProxy.poolId ||
    options.proxyPoolId ||
    options.connectionProxyPoolId
  ),
  options.enabled === true || options.connectionProxyEnabled === true,
  normalizeRouteValue(options.url ?? options.connectionProxyUrl),
  normalizeRouteValue(options.noProxy ?? options.connectionNoProxy),
  normalizeRouteValue(options.vercelRelayUrl),
  options.strictProxy === true,
  options.disableEnvProxy === true]
  );

  return digestMemoryKey("oauth-proxy-route", route);
}

/**
 * De-duplicate a provider refresh only within the same proxy route.
 *
 * Successful results expire automatically after a short reuse window; null
 * results are discarded so retries reach the provider. In-flight
 * entries also have a stale deadline, and the cache is capped so a stuck or
 * adversarial refresh stream cannot retain unbounded credential-derived state.
 *
 * @param {string} provider Provider identifier.
 * @param {string} oldToken Refresh token (or equivalent stable token).
 * @param {Function} fn Refresh operation.
 * @param {object|null} log Optional logger.
 * @param {object|null} proxyOptions Effective egress contract.
 * @returns {Promise<unknown>} Shared refresh result for this exact route.
 */
export async function dedupRefresh(provider, oldToken, fn, log, proxyOptions = null) {
  if (!oldToken) return fn();
  // Delegation (#2313): when a connection flight in this chain already owns the
  // refresh that presented `oldToken`, that flight is the dedup owner. Taking a
  // second, token-keyed entry here would de-duplicate one connection's refresh
  // under two different keys and could serve a result the flight never owned.
  if (ownsConnectionRefreshToken(oldToken)) return fn();

  const key = refreshCacheKey(provider, oldToken, proxyOptions);
  const hit = refreshDedupCache.get(key);
  if (hit) {
    if (hit.expiresAt <= Date.now()) {
      deleteEntry(key, hit);
    } else {
      // Refresh insertion order so the bounded cache evicts the least-recently
      // used route while the entry's identity-bound expiry timer remains valid.
      refreshDedupCache.delete(key);
      refreshDedupCache.set(key, hit);
      if (hit.promise) {
        log?.info?.("TOKEN_REFRESH", `Reusing in-flight refresh for ${providerLogLabel(provider)}`);
        return hit.promise;
      }
      log?.info?.("TOKEN_REFRESH", `Reusing recent refresh result for ${providerLogLabel(provider)}`);
      return hit.result;
    }
  }

  makeRoomForEntry();
  const entry = { promise: null, expiresAt: 0, timer: null };
  const promise = Promise.resolve().
  then(fn).
  then((result) => {
    if (refreshDedupCache.get(key) === entry) {
      deleteEntry(key, entry);
      if (result != null && result !== false &&
        (!isObject(result) || !result.error || permanentRefreshErrors.has(result.error))) {
        const resultEntry = { result, expiresAt: 0, timer: null };
        refreshDedupCache.set(key, resultEntry);
        scheduleEntryExpiry(key, resultEntry, MEMORY_CONFIG.refreshDedupResultTtlMs);
      }
    }
    return result;
  }).
  catch((error) => {
    deleteEntry(key, entry);
    throw error;
  });

  entry.promise = promise;
  refreshDedupCache.set(key, entry);
  scheduleEntryExpiry(key, entry, MEMORY_CONFIG.refreshDedupInFlightTtlMs);
  return promise;
}

export function __getRefreshDedupCacheSnapshotForTesting() {
  return {
    keys: [...refreshDedupCache.keys()],
    size: refreshDedupCache.size,
    maxSize: MEMORY_CONFIG.refreshDedupMaxSize,
    resultTtlMs: MEMORY_CONFIG.refreshDedupResultTtlMs,
    inFlightTtlMs: MEMORY_CONFIG.refreshDedupInFlightTtlMs
  };
}

export function __clearRefreshDedupCacheForTesting() {
  for (const [key, entry] of refreshDedupCache) deleteEntry(key, entry);
}
