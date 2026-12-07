import { isDeepStrictEqual } from "node:util";
import { antigravityGeminiResponse, formatGoogleRpcStreamError } from "../antigravityGeminiNative.js";
import { translateResponse } from "../../translator/index.js";
import { extractUsage, mergeUsage, hasValidUsage, addBufferToUsage, filterUsageForFormat, enrichUsageCost, logUsage } from "../usageTracking.js";
import { parseSSELine, hasValuableContent, formatSSE } from "../streamHelpers.js";
import { PROVIDERS } from "../../config/providers.js";
import { FORMATS, GEMINI_FAMILY_FORMATS } from "../../translator/formats.js";
import { getOpenAIResponsesEventName, isOpenAIResponsesTerminalEvent, isOpenAIResponsesLifecycleTerminal, formatIncompleteOpenAIResponsesStreamFailure } from "../responsesStreamHelpers.js";
import { extractReasoningText } from "../../translator/concerns/reasoning.js";
import { restoreOpenAIToolNames } from "../../translator/concerns/toolCall.js";
import { OPENAI_FINISH } from "../../translator/schema/finishReasons.js";
import { normalizeArrayContentChunk } from "../arrayContentDelta.js";
import { SSE_COMMENT_KEEPALIVE } from "../sseConstants.js";
import { isString } from "../typeChecks.js";
import { extractStreamErrorPayload } from "../streamLifecycle.js";
import { getResponsesEventError } from "../error.js";
import {
  STREAM_MODE,
  sharedEncoder,
  sseLineData,
  startsSplitData,
  sanitizePublicErrorEnvelope,
  formatTranslatedStreamError,
  isUsageOnlyChunk } from
"./shared.js";

// Gemini request bodies have no stream_options; only the client's opt-in controls trailers.
// Share this policy with EOF replay so an unterminated last frame cannot bypass it.
function prepareGeminiChatUsage(ctx, item) {
  if (ctx.sourceFormat !== FORMATS.OPENAI || !GEMINI_FAMILY_FORMATS.has(ctx.targetFormat)) return true;
  const usageOnly = isUsageOnlyChunk(item);
  if (usageOnly && ctx.body?.stream_options?.include_usage !== true) return false;
  if (!hasValidUsage(item.usage) || (!usageOnly && !item.choices?.[0]?.finish_reason)) return true;
  const clientUsage = filterUsageForFormat(
    enrichUsageCost(addBufferToUsage(item.usage, ctx.provider), ctx.provider, ctx.model),
    ctx.sourceFormat,
  );
  if (usageOnly && isDeepStrictEqual(clientUsage, ctx.state.lastTranslatedClientUsage)) return false;
  ctx.state.lastTranslatedClientUsage = clientUsage;
  if (usageOnly) item.usage = ctx.withTps(clientUsage);
  return true;
}

// Bound finish_reason -> real usage deferral when the upstream never sends a
// usage trailer or [DONE]. This is not a general stream inactivity timeout.
const PENDING_COMPLETION_FLUSH_MS = 3000;

/**
 * Error that ends a translated stream with the client's protocol error terminal.
 * A nested Responses `response.failed` counts like a top-level `error` when the
 * client speaks another format, so it never reaches the client as `[Error]`
 * stop content (#1327). Same-format Responses keeps the upstream failed event.
 */
function translatedTerminalError(parsed, sourceFormat, eventName = null) {
  if (parsed?.error) return parsed.error;
  if (sourceFormat === FORMATS.OPENAI_RESPONSES) return null;
  if (eventName === "error" || parsed?.type === "error") {
    return getResponsesEventError("error", parsed);
  }
  if (parsed?.type !== "response.failed") return null;
  // A failed status without an error object still ends as an error terminal.
  return parsed.response?.error || (parsed.response?.status === "failed" ? { message: "Upstream response failed" } : null);
}

/**
 * Translate line stage of createSSEStream: translate one upstream line into the
 * client's format. Every per-request value it reads or assigns lives on `ctx`.
 */
