/**
 * Response-routing stage of the chat core: the tail of `runChatCore` that hands
 * an upstream provider response to the forced-SSE→JSON, non-streaming or
 * streaming handler and finalizes what that handler produced.
 *
 * Moved verbatim out of `runChatCore`. Every branch condition, await, order and
 * log line is unchanged, and so is the trackDone/appendLog/pending/quota/
 * billing-epoch/abort/onStreamAbandoned flow. Nothing here keeps module state:
 * the host runtime arrives explicitly, the cookie accounting flags are read
 * through the getters the caller passes (the stream can still complete them
 * while these callbacks run), and the one value the caller reads back — the
 * streaming abandon hook — is handed over through `setAbandonStreamingDetail`.
 *
 * @module open-sse/handlers/chatCore/responseRouting
 */
import { FORMATS } from "../../translator/formats.js";
import { handleForcedSSEToJson } from "./sseToJsonHandler.js";
import { handleNonStreamingResponse } from "./nonStreamingHandler.js";
import { handleStreamingResponse, buildOnStreamComplete } from "./streamingHandler.js";

// SSE dialects without `choices[].delta`: only the buffered converter reads them.
const BUFFERED_ONLY_SSE_FORMATS = new Set([
FORMATS.OPENAI_RESPONSES,
FORMATS.CLAUDE]
);

/**
 * Dispatch the upstream provider response and finalize the result.
 *
 * @param {object} input
 * @param {import("./runtime.js").ChatCoreRuntime} input.runtime - Injected host runtime,
 *   passed explicitly to every handler this stage calls.
 * @param {object} input.sharedCtx - Shared handler context built by `runChatCore`.
 * @param {Response} input.providerResponse - The upstream provider response.
 * @param {string} input.providerResponseFormat - Format the provider answered in.
 * @param {string} input.sourceFormat - Format the client asked for.
 * @param {?object} input.clientRawRequest - Raw client request; only `endpoint` is read.
 * @param {boolean} input.isCompactRequest - Whether this is a compact request.
 * @param {boolean} input.clientRequestedStreaming - Whether the client asked for a stream.
 * @param {boolean} input.clientRequestedNonStreaming - Whether the client explicitly asked for JSON.
 * @param {boolean} input.providerRequiresStreaming - Whether the provider only streams.
 * @param {boolean} input.streamWasOmitted - Whether the client body omitted `stream`.
 * @param {boolean} input.stream - Resolved stream flag; only this stage's routing reads it.
 * @param {?string} input.userAgent - Client user agent.
 * @param {object} input.reqLogger - Request logger handed to the handlers.
 * @param {?Map} input.toolNameMap - Tool name map for the routed model.
 * @param {boolean} input.claudeCloaked - Whether Claude tool names were cloaked.
 * @param {object} input.streamController - Stream controller for disconnect/error callbacks.
 * @param {object} input.credentials - Request credentials.
 * @param {AbortSignal} input.providerSignal - Composed provider abort signal.
 * @param {string} input.provider - Provider id.
 * @param {?object} input.log - Unified logger supplied by the host.
 * @param {boolean} input.claudeFast - Claude fast-path flag, settled before dispatch.
 * @param {() => void} input.trackDone - Releases the concurrency slot and the dashboard session.
 * @param {(extra: object) => Promise<void>} input.appendLog - Appends a request-log line.
 * @param {(result: object) => Promise<object>} input.finalizeResponse - Applies model echo, masking and the compression header.
 * @param {(result: object) => Promise<object>} input.finalizeBufferedResult - Settles a buffered result's terminal.
 * @param {(error: unknown) => Promise<object>} input.failPostResponseHandling - Builds the result for a handler failure.
 * @param {() => Promise<void>} input.recordCookieUnknown - Records the single unknown receipt.
 * @param {(success: boolean, reason: string) => Promise<object>} input.settleQuota - Quota settlement.
 * @param {() => boolean} input.getCookieAccepted - Live cookie-accepted flag.
 * @param {() => boolean} input.getSelectedAccepted - Live selected-provider accepted flag.
 * @param {() => boolean} input.getCookieCompleted - Live cookie-completed flag; the stream sets it.
 * @param {(abandon: Function) => void} input.setAbandonStreamingDetail - Registers the abandon hook the caller's disconnect/error callbacks use.
 * @returns {Promise<object>} Exactly what `runChatCore` returned.
 */
