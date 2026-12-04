/**
 * Model fallback state and per-credential health for provider connections.
 *
 * Concern boundary: the runtime health ledger written after each upstream
 * outcome (model locks, attempt watermarks, per-key credential health, web
 * search/fetch errors). It never changes credentials or `updatedAt`, so it can
 * never invalidate OAuth compare-and-swap keys or quota fetch dedupe.
 *
 * Invariants:
 * - Each write runs in one synchronous transaction that takes the writer lock
 *   before reading the row.
 * - Model-lock chronology: an event stamped at or before the scope's stored
 *   watermark loses (equal stamps lose for the connection scope); concurrent
 *   failures merge by max expiry, so a cooldown is never shortened. A late
 *   upstream reset may only extend an active lock.
 * - Durable reauth is never demoted by a failure and never cleared by success.
 * - A credential fingerprint that no longer matches the row is a no-op.
 */
import { getAdapter } from "../../driver.js";
import { activeModelUpstreamError, modelUpstreamUpdate } from "@/shared/utils/modelLockUpstream.js";
import { ACCOUNT_ERROR_MESSAGE_MAX_CHARS } from "open-sse/config/runtimeConfig.js";
import { resolveFallbackModelScope } from "open-sse/services/fallbackScope.js";
import { isQuotaLockoutActive } from "open-sse/services/accountFallback.js";
import { QUOTA_MAX_CLOCK_SKEW_MS } from "@/shared/constants/quota";
import { isNumber, isObject, isString } from "../../../../shared/utils/typeChecks.js";
import {
  connectionCredentialKeyIds,
  connectionHasCredential,
  connectionHasMultipleCredentials,
  credentialKeyId
} from "../../../../shared/utils/credentialFingerprint.js";
import { acquireConnectionWriteLock, readConnectionInTx, upsert } from "./storage.js";
import { MODEL_LOCK_PREFIX, isDurableReauthPinned } from "./health.js";

const MODEL_STATE_VERSION_PREFIX = "modelStateObserved_";

function boundedModelScope(provider, model, options) {
  return resolveFallbackModelScope(provider, model, options) || "__all";
}

function eventTimestamp(value, now = Date.now()) {
  const parsed = isNumber(value) ? value : Date.parse(value || "");
  const clock = Number(now);
  if (
  !Number.isSafeInteger(parsed) ||
  parsed <= 0 ||
  !Number.isFinite(clock) ||
  parsed > clock + QUOTA_MAX_CLOCK_SKEW_MS)
  throw new TypeError("Provider fallback event timestamp is invalid");
  return parsed;
}

function activeTimestamp(value, now) {
  const parsed = Date.parse(value || "");
  return Number.isFinite(parsed) && parsed > now ? parsed : null;
}

/**
 * Per-key health for multi-key connections (#20993). Applies one key's verdict
 * to the map read inside the write transaction, so concurrent outcomes for
 * different keys both survive. Entries for keys no longer stored are pruned.
 * A failure stamped in the same millisecond as a stored verdict wins; a
 * success needs a strictly newer stamp.
 */
function credentialHealthDelta(existing, fingerprint, { healthy, eventMs, status = null }) {
  const keyId = credentialKeyId(fingerprint);
  if (!keyId || !connectionHasMultipleCredentials(existing)) return null;
  const live = connectionCredentialKeyIds(existing);
  const current = isObject(existing.credentialHealth) ? existing.credentialHealth : {};
  const pruned = Object.fromEntries(Object.entries(current).filter(([id]) => live.has(id)));
  const previousAt = Date.parse(pruned[keyId]?.observedAt || "") || 0;
  if (healthy ? eventMs <= previousAt : eventMs < previousAt) return null;
  const observedAt = new Date(eventMs).toISOString();
  return {
    ...pruned,
    [keyId]: healthy ?
      { status: "healthy", observedAt } :
      { status: "unavailable", observedAt, statusCode: Number(status) || null }
  };
}

/**
 * Atomically extend one legacy model lock. The attempt-start watermark fences
 * late completions and the max-expiry merge prevents concurrent 429s from
 * shortening an already accepted cooldown.
 */
/**
 * A late failure that carries a longer upstream reset moves an active lock out. It never
 * shortens a lock or recreates a cleared one, and leaves the newer backoff and error fields.
 */
function extendedModelLock(connection, scope, proposedExpiry, now) {
  const lockKey = `${MODEL_LOCK_PREFIX}${scope}`;
  const storedExpiry = Date.parse(connection[lockKey] || "") || 0;
  if (storedExpiry <= now || proposedExpiry <= storedExpiry) return null;
  const lockUntil = new Date(proposedExpiry).toISOString();
  const record = activeModelUpstreamError(connection, [scope], now);
  return {
    [lockKey]: lockUntil,
    ...(record ? modelUpstreamUpdate(scope, { ...record, lockUntil }) : null)
  };
}

