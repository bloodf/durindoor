/**
 * Gemini → Claude Response Translator (DIRECT route, no OpenAI pivot)
 *
 * Registered on the direct route by ../index.js; reached when the upstream
 * format is Gemini and the client format is Claude.
 *
 * WHY THIS ROUTE EXISTS — it carries the Gemini thought signature across the
 * Claude round trip, which the OpenAI Chat pivot drops.
 *
 * A Gemini functionCall part may carry a provider-issued `thoughtSignature`.
 * Gemini 3+ rejects a `functionCall` part that arrives without it (see the
 * note in ../../executors/antigravity.js), so the signature must survive the
 * reply and come back on the next request.
 *
 * This route keeps the upstream call id as the client-visible tool_use id
 * (`content_block_start.content_block.id`) and stores the signature under that
 * same id in the keyed store. The request leg
 * (../request/claude-to-gemini.js) resolves the keyed store on the id the
 * client sent back and replays `thoughtSignature` on the `functionCall` part.
 *
 * The OpenAI Chat pivot cannot do this. gemini-to-openai.js re-encodes the id
 * as `agsig1_…` (concerns/signatureTransport.js) and stores the signature in
 * the session-scoped store; openai-to-claude.js forwards that re-encoded id to
 * the client unchanged. The request leg then looks the signature up by the
 * client-visible id without decoding it, so the lookup misses: the replayed
 * `functionCall` part carries no `thoughtSignature`, and the `agsig1_…`
 * transport id is sent upstream as `functionCall.id`.
 *
 * Fields that also differ from the hub path (measured, not assumed): the
 * usage `input_tokens` here is the raw `promptTokenCount` (the hub reports it
 * net of `cache_read_input_tokens`), `output_tokens` here is
 * `candidatesTokenCount + thoughtsTokenCount` (the hub reports
 * `totalTokenCount - promptTokenCount` and the thinking tokens separately as
 * `reasoning_tokens`), Gemini ANSI escapes in text are passed through (the hub
 * strips them), the internal reasoning placeholder is emitted (the hub
 * suppresses it), tool arguments are not sanitized (the hub repairs
 * `file_path` aliases and coerces `Read` limits), consecutive thought parts
 * become one `thinking` block each (the hub coalesces them), and the upstream
 * `responseId` is kept as the message id (the hub replaces ids shorter than
 * eight characters).
 */
import { register } from "../registry.js";
import { FORMATS } from "../formats.js";
import { CLAUDE_BLOCK } from "../schema/blocks.js";
import { GEMINI_ERROR_FINISH_REASONS, OPENAI_FINISH } from "../schema/finishReasons.js";
import { buildGeminiThoughtSignatureKey, storeGeminiThoughtSignature } from "../../services/geminiThoughtSignatureStore.js";
import { normalizeClaudeToolName } from "../../services/claudeCodeToolRemapper.js";
import { geminiPlaceholderStripperFor } from "../concerns/geminiPlaceholderArgs.js";
import { sanitizeErrorMessage } from "../../utils/error.js";
import { isNumber, isObject, isString } from "../../utils/typeChecks.js";
import { chargeRetained, releaseRetained } from "../../utils/streamRetainedBudget.js";

import { storeGeminiThoughtSignature as storeSessionSignature } from "../../services/thoughtSignatureStore.js";
import { generatedGeminiToolCallId } from "./gemini-to-openai.js";

// The direct Gemini keyed contract stays intact; Antigravity records account provenance.
function captureSignature(state, id, signature) {
  if (state.provider === "antigravity" || state.provider === "agy") {
    storeSessionSignature(id, signature, state.sessionId, state.requestedModel || state.model, state.signatureNamespace);
  } else {
    storeGeminiThoughtSignature(buildGeminiThoughtSignatureKey(state.signatureNamespace, id), signature);
  }
}

function restoreToolName(name, toolNameMap) {
  return normalizeClaudeToolName(name, toolNameMap);
}

function readInlineSignature(part) {
  return isString(part.thoughtSignature) && part.thoughtSignature || isString(part.thought_signature) && part.thought_signature || null;
}

