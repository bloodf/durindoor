import { isString } from "@/shared/utils/typeChecks.js";
import { CONSOLE_LOG_CONFIG } from "@/shared/constants/config";

/** Reports confirmed transport state; an empty snapshot is valid only after a successful read. */
export function startConsoleLogTransport({
  onSnapshot,
  onEvent,
  onStatus = () => {},
  fetchImpl = globalThis.fetch,
  EventSourceImpl = globalThis.EventSource,
  setTimeoutImpl = globalThis.setTimeout,
  clearTimeoutImpl = globalThis.clearTimeout,
  pollIntervalMs = CONSOLE_LOG_CONFIG.pollIntervalMs,
  streamTimeoutMs = CONSOLE_LOG_CONFIG.streamTimeoutMs,
}) {
  let stopped = false;
  let polling = false;
  let source = null;
  let watchdog = null;
  let pollTimer = null;
  let etag = null;
  let revision = 0;
  const report = (state, error = "") => { if (!stopped) onStatus({ state, error }); };
  report("connecting");

  const clearWatchdog = () => {
    if (!watchdog) return;
    clearTimeoutImpl(watchdog);
    watchdog = null;
  };

  const fetchSnapshot = async () => {
    // A successful clear invalidates in-flight reads as well as the ETag.
    // A pre-clear snapshot must never put deleted lines back on screen.
    const request = revision;
    const headers = etag ? { "If-None-Match": etag } : undefined;
    const response = await fetchImpl("/api/translator/console-logs", {
      cache: "no-store",
      headers,
    });
    if (stopped || request !== revision) return;
    if (response.status === 304) { report(polling ? "polling" : "connecting"); return; }
    if (!response.ok) throw new Error(`HTTP ${response.status}`);

    const data = await response.json();
    if (stopped || request !== revision) return;
    if (!data?.success || !Array.isArray(data.logs)) throw new Error("Invalid console log snapshot");
    etag = response.headers?.get?.("etag") || null;
    onSnapshot(data.logs);
    report(polling ? "polling" : "connecting");
  };

  const poll = async () => {
    if (stopped || !polling) return;
    try {
      await fetchSnapshot();
    } catch (error) {
      report("unavailable", error?.message || "Console logs could not be refreshed");
    }
    if (!stopped && polling) {
      pollTimer = setTimeoutImpl(poll, pollIntervalMs);
    }
  };

  const switchToPolling = () => {
    if (stopped || polling) return Promise.resolve();
    polling = true;
    report("reconnecting");
    clearWatchdog();
    source?.close();
    source = null;
    return poll();
  };

  const startStream = () => {
    if (stopped) return;
    if (!EventSourceImpl) {
      switchToPolling();
      return;
    }

    try {
      source = new EventSourceImpl("/api/translator/console-logs/stream");
    } catch {
      void switchToPolling();
      return;
    }
    // Open only proves headers arrived. A buffering tunnel sends those and holds
    // the events, so only a first event disarms the watchdog (upstream #2554).
    source.onopen = () => {
      if (!polling && !stopped) report("connecting");
    };
    source.onmessage = (event) => {
      if (stopped || polling) return;
      try {
        const message = JSON.parse(event.data);
        const valid = message?.type === "clear"
          || (message?.type === "line" && isString(message.line))
          || (message?.type === "lines" && Array.isArray(message.lines))
          || (message?.type === "init" && Array.isArray(message.logs));
        if (!valid) throw new Error("Invalid console log event");
        clearWatchdog();
        etag = null;
        onEvent(message);
        report("streaming");
      } catch {
        // A malformed stream is no longer an authoritative view of the ring.
        // Reconcile through the same polling fallback as a transport failure.
        void switchToPolling();
      }
    };
    source.onerror = switchToPolling;
    watchdog = setTimeoutImpl(switchToPolling, streamTimeoutMs);
  };

  const ready = Promise.resolve(fetchSnapshot())
    .catch((error) => report("unavailable", error?.message || "Console logs could not be loaded"))
    .finally(startStream);

  return {
    ready,
    invalidate() {
      revision += 1;
      etag = null;
    },
    stop() {
      stopped = true;
      polling = false;
      clearWatchdog();
      if (pollTimer) clearTimeoutImpl(pollTimer);
      source?.close();
    },
  };
}
