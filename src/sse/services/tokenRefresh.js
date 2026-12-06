// Re-export from open-sse with local logger
import { isDeepStrictEqual } from "node:util";
import * as log from "../utils/logger.js";
import { getProviderConnectionById } from "../../lib/localDb.js";
import { isNumber, isObject, isString } from "../../shared/utils/typeChecks.js";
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
import { observeRefreshLane } from "open-sse/services/refreshSerializer.js";
import { claimRefreshFlight, refreshFlightIdentity } from "open-sse/services/refreshCoordinator.js";
import { hasCodexIdentityClaims } from "open-sse/services/usage/codexCredentialBinding.js";
import { providerRefreshContext } from "../../shared/utils/providerCredentialContext.js";
import { resolveConnectionProxyConfig } from "../../lib/network/connectionProxy.js";
import {
  MAX_REFRESH_LIFETIME_MS,
  MAX_REFRESH_CLOCK_SKEW_MS,
  commitCredentialRefresh,
  isAbsentRefreshValue,
  isOptionalRefreshSecret,
  isRefreshTimeWithin,
  isStorableRefreshSecret,
  persistReauthRequiredState,
  positiveRefreshLifetimeSeconds,
  providerReauthorizationError,
  providerConnectionNotFoundError } from
"../../shared/services/credentialRefreshPersistence.js";

export const TOKEN_EXPIRY_BUFFER_MS = BUFFER_MS;

// ─── App refresh runtime (core callback boundary) ─────────────────────────────
// open-sse refresh code never imports app persistence or app OAuth services.
// This adapter owns them and is injected as `options.runtime`; each module is
// loaded lazily on first use so importing this file stays side-effect free.
//
// The frozen binding is exported so every app caller of the core refresh
// entrypoints — the proactive path below, and the provider-test validation in
// src/app/api/providers/[id]/test/testUtils.js — passes the same authoritative
// `runtimeOptions` object instead of reaching core with no callbacks at all.
let xaiServiceSingleton = null;
export const refreshRuntime = Object.freeze({
  // Transactional lease protocol: claim, dispatch once, commit or fence.
  async exchangeAntigravityRefresh(args) {
    const { exchangeAntigravityRefresh } = await import("../../lib/antigravity/refreshProtocol.js");
    return exchangeAntigravityRefresh(args);
  },
  // Durable claim recorded before a persisted Codex grant is spent.
  async claimCodexRefreshAttempt(connectionId, refreshToken, fingerprint) {
    const { claimCodexRefreshAttempt } = await import("../../lib/db/repos/connectionsRepo.js");
    return claimCodexRefreshAttempt(connectionId, refreshToken, fingerprint);
  },
  // Returns the raw XaiService token fields unchanged; core maps them.
  async refreshXaiAccessToken(refreshToken, proxyOptions) {
    if (!xaiServiceSingleton) {
      const { XaiService } = await import("../../lib/oauth/services/xai.js");
      xaiServiceSingleton = new XaiService();
    }
    return xaiServiceSingleton.refreshAccessToken(refreshToken, proxyOptions);
  }
});
export const runtimeOptions = Object.freeze({ runtime: refreshRuntime });

// ─── Token-refresh operations ───────────────────────────────────────────────
//
// This module is the app's single token-refresh boundary: one implementation
// per operation, and every historical name for an operation is exported as
// the same function object. A handler therefore cannot end up on a second,
// subtly different refresh path by habit (durindoor#2313).
//
//   refreshCredentials  exchange the stored refresh token at the provider.
//                       `refreshTokenByProvider` is the canonical name;
//                       `getAccessToken` is the historical alias of it.
//   refreshAndLock     exchange the refresh token under the rotation lock and
//                       merge the result into the sending credential set.
//                       `refreshProviderCredentials`.
//   refreshAndPersist  exchange, then persist through the guarded writer.
//                       `checkAndRefreshToken`.
//   persistCredentials  persist an already-refreshed credential set.
//                       `updateProviderCredentials`.
//
// The provider-scoped re-exports below are the one implementation of each
// provider's own token exchange; they share this module's logger and runtime
// binding, so no provider refresh can forget the app-owned callbacks.

