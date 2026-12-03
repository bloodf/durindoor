/**
 * Upstream-failure stage of the chat core: the terminal handling of a provider
 * response that is still not OK after token refresh and thinking-signature
 * recovery.
 *
 * Moved verbatim out of `runChatCore`. Every runtime call keeps its arguments,
 * order, await vs fire-and-forget and `.catch(() => {})` handling.
 *
 * @module open-sse/handlers/chatCore/upstreamFailure
 */
import { githubRateLimit } from "./githubRateLimit.js";
import { getKimiTemporaryRateLimitResetAt } from "./kimiQuotaRecovery.js";
import { buildRequestDetail, extractRequestConfig } from "./requestDetail.js";
import { getUsageForProvider } from "../../services/usage.js";
import { checkFallbackError } from "../../services/accountFallback.js";
import { learnRequestCapFromBody } from "../../services/learnedRequestCap.js";
import { HTTP_STATUS } from "../../config/runtimeConfig.js";
import { formatProviderError, getClientStatusFromError } from "../../utils/error.js";
import { maskSensitiveUrl } from "../../utils/requestLogger.js";

/**
 * Finish a failed upstream attempt: release tracking and quota, persist the
 * GitHub rate-limit snapshot, derive the Kimi reset deadline, log the failure,
 * save the request detail and build the error result.
 *
 * @param {object} input
 * @param {import("./runtime.js").ChatCoreRuntime} input.runtime - Injected host runtime.
 * @param {?object} input.log - Request logger.
 * @param {string} input.reqTag - Console tag of the request.
 * @param {string} input.provider - Provider id.
 * @param {string} input.connectionId - Provider connection id.
 * @param {string} input.cleanModel - Routed model id.
 * @param {string} input.requestedModel - Model id the client asked for.
 * @param {object} input.credentials - Request credentials.
 * @param {object} input.proxyOptions - Proxy options for side requests.
 * @param {object} input.parsedError - Parsed and restated upstream error.
 * @param {Response} input.providerResponse - The failed upstream response.
 * @param {?string} input.providerUrl - Upstream URL, for the error log line.
 * @param {boolean} input.claudeRequestScoped - Whether the attempt was request-scoped.
 * @param {boolean} input.comboNoLog - Combo log suppression flag.
 * @param {number} input.requestStartTime - Request start in ms since epoch.
 * @param {object} input.body - Client request body.
 * @param {boolean} input.stream - Whether the client asked for a stream.
 * @param {?object} input.finalBody - Body the executor sent upstream.
 * @param {?object} input.translatedBody - Translated request body.
 * @param {?object} input.pxpipeSummary - pxpipe compression summary.
 * @param {?number} input.latestProviderAttemptStartedAt - Start of the latest attempt.
 * @param {() => void} input.finishProviderRequest - Pending-request finisher.
 * @param {(status: string) => void} input.finishActiveDashboardSession - Dashboard session finisher.
 * @param {(success: boolean, reason: string) => Promise<void>} input.settleQuota - Quota settlement.
 * @param {(status: string, type: string, summary: string) => void} input.finishTimeline - Timeline finisher.
 * @param {Function} input.createErrorResult - Source-format error result builder.
 * @returns {Promise<object>} The error result returned by `runChatCore`.
 */
