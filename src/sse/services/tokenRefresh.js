// Re-export from open-sse with local logger
import { isDeepStrictEqual } from "node:util";
import * as log from "../utils/logger.js";
import { getProviderConnectionById, updateProviderConnection } from "../../lib/localDb.js";
import { isObject, isString } from "../../shared/utils/typeChecks.js";
import {
  getProjectIdForConnection,
  removeConnection } from
"open-sse/services/projectId.js";
import {
  TOKEN_EXPIRY_BUFFER_MS as BUFFER_MS,
  isUnrecoverableRefreshError,
  refreshAccessToken as _refreshAccessToken,
  refreshClaudeOAuthToken as _refreshClaudeOAuthToken,
  refreshGoogleToken as _refreshGoogleToken,
  refreshQwenToken as _refreshQwenToken,
  refreshCodexToken as _refreshCodexToken,
  refreshIflowToken as _refreshIflowToken,
  refreshGitHubToken as _refreshGitHubToken,
  refreshCopilotToken as _refreshCopilotToken,
  getAccessToken as _getAccessToken,
  refreshTokenByProvider as _refreshTokenByProvider,
  refreshKiroToken as _refreshKiroToken,
  getRefreshLeadMs as _getRefreshLeadMs } from
"open-sse/services/tokenRefresh.js";
import {
  expiryFromLifetime,
  toIsoTime,
  refreshProviderCredentials as _refreshProviderCredentials,
  resolveCredentialProxyOptions as _resolveCredentialProxyOptions,
  shouldRefreshCredentials as _shouldRefreshCredentials } from
"open-sse/services/oauthCredentialManager.js";
import { refreshCapabilities } from "open-sse/services/tokenRefresh/capabilities.js";
import { hasCodexIdentityClaims } from "open-sse/services/usage/codexCredentialBinding.js";
import { providerRefreshContext } from "../../shared/utils/providerCredentialContext.js";
import { resolveConnectionProxyConfig } from "../../lib/network/connectionProxy.js";

export const TOKEN_EXPIRY_BUFFER_MS = BUFFER_MS;

// ─── Re-exports wrapped with local logger ─────────────────────────────────────

export const refreshAccessToken = (provider, refreshToken, credentials, proxyOptions = null) =>
_refreshAccessToken(provider, refreshToken, credentials, log, proxyOptions);

export const refreshClaudeOAuthToken = (refreshToken, proxyOptions = null) =>
_refreshClaudeOAuthToken(refreshToken, log, proxyOptions);

export const refreshGoogleToken = (refreshToken, clientId, clientSecret, proxyOptions = null) =>
_refreshGoogleToken(refreshToken, clientId, clientSecret, log, proxyOptions);

export const refreshQwenToken = (refreshToken, proxyOptions = null) =>
_refreshQwenToken(refreshToken, log, proxyOptions);

export const refreshCodexToken = (refreshToken, proxyOptions = null) =>
_refreshCodexToken(refreshToken, log, proxyOptions);

export const refreshIflowToken = (refreshToken, proxyOptions = null) =>
_refreshIflowToken(refreshToken, log, proxyOptions);

export const refreshGitHubToken = (refreshToken, proxyOptions = null) =>
_refreshGitHubToken(refreshToken, log, proxyOptions);

export const refreshCopilotToken = (githubAccessToken, proxyOptions = null) =>
_refreshCopilotToken(githubAccessToken, log, proxyOptions);

export const refreshKiroToken = (refreshToken, providerSpecificData, proxyOptions = null) =>
_refreshKiroToken(refreshToken, providerSpecificData, log, proxyOptions);

export const getAccessToken = (provider, credentials, proxyOptions = null) =>
_getAccessToken(provider, credentials, log, proxyOptions);

export const refreshTokenByProvider = (provider, credentials, proxyOptions = null) =>
_refreshTokenByProvider(provider, credentials, log, proxyOptions);

export const shouldRefreshCredentials = (provider, credentials) =>
_shouldRefreshCredentials(provider, credentials);

// ─── Lifecycle hook ───────────────────────────────────────────────────────────

/**
 * Call this when a connection is fully closed / removed.
 * Aborts any in-flight projectId fetch and evicts its cache entry,
 * preventing the module-level Maps from accumulating stale entries.
 *
 * @param {string} connectionId
 */
