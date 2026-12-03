import { applyStreamQuirks } from "../streamQuirks.js";
import { decloakToolName } from "../claudeCloaking.js";
import { restoreOpenAIToolNames } from "../../translator/concerns/toolCall.js";
import { extractUsage, mergeUsage, resolveProvisionalOutput, hasValidUsage, addBufferToUsage, filterUsageForFormat, enrichUsageCost, logUsage } from "../usageTracking.js";
import { parseSSELine, hasValuableContent, fixInvalidId, ensureStreamToolCallIds } from "../streamHelpers.js";
import { PROVIDERS } from "../../config/providers.js";
import { FORMATS } from "../../translator/formats.js";
import { flushMinimaxThinkingStreamState, stripClientReasoningDelta } from "../minimaxThinkingStream.js";
import { isProviderKeepaliveEvent } from "../providerKeepalive.js";
import { extractStreamErrorPayload } from "../streamLifecycle.js";
import { formatIncompleteOpenAIResponsesStreamFailure } from "../responsesStreamHelpers.js";
import { isString } from "../../../src/shared/utils/typeChecks.js";
import {
  sharedEncoder,
  sseLineData,
  startsSplitData,
  sanitizePublicErrorEnvelope,
  formatTranslatedStreamError,
  isUsageOnlyChunk } from
"./shared.js";

const GEMINI_PASSTHROUGH_PROVIDERS = new Set(["antigravity", "agy", "gemini", "gemini-cli", "gc", "vertex"]);

/** Forwarded `data:x` lines are written as `data: x`. */
const spaceDataField = (line) => line.replace(/^data:(?! )/, "data: ");

// A gateway's own charge (Cheaper Inference `buyer_cost_micro`) is not part of the
// Messages usage contract, so a native Claude stream does not relay it
// (OmniRoute #21136). Returns whether the event changed.
function omitBuyerCost(event) {
  if (event?.type !== "message_delta" || !event.usage || !Object.hasOwn(event.usage, "buyer_cost_micro")) return false;
  delete event.usage.buyer_cost_micro;
  return true;
}

/**
 * Passthrough line stage of createSSEStream: normalize and forward one upstream
 * line. Every per-request value it reads or assigns lives on `ctx`.
 */