export async function routeProviderResponse({
  runtime, sharedCtx, providerResponse, providerResponseFormat, sourceFormat, clientRawRequest,
  isCompactRequest, clientRequestedStreaming, clientRequestedNonStreaming, providerRequiresStreaming,
  streamWasOmitted, stream: initialStream, userAgent, reqLogger, toolNameMap, claudeCloaked,
  streamController, credentials, providerSignal, provider, log, claudeFast,
  trackDone, appendLog, finalizeResponse, finalizeBufferedResult, failPostResponseHandling,
  recordCookieUnknown, settleQuota,
  getCookieAccepted, getSelectedAccepted, getCookieCompleted, setAbandonStreamingDetail,
}) {
  // The forced-SSE path can downgrade a stream-only provider's JSON completion
  // to the non-streaming handler below; nothing outside this stage reads it.
  let stream = initialStream;

  // Provider forced streaming, or answered with SSE the non-stream handler
  // cannot parse, but the client wants JSON. Compact requests keep their own
  // path: their result is not a completed Responses stream.
  const unrequestedSSE = !isCompactRequest && BUFFERED_ONLY_SSE_FORMATS.has(providerResponseFormat) &&
    (providerResponse.headers.get("content-type") || "").includes("text/event-stream");
  if (!clientRequestedStreaming && (providerRequiresStreaming || unrequestedSSE)) {
    try {
      const result = await handleForcedSSEToJson({ ...sharedCtx, runtime, providerResponse, sourceFormat, targetFormat: providerResponseFormat, toolNameMap, trackDone, appendLog, signal: providerSignal, credentials });
      if (result) return await finalizeResponse(await finalizeBufferedResult(result));
      // Compatible chat clients that omit stream — or explicitly ask for
      // `stream: false` — expect JSON, even if a stream-only provider
      // unexpectedly answered with a JSON completion. The upstream request
      // already went out with the provider-required `stream: true`, so only
      // the client-facing response changes here: the coherent JSON
      // completion replaces the SSE an empty terminal used to produce.
      // Other endpoint contracts stay on their existing paths.
      const path = String(clientRawRequest?.endpoint || "").split(/[?#]/, 1)[0].replace(/\/+$/, "");
      const clientAskedForJson = streamWasOmitted || clientRequestedNonStreaming;
      if (sourceFormat === FORMATS.OPENAI && path.endsWith("/v1/chat/completions") &&
          clientAskedForJson && (providerResponse.headers.get("content-type") || "").toLowerCase().includes("application/json")) {
        stream = false;
      }
    } catch (error) {
      return failPostResponseHandling(error);
    }
  }

  // True non-streaming response. When the client asked for streaming but the
  // provider forced non-streaming upstream, synthesize SSE bytes from the JSON
  // body inside handleNonStreamingResponse so the SSE client contract holds.
  if (!stream) {
    const streamToClient = clientRequestedStreaming === true;
    try {
      const result = await handleNonStreamingResponse({ ...sharedCtx, runtime, stream, providerResponse, sourceFormat, targetFormat: providerResponseFormat, reqLogger, toolNameMap, claudeCloaked, trackDone, appendLog, streamToClient, signal: providerSignal, credentials });
      return await finalizeResponse(await finalizeBufferedResult(result));
    } catch (error) {
      return failPostResponseHandling(error);
    }
  }

  // Streaming response
  const callbacks = buildOnStreamComplete({ ...sharedCtx, runtime, credentials });
  const { onCoherentTerminal, streamDetailId } = callbacks;
  const onStreamAbandoned = (reason, snapshot) => {
    if ((getCookieAccepted() && !getCookieCompleted()) || getSelectedAccepted()) {
      void recordCookieUnknown();
      // Partial token estimates are not a second, measured usage event.
      return callbacks.onStreamAbandoned(reason, snapshot ? { ...snapshot, usage: null } : null);
    }
    return callbacks.onStreamAbandoned(reason, snapshot);
  };
  const settleCookieStream = (args) => {
    if (getCookieCompleted() && !args[0]?.upstreamError) return callbacks.onStreamComplete(...args);
    void recordCookieUnknown();
    return callbacks.onStreamAbandoned("unknown_outcome");
  };
  const onStreamComplete = (...args) => {
    // A selected provider already returned HTTP 2xx. An in-band upstream error
    // is the one unknown receipt. A coherent finish keeps its ordinary usage row.
    if (!getCookieAccepted() && getSelectedAccepted() && args[0]?.upstreamError) {
      void recordCookieUnknown();
      return callbacks.onStreamAbandoned("unknown_outcome");
    }
    if (!getCookieAccepted()) return callbacks.onStreamComplete(...args);
    if (args[0]?.upstreamError) return settleCookieStream(args);
    // The stream transform's flush calls this first and only then, in the same synchronous
    // flush, fires the deferred coherent-terminal success (stream.js upstreamTerminal.finalize),
    // which sets cookieCompleted. Decide one microtask later so a coherent success keeps its
    // ordinary usage row and only an incoherent end becomes the single unknown receipt.
    queueMicrotask(() => {
      try { settleCookieStream(args); } catch { log?.warn?.("USAGE", `${provider} stream accounting not recorded`); }
    });
  };
  setAbandonStreamingDetail(onStreamAbandoned);
  try {
    const result = await handleStreamingResponse({ ...sharedCtx, runtime, providerResponse, sourceFormat, targetFormat: providerResponseFormat, userAgent, reqLogger, toolNameMap, claudeCloaked, streamController, onStreamComplete, onStreamAbandoned, onCoherentTerminal, streamDetailId, signal: providerSignal, credentials });
    if (getCookieAccepted()) {
      // Carry accepted-work provenance as internal metadata. The public success/early-EOF
      // consumer still needs the narrowly scoped repair recorded in the #2034 report.
      result.upstreamPartialOutput = true;
      result.response.upstreamPartialOutput = true;
      if (!result?.success) await recordCookieUnknown();
    }
    if (!result?.success) await settleQuota(false, "stream_error");
    return await finalizeResponse(claudeFast ? { ...result, claudeFast, claudeRequestScoped: !result.success } : result);
  } catch (error) {
    return failPostResponseHandling(error);
  }
}
