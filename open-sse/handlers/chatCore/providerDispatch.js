/**
 * Provider-dispatch stage of the chat core: the outbound validation gate, the
 * OpenRouter routing policy, provider execution behind the hierarchical
 * concurrency gate, the 401/403 credential refresh and retry, the Anthropic
 * thinking-signature recovery and the hand-off of a still-failing response to
 * the upstream-failure stage.
 *
 * Moved verbatim out of `runChatCore`. Every await, enqueue, persistence and
 * accounting call, quota settle, refresh/CAS step, attempt stamp and log line
 * keeps its order. Nothing here keeps module state: the host runtime and every
 * per-request value arrive explicitly in the context. Request state that the
 * caller's own closures read live (the cookie accounting flags and the tool
 * name map) is read and written through the accessors the caller passes, and
 * the unknown-outcome recorder is bound back through `bindRecordMinimaxUnknown`
 * as soon as it exists so the caller's `recordCookieUnknown` can reach it.
 *
 * @module open-sse/handlers/chatCore/providerDispatch
 */
import { validateOutboundPayload, stripInternalKeys } from "../../translator/validate.js";
import { anchorClaudeCache } from "../../translator/formats/claude.js";
import { HTTP_STATUS, VALIDATE_OUTBOUND } from "../../config/runtimeConfig.js";
import { applyStatusRestatement, parseRestatedRateLimitEvidence } from "../../config/upstreamStatusRestatement.js";
import { applyOpenRouterRouting } from "../../services/openrouterRouting.js";
import { PayloadAdmissionError } from "../../services/payloadAdmission.js";
import { acquireMany, ConcurrencyGateTimeoutError } from "../../services/concurrencyGate.js";
import { runWithProviderAttemptContext, settleProviderAttemptDispatch } from "../../services/providerAttemptContext.js";
import { isQuotaDispatchUnavailable } from "../../services/quota/dispatch.js";
import { raceCallerAbort } from "../../executors/base.js";
import { classifyQuotaTerminalReason } from "../../utils/quotaTerminalReason.js";
import { parseUpstreamError, formatProviderError, sanitizeErrorMessage } from "../../utils/error.js";
import { isFunction } from "../../utils/typeChecks.js";
import { buildRequestDetail, extractRequestConfig } from "./requestDetail.js";
import { validateExecutorResult } from "./executorResultGuard.js";
import { isAnthropicThinkingSignatureError, stripAllThinkingForSignatureRecovery, stripHistoricalThinkingForSignatureRecovery } from "./thinkingSignatureRecovery.js";
import { finalizeUpstreamFailure } from "./upstreamFailure.js";
import { SYNTX_PROVIDER_ALIAS, SYNTX_PROVIDER_ID } from "../../services/providerParity/native-syntx-chat-auth/config.js";

/**
 * SYNTX under its canonical id or its registered alias. The SYNTX executor is
 * the only one whose request-terminal marker this stage keeps on an abort 499:
 * it sets the marker only once its paid generate may have been accepted.
 *
 * @param {string} provider
 * @returns {boolean}
 */
export function isSyntxProvider(provider) {
  return provider === SYNTX_PROVIDER_ID || provider === SYNTX_PROVIDER_ALIAS;
}

/**
 * @typedef {object} ProviderDispatchReturned
 * @property {true} returned - The stage ended the request.
 * @property {object} result - The result `runChatCore` returns unchanged.
 */

/**
 * @typedef {object} ProviderDispatchDispatched
 * @property {false} returned - The provider answered OK (possibly after refresh
 *   or thinking-signature recovery); `runChatCore` continues to response routing.
 * @property {Response} providerResponse - The OK upstream response.
 * @property {?string} providerUrl - URL the executor called.
 * @property {?object} providerHeaders - Headers the executor sent.
 * @property {?object} finalBody - Body the executor sent.
 * @property {?string} terminalProvenance - Executor-reported terminal provenance.
 * @property {string} providerResponseFormat - Format the provider answered in.
 * @property {boolean} claudeRequestScoped - Executor-reported request scoping.
 * @property {boolean} claudeFast - Claude fast-path flag.
 * @property {object} translatedBody - The translated body after routing/recovery.
 * @property {(options?: { canChangeAccount?: boolean }) => Promise<object>} executeProvider -
 *   Executes the provider again with the current body (in-stream retries).
 * @property {() => ?number} getLatestProviderAttemptStartedAt - Live attempt stamp.
 */