export function processPassthroughLine(ctx, line, trimmed, mayHold, controller) {
    let output;
    let injectedUsage = false;
    let pendingInlineThinkingOutput = "";
    const inlineThinkingRecoveryChoices = [];

    const dataValue = sseLineData(trimmed);
    const isDoneLine = dataValue === "[DONE]";
    const isDataLine = dataValue !== null;
    if (ctx.filterEmptyOpenAIFrames) {
      if (!trimmed) {
        ctx.pendingSSEFields = "";
        const forwardTerminator = ctx.sseFrameHasData || ctx.sseFrameHasComment;
        ctx.sseFrameHasData = false;
        ctx.sseFrameHasComment = false;
        ctx.currentUpstreamEvent = null;
        if (!forwardTerminator) {
          return;
        }
      } else if (trimmed.startsWith(":")) {
        ctx.sseFrameHasComment = true;
      } else if (!isDataLine && /^(?:id|event|retry)(?::|$)/.test(trimmed)) {
        // Bound buffering for a malformed stream that never terminates a frame.
        if (ctx.pendingSSEFields.length + line.length < 65536) ctx.pendingSSEFields += line + "\n";
        return;
      }
    }
    const upstreamEventForLine = isDataLine ? ctx.currentUpstreamEvent : null;
    if (isDataLine) ctx.currentUpstreamEvent = null;
    if (isDoneLine) {
      if (ctx.streamDoneSent) return;
      pendingInlineThinkingOutput = ctx.flushInlineThinkingStates();
      ctx.emitPendingUsageEstimate(controller);
      ctx.streamDoneSent = true;
      ctx.upstreamTerminal.observe({ rawDone: true, eventName: upstreamEventForLine });
    }

    if ((isDataLine || trimmed.startsWith("{")) && !isDoneLine && (isDataLine ? dataValue : trimmed)) {
      try {
        const upstreamChunk = JSON.parse(isDataLine ? dataValue : trimmed);
        const gatewayError = ctx.maskedGatewayErrorEnvelope(upstreamChunk);
        const parsed = gatewayError ?? upstreamChunk;
        // A replayed Responses frame re-sends a sequence_number that was
        // already forwarded. Forwarding it again duplicates its content,
        // and its held event label has to go with it.
        if (ctx.responsesPassthrough && ctx.responsesReplay.isReplay(parsed)) {
          ctx.pendingSSEFields = "";
          return;
        }
        ctx.streamErrorPayload ??= extractStreamErrorPayload(parsed);
        const publicError = sanitizePublicErrorEnvelope(parsed, ctx.errorSecrets);

        // OpenAI-format upstreams may stream `delta.content` as typed part
        // arrays (Mistral thinking chunks). Fold them into the string
        // `content` / `reasoning_content` the chat-chunk contract requires
        // before any client-visible path sees the chunk (OmniRoute #15757).

        if (Array.isArray(parsed?.choices)) {
          ctx.inlineThinkingChunkMeta = {
            id: parsed.id,
            object: parsed.object,
            created: parsed.created,
            model: parsed.model
          };
        }

        const openAITokenLimitFrame = ctx.isOpenAITokenLimitFrame(parsed);
        const idFixed = fixInvalidId(parsed);

        // Decloak tool names in Claude content_block_start events.
        // claude→claude passthrough doesn't go through translateResponse (which
        // applies toolNameMap in TRANSLATE mode), so without this the client
        // receives suffixed names (e.g. "Execute_ide") it doesn't recognize.
        let toolNameDecloaked = false;
        if (parsed?.type === "content_block_start" && parsed?.content_block?.type === "tool_use") {
          const original = decloakToolName(parsed.content_block.name, ctx.toolNameMap, ctx.claudeCloaked);
          if (original !== parsed.content_block.name) {
            parsed.content_block = { ...parsed.content_block, name: original };
            toolNameDecloaked = true;
          }
        }
        if (restoreOpenAIToolNames(parsed, ctx.toolNameMap)) toolNameDecloaked = true;

        let fieldsInjected = applyStreamQuirks(parsed, { provider: ctx.provider, format: ctx.targetFormat, omitBuyerCost, sanitizeMinimaxThinking: ctx.sanitizeMinimaxThinking, minimaxThinkingState: ctx.minimaxThinkingState }) || gatewayError !== null;

        // Same-format OpenAI passthrough uses reasoning_content on the
        // client wire and terminates each choice once. Provider-specific
        // normalizers already ran, so canonical values remain authoritative.
        const normalized = ctx.normalizeOpenAIPassthroughChunk(parsed);
        fieldsInjected = normalized.changed || fieldsInjected;
        if (!normalized.keep) return;

        ctx.upstreamTerminal.observe({ chunk: parsed, eventName: upstreamEventForLine });
        if (
        ctx.targetFormat === FORMATS.CLAUDE &&
        parsed?.type === "message_stop" &&
        ctx.upstreamTerminal.outcome === "success")
        ctx.claudeTerminalSeen = true;
        ctx.recordCompletionData(parsed, { trackUsage: false, tokenLimit: openAITokenLimitFrame });


        // Usage-only OpenAI chunks have choices:[] and would otherwise
        // be discarded as empty before accounting sees them.
        const extracted = extractUsage(parsed);
        if (extracted) {
          ctx.usage = mergeUsage(ctx.usage, extracted);
        }
        if (!hasValuableContent(parsed, ctx.targetFormat || FORMATS.OPENAI) && !extracted) return;
        if (ctx.dropUnrequestedUsageChunk && !publicError && !gatewayError && isUsageOnlyChunk(parsed)) return;
        if (ctx.minimaxThinkingState) {
          const delta = parsed.choices?.[0]?.delta;
          const content = delta?.content;
          const reasoning = delta?.reasoning_content;
          if (content && isString(content)) {
            ctx.totalContentLength += content.length;
            ctx.appendContent(content);
          }
          if (reasoning && isString(reasoning)) {
            ctx.totalContentLength += reasoning.length;
            ctx.appendThinking(reasoning);
          }
          // Upstream still reasons; don't forward thinking fields to OpenAI
          // clients (OpenCode renders them).
          if (ctx.omitStreamReasoning && delta && stripClientReasoningDelta(delta)) {
            fieldsInjected = true;
          }
        }

        if (ctx.extractInlineThinking && Array.isArray(parsed.choices)) {
          for (const [position, choice] of parsed.choices.entries()) {
            const choiceIndex = Number.isInteger(choice?.index) ? choice.index : position;
            const choiceState = ctx.getInlineThinkingState(choiceIndex);
            const extractor = choiceState.extractor;
            const delta = choice.delta || (choice.delta = {});
            let nextContent = isString(delta.content) ? delta.content : "";
            let changed = false;
            let emittedInlineReasoning = false;

            const hasStructuredReasoning = delta.reasoning_content != null && !isString(
              delta.reasoning_content);
            const hasNativeReasoning = isString(delta.reasoning_content) &&
            delta.reasoning_content.length > 0;

            if (!choiceState.bypass && hasNativeReasoning) {
              const normalizedNativeReasoning = ctx.normalizeNativeReasoningAfterInline(
                choiceState,
                delta.reasoning_content
              );
              if (normalizedNativeReasoning !== delta.reasoning_content) {
                delta.reasoning_content = normalizedNativeReasoning;
                changed = true;
              }
            }

            if (!choiceState.bypass && hasStructuredReasoning) {
              const pending = extractor.failOpen();
              choiceState.bypass = true;
              if (pending.content) {
                if (isString(delta.content)) {
                  nextContent = `${pending.content}${delta.content}`;
                  changed = true;
                } else if (delta.content == null) {
                  nextContent = pending.content;
                  changed = true;
                } else {
                  inlineThinkingRecoveryChoices.push({
                    index: choiceIndex,
                    delta: { content: pending.content },
                    finish_reason: null
                  });
                  ctx.totalContentLength += pending.content.length;
                  ctx.appendContent(pending.content);
                }
              }
            } else if (!choiceState.bypass && isString(delta.content)) {
              const extractedThink = extractor.process(delta.content);
              nextContent = extractedThink.content;
              changed = extractedThink.changed || extractedThink.content !== delta.content;
              if (extractedThink.reasoning) {
                delta.reasoning_content = ctx.appendInlineThinkingReasoning(
                  choiceState,
                  delta.reasoning_content,
                  extractedThink.reasoning
                );
                changed = true;
                emittedInlineReasoning = true;
              }
            }

            if (choice.finish_reason) {
              const pending = extractor.flush();
              if (pending.content) {
                nextContent += pending.content;
                changed = true;
              }
              if (pending.reasoning) {
                delta.reasoning_content = ctx.appendInlineThinkingReasoning(
                  choiceState,
                  delta.reasoning_content,
                  pending.reasoning
                );
                changed = true;
                emittedInlineReasoning = true;
              }
              ctx.inlineThinkingStates.delete(choiceIndex);
            }

            if (changed) {
              fieldsInjected = true;
              if (nextContent.length > 0) delta.content = nextContent;else
              delete delta.content;
            }

            ctx.trackInlineThinkingReasoning(
              choiceState,
              delta.reasoning_content,
              emittedInlineReasoning ? "inline" : hasNativeReasoning ? "native" : null
            );
          }
        }

        if (inlineThinkingRecoveryChoices.length > 0) {
          const recoveryChunk = {
            id: ctx.inlineThinkingChunkMeta?.id || parsed.id || `chatcmpl-${Date.now()}`,
            object: ctx.inlineThinkingChunkMeta?.object || parsed.object || "chat.completion.chunk",
            created: ctx.inlineThinkingChunkMeta?.created || parsed.created || Math.floor(Date.now() / 1000),
            model: ctx.inlineThinkingChunkMeta?.model || parsed.model || ctx.model || "unknown",
            choices: inlineThinkingRecoveryChoices
          };
          pendingInlineThinkingOutput += `data: ${JSON.stringify(recoveryChunk)}\n\n`;
        }

        // Mark tool calls opened only once the chunk is certain to reach the
        // client; a dropped opening fragment must not leave later ones id-less (#1433).
        if (ensureStreamToolCallIds(parsed, ctx.openedToolCalls)) fieldsInjected = true;
        ctx.recordCompletionData(parsed, { summary: false, trackUsage: false, content: true });

        // After content accounting, so rebuilt items are not counted twice.
        if (ctx.backfillResponsesOutput?.(parsed)) fieldsInjected = true;

        // Detect terminal chunk in both OpenAI (choices[0].finish_reason) and
        // Gemini-family (response.candidates[0].finishReason) passthrough shapes.
        if (parsed.id || parsed.model) ctx.usageChunkMeta = { id: parsed.id, created: parsed.created, model: parsed.model };
        const isFinishChunk = parsed.choices?.some?.((choice) => choice?.finish_reason) ||
        parsed.response?.candidates?.[0]?.finishReason;
        const formatLine = (obj) => isDataLine ? `data: ${JSON.stringify(obj)}\n` : `${JSON.stringify(obj)}\n`;
        const lateUsage = ctx.pendingUsageEstimate && hasValidUsage(parsed.usage);
        if (ctx.provider !== "replicate" && isFinishChunk && !hasValidUsage(ctx.usage) && (!ctx.targetFormat || ctx.targetFormat === FORMATS.OPENAI) && (ctx.providerBody?.stream_options?.include_usage === true || ctx.body?.stream_options?.include_usage === true)) {
          ctx.pendingUsageEstimate = true;
        } else if (ctx.provider !== "replicate" && isFinishChunk && !hasValidUsage(ctx.usage)) {
          const estimated = mergeUsage(ctx.usage, addBufferToUsage(ctx.estimateStreamUsage(ctx.totalContentLength, FORMATS.OPENAI)));
          parsed.usage = filterUsageForFormat(ctx.withTps(enrichUsageCost(estimated, ctx.provider, ctx.model)), FORMATS.OPENAI);
          output = formatLine(parsed);
          injectedUsage = true;
        } else if ((isFinishChunk || lateUsage) && ctx.usage) {
          ctx.pendingUsageEstimate = false;
          const buffered = addBufferToUsage(ctx.usage, ctx.provider);
          parsed.usage = filterUsageForFormat(ctx.withTps(enrichUsageCost(buffered, ctx.provider, ctx.model)), FORMATS.OPENAI);
          output = formatLine(parsed);
          injectedUsage = true;
        } else if (idFixed || fieldsInjected) {
          output = formatLine(parsed);
          injectedUsage = true;
        }

        // OpenAI finish_reason can precede a usage-only chunk, so its
        // callback waits for flush. Wrapped Antigravity terminal chunks
        // do not. A direct Gemini shape without a declared wire format
        // is the legacy helper contract and completes immediately;
        // explicit Gemini streams defer so trailing usage/tool parts win.
        const immediateGeminiTerminal =
        parsed.response?.candidates?.some?.((candidate) => candidate?.finishReason) ||
        ctx.targetFormat == null && parsed.candidates?.some?.((candidate) => candidate?.finishReason);
        if (immediateGeminiTerminal && ctx.onStreamComplete && !ctx.onStreamCompleteFired) {
          if (ctx.provider !== "replicate" && !hasValidUsage(ctx.usage) && ctx.totalContentLength > 0) {
            ctx.usage = mergeUsage(ctx.usage, ctx.estimateStreamUsage(ctx.totalContentLength, FORMATS.GEMINI));
          }
          ctx.onStreamCompleteFired = true;
          ctx.onStreamComplete(
            {
              ...ctx.getAccumulatedCompletion(),
              ...(ctx.hadToolCalls ? { hadToolCalls: true } : null),
              ...(ctx.toolCallNames.size ? { toolCallNames: [...ctx.toolCallNames] } : null)
            },
            ctx.usage,
            ctx.ttftAt,
            ctx.completionSummary(ctx.usage)
          );
        }
        if (toolNameDecloaked && !injectedUsage) {
          output = isDataLine ? `data: ${JSON.stringify(parsed)}\n` : `${JSON.stringify(parsed)}\n`;
          injectedUsage = true;
        }
        // A redaction mutated the frame, so the raw `line` fallback below would
        // forward the unsanitized bytes; re-serialize instead.
        if (publicError) {
          output = isDataLine ? `data: ${JSON.stringify(parsed)}\n` : `${JSON.stringify(parsed)}\n`;
          injectedUsage = true;
        }
      } catch {
        if (mayHold && startsSplitData(trimmed)) {
          ctx.currentUpstreamEvent = upstreamEventForLine;
          ctx.holdSplitData(line);
          return;
        }
        ctx.upstreamTerminal.fail();
        // Skip non-JSON data lines silently — don't forward garbage to clients.
        // Upstream providers sometimes return plain-text errors (HTML, rate-limit
        // messages) in the SSE stream that would break downstream JSON decoders.
        return;
      }
    }

    if (!injectedUsage) {
      output = spaceDataField(line) + "\n";
    }

    if (pendingInlineThinkingOutput) output = pendingInlineThinkingOutput + output;

    if (ctx.filterEmptyOpenAIFrames && isDataLine) {
      ctx.sseFrameHasData = true;
      output = ctx.pendingSSEFields + output;
      ctx.pendingSSEFields = "";
    } else if (ctx.responsesPassthrough) {
      // The held Responses label belongs in front of the line it labels;
      // a line that carries no frame of its own flushes it first.
      output = ctx.pendingSSEFields + output;
      ctx.pendingSSEFields = "";
    }

    if (isDataLine) ctx.dataFrameOpen = true;else
    if (!trimmed) ctx.dataFrameOpen = false;
    ctx.reqLogger?.appendConvertedChunk?.(output);
    controller.enqueue(sharedEncoder.encode(output));
    return;
}

