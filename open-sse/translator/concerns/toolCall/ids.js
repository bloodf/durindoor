import { createHash } from "node:crypto";
import { isObject, isString } from "../../../../src/shared/utils/typeChecks.js";
import { FORMATS } from "../../formats.js";
import { coerceResponsesArguments, buildDeclaredToolTypes, resolveDeclaredCustom } from "../../formats/responsesApi.js";

/**
 * Tool-call ID normalization layer.
 *
 * Owns call-ID shape (Anthropic `^[a-zA-Z0-9_-]+$`), deterministic positional
 * fallback IDs (`call_msg<i>_tc<j>[_name]`), streamed-slot resolution,
 * encounter-order matching of ID-less results to the latest assistant turn's
 * oldest unclaimed call, per-call argument coercion, and NVIDIA's compact
 * 9-hex IDs.
 *
 * Invariants kept by this module:
 * - Bodies are normalized in place; message and tool-call references survive.
 * - Explicit result IDs are never reassigned, only sanitized; they reserve
 *   their call before any ID-less result in the same run is matched.
 * - Duplicate call IDs are not deduplicated here; pairing decides ownership.
 * - Targets that validate their own arguments (CommandCode) skip coercion but
 *   still receive ID/type normalization.
 */

// Anthropic tool_use.id must match: ^[a-zA-Z0-9_-]+$
const TOOL_ID_PATTERN = /^[a-zA-Z0-9_-]+$/;

// Fallback streaming tool_call id when provider omits one (index optional)
export function fallbackToolCallId(index) {
  return index === undefined ? `call_${Date.now()}` : `call_${index}_${Date.now()}`;
}

function isCompleteJsonObject(text) {
  if (!isString(text) || !text.trimEnd().endsWith("}")) return false;
  try {JSON.parse(text);return true;} catch {return false;}
}

/**
 * Pick the `state.toolCalls` key for one streamed tool_call delta. This is the
 * upstream index, unless a second call reuses an occupied one (9router #4413);
 * it then gets a free key, and later fragments on that upstream index follow it.
 * An unnamed fragment that carries arguments for a still-unfinished call stays
 * on that call even if the upstream changed its id.
 */
export function resolveToolCallSlot(state, toolCall) {
  const upstreamIndex = toolCall.index ?? 0;
  const current = state.toolIndexRemap?.get(upstreamIndex) ?? upstreamIndex;
  const openId = state.toolCalls.get(current)?.id;
  if (!toolCall.id || !openId || toolCall.id === openId) return current;

  let slot = [...state.toolCalls].find(([, info]) => info.id === toolCall.id)?.[0];
  if (slot === undefined) {
    const continuesOpenCall = !toolCall.function?.name && Boolean(toolCall.function?.arguments) &&
    !isCompleteJsonObject(state.toolArgBuffers?.get(current));
    if (continuesOpenCall) return current;
    slot = 0;
    while (state.toolCalls.has(slot)) slot++;
  }
  state.toolIndexRemap ??= new Map();
  state.toolIndexRemap.set(upstreamIndex, slot);
  return slot;
}

// Generate deterministic tool call ID from position + tool name (cache-friendly)
export function generateToolCallId(msgIndex = 0, tcIndex = 0, toolName = "") {
  const name = isString(toolName) && toolName ? `_${toolName.replace(/[^a-zA-Z0-9_-]/g, "")}` : "";
  return `call_msg${msgIndex}_tc${tcIndex}${name}`;
}

// Sanitize ID to match Anthropic pattern: keep only alphanumeric, underscore, hyphen
function sanitizeToolId(id) {
  if (!id || !isString(id)) return null;
  const sanitized = id.replace(/[^a-zA-Z0-9_-]/g, "");
  return sanitized.length > 0 ? sanitized : null;
}

function normalizeToolId(id) {
  return isString(id) && id ?
  TOOL_ID_PATTERN.test(id) ? id : sanitizeToolId(id) :
  null;
}

function reservePendingToolId(rawId, pendingIds) {
  const id = normalizeToolId(rawId);
  const index = id ? pendingIds.indexOf(id) : -1;
  if (index !== -1) pendingIds.splice(index, 1);
}

/**
 * Resolve a tool result ID against the oldest unclaimed call from the latest
 * assistant turn, preserving explicit IDs and existing sanitization.
 */