export async function finalizeUpstreamFailure({
  runtime, log, reqTag, provider, connectionId, cleanModel, requestedModel, credentials, proxyOptions,
  parsedError, providerResponse, providerUrl, claudeRequestScoped, comboNoLog, requestStartTime,
  body, stream, finalBody, translatedBody, pxpipeSummary, latestProviderAttemptStartedAt,
  finishProviderRequest, finishActiveDashboardSession, settleQuota, finishTimeline, createErrorResult,
}) {
  finishProviderRequest();
  finishActiveDashboardSession("error");
  await settleQuota(false, "upstream_error");
  let { statusCode, message, resetsAtMs, rateLimitEvidence, errorBody, antigravityQuotaSignal, noQuotaMetadata } = parsedError;
  if (provider === "github" && providerResponse.status === 429 && connectionId) {
    try {
      await runtime.updateProviderConnection(connectionId, { providerSpecificData: { lastRateLimit: githubRateLimit(providerResponse.headers) } }, {
        shouldCommitConnection: (connection) => connection.provider === "github",
      });
    } catch {
      log?.warn?.("RATE_LIMIT", "Could not save GitHub rate limit");
    }
  }

  // Kimi docs classify exhausted membership windows as 403. Confirm the
  // rolling 5-hour window is empty while weekly quota remains before
  // attaching a temporary model-scoped reset deadline.
  if (
  statusCode === HTTP_STATUS.FORBIDDEN && (
  provider === "kimi-coding" || provider === "kimi-coding-apikey") &&
  ["k3", "k3-256k", "kimi-for-coding", "kimi-for-coding-highspeed"].includes(cleanModel) &&
  /billing cycle|5-hour usage limit/i.test(message))
  {
    try {
      // Dispatch usage for the provider that actually served the request.
      // The quota handler is registered per Coding provider id
      // (kimi-coding, kimi-coding-apikey); the Kimi Platform id `kimi`
      // has no usage handler at all, so overriding the provider here
      // silently dropped the quota snapshot and lost the reset deadline.
      const usage = await getUsageForProvider({ ...credentials, provider }, proxyOptions);
      const resetAt = getKimiTemporaryRateLimitResetAt(usage);
      if (resetAt) resetsAtMs = new Date(resetAt).getTime();
    } catch {
      // Preserve normal forbidden handling when the usage API is unavailable.
    }
  }
  runtime.appendRequestLog({ model: cleanModel, provider, connectionId, status: `FAILED ${statusCode}` }).catch(() => { });
  runtime.saveRequestDetail(buildRequestDetail({
    comboNoLog,
  provider, model: cleanModel, connectionId,
  latency: { ttft: 0, total: Date.now() - requestStartTime },
  tokens: { prompt_tokens: 0, completion_tokens: 0 },
  request: extractRequestConfig(body, stream),
  providerRequest: finalBody || translatedBody || null,
  response: { error: message, status: statusCode, thinking: null },
  pxpipe: pxpipeSummary,
  status: "error"
  })).catch(() => { });
  // Most 429s send no cooldown hint at all (e.g. Z.AI/GLM carries neither
  // Retry-After nor a retry_after body field). Fall back to the cooldown
  // checkFallbackError already computes from ERROR_RULES, so an
  // OpenAI-compatible client gets a usable Retry-After instead of guessing
  // with its own short generic backoff. Terminal states (billing/credit
  // exhausted) still cool the account down but must not advertise a retry.
  // Scoped to 429: other statuses (e.g. Kimi's usage-derived 403) already
  // have their own deliberate resetsAtMs handling above, including leaving
  // it undefined on purpose when no real reset is known.
  if (!claudeRequestScoped && statusCode === HTTP_STATUS.RATE_LIMITED && !Number.isFinite(resetsAtMs)) {
  const { cooldownMs, terminal } = checkFallbackError({
    status: statusCode, errorText: message, provider, model: cleanModel,
  });
  if (!terminal && Number.isFinite(cooldownMs) && cooldownMs > 0) {
    resetsAtMs = Date.now() + cooldownMs;
  }
  }
  // Some providers (e.g. TokenRouter) state their ceiling in the 429 body
  // prose instead of rate-limit headers, so rpmLimiter.js never learns it
  // and keeps racing into the same cap. Learn it here and pace future
  // selection for this connection under it (#13895 upstream).
  if (!claudeRequestScoped && statusCode === HTTP_STATUS.RATE_LIMITED && connectionId) {
  try {
    learnRequestCapFromBody(connectionId, errorBody ?? message);
  } catch {
    // Learning a pacing hint must never break error handling.
  }
  }
  const errMsg = formatProviderError(new Error(message), provider, requestedModel, statusCode);

  if (log?.errorLine) {
  const urlStr = providerUrl ? `\n    URL: ${maskSensitiveUrl(providerUrl)}` : "";
  log.errorLine(reqTag, "✗", `ERROR ${statusCode} · ${provider}/${cleanModel} · ${Date.now() - requestStartTime}ms${urlStr}\n    ${errMsg}`);
  }
  finishTimeline("error", "error", errMsg);
  return {
  ...createErrorResult(statusCode, errMsg, resetsAtMs, errorBody, rateLimitEvidence, credentials, getClientStatusFromError(statusCode, errorBody ?? message)),
  antigravityQuotaSignal,
  noQuotaMetadata,
  claudeRequestScoped,
  attemptStartedAt: latestProviderAttemptStartedAt,
  headers: providerResponse.headers,
  };
}
