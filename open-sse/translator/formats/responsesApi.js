import { createHash } from "node:crypto";
import { ROLE, OPENAI_BLOCK, RESPONSES_ITEM } from "../schema/index.js";
import { isObject, isString } from "../../utils/typeChecks.js";
import { HTTP_STATUS } from "../../config/runtimeConfig.js";

/** Lower image references only when a URL is available; scoped file IDs need native Responses. */
export function responsesImageUrl(part) {
  if (part.image_url) return part.image_url;
  if (part.file_id) {
    const error = new Error("input_image.file_id is not supported for this provider; send image_url (URL or data: base64) instead");
    error.statusCode = HTTP_STATUS.BAD_REQUEST;
    throw error;
  }
  return "";
}

const STORED_ITEM_REFERENCE_PATTERN = /^(?:at|msg|amsg|rs|lsh|fc|tsc|fco|ctc|ctco|tso|ws|ig|cmp|resp)_/;
const STATELESS_CALL_ITEM_TYPES = new Set([
RESPONSES_ITEM.FUNCTION_CALL,
RESPONSES_ITEM.FUNCTION_CALL_OUTPUT,
RESPONSES_ITEM.CUSTOM_TOOL_CALL,
RESPONSES_ITEM.CUSTOM_TOOL_CALL_OUTPUT]
);

/**
 * Remove stored references and optional item IDs from stateless Responses call replays.
 * `call_id` remains the stable correlation key; IDs on non-call items are preserved.
 * @param {unknown} input Responses API input.
 * @returns {unknown} Normalized input without resolvable stored-item dependencies.
 */
export function normalizeStatelessResponseInput(input) {
  if (!Array.isArray(input)) return input;

  return input.flatMap((item) => {
    if (isString(item) && STORED_ITEM_REFERENCE_PATTERN.test(item)) return [];
    if (!item || !isObject(item) || Array.isArray(item)) return [item];
    if (item.type === RESPONSES_ITEM.ITEM_REFERENCE) return [];
    if (!STATELESS_CALL_ITEM_TYPES.has(item.type) || !Object.hasOwn(item, "id")) return [item];

    const normalizedItem = { ...item };
    delete normalizedItem.id;
    return [normalizedItem];
  });
}

/**
 * Inbound Codex agent tasks/replies are new user context, not assistant history
 * (OmniRoute #21417). Unsupported/opaque content has no lossless Chat equivalent;
 * represent it as empty reasoning metadata, which the Responses dispatch ignores.
 */
function normalizeAgentMessage(item) {
  if (!item || !isObject(item) || Array.isArray(item) ||
      (item.type !== RESPONSES_ITEM.AGENT_MESSAGE && item.role !== RESPONSES_ITEM.AGENT_MESSAGE)) return item;

  let text = null;
  if (isString(item.content)) text = item.content;
  else if (isString(item.text)) text = item.text;
  else if (Array.isArray(item.content)) {
    const parts = [];
    for (const part of item.content) {
      if (isString(part)) parts.push(part);
      else if (part && [RESPONSES_ITEM.INPUT_TEXT, RESPONSES_ITEM.OUTPUT_TEXT, OPENAI_BLOCK.TEXT].includes(part.type) && isString(part.text)) parts.push(part.text);
      else return { type: RESPONSES_ITEM.REASONING };
    }
    text = parts.join("\n");
  }
  if (!isString(text) || !text.trim()) return { type: RESPONSES_ITEM.REASONING };
  const author = isString(item.author) ? item.author : "";
  const recipient = isString(item.recipient) ? item.recipient : "";
  const header = author || recipient ? `[Agent message from ${author || "unknown"} to ${recipient || "unknown"}]\n` : "";
  return { type: RESPONSES_ITEM.MESSAGE, role: ROLE.USER, content: [{ type: RESPONSES_ITEM.INPUT_TEXT, text: header + text }] };
}