/**
 * Validate, dispatch and classify one provider request.
 *
 * Every context value is the `runChatCore` binding of the same name. The
 * accessor pairs (`getToolNameMap`/`setToolNameMap`, `getCookieAccepted`/
 * `setCookieAccepted`, `setSelectedAccepted`) write straight into the caller's
 * own bindings, and `bindRecordMinimaxUnknown` hands the caller the
 * unknown-outcome recorder its `recordCookieUnknown` delegates to.
 *
 * Errors the original block rethrew (an unexpected concurrency-gate failure,
 * an abort during the refreshed retry) still propagate to the caller.
 *
 * @param {object} ctx - Explicit per-request context.
 * @param {import("./runtime.js").ChatCoreRuntime} ctx.runtime - Injected host runtime.
 * @returns {Promise<ProviderDispatchReturned | ProviderDispatchDispatched>}
 */
export async function dispatchProviderRequest({
  runtime, log, reqTag, routingPolicy, body, stream, finalFormat, targetFormat, translatedBody,
  provider, connectionId, cleanModel, cleanUpstreamModel, requestedModel, credentials,
  apiKey, apiKeyId, billingEpoch, comboId, comboName, comboNoLog, clientRawRequest, clientTool,
  passthrough, claudeCacheTtl, sessionSeed, executor, proxyOptions, requestContext, requestStartTime,
  accountFailoverAvailable, onProviderAttempt, onCredentialsRefreshed, refreshCredentials,
  quotaReservation, quotaReservationActive, globalConcurrentRequests, concurrencyLimit, pendingRequest,
  activeSessionRequestId, providerSignal, streamController, reqLogger, pxpipeSummary,
  cookieUnknownProvider, selectedCookieOutcome,
  finishProviderRequest, finishActiveDashboardSession, finishTimeline, settleQuota,
  createErrorResult, quotaUnavailable, recordCookieUnknown, requestAbortError, cancelResponseBody,
  getToolNameMap, setToolNameMap, getCookieAccepted, setCookieAccepted, setSelectedAccepted,
  bindRecordMinimaxUnknown,
}) {
  const earlyReturn = (result) => ({ returned: true, result });

  // Outbound validation gate. Run format-specific shape checks (which also
  // catch leftover internal keys) FIRST so the gate can return 400 with a
  // precise error. After the gate passes, strip any remaining underscore
  // keys defensively — this is the passthrough safety net.
  if (VALIDATE_OUTBOUND) {
    const validation = validateOutboundPayload(finalFormat, translatedBody);
    if (!validation.ok) {
      const summary = validation.errors.
      map((e) => `${e.path}: ${e.message}`).
      join("; ");
      const errMsg = `Outbound validation failed for ${finalFormat}: ${summary}`;
      log?.warn?.("VALIDATE", errMsg);
      finishProviderRequest();
      finishActiveDashboardSession("error");
      runtime.appendRequestLog({ model: cleanModel, provider, connectionId, status: `FAILED ${HTTP_STATUS.BAD_REQUEST}` }).catch(() => {});
      runtime.saveRequestDetail(buildRequestDetail({
        comboNoLog,
          provider, model: cleanModel, connectionId,
        latency: { ttft: 0, total: Date.now() - requestStartTime },
          tokens: { prompt_tokens: 0, completion_tokens: 0 },
        request: extractRequestConfig(body, stream),
        providerRequest: translatedBody || null,
        response: { error: errMsg, status: HTTP_STATUS.BAD_REQUEST, thinking: null },
        status: "error"
      })).catch(() => { });
      finishTimeline("error", "error", "outbound validation failed");
      return earlyReturn(createErrorResult(HTTP_STATUS.BAD_REQUEST, errMsg));
    }
  }
  if (provider === "openrouter") {
    try {
      const routingBody = { ...translatedBody };
      if (body.provider !== undefined) routingBody.provider = body.provider;
      if (body.models !== undefined) routingBody.models = body.models;
      translatedBody = applyOpenRouterRouting(routingBody, routingPolicy, "completion");
    } catch (error) {
      finishActiveDashboardSession("error");
      finishTimeline("error", "error", "OpenRouter routing policy conflict");
      return earlyReturn(createErrorResult(HTTP_STATUS.BAD_REQUEST, error.message));
    }
  }
  // Defensive strip AFTER the gate.
  stripInternalKeys(translatedBody);

  // Execute request
  let providerResponse, providerUrl, providerHeaders, finalBody;
  let terminalProvenance = null;
  // Most executors return their registry format. Cursor AgentService is an
  // exception: it is decoded by the executor into OpenAI-compatible output.
  let providerResponseFormat = targetFormat;
  const captureExecutorToolNameMap = (body) => {
    if (!(body?._toolNameMap instanceof Map)) return;
    setToolNameMap(new Map([...(getToolNameMap() || new Map()), ...body._toolNameMap]));
    delete body._toolNameMap;
  };

  let latestProviderAttemptStartedAt = null;
  const beginProviderAttempt = () => {
    const allocated = isFunction(onProviderAttempt) ? onProviderAttempt() : Date.now();
    if (Number.isSafeInteger(allocated) && allocated > 0) latestProviderAttemptStartedAt = allocated;
    return latestProviderAttemptStartedAt;
  };
  /**
   * Execute the provider attempt. This is the ONLY `executor.execute()` call
   * site of the chat-core stage: the initial attempt, the credential-refresh
   * retry and the in-stream error retries all run through it, so every
   * attempt carries the same request bindings.
   *
   * Two bindings are load-bearing for provider session affinity and MUST stay
   * on this call:
   *
   * - `providerSessionId: sessionSeed` — the fork-resolved session identity of
   *   the conversation. Providers that key their upstream session on it (the
   *   OpenCode Go `x-opencode-session` header, upstream #3800) translate it
   *   into an opaque, Agent-scoped id.
   * - `clientTool` — the detected downstream Agent. It namespaces that
   *   translation so two Agents reusing the same raw conversation id never
   *   share an upstream session.
   *
   * Dropping either binding silently breaks provider session affinity while
   * every request still succeeds, so the forwarding is covered by
   * `tests/unit/opencode-go-session.test.js`.
   *
   * @param {{ canChangeAccount?: boolean }} [options] - Whether a failure may
   *   move to another account/connection.
   * @returns {Promise<object>} The validated executor result.
   */
  const executeProvider = async ({ canChangeAccount = true } = {}) => {
    if (providerSignal?.aborted) throw requestAbortError(providerSignal.reason);
    const initialAttempt = beginProviderAttempt();
    try {
      const rawResult = await runWithProviderAttemptContext(beginProviderAttempt, () => executor.execute({
        model: cleanUpstreamModel,
        body: translatedBody,
        stream,
        credentials,
        connectionId,
        apiKeyId,
        providerSessionId: sessionSeed,
        clientTool,
        signal: providerSignal,
        log,
        runtime,
        proxyOptions,
        requestContext,
        attemptStartedAt: initialAttempt,
        onProviderAttempt: beginProviderAttempt,
        accountFailoverAvailable: canChangeAccount && accountFailoverAvailable,
        // Executors that rotate a stored credential mid-request (chatgpt-web's
        // session cookie) report it here; the caller decides what to persist.
        onCredentialsRefreshed
      }), {
        beginQuotaDispatch: quotaReservationActive ?
        () => quotaReservation.beginDispatch() :
        null
      });
      const result = validateExecutorResult(rawResult);
      if (
      Number.isSafeInteger(result?.attemptStartedAt) &&
      result.attemptStartedAt > (latestProviderAttemptStartedAt || 0))
      {
        latestProviderAttemptStartedAt = result.attemptStartedAt;
      }
      return result;
    } catch (error) {
      if (
      Number.isSafeInteger(error?.providerAttemptStartedAt) &&
      error.providerAttemptStartedAt > (latestProviderAttemptStartedAt || 0))
      {
        latestProviderAttemptStartedAt = error.providerAttemptStartedAt;
      }
      throw error;
    }
  };

  // --- Hierarchical concurrency gate: global -> per-provider ---
  // Acquire slots before sending the upstream request. This proactively
  // limits concurrent in-flight requests, preventing 429s before they happen.
  // Admission is all-or-nothing across tiers (see acquireMany): a saturated
  // provider tier never leaves the global tier's slot held hostage. If a slot
  // can't be acquired within the timeout, return 503.
  const globalLimit = Number.isFinite(globalConcurrentRequests) && globalConcurrentRequests > 0 ?
  Math.floor(globalConcurrentRequests) :
  0;
  {
    try {
      const releaseConcurrencySlots = await acquireMany(
        [
        { key: "__global__", limit: globalLimit },
        { key: provider, limit: concurrencyLimit }],

        undefined,
        providerSignal,
        { body, stream, apiKeyId }
      );
      pendingRequest.setReleaseConcurrencySlots(releaseConcurrencySlots);
      // A disconnect may finish the request while acquireMany is returning its lease.
      if (pendingRequest.isProviderRequestFinished()) releaseConcurrencySlots();
      log?.debug?.("CONCURRENCY", `${provider} | slots acquired (global=${globalLimit || "off"}, provider=${concurrencyLimit || "off"})`);
    } catch (e) {
      finishProviderRequest();
      finishActiveDashboardSession("error");
      if (e instanceof PayloadAdmissionError) {
        finishTimeline("error", "error", "payload admission rejected");
        await settleQuota(false, "admission_rejected");
        return earlyReturn({
          ...createErrorResult(e.status, e.message, undefined, { error: { message: e.message, type: "admission_error", code: e.reason } }),
          localAdmissionRejected: true,
        });
      }
      if (e instanceof ConcurrencyGateTimeoutError) {
        log?.warn?.("CONCURRENCY", `${provider} | ${e.message}`);
        finishTimeline("error", "error", "concurrency gate timeout");
        return earlyReturn({
          ...createErrorResult(HTTP_STATUS.SERVICE_UNAVAILABLE, e.message),
          localAdmissionRejected: true,
        });
      }
      if (e?.name === "AbortError") {
        finishTimeline("aborted", "abort", "concurrency gate aborted");
        return earlyReturn(createErrorResult(499, "Request aborted"));
      }
      throw e;
    }
  }

  // Unknown POST outcomes are billable uncertainty, never successful usage.
  // Tencent/MaxAI reuse the MiniMax row contract without adding a quota receipt.
  // Numeric token placeholders satisfy the frozen row shape; metadata says unmeasured.
  // A ledger failure is logged, never turned into a second request or a lost error answer.
  const recordMinimaxUnknown = async () => {
    try {
      await runtime.saveRequestUsage({
        provider, model: cleanModel, modality: "chat", connectionId,
        // The admitted key id attributes the row. The raw secret stays off a selected-provider receipt.
        apiKey: selectedCookieOutcome ? null : apiKey, apiKeyId, billingEpoch, usageEventId: activeSessionRequestId,
        endpoint: clientRawRequest?.endpoint || null,
        comboId, comboName, usageAttribution: clientRawRequest?.usageAttribution,
        tokens: { prompt_tokens: 0, completion_tokens: 0 },
        cost: null, costStatus: "unknown", costSource: cookieUnknownProvider || selectedCookieOutcome ? `${provider}-unknown-outcome` : "minimax-unknown-outcome",
        status: "error", meta: { outcome: "unknown", tokenStatus: "unknown" },
      });
    } catch (error) {
      log?.warn?.("USAGE", `${provider} unknown-outcome receipt not recorded: ${error?.name || "Error"}`);
    }
  };
  bindRecordMinimaxUnknown(recordMinimaxUnknown);

  let claudeRequestScoped = false;
  let claudeFast = false;
  try {
    const result = await executeProvider();
    providerResponse = result.response;
    setCookieAccepted(cookieUnknownProvider && providerResponse.ok);
    setSelectedAccepted(selectedCookieOutcome && providerResponse.ok === true);
    // The executor sets this after a send it cannot prove. Setup, auth and
    // proven-unsent results leave it false and write no receipt.
    if (selectedCookieOutcome && result.claudeRequestScoped === true && !providerResponse.ok) await recordCookieUnknown();
    if (provider === "maxai" && providerResponse[Symbol.for("durindoor.maxaiOutcomeUnknown")] === true) await recordCookieUnknown();
    if (getCookieAccepted() && stream && providerResponse.body) {
      const reader = providerResponse.body.getReader();
      // Transport exceptions can contain credentials or opaque socket text. Preserve
      // bytes and cancellation, but give downstream consumers only a fixed failure.
      providerResponse = new Response(new ReadableStream({
        async pull(controller) {
          try {
            const { value, done } = await reader.read();
            if (done) controller.close();
            else controller.enqueue(value);
          } catch {
            controller.error(new Error("Provider response interrupted"));
          }
        },
        cancel(reason) { return reader.cancel(reason); },
      }), { status: providerResponse.status, headers: providerResponse.headers });
    }
    providerUrl = result.url;
    providerHeaders = result.headers;
    finalBody = result.transformedBody;
    claudeRequestScoped = result.claudeRequestScoped === true;
    claudeFast = result.claudeFast === true;
    captureExecutorToolNameMap(finalBody);
    terminalProvenance = result.terminalProvenance || null;
    providerResponseFormat = result.responseFormat || targetFormat;
    reqLogger.logTargetRequest(providerUrl, providerHeaders, finalBody);
  } catch (error) {
    if (isQuotaDispatchUnavailable(error)) {
      finishProviderRequest();
      finishActiveDashboardSession("error");
      finishTimeline("error", "error", "quota capacity unavailable");
      return earlyReturn({ ...quotaUnavailable(error.reason), attemptStartedAt: latestProviderAttemptStartedAt });
    }
    if (error?.localSchemaError === true && error?.statusCode === HTTP_STATUS.BAD_REQUEST) {
      finishProviderRequest();
      finishActiveDashboardSession("error");
      await settleQuota(false, "pre_dispatch");
      runtime.appendRequestLog({ model: cleanModel, provider, connectionId, status: `FAILED ${HTTP_STATUS.BAD_REQUEST}` }).catch(() => {});
      finishTimeline("error", "error", error.message);
      const result = createErrorResult(HTTP_STATUS.BAD_REQUEST, error.message);
      result.localSchemaError = true;
      result.response[Symbol.for("durindoor.localSchemaError")] = true;
      return earlyReturn({ ...result, attemptStartedAt: latestProviderAttemptStartedAt });
    }
    if (provider === "minimax-code" && error?.minimaxOutcomeUnknown === true) await recordMinimaxUnknown();
    if (selectedCookieOutcome && error?.claudeRequestScoped === true) await recordCookieUnknown();
    finishProviderRequest();
    finishActiveDashboardSession("error");
    const terminalReason = classifyQuotaTerminalReason(error, { providerSignal, fallback: "transport_error" });
    const wasClientAbort = terminalReason === "abort";
    // The fork's own transport classification (set in open-sse/executors/base.js)
    // is provenance the fork creates itself: "connect_timeout" and "network"
    // both mean no usable HTTP response was received. Carry it to the
    // account layer so a relay/hop failure can be told apart from a provider
    // application that answered 502/503/504 itself.
    const transportFailure = error?.errorKind === "connect_timeout" || error?.errorKind === "network" ?
    error.errorKind :
    null;
    // The `agy` alias carries the same private marker; an unmarked 504 is never promoted.
    const antigravityPreResponseTimeout = (provider === "antigravity" || provider === "agy") && error?.antigravityPreResponseTimeout === true;
    const failureStatus = antigravityPreResponseTimeout || (provider === "codex" && transportFailure === "connect_timeout") ? HTTP_STATUS.GATEWAY_TIMEOUT : HTTP_STATUS.BAD_GATEWAY;
    await settleQuota(false, terminalReason);
    runtime.appendRequestLog({ model: cleanModel, provider, connectionId, status: `FAILED ${wasClientAbort ? 499 : failureStatus}` }).catch(() => {});
    runtime.saveRequestDetail(buildRequestDetail({
        comboNoLog,
      provider, model: cleanModel, connectionId,
      latency: { ttft: 0, total: Date.now() - requestStartTime },
      tokens: { prompt_tokens: 0, completion_tokens: 0 },
      request: extractRequestConfig(body, stream),
      providerRequest: translatedBody || null,
      response: { error: sanitizeErrorMessage(error.message || String(error)), status: wasClientAbort ? 499 : failureStatus, thinking: null },
      pxpipe: pxpipeSummary,
      status: "error"
    }, { endpoint: clientRawRequest?.endpoint || null })).catch(() => { });
    if (wasClientAbort) {
      finishTimeline("aborted", "abort", "request aborted");
      streamController.handleError(error);
      const aborted = createErrorResult(499, "Request aborted");
      if (provider === "minimax-code" && error?.minimaxOutcomeUnknown === true) aborted.response.upstreamPartialOutput = true;
      // SYNTX marks an abort after its paid generate may have been sent; keep it request-terminal.
      if (isSyntxProvider(provider) && error?.claudeRequestScoped === true) aborted.claudeRequestScoped = true;
      return earlyReturn({ ...aborted, attemptStartedAt: latestProviderAttemptStartedAt });
    }
    const errMsg = formatProviderError(error, provider, requestedModel, failureStatus);

    if (log?.errorLine) {
      log.errorLine(reqTag, "✗", `ERROR ${failureStatus} · ${provider}/${cleanModel} · ${Date.now() - requestStartTime}ms\n    ${errMsg}`);
    }
    finishTimeline("error", "error", errMsg);
    return earlyReturn({ ...createErrorResult(failureStatus, errMsg), antigravityPreResponseTimeout, transportFailure, localProgrammingError: error?.localProgrammingError === true && !transportFailure, claudeRequestScoped: error?.claudeRequestScoped === true, attemptStartedAt: latestProviderAttemptStartedAt });
  }

  const parseAndRestateError = async (response) => {
    let upstreamError;
    try {
      upstreamError = await parseUpstreamError(response, executor, { signal: providerSignal, credentials, proxyOptions, claudeRequestScoped });
    } catch (error) {
      if (error?.name === "AbortError") throw error;
      upstreamError = { statusCode: response.status || 502, message: "Upstream provider error", resetsAtMs: null, rateLimitEvidence: null };
    }
    if (cookieUnknownProvider && upstreamError.errorBody?.error?.code === "upstream_outcome_unknown") {
      await recordCookieUnknown();
      return upstreamError;
    }
    if (provider === "minimax-code" && ["upstream_outcome_unknown", "gateway_timeout"].includes(upstreamError.errorBody?.error?.code)) {
      await recordMinimaxUnknown();
      return upstreamError;
    }
    const retryAfterMs = Number.isFinite(upstreamError.resetsAtMs) ?
    Math.max(0, upstreamError.resetsAtMs - Date.now()) :
    null;
    const restatement = applyStatusRestatement({
      provider,
      status: upstreamError.statusCode,
      message: upstreamError.message,
      body: upstreamError.errorBody,
      retryAfterMs
    });
    if (restatement.ruleId) {
      const now = Date.now();
      const rateLimitEvidence = parseRestatedRateLimitEvidence({
        status: restatement.status,
        headers: response.headers,
        body: upstreamError.errorBody ?? upstreamError.message,
        now
      });
      upstreamError.statusCode = restatement.status;
      upstreamError.resetsAtMs = rateLimitEvidence?.resetAtMs ?? now + restatement.retryAfterMs;
      upstreamError.rateLimitEvidence = rateLimitEvidence;
      log?.info?.("STATUS_RESTATE", `${provider} ${restatement.fromStatus}→${restatement.status} (${restatement.ruleId})`);
    }
    return upstreamError;
  };

  let parsedError = null;
  if (!providerResponse.ok) {
    try {
      parsedError = await parseAndRestateError(providerResponse);
    } catch (error) {
      if (error?.name !== "AbortError") throw error;
      streamController.handleError(error);
      finishProviderRequest();
      finishActiveDashboardSession("error");
      finishTimeline("aborted", "abort", "error-body parse aborted");
      const aborted = createErrorResult(499, "Request aborted");
      // The SYNTX executor already marked this non-OK answer request-scoped (an
      // uncertain or accepted paid turn); an abort while it is parsed keeps that.
      if (isSyntxProvider(provider) && claudeRequestScoped) aborted.claudeRequestScoped = true;
      return earlyReturn({ ...aborted, attemptStartedAt: latestProviderAttemptStartedAt });
    }
  }

  // Handle 401/403 - try token refresh (skip for noAuth providers).
  // A provider may decline the refresh when the upstream refusal cannot be
  // answered by a fresh credential: a key minted from the same account carries
  // the same scope, so refreshing would only repeat the refusal with a
  // substituted credential. The refusal then surfaces as it arrived, with no
  // second attempt.
  const authFailure = parsedError?.statusCode === HTTP_STATUS.UNAUTHORIZED ||
  parsedError?.statusCode === HTTP_STATUS.FORBIDDEN;
  const refreshAfterAuthFailure = !claudeRequestScoped && authFailure && !executor.noAuth &&
  (isFunction(executor.shouldRefreshAfterAuthFailure)
    ? executor.shouldRefreshAfterAuthFailure(parsedError, providerResponse) !== false
    : true);
  if (refreshAfterAuthFailure) {
    try {
      await settleProviderAttemptDispatch(providerResponse, { success: false, reason: "fallback" });
      // Some custom executors wrap the mapped transport response. Release any
      // remaining ticket directly from the request coordinator before refresh;
      // unlike settleQuota(), this does not close the request terminal and a
      // refreshed physical dispatch may acquire a new ticket.
      if (quotaReservationActive) {
        await quotaReservation.settle({ success: false, reason: "fallback" });
      }
      await cancelResponseBody(providerResponse);
      if (providerSignal?.aborted) throw requestAbortError(providerSignal.reason);
      // Refresh and retry must use the same immutable route as the failed
      // request. The application injects its CAS-backed coordinator; standalone
      // open-sse callers retain one legacy refresh attempt without persistence.
      // In particular, strict-pool may never fall back to direct.
      // Only the caller wait races against `providerSignal` so an already-started
      // refresh and any persistence callback still finish if the caller detaches.
      const refreshOperation = isFunction(refreshCredentials)
        ? refreshCredentials({ signal: providerSignal, force: true })
        : (async () => {
          // Executor fallback only: the host's frozen refresh runtime reaches the
          // core refresh callbacks (Codex claim, xAI exchange). Absent, they
          // stay unreachable and the refresh fails closed.
          const refreshed = await executor.refreshCredentials(credentials, log, proxyOptions, { runtime: runtime.refreshRuntime });
          if (refreshed?.accessToken || refreshed?.copilotToken) {
            if (!providerSignal?.aborted) Object.assign(credentials, refreshed);
            if (onCredentialsRefreshed) {
              try { await onCredentialsRefreshed(refreshed); } catch (e) { log?.warn?.("TOKEN", `onCredentialsRefreshed failed: ${e.message}`); }
            }
          }
          return refreshed;
        })();
      const newCredentials = await raceCallerAbort(refreshOperation, providerSignal);
      if (providerSignal?.aborted) throw requestAbortError(providerSignal.reason);
      if (newCredentials?.accessToken || newCredentials?.copilotToken) {
        if (log?.line) log.line(reqTag, "🔑", `TOKEN REFRESHED · ${provider}/${cleanModel}`);
        Object.assign(credentials, newCredentials);
        try {
          const retryResult = await executeProvider();
          providerResponse = retryResult.response;
          providerUrl = retryResult.url;
          providerHeaders = retryResult.headers;
          finalBody = retryResult.transformedBody;
          claudeRequestScoped = retryResult.claudeRequestScoped === true;
          claudeFast = retryResult.claudeFast === true;
          captureExecutorToolNameMap(finalBody);
          terminalProvenance = retryResult.terminalProvenance || null;
          providerResponseFormat = retryResult.responseFormat || targetFormat;
          if (!providerResponse.ok) parsedError = await parseAndRestateError(providerResponse);
        } catch (error) {
          if (isQuotaDispatchUnavailable(error)) {
            finishProviderRequest();
            finishActiveDashboardSession("error");
            finishTimeline("error", "error", "quota capacity unavailable after refresh");
            return earlyReturn({ ...quotaUnavailable(error.reason), attemptStartedAt: latestProviderAttemptStartedAt });
          }
          if (error?.name === "AbortError") throw error;
          log?.warn?.("TOKEN", `${provider.toUpperCase()} | retry after refresh failed`);
        }
      } else {
        log?.warn?.("TOKEN", `${provider.toUpperCase()} | refresh failed`);
      }
    } catch (error) {
      if (isQuotaDispatchUnavailable(error)) {
        finishProviderRequest();
        finishActiveDashboardSession("error");
        finishTimeline("error", "error", "quota capacity unavailable after refresh");
        return earlyReturn({ ...quotaUnavailable(error.reason), attemptStartedAt: latestProviderAttemptStartedAt });
      }
      if (error?.name === "AbortError" || providerSignal?.aborted) {
        const abortError = error?.name === "AbortError" ? error : requestAbortError(providerSignal?.reason);
        streamController.handleError(abortError);
        finishTimeline("aborted", "abort", "token refresh aborted");
        return earlyReturn({ ...createErrorResult(499, "Request aborted"), attemptStartedAt: latestProviderAttemptStartedAt });
      }
      log?.warn?.("TOKEN", `${provider.toUpperCase()} | refresh failed`);
    }
  }

  // Provider returned error
  if (!providerResponse.ok) {
    // Anthropic thinking-signature recovery, before any cooldown/fallback
    // accounting. On the exact `400 Invalid signature in thinking block`:
    // first retry with historical thinking omitted and the active tool-use cycle
    // preserved (OmniRoute #7906); if that same error remains, or nothing
    // historical could be stripped, retry once more with all thinking removed and
    // extended thinking off (OmniRoute #20063). Any other failure flows through.
    const recoveryBase = translatedBody;
    for (const stripThinking of [stripHistoricalThinkingForSignatureRecovery, stripAllThinkingForSignatureRecovery]) {
      if (
      !providerResponse.ok && !claudeRequestScoped && !providerSignal?.aborted &&
      isAnthropicThinkingSignatureError({ provider, status: parsedError.statusCode, message: parsedError.message }))
      {
        const recoveryBody = stripThinking(recoveryBase);
        if (recoveryBody === recoveryBase) continue;
        translatedBody = recoveryBody;
        if (passthrough && clientTool === "claude") anchorClaudeCache(translatedBody, provider, { messageCacheTtl: claudeCacheTtl });
        try {
          const retry = await executeProvider();
          providerResponse = retry.response;
          providerUrl = retry.url;
          providerHeaders = retry.headers;
          finalBody = retry.transformedBody;
          claudeRequestScoped = retry.claudeRequestScoped === true;
          claudeFast = retry.claudeFast === true;
          captureExecutorToolNameMap(finalBody);
          reqLogger.logTargetRequest(providerUrl, providerHeaders, finalBody);
          if (providerResponse.ok) {
            log?.info?.("THINKING_SIGNATURE", `Recovered ${provider}/${cleanModel} after a thinking-signature retry`);
          } else {
            parsedError = await parseAndRestateError(providerResponse);
          }
        } catch (error) {
          if (error?.name === "AbortError") {
            streamController.handleError(error);
            finishProviderRequest();
            finishActiveDashboardSession("error");
            finishTimeline("aborted", "abort", "thinking-signature retry aborted");
            return earlyReturn({ ...createErrorResult(499, "Request aborted"), attemptStartedAt: latestProviderAttemptStartedAt });
          }
          // Retry itself errored non-abort: fall through with the original error.
        }
      }
    }

    // Recovery succeeded: the OK path below handles the streamed response and
    // releases the slot only once it has been delivered.
    if (!providerResponse.ok) {
      return earlyReturn(await finalizeUpstreamFailure({
        runtime, log, reqTag, provider, connectionId, cleanModel, requestedModel, credentials, proxyOptions,
        parsedError, providerResponse, providerUrl, claudeRequestScoped, comboNoLog, requestStartTime,
        body, stream, finalBody, translatedBody, pxpipeSummary, latestProviderAttemptStartedAt,
        finishProviderRequest, finishActiveDashboardSession, settleQuota, finishTimeline, createErrorResult,
      }));
    }
  }
  return {
    returned: false,
    providerResponse,
    providerUrl,
    providerHeaders,
    finalBody,
    terminalProvenance,
    providerResponseFormat,
    claudeRequestScoped,
    claudeFast,
    translatedBody,
    executeProvider,
    getLatestProviderAttemptStartedAt: () => latestProviderAttemptStartedAt,
  };
}
