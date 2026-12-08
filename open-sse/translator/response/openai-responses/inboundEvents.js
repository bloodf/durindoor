/**
 * Own inbound Responses event dispatch, snapshot recovery and Chat terminal/role ordering.
 * Recursive recovery shares the original stream state and announces the role only in output order.
 */
import { bindResponsesTextItem, recordResponsesTextDelta, reconcileResponsesTextDone, synthesizeTextItemSnapshot, finalizeResponsesTextSnapshots, flushResponsesTextSnapshots, closeResponsesTextSnapshots } from "../responsesTextSnapshots.js";
import { buildChunk } from "../../concerns/chunk.js";
import { buildUsage, toResponsesUsage } from "../../concerns/usage.js";
import { fallbackToolCallId } from "../../concerns/toolCall.js";
import { reasoningDelta, REASONING_PART_SEPARATOR } from "../../concerns/reasoning.js";
import { isInternalReasoningPlaceholder } from "../../../utils/reasoningPlaceholder.js";
import { sanitizeErrorMessage } from "../../../utils/error.js";
import { ROLE, OPENAI_BLOCK, RESPONSES_ITEM, OPENAI_FINISH, MODEL_FALLBACK } from "../../schema/index.js";
import { isUpstreamErrorObject, readUpstreamErrorMessage } from "../../concerns/finishReason.js";
import { isNumber, isObject, isString } from "../../../utils/typeChecks.js";
import { chargeRetained, releaseRetained } from "../../../utils/streamRetainedBudget.js";
import { declaredChatCustomToolName, flushWrappedCustomToolInputs } from "./toolLifecycle.js";

// currentToolCallId is intentionally sticky for the current turn so flush/completion
// can still finalize as tool_calls even if the tool call was emitted before stream end.
function computeFinishReason(state) {
  return state.toolCallIndex > 0 || state.currentToolCallId ?
  OPENAI_FINISH.TOOL_CALLS :
  OPENAI_FINISH.STOP;
}

/**
 * Translate OpenAI Responses API chunk to OpenAI Chat Completions format
 * This is for when Codex returns data and we need to send it to an OpenAI-compatible client
 */
export function openaiResponsesToOpenAIResponse(chunk, state) {
  return announceAssistantRole(state, translateResponsesChunk(chunk, state));
}

/**
 * Chat Completions streams name the assistant role on their first delta; Responses
 * streams have no event for it. Strict clients drop streamed tool calls without it
 * (OmniRoute #3911).
 */
function announceAssistantRole(state, result) {
  if (!result || state.respRoleAnnounced) return result;
  const delta = [result].flat()[0]?.choices?.[0]?.delta;
  if (delta) {
    delta.role = ROLE.ASSISTANT;
    state.respRoleAnnounced = true;
  }
  return result;
}