export function geminiToClaudeResponse(chunk, state) {
  if (!chunk) return null;
  const response = chunk.response || chunk;
  const candidate = response?.candidates?.[0];
  if (!candidate) {
    // Candidate-less error (incl. one nested in promptFeedback): end with a Claude
    // error event, never a silent stream or a content filter (#1342).
    const error = response?.error || chunk.error || response?.promptFeedback?.error;
    // Record terminal prompt feedback so the stream EOF guard does not report a cut stream.
    if (error || response?.promptFeedback?.blockReason) {
      state.finishReason = error ? OPENAI_FINISH.ERROR : OPENAI_FINISH.CONTENT_FILTER;
    }
    if (!error) return null;
    const message = sanitizeErrorMessage(isString(error) ? error : error.message || "Upstream provider error");
    return [{ type: "error", error: { type: "api_error", message } }];
  }
  // message_stop closed the stream. A later chunk that repeats finishReason must not add
  // events after it or a second message_stop.
  if (state.claudeFinishEmitted) return null;
  if (!Array.isArray(state.standaloneSignatureQueue)) state.standaloneSignatureQueue = [];
  const results = [];
  if (!state.messageId) {
    state.messageId = response.responseId || `msg_${Date.now()}`;
    state.model = response.modelVersion || "gemini";
    state.contentBlockIndex = 0;
    state.openTextBlockIdx = null;
    results.push({ type: "message_start", message: { id: state.messageId, type: "message", role: "assistant", model: state.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 0, output_tokens: 0 } } });
  }
  for (const part of candidate.content?.parts || []) {
    const inlineSignature = readInlineSignature(part);
    if (!part.functionCall && inlineSignature) {
      chargeRetained(state, inlineSignature.length);
      state.standaloneSignatureQueue.push(inlineSignature);
    }
    if (part.thought === true && part.text) {
      if (state.openTextBlockIdx !== null) {results.push({ type: "content_block_stop", index: state.openTextBlockIdx });state.openTextBlockIdx = null;}
      const index = state.contentBlockIndex++;
      results.push({ type: "content_block_start", index, content_block: { type: CLAUDE_BLOCK.THINKING, thinking: "", signature: "" } }, { type: "content_block_delta", index, delta: { type: "thinking_delta", thinking: part.text } }, { type: "content_block_stop", index });
      continue;
    }
    if (part.functionCall) {
      // A later chunk can re-send a growing snapshot of a call that was already
      // emitted, with the same id. The first occurrence is kept; a second tool_use
      // with that id would run the call twice. Calls without an id stay unchanged.
      const providerCallId = part.functionCall.id;
      if (isString(providerCallId) && providerCallId.length > 0) {
        const emittedIds = (state.emittedToolUseIds ??= new Set());
        if (emittedIds.has(providerCallId)) {
          if (inlineSignature) {
            captureSignature(state, providerCallId, inlineSignature);
          }
          continue;
        }
        chargeRetained(state, providerCallId.length);
        emittedIds.add(providerCallId);
      }
      if (state.openTextBlockIdx !== null) {results.push({ type: "content_block_stop", index: state.openTextBlockIdx });state.openTextBlockIdx = null;}
      const index = state.contentBlockIndex++;
      const call = part.functionCall;
      const id = call.id || generatedGeminiToolCallId("toolu", index);
      let callSignature = inlineSignature;
      if (!callSignature && state.standaloneSignatureQueue.length) {
        callSignature = state.standaloneSignatureQueue.shift();
        releaseRetained(state, callSignature.length);
      }
      if (callSignature) captureSignature(state, id, callSignature);
      results.push({ type: "content_block_start", index, content_block: { type: "tool_use", id, name: restoreToolName(call.name, state.toolNameMap), input: {} } }, { type: "content_block_delta", index, delta: { type: "input_json_delta", partial_json: JSON.stringify(geminiPlaceholderStripperFor(state)(call.name, call.args || {})) } }, { type: "content_block_stop", index });
      state.hasToolUse = true;
      continue;
    }
    if (part.text) {
      if (state.openTextBlockIdx === null) {state.openTextBlockIdx = state.contentBlockIndex++;results.push({ type: "content_block_start", index: state.openTextBlockIdx, content_block: { type: "text", text: "" } });}
      results.push({ type: "content_block_delta", index: state.openTextBlockIdx, delta: { type: "text_delta", text: part.text } });
    }
  }
  const usage = response.usageMetadata || chunk.usageMetadata;
  if (usage && isObject(usage)) {
    state.usage = { input_tokens: isNumber(usage.promptTokenCount) ? usage.promptTokenCount : 0, output_tokens: (isNumber(usage.candidatesTokenCount) ? usage.candidatesTokenCount : 0) + (isNumber(usage.thoughtsTokenCount) ? usage.thoughtsTokenCount : 0) };
    if (isNumber(usage.cachedContentTokenCount) && usage.cachedContentTokenCount > 0) state.usage.cache_read_input_tokens = usage.cachedContentTokenCount;
  }
  if (candidate.finishReason) {
    state.finishReason = candidate.finishReason;
    if (state.openTextBlockIdx !== null) {results.push({ type: "content_block_stop", index: state.openTextBlockIdx });state.openTextBlockIdx = null;}
    const reason = candidate.finishReason.toUpperCase();
    const stopReason = state.hasToolUse || reason === "TOOL_CALLS" || GEMINI_ERROR_FINISH_REASONS.has(reason) ? "tool_use" : reason === "MAX_TOKENS" || reason === "LENGTH" ? "max_tokens" : "end_turn";
    results.push({ type: "message_delta", delta: { stop_reason: stopReason, stop_sequence: null }, usage: state.usage || { input_tokens: 0, output_tokens: 0 } }, { type: "message_stop" });
    state.claudeFinishEmitted = true;
  }
  return results.length ? results : null;
}

register(FORMATS.GEMINI, FORMATS.CLAUDE, null, geminiToClaudeResponse);