// ─── Re-exports wrapped with local logger ─────────────────────────────────────

export const refreshAccessToken = (provider, refreshToken, credentials, proxyOptions = null) =>
_refreshAccessToken(provider, refreshToken, credentials, log, proxyOptions, runtimeOptions);

export const refreshClaudeOAuthToken = (refreshToken, proxyOptions = null) =>
_refreshClaudeOAuthToken(refreshToken, log, proxyOptions);

export const refreshGoogleToken = (refreshToken, clientId, clientSecret, proxyOptions = null) =>
_refreshGoogleToken(refreshToken, clientId, clientSecret, log, proxyOptions);

export const refreshQwenToken = (refreshToken, proxyOptions = null) =>
_refreshQwenToken(refreshToken, log, proxyOptions);

export const refreshCodexToken = (refreshToken, proxyOptions = null) =>
_refreshCodexToken(refreshToken, log, proxyOptions, null, null, runtimeOptions);

export const refreshIflowToken = (refreshToken, proxyOptions = null) =>
_refreshIflowToken(refreshToken, log, proxyOptions);

export const refreshGitHubToken = (refreshToken, proxyOptions = null) =>
_refreshGitHubToken(refreshToken, log, proxyOptions);

export const refreshCopilotToken = (githubAccessToken, proxyOptions = null) =>
_refreshCopilotToken(githubAccessToken, log, proxyOptions);

export const refreshKiroToken = (refreshToken, providerSpecificData, proxyOptions = null) =>
_refreshKiroToken(refreshToken, providerSpecificData, log, proxyOptions);

// ─── Operation: exchange the stored refresh token at the provider ───────────
//
// The one implementation of the provider exchange at this boundary: the core
// dispatch, driven with this module's local logger and its frozen runtime
// binding.
//
// `refreshTokenByProvider` is the canonical name. `getAccessToken` is the
// historical name for the same operation and is exported as the same function
// object, so both names run the identical code path. The core keeps its own
// `getAccessToken` for the core's own callers; this boundary always
// dispatches by provider, which also serves the providers that publish only a
// registry refresh URL (qoder and friends) instead of refusing them.
export const refreshTokenByProvider = (provider, credentials, proxyOptions = null) =>
_refreshTokenByProvider(provider, credentials, log, proxyOptions, runtimeOptions);

export const getAccessToken = refreshTokenByProvider;

// ─── Operation: exchange the refresh token under the rotation lock ──────────
//
// The canonical managed exchange: the core manager owns the rotation lock,
// the cross-account serializer and the credential merge, so a handler
// triggered exchange and the background scheduler's exchange are the same
// operation. This is the implementation behind the proactive refresh path
// below, so the managed exchange exists exactly once in this module.
export const refreshProviderCredentials = (provider, credentials, proxyOptions = null) =>
_refreshProviderCredentials(provider, credentials, log, proxyOptions, runtimeOptions);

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

// Secret and time limits, the durable reauth marker and the guarded commit
// primitive are shared with the request-path refresh; see
// ../../shared/services/credentialRefreshPersistence.js for the profile
// boundary. This module keeps its own Copilot ceiling because Copilot expiries
// are Unix seconds, not ISO instants.
// ponytail: Copilot expiries are Unix seconds and are stored as seconds; a
// ten-year ceiling rejects millisecond or garbage values without rejecting
// long-lived fixtures. Tighten to MAX_REFRESH_LIFETIME_MS if storage moves to ISO.
const MAX_COPILOT_EXPIRY_AHEAD_MS = 10 * 365 * 24 * 60 * 60 * 1000;

const isRecord = (value) => value !== null && isObject(value) && !Array.isArray(value);

function isRefreshLifetime(value) {
  const seconds = positiveRefreshLifetimeSeconds(value);
  return seconds !== null && seconds * 1000 <= MAX_REFRESH_LIFETIME_MS;
}

