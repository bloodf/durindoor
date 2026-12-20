"use client";

import { isString } from "@/shared/utils/typeChecks.js";
import api from "@/shared/utils/api";
import { requestSettings } from "@/store/settingsStore";

import { useEffect, useMemo, useRef, useState } from "react";

const NOW_TICK_MS = 5000;
const EMPTY_TRACES = [];

function visibleTraces(snapshot, request) {
  return snapshot?.request?.filterQuery === request?.filterQuery
    && snapshot?.request?.windowMs === request?.windowMs
    ? snapshot?.traces ?? EMPTY_TRACES : EMPTY_TRACES;
}

export function upsertTraces(existing, incoming, minStartMs = null) {
  const byId = new Map();
  for (const trace of existing || []) if (trace?.id != null) byId.set(trace.id, trace);
  for (const trace of incoming || []) {
    if (trace?.id != null) byId.set(trace.id, { ...byId.get(trace.id), ...trace });
  }
  return [...byId.values()]
    .filter((trace) => minStartMs == null || Date.parse(trace.started_at) >= minStartMs)
    .sort((a, b) => Date.parse(b.started_at) - Date.parse(a.started_at));
}

export function matchesTraceFilters(trace, query) {
  const fields = { provider: "provider", model: "model", connectionId: "connection_id", apiKeyId: "api_key_id", status: "status", endpoint: "endpoint" };
  for (const [key, field] of Object.entries(fields)) {
    const value = query.get(key);
    if (value && trace[field] !== value) return false;
  }
  return !query.get("q") || String(trace.id).includes(query.get("q"));
}

/** Timeline JSON GET: bare request, non-OK body left unread, and every 2xx body
 * (204/205 included) must parse. HTTP failures carry `status`; network, parse
 * and abort errors do not.
 */
function getTimelineJson(url, options) {
  return api.get(url, { ...options, defaultHeaders: false, skipErrorBody: true, strictSuccessJson: true, parseEmptyJson: true });
}

/** Load the newest 100, then reconcile every notified ID authoritatively.
 * A serialized queue retains notifications during initial loading and refreshes;
 * no list limit can hide a retained trace's completion or filter transition.
 */