export function releaseConnection(connectionId) {
  if (!connectionId) return;
  removeConnection(connectionId);
  log.debug("TOKEN_REFRESH", "Released connection resources", { connectionId });
}

// ─── Internal helpers ─────────────────────────────────────────────────────────

const MAX_REFRESH_SECRET_LENGTH = 64 * 1024;
// Same limits refreshAndUpdateCredentials applies to the request-path refresh.
const MAX_REFRESH_LIFETIME_MS = 366 * 24 * 60 * 60 * 1000;
const MAX_REFRESH_CLOCK_SKEW_MS = 5 * 60 * 1000;
// ponytail: Copilot expiries are Unix seconds and are stored as seconds; a
// ten-year ceiling rejects millisecond or garbage values without rejecting
// long-lived fixtures. Tighten to MAX_REFRESH_LIFETIME_MS if storage moves to ISO.
const MAX_COPILOT_EXPIRY_AHEAD_MS = 10 * 365 * 24 * 60 * 60 * 1000;

/** A refresh secret that is safe to store and to send back in a header. */
function isStorableSecret(value) {
  return isString(value) && value.trim() !== "" &&
  value.length <= MAX_REFRESH_SECRET_LENGTH && !/[\u0000-\u001f\u007f]/.test(value);
}

const isAbsent = (value) => value === null || value === undefined || value === "";
const isOptionalSecret = (value) => isAbsent(value) || isStorableSecret(value);
const isRecord = (value) => value !== null && isObject(value) && !Array.isArray(value);

function isTimeWithin(value, nowMs, maxAheadMs) {
  const iso = toIsoTime(value);
  return iso !== null && Date.parse(iso) <= nowMs + maxAheadMs;
}

function isRefreshLifetime(value) {
  const seconds = isString(value) && /^[1-9]\d{0,9}$/.test(value) ? Number(value) : value;
  return Number.isSafeInteger(seconds) && seconds > 0 && seconds * 1000 <= MAX_REFRESH_LIFETIME_MS;
}

function isCopilotExpiry(value, nowMs) {
  return Number.isSafeInteger(value) && value > 0 && value * 1000 <= nowMs + MAX_COPILOT_EXPIRY_AHEAD_MS;
}

function isValidCopilotFields(token, expiresAt, nowMs) {
  return isOptionalSecret(token) && (isAbsent(expiresAt) || isCopilotExpiry(expiresAt, nowMs));
}

/**
 * Whole-result check applied before a refresh result is reshaped, persisted or
 * returned. One malformed field rejects the result, as in refreshAndUpdateCredentials.
 */
function isValidRefreshResult(result, nowMs = Date.now()) {
  if (!isRecord(result) || !isStorableSecret(result.accessToken)) return false;
  if (!["refreshToken", "idToken", "apiKey"].every((field) => isOptionalSecret(result[field]))) return false;
  if (!isAbsent(result.lastRefreshAt) && !isTimeWithin(result.lastRefreshAt, nowMs, MAX_REFRESH_CLOCK_SKEW_MS)) return false;
  if (!isAbsent(result.expiresIn) && !isRefreshLifetime(result.expiresIn)) return false;
  if (!isAbsent(result.expiresAt) && !isTimeWithin(result.expiresAt, nowMs, MAX_REFRESH_LIFETIME_MS)) return false;
  if (!isValidCopilotFields(result.copilotToken, result.copilotTokenExpiresAt, nowMs)) return false;
  const specific = result.providerSpecificData;
  if (specific === null || specific === undefined) return true;
  return isRecord(specific) && isValidCopilotFields(specific.copilotToken, specific.copilotTokenExpiresAt, nowMs);
}

/** A Copilot token exchange result that is safe to store and return. */
function isValidCopilotTokenResult(result) {
  return isRecord(result) && isStorableSecret(result.token) &&
  (isAbsent(result.expiresAt) || isCopilotExpiry(result.expiresAt, Date.now()));
}

/**
 * Non-blocking: fetch and persist a missing project ID after token refresh.
 * Stored project IDs survive access-token rotation because Google binds them
 * to the account rather than the short-lived access token.
 *
 * @param {string} provider
 * @param {string} connectionId
 * @param {string} accessToken
 * @param {object|null} proxyOptions
 */
