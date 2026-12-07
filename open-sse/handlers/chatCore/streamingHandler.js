import { RESPONSES_ITEM } from "../../translator/schema/blocks.js";
import { FORMATS } from "../../translator/formats.js";
import { isDeepSeekFamilyModel } from "../../utils/dsmlToolCalls.js";
import { needsTranslation } from "../../translator/index.js";
import { createSSETransformStreamWithLogger, createPassthroughStreamWithLogger } from "../../utils/stream.js";
import { createSseFrameReader } from "../../utils/sseFrames.js";
import { createUpstreamStartGate, pipeWithDisconnect } from "../../utils/streamHandler.js";
import { PROVIDERS } from "../../config/providers.js";
import { HTTP_STATUS, SSE_KEEPALIVE_MS, STREAM_STALL_TIMEOUT_MS } from "../../config/runtimeConfig.js";
import { buildAbortedResponsesTerminalBytes } from "../../utils/responsesStreamHelpers.js";
import { buildStreamErrorBytes } from "../../utils/streamHelpers.js";
import { ANTHROPIC_PING_FRAME } from "../../utils/earlyStreamKeepalive.js";
import { createTerminalTracker } from "../../utils/streamTerminal.js";
import { trackStreamTokenLimit } from "../../utils/streamContentPeek.js";
import { createEmptyTerminalGuard } from "../../utils/emptyStreamTerminal.js";
import { buildRequestDetail, extractRequestConfig, saveUsageStats, formatDoneLine } from "./requestDetail.js";
import { SSE_HEADERS_CORS as SSE_HEADERS } from "../../utils/sseConstants.js";
import { resolvedModelHeaders } from "../../utils/routeResponseHeaders.js";
import { createErrorResult as createFormattedErrorResult, credentialErrorSecrets, readBoundedResponseText, sanitizeErrorMessage, sanitizeStructuredErrorBody } from "../../utils/error.js";
import { attachClientFrameTap, finishTrace } from "./proxyTimeline.js";
import { recordModelSpeed, SPEED_MODE } from "../../services/modelSpeed.js";
import { CLAUDE_STOP, GEMINI_FINISH, OPENAI_FINISH } from "../../translator/schema/finishReasons.js";
import { sseChunk } from "../../utils/sse.js";
import { SSE_DONE } from "../../utils/sseConstants.js";

// Codex returns Responses API SSE → which client format to translate INTO, by request sourceFormat.
// Gemini-family all map to ANTIGRAVITY decoder; unknown sources fall back to OPENAI.
import { isFunction, isRecord } from "../../utils/typeChecks.js";
import { classifyStreamAbandonReason, isRequestScopedStreamError } from "../../utils/streamLifecycle.js";
const CODEX_SOURCE_TO_TARGET = {
  [FORMATS.OPENAI_RESPONSES]: FORMATS.OPENAI_RESPONSES,
  [FORMATS.CLAUDE]: FORMATS.CLAUDE,
  [FORMATS.ANTIGRAVITY]: FORMATS.ANTIGRAVITY,
  [FORMATS.GEMINI]: FORMATS.ANTIGRAVITY,
  [FORMATS.GEMINI_CLI]: FORMATS.ANTIGRAVITY
};

function hasOutputTokens(usage) {
  const count = Number(
    usage?.completion_tokens ?? usage?.output_tokens ?? usage?.candidatesTokenCount ?? 0
  );
  return Number.isFinite(count) && count > 0;
}

// Match the existing cooldown classification; a previously reported error is
// already visible to the client and must not be replaced by an empty error.
function isEmptyCompletion(content, usage, summary) {
  return !content?.upstreamError && !summary?.hasTokenLimitTerminal && summary?.providerResponse?.stop_reason !== CLAUDE_STOP.REFUSAL &&
    !content?.content?.trim?.() && !content?.hadToolCalls && !content?.hasSnapshotOutput &&
    !content?.thinking?.trim?.() && !hasOutputTokens(usage);
}

// Missing usage stays null. A measured 0 is the empty-stream path, not this warning.
function measuredOutputTokens(usage) {
  if (!isRecord(usage)) return null;
  const raw = usage.completion_tokens ?? usage.output_tokens ?? usage.candidatesTokenCount;
  if (raw == null) return null;
  const count = Number(raw);
  return Number.isFinite(count) ? count : null;
}

const LOW_OUTPUT_TOKEN_LIMIT = 50;
const LOW_OUTPUT_TOOL_FLOOR = 5;

