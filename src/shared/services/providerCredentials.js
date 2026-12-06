import { isDeepStrictEqual } from "node:util";
import { getProviderConnectionById, updateProviderConnection } from "@/lib/localDb";
import { isAntigravityProvider, openAntigravityLease } from "@/lib/antigravity/refreshProtocol";
import { antigravityClientBindingBlocks, antigravityClientBindingError } from "open-sse/services/antigravityClientBinding.js";
import { getExecutor } from "open-sse/executors/index.js";
import { serializeRefresh } from "open-sse/services/refreshSerializer.js";
import { claimRefreshFlight, findJoinableRefreshFlight, refreshFlightIdentity } from "open-sse/services/refreshCoordinator.js";
import { withinConnectionRefreshOwnership } from "open-sse/services/tokenRefresh/dedup.js";
import { resolveCredentialProxyOptions } from "open-sse/services/oauthCredentialManager.js";
import { isUnrecoverableRefreshError } from "open-sse/services/tokenRefresh.js";
import {
  providerRefreshContext,
  providerRefreshContextMatches } from
"@/shared/utils/providerCredentialContext";
import { isBoolean, isFunction, isNumber, isObject, isString } from "../utils/typeChecks.js";
import {
  MAX_REFRESH_LIFETIME_MS,
  MAX_REFRESH_CLOCK_SKEW_MS,
  commitCredentialRefresh,
  isAbsentRefreshValue,
  isRefreshTimeWithin,
  isStorableRefreshSecret,
  persistReauthRequiredState,
  positiveRefreshLifetimeSeconds,
  providerConnectionNotFoundError,
  providerReauthorizationError,
  safeRefreshClock } from
"./credentialRefreshPersistence.js";

const REFRESH_METADATA_FIELDS = new Set([
"baseUrl",
"clientId",
"authKind",
"resourceUrl",
"profileArn",
"region",
"authMethod",
"provider",
"tokenEndpoint",
"scope",
"copilotApiUrl",
"gheSession",
// First Kimi Coding device id for this credential epoch (#2034). A later
// refresh token must not mint a second id. Other metadata stays rejected.
"deviceId"]
);
const REFRESH_LOG_CATEGORIES = new Set(["AUTH", "KIRO", "TOKEN", "TOKEN_REFRESH", "VERTEX"]);
// Secret and time limits, the durable reauth marker and the guarded commit
// primitive are shared with the legacy direct writer; see
// ./credentialRefreshPersistence.js for the profile boundary. This module keeps
// its own metadata allowlist because it rejects a whole provider result.
const MAX_REFRESH_METADATA_LENGTH = 2048;
const DEFAULT_REFRESH_CALLER_TIMEOUT_MS = 15_000;

// Stored-connection flights (join, wait-for-publication, shutdown tracking)
// are owned by open-sse/services/refreshCoordinator.js and shared with the
// proactive checkAndRefreshToken path (#2313).
const REQUEST_REFRESH_KIND = "request";

function assertRefreshActive(signal, shouldCommit) {
  if (signal?.aborted) throw new DOMException("Provider credential refresh aborted", "AbortError");
  if (isFunction(shouldCommit) && !shouldCommit()) {
    const error = new Error("Provider credential refresh superseded");
    error.code = "PROVIDER_CREDENTIAL_REFRESH_SUPERSEDED";
    throw error;
  }
}

function sanitizeRefreshLogValue(value, depth = 0) {
  if (value === null || value === undefined || isNumber(value) || isBoolean(value)) return value;
  if (isString(value) || value instanceof Error) return "[redacted]";
  if (depth >= 3) return "[redacted]";
  if (Array.isArray(value)) return value.slice(0, 20).map((entry) => sanitizeRefreshLogValue(entry, depth + 1));
  if (isObject(value)) {
    const output = {};
    for (const [key, entry] of Object.entries(value).slice(0, 30)) {
      output[key] = /(?:authorization|cookie|credential|password|secret|token|api[_-]?key)/i.test(key) ?
      "[redacted]" :
      sanitizeRefreshLogValue(entry, depth + 1);
    }
    return output;
  }
  return "[redacted]";
}