export function useWindowedTraces({ enabled, filterQuery, windowMs, live, retry = 0 }) {
  // Retain the same window on refresh, but never paint a new filter with
  // rows or errors from the previous request while the next read starts.
  const request = useMemo(() => enabled ? { filterQuery, windowMs, retry } : null, [enabled, filterQuery, windowMs, retry]);
  const [snapshot, setSnapshot] = useState(null);
  const [capture, setCapture] = useState(null);
  const traces = visibleTraces(snapshot, request);
  const loading = enabled && snapshot?.request !== request;
  const error = loading ? "" : snapshot?.error || "";
  const captureOn = capture?.request === request ? capture.enabled : null;
  const captureError = capture?.request === request ? capture.error : "";
  const [nowMs, setNowMs] = useState(() => Date.now());
  const notifyRef = useRef(null);
  const tracesRef = useRef(traces);
  useEffect(() => { tracesRef.current = traces; }, [traces]);
  const previousLive = useRef(live);
  const liveRefresh = useMemo(() => ({
    schedule(event) {
      // Ignore heartbeat and malformed frames. A bad notification must not
      // terminate delivery of subsequent trace completions.
      let item;
      try { item = JSON.parse(event.data); } catch { return; }
      const id = item?.id || item?.traceId;
      if (isString(id) && id) notifyRef.current?.schedule(id);
    },
    resume() { notifyRef.current?.resume(); },
    cancel() { notifyRef.current?.cancel(); },
  }), []);

  useEffect(() => {
    if (!request) return undefined;
    const { filterQuery, windowMs } = request;
    const controller = new AbortController();
    const options = { cache: "no-store", signal: controller.signal };
    const pending = new Set();
    const filters = new URLSearchParams(filterQuery);
    let busy = true;
    let timer;
    let resyncWindow = false;
    const fail = (error) => {
      if (!controller.signal.aborted) {
        setSnapshot((previous) => ({ request, traces: visibleTraces(previous, request), error }));
      }
    };
    async function readWindow(now) {
      const params = new URLSearchParams(filters);
      params.set("startDate", new Date(now - windowMs).toISOString());
      params.set("endDate", new Date(now).toISOString());
      params.set("page", "1");
      params.set("pageSize", "100");
      try {
        return (await getTimelineJson(`/api/timeline?${params}`, options)).traces || [];
      } catch (err) {
        if (err?.status !== undefined) throw new Error("Failed to load timeline");
        throw err;
      }
    }
    // A 404 means the trace is gone; any other HTTP failure keeps the rows.
    async function readMeta(id) {
      try {
        const trace = (await getTimelineJson(`/api/timeline/${encodeURIComponent(id)}/meta`, options)).trace;
        if (trace?.id !== id || !Number.isFinite(Date.parse(trace.started_at))) throw new Error("Incomplete trace update");
        return { id, trace };
      } catch (err) {
        if (err?.status === 404) return { id, trace: null };
        if (err?.status !== undefined) throw new Error("Failed to load trace update");
        throw err;
      }
    }
    const schedule = () => {
      if (!busy && (pending.size || resyncWindow) && !controller.signal.aborted && !timer) {
        timer = setTimeout(drain, 500);
      }
    };
    async function drain() {
      timer = null;
      if (busy || controller.signal.aborted) return;
      busy = true;
      const ids = [...pending];
      pending.clear();
      const reloadWindow = resyncWindow;
      resyncWindow = false;
      try {
        const [windowRows, updates] = await Promise.all([
          reloadWindow ? readWindow(Date.now()) : [],
          Promise.all(ids.map(readMeta)),
        ]);
        if (controller.signal.aborted) return;
        const now = Date.now();
        setNowMs(now);
        const replaced = new Set(ids);
        const incoming = [
          ...windowRows.filter((trace) => !replaced.has(trace.id)),
          ...updates.map((update) => update.trace).filter(Boolean),
        ].filter((trace) => matchesTraceFilters(trace, filters));
        setSnapshot((previous) => {
          const keep = visibleTraces(previous, request).filter((trace) => !replaced.has(trace.id));
          return { request, traces: upsertTraces(keep, incoming, now - windowMs) };
        });
      } catch (err) {
        fail(err?.message || "Failed to load trace update");
      } finally {
        busy = false;
        schedule();
      }
    }
    notifyRef.current = {
      schedule(id) { pending.add(id); schedule(); },
      resume() {
        resyncWindow = true;
        const cutoff = Date.now() - windowMs;
        for (const trace of tracesRef.current) {
          if (Date.parse(trace.started_at) >= cutoff) pending.add(trace.id);
        }
        schedule();
      },
      cancel() { clearTimeout(timer); timer = null; pending.clear(); resyncWindow = false; },
    };
    (async () => {
      try {
        const now = Date.now();
        const rows = await readWindow(now);
        if (controller.signal.aborted) return;
        const resolvedNow = Date.now();
        setNowMs(resolvedNow);
        const traces = upsertTraces([], rows, resolvedNow - windowMs).filter((trace) => matchesTraceFilters(trace, filters));
        setSnapshot({ request, traces });
      } catch (err) {
        fail(err?.message || "Failed to load timeline");
      } finally {
        busy = false;
        schedule();
      }
    })();
    requestSettings(options).then(async (response) => {
      if (!response.ok) throw new Error("Failed to load timeline settings");
      const body = await response.json();
      if (!controller.signal.aborted) setCapture({ request, enabled: body.enableProxyTimeline === true });
    }).catch((err) => {
      if (!controller.signal.aborted) {
        setCapture({ request, enabled: null, error: err?.message || "Failed to load timeline settings" });
      }
    });
    return () => {
      notifyRef.current = null;
      controller.abort();
      clearTimeout(timer);
    };
  }, [request]);

  useEffect(() => {
    const resuming = !previousLive.current && live;
    previousLive.current = live;
    if (!enabled || !live) return undefined;
    const tick = () => {
      const now = Date.now();
      setNowMs(now);
      setSnapshot((previous) => previous && ({ ...previous, traces: upsertTraces(previous.traces, [], now - windowMs) }));
    };
    tick();
    if (resuming) notifyRef.current?.resume();
    const timer = setInterval(tick, NOW_TICK_MS);
    return () => clearInterval(timer);
  }, [enabled, live, windowMs]);

  return { traces, loading, error: error || captureError || "", captureOn, nowMs, windowStart: nowMs - windowMs, liveRefresh };
}
