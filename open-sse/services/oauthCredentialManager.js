import {
  getRefreshLeadMs,
  isUnrecoverableRefreshError,
  refreshTokenByProvider } from
"./tokenRefresh.js";
import { proxyRouteFingerprint, isConnectionRefreshOwned } from "./tokenRefresh/dedup.js";
import { serializeRefresh } from "./refreshSerializer.js";
import { refreshFlightIdentity } from "./refreshCoordinator.js";
import { PROVIDER_OAUTH } from "../providers/index.js";
import { MEMORY_CONFIG } from "../config/runtimeConfig.js";
import { digestMemoryKey } from "../utils/memoryKey.js";

// Single source: codex.oauth.maxRefreshAgeMs (8 days) — proactive refresh window
import { isNumber, isObject, isString } from "../utils/typeChecks.js";
export const CODEX_MAX_REFRESH_AGE_MS = PROVIDER_OAUTH["codex"]?.maxRefreshAgeMs;

const refreshLocks = new Map();

function deleteRefreshLock(key, expectedEntry = null) {
  const current = refreshLocks.get(key);
  if (!current || expectedEntry && current !== expectedEntry) return false;
  if (current.timer) clearTimeout(current.timer);
  refreshLocks.delete(key);
  return true;
}

function pruneRefreshLocks(now = Date.now()) {
  for (const [key, entry] of refreshLocks) {
    if (entry.expiresAt <= now) deleteRefreshLock(key, entry);
  }
}

function makeRoomForRefreshLock() {
  pruneRefreshLocks();
  while (refreshLocks.size >= MEMORY_CONFIG.refreshDedupMaxSize) {
    const oldestKey = refreshLocks.keys().next().value;
    if (oldestKey === undefined) break;
    deleteRefreshLock(oldestKey);
  }
}

const NUMERIC_STRING_RE = /^\d+(\.\d+)?$/;

/**
 * Normalize a credential timestamp to epoch milliseconds.
 *
 * Accepts the three shapes credentials actually arrive in:
 *   - number       — epoch seconds or milliseconds
 *   - numeric text — the same, as a string. The OAuth bulk-import routes persist
 *                    the user-supplied `expires_at`/`expiresAt` verbatim, and a
 *                    TEXT column reads back as a string. `new Date("1789012345678")`
 *                    is an Invalid Date, so these must be converted numerically
 *                    before reaching the Date fallback.
 *   - date string  — ISO 8601, and anything else `Date` understands.
 *
 * @param {unknown} value
 * @returns {number|null} epoch milliseconds, or null when there is no usable time.
 */
export function parseTimeMs(value) {
  if (value === undefined || value === null || value === "") return null;
  if (isNumber(value) || (isString(value) && NUMERIC_STRING_RE.test(value.trim()))) {
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) return null;
    return numeric < 1e12 ? numeric * 1000 : numeric;
  }

  const parsed = new Date(value).getTime();
  return Number.isFinite(parsed) ? parsed : null;
}

// Largest instant a Date can represent.
const MAX_DATE_MS = 8.64e15;

/**
 * Normalize any accepted expiry shape to the ISO string the app stores.
 *
 * @param {unknown} value
 * @returns {string|null} null when there is no usable time.
 */
export function toIsoTime(value) {
  const ms = parseTimeMs(value);
  return ms !== null && ms > 0 && ms <= MAX_DATE_MS ? new Date(ms).toISOString() : null;
}

/**
 * ISO expiry for a relative lifetime in seconds. Never throws: a throw here
 * would discard a refresh token the provider has already rotated.
 *
 * @param {unknown} expiresIn
 * @returns {string|null} null when the lifetime is unusable.
 */
export function expiryFromLifetime(expiresIn, nowMs = Date.now()) {
  const seconds = Number(expiresIn);
  return seconds > 0 ? toIsoTime(nowMs + seconds * 1000) : null;
}

export function getCredentialExpiryMs(credentials) {
  return parseTimeMs(credentials?.expiresAt ?? credentials?.tokenExpiresAt);
}

export function getCredentialLastRefreshMs(credentials) {
  return parseTimeMs(
    credentials?.lastRefreshAt ??
    credentials?.lastRefresh ??
    credentials?.providerSpecificData?.lastRefreshAt
  );
}