function warnMeasuredLowToolOutput({ provider, model, usage, tools }) {
  const outTokens = measuredOutputTokens(usage);
  if (outTokens == null || outTokens <= 0 || outTokens >= LOW_OUTPUT_TOKEN_LIMIT) return;
  if (!Array.isArray(tools) || tools.length < LOW_OUTPUT_TOOL_FLOOR) return;
  console.warn(`[WARN] [EMPTY-RESPONSE] ${provider} | ${model} | out=${outTokens} tok but ${tools.length} tools sent — provider may not handle large tool lists. Remove this provider from tool-heavy combos.`);
}

// Executors that author every SSE frame themselves (Kiro decodes CRC-checked binary
// EventStream frames) put a top-level `upstreamPartialOutput: true` on their failure
// frame after emitted output or positive metering (#2034). Upstream and client text
// cannot produce that key, so only these providers' frames are trusted for it.
const EXECUTOR_OUTCOME_FRAME_PROVIDERS = new Set(["kiro"]);

// Strict top-level boolean on the executor's error frame. Nested text, the string
// "true", and false are not observed work. Malformed JSON is ignored.
function rememberTrustedOutcome(frame, evidence) {
  if (!frame.hasData || evidence.partialOutput) return;
  let parsed;
  try {
    parsed = JSON.parse(frame.data);
  } catch {
    return;
  }
  if (isRecord(parsed) && parsed.upstreamPartialOutput === true && isRecord(parsed.error)) {
    evidence.partialOutput = true;
  }
}

/**
 * Pass provider bytes through unchanged while recording a trusted work marker on
 * `evidence`. Frames are read with the shared SSE reader before format translation.
 * The account loop reads the holder after the early-EOF peek, which consumes the
 * client-side frames where translation may already have dropped the key.
 * An over-cap frame is not a marker; that bound is the reader's, and the original
 * chunk is still forwarded. Body and cancel errors are not caught here.
 */
export function tapExecutorOutcomeFrames(body, evidence) {
  const decoder = new TextDecoder();
  const frames = createSseFrameReader();
  const accept = (batch) => {
    for (const frame of batch) {
      rememberTrustedOutcome(frame, evidence);
      if (evidence.partialOutput) return;
    }
  };
  const inspect = (text) => {
    if (evidence.partialOutput) return;
    try {
      accept(frames.push(text));
    } catch (error) {
      if (error?.code !== "invalid_sse_payload") throw error;
    }
  };
  return body.pipeThrough(new TransformStream({
    transform(chunk, controller) {
      // The marker has to be known before this chunk reaches translation.
      if (!evidence.partialOutput) inspect(decoder.decode(chunk, { stream: true }));
      controller.enqueue(chunk);
    },
    flush() {
      if (evidence.partialOutput) return;
      inspect(decoder.decode());
      if (evidence.partialOutput) return;
      try {
        accept(frames.flush());
      } catch (error) {
        if (error?.code !== "invalid_sse_payload") throw error;
      }
    },
  }));
}

/** Frame a complete OpenAI response for the normal streaming pipeline. */
export function completionToStream(completion) {
  if (completion?.error || !Array.isArray(completion?.choices) || !completion.choices.length ||
      !completion.choices.every((choice) => isRecord(choice?.message))) {
    throw new Error("Invalid JSON completion for streaming request");
  }
  return sseChunk({
    ...completion,
    object: "chat.completion.chunk",
    choices: completion.choices.map(({ message, ...choice }) => {
      const delta = { ...message };
      if (message.tool_calls) delta.tool_calls = message.tool_calls.map((call, index) => ({ ...call, index }));
      return { ...choice, delta };
    })
  }) + SSE_DONE;
}

/**
 * Determine which SSE transform stream to use based on provider/format.
 *
 * Returns the emitted format alongside the stream. Anything inspecting the
 * CLIENT-facing frames must key off that, not off `targetFormat`: the three
 * branches below emit three different formats, and translation runs
 * targetFormat → sourceFormat, so the provider's format is the wrong one in two
 * of them. Returning it here keeps the two in lockstep instead of asking callers
 * to re-derive the branch condition.
 *
 * @returns {{stream: TransformStream, emittedFormat: string}}
 */
