import { randomUUID } from "node:crypto";
import { assertChatCoreRuntime } from "./runtime.js";
import { createTimelineFrameObserver } from "./timelineFrameObserver.js";
import { isOtelEnabled, isOtelOnlySpan, otelEvent, otelFinish, otelFirstByte, otelStart } from "../../services/otelTracing.js";

// OTel-only ids (timeline persistence disabled) are flagged on the bounded
// active-span map in otelTracing.js (MAX_ACTIVE_SPANS), so an id abandoned by a
// throw path can never grow an unbounded set here. The repo ignores unknown ids.

/**
 * Start a proxy-timeline trace and, when OTLP export is configured, a routing
 * span (#1128). Persistence is supplied by the request runtime.
 * `ctx.requestId` (the client request id) becomes the OTel trace id so fallback
 * attempts share a trace; it is never written to the timeline.
 */
export function startTrace(fields, ctx = {}, runtime) {
  assertChatCoreRuntime(runtime, ["startTimelineTrace"]);
  const repoId = runtime.startTimelineTrace(fields);
  if (!isOtelEnabled()) return repoId;
  const id = repoId || randomUUID();
  otelStart(id, fields, { ...ctx, otelOnly: !repoId });
  return id;
}

export const record = (traceId, event, runtime) => {
  assertChatCoreRuntime(runtime, ["recordTimelineEvent"]);
  const otelOnly = isOtelOnlySpan(traceId);
  otelEvent(traceId, event);
  if (!otelOnly) runtime.recordTimelineEvent(traceId, event);
};

export const finishTrace = (traceId, fields, runtime) => {
  assertChatCoreRuntime(runtime, ["finishTimelineTrace"]);
  const otelOnly = isOtelOnlySpan(traceId);
  otelFinish(traceId, fields);
  if (!otelOnly) runtime.finishTimelineTrace(traceId, fields);
};

export function attachClientFrameTap(traceId, format, runtime) {
  assertChatCoreRuntime(runtime, ["recordTimelineEvent"]);
  if (isOtelOnlySpan(traceId)) {
    return { onClientBytes() { otelFirstByte(traceId); }, onClientEnd() {}, onClientAbort() {} };
  }
  const framer = createTimelineFrameObserver({
    format,
    onFrame: (payload) => record(traceId, { type: "sse_chunk", direction: "out", payload }, runtime),
  });
  return {
    onClientBytes(chunk, batch) { try { framer.push(chunk, batch); } catch {} },
    onClientEnd(batch) { try { framer.flush(batch); } catch {} },
    onClientAbort(batch) { try { framer.flush(batch); } catch {} },
  };
}
