import { register } from "../registry.js";
import { FORMATS } from "../formats.js";
import { ROLE, OPENAI_BLOCK, OPENAI_FINISH, DEFAULT_IMAGE_MIME } from "../schema/index.js";
import { buildChunk } from "../concerns/chunk.js";
import { toOpenAIUsage } from "../concerns/usage.js";
import { reasoningDelta } from "../concerns/reasoning.js";
import { encodeDataUri } from "../concerns/image.js";
import { toOpenAIFinish } from "../concerns/finishReason.js";
import { stripAnsiCodes } from "../../utils/streamHelpers.js";
import { encodeToolCallIdWithSignature } from "../concerns/signatureTransport.js";
import { storeAccountThoughtSignature, storeGeminiThoughtSignature } from "../../services/thoughtSignatureStore.js";
import { geminiPlaceholderStripperFor } from "../concerns/geminiPlaceholderArgs.js";
import { isString } from "../../utils/typeChecks.js";
import { randomUUID } from "node:crypto";
import { chargeRetained, replaceRetained, retainedSize } from "../../utils/streamRetainedBudget.js";

// The one signature held for the next function call; replacing or clearing it frees the old one.
function setPendingThoughtSignature(state, signature) {
  replaceRetained(state, retainedSize(state.pendingThoughtSignature), retainedSize(signature));
  state.pendingThoughtSignature = signature;
}

// Remember a tool-call id (which may carry a signature), charging it once.
function rememberId(state, ids, id) {
  if (ids.has(id)) return;
  chargeRetained(state, retainedSize(id));
  ids.add(id);
}

// Providers whose streamed captures are bound to the selected account (#2034).
const ACCOUNT_BOUND_SIGNATURE_PROVIDERS = new Set(["antigravity", "agy"]);

/**
 * Generated id for a functionCall without a usable upstream id. The middle field
 * is random (from `crypto.randomUUID`), so two responses in the same millisecond
 * never share an id; the `<name>_<digits>_<index>` shape keeps the request
 * translator's name recovery for orphaned results, and the digits keep the id
 * inside the Anthropic tool_use alphabet once the name is sanitized.
 */
export function generatedGeminiToolCallId(prefix, index) {
  const random = BigInt(`0x${randomUUID().replaceAll("-", "").slice(0, 16)}`).toString().padStart(20, "0");
  return `${prefix}_${random}_${index}`;
}

// Build chunk meta for current gemini state
function chunkMeta(state) {
  return { id: `chatcmpl-${state.messageId}`, created: Math.floor(Date.now() / 1000), model: state.model };
}

// Build a tool_call chunk from a gemini functionCall part (shared by sig/non-sig branches).
// `thoughtSignature` is the provider-issued signature from the surrounding part, if any;
// it rides inside the emitted OpenAI tool-call id so the request translator can replay it.
function emitFunctionCall(functionCall, state, thoughtSignature = null) {
  // Repeated full snapshots with the same provider ID are not new calls.
  const upstreamId = functionCall.id;
  if (isString(upstreamId) && upstreamId && state.emittedGeminiCallIds?.has(upstreamId)) return null;
  if (isString(upstreamId) && upstreamId) {
    rememberId(state, state.emittedGeminiCallIds ??= new Set(), upstreamId);
  }
  const rawName = functionCall.name;
  // Restore original tool name from mapping (AG cloaking)
  const fcName = state.toolNameMap?.get(rawName) || rawName;
  // Drop the compatibility-only `reason` the Gemini cleaner added to empty object schemas.
  const fcArgs = geminiPlaceholderStripperFor(state)(rawName, functionCall.args || {});
  const toolCallIndex = state.functionIndex++;
  // Prefer the upstream-provided call id (Gemini 3 sends one) — it round-trips to
  // functionResponse without name reconstruction. Fall back to a generated id.
  // Anthropic tool_use ids must match [a-zA-Z0-9_-], so sanitize either way.
  if (!state.seenToolCallIds) state.seenToolCallIds = new Set();
  const rawId = upstreamId && !state.seenToolCallIds.has(upstreamId)
    ? upstreamId
    : generatedGeminiToolCallId(fcName, toolCallIndex);
  // Persist the provider-issued signature keyed by the raw call id (session-
  // namespaced) so the request translator can replay it even when the client
  // did not round-trip the transport id (upstream c08efdbe).
  // A buffered Antigravity collector instead scopes it to the selected account and
  // model family, and writes nothing for an unknown account (OmniRoute PR 21439).
  // A streamed Antigravity capture keeps its session rows but records the selected
  // account, so no other account, session or bare-id fallback can read it (#2034).
  if (thoughtSignature) {
    if (state.accountSignatures) storeAccountThoughtSignature(rawId, thoughtSignature, state.accountSignatures.accountId, state.accountSignatures.model);
    else storeGeminiThoughtSignature(rawId, thoughtSignature, state.sessionId, state.model,
      ACCOUNT_BOUND_SIGNATURE_PROVIDERS.has(state.provider) ? state.signatureNamespace : null);
  }
  const id = encodeToolCallIdWithSignature(rawId, thoughtSignature);
  rememberId(state, state.seenToolCallIds, id);
  if (upstreamId) rememberId(state, state.seenToolCallIds, upstreamId);
  const toolCall = {
    id,
    index: toolCallIndex,
    type: OPENAI_BLOCK.FUNCTION,
    function: { name: fcName, arguments: JSON.stringify(fcArgs) },
  };
  // Keep Gemini bookkeeping separate from the shared translator state.toolCalls map.
  // The downstream OpenAI→Claude translator uses state.toolCalls for Claude block
  // metadata; pre-populating it here makes Anthropic tool deltas lose index.
  state.geminiToolCallCount = (state.geminiToolCallCount || 0) + 1;
  return buildChunk(chunkMeta(state), { tool_calls: [toolCall] }, null);
}