export function buildTransformStream({ provider, sourceFormat, targetFormat, userAgent, reqLogger, toolNameMap, claudeCloaked = false, model, connectionId, body, providerBody, onStreamComplete, onCoherentTerminal, apiKey, claudeClassifierCompat, credentials, nativeGemini = false, runtime }) {
  // `\bdroid\b`: a bare substring test also matched "Android" (Dalvik, mobile browsers).
  const isDroidCLI = /\bdroid\b/i.test(userAgent ?? "") || userAgent?.toLowerCase().includes("codex-cli");
  // Responses-API providers (e.g. codex) emit Responses SSE → translate into client format
  const isResponsesProvider = PROVIDERS[provider]?.format === FORMATS.OPENAI_RESPONSES;
  const needsCodexTranslation = isResponsesProvider && targetFormat === FORMATS.OPENAI_RESPONSES && !isDroidCLI;

  if (needsCodexTranslation) {
    const codexTarget = CODEX_SOURCE_TO_TARGET[sourceFormat] || FORMATS.OPENAI;
    return {
      stream: createSSETransformStreamWithLogger({ targetFormat: FORMATS.OPENAI_RESPONSES, sourceFormat: codexTarget, provider, reqLogger, toolNameMap, model, connectionId, body, onStreamComplete, apiKey, claudeClassifierCompat, onCoherentTerminal, providerBody, credentials, claudeCloaked, nativeGemini: false, runtime }),
      emittedFormat: codexTarget
    };
  }

  if (needsTranslation(targetFormat, sourceFormat) || targetFormat === FORMATS.OPENAI && isDeepSeekFamilyModel(providerBody?.model || model, provider)) {
    return {
      stream: createSSETransformStreamWithLogger({ targetFormat, sourceFormat, provider, reqLogger, toolNameMap, model, connectionId, body, onStreamComplete, apiKey, claudeClassifierCompat, onCoherentTerminal, providerBody, credentials, claudeCloaked, nativeGemini, runtime }),
      emittedFormat: nativeGemini ? FORMATS.GEMINI : sourceFormat
    };
  }

  // Passthrough: ordinary frames are forwarded as-is; recognized error envelopes
  // are sanitized and re-serialized before they reach the client.
  return {
    stream: createPassthroughStreamWithLogger({ provider, reqLogger, toolNameMap, model, connectionId, body, onStreamComplete, apiKey, targetFormat, onCoherentTerminal, providerBody, claudeCloaked, credentials, runtime }),
    emittedFormat: targetFormat
  };
}

/**
 * Handle streaming response — pipe provider SSE through transform stream to client.
 */