export function processTranslateLine(ctx, line, trimmed, mayHold, lines, lineIndex, controller) {
    if (!trimmed) return;

    // parseSSELine drops comments, so a long upstream wait would send the client
    // nothing and a reverse proxy would time out (decolua/9router#4376). The
    // upstream comment text is not relayed.
    if (trimmed.startsWith(":")) {
      controller.enqueue(sharedEncoder.encode(SSE_COMMENT_KEEPALIVE));
      return;
    }

    const parsed = parseSSELine(trimmed, ctx.targetFormat);
    if (!parsed) {
      if (mayHold && ctx.targetFormat !== FORMATS.OLLAMA && startsSplitData(trimmed)) ctx.holdSplitData(line);else
      if (sseLineData(trimmed)) ctx.upstreamTerminal.fail();
      return;
    }

    // Defer Claude terminal events on direct OpenAI Chat streams when finish_reason
    // arrives without valid usage so a trailing usage-only frame can populate exact
    // input and cache token counts (upstream #5890).
    if (!ctx.releasingClaudeFinish && ctx.targetFormat === FORMATS.OPENAI && ctx.sourceFormat === FORMATS.CLAUDE &&
        parsed.choices?.some?.((choice) => choice.finish_reason && choice.finish_reason !== OPENAI_FINISH.ERROR) &&
        !hasValidUsage(parsed.usage)) {
      ctx.pendingClaudeFinish = parsed;
      ctx.completionFlushTimer = setTimeout(() => {
        ctx.completionFlushTimer = null;
        const finish = ctx.pendingClaudeFinish;
        ctx.pendingClaudeFinish = null;
        if (!finish) return;
        ctx.releasingClaudeFinish = true;
        try {
          ctx.processLines([`data: ${JSON.stringify(finish)}`], controller);
          ctx.finalizeTranslatedStream();
        }
        catch (error) { controller.error(error); }
        finally { ctx.releasingClaudeFinish = false; }
      }, PENDING_COMPLETION_FLUSH_MS);
      ctx.completionFlushTimer.unref?.();
      return;
    }

    // An OpenAI-shaped upstream may stream `delta.content` as typed part
    // arrays (Mistral thinking chunks). Fold them into the string
    // `content` / `reasoning_content` the chat-chunk contract requires, so
    // the response translator never emits a non-string
    // `response.output_text.delta.delta` (OmniRoute #15757).
    if (ctx.sourceFormat === FORMATS.OPENAI) normalizeArrayContentChunk(parsed);

    if (ctx.upstreamErrorForwarded) return;
    // A Responses client gets one lifecycle terminal. A later one is still
    // observed, so a contradiction counts against the attempt, but it is
    // not forwarded (upstream 9router #2713).
    if (ctx.responsesLifecycleTerminalForwarded && ctx.sourceFormat === FORMATS.OPENAI_RESPONSES) {
      const lateEventName = getOpenAIResponsesEventName(ctx.currentOpenAIResponsesEvent, parsed);
      if (isOpenAIResponsesLifecycleTerminal(lateEventName, parsed)) {
        ctx.upstreamTerminal.observe({ chunk: parsed, eventName: lateEventName });
        ctx.currentUpstreamEvent = null;
        return;
      }
    }
    // Capture raw diagnostics first; redact the public envelope (including
    // nested response.failed) before any client-facing translation.
    ctx.streamErrorPayload ??= extractStreamErrorPayload(parsed);
    sanitizePublicErrorEnvelope(parsed, ctx.errorSecrets);
    const terminalError = translatedTerminalError(parsed, ctx.nativeGemini ? FORMATS.GEMINI : ctx.sourceFormat, ctx.currentOpenAIResponsesEvent || ctx.currentUpstreamEvent);
    if (terminalError) {
      ctx.streamErrorPayload ??= extractStreamErrorPayload({ error: terminalError });
      ctx.clearCompletionFlushTimer();
      // Native Google endpoints end a committed stream with a Google RPC error frame.
      const output = ctx.nativeGemini ?
      formatGoogleRpcStreamError(terminalError) :
      formatTranslatedStreamError(terminalError, ctx.sourceFormat, ctx.errorSecrets, ctx.targetFormat);
      ctx.reqLogger?.appendConvertedChunk?.(output);
      controller.enqueue(sharedEncoder.encode(output));
      ctx.upstreamErrorForwarded = true;
      ctx.streamDoneSent = true;
      if (ctx.sourceFormat === FORMATS.OPENAI_RESPONSES) ctx.openAIResponsesDoneSent = true;
      return;
    }

    // Responses API same-format passthrough: preserve event framing + track terminal state
    const isOpenAIResponsesStream = ctx.targetFormat === FORMATS.OPENAI_RESPONSES;
    const keepsOpenAIResponsesFormat = isOpenAIResponsesStream && ctx.sourceFormat === FORMATS.OPENAI_RESPONSES;
    const openAIResponsesEventName = isOpenAIResponsesStream ?
    getOpenAIResponsesEventName(ctx.currentOpenAIResponsesEvent, parsed) :
    ctx.currentUpstreamEvent;

    // A replayed Responses event re-sends a sequence_number that was already
    // forwarded. Forwarding it again glues duplicated text into the client
    // stream and doubles its share of the completion accounting, so drop it
    // before the terminal tracker, the summary and the translator see it.
    if (isOpenAIResponsesStream && ctx.responsesReplay.isReplay(parsed)) {
      return;
    }

    ctx.upstreamTerminal.observe({
      chunk: parsed,
      eventName: openAIResponsesEventName,
      rawDone: parsed?.done === true
    });
    ctx.currentUpstreamEvent = null;
    ctx.recordCompletionData(parsed, { trackUsage: false });

    if (isOpenAIResponsesStream && isOpenAIResponsesTerminalEvent(openAIResponsesEventName, parsed)) {
      ctx.openAIResponsesTerminalSeen = true;
      ctx.responsesLifecycleTerminalForwarded ||= isOpenAIResponsesLifecycleTerminal(openAIResponsesEventName, parsed);
    }

    // For Ollama: done=true is the final chunk with finish_reason/usage, must translate
    // For other formats: done=true is the [DONE] sentinel, skip
    if (parsed && parsed.done && ctx.targetFormat !== FORMATS.OLLAMA) {
      ctx.flushPendingResponsesCompletion(controller);
      // Synthesize response.failed if the Responses stream never sent a terminal event
      if (keepsOpenAIResponsesFormat && !ctx.openAIResponsesTerminalSeen) {
        const failedOutput = formatIncompleteOpenAIResponsesStreamFailure();
        ctx.reqLogger?.appendConvertedChunk?.(failedOutput);
        controller.enqueue(sharedEncoder.encode(failedOutput));
        ctx.openAIResponsesTerminalSeen = true;
        ctx.sseEmittedCount++;
      }

      // A same-format OpenAI stream only enters this path for DeepSeek-family model ids
      // (DSML tool-call recovery). Forward the wire terminator it would otherwise swallow.
      const keepsOpenAIChatFormat = ctx.targetFormat === FORMATS.OPENAI && ctx.sourceFormat === FORMATS.OPENAI;
      if ((keepsOpenAIResponsesFormat || keepsOpenAIChatFormat) && !ctx.streamDoneSent) {
        const doneOutput = "data: [DONE]\n\n";
        ctx.reqLogger?.appendConvertedChunk?.(doneOutput);
        controller.enqueue(sharedEncoder.encode(doneOutput));
      }
      // A translated stream for an OpenAI chat client swallows the upstream
      // sentinel; flush() emits the one terminator after the translator's
      // own closing chunks (decolua/9router#4375).
      if (keepsOpenAIResponsesFormat || keepsOpenAIChatFormat || ctx.sourceFormat !== FORMATS.OPENAI) ctx.streamDoneSent = true;
      if (keepsOpenAIResponsesFormat) ctx.openAIResponsesDoneSent = true;
      return;
    }

    // Ollama native format. Terminal `done: true` events can carry the
    // final assistant payload, and request logging must see it too.
    if (isString(parsed.message?.content) && parsed.message.content) {
      ctx.totalContentLength += parsed.message.content.length;
      ctx.appendContent(parsed.message.content);
    }
    if (isString(parsed.message?.thinking) && parsed.message.thinking) {
      ctx.totalContentLength += parsed.message.thinking.length;
      ctx.appendThinking(parsed.message.thinking);
    }

    // Claude format - content
    ctx.accumulateClaudeText(parsed);
    // Claude format - thinking
    if (parsed.delta?.thinking) {
      ctx.totalContentLength += parsed.delta.thinking.length;
      ctx.appendThinking(parsed.delta.thinking);
    }

    // OpenAI format - content
    if (parsed.choices?.[0]?.delta?.content) {
      ctx.totalContentLength += parsed.choices[0].delta.content.length;
      ctx.appendContent(parsed.choices[0].delta.content);
    }
    // OpenAI format - reasoning, in any vendor shape (reasoning_content preferred)
    const openAIReasoning = extractReasoningText(parsed.choices?.[0]?.delta);
    if (openAIReasoning) {
      ctx.totalContentLength += openAIReasoning.length;
      ctx.appendThinking(openAIReasoning);
    }

    // Gemini format
    if (parsed.candidates?.[0]?.content?.parts || parsed.response?.candidates?.[0]?.content?.parts) {
      const geminiParts = parsed.candidates?.[0]?.content?.parts || parsed.response?.candidates?.[0]?.content.parts || [];
      for (const part of geminiParts) {
        if (part.text && isString(part.text)) {
          ctx.totalContentLength += part.text.length;
          // Check if this is thinking content
          if (part.thought === true) {
            ctx.appendThinking(part.text);
          } else {
            ctx.appendContent(part.text);
          }
        }
      }
    }

    // Preserve Cloud Code's hidden usage for accounting as well as the client.
    if (ctx.nativeGemini && parsed.response?.cpaUsageMetadata) {
      parsed.response.usageMetadata = parsed.response.cpaUsageMetadata;
    }
    const extracted = extractUsage(parsed);
    if (extracted) {
      if (ctx.targetFormat === FORMATS.OPENAI && ctx.sourceFormat === FORMATS.CLAUDE) {
        ctx.measuredChatUsage = mergeUsage(ctx.measuredChatUsage, extracted);
      }
      ctx.state.usage = mergeUsage(ctx.state.usage, extracted);
    }


    // Responses same-format passthrough: re-emit with original event framing
    if (keepsOpenAIResponsesFormat && openAIResponsesEventName) {
      const output = formatSSE({ event: openAIResponsesEventName, data: parsed }, ctx.sourceFormat);
      ctx.reqLogger?.appendConvertedChunk?.(output);
      controller.enqueue(sharedEncoder.encode(output));
      ctx.currentOpenAIResponsesEvent = null;
      ctx.sseEmittedCount++;
      return;
    }

    ctx.currentOpenAIResponsesEvent = null;

    // Antigravity terminal chunks carry final content and usageMetadata.
    if ((ctx.provider === "antigravity" || ctx.provider === "agy") && parsed.response?.candidates?.some?.((candidate) => candidate?.finishReason) && ctx.onStreamComplete && !ctx.onStreamCompleteFired) {
      if (!hasValidUsage(ctx.state.usage) && ctx.totalContentLength > 0) ctx.state.usage = mergeUsage(ctx.state.usage, ctx.estimateStreamUsage(ctx.totalContentLength, FORMATS.GEMINI));
      ctx.onStreamCompleteFired = true;
      ctx.onStreamComplete({
        ...ctx.getAccumulatedCompletion(),
        ...(ctx.hadToolCalls ? { hadToolCalls: true } : null),
        ...(ctx.toolCallNames.size ? { toolCallNames: [...ctx.toolCallNames] } : null),
        ...(ctx.streamErrorPayload ? { upstreamError: ctx.streamErrorPayload } : null)
      }, ctx.state.usage, ctx.ttftAt, ctx.completionSummary(ctx.state.usage));
    }

    // Provider-specific normalization must also run in TRANSLATE mode:
    // SenseNova maps delta.reasoning -> delta.reasoning_content so
    // openai-to-<target> translators (which only read reasoning_content)
    // don't drop reasoning-only chunks for Gemini/Antigravity/Vertex clients.
    PROVIDERS[ctx.provider]?.normalizeStreamChunk?.(parsed);

    // A complete, immediately adjacent usage-only frame in this same read
    // can be projected into the terminal without waiting for another read.
    // Match response IDs so a neighbouring response cannot donate its usage.
    if (ctx.targetFormat === FORMATS.OPENAI &&
        (ctx.sourceFormat === FORMATS.CLAUDE || ctx.sourceFormat === FORMATS.OPENAI_RESPONSES) &&
        parsed.id && parsed.choices?.some?.((choice) => choice?.finish_reason)) {
      const nextLine = lines.slice(lineIndex + 1).find((candidate) => candidate.trim());
      const next = nextLine && parseSSELine(nextLine.trim(), ctx.targetFormat);
      if (next?.id === parsed.id && Array.isArray(next.choices) && next.choices.length === 0 && hasValidUsage(next.usage)) {
        ctx.state.usage = mergeUsage(ctx.state.usage, next.usage);
        parsed.usage = ctx.state.usage;
      }
    }

    // Translate: targetFormat -> openai -> sourceFormat
    const translated = translateResponse(ctx.targetFormat, ctx.sourceFormat, parsed, ctx.state);

    // Log OpenAI intermediate chunks (if available)
    if (translated?._openaiIntermediate) {
      for (const item of translated._openaiIntermediate) {
        const openaiOutput = formatSSE(item, FORMATS.OPENAI);
        ctx.reqLogger?.appendOpenAIChunk?.(openaiOutput);
      }
    }

    if (ctx.nativeGemini) {
      const output = formatSSE(antigravityGeminiResponse(parsed, ctx.toolNameMap, true), FORMATS.GEMINI);
      ctx.reqLogger?.appendConvertedChunk?.(output);
      controller.enqueue(sharedEncoder.encode(output));
      ctx.sseEmittedCount++;
    }
    if (!ctx.nativeGemini && translated?.length > 0) {
      for (let item of translated) {
        if (item === null || item === undefined) continue;
        if (!prepareGeminiChatUsage(ctx, item)) continue;
        if (ctx.dropUnrequestedUsageChunk && isUsageOnlyChunk(item)) continue;
        item = ctx.projectResponsesTerminalMargin(item);
        // Filter empty chunks
        const geminiUsageOnly = ctx.sourceFormat === FORMATS.OPENAI && GEMINI_FAMILY_FORMATS.has(ctx.targetFormat)
          && isUsageOnlyChunk(item) && hasValidUsage(item.usage);
        if (!geminiUsageOnly && !hasValuableContent(item, ctx.sourceFormat)) {
          continue; // Skip this empty chunk
        }

        // Chat items skip the buffered restore, so return the client's tool names here.
        if (ctx.sourceFormat === FORMATS.OPENAI) restoreOpenAIToolNames(item, ctx.toolNameMap);

        // Inject estimated usage if finish chunk has no valid usage
        const isFinishChunk = item.type === "message_delta" || item.choices?.[0]?.finish_reason;
        const directChatToClaude = ctx.targetFormat === FORMATS.OPENAI && ctx.sourceFormat === FORMATS.CLAUDE;
        if (ctx.provider !== "replicate" && ctx.state.finishReason && isFinishChunk && !hasValidUsage(item.usage) && ctx.totalContentLength > 0) {
          const baseUsage = hasValidUsage(ctx.state.usage) || ctx.state.usage?.kiro_credits !== undefined ? ctx.state.usage : null;
          const estimated = mergeUsage(baseUsage, addBufferToUsage(ctx.estimateStreamUsage(ctx.totalContentLength, ctx.sourceFormat)));
          item.usage = filterUsageForFormat(ctx.withTps(enrichUsageCost(estimated, ctx.provider, ctx.model)), ctx.sourceFormat); // Filter + already has buffer
        } else if (ctx.state.finishReason && isFinishChunk && directChatToClaude && ctx.state.claudeMeasuredUsage) {
          // Emit exact measured input and cache counts on direct Chat→Claude streams without buffer padding (upstream #5890).
          item.usage = filterUsageForFormat(ctx.withTps(enrichUsageCost(item.usage, ctx.provider, ctx.model)), ctx.sourceFormat);
        } else if (ctx.state.finishReason && isFinishChunk && ctx.state.usage) {
          // Add buffer and filter usage for client (but keep original in state.usage for logging)
          // Preserve the translated Claude cache details for OpenAI clients.
          const translatedUsage = ctx.targetFormat === FORMATS.CLAUDE && ctx.sourceFormat === FORMATS.OPENAI
            && item.usage?.prompt_tokens !== undefined ? item.usage : ctx.state.usage;
          const buffered = addBufferToUsage(translatedUsage, ctx.provider);
          item.usage = filterUsageForFormat(ctx.withTps(enrichUsageCost(buffered, ctx.provider, ctx.model)), ctx.sourceFormat);
        }

        const output = formatSSE(item, ctx.sourceFormat);
        ctx.reqLogger?.appendConvertedChunk?.(output);
        controller.enqueue(sharedEncoder.encode(output));
        ctx.sseEmittedCount++;
      }
    }
    if (ctx.targetFormat === FORMATS.OPENAI && ctx.sourceFormat === FORMATS.OPENAI_RESPONSES) {
      if (ctx.state.completedSent) {
        ctx.finalizeTranslatedStream();
      } else if (ctx.state.awaitingTrailingUsage && ctx.completionFlushTimer === null) {
        ctx.completionFlushTimer = setTimeout(() => {
          ctx.completionFlushTimer = null;
          if (ctx.state.completedSent || ctx.upstreamErrorForwarded) return;
          try {
            ctx.flushPendingResponsesCompletion(controller);
          } catch (error) {
            // Cancellation closes the readable side; callback or enqueue
            // failures propagate through the transform, not success.
            controller.error(error);
          }
        }, PENDING_COMPLETION_FLUSH_MS);
        ctx.completionFlushTimer.unref?.();
      }
    }
}

