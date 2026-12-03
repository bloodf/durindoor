/** Owns Responses history pairing and custom-history lowering; preserves unchanged array/item references. */
import { RESPONSES_ITEM } from "../../schema/index.js";
import { EMPTY_TOOL_RESULT_TEXT } from "../../concerns/toolCall.js";
import { isString } from "../../../../src/shared/utils/typeChecks.js";

/**
 * Scan a Responses API `input[]` and collect every `call_id` declared by a
 * `function_call` item. Returns a Set (possibly empty) of known call ids.
 *
 * Only `function_call` items introduce a tool call a downstream provider can
 * match a result against; other item types are ignored.
 */
export function collectKnownCallIds(input) {
  const knownCallIds = new Set();
  for (const item of input) {
    if (item?.type === RESPONSES_ITEM.FUNCTION_CALL && isString(item.call_id)) {
      knownCallIds.add(item.call_id);
    }
  }
  return knownCallIds;
}

/**
 * Remove `function_call_output` items that reference a `call_id` with no
 * matching `function_call` in the same `input[]`.
 *
 * Clients that truncate or summarize conversation history (e.g. Codex CLI,
 * some agents) can drop the assistant turn containing the tool call while
 * keeping the subsequent tool result. The Responses API then rejects the
 * whole request with HTTP 400:
 *
 *   "No tool call found for function call output with call_id X"
 *
 * This is input validation only: it rewrites request payloads before they
 * leave the translator, regardless of provider or entry path.
 *
 * Returns the original array reference when nothing needs to change (non-array
 * input, no tool output items, or every output already has a matching call),
 * so callers can cheaply avoid cloning large inputs.
 */
export function stripOrphanedToolOutputs(input) {
  if (!Array.isArray(input)) return input;
  const knownCallIds = collectKnownCallIds(input);

  const stripped = [];
  const deduped = input.filter((item) => {
    if (item?.type !== RESPONSES_ITEM.FUNCTION_CALL_OUTPUT) return true;
    const hasMatch = isString(item.call_id) && knownCallIds.has(item.call_id);
    if (!hasMatch) {
      console.warn(`[Translator] Stripped orphaned function_call_output (call_id=${item.call_id}) — no matching function_call in input`);
      stripped.push(item.call_id);
    }
    return hasMatch;
  });
  return stripped.length === 0 ? input : deduped;
}

/**
 * A `previous_response_id` continuation sends only tool results: their calls
 * live in the stored upstream response, which a translated upstream never sees.
 * Put one placeholder call per unmatched id before each run of outputs, so the
 * results survive the orphan strip as one valid tool-call turn
 * (decolua/9router#4711). The upstream checks the pairing, not the name.
 */
export function restoreContinuationToolCalls(input) {
  if (!Array.isArray(input)) return input;
  const knownCallIds = collectKnownCallIds(input);
  const restored = [];
  let runStart = null;
  for (const item of input) {
    if (item?.type !== RESPONSES_ITEM.FUNCTION_CALL_OUTPUT) {
      runStart = null;
      restored.push(item);
      continue;
    }
    runStart ??= restored.length;
    if (isString(item.call_id) && item.call_id && !knownCallIds.has(item.call_id)) {
      knownCallIds.add(item.call_id);
      restored.splice(runStart, 0, { type: RESPONSES_ITEM.FUNCTION_CALL, call_id: item.call_id, name: "unknown_tool", arguments: "{}" });
      runStart += 1;
    }
    restored.push(item);
  }
  return restored;
}

/**
 * Tool call item type -> the output item type that answers it. Both surfaces
 * the Responses protocol rejects when a call has no output.
 */
const RESPONSES_TOOL_CALL_OUTPUT_TYPES = new Map([
  [RESPONSES_ITEM.FUNCTION_CALL, RESPONSES_ITEM.FUNCTION_CALL_OUTPUT],
  [RESPONSES_ITEM.CUSTOM_TOOL_CALL, RESPONSES_ITEM.CUSTOM_TOOL_CALL_OUTPUT],
]);

