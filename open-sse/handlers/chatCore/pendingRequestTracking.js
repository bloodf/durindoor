/**
 * Admission stage of the chat core: registers one in-flight request with the
 * host dashboard and returns the idempotent finishers that close it again.
 *
 * Moved verbatim out of `runChatCore`. Every runtime call keeps its arguments
 * and order; the tracker state lives in the returned object, one per request.
 *
 * @module open-sse/handlers/chatCore/pendingRequestTracking
 */

/**
 * @typedef {object} PendingRequestTracker
 * @property {string} activeSessionRequestId - Request id used for usage events
 *   and the live dashboard session.
 * @property {(status: string) => void} finishActiveDashboardSession - Closes the
 *   live dashboard session once; later calls do nothing.
 * @property {() => void} finishProviderRequest - Clears the pending counter and
 *   releases the concurrency slots once; later calls do nothing.
 * @property {() => boolean} isProviderRequestFinished - Whether
 *   `finishProviderRequest` already ran.
 * @property {(release: () => void) => void} setReleaseConcurrencySlots - Stores
 *   the release returned by the concurrency gate. Starts as a no-op.
 */

/**
 * Track the request as pending, log the `PENDING` status line and build the
 * request's finishers.
 *
 * @param {object} input
 * @param {import("./runtime.js").ChatCoreRuntime} input.runtime - Injected host runtime.
 * @param {?object} input.clientRawRequest - Raw client request; only `headers` is read.
 * @param {string} input.cleanModel - Routed model id.
 * @param {string} input.provider - Provider id.
 * @param {string} input.connectionId - Provider connection id.
 * @param {?string} input.requestedUsageEventId - Usage event id requested by the caller.
 * @param {?string} input.sessionSeed - Session id resolved for request logs.
 * @param {string} input.apiKeyName - API key display name.
 * @returns {PendingRequestTracker}
 */
export function admitPendingRequest({ runtime, clientRawRequest, cleanModel, provider, connectionId, requestedUsageEventId, sessionSeed, apiKeyName }) {
  // Dashboard tracking stays fail-open and reuses the session id already resolved for request logs.
  const clientHeaders = clientRawRequest?.headers || {};
  const clientId = clientHeaders["x-9r-real-ip"] || clientHeaders["x-real-ip"] || clientHeaders["x-forwarded-for"] || "unknown";
  const activeSessionRequestId = runtime.trackPendingRequest(
    cleanModel,
    provider,
    connectionId,
    true,
    false,
    { requestId: requestedUsageEventId, clientId, sessionId: sessionSeed },
    apiKeyName,
  ) || requestedUsageEventId;
  runtime.appendRequestLog({ model: cleanModel, provider, connectionId, status: "PENDING" }).catch(() => {});

  // `releaseConcurrencySlots` is the idempotent release for whichever tiers
  // acquireMany() actually acquired; it starts as a no-op so
  // finishProviderRequest is safe to call before the gate runs (e.g. an early
  // return / disconnect).
  let releaseConcurrencySlots = () => {};
  let providerRequestFinished = false;
  let activeSessionFinished = false;
  const finishActiveDashboardSession = (status) => {
    if (activeSessionFinished) return;
    activeSessionFinished = true;
    runtime.finishActiveSession({ requestId: activeSessionRequestId, status });
  };
  const finishProviderRequest = () => {
    if (providerRequestFinished) return;
    providerRequestFinished = true;
    runtime.trackPendingRequest(cleanModel, provider, connectionId, false, false, { requestId: activeSessionRequestId }, apiKeyName);
    releaseConcurrencySlots();
  };
  return {
    activeSessionRequestId,
    finishActiveDashboardSession,
    finishProviderRequest,
    isProviderRequestFinished: () => providerRequestFinished,
    setReleaseConcurrencySlots: (release) => { releaseConcurrencySlots = release; },
  };
}
