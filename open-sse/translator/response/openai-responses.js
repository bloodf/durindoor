/**
 * Translator: OpenAI Chat Completions → OpenAI Responses API (response)
 * Converts streaming chunks from Chat Completions to Responses API events
 *
 * Tool-call shape follows the Responses API spec (OmniRoute #6937): function
 * and custom tool items carry status in_progress/completed, custom tools
 * (apply_patch) stream via custom_tool_call_input.* events, and output_index
 * is offset past a preceding reasoning item so items never collide at 0.
 */
import { register } from "../registry.js";
import { FORMATS } from "../formats.js";
import { extractReasoningText } from "../concerns/reasoning.js";
import { resolveInlineThinkingFormat, trackInlineExtractorHold } from "../../utils/inlineThinking.js";
import { INLINE_THINKING_FORMATS } from "../../providers/schema.js";
import { createThinkTagStreamExtractor } from "../../utils/thinkStripper.js";
import { isInternalReasoningPlaceholder } from "../../utils/reasoningPlaceholder.js";
import { normalizeArrayContentDelta } from "../../utils/arrayContentDelta.js";
import { RESPONSES_ITEM, MODEL_FALLBACK } from "../schema/index.js";
import { isUpstreamErrorObject } from "../concerns/finishReason.js";
import { isObject, isString } from "../../../src/shared/utils/typeChecks.js";
import { replaceRetained, retainedSize } from "../../utils/streamRetainedBudget.js";
import { createEventEmitter, completedUsage, sendTerminal } from "./openai-responses/eventsUsage.js";
import { startReasoning, reopenReasoning, emitReasoningDelta, closeReasoning, emitMessageContent, closeMessage } from "./openai-responses/itemLifecycle.js";
import { emitToolCall, mintMissingToolCallIds, closeToolCall } from "./openai-responses/toolLifecycle.js";
import { openaiResponsesToOpenAIResponse } from "./openai-responses/inboundEvents.js";
export { openaiResponsesToOpenAIResponse };
export { restoreResponsesToolName, resolveResponsesToolName, createResponsesToolNameResolver } from "./openai-responses/toolLifecycle.js";

/**
 * Translate OpenAI chunk to Responses API events
 * @returns {Array} Array of events with { event, data } structure
 */