/**
 * Pair a historical tool call with the output item it never received.
 *
 * Mirror of the orphan-output cleanup above: an output whose call is gone is
 * dropped, and a call whose output is gone gets the missing counterpart. A
 * strict Responses upstream rejects the whole request with HTTP 400
 * "No tool output found for function call <id>" when a `function_call` (or
 * `custom_tool_call`) item has no matching output — the shape a client leaves
 * behind when it crashes mid-tool-loop or truncates history after the
 * assistant tool-call turn.
 *
 * The call is repaired, never dropped, so the model still sees that the call
 * happened and the caller's history stays intact. A real output always wins:
 * only a call whose counterpart is truly missing is filled, and the fill lands
 * directly after its call so the item order of the remaining history is
 * unchanged. The empty compatibility result states that no result was received
 * — it never implies the tool ran.
 *
 * Ported from OmniRoute #15231 (upstream PR #15231, issue #15216), adapted to
 * this fork's established empty compatibility result.
 */
export function pairHistoricalToolCalls(input) {
  if (!Array.isArray(input)) return input;

  // Every call id that already has an output item, wherever that output sits
  // in the history. A real output paired with a call is never touched.
  const answeredCallIds = new Set();
  let hasCallItem = false;
  for (const item of input) {
    if (item?.type === RESPONSES_ITEM.FUNCTION_CALL_OUTPUT || item?.type === RESPONSES_ITEM.CUSTOM_TOOL_CALL_OUTPUT) {
      if (isString(item.call_id) && item.call_id) answeredCallIds.add(item.call_id);
      continue;
    }
    if (RESPONSES_TOOL_CALL_OUTPUT_TYPES.has(item?.type)) hasCallItem = true;
  }
  if (!hasCallItem) return input;

  const paired = [];
  let changed = false;
  for (const item of input) {
    paired.push(item);
    const outputType = RESPONSES_TOOL_CALL_OUTPUT_TYPES.get(item?.type);
    if (!outputType) continue;
    const callId = item.call_id;
    if (!isString(callId) || !callId) continue;
    if (answeredCallIds.has(callId)) continue;
    answeredCallIds.add(callId);
    paired.push({ type: outputType, call_id: callId, output: EMPTY_TOOL_RESULT_TEXT });
    changed = true;
  }
  return changed ? paired : input;
}

/**
 * Lower custom (freeform) tool history to function history so it pairs, repairs,
 * and strips like `function_call` items. The raw `input` rides as `{input}`, the
 * shape the custom declaration lowers to (#1387, upstream d06e0d26).
 */
export function lowerCustomToolHistory(items) {
  if (!Array.isArray(items)) return items;
  // A custom call with a blank call_id can never be paired with its output, so it is skipped
  // (with the blank-id output that answers it) instead of being re-paired later under a
  // made-up id and an empty result (OmniRoute #20243). Valid pairs are untouched.
  let blankCustomCalls = 0;
  const hasCallId = (item) => isString(item.call_id) && item.call_id.trim() !== "";
  return items.flatMap((item) => {
    if (item?.type === RESPONSES_ITEM.CUSTOM_TOOL_CALL && !hasCallId(item)) {
      blankCustomCalls += 1;
      return [];
    }
    if (item?.type === RESPONSES_ITEM.CUSTOM_TOOL_CALL_OUTPUT && !hasCallId(item) && blankCustomCalls > 0) {
      blankCustomCalls -= 1;
      return [];
    }
    return [item];
  }).map((item) => {
    if (item?.type === RESPONSES_ITEM.CUSTOM_TOOL_CALL) {
      const { input, ...rest } = item;
      const raw = isString(input) ? input : input == null ? "" : JSON.stringify(input);
      return { ...rest, type: RESPONSES_ITEM.FUNCTION_CALL, arguments: JSON.stringify({ input: raw }) };
    }
    if (item?.type === RESPONSES_ITEM.CUSTOM_TOOL_CALL_OUTPUT) return { ...item, type: RESPONSES_ITEM.FUNCTION_CALL_OUTPUT };
    return item;
  });
}
