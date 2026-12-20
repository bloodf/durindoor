"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { isRecord, isString } from "@/shared/utils/typeChecks.js";
import { formatUptime } from "@/shared/utils/usageFormat.js";
import Button from "@/shared/ui/components/Button.jsx";
import MotionIcon from "../motion/MotionIcon.jsx";
import api from "@/shared/utils/api.js";

const REFRESH_MS = 10000;
const missing = "—";
const display = (value) => isString(value) && value.trim() ? value : missing;
const num = (value, unit = "") => Number.isFinite(value) && value >= 0 ? `${value.toLocaleString()}${unit}` : missing;
const basename = (path) => isString(path) ? path.split(/[\\/]/).filter(Boolean).pop() || missing : missing;
// A missing or unparseable timestamp stays unknown; it is never replaced by a clock reading or a zero.
const instant = (value) => {
  if (!isString(value) || !value.trim()) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time) : null;
};

function measurements(data, error) {
  const { runtime, activity } = data;
  const today = activity.today || {};
  // Failed aggregation returns today: null and health: []. A valid empty day has zero totals.
  const usageUnavailable = activity.today === null;
  const providerCount = Array.isArray(data.health) && !(usageUnavailable && data.health.length === 0)
    ? num(data.health.length) : missing;
  const sqlite = runtime.dbEngine === "sqlite";
  const engine = sqlite ? "SQLite" : runtime.dbEngine === "postgres" ? "PostgreSQL" : missing;
  return [
    {
      icon: "dns", label: "Gateway", value: error ? "Snapshot unavailable" : "Online",
      tone: error ? "text-dd-warning" : "text-dd-success",
      rows: [
        ["Uptime", formatUptime(runtime.processUptimeSec)], ["Version", display(data.version)],
        ["Node", display(runtime.nodeVersion)], ["Memory", num(runtime.memoryRssMB, " MB")],
      ],
    },
    {
      icon: "speed", label: "Gateway latency", value: num(data.latencyMs, " ms"),
      rows: [
        ["Active requests", num(runtime.activeRequests)], ["Success (24h)", num(activity.successRate, "%")],
        ["Last error", display(runtime.errorProvider)],
      ],
    },
    {
      icon: "bar_chart", label: "Activity (24h)", value: num(today.requests, today.requests === 1 ? " request" : " requests"),
      warning: usageUnavailable ? "Usage data unavailable" : null,
      rows: [
        ["Prompt tokens", num(today.promptTokens)], ["Completion tokens", num(today.completionTokens)],
        ["Active providers", num(today.providers)], ["Models used", num(today.models)],
      ],
    },
    {
      icon: "storage", label: "Storage", value: engine,
      rows: [
        // Local files describe SQLite only. Old and remote snapshots cannot establish a local database path.
        ...(sqlite ? [["Size", display(runtime.dbSizeLabel)], ["File", basename(runtime.dbPath)]] : []),
        ["Data dir", basename(runtime.dataDir)], ["Providers recorded", providerCount],
      ],
    },
  ];
}