function createRefreshLogger(log) {
  const output = {};
  for (const level of ["debug", "info", "warn", "error"]) {
    output[level] = (...args) => log?.[level]?.(...args.map((value, index) =>
    index === 0 && isString(value) && REFRESH_LOG_CATEGORIES.has(value) ?
    value :
    sanitizeRefreshLogValue(value)
    ));
  }
  return output;
}

/**
 * Await `operation` under a caller budget.
 *
 * The budget covers the refresh itself, not time spent queued behind sibling
 * connections in a rotation lane (see open-sse/services/refreshSerializer.js).
 * When `startSignal` is supplied the timer arms only once that promise settles
 * — i.e. when the lane is acquired and the network call is about to run.
 * Without it, the third account in a three-account rotation group exhausts its
 * entire budget waiting its turn and reports a timeout having never issued a
 * request.
 */
function callerWait(operation, signal, shouldCommit, timeoutMs, startSignal = null) {
  assertRefreshActive(signal, shouldCommit);
  return new Promise((resolve, reject) => {
    let settled = false;
    let timeoutId = null;
    const finish = (callback, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutId);
      signal?.removeEventListener("abort", onAbort);
      callback(value);
    };
    const onAbort = () => finish(reject, new DOMException("Provider credential refresh aborted", "AbortError"));
    const armTimeout = () => {
      if (settled || timeoutId !== null) return;
      timeoutId = setTimeout(() => {
        const error = new Error("Provider credential refresh timed out");
        error.name = "TimeoutError";
        error.code = "PROVIDER_CREDENTIAL_REFRESH_TIMEOUT";
        finish(reject, error);
      }, timeoutMs);
    };
    if (startSignal) startSignal.then(armTimeout, armTimeout);
    else armTimeout();
    signal?.addEventListener("abort", onAbort, { once: true });
    operation.then(
      (result) => {
        try {
          assertRefreshActive(signal, shouldCommit);
          finish(resolve, result);
        } catch (error) {
          finish(reject, error);
        }
      },
      (error) => finish(reject, error)
    );
  });
}

function malformedRefreshResult() {
  const error = new Error("Provider returned a malformed credential refresh result.");
  error.code = "PROVIDER_REFRESH_RESULT_MALFORMED";
  return error;
}

/**
 * Read one optional secret from a provider result.
 *
 * This is the whole-result profile: a field the provider sent but that cannot
 * be stored rejects the entire result, so no partially rotated row is written.
 * An own-property read keeps an inherited prototype value from being mistaken
 * for a replacement. The property is read exactly once, so an accessor cannot
 * hand validation one value and the caller another.
 */
function optionalSecret(result, field) {
  if (!Object.hasOwn(result, field)) return null;
  const value = result[field];
  if (isAbsentRefreshValue(value)) return null;
  if (!isStorableRefreshSecret(value)) throw malformedRefreshResult();
  return value;
}

function positiveExpirySeconds(value) {
  const seconds = positiveRefreshLifetimeSeconds(value);
  if (seconds === null) throw malformedRefreshResult();
  return seconds;
}

function canonicalTimestamp(value) {
  let milliseconds;
  if (isNumber(value) && Number.isFinite(value) && value > 0) {
    milliseconds = value < 1e12 ? value * 1000 : value;
  } else {
    if (!isString(value) || !value.trim() || value.length > 128) return null;
    milliseconds = new Date(value).getTime();
  }
  if (!Number.isFinite(milliseconds) || milliseconds <= 0 || milliseconds > 8.64e15) return null;
  try {
    return new Date(milliseconds).toISOString();
  } catch {
    return null;
  }
}

function safeMetadataString(value, { maxLength = MAX_REFRESH_METADATA_LENGTH, pattern = null } = {}) {
  if (
  !isString(value) ||
  !value.trim() ||
  value.length > maxLength ||
  /[\u0000-\u001f\u007f]/.test(value) ||
  pattern && !pattern.test(value))
  throw malformedRefreshResult();
  return value;
}

