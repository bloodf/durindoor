import { statsEmitter, getUsageStats } from "@/lib/usageDb";
import { VALID_USAGE_STATS_PERIODS } from "@/lib/usagePeriods.js";
import { createStatsBroadcaster } from "@/lib/usage/statsBroadcaster.js";

export const dynamic = "force-dynamic";
// Bound aggregation work and listener counts per process. A missing credential
// shares one principal so anonymous callers cannot evade the per-key bound.
const MAX_PER_KEY = 4;
const MAX_TOTAL = 100;
const subscribers = new Map();
let total = 0;
// One computation per period, fanned out to every stream that asked for it.
const broadcaster = createStatsBroadcaster({ emitter: statsEmitter, compute: (period) => getUsageStats(period) });

/**
 * Streams full stats for the requested dashboard period (upstream #3388).
 * Invalid periods are rejected consistently with the REST stats endpoint.
 *
 * Lifecycle contract (#2758): releasing what a stream owns and ending the
 * response body are two separate steps.
 *   - `dispose()` releases the admission counters, the broadcaster
 *     subscription and the keepalive timer. It is idempotent, so every exit
 *     path may call it and the counters drop exactly once.
 *   - `terminate()` is the server-side termination: it disposes and then
 *     closes or errors the response controller, so a waiting reader stops
 *     waiting and EventSource can reconnect instead of hanging forever.
 * An aborted request or a downstream cancel only disposes, because the
 * consumer owns that body. An aggregation failure always terminates, because
 * nobody else would ever end the stream.
 */

export async function GET(request) {
  const { searchParams } = new URL(request.url);
  const period = searchParams.get("period") || "today";
  if (!VALID_USAGE_STATS_PERIODS.has(period)) {
    return Response.json({ error: "Invalid period" }, { status: 400 });
  }

  const principal = request.headers?.get("authorization") || request.headers?.get("x-api-key") || "anonymous";
  if (total >= MAX_TOTAL || (subscribers.get(principal) || 0) >= MAX_PER_KEY) {
    return Response.json({ error: "Too many usage streams" }, { status: 429 });
  }
  total++;
  subscribers.set(principal, (subscribers.get(principal) || 0) + 1);

  const encoder = new TextEncoder();
  const state = {
    disposed: false,
    finished: false,
    keepalive: null,
    unsubscribe: null,
    abortHandler: null,
    controller: null,
  };

  /** Release everything this stream owns. Idempotent: counters drop once. */
  const dispose = () => {
    if (state.disposed) return;
    state.disposed = true;
    total--;
    const remaining = subscribers.get(principal) - 1;
    if (remaining) subscribers.set(principal, remaining);
    else subscribers.delete(principal);
    state.unsubscribe?.();
    state.unsubscribe = null;
    if (state.keepalive) {
      clearInterval(state.keepalive);
      state.keepalive = null;
    }
    if (state.abortHandler) request.signal?.removeEventListener?.("abort", state.abortHandler);
  };

  /** Mark the response lifecycle as over. Only the first caller wins. */
  const finish = () => {
    if (state.finished) return false;
    state.finished = true;
    dispose();
    return true;
  };

  /** End the response body: error it when the aggregation broke, else close it. */
  const terminate = (error) => {
    if (!finish()) return;
    const controller = state.controller;
    state.controller = null;
    if (!controller) return;
    try {
      if (error) controller.error(error);
      else controller.close();
    } catch {
      // The consumer already cancelled this body.
    }
  };

  /** The consumer is gone (abort or downstream cancel): dispose, leave the body. */
  const abandon = () => {
    finish();
  };

  state.abortHandler = () => abandon();
  if (request.signal.aborted) abandon();
  else request.signal.addEventListener("abort", state.abortHandler, { once: true });

  const stream = new ReadableStream({
    async start(controller) {
      state.controller = controller;
      if (state.finished) {
        // The request was aborted before the body started.
        try {
          controller.close();
        } catch {
          // The body was already closed or cancelled.
        }
        return;
      }

      const push = (stats) => {
        if (state.disposed) return;
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(stats)}\n\n`));
        } catch {
          abandon();
        }
      };
      state.unsubscribe = broadcaster.subscribe(period, {
        onStats: push,
        onError: (error) => terminate(error),
      });

      try {
        const stats = await broadcaster.snapshot(period);
        push(stats);
      } catch (error) {
        console.warn(`[usage/stream] stats stream failed for period ${period}: ${error?.message || error}`);
        terminate(error);
      }
      if (state.disposed) return;

      state.keepalive = setInterval(() => {
        if (state.disposed) { clearInterval(state.keepalive); return; }
        try {
          controller.enqueue(encoder.encode(": ping\n\n"));
        } catch {
          abandon();
        }
      }, 25000);
    },

    cancel() {
      abandon();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
}