export function isCodexRefreshStale(credentials, nowMs = Date.now(), maxAgeMs = CODEX_MAX_REFRESH_AGE_MS) {
  const lastRefreshMs = getCredentialLastRefreshMs(credentials);
  return !lastRefreshMs || nowMs - lastRefreshMs >= maxAgeMs;
}

export function shouldRefreshCredentials(provider, credentials, nowMs = Date.now()) {
  if (!credentials) return false;

  const expiresAtMs = getCredentialExpiryMs(credentials);
  if (expiresAtMs !== null && expiresAtMs - nowMs < getRefreshLeadMs(provider, credentials.providerSpecificData)) {
    return true;
  }

  // Proactive stale refresh for providers declaring oauth.maxRefreshAgeMs (e.g. codex)
  const maxAgeMs = PROVIDER_OAUTH[provider]?.maxRefreshAgeMs;
  if (maxAgeMs && credentials.refreshToken && isCodexRefreshStale(credentials, nowMs, maxAgeMs)) {
    return true;
  }

  return false;
}

export function mergeProviderSpecificData(existing, next) {
  if (!next || !isObject(next)) return existing;
  return {
    ...(existing || {}),
    ...next
  };
}

export function mergeRefreshedCredentials(provider, currentCredentials, refreshedCredentials, nowMs = Date.now()) {
  if (!refreshedCredentials) return null;
  if (isUnrecoverableRefreshError(refreshedCredentials)) return refreshedCredentials;

  // Reject explicit invalid lifetimes before normalization can supply a default.
  const lifetime = refreshedCredentials.expiresIn ?? refreshedCredentials.expires_in;
  if (lifetime !== undefined && (!Number.isFinite(Number(lifetime)) || Number(lifetime) <= 0 ||
      Number(lifetime) > 366 * 24 * 60 * 60)) return null;

  const next = {};
  const nowIso = new Date(nowMs).toISOString();

  if (refreshedCredentials.accessToken) next.accessToken = refreshedCredentials.accessToken;
  if (refreshedCredentials.apiKey) next.apiKey = refreshedCredentials.apiKey;
  if (refreshedCredentials.token) next.token = refreshedCredentials.token;

  const refreshToken = refreshedCredentials.refreshToken ?? currentCredentials?.refreshToken;
  if (refreshToken) next.refreshToken = refreshToken;

  const idToken = refreshedCredentials.idToken ?? currentCredentials?.idToken;
  if (idToken) next.idToken = idToken;

  const lifetimeExpiresAt = expiryFromLifetime(refreshedCredentials.expiresIn, nowMs);
  if (lifetimeExpiresAt) {
    next.expiresIn = refreshedCredentials.expiresIn;
    next.expiresAt = lifetimeExpiresAt;
  } else if (toIsoTime(refreshedCredentials.expiresAt)) {
    next.expiresAt = refreshedCredentials.expiresAt;
  } else {
    // Providers that omit expiry get a conservative one-hour refresh horizon.
    next.expiresAt = expiryFromLifetime(3600, nowMs);
  }

  if (refreshedCredentials.projectId) next.projectId = refreshedCredentials.projectId;

  if (refreshedCredentials.providerSpecificData) {
    next.providerSpecificData = mergeProviderSpecificData(
      currentCredentials?.providerSpecificData,
      refreshedCredentials.providerSpecificData
    );
  }

  if (refreshedCredentials.rotationCommitted === true) next.rotationCommitted = true;
  if (refreshedCredentials.copilotToken) next.copilotToken = refreshedCredentials.copilotToken;
  if (refreshedCredentials.copilotTokenExpiresAt) {
    next.copilotTokenExpiresAt = refreshedCredentials.copilotTokenExpiresAt;
  }

  // trackRefreshAt providers (e.g. codex) always stamp lastRefreshAt for staleness tracking
  if (
  PROVIDER_OAUTH[provider]?.trackRefreshAt ||
  next.accessToken ||
  next.apiKey ||
  next.token ||
  next.refreshToken ||
  next.copilotToken)
  {
    next.lastRefreshAt = refreshedCredentials.lastRefreshAt || nowIso;
  }

  return next;
}

