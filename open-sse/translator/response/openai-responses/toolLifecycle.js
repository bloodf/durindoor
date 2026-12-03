/**
 * Own tool identity resolution, delayed announcements, argument replay and closure in both
 * directions. Mutate the supplied state so aliases and retained budgets survive chunks.
 */
import { initState } from "../../registry.js";
import { FORMATS } from "../../formats.js";
import { buildChunk } from "../../concerns/chunk.js";
import { fallbackToolCallId } from "../../concerns/toolCall.js";
import { isCodexMultiAgentPlaintextTool } from "../../concerns/codexMultiAgent.js";
import { RESPONSES_ITEM, MODEL_FALLBACK } from "../../schema/index.js";
import { isString } from "../../../../src/shared/utils/typeChecks.js";
import { chargeRetained, replaceRetained, retainedSize } from "../../../utils/streamRetainedBudget.js";

/** Split a dotted `{namespace}.{subtool}` name using the exact map built at initState. */
function splitNamespacedName(state, name) {
  const namespace = state.toolNamespaces?.[name];
  if (!namespace) return null;
  const prefix = `${namespace}.`;
  return {
    name: name.startsWith(prefix) ? name.slice(prefix.length) : name,
    namespace
  };
}

function isDeclaredFlatTool(state, name) {
  const type = state.toolTypes?.[name];
  return Boolean(type) && type !== "namespace";
}

function warnUnresolvedToolName(state, emitted, reason) {
  state._warnedToolNames ||= new Set();
  if (state._warnedToolNames.has(emitted)) return;
  state._warnedToolNames.add(emitted);
  console.warn(`[RESPONSES] unresolved tool-call name "${emitted}" (${reason}), forwarding unchanged`);
}

/**
 * Reverse a request-side alias (translateRequest aliases dotted or overlong names for
 * every target) back to the name the client declared.
 */
export function restoreResponsesToolName(state, name) {
  if (!isString(name)) return name;
  return state.toolNameMap?.get(name) || name;
}

/**
 * Resolve a (restored) provider tool-call name to Responses `name` + `namespace`.
 *
 * Providers sometimes inject a prefix the client never declared (e.g. `functions.exec`
 * for a declared `exec`). Exactly one leading segment is stripped, and only when the
 * remainder is a name this request declared; nothing is matched against a guessed
 * alias table. A current flat declaration wins over a historical namespace both
 * before and after prefix removal. Unresolvable names are logged once and forwarded unchanged.
 */
export function resolveResponsesToolName(state, name) {
  if (!isString(name)) return { name };
  // A flat declaration of this exact name wins over a namespace recovered from
  // the request history: the client declared the dotted name as one ordinary
  // function, so the call must not acquire a namespace (OmniRoute #15974).
  if (isDeclaredFlatTool(state, name)) return { name };
  const exact = splitNamespacedName(state, name);
  if (exact) return exact;

  const dot = name.indexOf(".");
  if (dot === -1) {
    if (state.toolTypes?.[name] === "namespace") {
      warnUnresolvedToolName(state, name, "emitted bare namespace name without a sub-tool");
    }
    return { name };
  }

  // The provider may prefix the upstream alias (`functions.<alias>`), so restore the remainder too.
  const rest = restoreResponsesToolName(state, name.slice(dot + 1));
  if (isDeclaredFlatTool(state, rest)) return { name: rest };
  const injected = splitNamespacedName(state, rest);
  if (injected) return injected;

  warnUnresolvedToolName(state, name, "no declared tool name matches");
  return { name };
}


/**
 * Name resolver for buffered (non-streaming) Responses projections: the same
 * restore + resolve the streaming translator applies per tool call.
 */
export function createResponsesToolNameResolver(requestBody, toolNameMap) {
  const state = { ...initState(FORMATS.OPENAI_RESPONSES, requestBody), toolNameMap };
  return (name) => resolveResponsesToolName(state, restoreResponsesToolName(state, name));
}

// Slots for calls that reuse an upstream index start far above any real index.
const REUSED_INDEX_SLOT_BASE = 1_000_000;

/**
 * Local slot of a streamed call. Some upstreams reuse one index for several calls: a new id
 * takes its own slot, and later id-less fragments follow the latest id seen on that index.
 */
function toolCallSlot(state, tc) {
  const index = tc.index ?? 0;
  const aliases = state.funcSlotAliases ||= {};
  const current = aliases[index] ?? index;
  if (!tc.id || !state.funcCallIds[current] || state.funcCallIds[current] === tc.id) return current;
  const known = Object.keys(state.funcCallIds).find((slot) => state.funcCallIds[slot] === tc.id);
  if (known !== undefined) return aliases[index] = Number(known);
  state.funcReusedIndexCount = (state.funcReusedIndexCount || 0) + 1;
  return aliases[index] = REUSED_INDEX_SLOT_BASE + state.funcReusedIndexCount;
}