function isCopilotExpiry(value, nowMs) {
  return Number.isSafeInteger(value) && value > 0 && value * 1000 <= nowMs + MAX_COPILOT_EXPIRY_AHEAD_MS;
}

function isValidCopilotFields(token, expiresAt, nowMs) {
  return isOptionalRefreshSecret(token) && (isAbsentRefreshValue(expiresAt) || isCopilotExpiry(expiresAt, nowMs));
}

/**
 * Whole-result check applied before a refresh result is reshaped, persisted or
 * returned. One malformed field rejects the result, as in refreshAndUpdateCredentials.
 */
function isValidRefreshResult(result, nowMs = Date.now()) {
  if (!isRecord(result) || !isStorableRefreshSecret(result.accessToken)) return false;
  if (!["refreshToken", "idToken", "apiKey"].every((field) => isOptionalRefreshSecret(result[field]))) return false;
  if (!isAbsentRefreshValue(result.lastRefreshAt) &&
      !isRefreshTimeWithin(toIsoTime(result.lastRefreshAt), nowMs, MAX_REFRESH_CLOCK_SKEW_MS)) return false;
  if (!isAbsentRefreshValue(result.expiresIn) && !isRefreshLifetime(result.expiresIn)) return false;
  if (!isAbsentRefreshValue(result.expiresAt) &&
      !isRefreshTimeWithin(toIsoTime(result.expiresAt), nowMs, MAX_REFRESH_LIFETIME_MS)) return false;
  if (!isValidCopilotFields(result.copilotToken, result.copilotTokenExpiresAt, nowMs)) return false;
  const specific = result.providerSpecificData;
  if (specific === null || specific === undefined) return true;
  return isRecord(specific) && isValidCopilotFields(specific.copilotToken, specific.copilotTokenExpiresAt, nowMs);
}

const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$/;

/**
 * Stored Copilot session expiry in milliseconds, for the renewal check.
 * This path stores Unix seconds; the request path publishes ISO text
 * (providerCredentials.js canonicalTimestamp). Multiplying ISO text by 1000
 * gave NaN, so a near-expiry session was never renewed. Legacy numeric
 * seconds (number or digit text) keep their meaning; an ISO instant is parsed
 * as such. Anything else reads as 0: missing, so the session is renewed.
 */
function copilotSessionExpiryMs(value) {
  let ms = 0;
  if (isNumber(value)) ms = value * 1000;
  else if (isString(value) && /^\d+(?:\.\d+)?$/.test(value.trim())) ms = Number(value.trim()) * 1000;
  else if (isString(value) && ISO_INSTANT.test(value.trim())) ms = Date.parse(value.trim());
  return Number.isFinite(ms) && ms > 0 ? ms : 0;
}