export async function handleStreamingResponse({ providerResponse, provider, model, sourceFormat, targetFormat, userAgent, body, stream, translatedBody, finalBody, requestStartTime, connectionId, comboId = null, comboName = null, comboNoLog = false, apiKey, clientRawRequest, reqLogger, toolNameMap, claudeCloaked = false, streamController, onStreamComplete, onStreamAbandoned, onCoherentTerminal, streamDetailId, pxpipe, reqTag, log, claudeClassifierCompat, signal = null, traceId = null, credentials = null, runtime }) {
  const createErrorResult = (status, message, resetsAt, errorBody, evidence, credentials, clientStatus) =>
    createFormattedErrorResult(status, message, resetsAt, errorBody, evidence, credentials, clientStatus, sourceFormat);
  const failTimeline = (status) => {
    if (traceId) { try { finishTrace(traceId, { status }, runtime); } catch {} }
  };
  if (!providerResponse?.body) {
    const error = new Error("Upstream returned an empty streaming body");
    streamController?.handleError?.(error);
    failTimeline("error");
    return createErrorResult(HTTP_STATUS.BAD_GATEWAY, error.message);
  }

  // When upstream returns HTML/text instead of SSE (e.g. Cloudflare 5xx error
  // page), piping it through the SSE transform stream causes Next.js
  // "failed to pipe response" and crashes the chat router. Read the body,
  // pull a short human-readable message from the <title>, sanitize it, and
  // return a clean JSON error instead. The message is stripped of HTML tags
  // and clamped so untrusted upstream text never reaches the client verbatim
  // (the UI may render error.message as HTML).
  // Ollama's native /api/chat streams as `application/x-ndjson` (raw JSON
  // lines), never SSE — that's expected for targetFormat OLLAMA and is fully
  // handled by the translate-mode transform stream below (parseSSELine +
  // ollamaToOpenAIResponse, see translator/response/ollama-to-openai.js), so
  // it must not be treated as an upstream error page (issue #2386).
  const upstreamContentType = (providerResponse.headers.get('content-type') || '').toLowerCase();
  if (upstreamContentType.includes("application/json") && targetFormat === FORMATS.OPENAI) {
    try {
      const text = await readBoundedResponseText(providerResponse, { signal, maxBytes: 16 * 1024 * 1024, timeoutMs: 30_000 });
      signal?.throwIfAborted();
      const framed = completionToStream(JSON.parse(text));
      const headers = new Headers(providerResponse.headers);
      headers.set("content-type", "text/event-stream");
      headers.delete("content-length");
      providerResponse = new Response(framed, { headers });
    } catch (error) {
      streamController?.handleError?.(error);
      failTimeline(error?.name === "AbortError" ? "aborted" : "error");
      return createErrorResult(error?.name === "AbortError" ? 499 : HTTP_STATUS.BAD_GATEWAY, error?.name === "AbortError" ? "Request aborted" : "Invalid JSON completion for streaming request");
    }
  }
  const isExpectedOllamaNdjson = targetFormat === FORMATS.OLLAMA && upstreamContentType.includes('application/x-ndjson');
  if (upstreamContentType && !isExpectedOllamaNdjson && !upstreamContentType.includes('text/event-stream') && !upstreamContentType.includes('application/json')) {
    let bodyText = "";
    try {
      bodyText = await readBoundedResponseText(providerResponse, { signal, maxBytes: 16 * 1024, timeoutMs: 2_000 });
    } catch (error) {
      if (error?.name === "AbortError") {
        streamController?.handleError?.(error);
        failTimeline("aborted");
        return createErrorResult(499, "Request aborted");
      }
    }
    const titleMatch = bodyText.match(/<title>([^<]+)<\/title>/i);
    const sanitizedTitle = (titleMatch?.[1] || '').replace(/<[^>]*>/g, '').replace(/[\r\n]+/g, ' ').trim().slice(0, 160);
    const shortMsg = sanitizeErrorMessage(
      sanitizedTitle || (
      bodyText.length < 200 ?
      bodyText.replace(/<[^>]*>/g, '').trim().slice(0, 160) :
      `Upstream returned non-SSE response (${upstreamContentType})`)
    );
    // A 2xx error page is still a failed attempt: reporting 200 would reach the
    // client and account fallback as a success status (upstream 9router #5864).
    const status = providerResponse.ok ? HTTP_STATUS.BAD_GATEWAY : providerResponse.status || HTTP_STATUS.BAD_GATEWAY;
    if (log?.errorLine) log.errorLine(reqTag, "✗", `BLOCKED ${status} · ${provider}/${model} · non-SSE (${upstreamContentType})\n    ${shortMsg}`);else
    console.warn(`[STREAM] ${provider} | ${model} | blocked pipe: ${shortMsg} [${status}]`);
    streamController?.handleError?.(new Error(`upstream non-SSE: ${status}`));
    // Use the shared error-result shape (status/error/response) so callers like
    // handleSingleModelChat can correctly log and fall back — a locally built
    // { success, response } object here silently drops status/error and causes
    // the real cause to be lost downstream (see markAccountUnavailable).
    failTimeline("error");
    return createErrorResult(status, `[${status}]: ${shortMsg}`);
  }

  // buildTransformStream returns the FORMAT THE CLIENT ACTUALLY RECEIVES, not
  // the provider's `targetFormat`. The terminal tracker and any later code
  // inspecting the client-facing bytes must key off `emittedFormat`; using
  // `targetFormat` here silently breaks the codex-translation and needsTranslation
  // branches (the provider's format is not what reaches the client in those
  // cases). See upstream PR #3222.
  const nativeGemini = clientRawRequest?.geminiNativeResponse === true && ["antigravity", "agy"].includes(provider) && targetFormat === FORMATS.ANTIGRAVITY;
  let emptyVerdict = null;
  // Live server-side holder; it is never read from or written to the client payload.
  const upstreamWorkEvidence = EXECUTOR_OUTCOME_FRAME_PROVIDERS.has(provider) ? { partialOutput: false } : null;
  const observeCompletion = (...args) => {
    emptyVerdict = isEmptyCompletion(args[0], args[1], args[3]);
    // The tap sees each provider frame before the transform flushes, so a trusted
    // work marker is known here. Metered work is not an empty account failure.
    if (upstreamWorkEvidence?.partialOutput) args[3] = { ...args[3], upstreamPartialOutput: true };
    onStreamComplete?.(...args);
  };
  const { stream: transformStream, emittedFormat } = buildTransformStream({ provider, sourceFormat, targetFormat, userAgent, reqLogger, toolNameMap, claudeCloaked, model, connectionId, body, providerBody: finalBody || translatedBody, onStreamComplete: observeCompletion, onCoherentTerminal, apiKey, claudeClassifierCompat, credentials, nativeGemini, runtime });
  const emptyTerminalGuard = [FORMATS.OPENAI, FORMATS.OPENAI_RESPONSES, FORMATS.CLAUDE].includes(emittedFormat)
    ? createEmptyTerminalGuard(emittedFormat, () => emptyVerdict, () => transformStream.getEmptyStreamSnapshot?.())
    : null;

  // Responses passthrough: synthesize response.failed + [DONE] if the stream aborts/stalls before a terminal event
  const isResponsesPassthrough = sourceFormat === FORMATS.OPENAI_RESPONSES && targetFormat === FORMATS.OPENAI_RESPONSES;
  // port(omniroute): per-connection upstream timeout override (#10885) — takes
  // precedence over the provider's own stallTimeoutMs and the global default.
  const stallTimeoutMs = runtime.resolveConnectionTimeoutMs(credentials?.providerSpecificData) ||
  PROVIDERS[provider]?.stallTimeoutMs ||
  STREAM_STALL_TIMEOUT_MS;
  const terminalTracker = createTerminalTracker(emittedFormat);
  // createTerminalTracker only covers OPENAI/OPENAI_RESPONSES/CLAUDE — every other
  // emitted format (Gemini-family, Ollama, Kiro, Commandcode, Cursor) has no EOF
  // recovery, so a watchdog abort/lost connection closed the stream with no
  // terminal frame at all. Report it in-band instead so those clients can tell a
  // truncated reply from a finished one.
  const onAbortTerminal = isResponsesPassthrough
    ? buildAbortedResponsesTerminalBytes
    : terminalTracker
      ? null
      : (message) => buildStreamErrorBytes(HTTP_STATUS.GATEWAY_TIMEOUT, message, emittedFormat);
  // Keepalives are client protocol bytes, so select them from emittedFormat
  // after translation. Feeding an Anthropic ping into the provider stream can
  // make translators swallow or misparse it.
  const keepaliveFrame = emittedFormat === FORMATS.CLAUDE ? ANTHROPIC_PING_FRAME : null;
  const clientTap = emittedFormat && traceId
    ? attachClientFrameTap(traceId, emittedFormat === FORMATS.OLLAMA ? "ndjson" : "sse-lines", runtime)
    : null;
  const onClientEnd = (batch) => {
    reqLogger?.flushStreams?.();
    clientTap?.onClientEnd(batch);
    if (traceId) { try { finishTrace(traceId, { status: "ok" }, runtime); } catch {} }
  };
  let completedOnDisconnect = false;
  const onClientAbort = (batch) => {
    if (completedOnDisconnect) { onClientEnd(batch); return; }
    reqLogger?.flushStreams?.();
    clientTap?.onClientAbort(batch);
    if (traceId) { try { finishTrace(traceId, { status: "aborted" }, runtime); } catch {} }
  };
  // Disconnect-aware piping owns client cancellation; capture transform state
  // before chatCore's lifecycle callbacks race to close the shared detail row.
  streamController.setInterruptionFinalizer?.((reason) => {
    const normalizedReason = reason?.message ? classifyStreamAbandonReason(reason) :
    reason || "client_disconnected";
    try {
      if (!reason?.message && transformStream.finalizeReceivedTerminal?.()) {
        completedOnDisconnect = true;
        return;
      }
    } catch {
      // A failed completion callback must not skip interruption persistence.
    }
    onStreamAbandoned?.(normalizedReason, transformStream.getStreamSnapshot?.() || null);
  });
  // Server-side first-raw-byte state, so the account loop can keep the client
  // response uncommitted until upstream bytes or the TTFT deadline.
  const upstreamStart = createUpstreamStartGate();
  const transformedBody = pipeWithDisconnect(
    upstreamWorkEvidence ? { body: tapExecutorOutcomeFrames(providerResponse.body, upstreamWorkEvidence) } : providerResponse, transformStream, streamController, onAbortTerminal, stallTimeoutMs, terminalTracker,
    clientTap?.onClientBytes || null, onClientEnd, onClientAbort, keepaliveFrame, SSE_KEEPALIVE_MS, undefined, emptyTerminalGuard, !!clientTap,
    upstreamStart.observe,
  );

  trackStreamTokenLimit(transformedBody, transformStream.hasTokenLimitTerminal);

  runtime.saveRequestDetail(buildRequestDetail({
    comboNoLog,
    provider, model, connectionId,
    latency: { ttft: 0, total: Date.now() - requestStartTime },
    tokens: { prompt_tokens: 0, completion_tokens: 0 },
    request: extractRequestConfig(body, stream),
    providerRequest: finalBody || translatedBody || null,
    providerResponse: "[Streaming - raw response not captured]",
    response: { content: "[Streaming in progress...]", thinking: null, type: "streaming" },
    pxpipe,
    status: "success"
  }, { id: streamDetailId })).catch((err) => {
    console.error("[RequestDetail] Failed to save streaming request:", err.message);
  });

  const responseHeaders = { ...SSE_HEADERS, ...resolvedModelHeaders(provider, model) };
  if (nativeGemini) responseHeaders["x-durindoor-internal-gemini-native"] = "1";
  return {
    success: true,
    response: new Response(transformedBody, {
      headers: responseHeaders
    }),
    upstreamStart,
    ...(upstreamWorkEvidence ? { upstreamWorkEvidence } : null)
  };
}

