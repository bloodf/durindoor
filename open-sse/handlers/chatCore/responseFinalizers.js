/**
 * Response-finalizer stage of the chat core: the per-request closures that
 * `runChatCore` hands to the response-routing stage (`routeProviderResponse`)
 * to log, release and finalize whatever a terminal handler produced.
 *
 * Moved verbatim out of `runChatCore` (appendLog, trackDone,
 * finalizeBufferedResult, failPostResponseHandling, finalizeResponse). Every
 * await, branch, order and returned identity is unchanged:
 *
 *  - quota settlement is awaited before the stream controller and the
 *    timeline are closed, so a buffered caller that treats resolution as
 *    cancellation acknowledgement never races a still-active ticket; the
 *    once/compare-and-set guard stays inside the caller's `settleQuota`;
 *  - the cookie/selected-provider accepted flags are read through live getters
 *    at call time, because the dispatch and stream stages still flip them;
 *  - a failed result after accepted work records the single unknown receipt
 *    and is marked `upstreamPartialOutput` on both the result and its Response;
 *  - Claude fast-path failures carry `claudeRequestScoped`;
 *  - finalizeResponse applies Codex echo, then Claude echo, then response
 *    masking, then the compression header, and each step returns its input
 *    unchanged when it has nothing to do.
 *
 * State ownership: this module keeps no state. Quota, cookie, timeline,
 * dashboard and stream-controller state stay with `runChatCore`; the factory
 * only closes over the ports it is given. `withCompressionHeader` lives in
 * `chatCore.js` and is passed in, so nothing here imports the owner back.
 *
 * @module open-sse/handlers/chatCore/responseFinalizers
 */
import { HTTP_STATUS } from "../../config/runtimeConfig.js";
import { classifyQuotaTerminalReason } from "../../utils/quotaTerminalReason.js";
import { applyClaudeResponseModelEcho, applyResponseModelEcho } from "../../services/responseModelEcho.js";
import { applyResponseMasking } from "../../services/responseMasking.js";

/**
 * @typedef {object} ChatResponseFinalizers
 * @property {(extra: object) => Promise<void>} appendLog - Appends one request-log
 *   line tagged with model/provider/connection; a rejected write is swallowed.
 * @property {() => void} trackDone - Releases the concurrency slot and closes the
 *   dashboard session as "done".
 * @property {(result: object) => Promise<object>} finalizeBufferedResult - Settles a
 *   buffered handler result's quota terminal, then closes the controller and timeline.
 * @property {(error: unknown) => Promise<object>} failPostResponseHandling - Settles
 *   and closes after a handler failure and builds the 499/502 result.
 * @property {(result: object) => Promise<object>} finalizeResponse - Applies Codex
 *   echo, Claude echo, response masking and the compression header.
 */

/**
 * Build the response finalizers for one request.
 *
 * `runChatCore` builds these once per request, after `dispatchProviderRequest`
 * and the echo-model resolution, and hands them to `routeProviderResponse`.
 * There is no other copy of these closures in `chatCore.js`:
 *
 * ```js
 * const { appendLog, trackDone, finalizeBufferedResult, failPostResponseHandling, finalizeResponse } =
 *   createChatResponseFinalizers({
 *     runtime, cleanModel, provider, connectionId, claudeFast, compressionHeaderValue,
 *     contentMasking, log, responsesEchoModel, claudeEchoModel, providerSignal,
 *     streamController, finishProviderRequest, finishActiveDashboardSession, finishTimeline,
 *     settleQuota, recordCookieUnknown, createErrorResult, withCompressionHeader,
 *     getCookieAccepted: () => cookieAccepted,
 *     getSelectedAccepted: () => selectedAccepted,
 *   });
 * ```
 *
 * @param {object} input
 * @param {import("./runtime.js").ChatCoreRuntime} input.runtime - Injected host runtime;
 *   only `appendRequestLog` is called.
 * @param {string} input.cleanModel - Routed model id written to request logs.
 * @param {string} input.provider - Provider id written to request logs.
 * @param {string} input.connectionId - Connection id written to request logs.
 * @param {boolean} input.claudeFast - Claude fast-path flag, settled before dispatch.
 * @param {?string} input.compressionHeaderValue - X-DurinDoor-Compression value, or null.
 * @param {?object} input.contentMasking - Response masking setting.
 * @param {?object} input.log - Unified logger supplied by the host.
 * @param {?string} input.responsesEchoModel - Codex Responses echo model, or null.
 * @param {?string} input.claudeEchoModel - Claude echo model, or null.
 * @param {?AbortSignal} input.providerSignal - Composed provider abort signal.
 * @param {{handleError: (error: Error) => void, handleComplete: () => void}} input.streamController
 *   - Request stream controller.
 * @param {() => void} input.finishProviderRequest - Idempotent pending/concurrency release.
 * @param {(status: string) => void} input.finishActiveDashboardSession - Idempotent dashboard close.
 * @param {(status: string, type: ?string, summary: ?string) => void} input.finishTimeline
 *   - Proxy-timeline terminal recorder.
 * @param {(success: boolean, reason: string) => Promise<object>} input.settleQuota
 *   - Once/CAS durable quota settlement owned by `runChatCore`.
 * @param {() => Promise<void>} input.recordCookieUnknown - Records the single unknown receipt.
 * @param {(status: number, message: string) => object} input.createErrorResult
 *   - Source-format error result builder.
 * @param {(result: object, headerValue: ?string) => object} input.withCompressionHeader
 *   - `chatCore.js` compression-header stamper, passed in to avoid a cycle.
 * @param {() => boolean} input.getCookieAccepted - Live cookie-accepted flag.
 * @param {() => boolean} input.getSelectedAccepted - Live selected-provider accepted flag.
 * @param {typeof applyResponseModelEcho} [input.applyResponseModelEcho] - Codex echo step;
 *   defaults to the canonical service.
 * @param {typeof applyClaudeResponseModelEcho} [input.applyClaudeResponseModelEcho] - Claude
 *   echo step; defaults to the canonical service.
 * @param {typeof applyResponseMasking} [input.applyResponseMasking] - Masking step;
 *   defaults to the canonical service.
 * @returns {ChatResponseFinalizers}
 */
