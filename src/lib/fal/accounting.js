// Accounting for fal HTTP-over-WebSocket sessions (registration change of
// open-sse/services/providerParity/native-fal-http-websocket):
// - one dispatched session is recorded after the first `send` returns, as an
//   accepted row with unknown cost (no units are reported by the transport);
// - `onClose(true)` or an `error` event with status SUBMISSION_UNKNOWN is an
//   uncertain billable outcome: the row stays, nothing is retried or replayed;
// - an `error` event carrying an `http` field is a definite upstream HTTP
//   failure.
// The session's SSE output is observed, never rewritten.
import { isRecord } from "@/shared/utils/typeChecks.js";

const decoder = new TextDecoder();
// The module enqueues one complete SSE event per chunk; only the event line
// and, for `error` events (bounded by the module's response limits), the JSON
// data line are read.

/** `{ event, data }` of one SSE chunk, `data` parsed only for `error` events. */
export function falSseEvent(chunk) {
  if (!(chunk instanceof Uint8Array)) return null;
  const head = decoder.decode(chunk.subarray(0, Math.min(chunk.byteLength, 256)));
  const match = /^event: ([^\n]*)\n/.exec(head);
  const event = match ? match[1] : "message";
  if (event !== "error") return { event, data: null };
  const text = decoder.decode(chunk);
  const line = text.split("\n").find((value) => value.startsWith("data: "));
  try {
    return { event, data: line ? JSON.parse(line.slice(6)) : null };
  } catch {
    return { event, data: null };
  }
}

/** "uncertain" | "http-failure" | null for one parsed SSE event. */
export function classifyFalEvent(parsed) {
  if (parsed?.event !== "error" || !isRecord(parsed.data)) return null;
  if (parsed.data.status === "SUBMISSION_UNKNOWN") return "uncertain";
  if (parsed.data.http !== undefined) return "http-failure";
  return null;
}

/**
 * Per-session accounting state.
 *
 * @param {object} args
 * @param {(usage: object) => Promise<void>} args.recordDispatched - writes the accepted row (once)
 * @param {object} args.usage - provider, model, connectionId, endpoint, usageEventId, billingEpoch, apiKeyId
 * @param {{ warn?: Function }} [args.logger]
 */
export function createFalSessionAccounting({ recordDispatched, usage, logger = null }) {
  const state = { dispatched: false, uncertain: false, httpFailures: 0 };
  const label = `[${usage.provider}/${usage.model}]`;
  const markUncertain = () => {
    if (state.uncertain) return;
    state.uncertain = true;
    logger?.warn?.("FAL", `${label} invocation outcome unknown; recorded as billable, never retried`);
  };
  return {
    state,
    /** Call once the first `send` has returned. */
    async dispatched() {
      if (state.dispatched) return;
      state.dispatched = true;
      await recordDispatched({ ...usage, modality: "fal", meta: { transport: "http-websocket", jobState: "accepted" } });
    },
    /** Observe one SSE chunk of the session output. */
    observe(chunk) {
      const outcome = classifyFalEvent(falSseEvent(chunk));
      if (outcome === "uncertain") markUncertain();
      else if (outcome === "http-failure") state.httpFailures++;
    },
    /** The module's `onClose(uncertain)` callback. */
    closed(uncertain) {
      if (uncertain === true) markUncertain();
    },
  };
}