/**
 * Normalize Responses API input to array format.
 * Accepts string or array, returns array of message items. Native agent items
 * and ordinary history pass through unchanged; Chat lowering is separate.
 * An empty array is treated like an empty string — providers require at least one user
 * message, so we inject a placeholder rather than forwarding an empty messages[].
 * @param {string|Array} input - raw input from Responses API body
 * @returns {Array|null} normalized array or null if invalid
 */
export function normalizeResponsesInput(input) {
  if (isString(input)) {
    const text = input.trim() === "" ? "..." : input;
    return [{ type: RESPONSES_ITEM.MESSAGE, role: ROLE.USER, content: [{ type: RESPONSES_ITEM.INPUT_TEXT, text }] }];
  }
  if (Array.isArray(input)) {
    // Empty input[] would produce messages:[] which all providers reject (#389)
    if (input.length === 0) {
      return [{ type: RESPONSES_ITEM.MESSAGE, role: ROLE.USER, content: [{ type: RESPONSES_ITEM.INPUT_TEXT, text: "..." }] }];
    }
    return input;
  }
  return null;
}

/** Lower agent context only when converting Responses input to Chat messages. */
export function normalizeResponsesInputForChat(input) {
  return normalizeResponsesInput(input)?.map(normalizeAgentMessage) ?? null;
}

// Strict Responses upstreams reject overlong call_ids with InputValidationError (#393).
export const MAX_RESPONSES_CALL_ID_LEN = 64;

// Fallback ids share one Date.now() when a batch of items is sanitized in a tight
// loop — a per-process sequence keeps same-millisecond ids unique so
// function_call ↔ function_call_output correlation never collides.
let responsesCallIdSeq = 0;

// A plain cut would merge ids that differ only at the end (`name:0`, `name:1`), so an
// over-long id keeps its first 55 characters, `_`, and 8 hex of a hash of the whole id.
// Same id in, same id out: a call and its output stay paired (OmniRoute #20224).
const CALL_ID_HASH_LEN = 8;

export function clampResponsesCallId(id) {
  if (!isString(id) || !id) return `call_${Date.now()}_${(responsesCallIdSeq += 1)}`;
  if (id.length <= MAX_RESPONSES_CALL_ID_LEN) return id;
  const hash = createHash("sha256").update(id).digest("hex").slice(0, CALL_ID_HASH_LEN);
  return `${id.slice(0, MAX_RESPONSES_CALL_ID_LEN - CALL_ID_HASH_LEN - 1)}_${hash}`;
}

export {
  buildDeclaredToolTypes,
  coerceResponsesArguments,
  resolveDeclaredCustom,
} from "../concerns/toolCall/declaredTools.js";