/**
 * Passthrough tail of createSSEStream's flush(): settle the unterminated tail,
 * the terminator and the completion accounting.
 */
export function flushPassthroughStream(ctx, controller) {
    if (ctx.sanitizeMinimaxThinking) {
      const tail = flushMinimaxThinkingStreamState(ctx.minimaxThinkingState);
      if (tail.content || tail.reasoning) {
        if (tail.reasoning) {
          ctx.totalContentLength += tail.reasoning.length;
          ctx.appendThinking(tail.reasoning);
        }
        if (tail.content) {
          ctx.totalContentLength += tail.content.length;
          ctx.appendContent(tail.content);
        }
        const flushedDelta = {
          ...(tail.content ? { content: tail.content } : null),
          ...(!ctx.omitStreamReasoning && tail.reasoning ? { reasoning_content: tail.reasoning } : null)
        };
        if (Object.keys(flushedDelta).length > 0) {
          const flushed = {
            object: "chat.completion.chunk",
            created: Math.floor(Date.now() / 1000),
            model: ctx.model || "unknown",
            choices: [{ index: 0, delta: flushedDelta }]
          };
          const flushedOutput = `data: ${JSON.stringify(flushed)}\n`;
          ctx.reqLogger?.appendConvertedChunk?.(flushedOutput);
          controller.enqueue(sharedEncoder.encode(flushedOutput));
        }
      }
    }

    const pendingInlineThinkingOutput = ctx.flushInlineThinkingStates();
    if (pendingInlineThinkingOutput) {
      ctx.reqLogger?.appendConvertedChunk?.(pendingInlineThinkingOutput);
      controller.enqueue(sharedEncoder.encode(pendingInlineThinkingOutput));
    }

    // Decide the unterminated candidate using its final partial line too.
    if (ctx.filterProviderKeepalive && (ctx.keepaliveCandidate.length || (ctx.keepaliveFrameStart && isProviderKeepaliveEvent(ctx.buffer.replace(/\r$/, ""))))) {
      const tail = ctx.buffer;
      ctx.buffer = "";
      const selected = ctx.selectKeepaliveLines(tail ? [tail] : [], true);
      if (selected.length) {
        // The final partial line retains the existing tail handling.
        if (tail && selected[selected.length - 1] === tail) ctx.buffer = selected.pop();
        ctx.processLines(selected, controller);
      }
    }

    if (ctx.buffer) {
      const trimmedBuffer = ctx.buffer.trim();
      const bufferedChunk = parseSSELine(trimmedBuffer, ctx.targetFormat);
      const parsed = ctx.maskedGatewayErrorEnvelope(bufferedChunk) ?? bufferedChunk;
      const bufferedError = extractStreamErrorPayload(parsed);
      let output = "";
      if (parsed?.done) {
        if (!ctx.streamDoneSent) {
          ctx.emitPendingUsageEstimate(controller);
          ctx.upstreamTerminal.observe({ rawDone: true, eventName: ctx.currentUpstreamEvent });
          ctx.currentUpstreamEvent = null;
          ctx.streamDoneSent = true;
          output = "data: [DONE]\n\n";
        }
      } else if (bufferedError) {
        // Match the live error boundary: retain raw diagnostics before redacting public fields.
        ctx.streamErrorPayload ??= bufferedError;
        sanitizePublicErrorEnvelope(parsed, ctx.errorSecrets);
        ctx.upstreamTerminal.observe({ chunk: parsed, eventName: ctx.currentUpstreamEvent });
        ctx.currentUpstreamEvent = null;
        ctx.recordCompletionData(parsed, { content: true });
        const prefix = sseLineData(trimmedBuffer) !== null ? "data: " : "";
        output = `${prefix}${JSON.stringify(parsed)}\n\n`;
      } else if (parsed && ctx.targetFormat === FORMATS.OPENAI) {
        const tokenLimit = ctx.isOpenAITokenLimitFrame(parsed);
        PROVIDERS[ctx.provider]?.normalizeStreamChunk?.(parsed);
        const normalized = ctx.normalizeOpenAIPassthroughChunk(parsed);
        if (normalized.keep) {
          // An unterminated final error frame never reached the main loop; capture the
          // raw payload for settlement and redact the public copy before it goes out.
          ctx.streamErrorPayload ??= extractStreamErrorPayload(parsed);
          sanitizePublicErrorEnvelope(parsed, ctx.errorSecrets);
          ctx.upstreamTerminal.observe({ chunk: parsed, eventName: ctx.currentUpstreamEvent });
          ctx.currentUpstreamEvent = null;
          ctx.recordCompletionData(parsed, { content: true, tokenLimit });
          const prefix = sseLineData(trimmedBuffer) !== null ? "data: " : "";
          const unrequested = ctx.dropUnrequestedUsageChunk && isUsageOnlyChunk(parsed) && !ctx.streamErrorPayload;
          if (unrequested) ctx.usage = mergeUsage(ctx.usage, extractUsage(parsed));
          output = unrequested ? "" : `${prefix}${JSON.stringify(parsed)}\n\n`;
        }
      } else if (ctx.responsesPassthrough && parsed && ctx.responsesReplay.isReplay(parsed)) {
        // The unterminated final frame is a replay: drop it and the label
        // it was holding.
        ctx.pendingSSEFields = "";
      } else if (!(ctx.filterEmptyOpenAIFrames && /^(?:id|event|retry)(?::|$)/.test(trimmedBuffer))) {
        ctx.currentUpstreamEvent = ctx.observeBufferedUpstream(trimmedBuffer, ctx.currentUpstreamEvent);
        if (parsed) ctx.recordCompletionData(parsed, { content: true });
        output = omitBuyerCost(parsed) ? `data: ${JSON.stringify(parsed)}` : spaceDataField(ctx.buffer);
        if (!/\r?\n\r?\n$/.test(output)) output = `${output.replace(/\s+$/, "")}\n\n`;
      }
      if (output && ctx.filterEmptyOpenAIFrames && sseLineData(trimmedBuffer) !== null) {
        output = ctx.pendingSSEFields + output;
        ctx.pendingSSEFields = "";
      } else if (output && ctx.responsesPassthrough) {
        // The held Responses label belongs in front of the frame it labels.
        output = ctx.pendingSSEFields + output;
        ctx.pendingSSEFields = "";
      }
      if (output) {
        ctx.dataFrameOpen = false;
        ctx.reqLogger?.appendConvertedChunk?.(output);
        controller.enqueue(sharedEncoder.encode(output));
      }
    }

    if (ctx.pendingSSEFields && ctx.responsesPassthrough) {
      // A Responses label whose frame never arrived still belongs to the client.
      ctx.reqLogger?.appendConvertedChunk?.(ctx.pendingSSEFields);
      controller.enqueue(sharedEncoder.encode(ctx.pendingSSEFields));
      ctx.pendingSSEFields = "";
    }

    ctx.emitPendingUsageEstimate(controller);
    ctx.usage = resolveProvisionalOutput(ctx.usage, ctx.claudeOutputChars);
    if (ctx.provider !== "replicate" && !hasValidUsage(ctx.usage) && ctx.totalContentLength > 0) {
      ctx.usage = mergeUsage(ctx.usage, ctx.estimateStreamUsage(ctx.totalContentLength, FORMATS.OPENAI));
    }

    if (hasValidUsage(ctx.usage)) {
      logUsage(ctx.provider, ctx.usage, ctx.model, ctx.connectionId, ctx.apiKey);
    } else {
      ctx.runtime.appendRequestLog({ model: ctx.model, provider: ctx.provider, connectionId: ctx.connectionId, tokens: null, status: "200 OK" }).catch(() => {});
    }

    // IMPORTANT: In passthrough mode we still must terminate the SSE stream.
    // Some clients (e.g. OpenClaw) expect the OpenAI-style sentinel:
    //   data: [DONE]\n\n
    // Without it they can hang until timeout and trigger failover.
    // Gemini-family clients (Antigravity, Vertex, Gemini) reject this sentinel with 400 syntax errors.
    const isGeminiFamily = GEMINI_PASSTHROUGH_PROVIDERS.has(ctx.provider);
    const isClaudeStream = ctx.targetFormat === FORMATS.CLAUDE;
    const isResponsesStream = ctx.targetFormat === FORMATS.OPENAI_RESPONSES;
    if (isClaudeStream && !ctx.claudeTerminalSeen && !ctx.streamErrorPayload) {
      throw Object.assign(new Error("Claude passthrough stream ended before message_stop"), { code: "incomplete_upstream_stream" });
    }
    if (isResponsesStream && ctx.upstreamTerminal.outcome !== "success") {
      const failedOutput = formatIncompleteOpenAIResponsesStreamFailure();
      ctx.upstreamTerminal.observe({
        eventName: "response.failed",
        chunk: { type: "response.failed", response: { status: "failed" } }
      });
      ctx.reqLogger?.appendConvertedChunk?.(failedOutput);
      controller.enqueue(sharedEncoder.encode(failedOutput));
    }
    // Chat output followed by EOF with neither a finish reason nor [DONE] was cut
    // off. Appending [DONE] would pass the partial answer off as complete.
    if (ctx.targetFormat === FORMATS.OPENAI && !isGeminiFamily && !ctx.streamDoneSent && !ctx.streamErrorPayload &&
        ctx.openAIOutputSeen && ctx.passthroughFinishedChoices.size === 0) {
      ctx.streamErrorPayload = {
        type: "server_error",
        code: "incomplete_upstream_stream",
        message: "Upstream stream ended before a finish reason"
      };
      ctx.upstreamTerminal.fail();
      const errorOutput = `${ctx.dataFrameOpen ? "\n" : ""}${formatTranslatedStreamError(ctx.streamErrorPayload, FORMATS.OPENAI, ctx.errorSecrets)}`;
      ctx.reqLogger?.appendConvertedChunk?.(errorOutput);
      controller.enqueue(sharedEncoder.encode(errorOutput));
      ctx.streamDoneSent = true;
    }
    if (
    !ctx.streamDoneSent &&
    !isGeminiFamily &&
    !isClaudeStream &&
    ctx.upstreamTerminal.outcome !== "failure")
    {
      // Close the open frame first, or [DONE] would join its data.
      const doneOutput = `${ctx.dataFrameOpen ? "\n" : ""}data: [DONE]\n\n`;
      ctx.reqLogger?.appendConvertedChunk?.(doneOutput);
      controller.enqueue(sharedEncoder.encode(doneOutput));
    }

    if (ctx.onStreamComplete && !ctx.onStreamCompleteFired) {
      ctx.onStreamCompleteFired = true;
      ctx.onStreamComplete({
        ...ctx.getAccumulatedCompletion(),
        ...(ctx.hadToolCalls ? { hadToolCalls: true } : null),
        ...(ctx.toolCallNames.size ? { toolCallNames: [...ctx.toolCallNames] } : null),
        ...(ctx.streamErrorPayload ? { upstreamError: ctx.streamErrorPayload } : null)
      }, ctx.usage, ctx.ttftAt, ctx.completionSummary(ctx.usage));
    }
    return;
}