// Recursive calls stay here so the role lands on the first chunk in output order.
function translateResponsesChunk(chunk, state, terminalSnapshot = false) {
  if (!chunk) {
    // Flush: send final chunk with finish_reason
    if (state.finishReasonSent || !state.started) return null;

    const finishReason = computeFinishReason(state);

    state.finishReasonSent = true;
    state.finishReason = finishReason;

    const finalChunk = buildChunk(
      { id: state.chatId || `chatcmpl-${Date.now()}`, created: state.created || Math.floor(Date.now() / 1000), model: state.model || MODEL_FALLBACK },
      {},
      finishReason
    );

    if (state.usage && isObject(state.usage)) {
      finalChunk.usage = state.usage;
    }

    // A stream that ends with no terminal event still owes buffered custom input.
    const pending = flushWrappedCustomToolInputs(state);
    // A stream that ends with no terminal event still owes the text it held
    // back for source order: release it before the final chunk (#1073).
    const held = flushResponsesTextSnapshots(state);
    return held.length || pending.length ? [...held, ...pending, finalChunk] : finalChunk;
  }

  // Handle different event types from Responses API
  const eventType = chunk.type || chunk.event;
  const data = chunk.data || chunk;

  // The request model is only a fallback until Responses names its serving model.
  // Keep the first valid upstream identity; later model-less events must retain it.
  if (!state.responsesModelResolved) {
    const upstreamModel = [data.response?.model, data.model].find(value => isString(value) && value.trim());
    if (upstreamModel) {
      state.model = upstreamModel.trim();
      state.responsesModelResolved = true;
    }
  }

  // Initialize state
  if (!state.started) {
    state.started = true;
    state.chatId = `chatcmpl-${Date.now()}`;
    state.created = Math.floor(Date.now() / 1000);
    state.toolCallIndex = 0;
    state.currentToolCallId = null;
    // item_id → chat tool_calls index. Deltas carry item_id; keying on it (not
    // stream position) keeps parallel calls separate when upstream emits all
    // output_item.added events before any done/delta. Lazily created so callers
    // that build their own state object (stream.js) need no changes.
    state.respToolChatIndex ??= new Map();
    // Indices that already received argument deltas (guards done-with-args).
    state.respToolArgsEmitted ??= new Set();
  }
  // A new response starts with no custom-tool framing or buffered input (#1436).
  if (eventType === "response.created") {
    state.respCustomToolKinds?.clear();
    for (const input of state.respCustomToolInput?.values() || []) releaseRetained(state, input.length);
    state.respCustomToolInput?.clear();
    state.respReasoningEmitted = state.respReasoningNeedsBreak = false;
    if (state.responsesTextSnapshots) closeResponsesTextSnapshots(state);
    delete state.responsesTextSnapshots;
  }

  if (eventType === "response.output_item.added" && data.item?.type === RESPONSES_ITEM.MESSAGE) {
    bindResponsesTextItem(state, data.item, data.output_index);
  }

  // Text content delta
  if (eventType === "response.output_text.delta") {
    const delta = data.delta || "";
    if (!isString(delta) || !delta || state.finishReasonSent) return null;
    // A delta waits behind an earlier item that can still owe text: the
    // recovered suffix of that item belongs before this one (#1073).
    const chunks = recordResponsesTextDelta(state, data, delta);
    if (!chunks.length) return null;
    return chunks.length === 1 ? chunks[0] : chunks;
  }

  if (eventType === "response.refusal.delta") {
    if (!isString(data.delta) || !data.delta || state.finishReasonSent) return null;
    return buildChunk(
      { id: state.chatId, created: state.created, model: state.model || MODEL_FALLBACK },
      { refusal: data.delta }
    );
  }

  // A snapshot may contain a suffix missing from the delta stream.
  if (eventType === "response.output_text.done") {
    const chunks = reconcileResponsesTextDone(state, data, data.text);
    if (!chunks.length) return null;
    return chunks.length === 1 ? chunks[0] : chunks;
  }
  if (eventType === "response.output_item.done" && data.item?.type === RESPONSES_ITEM.MESSAGE) {
    return synthesizeTextItemSnapshot(state, data.item, data.output_index);
  }

  // Function call started (standard function_call or custom_tool_call).
  // Index is assigned here (not on done): attributing deltas by stream position
  // merges parallel calls into index 0 whenever upstream emits all addeds
  // before dones — the client then concatenates N JSON payloads into one
  // tool input and fails validation. Both server correlators are recorded:
  // `item.id` (what deltas carry as `item_id`) and `item.call_id` (what some
  // providers send as the delta/done key instead). (#3772)
  if (eventType === "response.output_item.added" && (data.item?.type === RESPONSES_ITEM.FUNCTION_CALL || data.item?.type === "custom_tool_call")) {
    const item = data.item;
    state.currentToolCallId = item.call_id || fallbackToolCallId();
    state.respToolChatIndex ??= new Map();
    const itemKey = item.id || data.item_id || "";
    const byItem = itemKey ? state.respToolChatIndex.get(itemKey) : undefined;
    const byCall = state.respToolChatIndex.get(state.currentToolCallId);
    const byOutput = Number.isInteger(data.output_index) ? state.respToolOutputIndex?.get(data.output_index) : undefined;
    let idx;
    if (byItem !== undefined || byCall !== undefined || byOutput !== undefined) {
      idx = byItem ?? byCall ?? byOutput; // duplicate added (retry) — reuse
    } else {
      idx = state.toolCallIndex++;
    }
    if (Number.isInteger(data.output_index)) (state.respToolOutputIndex ??= new Map()).set(data.output_index, idx);
    if (itemKey) state.respToolChatIndex.set(itemKey, idx);
    state.respToolChatIndex.set(state.currentToolCallId, idx);

    // A custom_tool_call carries raw (non-JSON) input. A Chat client that
    // declared the tool gets the Chat custom shape; any other client gets a
    // function call whose arguments are wrapped as JSON `{input}` once complete (#1436).
    const customName = item.type === "custom_tool_call" ? declaredChatCustomToolName(state, item.name) : null;
    if (item.type === "custom_tool_call") {
      (state.respCustomToolKinds ??= new Map()).set(idx, customName ? "custom" : "wrapped");
    }
    const kind = state.respCustomToolKinds?.get(idx);
    return buildChunk(
      { id: state.chatId, created: state.created, model: state.model || MODEL_FALLBACK },
      {
        tool_calls: [kind === "custom" ? {
          index: idx,
          id: state.currentToolCallId,
          type: "custom",
          custom: { name: customName, input: "" }
        } : {
          index: idx,
          id: state.currentToolCallId,
          type: OPENAI_BLOCK.FUNCTION,
          function: { name: item.name || "", arguments: "" }
        }]
      }
    );
  }

  // Function call arguments delta (standard or custom_tool_call variant).
  // Routed by item_id so interleaved parallel fragments stay on their own call.
  // Some providers key deltas by `call_id` or by a prefixed `fc_<id>`/`ctc_<id>`
  // form instead of the item id from output_item.added — try the raw key, the
  // prefix-stripped key, the event's own call_id and output_index, then the most
  // recent call's correlator before falling back to stream position. (#3772,
  // upstream 9router #2713)
  if (eventType === "response.function_call_arguments.delta" || eventType === "response.custom_tool_call_input.delta") {
    const argsDelta = data.delta || "";
    if (!argsDelta) return null;

    const rawItemId = isString(data.item_id) ? data.item_id : "";
    const strippedItemId = rawItemId.replace(/^(?:fc|ctc)_/, "");
    const known = (rawItemId ? state.respToolChatIndex?.get(rawItemId) : undefined) ??
    (strippedItemId !== rawItemId ? state.respToolChatIndex?.get(strippedItemId) : undefined) ??
    (data.call_id ? state.respToolChatIndex?.get(data.call_id) : undefined) ??
    (Number.isInteger(data.output_index) ? state.respToolOutputIndex?.get(data.output_index) : undefined) ??
    (state.currentToolCallId ? state.respToolChatIndex?.get(state.currentToolCallId) : undefined);
    const idx = known ?? Math.max(0, (state.toolCallIndex || 1) - 1);
    const kind = state.respCustomToolKinds?.get(idx);
    if (kind === "wrapped") {
      // Raw input becomes JSON only when complete; buffer until the item is done.
      chargeRetained(state, argsDelta.length);
      (state.respCustomToolInput ??= new Map()).set(idx, (state.respCustomToolInput.get(idx) || "") + argsDelta);
      return null;
    }
    state.respToolArgsEmitted ??= new Set();
    state.respToolArgsEmitted.add(idx);
    return buildChunk(
      { id: state.chatId, created: state.created, model: state.model || MODEL_FALLBACK },
      { tool_calls: [kind === "custom" ? { index: idx, custom: { input: argsDelta } } : { index: idx, function: { arguments: argsDelta } }] }
    );
  }

  // Function call done (standard or custom_tool_call variant).
  // Index was assigned at added-time; nothing to advance. Some upstreams send
  // complete arguments only here (no deltas) — emit them once in that case.
  if (eventType === "response.output_item.done" && (data.item?.type === RESPONSES_ITEM.FUNCTION_CALL || data.item?.type === "custom_tool_call")) {
    const doneItem = data.item;
    const doneKey = doneItem?.id || data.item_id || "";
    // A done-only item still needs the same header and identity as an added item.
    const outputKnown = Number.isInteger(data.output_index) && state.respToolOutputIndex?.has(data.output_index);
    // Snapshot positions identify distinct items; ordinary anonymous done events
    // may still correlate with the most recently started call.
    const anonymousKnown = !(terminalSnapshot && isString(doneItem.name) && doneItem.name) &&
      !doneKey && !doneItem.call_id && state.currentToolCallId &&
      state.respToolChatIndex?.has(state.currentToolCallId);
    if (!outputKnown && !anonymousKnown && !(doneKey && state.respToolChatIndex?.has(doneKey)) &&
        !(doneItem.call_id && state.respToolChatIndex?.has(doneItem.call_id))) {
      const item = { ...doneItem, call_id: doneItem.call_id || fallbackToolCallId() };
      const header = translateResponsesChunk({ type: "response.output_item.added", output_index: data.output_index, item }, state);
      const args = translateResponsesChunk({ type: eventType, output_index: data.output_index, item }, state);
      return [header, ...(Array.isArray(args) ? args : [args])].filter(Boolean);
    }
    const idx = (doneKey ? state.respToolChatIndex?.get(doneKey) : undefined) ??
    (doneItem?.call_id ? state.respToolChatIndex?.get(doneItem.call_id) : undefined) ??
    (Number.isInteger(data.output_index) ? state.respToolOutputIndex?.get(data.output_index) : undefined) ??
    Math.max(0, (state.toolCallIndex || 1) - 1);
    const kind = state.respCustomToolKinds?.get(idx);
    if (kind === "wrapped") {
      const buffered = state.respCustomToolInput?.get(idx);
      const input = buffered ?? (isString(doneItem?.input) ? doneItem.input : "");
      if (state.respToolArgsEmitted?.has(idx)) return null;
      (state.respToolArgsEmitted ??= new Set()).add(idx);
      return buildChunk(
        { id: state.chatId, created: state.created, model: state.model || MODEL_FALLBACK },
        { tool_calls: [{ index: idx, function: { arguments: JSON.stringify({ input }) } }] }
      );
    }
    if (kind === "custom") {
      if (state.respToolArgsEmitted?.has(idx) || !isString(doneItem?.input) || !doneItem.input) return null;
      state.respToolArgsEmitted.add(idx);
      return buildChunk(
        { id: state.chatId, created: state.created, model: state.model || MODEL_FALLBACK },
        { tool_calls: [{ index: idx, custom: { input: doneItem.input } }] }
      );
    }
    const fullArgs = doneItem?.arguments;
    if (isString(fullArgs) && fullArgs) {
      state.respToolArgsEmitted ??= new Set();
      if (!state.respToolArgsEmitted.has(idx)) {
        state.respToolArgsEmitted.add(idx);
        return buildChunk(
          { id: state.chatId, created: state.created, model: state.model || MODEL_FALLBACK },
          { tool_calls: [{ index: idx, function: { arguments: fullArgs } }] }
        );
      }
    }
    return null;
  }

  // Respect the status of generic terminal events before recovering a snapshot.
  if ((eventType === "response.done" || eventType === "response.completed") && data.response?.status === "failed") {
    return translateResponsesChunk({ type: "response.failed", response: { ...data.response, error: data.response.error || { message: "Response failed" } } }, state);
  }
  if ((eventType === "response.done" || eventType === "response.completed") && data.response?.status === "incomplete") {
    return translateResponsesChunk({ type: "response.incomplete", response: data.response }, state);
  }

  // Response completed or coherently ended incomplete.
  if (eventType === "response.completed" || eventType === "response.done" || eventType === "response.incomplete") {
    const reasoningSnapshots = recoverReasoningSnapshots(eventType, data.response, state);
    const textSnapshots = finalizeResponsesTextSnapshots(state, data.response?.output);
    const toolSnapshots = [];
    if (!state.finishReasonSent && eventType !== "response.incomplete" &&
        (data.response?.status == null || data.response.status === "completed") && Array.isArray(data.response?.output)) {
      for (const [output_index, item] of data.response.output.entries()) {
        if (item?.type !== RESPONSES_ITEM.FUNCTION_CALL) continue;
        const result = translateResponsesChunk({ type: "response.output_item.done", output_index, item }, state, true);
        if (result) toolSnapshots.push(...(Array.isArray(result) ? result : [result]));
      }
    }
    closeResponsesTextSnapshots(state);
    // Extract usage from response.completed event
    const responseUsage = data.response?.usage;
    if (responseUsage && isObject(responseUsage)) {
      /** Malformed provider usage must keep the stream transform total. */
      const normalized = toResponsesUsage(responseUsage) || { input_tokens: 0, output_tokens: 0, total_tokens: 0 };
      state.usage = buildUsage({
        promptTokens: normalized.input_tokens,
        completionTokens: normalized.output_tokens,
        totalTokens: normalized.total_tokens,
        cachedTokens: normalized.cached_tokens,
        cacheCreationTokens: normalized.cache_creation_input_tokens,
        reasoningTokens: normalized.output_tokens_details?.reasoning_tokens,
        outputTokensDetails: normalized.output_tokens_details
      });
      // A zero counter is a reported cache miss, not missing usage data.
      const cacheCounters = [responseUsage.cache_read_input_tokens, responseUsage.cached_tokens,
        responseUsage.input_tokens_details?.cached_tokens, responseUsage.prompt_tokens_details?.cached_tokens];
      if (cacheCounters.some((value) => isNumber(value) && Number.isFinite(value) && value >= 0)) {
        state.usage.prompt_tokens_details ||= {};
        state.usage.prompt_tokens_details.cached_tokens = normalized.cached_tokens ?? 0;
      }
    }

    if (!state.finishReasonSent) {
      const finishReason = eventType === "response.incomplete" ?
      (data.response?.incomplete_details?.reason === "content_filter" ? OPENAI_FINISH.CONTENT_FILTER : OPENAI_FINISH.LENGTH) :
      computeFinishReason(state);

      state.finishReasonSent = true;
      state.finishReason = finishReason; // Mark for usage injection in stream.js

      const finalChunk = buildChunk(
        { id: state.chatId, created: state.created, model: state.model || MODEL_FALLBACK },
        {},
        finishReason
      );

      // Include usage in final chunk if available
      if (state.usage && isObject(state.usage)) {
        finalChunk.usage = state.usage;
      }

      const pending = flushWrappedCustomToolInputs(state);
      const recovered = [...reasoningSnapshots, ...textSnapshots, ...toolSnapshots, ...pending];
      return recovered.length ? [...recovered, finalChunk] : finalChunk;
    }
    const pending = flushWrappedCustomToolInputs(state);
    return pending.length ? pending : null;
  }

  // Error events from Responses API (e.g. model_not_found)
  if (eventType === "error" || eventType === "response.failed") {
    // Avoid emitting duplicate errors (error + response.failed arrive back-to-back)
    if (state.finishReasonSent) return null;

    const error = data.error ?? data.response?.error;
    // Match main: truthy primitives (e.g. error: 5) still surface; null/undefined skip.
    if (error) {
      state.error = error;
      state.finishReasonSent = true;
      // Upstream text is public here: redact credentials like the Chat→Responses
      // response.failed path does (#1374).
      const message = sanitizeErrorMessage(readUpstreamErrorMessage(error) || (
        isUpstreamErrorObject(error) ? JSON.stringify(error) : String(error)
      ));

      // Surface the error as an OpenAI-compatible error chunk
      const errorChunk = buildChunk(
        { id: state.chatId || `chatcmpl-${Date.now()}`, created: state.created || Math.floor(Date.now() / 1000), model: state.model || MODEL_FALLBACK },
        { content: `[Error] ${message}` },
        OPENAI_FINISH.STOP
      );
      // A failed stream still owes the text it already streamed: release it
      // before the error so no text is dropped (#1073).
      const held = flushResponsesTextSnapshots(state);
      const pending = flushWrappedCustomToolInputs(state);
      return held.length || pending.length ? [...held, ...pending, errorChunk] : errorChunk;
    }
    return null;
  }

  // Each summary part is a separate thought: break before the next one's text.
  if (eventType === "response.reasoning_summary_part.added") {
    if (state.respReasoningEmitted) state.respReasoningNeedsBreak = true;
    return null;
  }

  // Copilot can rotate reasoning item IDs between deltas and the final
  // snapshot. Match both identifiers to replay only summaries we never streamed.
  const reasoningEvents = state.responsesReasoningEvents ??= { ids: new Set(), indexes: new Set() };
  let summary;
  if (eventType === "response.reasoning_summary_text.delta" || eventType === "response.reasoning_text.delta") {
    summary = data.delta;
    if (!isString(summary) || !summary || isInternalReasoningPlaceholder(summary)) return null;
    if (data.item_id) reasoningEvents.ids.add(data.item_id);
    if (Number.isInteger(data.output_index)) reasoningEvents.indexes.add(data.output_index);
    // A delta with no identity cannot be paired with a later snapshot.
    if (!data.item_id && !Number.isInteger(data.output_index)) reasoningEvents.anonymous = true;
  } else if (eventType === "response.output_item.done" && data.item?.type === RESPONSES_ITEM.REASONING) {
    if (reasoningEvents.ids.has(data.item.id) || reasoningEvents.indexes.has(data.output_index)) return null;
    summary = Array.isArray(data.item.summary) ? data.item.summary
      .filter(part => part?.type === RESPONSES_ITEM.SUMMARY_TEXT && isString(part.text))
      .map(part => part.text)
      .join("\n") : "";
    if (!summary || isInternalReasoningPlaceholder(summary)) return null;
    if (data.item.id) reasoningEvents.ids.add(data.item.id);
    if (Number.isInteger(data.output_index)) reasoningEvents.indexes.add(data.output_index);
  }
  if (summary) {
    const text = state.respReasoningNeedsBreak ? REASONING_PART_SEPARATOR + summary : summary;
    state.respReasoningNeedsBreak = false;
    state.respReasoningEmitted = true;
    return buildChunk(
      { id: state.chatId, created: state.created, model: state.model || MODEL_FALLBACK },
      reasoningDelta(text)
    );
  }

  // Ignore other events
  return null;
}

// OmniRoute #21234: a summary may arrive only in the completed snapshot. Replaying it
// as output_item.done reuses the duplicate checks for streamed and finished items.
function recoverReasoningSnapshots(eventType, response, state) {
  if (state.finishReasonSent || eventType === "response.incomplete" ||
      (response?.status != null && response.status !== "completed") || !Array.isArray(response?.output) ||
      state.responsesReasoningEvents?.anonymous) return [];
  return response.output.flatMap((item, output_index) => {
    if (item?.type !== RESPONSES_ITEM.REASONING) return [];
    // Each recovered item is a separate thought.
    if (state.respReasoningEmitted) state.respReasoningNeedsBreak = true;
    return openaiResponsesToOpenAIResponse({ type: "response.output_item.done", output_index, item }, state) || [];
  });
}