/**
 * Reconstruct the immutable OAuth egress contract from persisted credentials,
 * then merge any request-local resolved pool fields supplied by the caller.
 *
 * Persisted `oauthProxy.mode` remains authoritative for the fail-open/fail-closed
 * policy. Resolved URLs stay request-local and are never written by this helper.
 *
 * @param {object|null} credentials Provider credentials.
 * @param {object|null} explicitProxyOptions Resolved request-local routing.
 * @returns {object} Effective proxy options for refresh and retry.
 */
export function resolveCredentialProxyOptions(credentials, explicitProxyOptions = null) {
  const data = credentials?.providerSpecificData || {};
  const oauthProxy = data.oauthProxy && isObject(data.oauthProxy) ?
  data.oauthProxy :
  {};
  const explicit = explicitProxyOptions && isObject(explicitProxyOptions) ?
  explicitProxyOptions :
  {};

  const options = {
    oauthProxy,
    proxyMode: oauthProxy.mode || data.proxyMode || "legacy",
    proxyPoolId:
    oauthProxy.poolId ||
    data.proxyPoolId ||
    data.connectionProxyPoolId ||
    null,
    connectionProxyPoolId:
    data.connectionProxyPoolId ||
    data.proxyPoolId ||
    oauthProxy.poolId ||
    null,
    connectionProxyEnabled: data.connectionProxyEnabled === true,
    connectionProxyUrl: data.connectionProxyUrl || "",
    connectionNoProxy: data.connectionNoProxy || "",
    vercelRelayUrl: data.vercelRelayUrl || "",
    strictProxy: data.strictProxy === true,
    disableEnvProxy: data.disableEnvProxy === true,
    ...explicit
  };
  // Persisted metadata is the authority. Request-local options may supply a
  // resolved endpoint but may not replace a stored mode or pool identity.
  if (oauthProxy.mode) options.oauthProxy = oauthProxy;
  options.proxyMode = options.oauthProxy?.mode || options.proxyMode;
  options.proxyPoolId =
  options.oauthProxy?.poolId ||
  options.proxyPoolId ||
  options.connectionProxyPoolId ||
  null;
  options.connectionProxyPoolId =
  options.connectionProxyPoolId ||
  options.proxyPoolId ||
  null;

  // A caller cannot weaken the durable direct/strict-pool contract by omitting
  // or replacing request-local booleans. Legacy mode intentionally remains
  // best-effort and may use environment/configured proxy fallback.
  if (options.proxyMode === "direct") {
    options.proxyPoolId = null;
    options.connectionProxyPoolId = null;
    options.connectionProxyEnabled = false;
    options.connectionProxyUrl = "";
    options.connectionNoProxy = "";
    options.vercelRelayUrl = "";
    options.disableEnvProxy = true;
    options.strictProxy = false;
  } else if (options.proxyMode === "strict-pool") {
    options.disableEnvProxy = true;
    options.strictProxy = true;
  }

  return options;
}

function getRefreshLockKey(provider, credentials, proxyOptions) {
  const stableId =
  credentials?.connectionId ||
  credentials?.id ||
  credentials?.email ||
  credentials?.name ||
  credentials?.refreshToken?.slice?.(-16) ||
  "default";
  return digestMemoryKey(
    "credential-refresh-lock",
    provider,
    stableId,
    proxyRouteFingerprint(proxyOptions)
  );
}

/**
 * Digest of the stored connection this credential belongs to, or null when the
 * credentials are not bound to a stored connection.
 *
 * Only a real connection id counts: the fallbacks in `getRefreshLockKey`
 * (email, name, token tail) identify a *caller*, not a connection, and must
 * never be promoted to flight ownership.
 */
function connectionOwnershipKey(provider, credentials) {
  const connectionId = credentials?.connectionId;
  if (!connectionId) return null;
  return refreshFlightIdentity({
    provider,
    connectionId,
    refreshContext: null,
    proxyOptions: null
  })?.connectionKey ?? null;
}