export function emitToolCall(state, emit, tc) {
  const tcIdx = toolCallSlot(state, tc);
  let outputIndex = state.funcOutputIndexes[tcIdx];
  const newCallId = tc.id;
  const funcName = tc.function?.name;

  if (funcName) {
    const restored = restoreResponsesToolName(state, funcName);
    replaceRetained(state, retainedSize(state.funcNames[tcIdx]), retainedSize(restored));
    state.funcNames[tcIdx] = restored;
  }

  // apply_patch defaults to custom framing (legacy Codex compatibility), but
  // an explicit function declaration in the request always wins over the name
  // fallback. See OmniRoute #10041.
  const isCustomTool = isCustomToolByState(state, tcIdx, funcName || "");

  // Save id on first sight; if name hasn't arrived yet, emit nothing yet.
  if (newCallId && !state.funcCallIds[tcIdx]) {
    chargeRetained(state, retainedSize(newCallId));
    state.funcCallIds[tcIdx] = newCallId;
  }

  // Emit output_item.added only once both id and name are known.
  const refCallId = state.funcCallIds[tcIdx];
  const refName = state.funcNames[tcIdx];
  if (refCallId && refName && !state.funcItemAdded[tcIdx]) {
    state.funcItemAdded[tcIdx] = true;
    outputIndex = state.funcOutputIndexes[tcIdx] = state.nextOutputIndex++;
    emit("response.output_item.added", {
      type: "response.output_item.added",
      output_index: outputIndex,
      item: isCustomTool ?
      {
        id: `fc_${refCallId}`,
        type: "custom_tool_call",
        input: "",
        call_id: refCallId,
        ...resolveResponsesToolName(state, refName),
        status: "in_progress"
      } :
      {
        id: `fc_${refCallId}`,
        type: RESPONSES_ITEM.FUNCTION_CALL,
        arguments: "",
        call_id: refCallId,
        ...resolveResponsesToolName(state, refName),
        ...(isCodexMultiAgentPlaintextTool(resolveResponsesToolName(state, refName)) ?
        { encrypted_function_args: [] } :
        null),
        status: "in_progress"
      }
    });

    // Replay any regular argument deltas that arrived while we were waiting for the name.
    if (!isCustomTool && state.funcPendingArgs[tcIdx]) {
      for (const delta of state.funcPendingArgs[tcIdx]) {
        emit("response.function_call_arguments.delta", {
          type: "response.function_call_arguments.delta",
          item_id: `fc_${refCallId}`,
          output_index: outputIndex,
          delta
        });
      }
      delete state.funcPendingArgs[tcIdx];
    }
  }

  state.funcArgsBuf[tcIdx] ||= "";

  if (tc.function?.arguments) {
    // Some upstreams send the arguments as a parsed object; the stream carries JSON text.
    const raw = tc.function.arguments;
    const delta = isString(raw) ? raw : JSON.stringify(raw);
    chargeRetained(state, delta.length);
    state.funcArgsBuf[tcIdx] += delta;

    if (!isCustomTool) {
      if (refCallId && refName) {
        emit("response.function_call_arguments.delta", {
          type: "response.function_call_arguments.delta",
          item_id: `fc_${refCallId}`,
          output_index: outputIndex,
          delta
        });
      } else {
        // Id or name not yet known; queue regular delta for replay on output_item.added.
        (state.funcPendingArgs[tcIdx] ||= []).push(delta);
      }
    }
  }
}
/**
 * The Chat client's declared custom tool name for an upstream (possibly aliased)
 * call name, or null when the client did not declare it as custom (#1436).
 */
export function declaredChatCustomToolName(state, name) {
  if (!state.chatCustomToolNames?.size || !isString(name)) return null;
  const restored = resolveResponsesToolName(state, state.toolNameMap?.get?.(name) ?? name).name;
  return state.chatCustomToolNames.has(restored) ? restored : null;
}

/**
 * Emit the JSON `{input}` arguments of wrapped custom tool calls whose item never
 * reached output_item.done (truncated or failed stream), so their input is not lost (#1436).
 */