export function createChatResponseFinalizers({
  runtime, cleanModel, provider, connectionId, claudeFast, compressionHeaderValue, contentMasking, log,
  responsesEchoModel, claudeEchoModel, providerSignal, streamController,
  finishProviderRequest, finishActiveDashboardSession, finishTimeline, settleQuota, recordCookieUnknown,
  createErrorResult, withCompressionHeader, getCookieAccepted, getSelectedAccepted,
  applyResponseModelEcho: applyCodexEcho = applyResponseModelEcho,
  applyClaudeResponseModelEcho: applyClaudeEcho = applyClaudeResponseModelEcho,
  applyResponseMasking: applyMasking = applyResponseMasking,
}) {
  const required = {
    runtime, streamController, finishProviderRequest, finishActiveDashboardSession, finishTimeline,
    settleQuota, recordCookieUnknown, createErrorResult, withCompressionHeader, getCookieAccepted,
    getSelectedAccepted, applyCodexEcho, applyClaudeEcho, applyMasking,
  };
  for (const [name, value] of Object.entries(required)) {
    if (value == null) throw new TypeError(`createChatResponseFinalizers: missing ${name}`);
  }
  const accepted = () => getCookieAccepted() || getSelectedAccepted();

  const appendLog = (extra) => runtime.appendRequestLog({ model: cleanModel, provider, connectionId, ...extra }).catch(() => {});
  // Release the concurrency slot when the request completes (covers streaming + non-streaming + disconnect)
  const trackDone = () => {
    finishProviderRequest();
    finishActiveDashboardSession("done");
  };
  const finalizeBufferedResult = async (result) => {
    if (accepted() && !result?.success) {
      await recordCookieUnknown();
      result.upstreamPartialOutput = true;
      result.response.upstreamPartialOutput = true;
    }
    if (!result?.success && result?.quotaTerminalReason) {
      const error = new Error(result.quotaTerminalReason);
      error.name = result.quotaTerminalReason === "abort" ?
      "AbortError" :
      result.quotaTerminalReason === "timeout" ? "TimeoutError" : "Error";
      // Buffered callers (including fusion panels) treat handler resolution as
      // cancellation acknowledgement. Persist the release before resolving so
      // a subsequent fallback/judge cannot race the still-active ticket.
      await settleQuota(false, result.quotaTerminalReason);
      streamController.handleError(error);
      finishTimeline(result.quotaTerminalReason === "abort" ? "aborted" : "error", result.quotaTerminalReason === "abort" ? "abort" : "error", result.quotaTerminalReason);
    } else {
      // A trusted coherent terminal already committed through
      // onRequestSuccess. Otherwise this closes the response as malformed.
      await settleQuota(false, "malformed_terminal");
      streamController.handleComplete();
      finishTimeline(result?.success ? "ok" : "error", result?.success ? null : "error", result?.success ? null : "malformed terminal");
    }
    return claudeFast && !result?.success ? { ...result, claudeRequestScoped: true } : result;
  };
  const failPostResponseHandling = async (error) => {
    if (accepted()) await recordCookieUnknown();
    const reason = classifyQuotaTerminalReason(error, { providerSignal });
    const aborted = reason === "abort";
    // Await the durable terminal before closing the request controller. The
    // controller invokes the same transition as a safety net, and the local
    // compare-and-set keeps the duplicate callback harmless.
    await settleQuota(false, reason);
    streamController.handleError(error instanceof Error ? error : new Error("provider response handling failed"));
    finishTimeline(aborted ? "aborted" : "error", aborted ? "abort" : "error", "failed to process provider response");
    const result = createErrorResult(aborted ? 499 : HTTP_STATUS.BAD_GATEWAY,
      aborted ? "Request aborted" : "Failed to process provider response");
    if (accepted()) {
      result.upstreamPartialOutput = true;
      result.response.upstreamPartialOutput = true;
    }
    return withCompressionHeader(claudeFast ? { ...result, claudeRequestScoped: true } : result, compressionHeaderValue);
  };
  const finalizeResponse = async (result) => {
    const codexEchoed = await applyCodexEcho(result, responsesEchoModel);
    // Response masking (#1479) runs last so it sees the exact client bytes.
    // Off returns the result untouched; warn passes bytes through unchanged.
    const masked = await applyMasking(
      applyClaudeEcho(codexEchoed, claudeEchoModel),
      contentMasking,
      log,
    );
    return withCompressionHeader(masked, compressionHeaderValue);
  };

  return { appendLog, trackDone, finalizeBufferedResult, failPostResponseHandling, finalizeResponse };
}