export async function recordProviderConnectionFallbackState(id, {
  model = null,
  status,
  reasonCode = "provider_error",
  reason = null,
  cooldownMs,
  backoffLevel = 0,
  observedAt,
  credentialFingerprint = null,
  webFetch = false,
  webSearch = false,
  videoPoll = false,
  upstreamReset = false
} = {}, { signal = null, now = Date.now() } = {}) {
  const eventMs = eventTimestamp(observedAt, now);
  if (!Number.isSafeInteger(cooldownMs) || cooldownMs < 0 || cooldownMs > 7 * 24 * 60 * 60 * 1000) {
    throw new TypeError("Provider fallback cooldown is invalid");
  }
  const safeReasons = {
    rate_limited: "Rate limited",
    authentication_error: "Authentication failed",
    provider_error: "Provider unavailable",
    network_error: "Provider network error"
  };
  // Caller-supplied diagnostics must already be secret-safe; this persistence
  // boundary accepts only the bounded single-line shape produced by
  // describeProviderError and otherwise falls back to the fixed reason code.
  const validatedReason = isString(reason) && reason.trim() === reason && reason.length > 0 && reason.length <= ACCOUNT_ERROR_MESSAGE_MAX_CHARS && !/[\r\n]/.test(reason) ? reason : null;
  const storedReason = reasonCode === "rate_limited" ? safeReasons.rate_limited : validatedReason || safeReasons[reasonCode] || safeReasons.provider_error;
  const db = await getAdapter();
  let result = null;
  db.transaction(() => {
    if (signal?.aborted) throw new DOMException("Provider fallback update aborted", "AbortError");
    acquireConnectionWriteLock(db, "Provider fallback update requires an initialized schema");
    const existing = readConnectionInTx(db, id);
    if (!existing) return;
    if (!connectionHasCredential(existing, credentialFingerprint)) {
      result = { applied: false, connection: existing };
      return;
    }
    // Auth may have read this account before a concurrent terminal failure.
    // Recheck under the write transaction: ordinary cooldowns cannot demote
    // durable reauth or erase the marker that guards later success clearing.
    if (isDurableReauthPinned(existing)) {
      result = { applied: false, connection: existing };
      return;
    }
    const scope = boundedModelScope(existing.provider, model, { webFetch, webSearch, videoPoll });
    const lockKey = `${MODEL_LOCK_PREFIX}${scope}`;
    const versionKey = `${MODEL_STATE_VERSION_PREFIX}${scope}`;
    const storedVersion = Date.parse(existing[versionKey] || "") || 0;
    const credentialHealth = credentialHealthDelta(existing, credentialFingerprint, { healthy: false, eventMs, status });
    // Connection scope keeps the R-02 contract (equal stamps lose); the
    // per-key verdict above lets a same-millisecond failure win.
    if (eventMs <= storedVersion) {
      const extended = upstreamReset &&
      extendedModelLock(existing, scope, eventMs + cooldownMs, now);
      if (extended) {
        const grown = { ...existing, ...extended, updatedAt: existing.updatedAt };
        if (credentialHealth) grown.credentialHealth = credentialHealth;
        upsert(db, grown);
        result = { applied: true, extended: true, connection: grown };
        return;
      }
      if (credentialHealth) {
        const keyOnly = { ...existing, credentialHealth, updatedAt: existing.updatedAt };
        upsert(db, keyOnly);
        result = { applied: false, keyHealthApplied: true, connection: keyOnly };
        return;
      }
      result = { applied: false, connection: existing };
      return;
    }
    const proposedExpiry = eventMs + cooldownMs;
    const storedExpiry = Date.parse(existing[lockKey] || "") || 0;
    const expiry = Math.max(proposedExpiry, storedExpiry);
    const merged = {
      ...existing,
      [lockKey]: new Date(expiry).toISOString(),
      [versionKey]: new Date(eventMs).toISOString(),
      // Runtime health is not a credential revision. Keeping updatedAt stable
      // prevents successful/failing traffic from invalidating quota fetch
      // dedupe and OAuth compare-and-swap keys.
      updatedAt: existing.updatedAt
    };
    if (credentialHealth) merged.credentialHealth = credentialHealth;
    if (webSearch && scope.startsWith("websearch:")) {
      merged[`modelError_${scope}`] = Number(status) || 503;
    }
    if (!webFetch && !webSearch) {
      Object.assign(merged, modelUpstreamUpdate(scope, { status, message: storedReason, lockUntil: merged[lockKey] }));
      merged.testStatus = "unavailable";
      merged.lastError = storedReason;
      merged.errorCode = Number(status) || null;
      merged.lastErrorAt = new Date(eventMs).toISOString();
      merged.backoffLevel = Math.max(Number(existing.backoffLevel) || 0, Number(backoffLevel) || 0);
    }
    upsert(db, merged);
    result = { applied: true, connection: merged };
  });
  return result;
}

