/** Owns instruction extraction, request-wide call-ID reservation, output-limit precedence and empty-input continuity. */
import { ROLE, RESPONSES_ITEM } from "../../schema/index.js";
import { clampResponsesCallId, MAX_RESPONSES_CALL_ID_LEN } from "../../formats/responsesApi.js";
import { isString } from "../../../../src/shared/utils/typeChecks.js";
import { isPlainToolChoiceObject } from "./tools.js";

/**
 * Extract plain text from a system/developer message for Responses instructions.
 * Array content (text parts) is joined; anything else falls back to "" rather
 * than leaking "[object Object]" upstream.
 */
export function extractInstructionsText(content) {
  if (isString(content)) return content;
  if (Array.isArray(content)) {
    return content.map((c) => {
      if (isString(c?.text)) return c.text;
      if (isString(c?.content)) return c.content;
      return "";
    }).filter(Boolean).join("\n");
  }
  return "";
}

/**
 * Raw freeform input for a Chat custom tool call: `custom.input`, or a
 * function-shaped call's arguments with the `{input}` wrapper (the shape custom
 * declarations lower to on Chat) removed. Other argument text passes verbatim.
 */
export function chatCustomToolInput(tc) {
  if (isString(tc.custom?.input)) return tc.custom.input;
  const args = tc.function?.arguments;
  if (!isString(args)) return args == null ? "" : JSON.stringify(args);
  try {
    const parsed = JSON.parse(args);
    if (isPlainToolChoiceObject(parsed) && isString(parsed.input)) return parsed.input;
  } catch {
    // Not JSON: already the raw freeform body.
  }
  return args;
}

/** Reserve short IDs across the request before resolving clamped collisions. */
export function buildResponsesCallIdMap(messages) {
  const ids = [];
  for (const msg of messages) {
    if (msg.role === ROLE.ASSISTANT && Array.isArray(msg.tool_calls)) {
      for (const call of msg.tool_calls) ids.push(call.id);
    }
    if (msg.role === ROLE.TOOL) ids.push(msg.tool_call_id);
  }
  const validIds = ids.filter((id) => isString(id) && id);
  const used = new Set(validIds.filter((id) => id.length <= MAX_RESPONSES_CALL_ID_LEN));
  const mapped = new Map();
  for (const id of validIds) {
    if (mapped.has(id)) continue;
    if (id.length <= MAX_RESPONSES_CALL_ID_LEN) {
      mapped.set(id, id);
      continue;
    }
    const base = clampResponsesCallId(id);
    let candidate = base;
    let counter = 0;
    while (used.has(candidate)) {
      const suffix = `_${++counter}`;
      candidate = `${base.slice(0, MAX_RESPONSES_CALL_ID_LEN - suffix.length)}${suffix}`;
    }
    used.add(candidate);
    mapped.set(id, candidate);
  }
  return (id) => mapped.get(id) ?? clampResponsesCallId(id);
}


/**
 * Normalize Chat Completions output limits at the shared Responses wire seam.
 * Native max_output_tokens wins, followed by max_completion_tokens and max_tokens.
 */
export function normalizeResponsesOutputLimit(source, target) {
  if (target.max_output_tokens === undefined) {
    if (source.max_output_tokens !== undefined) target.max_output_tokens = source.max_output_tokens;else
    if (source.max_completion_tokens !== undefined) target.max_output_tokens = source.max_completion_tokens;else
    if (source.max_tokens !== undefined) target.max_output_tokens = source.max_tokens;
  }
  delete target.max_tokens;
  delete target.max_completion_tokens;
  return target;
}

/**
 * Port of OmniRoute#14673: GitHub Copilot (and OpenAI) /responses rejects a
 * body carrying neither a non-empty `input` nor previous_response_id / prompt
 * / conversation_id: `400 One of "input" or "previous_response_id" or
 * 'prompt' or 'conversation' must be provided.` System-only turns, empty
 * messages, and orphan-filtered tool results can all leave `input: []` with
 * no continuity field. Inject a placeholder user item unless a continuity
 * field already satisfies the validator.
 * @param {Record<string, unknown>} result
 * @returns {Record<string, unknown>}
 */
export function ensureResponsesInputOrContinuity(result) {
  if (!Array.isArray(result.input) || result.input.length !== 0) return result;
  const hasContinuity =
  isString(result.previous_response_id) && result.previous_response_id.length > 0 ||
  isString(result.conversation_id) && result.conversation_id.length > 0 ||
  isString(result.prompt) && result.prompt.length > 0;
  if (hasContinuity) return result;
  result.input = [
  { type: RESPONSES_ITEM.MESSAGE, role: ROLE.USER, content: [{ type: RESPONSES_ITEM.INPUT_TEXT, text: "..." }] }];

  return result;
}