function resolveToolResultId(rawId, pendingIds, fallbackId) {
  const resolved = normalizeToolId(rawId);

  if (resolved) return resolved;

  return pendingIds.shift() || fallbackId();
}

// Targets whose own request translator validates tool-call arguments itself
// and must fail loud on malformed JSON (400), never silently drop it. #942's
// CommandCode translator (request/openai-to-commandcode.js: parseToolInput)
// throws "invalid arguments" on a JSON.parse failure by design — running the
// universal #4208 "{}" coercion first would erase the malformed text before
// that check ever sees it. Reconciled by skipping the argument coercion (but
// not id/type normalization) for these targets; upstream #4208's original
// intent — never 400 an upstream on a replayed malformed fragment — still
// applies to every other target.
const TARGETS_VALIDATE_OWN_ARGUMENTS = new Set([FORMATS.COMMANDCODE]);

// Ensure all tool_calls have valid id field and arguments is string (some providers require it).
// `targetFormat` is optional; pass it when known so a target that validates its
// own tool-call arguments (see TARGETS_VALIDATE_OWN_ARGUMENTS) keeps rejecting
// malformed JSON instead of having it silently coerced to "{}" first.
export function ensureToolCallIds(body, targetFormat) {
  if (!body || !isObject(body) || !Array.isArray(body.messages)) return body;
  const skipArgumentCoercion = TARGETS_VALIDATE_OWN_ARGUMENTS.has(targetFormat);

  // Declared tool types on this request, so a raw custom-tool body the
  // Responses stream stored (openai-responses.js:651) survives chat replay
  // instead of being coerced to "{}" like this file did before (upstream
  // #4208 review, round 2). A name this request declares as an ordinary
  // function — even "apply_patch" — is never freeform-wrapped.
  const declaredToolTypes = buildDeclaredToolTypes(body.tools);

  let pendingIds = [];

  for (let i = 0; i < body.messages.length; i++) {
    const msg = body.messages[i];
    // Requests may contain a malformed non-object message entry; skip it.
    if (!msg || !isObject(msg)) continue;
    if (msg.role === "assistant" && msg.tool_calls && Array.isArray(msg.tool_calls)) {
      for (let j = 0; j < msg.tool_calls.length; j++) {
        const tc = msg.tool_calls[j];
        // Requests may contain a malformed non-object tool-call entry; skip it.
        if (!tc || !isObject(tc)) continue;
        // Validate or regenerate ID for Anthropic compatibility
        if (!tc.id || !TOOL_ID_PATTERN.test(tc.id)) {
          const sanitized = sanitizeToolId(tc.id);
          tc.id = sanitized || generateToolCallId(i, j, tc.function?.name);
        }
        if (!tc.type) {
          tc.type = "function";
        }
        /**
         * Normalize arguments for decolua/9router#3310 and #4208: stringify objects,
         * validate JSON strings, fall back malformed/freeform strings to "{}" instead
         * of forwarding them verbatim (Codex replays raw streamed args, and a partial
         * fragment or freeform-text string trips upstream's "must be valid JSON" 400).
         */
        if (tc.function && isObject(tc.function) && !skipArgumentCoercion) {
          tc.function.arguments = coerceResponsesArguments(
            tc.function.arguments,
            tc.function.name,
            resolveDeclaredCustom(declaredToolTypes, tc.function.name)
          );
        }
      }
    }

    // Validate tool_use blocks in content (Claude format) before collecting
    // the latest assistant turn's pending IDs.
    if (Array.isArray(msg.content)) {
      for (let k = 0; k < msg.content.length; k++) {
        const block = msg.content[k];
        // Requests may contain a malformed non-object content block; skip it.
        if (!block || !isObject(block)) continue;
        // A tool_use without any id would orphan its tool_result (upstream #4511).
        if (block.type === "tool_use" && (!block.id || !TOOL_ID_PATTERN.test(block.id))) {
          const sanitized = sanitizeToolId(block.id);
          block.id = sanitized || generateToolCallId(i, k, block.name);
        }
      }
    }

    if (msg.role === "assistant") {
      pendingIds = getToolCallIds(msg);
      /**
       * Reserve valid explicit claims in this result run before assigning
       * missing IDs, stopping at the next assistant turn.
       */
      for (let j = i + 1; j < body.messages.length; j++) {
        const result = body.messages[j];
        // Keep looking past malformed entries; they must not consume pending IDs.
        if (!result || !isObject(result)) continue;
        if (result.role === "assistant") break;
        if (result.role === "tool") reservePendingToolId(result.tool_call_id, pendingIds);
        if (Array.isArray(result.content)) {
          for (const block of result.content) {
            // Tool result runs may contain malformed non-object content blocks.
            if (!block || !isObject(block)) continue;
            if (block.type === "tool_result") reservePendingToolId(block.tool_use_id, pendingIds);
          }
        }
      }
      continue;
    }

    if (msg.role === "tool") {
      msg.tool_call_id = resolveToolResultId(
        msg.tool_call_id,
        pendingIds,
        () => generateToolCallId(i, 0)
      );
    }

    if (Array.isArray(msg.content)) {
      for (let k = 0; k < msg.content.length; k++) {
        const block = msg.content[k];
        // Requests may contain a malformed non-object content block; skip it.
        if (!block || !isObject(block)) continue;
        if (block.type === "tool_result") {
          block.tool_use_id = resolveToolResultId(
            block.tool_use_id,
            pendingIds,
            () => generateToolCallId(i, k)
          );
        }
      }
    }
  }

  return body;
}

