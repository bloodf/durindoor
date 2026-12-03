/**
 * Credential-health lifecycle rules for provider connections.
 *
 * Concern boundary: pure, synchronous merge rules with no database access.
 * CRUD writes (create/patch) and fallback-state writes import these so the
 * health lifecycle is defined once. This module imports no sibling module.
 *
 * Invariants:
 * - Durable reauth (`testStatus: "reauth_required"` or `errorCode: "REAUTH"`)
 *   outranks ordinary cooldowns and survives request success; only an explicit
 *   credential replacement that writes `testStatus: "active"` clears it.
 * - A model lock still in force survives a passed test or token refresh
 *   (upstream #4389); a replaced credential clears every lock. A lock value in
 *   the patch itself always wins.
 * - Re-enabling a row never shortens a cooldown and keeps unresolved sign-in
 *   failures.
 */
import { mergeProviderConnection } from "../../helpers/mergeProviderMetadata.js";
import { isQuotaLockoutActive } from "open-sse/services/accountFallback.js";

export const MODEL_LOCK_PREFIX = "modelLock_";

/**
 * Normalize an explicitly successful connection check into a fresh routing
 * lifecycle. Persist caller-supplied soft warnings, but clear stale failures,
 * rate limits and backoff. A model lock still in force survives a passed test or
 * a token refresh (upstream #4389); a replaced credential clears every lock,
 * because the old one's failures say nothing about it. MiMo session token
 * replacement is also a credential replacement. A lock value in the
 * patch itself always wins.
 */
function resetHealthStateOnActivation(existing, patch, replacesCredential) {
  if (patch?.testStatus !== "active") return patch;

  const normalized = {
    ...patch,
    testStatus: "active",
    lastError: Object.hasOwn(patch, "lastError") ? patch.lastError : null,
    lastErrorAt: Object.hasOwn(patch, "lastErrorAt") ? patch.lastErrorAt : null,
    errorCode: null,
    rateLimitedUntil: null,
    backoffLevel: 0,
    // A successful activation is a new, working credential — clear any pending
    // reauthentication flag left by a previously rejected one.
    needsReauth: false,
    reauthReason: null,
    reauthAt: null
  };

  const mimoToken = patch.providerSpecificData?.mimoPassToken;
  const replaced = replacesCredential || Boolean(patch.apiKey) && patch.apiKey !== existing?.apiKey ||
    existing?.provider === "xiaomi-mimo" && Boolean(mimoToken) && mimoToken !== existing.providerSpecificData?.mimoPassToken;
  const now = Date.now();
  for (const [key, expiry] of Object.entries(existing || {})) {
    if (!key.startsWith(MODEL_LOCK_PREFIX)) continue;
    if (replaced) normalized[key] = null;else
    if (!Object.hasOwn(patch, key) && !(new Date(expiry).getTime() > now)) normalized[key] = null;
  }

  return normalized;
}

export function mergeProviderConnectionWithHealthReset(existing, patch, { replacesCredential = false } = {}) {
  const normalized = resetHealthStateOnActivation(existing, patch, replacesCredential);
  const merged = mergeProviderConnection(existing, normalized);
  if (existing.provider === "codex" && merged.providerSpecificData &&
      Object.hasOwn(merged.providerSpecificData, "codexRefreshAttempt")) {
    merged.providerSpecificData = { ...merged.providerSpecificData };
    const attempt = existing.providerSpecificData?.codexRefreshAttempt;
    if (merged.refreshToken === existing.refreshToken && attempt) {
      merged.providerSpecificData.codexRefreshAttempt = attempt;
    } else {
      delete merged.providerSpecificData.codexRefreshAttempt;
    }
  }
  if (normalized?.testStatus === "active") {
    merged.testStatus = "active";
    merged.lastError = normalized.lastError;
    merged.lastErrorAt = normalized.lastErrorAt;
  }
  // A replacement credential starts its own lifecycle; old failures say nothing about it.
  return replacesCredential ? merged : reconcileReenabledConnection(existing, patch, merged);
}

/**
 * Durable reauth outranks ordinary cooldowns. Either marker pins the account
 * until an explicit credential replacement writes testStatus:"active".
 */
export function isDurableReauthPinned(connection) {
  return connection?.testStatus === "reauth_required" || connection?.errorCode === "REAUTH";
}

const AUTH_FAILURE_STATUS_CODES = new Set([401, 403]);
const REENABLE_STATUS_FIELDS = ["testStatus", "lastError", "errorCode", "lastErrorAt"];

/**
 * A sign-in or credential rejection that enabling the row cannot fix. The event
 * an automatic disable recorded (lastErrorAt equal to autoDisabledAt) belongs
 * to the disabled period; a 401/403 recorded at any other time does not.
 */
function hasUnresolvedAuthFailure(connection) {
  if (isDurableReauthPinned(connection) || connection?.needsReauth === true || connection?.testStatus === "expired") return true;
  const disableEvent = Boolean(connection?.autoDisabledAt) && connection.lastErrorAt === connection.autoDisabledAt;
  return !disableEvent && AUTH_FAILURE_STATUS_CODES.has(Number(connection?.errorCode));
}

/** Deadlines that still gate routing: model locks, quota lockout, legacy rate limit. */
function hasActiveConnectionCooldown(connection, now) {
  if (isQuotaLockoutActive(connection, now) || Date.parse(connection?.rateLimitedUntil || "") > now) return true;
  return Object.entries(connection).some(([key, value]) =>
    key.startsWith(MODEL_LOCK_PREFIX) && Date.parse(value || "") > now
  );
}

/**
 * Inactive-to-active transition. Port of CLIProxyAPI 42b13fff
 * reconcileReenabledAuthState (MIT, sdk/cliproxy/auth/conductor_lifecycle.go):
 * clear disabled-era unavailability, keep unresolved sign-in failures, and
 * never shorten a cooldown. A patch that sets testStatus describes the new
 * state itself and is left alone; cooldown deadlines are never touched here.
 */
function reconcileReenabledConnection(existing, patch, merged, now = Date.now()) {
  if (existing?.isActive !== false || patch?.isActive !== true || Object.hasOwn(patch, "testStatus")) return merged;
  if (hasUnresolvedAuthFailure(existing)) {
    const restored = { ...merged };
    for (const field of REENABLE_STATUS_FIELDS) {
      if (!Object.hasOwn(patch, field)) restored[field] = existing[field];
    }
    return restored;
  }
  if (merged.testStatus === "unavailable" && !hasActiveConnectionCooldown(merged, now)) {
    return { ...merged, testStatus: null };
  }
  return merged;
}

// A returning Codex OAuth identity starts the same fresh active lifecycle as
// every successful explicit validation. Null/empty tokens remain protected and
// providerSpecificData remains deep-merged by the shared merge helper.
export function mergeCodexReauthorization(existing, data, now) {
  const merged = mergeProviderConnectionWithHealthReset(existing, {
    ...data,
    isActive: true,
    testStatus: "active"
  }, { replacesCredential: true });
  return { ...merged, updatedAt: now };
}