/**
 * Build the streaming completion callback: persists request detail + stream
 * usage, then emits one correlated DONE line via the unified logger.
 * @param {object} params
 * @param {string} params.provider - Provider id.
 * @param {string} params.model - Resolved model id.
 * @param {string} params.reqTag - Session-stable colored tag from chatCore.
 * @param {object} [params.log] - Unified logger; `line(tag, symbol, message)`
 *   emits the DONE line when present.
 * @param {number} params.requestStartTime - `Date.now()` at request start (TTFT base).
 * @param {Function} [params.onEmptyStream] - notified after a coherent stream
 *   completes without text, thinking, tool calls, or generated tokens.
 * @param {object} [params.credentials] - selected credentials redacted from the persisted stream error.
 * @param {import("./runtime.js").ChatCoreRuntime} params.runtime - Injected host bindings
 *   (`saveRequestDetail`, `saveRequestUsage`); required, no default.
 * @returns {{onStreamComplete: Function, onStreamAbandoned: Function, streamDetailId: string}}
 */
export function buildOnStreamComplete({ provider, model, connectionId, comboId = null, comboName = null, comboNoLog = false, apiKey, apiKeyId = null, billingEpoch, requestStartTime, body, stream, finalBody, translatedBody, clientRawRequest, pxpipe, reqTag, log, usageEventId, onRequestSuccess, onEmptyStream, getProviderAttemptStartedAt, terminalProvenance = null, credentials = null, runtime }) {
  const streamDetailId = `${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
  let coherentTerminalHandled = false;
  let completed = false;

  const onCoherentTerminal = () => {
    if (
    coherentTerminalHandled || !isFunction(
      onRequestSuccess) ||
    !["upstream", "validated"].includes(terminalProvenance))
    return;
    coherentTerminalHandled = true;
    const attemptStartedAt = isFunction(getProviderAttemptStartedAt) ?
    getProviderAttemptStartedAt() :
    null;
    try {
      Promise.resolve(onRequestSuccess({ attemptStartedAt })).catch(() => {
        // Runtime health cleanup is fail-open and must not break a completed
        // provider stream or echo repository details to the client/logs.
        console.error("[ChatCore] completed-stream cleanup failed");
      });
    } catch {
      console.error("[ChatCore] completed-stream cleanup failed");
    }
  };

  const onStreamComplete = (contentObj, usage, ttftAt, summary) => {
    if (completed) return;
    completed = true;
    const latency = {
      ttft: ttftAt ? ttftAt - requestStartTime : Date.now() - requestStartTime,
      total: Date.now() - requestStartTime
    };
    const toolCallNames = contentObj?.toolCallNames || [];
    // A stream can fail after HTTP 200: the upstream sends an `error` frame or
    // a Responses `response.failed` event and the stream then ends normally.
    // Record that turn as an error instead of a success (upstream 9router #4332).
    // The raw upstreamError stays with the stream for diagnostics; the copy
    // persisted to request details redacts credentials first (#1342).
    const rawStreamError = contentObj?.upstreamError || null;
    const streamError = rawStreamError && sanitizeStructuredErrorBody(rawStreamError, credentialErrorSecrets(credentials));
    // Tool calls carry no accumulated content, so a tool-call-only turn would otherwise
    // log as "[Empty streaming response]" — indistinguishable from a truncated stream.
    const safeContent = contentObj?.content
      || (toolCallNames.length ? `[Tool calls: ${toolCallNames.join(", ")}]` : null)
      || (streamError ? `[Streaming failed: ${streamError.message || "unknown error"}]` : "[Empty streaming response]");
    const safeThinking = contentObj?.thinking || null;
    // An empty stream is not a success: the client gets the in-band error frame
    // from createEmptyTerminalGuard, so the request detail must say the same
    // instead of recording a green turn (upstream 9router #5092).
    const producedNothing = !streamError && isEmptyCompletion(contentObj, usage, summary);

    try {
      runtime.saveRequestDetail(buildRequestDetail({
        comboNoLog,
        provider, model, connectionId,
        latency,
        tokens: usage || { prompt_tokens: 0, completion_tokens: 0 },
        request: extractRequestConfig(body, stream),
        providerRequest: finalBody || translatedBody || null,
        providerResponse: summary?.providerResponse ?? safeContent,
        response: { content: safeContent, thinking: safeThinking, tool_calls: toolCallNames, type: "streaming", ...(streamError ? { error: streamError } : null) },
        pxpipe,
        status: streamError || producedNothing ? "error" : "success"
      }, { id: streamDetailId })).catch((err) => {
        console.error("[RequestDetail] Failed to update streaming content:", err.message);
      });
    } catch (err) {
      console.error("[RequestDetail] Failed to update streaming content:", err?.message);
    }

    /**
     * Upstream PR #3111 logs resolved route/session identity from the provider
     * request body without altering client-facing response usage.
     */
    const sessionId = (finalBody || translatedBody)?.conversationState?.conversationId;
    // The TTFT fallback above keeps request logs readable, but stored usage
    // needs one "not measured" value: 0, as the other handlers write.
    saveUsageStats({ usageAttribution: clientRawRequest?.usageAttribution, provider, model, tokens: usage, connectionId, comboId, comboName, apiKey, apiKeyId, billingEpoch, endpoint: clientRawRequest?.endpoint, usageEventId, latency: ttftAt ? latency : { ...latency, ttft: 0 }, status: streamError ? "error" : null, label: "STREAM USAGE", silent: true, runtime });
    try { if (log?.line) log.line(reqTag, "📊", formatDoneLine({ usage, latency, provider, model, sessionId })); } catch { /* Diagnostics must not interrupt completion. */ }

    // A streamed Claude refusal (stop_reason "refusal") never accumulates delta
    // text (translate mode only appends parsed.delta.text; the synthetic
    // explanation is emitted downstream in claude-to-openai.js) and reports
    // output_tokens: 0, so it looks identical to a truncated/dead stream here.
    // It is a finished, coherent turn, not a provider fault worth a 7-minute
    // account cooldown.
    const isStreamedClaudeRefusal = summary?.providerResponse?.stop_reason === CLAUDE_STOP.REFUSAL;
    // Same for an in-stream invalid_request_error / context_length_exceeded:
    // the request was refused, the account is fine (OmniRoute #14585).
    const isRequestScopedRefusal = isRequestScopedStreamError(contentObj?.upstreamError);
    if (
    isFunction(onEmptyStream) &&
    !isStreamedClaudeRefusal &&
    !summary?.hasTokenLimitTerminal &&
    !isRequestScopedRefusal &&
    // Trusted executor work evidence (#2034): uncertain billable work, not a dead account.
    summary?.upstreamPartialOutput !== true &&
    !contentObj?.content?.trim?.() &&
    !contentObj?.hadToolCalls &&
    !contentObj?.hasSnapshotOutput &&
    !contentObj?.thinking?.trim?.() &&
    !hasOutputTokens(usage))
    {
      try { log?.warn?.("CHATCORE", `${provider}/${model} stream completed with no usable output`); } catch { /* Continue provider cleanup. */ }
      try {Promise.resolve(onEmptyStream(contentObj?.upstreamError)).catch(() => console.error("[Stream] empty-stream cooldown failed"));}
      catch {console.error("[Stream] empty-stream cooldown failed");}
    }

    // Observe only measured, useful, fully finished output. Log TTFT fallbacks
    // and estimated billing usage are not speed measurements.
    try {
      const receipt = summary?.providerResponse;
      const refused = receipt?.choices?.some((choice) => choice?.message?.refusal) ||
        receipt?.output?.some((item) => item?.content?.some((part) => part?.type === RESPONSES_ITEM.REFUSAL));
      const finished = receipt?.status === "completed" ||
        [CLAUDE_STOP.END_TURN, CLAUDE_STOP.STOP_SEQUENCE, CLAUDE_STOP.TOOL_USE].includes(receipt?.stop_reason) ||
        (receipt?.choices?.length > 0 && receipt.choices.every((choice) =>
          [OPENAI_FINISH.STOP, OPENAI_FINISH.TOOL_CALLS].includes(choice?.finish_reason))) ||
        (receipt?.candidates?.length > 0 && receipt.candidates.every((candidate) => candidate?.finishReason === GEMINI_FINISH.STOP));
      if (finished && !refused && !streamError && !producedNothing && !summary?.hasTokenLimitTerminal &&
          !isStreamedClaudeRefusal && !usage?.estimated && Number.isFinite(ttftAt) && ttftAt >= requestStartTime &&
          (contentObj?.content?.trim?.() || contentObj?.thinking?.trim?.() || contentObj?.hadToolCalls || contentObj?.hasSnapshotOutput)) {
        recordModelSpeed(provider, model, SPEED_MODE.STREAM, usage?.completion_tokens ?? usage?.output_tokens ?? usage?.candidatesTokenCount, latency);
      }
    } catch {}

    // Completion only. Cancellation has no measured final output to judge,
    // and a missing usage object is not a low-output measurement.
    try { warnMeasuredLowToolOutput({ provider, model, usage, tools: body?.tools }); } catch { /* Diagnostics must not change completion. */ }
  };

  // Finalize the placeholder row when the stream ends without onStreamComplete
  // ever running: client disconnect, upstream stall timeout, or a mid-stream
  // network error. Without this, the row saved by handleStreamingResponse stays
  // "[Streaming in progress...]" with tokens 0/0 and status "success" forever.
  // The `completed` guard (shared with onStreamComplete) makes the two mutually
  // exclusive, so a completion race with a disconnect can never double-write.
  // Reuses streamDetailId so the ON CONFLICT(id) upsert overwrites the placeholder.
  const onStreamAbandoned = (reason, snapshot = null) => {
    if (completed) return;
    completed = true;
    const detail = `[Streaming interrupted: ${reason || "unknown"}]`;
    const safeContent = snapshot?.content || detail;
    const usage = snapshot?.usage || null;
    const latency = {
      ttft: snapshot?.ttftAt ? snapshot.ttftAt - requestStartTime : 0,
      total: Date.now() - requestStartTime
    };
    try {
      runtime.saveRequestDetail(buildRequestDetail({
        comboNoLog,
        provider, model, connectionId,
        latency,
        tokens: usage || { prompt_tokens: 0, completion_tokens: 0 },
        request: extractRequestConfig(body, stream),
        providerRequest: finalBody || translatedBody || null,
        providerResponse: safeContent,
        response: { content: safeContent, thinking: snapshot?.thinking || null, type: "streaming" },
        pxpipe,
        status: "cancelled"
      }, { id: streamDetailId })).catch((err) => {
        console.error("[RequestDetail] Failed to finalize interrupted stream:", err.message);
      });
    } catch (err) {
      console.error("[RequestDetail] Failed to finalize interrupted stream:", err?.message);
    }

    // Partial provider/estimated usage is billable even when client cancellation
    // prevents transform flush. Mark it cancelled so persistence cannot convert
    // chatCore's asynchronously finalized error session back to done.
    saveUsageStats({ usageAttribution: clientRawRequest?.usageAttribution, provider, model, tokens: usage, connectionId, comboId, comboName, apiKey, apiKeyId, billingEpoch, endpoint: clientRawRequest?.endpoint, usageEventId, latency, status: "cancelled", label: "STREAM USAGE (cancelled)", silent: true, runtime });
    try { if (log?.line) log.line(reqTag, "📊", formatDoneLine({ usage, latency, provider, model }).replace(/^DONE /, "CANCELLED ")); } catch { /* Diagnostics must not interrupt accounting. */ }
  };

  return { onStreamComplete, onCoherentTerminal, onStreamAbandoned, streamDetailId };
}
