/**
 * Shared credential-refresh preparation and persistence policy for the app.
 *
 * Both refresh callers — the request/proactive path in
 * `src/shared/services/providerCredentials.js` and the legacy direct writer in
 * `src/sse/services/tokenRefresh.js` — validate refresh secrets and times and
 * commit through the repository's `updateProviderConnection` under a
 * compare-and-swap guard. This module owns the surface they genuinely share:
 * the limits, the secret and time predicates, the durable reauth marker, and
 * the guarded commit primitive.
 *
 * ## Profile boundary — intentionally NOT unified
 *
 * The two callers keep deliberately different acceptance profiles and this
 * module must never flatten them into one:
 *
 * - **Whole-result rejection** (`providerCredentials.js`). A refresh result is
 *   validated field by field and *one* malformed field rejects the entire
 *   result before request or proactive dispatch and before any write, so a
 *   partly unusable provider payload never leaves a half-rotated row behind.
 * - **Partial field filtering** (`tokenRefresh.js`). `updateProviderCredentials`
 *   drops only the malformed fields and still persists the valid ones beside
 *   them, because a rotated refresh token must survive even when the provider
 *   also returned an unusable expiry.
 *
 * Time handling is per profile for the same reason: the request path accepts
 * only its own strict canonical form, while the direct writer keeps the app's
 * `toIsoTime` normalisation and Copilot's Unix-seconds expiry representation
 * with its own ten-year ceiling. Callers therefore compose the shared
 * predicates below with their own field rules rather than delegating a whole
 * result to this module.
 *
 * @module src/shared/services/credentialRefreshPersistence
 */
import { updateProviderConnection } from "@/lib/localDb";
import { isFunction, isNumber, isString } from "../utils/typeChecks.js";

/** Largest refresh secret the app will store or send back in a header. */
export const MAX_REFRESH_SECRET_LENGTH = 64 * 1024;
/** Longest accepted credential lifetime, relative or absolute. */
export const MAX_REFRESH_LIFETIME_MS = 366 * 24 * 60 * 60 * 1000;
/** Tolerance for a provider clock that runs ahead of ours. */
export const MAX_REFRESH_CLOCK_SKEW_MS = 5 * 60 * 1000;

/**
 * A field the provider omitted, nulled or blanked: there is nothing to store
 * and nothing to reject.
 *
 * @param {unknown} value
 * @returns {boolean}
 */
export function isAbsentRefreshValue(value) {
  return value === null || value === undefined || value === "";
}

/**
 * A refresh secret that is safe to store and to send back in a header: a
 * non-blank string within the size ceiling and free of control characters.
 *
 * @param {unknown} value
 * @returns {boolean}
 */
export function isStorableRefreshSecret(value) {
  return isString(value) && value.trim() !== "" &&
    value.length <= MAX_REFRESH_SECRET_LENGTH && !/[\u0000-\u001f\u007f]/.test(value);
}

/**
 * An absent field, or a present one that is storable.
 *
 * @param {unknown} value
 * @returns {boolean}
 */
export function isOptionalRefreshSecret(value) {
  return isAbsentRefreshValue(value) || isStorableRefreshSecret(value);
}

/**
 * Relative lifetime in whole seconds, or null when unusable.
 *
 * Numeric text is accepted only in the bounded digit form both callers have
 * always accepted, so an exponent, a decimal or a leading zero stays unusable.
 *
 * @param {unknown} value
 * @returns {number|null}
 */
export function positiveRefreshLifetimeSeconds(value) {
  const seconds = isString(value) && /^[1-9]\d{0,9}$/.test(value) ? Number(value) : value;
  return isNumber(seconds) && Number.isSafeInteger(seconds) && seconds > 0 ? seconds : null;
}

/**
 * Whether a canonical ISO instant lies no further ahead than `nowMs +
 * maxAheadMs`. Callers pass a value they already canonicalised, so a null or
 * unparsable instant is never within the window.
 *
 * @param {string|null} iso
 * @param {number} nowMs
 * @param {number} maxAheadMs
 * @returns {boolean}
 */
export function isRefreshTimeWithin(iso, nowMs, maxAheadMs) {
  return iso !== null && Date.parse(iso) <= nowMs + maxAheadMs;
}

/**
 * Wall clock that never yields a negative or non-finite instant, so a stubbed
 * clock cannot produce an invalid `lastErrorAt`/`updatedAt` stamp.
 *
 * @param {Function} now
 * @returns {number}
 */
export function safeRefreshClock(now) {
  const value = Number(now());
  return Number.isFinite(value) && value >= 0 ? value : Date.now();
}

/**
 * The signal both callers surface once the stored refresh token is genuinely
 * dead and no concurrent winner rotated it.
 *
 * @returns {Error}
 */
export function providerReauthorizationError() {
  const error = new Error("Failed to refresh credentials. Please re-authorize the connection.");
  error.code = "PROVIDER_REAUTH_REQUIRED";
  return error;
}

/**
 * The signal both callers surface when the connection row is gone mid-refresh.
 *
 * @returns {Error}
 */
export function providerConnectionNotFoundError() {
  const error = new Error("Provider connection no longer exists");
  error.code = "PROVIDER_CONNECTION_NOT_FOUND";
  return error;
}