/**
 * Translate tail of createSSEStream's flush(): settle the unterminated tail,
 * the cut-stream terminals and the completion accounting.
 */
export function flushTranslateStream(ctx, controller) {
    // A valid Responses terminal can end without a final newline. Reuse the
    // live pipeline so client projection and raw accounting stay identical.
    // Keep malformed tails and other providers on their existing EOF paths.
    if (ctx.mode === STREAM_MODE.TRANSLATE && ctx.targetFormat === FORMATS.OPENAI_RESPONSES && ctx.buffer.trim()) {
      const tail = parseSSELine(ctx.buffer.trim(), ctx.targetFormat);
      if (tail && isOpenAIResponsesTerminalEvent(ctx.currentOpenAIResponsesEvent || ctx.currentUpstreamEvent, tail)) {
        const line = ctx.buffer;
        ctx.buffer = "";
        ctx.processLines([line], controller);
      }
    }

    // An unterminated final error line never reached the main loop: route it through the
    // same formatter instead of letting the translators ignore it and synthesize success.
    if (ctx.mode === STREAM_MODE.TRANSLATE && !ctx.upstreamErrorForwarded && ctx.buffer.trim()) {
      const tail = parseSSELine(ctx.buffer.trim(), ctx.targetFormat);
      // Raw diagnostics first; redact nested response.failed before any
      // client-facing translation or formatted error terminal.
      ctx.streamErrorPayload ??= extractStreamErrorPayload(tail);
      sanitizePublicErrorEnvelope(tail, ctx.errorSecrets);
      const tailError = translatedTerminalError(tail, ctx.nativeGemini ? FORMATS.GEMINI : ctx.sourceFormat, ctx.currentOpenAIResponsesEvent || ctx.currentUpstreamEvent);
      if (tailError) {
        ctx.streamErrorPayload ??= extractStreamErrorPayload({ error: tailError });
        const output = ctx.nativeGemini ?
        formatGoogleRpcStreamError(tailError) :
        formatTranslatedStreamError(tailError, ctx.sourceFormat, ctx.errorSecrets, ctx.targetFormat);
        ctx.reqLogger?.appendConvertedChunk?.(output);
        controller.enqueue(sharedEncoder.encode(output));
        ctx.upstreamErrorForwarded = true;
        ctx.streamDoneSent = true;
        if (ctx.sourceFormat === FORMATS.OPENAI_RESPONSES) ctx.openAIResponsesDoneSent = true;
      }
    }

    const finalizeFailedStream = () => {
      ctx.state.usage = ctx.projectClaudeOutput(ctx.state?.usage, true);
      ctx.runtime.appendRequestLog({ model: ctx.model, provider: ctx.provider, connectionId: ctx.connectionId, tokens: null, status: "FAILED STREAM_ERROR" }).catch(() => {});
      // Close the request-detail row as an error; without this call it kept
      // the "[Streaming in progress...]" placeholder with status "success".
      if (ctx.onStreamComplete && !ctx.onStreamCompleteFired) {
        ctx.onStreamCompleteFired = true;
        ctx.onStreamComplete({
          ...ctx.getAccumulatedCompletion(),
          upstreamError: ctx.streamErrorPayload
        }, ctx.state?.usage, ctx.ttftAt, ctx.completionSummary(ctx.state?.usage));
      }
    };

    if (ctx.upstreamErrorForwarded) {
      finalizeFailedStream();
      return;
    }

    if (ctx.buffer.trim()) {
      const trimmedBuffer = ctx.buffer.trim();
      const parsed = parseSSELine(trimmedBuffer, ctx.targetFormat);
      const replay = ctx.targetFormat === FORMATS.OPENAI_RESPONSES && ctx.responsesReplay.isReplay(parsed);
      if (!replay) {
        ctx.currentUpstreamEvent = ctx.observeBufferedUpstream(trimmedBuffer, ctx.currentUpstreamEvent);
        // Nested response.failed EOF tails re-parse here; keep raw diagnostics
        // and redact the public envelope before translation.
        ctx.streamErrorPayload ??= extractStreamErrorPayload(parsed);
        sanitizePublicErrorEnvelope(parsed, ctx.errorSecrets);
        /** recordCompletionData owns provider-summary ingestion for each parsed frame. */
        if (parsed && !parsed.done) {
          ctx.recordCompletionData(parsed, { trackUsage: false, content: true });
          if (ctx.targetFormat === FORMATS.CLAUDE) ctx.accumulateClaudeText(parsed);
          const extracted = extractUsage(parsed);
          if (extracted) ctx.state.usage = mergeUsage(ctx.state.usage, extracted);
        }
        if (parsed && (!parsed.done || ctx.targetFormat === FORMATS.OLLAMA)) {
          const translated = translateResponse(ctx.targetFormat, ctx.sourceFormat, parsed, ctx.state);

          if (translated?._openaiIntermediate) {
            for (const item of translated._openaiIntermediate) {
              const openaiOutput = formatSSE(item, FORMATS.OPENAI);
              ctx.reqLogger?.appendOpenAIChunk?.(openaiOutput);
            }
          }

          if (ctx.nativeGemini) {
            controller.enqueue(sharedEncoder.encode(formatSSE(antigravityGeminiResponse(parsed, ctx.toolNameMap, true), FORMATS.GEMINI)));
          }
          if (!ctx.nativeGemini && translated?.length > 0) {
            for (let item of translated) {
              if (item === null || item === undefined) continue;
        if (!prepareGeminiChatUsage(ctx, item)) continue;
              item = ctx.projectResponsesTerminalMargin(item);
              if (ctx.sourceFormat === FORMATS.OPENAI) restoreOpenAIToolNames(item, ctx.toolNameMap);
              const output = formatSSE(item, ctx.sourceFormat);
              ctx.reqLogger?.appendConvertedChunk?.(output);
              controller.enqueue(sharedEncoder.encode(output));
            }
          }
        }
      }
    }

    // A Gemini-family stream that reaches EOF without a finish reason or a prompt
    // block was cut off. The null flush below would invent a successful end and
    // release buffered tool calls, so end it with an error (upstream #4486).
    // A translated Responses stream with no terminal event is cut off the same way
    // (upstream #4490). A Claude client on a Chat Completions upstream gets the
    // same treatment when neither a finish reason nor [DONE] arrived (upstream
    // #3860). A sentinel alone is compatible with text-only streams, but
    // cannot complete buffered tool calls when upstream terminal tracking failed.
    // Even valid, complete argument JSON is not a success terminal: require
    // finish_reason before [DONE] so a cut turn never authorizes a tool call.
    const keepsOpenAIResponsesFormat = ctx.targetFormat === FORMATS.OPENAI_RESPONSES && ctx.sourceFormat === FORMATS.OPENAI_RESPONSES;
    const cutGemini = !ctx.nativeGemini && GEMINI_FAMILY_FORMATS.has(ctx.targetFormat) && !ctx.state.finishReason;
    const cutResponses = ctx.targetFormat === FORMATS.OPENAI_RESPONSES && !keepsOpenAIResponsesFormat &&
      !ctx.state.finishReason && !ctx.openAIResponsesTerminalSeen && ctx.upstreamTerminal.outcome !== "success";
    const cutChatForClaude = ctx.sourceFormat === FORMATS.CLAUDE && ctx.targetFormat === FORMATS.OPENAI &&
      ctx.state.messageStartSent && !ctx.state.claudeFinishHandled && (
        (ctx.state.claudeSawToolCalls && ctx.upstreamTerminal.outcome !== "success") ||
        (!ctx.streamDoneSent && !parseSSELine(ctx.buffer.trim(), ctx.targetFormat)?.done)
      );
    if (cutGemini || cutResponses || cutChatForClaude) {
      // Claude clients retry overloaded_error; a dropped Chat stream is transient.
      const claudeErrorType = cutChatForClaude ? "overloaded_error" : "api_error";
      ctx.streamErrorPayload = {
        type: ctx.sourceFormat === FORMATS.CLAUDE ? claudeErrorType : "server_error",
        code: "incomplete_upstream_stream",
        message: cutGemini ? "Gemini stream ended before a finish reason" :
          cutResponses ? "Responses stream ended before a terminal event" : "Upstream stream ended before a finish reason"
      };
      const output = formatTranslatedStreamError(ctx.streamErrorPayload, ctx.sourceFormat, ctx.errorSecrets);
      ctx.reqLogger?.appendConvertedChunk?.(output);
      controller.enqueue(sharedEncoder.encode(output));
      // The partial output was still generated, so account for it.
      ctx.state.usage = ctx.projectClaudeOutput(ctx.state?.usage, true);
      if (!hasValidUsage(ctx.state.usage) && ctx.totalContentLength > 0) {
        ctx.state.usage = mergeUsage(ctx.state.usage, ctx.estimateStreamUsage(ctx.totalContentLength, ctx.sourceFormat));
      }
      if (hasValidUsage(ctx.state.usage)) logUsage(ctx.state.provider || ctx.targetFormat, ctx.state.usage, ctx.model, ctx.connectionId, ctx.apiKey);
      finalizeFailedStream();
      return;
    }

    const flushed = translateResponse(ctx.targetFormat, ctx.sourceFormat, null, ctx.state);

    if (flushed?._openaiIntermediate) {
      for (const item of flushed._openaiIntermediate) {
        const openaiOutput = formatSSE(item, FORMATS.OPENAI);
        ctx.reqLogger?.appendOpenAIChunk?.(openaiOutput);
      }
    }

    if (!ctx.nativeGemini && flushed?.length > 0) {
      for (let item of flushed) {
        if (item === null || item === undefined) continue;
        if (!prepareGeminiChatUsage(ctx, item)) continue;
        item = ctx.projectResponsesTerminalMargin(item);
        if (ctx.sourceFormat === FORMATS.OPENAI) restoreOpenAIToolNames(item, ctx.toolNameMap);
        const output = formatSSE(item, ctx.sourceFormat);
        ctx.reqLogger?.appendConvertedChunk?.(output);
        controller.enqueue(sharedEncoder.encode(output));
      }
    }

    // Synthesize response.failed if a Responses passthrough stream never reached a terminal event
    if (keepsOpenAIResponsesFormat && !ctx.openAIResponsesTerminalSeen) {
      const failedOutput = formatIncompleteOpenAIResponsesStreamFailure();
      ctx.reqLogger?.appendConvertedChunk?.(failedOutput);
      controller.enqueue(sharedEncoder.encode(failedOutput));
      ctx.openAIResponsesTerminalSeen = true;
    }

    // Every OpenAI-shaped client stream ends with the [DONE] sentinel, whatever
    // the upstream protocol: Gemini and Ollama upstreams close without one.
    const needsOpenAIDone = !ctx.nativeGemini && (ctx.sourceFormat === FORMATS.OPENAI || keepsOpenAIResponsesFormat);
    if (needsOpenAIDone && !ctx.openAIResponsesDoneSent && !ctx.streamDoneSent) {
      const doneOutput = "data: [DONE]\n\n";
      ctx.reqLogger?.appendConvertedChunk?.(doneOutput);
      controller.enqueue(sharedEncoder.encode(doneOutput));
      ctx.openAIResponsesDoneSent = true;
      ctx.streamDoneSent = true;
    }

    ctx.finalizeTranslatedStream();
}