function safeMetadataUrl(value, { httpsOnly = false } = {}) {
  safeMetadataString(value);
  let url;
  try {
    url = new URL(value);
  } catch {
    throw malformedRefreshResult();
  }
  if ((httpsOnly ? url.protocol !== "https:" : !["http:", "https:"].includes(url.protocol)) || url.username || url.password) {
    throw malformedRefreshResult();
  }
  return value;
}

const GHE_SESSION_KINDS = new Set(["session", "issuer-oauth"]);

/**
 * GitHub Enterprise Copilot session provenance written by the connection-bound
 * refresh (#2034). Only its exact shape is stored; the executor still checks it
 * against the stored issuer, client, API origin and session digest.
 */
function safeGheSession(value) {
  if (!isObject(value) || Array.isArray(value)) throw malformedRefreshResult();
  const keys = Object.keys(value).sort().join(",");
  if (keys !== "apiOrigin,clientId,issuer,kind,tokenHash" || !GHE_SESSION_KINDS.has(value.kind) ||
      !/^[0-9a-f]{64}$/.test(value.tokenHash)) throw malformedRefreshResult();
  safeMetadataUrl(value.issuer, { httpsOnly: true });
  safeMetadataUrl(value.apiOrigin, { httpsOnly: true });
  safeMetadataString(value.clientId);
  return { issuer: value.issuer, clientId: value.clientId, apiOrigin: value.apiOrigin, kind: value.kind, tokenHash: value.tokenHash };
}

function validatedMetadataValue(field, value) {
  if (field === "deviceId") return safeMetadataString(value, { maxLength: 128, pattern: /^[\x21-\x7e]+$/ });
  if (field === "gheSession") return safeGheSession(value);
  if (field === "baseUrl" || field === "resourceUrl") return safeMetadataUrl(value);
  if (field === "tokenEndpoint" || field === "copilotApiUrl") return safeMetadataUrl(value, { httpsOnly: true });
  if (field === "region") return safeMetadataString(value, { pattern: /^[a-z]{2}(?:-[a-z0-9]+)+-\d{1,2}$/ });
  if (field === "profileArn") {
    return safeMetadataString(value, {
      pattern: /^arn:aws(?:-[a-z]+)?:codewhisperer:[a-z0-9-]+:[0-9]*:profile\/[A-Za-z0-9._+=,@/-]+$/
    });
  }
  return safeMetadataString(value);
}

async function reconcileConcurrentRotation(
connection,
expectedRefreshContext,
getConnection,
delays,
wait,
{ updateProviderConnectionImpl = null, now = Date.now } = {})
{
  for (const delay of delays) {
    if (delay > 0) await wait(delay);
    const current = await getConnection(connection.id);
    if (current === null) throw providerConnectionNotFoundError();
    if (
    current &&
    current.provider === connection.provider &&
    !providerRefreshContextMatches(current, expectedRefreshContext))
    return { connection: current, refreshed: false };
  }
  // No newer credential won the rotation race: the refresh token is genuinely
  // dead. Pin a durable reauth_required state before surfacing the error.
  if (updateProviderConnectionImpl) {
    await persistReauthRequiredState(connection.id, expectedRefreshContext, {
      updateProviderConnectionImpl,
      now
    });
  }
  throw providerReauthorizationError();
}

/**
 * Refresh one provider connection without coupling shared workers to an API
 * route. Stored credentials change only when the provider returns an explicit
 * replacement value; existing secret bytes are otherwise preserved.
 */