function _refreshProjectId(provider, connectionId, accessToken, proxyOptions) {
  if (!refreshCapabilities(provider).googleProjectId || !connectionId || !accessToken) return;

  // Lazy resolution: do not eagerly trigger onboardUser during background token refresh.
  // Eagerly fetching projectId across multiple accounts simultaneously triggers
  // Google Cloud anti-abuse / rate limits. Runtime handlers (e.g. chat handler)
  // lazily call getProjectIdForConnection() on demand.
  // NOTE(fork divergence): unlike upstream we do NOT invalidateProjectId() here —
  // port #3452 retains valid provider project IDs across access-token rotation.
  if (process.env.EAGER_PROJECT_ID_REFRESH === "true") {
    getProjectIdForConnection(connectionId, accessToken, proxyOptions, null, provider).
    then((projectId) => {
      if (!projectId) return;
      updateProviderCredentials(connectionId, { projectId }).catch((err) => {
        log.debug("TOKEN_REFRESH", "Failed to persist refreshed projectId", {
          connectionId,
          error: err?.message ?? err
        });
      });
    }).
    catch((err) => {
      log.debug("TOKEN_REFRESH", "Failed to fetch projectId after token refresh", {
        connectionId,
        error: err?.message ?? err
      });
    });
  }
}

// ─── Local-specific: persist credentials to localDb ──────────────────────────

/**
 * Persist updated credentials for a connection to localDb.
 * Only fields that are present in `newCredentials` are written. Malformed
 * tokens and times are skipped so the valid fields beside them still persist.
 *
 * @param {string} connectionId
 * @param {object} newCredentials
 * @param {object} [options]
 * @param {object} [options.expectedRefreshContext] Sending credentials for guarded rotation
 * @param {string} [options.presentedRefreshToken] Refresh token sent to the provider.
 *   The write is refused when the stored token is neither this one nor its replacement.
 * @param {string} [options.presentedAccessToken] Access token held when the refresh began.
 *   When the refresh token did not rotate, the write is also refused if the stored
 *   access token is no longer this one, so a stale refresh never overwrites a newer one.
 * @param {Function} [options.shouldCommitConnection] Additional stored-row snapshot guard.
 * @returns {Promise<boolean>}
 */
export async function updateProviderCredentials(connectionId, newCredentials, { expectedRefreshContext, presentedRefreshToken, presentedAccessToken, presentedLastRefreshAt, shouldCommitConnection } = {}) {
  const rotatedApiKey = newCredentials?.rotatedApiKey;
  try {
    // Persist only the cookie, and only while the sending session is current.
    if (isString(rotatedApiKey) && rotatedApiKey) {
      if (expectedRefreshContext?.authType !== "cookie" ||
          expectedRefreshContext.id !== connectionId || !expectedRefreshContext.apiKey) return false;
      const result = await updateProviderConnection(connectionId, { apiKey: rotatedApiKey }, {
        expectedRefreshContext,
        returnCommitResult: true
      });
      return result?.applied === true;
    }

    const updates = {};

    for (const field of ["accessToken", "refreshToken", "idToken"]) {
      if (isStorableSecret(newCredentials[field])) updates[field] = newCredentials[field];
    }
    const lastRefreshAt = toIsoTime(newCredentials.lastRefreshAt);
    if (lastRefreshAt) updates.lastRefreshAt = lastRefreshAt;
    const lifetimeExpiresAt = expiryFromLifetime(newCredentials.expiresIn);
    if (lifetimeExpiresAt) {
      updates.expiresAt = lifetimeExpiresAt;
      updates.expiresIn = newCredentials.expiresIn;
    } else {
      const expiresAt = toIsoTime(newCredentials.expiresAt);
      if (expiresAt) {
        updates.expiresAt = expiresAt;
        updates.expiresIn = Math.max(1, Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000));
      }
    }
    if (newCredentials.providerSpecificData) {
      updates.providerSpecificData = {
        ...(newCredentials.existingProviderSpecificData || {}),
        ...newCredentials.providerSpecificData
      };
    }
    if (newCredentials.copilotToken || newCredentials.copilotTokenExpiresAt) {
      updates.providerSpecificData = {
        ...(updates.providerSpecificData || newCredentials.existingProviderSpecificData || {}),
        ...(newCredentials.copilotToken ? { copilotToken: newCredentials.copilotToken } : null),
        ...(newCredentials.copilotTokenExpiresAt ? { copilotTokenExpiresAt: newCredentials.copilotTokenExpiresAt } : null)
      };
    }
    if (newCredentials.projectId) updates.projectId = newCredentials.projectId;
    let guard = null;
    if (expectedRefreshContext) {
      guard = { expectedRefreshContext };
    } else if (presentedRefreshToken) {
      // Compare only the tokens: request credentials do not mirror the stored row.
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
    if (hasCodexIdentityClaims(updates)) guard = { ...guard, refreshRotation: true };
    const result = guard ?
    await updateProviderConnection(connectionId, updates, { ...guard, returnCommitResult: true }) :
    await updateProviderConnection(connectionId, updates);
    const applied = guard ? result?.applied === true : !!result;
    log.info("TOKEN_REFRESH", "Credentials updated in localDb", {
      connectionId,
      success: applied
    });
    return applied;
  } catch (error) {
    const details = { connectionId };
    if (!rotatedApiKey) details.error = error.message;
    log.error("TOKEN_REFRESH", "Error updating credentials in localDb", details);
    return false;
  }
}