/**
 * Clear compatible legacy health state after a fully completed request. A
 * newer attempt watermark always wins, so a late old success cannot erase a
 * newer 429/auth failure.
 */
export async function clearProviderConnectionFallbackState(id, {
  model = null,
  observedAt,
  credentialFingerprint = null,
  webFetch = false,
  webSearch = false
} = {}, { signal = null, now = Date.now() } = {}) {
  const eventMs = eventTimestamp(observedAt, now);
  const db = await getAdapter();
  let result = null;
  db.transaction(() => {
    if (signal?.aborted) throw new DOMException("Provider fallback clear aborted", "AbortError");
    acquireConnectionWriteLock(db, "Provider fallback clear requires an initialized schema");
    const existing = readConnectionInTx(db, id);
    if (!existing) return;
    if (!connectionHasCredential(existing, credentialFingerprint)) {
      result = { applied: false, connection: existing };
      return;
    }
    const scope = boundedModelScope(existing.provider, model, { webFetch, webSearch });
    const relevantScopes = webFetch || webSearch || scope === "__all" ? [scope] : [scope, "__all"];
    const primaryVersion = Date.parse(existing[`${MODEL_STATE_VERSION_PREFIX}${scope}`] || "") || 0;
    const credentialHealth = credentialHealthDelta(existing, credentialFingerprint, { healthy: true, eventMs });
    const rejectKeepingKeyHealth = () => {
      if (!credentialHealth) {
        result = { applied: false, connection: existing };
        return;
      }
      const keyOnly = { ...existing, credentialHealth, updatedAt: existing.updatedAt };
      upsert(db, keyOnly);
      result = { applied: false, keyHealthApplied: true, connection: keyOnly };
    };
    // A success stamped in the same millisecond as a failure never clears it.
    if (eventMs <= primaryVersion) return rejectKeepingKeyHealth();
    const scopes = relevantScopes;
    const acceptedScopes = scopes.filter((candidate) => {
      const version = Date.parse(existing[`${MODEL_STATE_VERSION_PREFIX}${candidate}`] || "") || 0;
      return eventMs > version;
    });
    if (acceptedScopes.length === 0) return rejectKeepingKeyHealth();

    const merged = { ...existing };
    if (credentialHealth) merged.credentialHealth = credentialHealth;
    for (const candidate of acceptedScopes) {
      merged[`${MODEL_LOCK_PREFIX}${candidate}`] = null;
      merged[`${MODEL_STATE_VERSION_PREFIX}${candidate}`] = new Date(eventMs).toISOString();
    }
    if (webSearch && scope.startsWith("websearch:") && acceptedScopes.includes(scope)) {
      merged[`modelError_${scope}`] = null;
    }
    if (!webFetch && !webSearch) {
      for (const [key, value] of Object.entries(existing)) {
        if (!key.startsWith(MODEL_LOCK_PREFIX) || key.startsWith(`${MODEL_LOCK_PREFIX}webfetch:`) || key.startsWith(`${MODEL_LOCK_PREFIX}websearch:`) || acceptedScopes.some((candidate) => key === `${MODEL_LOCK_PREFIX}${candidate}`)) continue;
        if (Date.parse(value || "") <= eventMs) merged[key] = null;
      }
      // Request success clears an expired quota lockout, never an active or indefinite one.
      if (existing.quotaLockout?.status && !isQuotaLockoutActive(existing, eventMs)) {
        merged.quotaLockout = null;
      }
    }
    const activeLocks = Object.entries(merged).some(
      ([key, value]) => key.startsWith(MODEL_LOCK_PREFIX) &&
      !key.startsWith(`${MODEL_LOCK_PREFIX}webfetch:`) &&
      !key.startsWith(`${MODEL_LOCK_PREFIX}websearch:`) &&
      activeTimestamp(value, eventMs)
    );
    const activeQuotaLockout = isQuotaLockoutActive(merged, eventMs);
    // A durable reauth_required state means the OAuth refresh token is dead and
    // only a fresh OAuth reconnect can revive the account. Ordinary request
    // success must NOT silently clear it back to "active" — otherwise the row
    // looks healthy while every request 401s. Only a successful OAuth
    // replacement (updateProviderConnection with testStatus:"active") clears it.
    if (!webFetch && !webSearch && !isDurableReauthPinned(existing) && !activeLocks && !activeQuotaLockout && (Date.parse(existing.lastErrorAt || "") || 0) <= eventMs) {
      Object.assign(merged, {
        testStatus: "active",
        lastError: null,
        lastErrorAt: null,
        errorCode: null,
        backoffLevel: 0
      });
    }
    merged.updatedAt = existing.updatedAt;
    upsert(db, merged);
    result = { applied: true, connection: merged };
  });
  return result;
}
