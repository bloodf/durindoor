/** Pause hidden tabs and spread load with jitter. A read that finishes after
 * stop() or a visibility change cannot restart a cancelled polling cycle. */
export function createVisiblePoller({ callback, intervalMs, jitter = 0.1, documentRef = document, random = Math.random }) {
  let timer;
  let running = false;
  let pending = false;
  const schedule = () => {
    clearTimeout(timer);
    if (!running || pending || documentRef.hidden) return;
    const delay = Math.round(intervalMs * (1 + (random() * 2 - 1) * jitter));
    timer = setTimeout(tick, delay);
  };
  async function tick() {
    if (!running || pending || documentRef.hidden) return;
    pending = true;
    try {
      await callback();
    } catch {
      // The caller owns error feedback. Timers and visibility events have no
      // promise consumer, so a failed read should just retry on the next tick.
    } finally {
      pending = false;
      schedule();
    }
  }
  const onVisibility = () => {
    clearTimeout(timer);
    if (!documentRef.hidden) void tick();
  };
  return {
    start() {
      if (running) return;
      running = true;
      documentRef.addEventListener("visibilitychange", onVisibility);
      schedule();
    },
    stop() {
      running = false;
      clearTimeout(timer);
      documentRef.removeEventListener("visibilitychange", onVisibility);
    },
  };
}
