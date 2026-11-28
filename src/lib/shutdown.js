// Adapted from decolua/9router #3179, src/lib/shutdown.js (MIT).
// Explicit exits only: existing MITM/signal owners retain their listeners.
const state = globalThis[Symbol.for("durindoor.shutdown")] ??= {
  flushers: new Map(),
  flushPromise: null,
  exitPromise: null,
};

/** Register a trusted callback. Lower priorities settle before higher priorities.
 * @param {() => (void|Promise<void>)} flush
 */
export function registerShutdownFlusher(flush, priority = 0) {
  state.flushers.set(flush, Number.isFinite(priority) ? priority : 0);
  return () => state.flushers.delete(flush);
}

/** One shutdown pass; failures never prevent another registered flusher running. */
export function runShutdownFlushers() {
  if (state.flushPromise) return state.flushPromise;
  // Defer invocation until the promise is stored, including for reentrant calls.
  state.flushPromise = Promise.resolve().then(async () => {
    const groups = new Map();
    for (const [flush, priority] of state.flushers) {
      if (!groups.has(priority)) groups.set(priority, []);
      groups.get(priority).push(flush);
    }
    for (const priority of [...groups.keys()].sort((a, b) => a - b)) {
      const results = await Promise.allSettled(groups.get(priority).map((flush) => Promise.resolve().then(flush)));
      for (const result of results) {
        // Callback error messages can contain credentials or payloads.
        if (result.status === "rejected") console.error("[Shutdown] flusher failed");
      }
    }
  });
  return state.flushPromise;
}

/** Concurrent requests converge on one exit, using the first requested code. */
export function shutdownProcess(exitCode = 0) {
  state.exitPromise ??= runShutdownFlushers().then(() => { process.exit(exitCode); });
  return state.exitPromise;
}