// Get tool_call ids from assistant message (OpenAI format: tool_calls, Claude format: tool_use in content)
export function getToolCallIds(msg) {
  if (!msg || !isObject(msg) || msg.role !== "assistant") return [];

  const ids = [];

  // OpenAI format: tool_calls array
  if (msg.tool_calls && Array.isArray(msg.tool_calls)) {
    for (const tc of msg.tool_calls) {
      // Assistant histories may contain a malformed non-object tool-call entry.
      if (!tc || !isObject(tc)) continue;
      if (tc.id) ids.push(tc.id);
    }
  }

  // Claude format: tool_use blocks in content
  if (Array.isArray(msg.content)) {
    for (const block of msg.content) {
      // Assistant histories may contain a malformed non-object content block.
      if (!block || !isObject(block)) continue;
      if (block.type === "tool_use" && block.id) {
        ids.push(block.id);
      }
    }
  }

  return ids;
}

// Check if user message has tool_result for given ids (OpenAI format: role=tool, Claude format: tool_result in content)
export function hasToolResults(msg, toolCallIds) {
  if (!msg || !toolCallIds.length) return false;

  // OpenAI format: role = "tool" with tool_call_id
  if (msg.role === "tool" && msg.tool_call_id) {
    return toolCallIds.includes(msg.tool_call_id);
  }

  // Claude format: tool_result blocks in user message content
  if (msg.role === "user" && Array.isArray(msg.content)) {
    for (const block of msg.content) {
      if (block.type === "tool_result" && toolCallIds.includes(block.tool_use_id)) {
        return true;
      }
    }
  }

  return false;
}

/**
 * NVIDIA's endpoints reject the long opaque tool-call IDs other providers mint,
 * so collapse each to a compact deterministic 9-hex identifier. Deterministic
 * hashing keeps an assistant call and its tool result pointing at each other.
 *
 * Ported from decolua/9router#3116.
 */
export function nvidiaToolCallId(id) {
  if (!id || !isString(id)) return id;
  // Already a compact id — leave it alone so repeated passes are stable.
  if (/^[a-zA-Z0-9]{9}$/.test(id)) return id;
  return createHash("sha256").update(id).digest("hex").slice(0, 9);
}

/** Rewrite every tool-call identifier in a request body for NVIDIA. */
export function normalizeNvidiaToolCallIds(body) {
  if (!body || !Array.isArray(body.messages)) return body;
  ensureToolCallIds(body);
  for (const msg of body.messages) {
    for (const tc of msg?.tool_calls || []) {
      if (tc?.id) tc.id = nvidiaToolCallId(tc.id);
    }
    if (msg?.tool_call_id) msg.tool_call_id = nvidiaToolCallId(msg.tool_call_id);
    if (Array.isArray(msg?.content)) {
      for (const block of msg.content) {
        if (!block || !isObject(block)) continue;
        if ((block.type === "tool_use" || block.type === "tool_result") && block.id) {
          block.id = nvidiaToolCallId(block.id);
        }
        if (block.type === "tool_result" && block.tool_use_id) {
          block.tool_use_id = nvidiaToolCallId(block.tool_use_id);
        }
      }
    }
  }
  return body;
}
