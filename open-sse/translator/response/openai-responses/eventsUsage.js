/**
 * Own sequence assignment, final output references, usage normalization and terminal emission.
 * Callers supply the original stream state; no state is copied.
 */
import { toResponsesUsage, withResponsesDetailCounters } from "../../concerns/usage.js";
import { MODEL_FALLBACK } from "../../schema/index.js";
import { readUpstreamErrorMessage, responsesIncompleteDetailsOrOmit, responsesTerminalFromChatFinish } from "../../concerns/finishReason.js";
import { isObject } from "../../../../src/shared/utils/typeChecks.js";

function recordFinalOutputItem(state, eventType, data) {
  if (eventType !== "response.output_item.added" && eventType !== "response.output_item.done") return;
  const outputIndex = Number(data.output_index);
  if (!Number.isInteger(outputIndex) || !data.item) return;
  (state.finalOutputItems ||= [])[outputIndex] = data.item;
}

export function createEventEmitter(state) {
  const events = [];
  const emit = (eventType, data) => {
    data.sequence_number = ++state.seq;
    recordFinalOutputItem(state, eventType, data);
    events.push({ event: eventType, data });
  };
  return { events, emit };
}

// Completion usage must contain real integer counts, not a per-chunk zero
// placeholder. Keep cache-inclusive normalization without trusting total_tokens.
export function completedUsage(raw) {
  if (!raw || !isObject(raw) || Array.isArray(raw)) return null;
  const input = [raw.input_tokens, raw.prompt_tokens].find(Number.isInteger);
  const output = [raw.output_tokens, raw.completion_tokens].find(Number.isInteger);
  if (input === undefined || output === undefined || input < 0 || output < 0) return null;
  const usage = toResponsesUsage(raw);
  if (!Number.isInteger(usage.input_tokens) || usage.input_tokens + usage.output_tokens <= 0) return null;
  usage.total_tokens = usage.input_tokens + usage.output_tokens;
  return withResponsesDetailCounters(usage);
}

/**
 * Emit exactly one Responses terminal for the Chat finish_reason.
 * length / content_filter → response.incomplete; error → response.failed;
 * stop / tool_calls / unset / unknown → response.completed. Stream status is
 * always a canonical string from the event (main's sendCompleted used
 * "completed" even for odd finish_reason). Usage attaches the same way on
 * every terminal when present. Failed.error never echoes upstream text. (#1331)
 */
export function sendTerminal(state, emit) {
  if (state.completedSent) return;
  state.completedSent = true;
  state.awaitingTrailingUsage = false;
  const usage = state.responsesUsage;
  const terminal = responsesTerminalFromChatFinish(
    state.finishReason,
    readUpstreamErrorMessage(state.upstreamError)
  );
  const streamStatus = terminal.event === "response.incomplete" ? "incomplete" :
    terminal.event === "response.failed" ? "failed" :
    "completed";
  const incompleteDetails = responsesIncompleteDetailsOrOmit(terminal.incomplete_details);
  emit(terminal.event, {
    type: terminal.event,
    response: {
      id: state.responseId,
      object: "response",
      created_at: state.created,
      model: state.model || MODEL_FALLBACK,
      background: false,
      status: streamStatus,
      error: terminal.error,
      ...(incompleteDetails ? { incomplete_details: incompleteDetails } : null),
      // Drop sparse/null slots — never forward null entries as output items.
      output: (state.finalOutputItems || []).filter(Boolean),
      ...(usage ? { usage } : null)
    }
  });
}