// Emit an inline image part (data URI) as an OpenAI image delta. No-op for any other part.
function pushInlineImage(part, state, results) {
  const inlineData = part.inlineData || part.inline_data;
  if (!inlineData?.data) return;
  const mimeType = inlineData.mimeType || inlineData.mime_type || DEFAULT_IMAGE_MIME;
  results.push(buildChunk(
    chunkMeta(state),
    {
      images: [{
        type: OPENAI_BLOCK.IMAGE_URL,
        image_url: { url: encodeDataUri(mimeType, inlineData.data) }
      }]
    },
    null
  ));
}

// Convert Gemini response chunk to OpenAI format
export function geminiToOpenAIResponse(chunk, state) {
  if (!chunk) return null;
  
  // Handle Antigravity wrapper
  const response = chunk.response || chunk;
  if (!response) return null;

  const results = [];
  const candidate = response.candidates?.[0];
  // An error nested in promptFeedback is a failure, not a content filter (#1342).
  const upstreamError = response.error || chunk.error || response.promptFeedback?.error;
  const blockReason = response.promptFeedback?.blockReason;

  // Candidate-less chunk with nothing to surface: harvest usage from keep-alive
  // chunks (usageMetadata-only) and skip. Dropping error/blockReason chunks here
  // used to leave the client with an empty 200 stream that never closes.
  if (!candidate && !upstreamError && !blockReason) {
    const keepAliveUsage = toOpenAIUsage(response.usageMetadata || chunk.usageMetadata, "gemini");
    if (keepAliveUsage) state.usage = keepAliveUsage;
    return null;
  }

  // Initialize state
  if (!state.messageId) {
    state.messageId = response.responseId || `msg_${Date.now()}`;
    state.model = response.modelVersion || state.model || "gemini";
    state.functionIndex = 0;
    state.geminiToolCallCount = 0;
    results.push(buildChunk(chunkMeta(state), { role: ROLE.ASSISTANT }, null));
  }

  // Error object embedded mid-stream in a 200 response (e.g. RESOURCE_EXHAUSTED):
  // close the message with an error finish so downstream surfaces it instead of hanging.
  if (!candidate && upstreamError) {
    state.upstreamError = upstreamError;
    const errorChunk = buildChunk(chunkMeta(state), {}, OPENAI_FINISH.ERROR);
    if (state.usage) errorChunk.usage = state.usage;
    results.push(errorChunk);
    state.finishReason = OPENAI_FINISH.ERROR;
    return results;
  }

  // Prompt blocked before any candidate was produced: close as content_filter.
  if (!candidate && blockReason) {
    const blockedChunk = buildChunk(chunkMeta(state), {}, OPENAI_FINISH.CONTENT_FILTER);
    if (state.usage) blockedChunk.usage = state.usage;
    results.push(blockedChunk);
    state.finishReason = OPENAI_FINISH.CONTENT_FILTER;
    return results;
  }

  const content = candidate.content;

  // Process parts
  if (content?.parts) {
    for (const part of content.parts) {
      const hasThoughtSig = part.thoughtSignature || part.thought_signature;
      if (hasThoughtSig && isString(hasThoughtSig)) {
        setPendingThoughtSignature(state, hasThoughtSig);
      }
      const isThought = part.thought === true;

      // Handle thought signature (thinking mode)
      if (hasThoughtSig) {
        const hasTextContent = part.text !== undefined && part.text !== "";
        const hasFunctionCall = !!part.functionCall;

        const hasInlineImage = !!(part.inlineData || part.inline_data);

        // Standalone thoughtSignature part (no text, no functionCall, no image): keep pending for next functionCall
        if (!hasTextContent && !hasFunctionCall && !hasInlineImage) {
          continue;
        }

        if (hasTextContent) {
          results.push(buildChunk(
            chunkMeta(state),
            isThought ? reasoningDelta(part.text) : { content: part.text },
            null
          ));
        }

        if (hasFunctionCall) {
          const call = emitFunctionCall(part.functionCall, state, hasThoughtSig);
          if (call) results.push(call);
          setPendingThoughtSignature(state, null);
        }

        // A signed image part is still an image: the signature must not swallow it.
        pushInlineImage(part, state, results);
        continue;
      }

      // Text content. Gemini marks model-internal thinking with `thought: true`.
      // Some responses include a thoughtSignature, but Google AI Studio/Gemini API
      // can also stream thought parts without a signature; those must not be
      // surfaced as normal assistant content in OpenAI-compatible clients.
      if (part.text !== undefined && part.text !== "") {
        // gc/ (Cloud Code Assist) can embed raw ANSI terminal codes in text parts
        // (e.g. from internal progress output). Strip them so they don't appear as
        // literal control bytes in the forwarded SSE stream.
        const text = stripAnsiCodes(part.text);
        if (text) {
          results.push(buildChunk(
            chunkMeta(state),
            isThought ? reasoningDelta(text) : { content: text },
            null
          ));
        }
      }

      // Function call
      if (part.functionCall) {
        const sig = state.pendingThoughtSignature || null;
        const call = emitFunctionCall(part.functionCall, state, sig);
        if (call) results.push(call);
        setPendingThoughtSignature(state, null);
      }

      // Inline data (images)
      pushInlineImage(part, state, results);
    }
  }

  // Usage metadata - extract before finish reason so we can include it
  const usageMeta = response.usageMetadata || chunk.usageMetadata;
  const geminiUsage = toOpenAIUsage(usageMeta, "gemini");
  if (geminiUsage) state.usage = geminiUsage;

  // Replayed Gemini terminal frames may update usage, but a choice finishes once.
  const finishAlreadySent = Boolean(candidate.finishReason && state.finishReason);
  if (finishAlreadySent && geminiUsage) {
    const usageChunk = buildChunk(chunkMeta(state), {});
    usageChunk.choices = [];
    usageChunk.usage = state.usage;
    results.push(usageChunk);
  }

  // Finish reason - include usage in final chunk
  if (candidate.finishReason && !finishAlreadySent) {
    let finishReason = toOpenAIFinish(candidate.finishReason, "gemini");
    if (finishReason === OPENAI_FINISH.STOP && state.geminiToolCallCount > 0) {
      finishReason = OPENAI_FINISH.TOOL_CALLS;
    }
    
    const finalChunk = buildChunk(chunkMeta(state), {}, finishReason);
    
    // Include usage in final chunk for downstream translators
    if (state.usage) {
      finalChunk.usage = state.usage;
    }
    
    results.push(finalChunk);
    state.finishReason = finishReason;
  }

  return results.length > 0 ? results : null;
}

// Register
register(FORMATS.GEMINI, FORMATS.OPENAI, null, geminiToOpenAIResponse);
register(FORMATS.GEMINI_CLI, FORMATS.OPENAI, null, geminiToOpenAIResponse);
register(FORMATS.ANTIGRAVITY, FORMATS.OPENAI, null, geminiToOpenAIResponse);
register(FORMATS.VERTEX, FORMATS.OPENAI, null, geminiToOpenAIResponse);