/**
 * Run `refreshFn` once per connection identity and effective proxy route.
 *
 * This is not a second per-connection dedup layer (#2313). When a refresh flight
 * in this call chain already owns the connection — the request path claims one in
 * `src/shared/services/providerCredentials.js` — the flight is the owner and this
 * lock delegates to it: it takes no entry of its own and runs `refreshFn`
 * directly. Callers with no flight (media credentials, an executor refreshing on
 * its own, the proactive path's own nested call) keep the bounded, TTL-guarded
 * dedup below.
 *
 * See the "Refresh lock order" block in ./tokenRefresh/dedup.js for the order
 * every layer participates in.
 */
export async function withCredentialRefreshLock(provider, credentials, refreshFn, proxyOptions = null) {
  if (isConnectionRefreshOwned(connectionOwnershipKey(provider, credentials))) return refreshFn();
  const key = getRefreshLockKey(provider, credentials, proxyOptions);
  const existing = refreshLocks.get(key);
  if (existing && existing.expiresAt > Date.now()) return existing.promise;
  if (existing) deleteRefreshLock(key, existing);

  makeRoomForRefreshLock();
  const entry = { promise: null, expiresAt: Date.now() + MEMORY_CONFIG.refreshDedupInFlightTtlMs, timer: null };

  const pending = Promise.resolve().
  then(refreshFn).
  finally(() => {
    deleteRefreshLock(key, entry);
  });

  entry.promise = pending;
  refreshLocks.set(key, entry);
  entry.timer = setTimeout(() => {
    deleteRefreshLock(key, entry);
  }, MEMORY_CONFIG.refreshDedupInFlightTtlMs);
  entry.timer.unref?.();
  return pending;
}

export function __getCredentialRefreshLockSnapshotForTesting() {
  return {
    keys: [...refreshLocks.keys()],
    size: refreshLocks.size,
    maxSize: MEMORY_CONFIG.refreshDedupMaxSize,
    ttlMs: MEMORY_CONFIG.refreshDedupInFlightTtlMs
  };
}

export function __clearCredentialRefreshLocksForTesting() {
  for (const [key, entry] of refreshLocks) deleteRefreshLock(key, entry);
}

/**
 * Refresh and merge provider credentials without changing the request's egress
 * route. The optional trailing proxy context is used by reactive 401/403 paths;
 * proactive paths reconstruct it from the selected connection credentials.
 *
 * `options` is the core callback seam documented on `refreshRuntimeCallback` in
 * ./tokenRefresh/providers.js: `options.runtime` carries the app-owned callbacks
 * (Antigravity lease exchange, Codex refresh claim, xAI token exchange). This
 * module stays app-free, so it only forwards the caller's object unchanged
 * through the existing lock and serialization callback into
 * `refreshTokenByProvider` — lock keys, ordering, dedup, proxy resolution and
 * normalization are untouched. A caller that passes no options keeps the
 * previous fail-closed behaviour: no callback is reachable, so no unfenced
 * exchange runs.
 *
 * @param {string} provider
 * @param {object} credentials
 * @param {object|null} log
 * @param {object|null} [proxyOptions] Request-local egress context.
 * @param {object} [options] Core caller options; `options.runtime` supplies the app callbacks.
 * @returns {Promise<object|null>} Merged credentials, or the raw refresh failure.
 */
export async function refreshProviderCredentials(provider, credentials, log, proxyOptions = null, options = {}) {
  if (!credentials) return null;
  const effectiveProxyOptions = resolveCredentialProxyOptions(credentials, proxyOptions);

  return withCredentialRefreshLock(provider, credentials, async () => {
    // Serialize the network refresh across every connection in the same
    // rotation group (e.g. Codex + openai share one Auth0 client_id; all Claude
    // accounts share the anthropic-oauth family). Two sibling accounts must
    // never POST to /oauth/token concurrently, or Auth0/Anthropic refresh_token
    // family revocation bricks the losers. Neither the connection flight above
    // nor the per-identity lock can see cross-account collisions; non-rotating
    // providers pass straight through serializeRefresh with no locking.
    const refreshed = await serializeRefresh(provider, () =>
    refreshTokenByProvider(
      provider,
      credentials,
      log,
      effectiveProxyOptions,
      options
    )
    );
    return mergeRefreshedCredentials(provider, credentials, refreshed);
  }, effectiveProxyOptions);
}