/** Used by both the direct page and dashboard tiles. It owns its layout even on a cold page load. */
export default function MonitoringWidget() {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [auto, setAuto] = useState(true);
  const [lastAt, setLastAt] = useState(null);
  const requests = useRef({ controller: null, manual: false });
  // The server snapshot time is read from the last accepted payload, never from this client clock.
  const measuredAt = instant(data?.generatedAt);

  const load = useCallback(async (manual = false) => {
    const state = requests.current;
    if (!manual && (document.hidden || state.manual)) return;
    state.controller?.abort();
    const controller = new AbortController();
    state.controller = controller;
    state.manual = manual;
    setLoading(true);
    try {
      // Never read a rejected response body. Successful reads, including 204/205, must carry valid JSON.
      const next = await api.get("/api/monitoring", {
        cache: "no-store", signal: controller.signal, defaultHeaders: false,
        skipErrorBody: true, strictSuccessJson: true, parseEmptyJson: true,
      });
      if (controller.signal.aborted) return;
      if (!isRecord(next?.runtime) || !isRecord(next?.activity) ||
        (next.activity.today != null && !isRecord(next.activity.today))) {
        throw new Error("Invalid monitoring snapshot");
      }
      setData(next);
      setError("");
      // Only an accepted snapshot moves the receipt time. A failed refresh keeps the previous one unchanged.
      setLastAt(new Date());
    } catch (failure) {
      if (controller.signal.aborted) return;
      setError(failure?.status !== undefined ? `HTTP ${failure.status}` : failure?.message || "Failed to load monitoring status");
    } finally {
      if (!controller.signal.aborted) {
        state.manual = false;
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    const state = requests.current;
    let timer;
    const stop = () => {
      clearInterval(timer);
      state.controller?.abort();
      state.manual = false;
    };
    const sync = () => {
      stop();
      if (!auto || document.hidden) {
        setLoading(false);
        return;
      }
      void load();
      timer = setInterval(load, REFRESH_MS);
    };
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => {
      document.removeEventListener("visibilitychange", sync);
      stop();
    };
  }, [auto, load]);

  return (
    <div className="@container/monitor min-w-0 space-y-3">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-1">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-dd-muted">
          {lastAt
            ? <time dateTime={lastAt.toISOString()}>Received {lastAt.toLocaleTimeString()}</time>
            : <span>Received Unknown</span>}
          <span aria-hidden="true" className="inline-block size-1 shrink-0 rounded-full bg-dd-subtle" />
          {measuredAt
            ? <time dateTime={measuredAt.toISOString()}>Measured {measuredAt.toLocaleTimeString()}</time>
            : <span>Measured Unknown</span>}
          {auto ? <span aria-hidden="true" className="hidden size-1 shrink-0 rounded-full bg-dd-subtle @[26rem]/monitor:inline-block" /> : null}
          {auto ? <span className="hidden @[26rem]/monitor:inline">Every 10 seconds</span> : null}
        </span>
        <div className="ms-auto flex flex-wrap items-center gap-1">
          <Button size="sm" aria-pressed={auto} variant="ghost" icon={auto ? "pause" : "play_arrow"}
            title={auto ? "Pause updates" : "Resume updates"} onClick={() => setAuto((value) => !value)}>
            {auto ? "Live" : "Paused"}
          </Button>
          <Button size="sm" variant="secondary" icon="refresh" loading={loading} onClick={() => load(true)}
            aria-label="Refresh monitoring" title="Refresh monitoring">
            Refresh<span className="hidden @[26rem]/monitor:inline"> monitoring</span>
          </Button>
        </div>
      </div>
      {error && (
        <div role="alert" className="rounded-dd bg-dd-danger/10 px-3 py-2 text-sm text-dd-danger [overflow-wrap:anywhere]">
          Failed to load monitoring status: {error}{data ? ". Last received measurements remain visible." : ". Refresh to try again."}
        </div>
      )}
      {loading && !data && <div className="rounded-dd bg-dd-surface-2 p-4 text-sm text-dd-muted" role="status">Loading monitoring status</div>}
      {/* Pausing cancels the first read, so there may be no measurements or alert to show. */}
      {!auto && !loading && !data && !error && (
        <p role="status" className="text-sm text-dd-muted">
          Monitoring paused. Select Paused to resume or Refresh for one reading.
        </p>
      )}
      {data && (
        <div className="grid min-w-0 gap-px overflow-hidden rounded-dd-lg border border-dd-border bg-dd-border-subtle @[26rem]/monitor:grid-cols-2 @[55rem]/monitor:grid-cols-4">
          {measurements(data, error).map(({ label, icon, value, tone, warning, rows }) => (
            <section key={label} className="min-w-0 bg-dd-surface p-3.5 [overflow-wrap:anywhere]">
              <h3 className="flex items-center gap-2 text-xs font-medium text-dd-muted">
                <MotionIcon name={icon} size={16} />{label}
              </h3>
              <p className={`mt-1 mb-3 text-lg font-semibold tracking-tight tabular-nums ${tone || "text-dd-text"}`}>{value}</p>
              {warning && <p role="status" className="mb-2 text-xs text-dd-warning">{warning}</p>}
              <dl className="flex flex-col gap-1.5 text-xs">
                {rows.map(([key, measurement]) => (
                  <div key={key} className="flex min-w-0 justify-between gap-3">
                    <dt className="text-dd-muted">{key}</dt>
                    <dd className="min-w-0 text-end font-medium tabular-nums text-dd-text">{measurement}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