/**
 * Pin a durable `reauth_required` state for a connection whose refresh token is
 * genuinely dead.
 *
 * The row keeps its (now-dead) tokens and stays active: only the status, the
 * message and the `REAUTH` sentinel are written, under the same compare-and-swap
 * fingerprint the refresh presented, so a concurrent winner that already rotated
 * is left untouched. `errorCode: "REAUTH"` is the sentinel the fallback-state
 * clear guards honour, so ordinary request success cannot silently flip the row
 * back to "active".
 *
 * Best effort by contract: a persistence failure must never mask the reauth
 * signal, so errors are handed to `onPersistError` instead of thrown.
 *
 * @param {string} connectionId
 * @param {object} expectedRefreshContext CAS fingerprint of the credentials tried.
 * @param {object} [options]
 * @param {Function} [options.updateProviderConnectionImpl]
 * @param {Function} [options.now]
 * @param {Function} [options.onPersistError] Receives the persistence error.
 * @returns {Promise<boolean>} true when the marker was written.
 */
export async function persistReauthRequiredState(connectionId, expectedRefreshContext, {
  updateProviderConnectionImpl = updateProviderConnection,
  now = Date.now,
  onPersistError = null
} = {}) {
  try {
    await updateProviderConnectionImpl(
      connectionId,
      {
        testStatus: "reauth_required",
        lastError: "OAuth session expired. Reconnect this account.",
        errorCode: "REAUTH",
        lastErrorAt: new Date(safeRefreshClock(now)).toISOString()
      },
      { expectedRefreshContext }
    );
    return true;
  } catch (error) {
    // Best-effort: a persistence failure must not mask the reauth signal.
    if (isFunction(onPersistError)) onPersistError(error);
    return false;
  }
}

/**
 * Compose the stored-row guard for one credential write.
 *
 * Precedence, preserved from the callers that shared this logic:
 *
 * 1. `expectedRefreshContext` — the full CAS fingerprint, used on its own.
 * 2. otherwise `presentedRefreshToken` — a token-level comparison, because
 *    request credentials do not mirror the stored row. A rotated refresh token
 *    additionally pins `lastRefreshAt`; an unrotated one additionally pins the
 *    access token, so a stale refresh never overwrites a newer one.
 * 3. `shouldCommitConnection` — an exchange-specific stored-row snapshot, ANDed
 *    with whichever guard the rules above produced, under the same lock.
 * 4. `refreshRotation` — marks the patch as carrying rotated tokens so the
 *    repository compares Codex identity claims against the stored row under its
 *    write lock. The request path leaves this off because its CAS fingerprint
 *    already implies it.
 *
 * @param {object} updates Patch about to be written; read for `refreshToken`.
 * @param {object} [options]
 * @param {object} [options.expectedRefreshContext]
 * @param {string} [options.presentedRefreshToken] Refresh token sent to the provider.
 * @param {string} [options.presentedAccessToken] Access token held when the refresh began.
 * @param {string} [options.presentedLastRefreshAt] Stored lastRefreshAt when the refresh began.
 * @param {Function} [options.shouldCommitConnection] Additional stored-row snapshot guard.
 * @param {boolean} [options.refreshRotation]
 * @returns {object|null} Guard options, or null when the write is unguarded.
 */
export function buildRefreshCommitGuard(updates, {
  expectedRefreshContext = null,
  presentedRefreshToken = null,
  presentedAccessToken = null,
  presentedLastRefreshAt = null,
  shouldCommitConnection = null,
  refreshRotation = false
} = {}) {
  let guard = null;
  if (expectedRefreshContext) {
    guard = { expectedRefreshContext };
  } else if (presentedRefreshToken) {
    const rotated = Boolean(updates.refreshToken) && updates.refreshToken !== presentedRefreshToken;
    guard = {
      shouldCommitConnection: (stored) => rotated ?
        (stored.refreshToken === presentedRefreshToken || stored.refreshToken === updates.refreshToken) &&
        (stored.lastRefreshAt ?? null) === (presentedLastRefreshAt ?? null) :
        stored.refreshToken === presentedRefreshToken &&
        (!presentedAccessToken || !stored.accessToken || stored.accessToken === presentedAccessToken)
    };
  }
  // Apply exchange-specific snapshots under the same lock as the OAuth guard.
  if (shouldCommitConnection) {
    const oauthGuard = guard?.shouldCommitConnection;
    guard = { ...guard, shouldCommitConnection: (stored) =>
      (!oauthGuard || oauthGuard(stored)) && shouldCommitConnection(stored) };
  }
  // The repo compares rotated identity claims with the stored row under its write lock.
  if (refreshRotation) guard = { ...guard, refreshRotation: true };
  return guard;
}

/**
 * Commit one credential patch through the repository's guarded writer.
 *
 * A guarded write asks the repository for a commit result, so a refused
 * compare-and-swap can be told apart from a write that landed; an unguarded
 * write keeps the plain row contract and receives no third argument. The raw
 * repository result is returned so each caller keeps its own reading of a
 * refused or missing row.
 *
 * @param {string} connectionId
 * @param {object} updates
 * @param {object} [guardOptions] See {@link buildRefreshCommitGuard}.
 * @param {object} [options]
 * @param {Function} [options.updateProviderConnectionImpl]
 * @returns {Promise<{guarded: boolean, result: unknown}>}
 */
export async function commitCredentialRefresh(connectionId, updates, guardOptions = {}, {
  updateProviderConnectionImpl = updateProviderConnection
} = {}) {
  const guard = buildRefreshCommitGuard(updates, guardOptions);
  const result = guard ?
    await updateProviderConnectionImpl(connectionId, updates, { ...guard, returnCommitResult: true }) :
    await updateProviderConnectionImpl(connectionId, updates);
  return { guarded: guard !== null, result };
}