/** A Copilot token exchange result that is safe to store and return. */
function isValidCopilotTokenResult(result) {
  return isRecord(result) && isStorableRefreshSecret(result.token) &&
  (isAbsentRefreshValue(result.expiresAt) || isCopilotExpiry(result.expiresAt, Date.now()));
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
 * This is the intentional counterpart to the request path's whole-result
 * rejection: a provider that already rotated a one-time refresh token must not
 * lose that rotation because it also returned an unusable expiry, so a bad
 * field is filtered out rather than rejecting the write. Guard composition and
 * the write itself go through the shared commit primitive in
 * ../../shared/services/credentialRefreshPersistence.js.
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
    // The cookie write stays isolated: no presented-token guard, no rotation
    // flag and no success log, so it cannot be mistaken for an OAuth rotation.
    if (isString(rotatedApiKey) && rotatedApiKey) {
      if (expectedRefreshContext?.authType !== "cookie" ||
          expectedRefreshContext.id !== connectionId || !expectedRefreshContext.apiKey) return false;
      const { result } = await commitCredentialRefresh(connectionId, { apiKey: rotatedApiKey }, { expectedRefreshContext });
      return result?.applied === true;
    }

    const updates = {};

    for (const field of ["accessToken", "refreshToken", "idToken"]) {
      if (isStorableRefreshSecret(newCredentials[field])) updates[field] = newCredentials[field];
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
    // Shared guard composition: CAS fingerprint, else presented-token comparison,
    // then the exchange-specific snapshot ANDed in, then the Codex identity flag
    // that makes the repo compare rotated identity claims under its write lock.
    const { guarded, result } = await commitCredentialRefresh(connectionId, updates, {
      expectedRefreshContext,
      presentedRefreshToken,
      presentedAccessToken,
      presentedLastRefreshAt,
      shouldCommitConnection,
      refreshRotation: hasCodexIdentityClaims(updates)
    });
    const applied = guarded ? result?.applied === true : !!result;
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

const PROACTIVE_REFRESH_KIND = "proactive";

/**
 * Whether the stored credential epoch or issuer context replaced the one this
 * caller presented while it waited. A forced re-mint ignores access-token-only
 * changes, so it never adopts the access token it meant to replace.
 */
function storedCredentialsSuperseded(stored, presented) {
  const sending = presented._connection ? { ...presented._connection, ...presented } : presented;
  // Forced re-mints still ignore only the access token they deliberately omitted.
  const current = presented.accessToken ? stored : { ...stored, accessToken: sending.accessToken };
  return !isDeepStrictEqual(providerRefreshContext(current), providerRefreshContext(sending));
}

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
  let effectiveProxyOptions = _resolveCredentialProxyOptions(creds, proxyOptions);
  const force = options?.force === true;
  // CAS fingerprint of the credentials we are about to present. Matches the
  // request-path guard in refreshAndUpdateCredentials so a concurrent winner
  // that already rotated is not overwritten with reauth_required.
  let expectedRefreshContext = providerRefreshContext(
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

    // One flight per stored connection, shared with the request path (#2313).
    // Results are never shared: this flight's validation, guarded publication
    // and stored-winner fallback stay its own. A caller that finds another
    // flight on the connection waits for its publication, reloads the row and
    // adopts a newer published credential instead of presenting the same
    // refresh token again; otherwise it refreshes with its own policy.
    const runRefresh = async (onLaneAcquired) => {
      const presentedRefreshToken = creds.refreshToken;
      const presentedAccessToken = creds.accessToken;
      // A forced re-mint omits the access token it is replacing, so its CAS
      // fingerprint would carry accessToken: null and never match the stored
      // row: the Codex rotation write and the reauth_required pin were both
      // refused, losing a rotated refresh token or leaving a dead grant
      // "active". While this flight owns the connection, bind only that slot to
      // the freshly loaded durable row. Every other fingerprint field stays the
      // caller's sending value, so a concurrent winner still fails the CAS
      // closed; the provider request still omits the access token. A row that is
      // gone or no longer this provider's fails closed before any dispatch.
      if (!presentedAccessToken && creds.connectionId && Object.hasOwn(expectedRefreshContext, "accessToken")) {
        const durable = await getProviderConnectionById(creds.connectionId);
        if (!durable || durable.provider !== provider) throw providerConnectionNotFoundError();
        expectedRefreshContext = { ...expectedRefreshContext, accessToken: durable.accessToken ?? null };
      }
      // Observe (never take) the rotation lane that refreshProviderCredentials
      // serializes on, so request callers waiting on this flight arm their
      // deadline from lane acquisition, not from queue entry.
      // `runtimeOptions` is this adapter's authoritative callback binding: the
      // manager forwards it unchanged to core, so the Antigravity lease, Codex
      // claim and xAI exchange callbacks are reachable on the proactive path.
      // The managed exchange is this module's one implementation of it.
      const newCreds = await observeRefreshLane(onLaneAcquired, () =>
      refreshProviderCredentials(provider, creds, effectiveProxyOptions));

      // Background force-refresh used to drop unrecoverable results silently,
      // leaving the row "active" after refresh_token_reused / invalid_grant
      // (durindoor#2280). Pin the same durable reauth_required state the request
      // path writes, then surface the error (the tick swallows it).
      if (isUnrecoverableRefreshError(newCreds)) {
        if (creds.connectionId) {
          // Shared durable marker: same patch, same CAS fingerprint and same
          // best-effort contract as the request path; only the failure report is
          // local, because this path has a logger the request path does not.
          await persistReauthRequiredState(creds.connectionId, expectedRefreshContext, {
            onPersistError: (persistErr) => {
              log.warn("TOKEN_REFRESH", "Failed to pin reauth_required after unrecoverable refresh", {
                connectionId: creds.connectionId,
                error: persistErr?.message ?? String(persistErr)
              });
            }
          });
        }
        throw providerReauthorizationError();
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
        const snapshot = structuredClone(creds._connection || creds);
        const shouldCommitConnection = (stored) => Boolean(stored) &&
          isDeepStrictEqual(providerRefreshContext(stored), providerRefreshContext(snapshot)) &&
          isDeepStrictEqual(stored.providerSpecificData || {}, snapshot.providerSpecificData || {}) &&
          (!snapshot.updatedAt || stored.updatedAt === snapshot.updatedAt);
        const guardedCodex = provider === "codex" && expectedRefreshContext.provider === "codex";
        const applied = newCreds.rotationCommitted === true ? true : await updateProviderCredentials(creds.connectionId, mergedCreds,
          guardedCopilot ? { shouldCommitConnection, presentedRefreshToken, presentedAccessToken, presentedLastRefreshAt: creds.lastRefreshAt } :
          guardedCodex ? { expectedRefreshContext } : { presentedRefreshToken, presentedAccessToken, presentedLastRefreshAt: creds.lastRefreshAt });
        // A rejected write must dispatch the stored winner, including a Copilot snapshot miss.
        if (!applied) return { done: true, creds: storedWinnerCredentials(creds, await getProviderConnectionById(creds.connectionId)) };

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
          if (!committed || !isDeepStrictEqual(providerRefreshContext(committed), providerRefreshContext(expected))) return { done: true, creds };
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
      return { done: false, creds };
    };
    const claim = await claimRefreshFlight(creds.connectionId ? refreshFlightIdentity({
      provider,
      connectionId: creds.connectionId,
      refreshContext: expectedRefreshContext,
      proxyOptions: effectiveProxyOptions
    }) : null, {
      kind: PROACTIVE_REFRESH_KIND,
      start: runRefresh,
      reevaluate: async () => {
        const stored = await getProviderConnectionById(creds.connectionId);
        if (!stored || stored.provider !== provider) throw providerConnectionNotFoundError();
        const superseded = storedCredentialsSuperseded(stored, creds);
        // A wait invalidates the sending snapshot, including saved routing even
        // when no token rotated. Never retry with the pre-wait issuer or route.
        const routeChanged = !isDeepStrictEqual(
          _resolveCredentialProxyOptions(stored), _resolveCredentialProxyOptions(creds));
        const winner = storedWinnerCredentials(creds, stored);
        if (winner._connection) winner._connection = stored;
        if (routeChanged) {
          proxyOptions = await resolveConnectionProxyConfig(stored.providerSpecificData || {});
        }
        effectiveProxyOptions = _resolveCredentialProxyOptions(winner, proxyOptions);
        if (superseded) return { done: false, creds: winner };
        // Preserve a forced re-mint's omitted access token while refreshing all
        // other sending fields and the persistence/session guards from storage.
        if (!creds.accessToken) winner.accessToken = creds.accessToken;
        creds = winner;
        expectedRefreshContext = providerRefreshContext(creds);
        return undefined;
      }
    });
    const outcome = Object.hasOwn(claim, "value") ? claim.value : await claim.flight.operation;
    if (outcome.done) return outcome.creds;
    creds = outcome.creds;
  }

  // ── 2. GitHub Copilot token expiry ────────────────────────────────────────
  if (provider === "github") {
    const copilotToken = creds.providerSpecificData?.copilotToken;
    const copilotExpiresAt = copilotSessionExpiryMs(creds.providerSpecificData?.copilotTokenExpiresAt);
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