// ─── Local-specific: proactive token refresh ─────────────────────────────────

// A rejected refresh must return the stored winner with the same Copilot fields as auth.
function storedWinnerCredentials(creds, stored) {
  return {
    ...creds,
    ...stored,
    copilotToken: stored?.providerSpecificData?.copilotToken,
    copilotTokenExpiresAt: stored?.providerSpecificData?.copilotTokenExpiresAt
  };
}

/**
 * Check whether the provider token (and, for GitHub, the Copilot token) is
 * about to expire and refresh it proactively.
 *
 * @param {string} provider
 * @param {object} credentials
 * @param {object|null} [proxyOptions]
 * @param {{ force?: boolean }} [options] force=true skips the on-request lead
 *   check. The background scheduler passes it because it applies its own,
 *   larger lead; the request path never does.
 * @returns {Promise<object>} updated credentials object
 */
export async function checkAndRefreshToken(provider, credentials, proxyOptions = null, options = {}) {
  let creds = { ...credentials };
  if (!creds.connectionId && creds.id) {
    creds.connectionId = creds.id;
  }
  // An enterprise Copilot connection is bound to the proxy route it signed in
  // through. Callers without request proxy options (the background scheduler)
  // resolve the saved pool; an unavailable strict pool resolves to a failed
  // route, which the connection binding refuses rather than refreshing direct.
  if (provider === "ghe-copilot" && !proxyOptions) {
    proxyOptions = await resolveConnectionProxyConfig(creds._connection?.providerSpecificData || creds.providerSpecificData || {});
  }
  const effectiveProxyOptions = _resolveCredentialProxyOptions(creds, proxyOptions);
  const force = options?.force === true;
  // CAS fingerprint of the credentials we are about to present. Matches the
  // request-path guard in refreshAndUpdateCredentials so a concurrent winner
  // that already rotated is not overwritten with reauth_required.
  const expectedRefreshContext = providerRefreshContext(
    provider === "codex" && credentials._connection ? { ...credentials._connection, ...credentials } : credentials
  );

  // ── 1. Regular access-token expiry ────────────────────────────────────────
  if (force || _shouldRefreshCredentials(provider, creds)) {
    const expiresAt = creds.expiresAt ? new Date(creds.expiresAt).getTime() : null;
    const remaining = expiresAt ? expiresAt - Date.now() : null;
    const refreshLead = _getRefreshLeadMs(provider, creds.providerSpecificData);

    log.info("TOKEN_REFRESH", "Refreshing provider credentials proactively", {
      provider,
      expiresIn: remaining === null ? null : Math.round(remaining / 1000),
      refreshLeadMs: refreshLead,
      lastRefreshAt: creds.lastRefreshAt || null
    });

    const presentedRefreshToken = creds.refreshToken;
    const presentedAccessToken = creds.accessToken;
    const newCreds = await _refreshProviderCredentials(provider, creds, log, effectiveProxyOptions);

    // Background force-refresh used to drop unrecoverable results silently,
    // leaving the row "active" after refresh_token_reused / invalid_grant
    // (durindoor#2280). Pin the same durable reauth_required state the request
    // path writes, then surface the error (the tick swallows it).
    if (isUnrecoverableRefreshError(newCreds)) {
      if (creds.connectionId) {
        try {
          await updateProviderConnection(
            creds.connectionId,
            {
              testStatus: "reauth_required",
              lastError: "OAuth session expired. Reconnect this account.",
              errorCode: "REAUTH",
              lastErrorAt: new Date().toISOString()
            },
            { expectedRefreshContext }
          );
        } catch (persistErr) {
          log.warn("TOKEN_REFRESH", "Failed to pin reauth_required after unrecoverable refresh", {
            connectionId: creds.connectionId,
            error: persistErr?.message ?? String(persistErr)
          });
        }
      }
      const err = new Error("Failed to refresh credentials. Please re-authorize the connection.");
      err.code = "PROVIDER_REAUTH_REQUIRED";
      throw err;
    }

    if (newCreds && !isValidRefreshResult(newCreds)) {
      log.warn("TOKEN_REFRESH", "Rejected malformed refresh result", { provider, connectionId: creds.connectionId });
    } else if (newCreds) {
      const mergedCreds = {
        ...newCreds,
        // Persist saved configuration, not proxy values resolved for this request.
        existingProviderSpecificData: creds._connection?.providerSpecificData || creds.providerSpecificData
      };

      // Copilot refresh also carries routing metadata. Compare the durable
      // sending row under the writer lock rather than only the refresh token.
      const guardedCopilot = provider === "github" || provider === "ghe-copilot";
      const snapshot = structuredClone(credentials._connection || credentials);
      const shouldCommitConnection = (stored) => Boolean(stored) &&
        isDeepStrictEqual(providerRefreshContext(stored), providerRefreshContext(snapshot)) &&
        isDeepStrictEqual(stored.providerSpecificData || {}, snapshot.providerSpecificData || {}) &&
        (!snapshot.updatedAt || stored.updatedAt === snapshot.updatedAt);
      const guardedCodex = provider === "codex" && expectedRefreshContext.provider === "codex";
      const applied = newCreds.rotationCommitted === true ? true : await updateProviderCredentials(creds.connectionId, mergedCreds,
        guardedCopilot ? { shouldCommitConnection, presentedRefreshToken, presentedAccessToken, presentedLastRefreshAt: creds.lastRefreshAt } :
        guardedCodex ? { expectedRefreshContext } : { presentedRefreshToken, presentedAccessToken, presentedLastRefreshAt: creds.lastRefreshAt });
      // A rejected write must dispatch the stored winner, including a Copilot snapshot miss.
      if (!applied) return storedWinnerCredentials(creds, await getProviderConnectionById(creds.connectionId));

      creds = {
        ...creds,
        ...newCreds,
        expiresAt: expiryFromLifetime(newCreds.expiresIn) ||
        toIsoTime(newCreds.expiresAt) || creds.expiresAt,
        providerSpecificData: newCreds.providerSpecificData ?
        { ...creds.providerSpecificData, ...newCreds.providerSpecificData } :
        creds.providerSpecificData
      };

      if (guardedCopilot && creds.connectionId) {
        const committed = await getProviderConnectionById(creds.connectionId);
        const expected = { ...snapshot, ...newCreds,
          providerSpecificData: { ...(snapshot.providerSpecificData || {}), ...(newCreds.providerSpecificData || {}) } };
        if (!committed || !isDeepStrictEqual(providerRefreshContext(committed), providerRefreshContext(expected))) return creds;
        // Use the post-commit revision for the secondary session exchange.
        creds._connection = committed;
        creds.updatedAt = committed.updatedAt;
      }

      // Non-blocking: discover only when this connection has no stored project ID.
      if (!creds.projectId && (provider !== "antigravity" && provider !== "agy" ||
          creds.isActive !== false && creds._connection?.isActive !== false)) {
        _refreshProjectId(provider, creds.connectionId, creds.accessToken, effectiveProxyOptions);
      }
    }
  }

  // ── 2. GitHub Copilot token expiry ────────────────────────────────────────
  if (provider === "github") {
    const copilotToken = creds.providerSpecificData?.copilotToken;
    const copilotExpiresAt = creds.providerSpecificData?.copilotTokenExpiresAt ?
    creds.providerSpecificData.copilotTokenExpiresAt * 1000 :
    0;
    const now = Date.now();
    const remaining = copilotExpiresAt - now;

    if (!copilotToken || remaining < TOKEN_EXPIRY_BUFFER_MS) {
      log.info("TOKEN_REFRESH", "Copilot token expiring soon or missing, refreshing proactively", {
        provider,
        expiresIn: copilotToken ? Math.round(remaining / 1000) : "missing"
      });

      // Reconnects and a newer Copilot exchange must both win over this in-flight write.
      const sending = structuredClone({
        ...creds,
        ...creds._connection,
        accessToken: creds.accessToken,
        refreshToken: creds.refreshToken,
        providerSpecificData: creds._connection?.providerSpecificData || creds.providerSpecificData
      });
      const expectedCopilotToken = creds.providerSpecificData?.copilotToken;
      const expectedCopilotExpiry = creds.providerSpecificData?.copilotTokenExpiresAt;
      const shouldCommitConnection = (stored) => Boolean(stored) &&
        isDeepStrictEqual(providerRefreshContext(stored), providerRefreshContext(sending)) &&
        isDeepStrictEqual(stored.providerSpecificData || {}, sending.providerSpecificData || {}) &&
        (!sending.updatedAt || stored.updatedAt === sending.updatedAt) &&
        (stored.providerSpecificData?.copilotToken ?? null) === (expectedCopilotToken ?? null) &&
        (stored.providerSpecificData?.copilotTokenExpiresAt ?? null) === (expectedCopilotExpiry ?? null);
      const copilotTokenResult = await refreshCopilotToken(creds.accessToken, effectiveProxyOptions);
      if (copilotTokenResult && !isValidCopilotTokenResult(copilotTokenResult)) {
        log.warn("TOKEN_REFRESH", "Rejected malformed Copilot token result", { provider, connectionId: creds.connectionId });
      } else if (copilotTokenResult) {
        const updatedSpecific = {
          ...creds.providerSpecificData,
          copilotToken: copilotTokenResult.token,
          copilotTokenExpiresAt: copilotTokenResult.expiresAt
        };

        const applied = await updateProviderCredentials(creds.connectionId, {
          providerSpecificData: {
            ...(creds._connection?.providerSpecificData || creds.providerSpecificData),
            copilotToken: copilotTokenResult.token,
            copilotTokenExpiresAt: copilotTokenResult.expiresAt
          }
        }, { presentedRefreshToken: creds.refreshToken, presentedAccessToken: creds.accessToken,
          presentedLastRefreshAt: creds.lastRefreshAt, shouldCommitConnection });
        if (!applied) return storedWinnerCredentials(creds, await getProviderConnectionById(creds.connectionId));

        creds.providerSpecificData = updatedSpecific;
        creds.copilotToken = copilotTokenResult.token;
      }
    }
  }

  return creds;
}

// ─── Local-specific: combined GitHub + Copilot refresh ───────────────────────

/**
 * Refresh the GitHub OAuth token and immediately exchange it for a fresh
 * Copilot token.
 *
 * @param {object} credentials  – must contain `refreshToken`
 * @returns {Promise<object|null>} merged credentials or the raw GitHub credentials on Copilot failure
 */
export async function refreshGitHubAndCopilotTokens(credentials, proxyOptions = null) {
  const effectiveProxyOptions = _resolveCredentialProxyOptions(credentials, proxyOptions);
  const newGitHubCreds = await refreshGitHubToken(credentials.refreshToken, effectiveProxyOptions);
  if (!newGitHubCreds?.accessToken) return newGitHubCreds;

  const copilotToken = await refreshCopilotToken(newGitHubCreds.accessToken, effectiveProxyOptions);
  if (!isValidCopilotTokenResult(copilotToken)) return newGitHubCreds;

  return {
    ...newGitHubCreds,
    providerSpecificData: {
      copilotToken: copilotToken.token,
      copilotTokenExpiresAt: copilotToken.expiresAt
    }
  };
}