export async function refreshAndUpdateCredentials(
connection,
force = false,
proxyOptions = null,
{
  getExecutorImpl = getExecutor,
  getProviderConnectionByIdImpl = getProviderConnectionById,
  updateProviderConnectionImpl = updateProviderConnection,
  now = Date.now,
  log = console,
  signal = null,
  shouldCommit = null,
  reconcileDelays = [0, 10, 25, 50, 100],
  wait = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
  callerTimeoutMs = DEFAULT_REFRESH_CALLER_TIMEOUT_MS,
  antigravityReloaded = false
} = {})
{
  assertRefreshActive(signal, shouldCommit);
  if ((connection.provider === "antigravity" || connection.provider === "agy") && !antigravityReloaded) {
    // Antigravity must reload under the flight that owns the eventual write.
    // It used to keep a second per-connection inflight map here (#2313); the
    // coordinator flight below is now the only owner, so this reload only
    // chooses the row to present and the flight decides who refreshes it.
    const operation = (async () => {
      const latest = await getProviderConnectionByIdImpl(connection.id);
      if (!latest || latest.provider !== connection.provider) throw providerConnectionNotFoundError();
      // A newer credential already supersedes the token rejected by this request.
      if (!providerRefreshContextMatches(latest, providerRefreshContext(connection))) {
        return { connection: latest, refreshed: false };
      }
      return refreshAndUpdateCredentials(latest, force, proxyOptions, {
        getExecutorImpl, getProviderConnectionByIdImpl, updateProviderConnectionImpl,
        now, log, reconcileDelays, wait, callerTimeoutMs, antigravityReloaded: true
      });
    })();
    return callerWait(operation, signal, shouldCommit, callerTimeoutMs);
  }
  // Capture the exact issuer and credential context before invoking provider
  // code. Executors receive an isolated clone and cannot rewrite the CAS input.
  const expectedRefreshContext = providerRefreshContext(connection);
  // One flight per stored connection across request and proactive refresh.
  // Only an identical credential epoch and effective proxy route may share a
  // request-path result; anything else waits for publication and re-evaluates.
  const flightIdentity = refreshFlightIdentity({
    provider: connection.provider,
    connectionId: connection.id,
    refreshContext: expectedRefreshContext,
    proxyOptions: resolveCredentialProxyOptions(connection, proxyOptions)
  });
  const shared = findJoinableRefreshFlight(flightIdentity, REQUEST_REFRESH_KIND);
  // A joiner inherits the in-flight refresh's lane signal, so it is not
  // charged for queue time the original caller already spent.
  if (shared) return callerWait(shared.operation, signal, shouldCommit, callerTimeoutMs, shared.laneAcquired);

  const executor = getExecutorImpl(connection.provider);
  const providerSpecificData = connection.providerSpecificData && isObject(connection.providerSpecificData) ?
  structuredClone(connection.providerSpecificData) :
  connection.providerSpecificData;
  const credentials = {
    id: connection.provider === "codex" ? connection.id : undefined,
    accessToken: connection.accessToken,
    refreshToken: connection.refreshToken,
    idToken: connection.idToken,
    expiresAt: connection.expiresAt || connection.tokenExpiresAt,
    lastRefreshAt: connection.lastRefreshAt,
    connectionId: connection.id,
    providerSpecificData,
    copilotToken: providerSpecificData?.copilotToken,
    copilotTokenExpiresAt: providerSpecificData?.copilotTokenExpiresAt
  };

  if (!(force || executor.needsRefresh(credentials))) {
    return { connection, refreshed: false };
  }

  // A marked antigravity/agy row issued by another OAuth client (or with no
  // client configured now) must not spend its refresh token. Stop before the
  // lease and the outbound request, and leave tokens, status and lease alone.
  if (antigravityClientBindingBlocks(connection.provider, connection.providerSpecificData)) {
    throw antigravityClientBindingError();
  }

  // Once the provider request begins, its result must outlive an individual
  // quota subscriber. OAuth providers can rotate a refresh token even when the
  // caller disconnects; dropping that replacement would brick the connection.
  // `signalLaneAcquired` resolves the flight's lane signal when the rotation
  // lane is acquired and the network refresh is about to run. The caller
  // budget arms from that moment, so queue time behind sibling connections is
  // not charged against it.
  const runRefresh = async (signalLaneAcquired) => {
    // Front 1 (OmniRoute 697946381d): serialize the network refresh across
    // every connection in the same rotation group (Codex + openai share one
    // Auth0 client_id) so two sibling accounts never POST to /oauth/token
    // concurrently and trip Auth0 refresh_token family revocation
    // (openai/codex#9648). The per-connection inflight dedup above cannot see
    // cross-connection collisions. Non-rotating providers pass through with no
    // locking.
    let antigravityLease = null;
    const useAntigravityLease = isAntigravityProvider(connection.provider)
      && updateProviderConnectionImpl === updateProviderConnection;
    const rawRefresh = await serializeRefresh(
      connection.provider,
      async () => {
        if (!useAntigravityLease) {
          return executor.refreshCredentials(credentials, createRefreshLogger(log), proxyOptions);
        }
        antigravityLease = await openAntigravityLease(connection, { force });
        if (!antigravityLease.ok) return { antigravityLeaseBlocked: antigravityLease.category };
        if (!isFunction(executor.refreshCredentialsDetailed) || !antigravityLease.markDispatched()) {
          antigravityLease.uncertain();
          antigravityLease = null;
          return { antigravityLeaseBlocked: "pre_dispatch_failure" };
        }
        try {
          return { antigravityDetailed: await executor.refreshCredentialsDetailed(credentials, createRefreshLogger(log), proxyOptions) };
        } catch {
          antigravityLease.uncertain();
          antigravityLease = null;
          return { antigravityLeaseBlocked: "uncertain_dispatch" };
        }
      },
      { onLaneAcquired: signalLaneAcquired }
    );
    if (rawRefresh?.antigravityLeaseBlocked) return { connection, refreshed: false };
    let refreshResult = rawRefresh;
    if (rawRefresh?.antigravityDetailed) {
      const detailed = rawRefresh.antigravityDetailed;
      if (detailed?.category === "invalid_grant") {
        antigravityLease.reauth();
        antigravityLease = null;
        refreshResult = { error: "invalid_grant" };
      } else if (detailed?.category === "rate_limit") {
        antigravityLease.backoff(detailed.retryAfterMs);
        antigravityLease = null;
        return { connection, refreshed: false };
      } else if (!detailed?.ok) {
        antigravityLease.uncertain();
        antigravityLease = null;
        return { connection, refreshed: false };
      } else {
        refreshResult = detailed.tokens;
      }
    }
    if (isUnrecoverableRefreshError(refreshResult)) {
      return reconcileConcurrentRotation(
        connection,
        expectedRefreshContext,
        getProviderConnectionByIdImpl,
        reconcileDelays,
        wait,
        { updateProviderConnectionImpl, now }
      );
    }
    if (!refreshResult) {
      if (connection.accessToken) return { connection, refreshed: false };
      throw providerReauthorizationError();
    }

    if (!isObject(refreshResult) || Array.isArray(refreshResult)) throw malformedRefreshResult();
    if (Object.hasOwn(refreshResult, "error")) {
      if (connection.accessToken) return { connection, refreshed: false };
      throw providerReauthorizationError();
    }
    const nowMs = safeRefreshClock(now);
    const accessToken = optionalSecret(refreshResult, "accessToken");
    if (!accessToken) throw malformedRefreshResult();
    const updateData = { accessToken, updatedAt: new Date(nowMs).toISOString() };
    for (const field of ["refreshToken", "idToken"]) {
      const replacement = optionalSecret(refreshResult, field);
      if (replacement) updateData[field] = replacement;
    }
    if (Object.hasOwn(refreshResult, "lastRefreshAt") && !isAbsentRefreshValue(refreshResult.lastRefreshAt)) {
      const lastRefreshAt = canonicalTimestamp(refreshResult.lastRefreshAt);
      if (!lastRefreshAt || !isRefreshTimeWithin(lastRefreshAt, nowMs, MAX_REFRESH_CLOCK_SKEW_MS)) throw malformedRefreshResult();
      updateData.lastRefreshAt = lastRefreshAt;
    }

    const hasExpiresIn = Object.hasOwn(refreshResult, "expiresIn") && !isAbsentRefreshValue(refreshResult.expiresIn);
    const hasExpiresAt = Object.hasOwn(refreshResult, "expiresAt") && !isAbsentRefreshValue(refreshResult.expiresAt);
    const expiresIn = hasExpiresIn ? positiveExpirySeconds(refreshResult.expiresIn) : null;
    const expiresAt = hasExpiresAt ? canonicalTimestamp(refreshResult.expiresAt) : null;
    const expiresInMs = expiresIn === null ? null : expiresIn * 1000;
    if (
    hasExpiresIn && (

    !Number.isFinite(expiresInMs) ||
    expiresInMs > MAX_REFRESH_LIFETIME_MS ||
    !canonicalTimestamp(nowMs + expiresInMs)))

    {
      throw malformedRefreshResult();
    }
    if (
    hasExpiresAt && (
    !expiresAt || !isRefreshTimeWithin(expiresAt, nowMs, MAX_REFRESH_LIFETIME_MS)))
    throw malformedRefreshResult();
    if (hasExpiresIn) {
      updateData.expiresAt = canonicalTimestamp(nowMs + expiresInMs);
      updateData.expiresIn = expiresIn;
    } else if (hasExpiresAt) {
      updateData.expiresAt = expiresAt;
    }

    const providerSpecificUpdates = {};
    const copilotToken = optionalSecret(refreshResult, "copilotToken");
    if (copilotToken) providerSpecificUpdates.copilotToken = copilotToken;
    if (Object.hasOwn(refreshResult, "copilotTokenExpiresAt") && !isAbsentRefreshValue(refreshResult.copilotTokenExpiresAt)) {
      const expiresAt = canonicalTimestamp(refreshResult.copilotTokenExpiresAt);
      if (!expiresAt || !isRefreshTimeWithin(expiresAt, nowMs, MAX_REFRESH_LIFETIME_MS)) {
        throw malformedRefreshResult();
      }
      providerSpecificUpdates.copilotTokenExpiresAt = expiresAt;
    }
    // Not an absent-value check: a blank providerSpecificData is still a
    // malformed result, not an omitted field.
    if (Object.hasOwn(refreshResult, "providerSpecificData") && refreshResult.providerSpecificData !== null && refreshResult.providerSpecificData !== undefined) {
      if (!isObject(refreshResult.providerSpecificData) || Array.isArray(refreshResult.providerSpecificData)) {
        throw malformedRefreshResult();
      }
      const originalProviderData = connection.providerSpecificData && isObject(
        connection.providerSpecificData) &&
      !Array.isArray(connection.providerSpecificData) ?
      connection.providerSpecificData :
      {};
      const refreshedData = refreshResult.providerSpecificData;
      // A re-minted enterprise session that names no API is served by its
      // issuer; drop the previous API so it matches the new provenance.
      if (connection.provider === "ghe-copilot" && Object.hasOwn(refreshedData, "gheSession") &&
          refreshedData.copilotApiUrl === null && originalProviderData.copilotApiUrl) {
        providerSpecificUpdates.copilotApiUrl = null;
      }
      for (const [field, value] of Object.entries(refreshedData)) {
        if (!REFRESH_METADATA_FIELDS.has(field) || value === null || value === undefined || value === "") continue;
        // Some legacy refreshers echo their entire input metadata object. Do
        // not revalidate or rewrite unchanged stored values after an upstream
        // may already have rotated its one-time refresh token.
        if (Object.hasOwn(originalProviderData, field) && isDeepStrictEqual(originalProviderData[field], value)) continue;
        providerSpecificUpdates[field] = validatedMetadataValue(field, value);
      }
    }
    if (Object.keys(providerSpecificUpdates).length > 0) updateData.providerSpecificData = providerSpecificUpdates;

    if (Object.keys(updateData).length === 1) {
      if (connection.accessToken) return { connection, refreshed: false };
      throw providerReauthorizationError();
    }

    if (antigravityLease) {
      const applied = antigravityLease.commit(
        updateData,
        expectedRefreshContext,
        updateData.refreshToken || connection.refreshToken
      );
      antigravityLease = null;
      if (!applied) {
        if (connection.accessToken) return { connection, refreshed: false };
        throw providerReauthorizationError();
      }
      const latest = await getProviderConnectionByIdImpl(connection.id);
      const leasedFallback = {
        ...connection,
        ...updateData,
        providerSpecificData: updateData.providerSpecificData ?
        { ...(connection.providerSpecificData || {}), ...updateData.providerSpecificData } :
        connection.providerSpecificData
      };
      return { connection: latest || leasedFallback, refreshed: true };
    }

    // Shared guarded commit. This profile passes only the CAS fingerprint, which
    // already implies refreshRotation to the repository, so no presented-token
    // guard and no explicit rotation flag are composed here.
    const { result: commit } = await commitCredentialRefresh(connection.id, updateData, {
      expectedRefreshContext
    }, { updateProviderConnectionImpl });
    if (commit === null) throw providerConnectionNotFoundError();
    const structured = commit && isObject(commit) && Object.hasOwn(commit, "connection") ?
    commit :
    { applied: true, connection: commit };
    const fallback = {
      ...connection,
      ...updateData,
      providerSpecificData: updateData.providerSpecificData ?
      { ...(connection.providerSpecificData || {}), ...updateData.providerSpecificData } :
      connection.providerSpecificData
    };
    return {
      connection: structured.connection || fallback,
      refreshed: structured.applied !== false
    };
  };
  // The coordinator registers the flight and keeps it shutdown-tracked until
  // the guarded write above settles (CLIProxyAPI 32c0c459). A different
  // epoch/proxy or a proactive flight on this connection is waited out under
  // this caller's abort and lane-started deadline, then the stored row is
  // reloaded: a newer published credential is returned instead of presenting
  // the same refresh token again.
  //
  // This flight is the one owner of per-connection dedup (#2313). Running the
  // owner's operation inside the ownership scope published by
  // open-sse/services/tokenRefresh/dedup.js makes the credential lock and the
  // token dedup below it delegate instead of de-duplicating the same refresh a
  // second time under a different key; the full order is documented there.
  const claim = await claimRefreshFlight(flightIdentity, {
    kind: REQUEST_REFRESH_KIND,
    shareResults: true,
    start: (signalLaneAcquired) => withinConnectionRefreshOwnership({
      connectionKey: flightIdentity?.connectionKey ?? null,
      provider: connection.provider,
      refreshToken: connection.refreshToken ?? null
    }, () => runRefresh(signalLaneAcquired)),
    waitFor: (flight) => callerWait(flight.settled, signal, shouldCommit, callerTimeoutMs, flight.laneAcquired),
    reevaluate: async () => {
      const latest = await getProviderConnectionByIdImpl(connection.id);
      if (!latest || latest.provider !== connection.provider) throw providerConnectionNotFoundError();
      if (!providerRefreshContextMatches(latest, expectedRefreshContext)) return { connection: latest, refreshed: false };
      assertRefreshActive(signal, shouldCommit);
      return undefined;
    }
  });
  if (Object.hasOwn(claim, "value")) return claim.value;
  return callerWait(claim.flight.operation, signal, shouldCommit, callerTimeoutMs, claim.flight.laneAcquired);
}

/**
 * Reactive (401/403) refresh for a stored Antigravity connection. The network
 * refresh is dispatched and committed under the connection-bound lease
 * (#2313). Resolves the stored connection only when this refresh committed
 * and the row still holds its result, so a caller never retries with tokens a
 * concurrent writer already replaced; resolves null otherwise.
 *
 * @param {object} connection Stored connection whose credentials were rejected.
 * @param {object|null} [proxyOptions]
 * @returns {Promise<object|null>}
 */
export async function refreshAntigravityConnection(connection, proxyOptions = null) {
  if (!connection?.id || !isAntigravityProvider(connection.provider)) return null;
  const result = await refreshAndUpdateCredentials(connection, true, proxyOptions);
  if (!result?.refreshed) return null;
  // A joined in-flight operation may have started with an older snapshot.
  const current = await getProviderConnectionById(connection.id);
  if (!current || current.isActive === false || current.provider !== connection.provider) return null;
  return providerRefreshContextMatches(current, providerRefreshContext(result.connection)) ? current : null;
}
