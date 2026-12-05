// Per-choice inline <think> projection state for createSSEStream passthrough.
// Extracted from open-sse/utils/stream.js without behavior change: the routine
// bodies below are the stream.js bodies with their closure captures replaced by
// explicit ports. Nothing here is shared across streams; every stream creates
// its own projection, and the state map is the one the stream exposes on ctx.
//
// Production boundary: createSSEStream (stream.js) creates one projection per
// stream, holds no copy of these routines, and assigns the returned map and
// routines onto the stage ctx used by streamStages/passthrough.js (live
// per-choice extraction, [DONE] and EOF flush).

import { createThinkTagStreamExtractor } from "../thinkStripper.js";
import { appendReasoningText } from "../../translator/concerns/reasoning.js";
import { isString } from "../typeChecks.js";

/**
 * @typedef {object} InlineThinkingChoiceState
 * @property {{process: function(string): object, flush: function(): object, failOpen: function(): object}} extractor
 *   Streaming <think> extractor (createThinkTagStreamExtractor) owning split-marker buffering.
 * @property {boolean} bypass - Set by the passthrough stage once structured reasoning fails the extractor open.
 * @property {boolean} reasoningSeen - Any non-empty reasoning was emitted for this choice.
 * @property {boolean} reasoningEndsWithNewline - Last emitted reasoning ended with "\n".
 * @property {"inline"|"native"|null} lastReasoningSource - Source of the last emitted reasoning.
 */

/**
 * Create the inline-thinking projection for one stream.
 *
 * Ports (all explicit; mutable stream values are read or updated through live
 * callbacks at call time, never snapshotted):
 * @param {object} ports
 * @param {boolean} ports.extractInlineThinking - stream.js `extractInlineThinking` (const per stream).
 *   When false, `flushInlineThinkingStates` returns "" and leaves the map untouched.
 * @param {string|null} [ports.model] - stream.js `model` (const per stream); last fallback for the flush chunk model.
 * @param {function(): (object|null)} ports.getChunkMeta - Live read of stream.js `inlineThinkingChunkMeta`
 *   (assigned by the passthrough stage through ctx); supplies id/object/created/model of the flush chunk.
 * @param {function(number): void} ports.addContentLength - Adds to stream.js `totalContentLength`
 *   (`totalContentLength += n`); called for flushed content, then flushed reasoning.
 * @param {function(string): void} ports.appendContent - stream.js `appendContent`.
 * @param {function(string): void} ports.appendThinking - stream.js `appendThinking`.
 * @param {Map<number, InlineThinkingChoiceState>} [ports.states] - Map to own; defaults to a new Map.
 *   The same reference is returned as `inlineThinkingStates` and must be what ctx exposes, because the
 *   passthrough stage deletes finished choices from it directly.
 * @returns {{
 *   inlineThinkingStates: Map<number, InlineThinkingChoiceState>,
 *   getInlineThinkingState: function(number): InlineThinkingChoiceState,
 *   appendInlineThinkingReasoning: function(InlineThinkingChoiceState, *, *): *,
 *   trackInlineThinkingReasoning: function(InlineThinkingChoiceState, *, ("inline"|"native"|null)=): void,
 *   normalizeNativeReasoningAfterInline: function(InlineThinkingChoiceState, *): *,
 *   flushInlineThinkingStates: function(): string
 * }} Routines with the exact legacy stream.js signatures; none uses `this`, so they can be
 *   assigned onto ctx or destructured unchanged.
 */
export function createInlineThinkingProjection({
  extractInlineThinking,
  model,
  getChunkMeta,
  addContentLength,
  appendContent,
  appendThinking,
  states = new Map()
}) {
  const inlineThinkingStates = states;

  const getInlineThinkingState = (choiceIndex) => {
    if (!inlineThinkingStates.has(choiceIndex)) {
      inlineThinkingStates.set(choiceIndex, {
        extractor: createThinkTagStreamExtractor(),
        bypass: false,
        reasoningSeen: false,
        reasoningEndsWithNewline: false,
        lastReasoningSource: null
      });
    }
    return inlineThinkingStates.get(choiceIndex);
  };

  const appendInlineThinkingReasoning = (choiceState, existing, addition) => {
    if (!isString(addition) || addition.length === 0) return existing;
    if (isString(existing) && existing.length > 0) {
      return appendReasoningText(existing, addition);
    }
    if (choiceState.reasoningSeen) {
      const separator = choiceState.reasoningEndsWithNewline || addition.startsWith("\n") ? "" : "\n";
      return `${existing || ""}${separator}${addition}`;
    }
    return appendReasoningText(existing, addition);
  };

  const trackInlineThinkingReasoning = (choiceState, value, source) => {
    if (!isString(value) || value.length === 0) return;
    choiceState.reasoningSeen = true;
    choiceState.reasoningEndsWithNewline = value.endsWith("\n");
    if (source) choiceState.lastReasoningSource = source;
  };

  const normalizeNativeReasoningAfterInline = (choiceState, value) => {
    if (!isString(value) || value.length === 0) return value;
    if (choiceState.lastReasoningSource !== "inline") return value;
    const separator = choiceState.reasoningEndsWithNewline || value.startsWith("\n") ? "" : "\n";
    return `${separator}${value}`;
  };

  const flushInlineThinkingStates = () => {
    if (!extractInlineThinking || inlineThinkingStates.size === 0) return "";
    const choices = [];
    for (const [index, choiceState] of inlineThinkingStates) {
      const pending = choiceState.extractor.flush();
      const delta = {};
      if (pending.content) {
        delta.content = pending.content;
        addContentLength(pending.content.length);
        appendContent(pending.content);
      }
      if (pending.reasoning) {
        delta.reasoning_content = appendInlineThinkingReasoning(choiceState, undefined, pending.reasoning);
        trackInlineThinkingReasoning(choiceState, delta.reasoning_content, "inline");
        addContentLength(delta.reasoning_content.length);
        appendThinking(delta.reasoning_content);
      }
      if (Object.keys(delta).length > 0) {
        choices.push({ index, delta, finish_reason: null });
      }
    }
    inlineThinkingStates.clear();
    if (choices.length === 0) return "";
    const chunkMeta = getChunkMeta();
    const chunk = {
      id: chunkMeta?.id || `chatcmpl-${Date.now()}`,
      object: chunkMeta?.object || "chat.completion.chunk",
      created: chunkMeta?.created || Math.floor(Date.now() / 1000),
      model: chunkMeta?.model || model || "unknown",
      choices
    };
    return `data: ${JSON.stringify(chunk)}\n\n`;
  };

  return {
    inlineThinkingStates,
    getInlineThinkingState,
    appendInlineThinkingReasoning,
    trackInlineThinkingReasoning,
    normalizeNativeReasoningAfterInline,
    flushInlineThinkingStates
  };
}