export function flushWrappedCustomToolInputs(state) {
  const chunks = [];
  for (const [idx, kind] of state.respCustomToolKinds || []) {
    if (kind !== "wrapped" || state.respToolArgsEmitted?.has(idx)) continue;
    (state.respToolArgsEmitted ??= new Set()).add(idx);
    chunks.push(buildChunk(
      { id: state.chatId, created: state.created, model: state.model || MODEL_FALLBACK },
      { tool_calls: [{ index: idx, function: { arguments: JSON.stringify({ input: state.respCustomToolInput?.get(idx) || "" }) } }] }
    ));
  }
  return chunks;
}

function isCustomToolByState(state, tcIdx, funcName) {
  // Classify by the resolved name so an injected prefix (`functions.apply_patch`)
  // frames the same way the buffered projector does.
  const resolved = resolveResponsesToolName(state, state.funcNames[tcIdx] || funcName || "");
  // A namespace subtool is a function call (even one named apply_patch) unless
  // the request declared that subtool as custom (upstream #4810).
  if (resolved.namespace) return Boolean(state.namespacedCustomTools?.has(`${resolved.namespace}.${resolved.name}`));
  const name = resolved.name || "";
  const declaredType = state.toolTypes?.[name] || "";
  return declaredType === "custom" || name === "apply_patch" && !Object.hasOwn(state.toolTypes || {}, name);
}

/**
 * Upstreams (vLLM/compat gateways) may omit the id on every fragment. At close
 * time mint a stable id for each named call that never got one, so the item is
 * announced and closed instead of vanishing from response.completed
 * (decolua/9router#5636). Deferred to close so a real id arriving after the name
 * (parallel, out-of-order fragments) still wins.
 */
export function mintMissingToolCallIds(state, emit) {
  for (const i in state.funcNames) {
    if (state.funcCallIds[i] || !state.funcNames[i]) continue;
    const idx = Number(i);
    const callId = fallbackToolCallId(idx);
    chargeRetained(state, callId.length);
    state.funcCallIds[i] = callId;
    emitToolCall(state, emit, { index: idx });
  }
}

export function closeToolCall(state, emit, idx) {
  const callId = state.funcCallIds[idx];
  if (!state.funcItemAdded[idx]) return;
  if (callId && !state.funcItemDone[idx]) {
    const args = state.funcArgsBuf[idx] || "{}";
    const outputIndex = state.funcOutputIndexes[idx];
    const isCustomTool = isCustomToolByState(state, idx, "");

    if (isCustomTool) {
      // Codex sends a function-call-shaped stream even for custom tools; the
      // arguments are a JSON wrapper {"input":"<patch>"} we must unwrap into
      // raw custom-tool input. Stream the raw input as custom_tool_call_input
      // deltas so concatenated deltas equal the final done input.
      let rawInput = args;
      let parsed = null;
      try {parsed = JSON.parse(args);} catch {/* not JSON */}
      if (parsed && isString(parsed.input)) rawInput = parsed.input;
      state.funcCustomInput[idx] = rawInput;

      if (!state.funcCustomDeltaEmitted[idx]) {
        state.funcCustomDeltaEmitted[idx] = true;
        emit("response.custom_tool_call_input.delta", {
          type: "response.custom_tool_call_input.delta",
          item_id: `fc_${callId}`,
          output_index: outputIndex,
          delta: rawInput
        });
      }

      emit("response.custom_tool_call_input.done", {
        type: "response.custom_tool_call_input.done",
        item_id: `fc_${callId}`,
        output_index: outputIndex,
        input: rawInput
      });

      emit("response.output_item.done", {
        type: "response.output_item.done",
        output_index: outputIndex,
        item: {
          id: `fc_${callId}`,
          type: "custom_tool_call",
          input: rawInput,
          call_id: callId,
          ...resolveResponsesToolName(state, state.funcNames[idx] || ""),
          status: "completed"
        }
      });
    } else {
      emit("response.function_call_arguments.done", {
        type: "response.function_call_arguments.done",
        item_id: `fc_${callId}`,
        output_index: outputIndex,
        arguments: args
      });

      emit("response.output_item.done", {
        type: "response.output_item.done",
        output_index: outputIndex,
        item: {
          id: `fc_${callId}`,
          type: RESPONSES_ITEM.FUNCTION_CALL,
          arguments: args,
          call_id: callId,
          ...resolveResponsesToolName(state, state.funcNames[idx] || ""),
          ...(isCodexMultiAgentPlaintextTool(resolveResponsesToolName(state, state.funcNames[idx] || "")) ?
          { encrypted_function_args: [] } :
          null),
          status: "completed"
        }
      });
    }

    state.funcItemDone[idx] = true;
    state.funcArgsDone[idx] = true;
  }
}