export function openaiToOpenAIResponsesResponse(chunk, state) {
  if (!chunk) {
    return flushEvents(state);
  }

  if (chunk.model) state.model = chunk.model;
  // Capture Chat-stream error payloads so finish_reason error can sanitize them
  // into response.failed.error (never raw credentials). Null-safe: repo isObject
  // treats null as object. (#1331)
  if (chunk.error != null) {
    state.upstreamError = isUpstreamErrorObject(chunk.error) ?
      chunk.error :
      { message: isString(chunk.error) ? chunk.error : String(chunk.error) };
  }
  // Merge rather than overwrite so provider-only fields already extracted
  // into shared state (e.g. Kiro credits) survive the Responses projection.
  if (chunk.usage && isObject(chunk.usage)) {
    state.usage = { ...(state.usage || {}), ...chunk.usage };
  }
  const responseUsage = chunk.usage ? completedUsage(state.usage) : null;
  if (responseUsage) state.responsesUsage = responseUsage;

  if (!chunk.choices?.length) {
    // Usage-only chunks trail finish_reason when include_usage is enabled upstream.
    // Complete only when usage was actually captured — an empty-choices chunk without
    // usage (or before finish_reason deferred completion) must not complete early.
    if (state.awaitingTrailingUsage && !state.completedSent && state.responsesUsage) {
      const { events, emit } = createEventEmitter(state);
      sendTerminal(state, emit);
      return events;
    }
    return [];
  }

  // Nothing may follow response.completed: a late delta would open items after the terminal.
  if (state.completedSent) return [];

  const { events, emit } = createEventEmitter(state);

  const choice = chunk.choices[0];
  const idx = choice.index || 0;
  const delta = choice.delta || {};

  // Emit initial events
  if (!state.started) {
    state.started = true;
    state.responseId = chunk.id ? `resp_${chunk.id}` : state.responseId;

    emit("response.created", {
      type: "response.created",
      response: {
        id: state.responseId,
        object: "response",
        created_at: state.created,
        model: state.model || MODEL_FALLBACK,
        status: "in_progress",
        background: false,
        error: null,
        output: []
      }
    });

    emit("response.in_progress", {
      type: "response.in_progress",
      response: {
        id: state.responseId,
        object: "response",
        created_at: state.created,
        model: state.model || MODEL_FALLBACK,
        status: "in_progress"
      }
    });
  }

  // Fold typed content before emitting reasoning so each thinking part is emitted
  // once. Preserve vendor reasoning fields that the fold would otherwise mask.
  if (Array.isArray(delta.content)) {
    const vendorReasoning = extractReasoningText({ ...delta, content: undefined });
    if (isInternalReasoningPlaceholder(vendorReasoning)) {
      delete delta.reasoning_content;
    } else if (vendorReasoning && !delta.reasoning_content) {
      delta.reasoning_content = vendorReasoning;
    }
    normalizeArrayContentDelta(delta);
  }

  // Only the selected transport/model contract permits interpreting textual tags.
  // Keep the requested model in state: a chunk's model is upstream-controlled.
  if (resolveInlineThinkingFormat(state.provider, state.requestedModel, FORMATS.OPENAI) === INLINE_THINKING_FORMATS.THINK_TAGS) {
    const extractor = state.inlineResponsesExtractor ||= createThinkTagStreamExtractor();
    if (delta.reasoning_content != null && !isString(delta.reasoning_content)) {
      const pending = extractor.failOpen();
      trackInlineExtractorHold(state, 0, pending);
      if (pending.content && isString(delta.content)) delta.content = pending.content + delta.content;
    } else if (isString(delta.content)) {
      const input = delta.content;
      const result = extractor.process(input);
      trackInlineExtractorHold(state, input.length, result);
      delta.content = result.content;
      if (result.reasoning) delta.reasoning_content = (delta.reasoning_content || "") + result.reasoning;
    }
    if (choice.finish_reason) {
      const pending = extractor.flush();
      trackInlineExtractorHold(state, 0, pending);
      delta.content = (delta.content || "") + (pending.content || "");
      if (pending.reasoning) delta.reasoning_content = (delta.reasoning_content || "") + pending.reasoning;
    }
  }

  // Handle reasoning across vendor shapes (reasoning_content / reasoning / reasoning_details)
  const reasoningText = extractReasoningText(delta);
  if (reasoningText && !isInternalReasoningPlaceholder(reasoningText)) {
    // Reasoning that resumes after the answer needs a new item: a closed one
    // takes no more deltas (9router #4472). Trailing whitespace is not worth one.
    if (state.reasoningDone && reasoningText.trim()) reopenReasoning(state, emit);
    if (!state.reasoningDone) {
      startReasoning(state, emit, idx);
      emitReasoningDelta(state, emit, reasoningText);
    }
  }

  if (isString(delta.reasoning_encrypted_content) && delta.reasoning_encrypted_content) {
    replaceRetained(state, retainedSize(state.reasoningEncryptedContent), delta.reasoning_encrypted_content.length);
    state.reasoningEncryptedContent = delta.reasoning_encrypted_content;
    startReasoning(state, emit, idx);
  }

  // Handle text content
  if (delta.content) {
    let content = delta.content;

    // Reasoning arrived via reasoning_content (not inline <think> tags) and now
    // normal text begins → the reasoning section is over. Close it here on the
    // state transition, so consumers get an explicit "reasoning ended" event
    // before the first output_text.delta (#454) without translators having to
    // inject literal tag markers into content.
    if (state.reasoningId && !state.reasoningDone && !state.inThinking) {
      closeReasoning(state, emit);
    }

    if (content) {
      emitMessageContent(state, emit, idx, content, RESPONSES_ITEM.OUTPUT_TEXT);
    }
  }

  if (isString(delta.refusal) && delta.refusal) {
    closeReasoning(state, emit);
    emitMessageContent(state, emit, idx, delta.refusal, RESPONSES_ITEM.REFUSAL);
  }

  /** Keep interleaved tool calls from closing text before later deltas arrive. */
  // output_text.done is emitted once finish_reason closes the message.
  if (delta.tool_calls && delta.tool_calls.length) {
    for (const tc of delta.tool_calls) {
      emitToolCall(state, emit, tc);
    }
  }

  // Handle finish_reason. length/content_filter → incomplete; error → failed;
  // stop/tool_calls (and other clean ends) still complete. (#1331 / #1089)
  if (choice.finish_reason) {
    state.finishReason = choice.finish_reason;
    for (const i in state.msgItemAdded) closeMessage(state, emit, i);
    closeReasoning(state, emit);
    mintMissingToolCallIds(state, emit);
    for (const i in state.funcCallIds) closeToolCall(state, emit, i);
    if (state.responsesUsage) {
      sendTerminal(state, emit);
    } else {
      state.awaitingTrailingUsage = true;
    }
  }

  return events;
}

function flushEvents(state) {
  if (state.completedSent) return [];

  const { events, emit } = createEventEmitter(state);

  for (const i in state.msgItemAdded) closeMessage(state, emit, i);
  closeReasoning(state, emit);
  mintMissingToolCallIds(state, emit);
  for (const i in state.funcCallIds) closeToolCall(state, emit, i);
  sendTerminal(state, emit);

  return events;
}

// Register both directions
register(FORMATS.OPENAI, FORMATS.OPENAI_RESPONSES, null, openaiToOpenAIResponsesResponse);
register(FORMATS.OPENAI_RESPONSES, FORMATS.OPENAI, null, openaiResponsesToOpenAIResponse);