// function_call_output.output must be a string — never null/object.
export function coerceResponsesOutput(value) {
  if (isString(value)) return value;
  if (value === undefined || value === null) return "";
  if (Array.isArray(value)) {
    return value.map((c) => {
      try {
        return c?.text ?? JSON.stringify(c);
      } catch {
        return String(c);
      }
    }).join("");
  }
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

// Native Responses clients skip translation (sourceFormat === targetFormat), so a
// prior-turn `reasoning` item's encrypted_content can reach an executor unvalidated
// by this caller's account. OpenCode's pooled/rotated credentials reject it with
// 400 "reasoning encrypted_content was not issued to this caller" (port of
// decolua/9router eafac37d). Callers filter `body.input` with this predicate after
// guarding for non-object/array items; it returns false to drop a reasoning item
// outright and mutates any surviving item to scrub a stray encrypted field.
export function stripPriorReasoningItem(item) {
  if (item.type === "reasoning") return false;
  delete item.encrypted_content;
  delete item.reasoning_encrypted_content;
  return true;
}

/**
 * Repair Responses API items whose `call_id` correlation key is missing.
 *
 * Clients that drop `call_id` when building `function_call` / `function_call_output`
 * items (Droid, OpenCode, and other agent CLIs have been observed doing this) make
 * the translator serialize a chat tool message as `tool_call_id: undefined`, a key
 * `JSON.stringify` silently removes. Strict upstreams then reject the WHOLE request
 * with 400 "missing field `tool_call_id`" (NVIDIA NIM and several OpenAI-compatible
 * gateways) — one malformed item kills every model in a combo.
 *
 * Mints a deterministic id for a call missing one, and pairs an id-less output with
 * the oldest still-unanswered call, in order. Items needing no change are returned
 * by reference; only touched items are cloned.
 *
 * @param {unknown} items Normalized Responses API input array.
 * @returns {unknown} Repaired array, or the original reference when nothing changed.
 */
export function repairMissingResponsesCallIds(items) {
  if (!Array.isArray(items)) return items;

  const pendingCallIds = [];
  let changed = false;

  const repaired = items.map((item) => {
    if (!item || !isObject(item)) return item;

    if (item.type === RESPONSES_ITEM.FUNCTION_CALL) {
      if (!isString(item.name) || item.name.trim() === "") return item;
      if (isString(item.call_id) && item.call_id) {
        pendingCallIds.push(item.call_id);
        return item;
      }
      changed = true;
      const callId = clampResponsesCallId(undefined);
      pendingCallIds.push(callId);
      return { ...item, call_id: callId };
    }

    if (item.type === RESPONSES_ITEM.FUNCTION_CALL_OUTPUT) {
      if (isString(item.call_id) && item.call_id) {
        const queued = pendingCallIds.indexOf(item.call_id);
        if (queued >= 0) pendingCallIds.splice(queued, 1);
        return item;
      }
      const repairedId = pendingCallIds.shift();
      if (!repairedId) return item; // genuine orphan — no pending call to answer
      changed = true;
      return { ...item, call_id: repairedId };
    }

    return item;
  });

  return changed ? repaired : items;
}

/**
 * Convert OpenAI Responses API format to standard chat completions format
 * Responses API uses: { input: [...], instructions: "..." }
 * Chat API uses: { messages: [...] }
 */
export function convertResponsesApiFormat(body) {
  if (!body.input) return body;

  const result = { ...body };
  result.messages = [];

  // Convert instructions to system message
  if (body.instructions) {
    result.messages.push({ role: ROLE.SYSTEM, content: body.instructions });
  }

  // Group items by conversation turn
  let currentAssistantMsg = null;
  let pendingToolResults = [];
  // Images carried by a tool output are handed to the model as real image
  // blocks in a following user turn (upstream #4518). The tool message itself
  // keeps this converter's JSON serialization, so the image reaches the
  // provider twice: once as the serialized part and once as a block the model
  // can actually read. The shared Chat pivot
  // (translator/request/openai-responses.js) is the path that keeps the
  // payload out of the tool text; this worker converter keeps its own
  // serialization contract (tests/unit/responses-file-id-handler.test.js).
  let pendingToolImages = [];

  const inputItems = repairMissingResponsesCallIds(normalizeResponsesInputForChat(body.input));
  if (!inputItems) return body;

  for (const item of inputItems) {
    // Determine item type - Droid CLI sends role-based items without 'type' field
    // Fallback: if no type but has role property, treat as message
    const itemType = item.type || (item.role ? RESPONSES_ITEM.MESSAGE : null);

    // A run of tool outputs ends here: flush the tool messages, then attach
    // the images they carried as a user turn with image blocks. The tool
    // messages stay contiguous after their assistant tool_calls.
    if (pendingToolImages.length > 0 && itemType !== RESPONSES_ITEM.FUNCTION_CALL_OUTPUT) {
      for (const tr of pendingToolResults) {
        result.messages.push(tr);
      }
      pendingToolResults = [];
      result.messages.push({ role: ROLE.USER, content: pendingToolImages });
      pendingToolImages = [];
    }

    if (itemType === RESPONSES_ITEM.MESSAGE) {
      // Flush any pending assistant message with tool calls
      if (currentAssistantMsg) {
        result.messages.push(currentAssistantMsg);
        currentAssistantMsg = null;
      }
      // Flush pending tool results
      if (pendingToolResults.length > 0) {
        for (const tr of pendingToolResults) {
          result.messages.push(tr);
        }
        pendingToolResults = [];
      }

      // Convert content: input_text → text, output_text → text, input_image → image_url
      const content = Array.isArray(item.content) ?
      item.content.map((c) => {
        if (c.type === RESPONSES_ITEM.INPUT_TEXT) return { type: OPENAI_BLOCK.TEXT, text: c.text };
        if (c.type === RESPONSES_ITEM.OUTPUT_TEXT) return { type: OPENAI_BLOCK.TEXT, text: c.text };
        if (c.type === RESPONSES_ITEM.INPUT_IMAGE) {
          const url = responsesImageUrl(c);
          return { type: OPENAI_BLOCK.IMAGE_URL, image_url: { url, detail: c.detail || "auto" } };
        }
        return c;
      }) :
      item.content;
      result.messages.push({ role: item.role, content });
    } else
    if (itemType === RESPONSES_ITEM.FUNCTION_CALL) {
      // Start or append to assistant message with tool_calls
      if (!currentAssistantMsg) {
        currentAssistantMsg = {
          role: ROLE.ASSISTANT,
          content: null,
          tool_calls: []
        };
      }
      // Skip items with empty/missing name — upstream APIs reject nameless tool calls (#444)
      if (!item.name || !isString(item.name) || item.name.trim() === "") continue;
      currentAssistantMsg.tool_calls.push({
        id: item.call_id,
        type: OPENAI_BLOCK.FUNCTION,
        function: {
          name: item.name,
          arguments: item.arguments
        }
      });
    } else
    if (itemType === RESPONSES_ITEM.FUNCTION_CALL_OUTPUT) {
      // Flush assistant message first if exists
      if (currentAssistantMsg) {
        result.messages.push(currentAssistantMsg);
        currentAssistantMsg = null;
      }
      // Add tool result — repairMissingResponsesCallIds above already paired a
      // dropped call_id with the oldest pending call; a still-missing id here is
      // a genuine orphan (no call to answer) and is dropped rather than emitting
      // an unpairable tool message.
      if (item.call_id) {
        // This worker converter keeps its existing tool-output serialization,
        // but scoped image IDs must fail before their block type becomes text.
        // The same parts are also lifted into real image blocks so the model
        // receives the picture instead of only its serialized form (#4518).
        const images = [];
        if (Array.isArray(item.output)) {
          for (const part of item.output) {
            if (part?.type !== RESPONSES_ITEM.INPUT_IMAGE) continue;
            // responsesImageUrl keeps the URL-over-file_id precedence and
            // rejects a scoped file ID with HTTP 400.
            const url = responsesImageUrl(part);
            images.push({ type: OPENAI_BLOCK.IMAGE_URL, image_url: { url, detail: part.detail || "auto" } });
          }
        }
        pendingToolResults.push({
          role: ROLE.TOOL,
          tool_call_id: item.call_id,
          content: isString(item.output) ? item.output : JSON.stringify(item.output)
        });
        if (images.length > 0) pendingToolImages.push(...images);
      }
    } else
    if (itemType === RESPONSES_ITEM.REASONING) {
      // Skip reasoning items - they are for display only
      continue;
    }
  }

  // Flush remaining
  if (currentAssistantMsg) {
    result.messages.push(currentAssistantMsg);
  }
  if (pendingToolResults.length > 0) {
    for (const tr of pendingToolResults) {
      result.messages.push(tr);
    }
  }
  if (pendingToolImages.length > 0) {
    result.messages.push({ role: ROLE.USER, content: pendingToolImages });
  }

  // Cleanup Responses API specific fields
  delete result.input;
  delete result.instructions;
  delete result.include;
  delete result.store;
  // Preserve reasoning intent for target-format thinking normalization.

  return result;
}