"use client";

import { useState, useEffect, useCallback, useMemo, useRef, useId } from "react";
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import PropTypes from "prop-types";
import { Card, CardContent, CardHeader } from "@/shared/ui/components/Card.jsx";
import Select from "@/shared/ui/components/Select.jsx";
import MotionIcon from "../motion/MotionIcon.jsx";
import Button from "@/shared/ui/components/Button.jsx";
import DataTable from "@/shared/ui/components/DataTable.jsx";
import SegmentedControl from "@/shared/ui/components/SegmentedControl.jsx";
import StatCard from "@/shared/ui/components/StatCard.jsx";
import Pagination from "@/shared/ui/components/Pagination.jsx";
import { Badge } from "@/shared/ui/components/Badge.jsx";
import { StatusDot } from "@/shared/ui/components/StatusDot.jsx";
import { usePagination } from "@/shared/hooks/usePagination";
import { formatPxpipeEvent, fmtTokens, PXPIPE_REASON_LABELS as REASON_LABELS } from "@/app/(dashboard)/dashboard/pxpipe/formatPxpipeEvent.js";
import { getPxpipeStatusView, fetchPxpipeStatus } from "@/app/(dashboard)/dashboard/pxpipe/pxpipeStatus.js";
import api from "@/shared/utils/api";

const ROW_OPTIONS = [10, 25, 50, 100, "all"];

const WINDOW_TABS = [
  { value: "today", label: "Today" },
  { value: "yesterday", label: "Yesterday" },
  { value: "last7d", label: "7 days" },
  { value: "last30d", label: "30 days" },
  { value: "all", label: "All time" },
];

const fmtUptime = (ms) => {
  if (!ms || ms <= 0) return "—";
  const minutes = Math.floor(ms / 60000);
  const hours = Math.floor(minutes / 60);
  return hours > 0 ? `${hours}h${String(minutes % 60).padStart(2, "0")}m` : `${minutes}m`;
};

function statusDotTone(status, health) {
  const view = getPxpipeStatusView(status, health);
  if (view.error) return "warning";
  if (health?.healthy) return "success";
  if (status?.installed) return "warning";
  return "neutral";
}

function statusToneToken(status, health) {
  const tone = statusDotTone(status, health);
  if (tone === "success") return "success";
  if (tone === "warning") return "warning";
  return "default";
}

function eventTone(event) {
  if (event.applied) return "success";
  return event.reason === "transform_error" || event.reason === "timeout" ? "danger" : "warning";
}

function eventKey(event) {
  return [
    event?.id,
    event?.ts,
    event?.provider,
    event?.model,
    event?.applied,
    event?.reason,
    event?.tokensBeforeEst,
    event?.tokensAfterEst,
    event?.tokensSavedEst,
    event?.durationMs,
  ].map((value) => String(value ?? "")).join("|");
}

function SummaryCard({ label, value, sub, tone = "default", icon }) {
  return <StatCard icon={icon} label={label} value={value} hint={sub} tone={tone} />;
}

SummaryCard.propTypes = {
  label: PropTypes.string.isRequired,
  value: PropTypes.node,
  sub: PropTypes.node,
  tone: PropTypes.oneOf(["default", "accent", "success", "warning", "danger"]),
  icon: PropTypes.string,
};

/**
 * Best-effort JSON read for a single PXPIPE resource.
 *
 * The widget contract is unchanged by the shared client: a failed read yields
 * no record, so that resource keeps its fixed "could not be refreshed" label
 * while the other resources still render, and a successful read must carry a
 * truthy payload to be accepted. Cancellation is not a read failure — an
 * AbortError is re-thrown so the caller's epoch fence drops the cancelled
 * batch instead of reporting a false outage.
 *
 * @param {() => Promise<unknown>} request The shared-client read to run.
 * @param {AbortSignal} signal Signal of the batch this read belongs to.
 * @returns {Promise<unknown>} The parsed payload, or null when the read failed.
 */
async function readBestEffort(request, signal) {
  try {
    return await request();
  } catch (error) {
    if (signal?.aborted || error?.name === "AbortError") throw error;
    return null;
  }
}

export default function PxpipeWidgets({ renderSections, enabled = true }) {
  const [status, setStatus] = useState(null);
  const [health, setHealth] = useState(null);
  const [stats, setStats] = useState(null);
  const [logs, setLogs] = useState(null);
  const [windowId, setWindowId] = useState("last7d");
  const [loading, setLoading] = useState(true);
  const [resourceState, setResourceState] = useState({});
  const chartId = useId();
  const requestRef = useRef(0);
  const abortRef = useRef(null);

  const refresh = useCallback(async () => {
    if (!enabled) return;
    const epoch = ++requestRef.current;
    abortRef.current?.abort();
    const abort = new AbortController();
    abortRef.current = abort;
    setLoading(true);
    const [statusResult, statsResult, logsResult, healthResult] = await Promise.allSettled([
      // Left raw on purpose: the neighbouring pxpipeStatus module owns this
      // request and renders a parsed non-OK body as the status error.
      fetchPxpipeStatus(),
      // Status-first reads: a failed response is rejected on its status alone,
      // so the error body is never consumed.
      readBestEffort(
        () => api.get("/api/pxpipe/stats", { signal: abort.signal, defaultHeaders: false, skipErrorBody: true }),
        abort.signal,
      ),
      readBestEffort(
        () => api.get("/api/pxpipe/logs?limit=50", { signal: abort.signal, defaultHeaders: false, skipErrorBody: true }),
        abort.signal,
      ),
      // Status-first probe: a non-OK answer is decided by its status alone and
      // its body is never read, so a 503 whose body never settles cannot stall
      // the whole allSettled refresh. `defaultHeaders: false` keeps the probe
      // bodyless and header-free, `strictSuccessJson` parses an OK payload
      // strictly and `parseEmptyJson` extends that strict parse to 204/205
      // answers, so a malformed body fails the read exactly like the original
      // `response.ok ? response.json() : null` probe did.
      readBestEffort(
        () => api.post("/api/pxpipe/health", undefined, {
          defaultHeaders: false,
          skipErrorBody: true,
          strictSuccessJson: true,
          parseEmptyJson: true,
          signal: abort.signal,
        }),
        abort.signal,
      ),
    ]);
    if (abort.signal.aborted || epoch !== requestRef.current) return;
    const nextStates = {};
    for (const [key, result, setter] of [["status", statusResult, setStatus], ["stats", statsResult, setStats], ["logs", logsResult, setLogs], ["health", healthResult, setHealth]]) {
      const accepted = result.status === "fulfilled" && result.value;
      if (accepted) setter(result.value);
      nextStates[key] = { error: accepted ? "" : `PXPIPE ${key === "logs" ? "events" : key} could not be refreshed.`, at: accepted ? new Date().toISOString() : null };
    }
    setResourceState((previous) => Object.fromEntries(Object.entries(nextStates).map(([key, state]) => [key, { ...state, at: state.at || previous[key]?.at || null }])));

    setLoading(false);
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return undefined;
    refresh();
    return () => { requestRef.current++; abortRef.current?.abort(); };
  }, [refresh, enabled]);

  const recent = stats?.recent || [];
  const events = logs?.events || [];
  const history = usePagination({ items: recent, pageSize: 25, resetKey: windowId });
  const eventLog = usePagination({ items: events, pageSize: 25 });
  const windowStats = stats?.windows?.[windowId];
  const statusView = getPxpipeStatusView(status || { loading }, health);
  const dotTone = statusDotTone(status, health);

  const historyColumns = useMemo(() => [
    { key: "time", label: "Time", render: (event) => event.ts ? new Date(event.ts).toLocaleString() : "—" },
    { key: "model", label: "Model", mono: true, render: (event) => event.provider ? `${event.provider}/${event.model}` : event.model || "—" },
    { key: "original", label: "Original", align: "right", mono: true, render: (event) => event.applied ? fmtTokens(event.tokensBeforeEst) : "—" },
    { key: "compressed", label: "Compressed", align: "right", mono: true, render: (event) => event.applied ? fmtTokens(event.tokensAfterEst) : "—" },
    { key: "saved", label: "Saved", align: "right", mono: true, render: (event) => event.applied ? <span className="text-dd-success">{fmtTokens(event.tokensSavedEst)}</span> : "—" },
    { key: "percentage", label: "%", align: "right", mono: true, render: (event) => event.applied ? `${event.savedPct}%` : "—" },
    { key: "duration", label: "Duration", align: "right", mono: true, render: (event) => event.durationMs != null ? `${event.durationMs}ms` : "—" },
    { key: "status", label: "Status", render: (event) => <Badge tone={eventTone(event)} size="sm" title={event.detail || ""}>{event.applied ? "Compressed" : REASON_LABELS[event.reason] || event.reason || "Skipped"}</Badge> },
  ], []);

  const sections = {
    "pxpipe-status": (<div><section aria-label="PXPIPE status summary" className="v5-pxpipe-summary grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <SummaryCard
          icon="monitor_heart"
          label="Status"
          value={<StatusDot tone={dotTone} pulse={statusView.label === "Running" || statusView.label === "Healthy"} label={statusView.label} />}
          tone={statusToneToken(status, health)}
          sub={statusView.error || (status?.enabled ? "Enabled in pipeline" : "Disabled in pipeline")}
        />
        <SummaryCard icon="sell" label="Version" value={status?.version ? `v${status.version}` : "—"} sub="pxpipe-proxy" />
        <SummaryCard icon="schedule" label="Uptime" value={fmtUptime(status?.uptimeMs)} sub="module loaded" />
        <SummaryCard icon="receipt_long" label="Requests" value={windowStats ? windowStats.requests.toLocaleString() : "—"} />
        <SummaryCard icon="compress" label="Compressed" value={windowStats ? windowStats.compressed.toLocaleString() : "—"} tone="success" />
        <SummaryCard icon="skip_next" label="Bypassed" value={windowStats ? windowStats.bypassed.toLocaleString() : "—"} />
      </section></div>),
    "pxpipe-savings": (<Card padding={false}>
        <CardHeader

          subtitle="PXPIPE estimates body size before and after imaging."
          actions={<SegmentedControl options={WINDOW_TABS} value={windowId} onChange={setWindowId} size="sm" aria-label="Savings time window" />}
        />
        <CardContent>
          <div className="grid grid-cols-2 gap-4 text-center sm:grid-cols-4">
            <div>
              <p className="text-xs text-dd-muted">Original tokens</p>
              <p className="dd-tnum text-lg font-semibold text-dd-text">{windowStats ? fmtTokens(windowStats.tokensBeforeEst) : "—"}</p>
            </div>
            <div>
              <p className="text-xs text-dd-muted">After PXPIPE</p>
              <p className="dd-tnum text-lg font-semibold text-dd-text">{windowStats ? fmtTokens(windowStats.tokensAfterEst) : "—"}</p>
            </div>
            <div>
              <p className="text-xs text-dd-muted">Saved</p>
              <p className="dd-tnum text-lg font-semibold text-dd-success">{windowStats ? fmtTokens(windowStats.tokensSavedEst) : "—"}</p>
            </div>
            <div>
              <p className="text-xs text-dd-muted">Reduction</p>
              <p className="dd-tnum text-lg font-semibold text-dd-success">{windowStats ? `${windowStats.savedPct}%` : "—"}</p>
            </div>
          </div>
          <p className="mt-3 text-xs text-dd-muted">
            Estimates come from body size before and after imaging. Billed Usage-page values remain ground truth. Images generated: {windowStats ? windowStats.imagesGenerated.toLocaleString() : "—"} · Average compression time: {windowStats ? `${windowStats.avgCompressionMs}ms` : "—"} · Errors: {windowStats ? windowStats.errors : "—"}
          </p>
        </CardContent>
      </Card>),
    "pxpipe-trend": (<Card padding={false} className="min-w-0">
        <CardHeader  subtitle="Daily estimated savings from PXPIPE." />
        <CardContent>
          {stats?.timeline?.some((point) => point.tokensSavedEst > 0) ? (
            <>
              <div className="h-56" role="img" aria-label="Area chart of PXPIPE tokens saved over the last 30 days">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={stats.timeline} margin={{ top: 8, right: 8, left: 4, bottom: 0 }}>
                    <rect width="100%" height="100%" fill="var(--dd-surface)" />
                    <defs>
                      <linearGradient id={chartId} x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="var(--dd-accent)" stopOpacity={0.14} />
                        <stop offset="100%" stopColor="var(--dd-accent)" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid stroke="var(--dd-border-subtle)" strokeDasharray="3 3" vertical={false} />
                    <Area type="monotone" dataKey="tokensSavedEst" stroke="var(--dd-accent)" strokeWidth={2} fill={`url(#${chartId})`} activeDot={{ fill: "var(--dd-accent)", stroke: "var(--dd-surface)", strokeWidth: 2 }} />
                    <XAxis dataKey="date" axisLine={false} tickLine={false} tick={{ fill: "var(--dd-text-subtle)", fontSize: 11 }} tickMargin={10} tickFormatter={(date) => date.slice(5)} />
                    <YAxis axisLine={false} tickLine={false} tick={{ fill: "var(--dd-text-subtle)", fontSize: 11 }} tickFormatter={fmtTokens} width={52} />
                    <Tooltip
                      cursor={{ stroke: "var(--dd-border)" }}
                      contentStyle={{ background: "var(--dd-surface-3)", border: "1px solid var(--dd-border)", borderRadius: "var(--dd-radius)", color: "var(--dd-text)", fontSize: 12 }}
                      formatter={(value) => [value == null ? "No PXPIPE activity" : `${fmtTokens(value)} tokens`, "Tokens saved"]}
                      labelFormatter={(date) => date}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
              <p className="sr-only">Tokens saved per day: {stats.timeline.map((point) => `${point.date}: ${fmtTokens(point.tokensSavedEst)} tokens`).join("; ")}</p>
            </>
          ) : (
            <div className="flex min-h-32 items-center justify-center text-center text-[13px] text-dd-muted">
              No estimated savings recorded in this period.
            </div>
          )}
        </CardContent>
      </Card>),
    "pxpipe-history": (<section aria-labelledby="pxpipe-history-title" className="space-y-3">
        <div>
          <h3 id="pxpipe-history-title" className="sr-only">History</h3>
          <p className="text-[13px] text-dd-muted">Recent PXPIPE compression decisions.</p>
        </div>
        <DataTable
          columns={historyColumns}
          rows={history.pageItems}
          keyFn={eventKey}
          density="compact"
          loading={loading}
          caption="PXPIPE compression history"
          emptyState={{ icon: "history", title: "No PXPIPE activity yet", message: "Compression decisions appear here after requests pass through the pipeline." }}
          pagination={{
            page: history.page,
            pageCount: history.totalPages,
            total: history.totalItems,
            rowsPerPage: history.pageSize,
            rowsPerPageOptions: ROW_OPTIONS,
            onPage: history.setPage,
            onRowsPerPageChange: history.setPageSize,
            rowsLabel: `Showing ${history.pageItems.length} of ${history.totalItems.toLocaleString()} compression events`,
          }}
        />
      </section>),
    "pxpipe-events": (<Card padding={false} id="logs">
        <CardHeader  subtitle="Raw events emitted by PXPIPE." />
        <CardContent>
          {events.length ? (
            <>
              <pre tabIndex={0} aria-label="PXPIPE raw event log" className="max-h-64 overflow-auto rounded-dd bg-dd-surface-2 p-3 font-mono text-xs text-dd-text whitespace-pre-wrap" role="region">
                {eventLog.pageItems.map(formatPxpipeEvent).join("\n")}
              </pre>
              {eventLog.totalPages > 1 ? (
                <div className="mt-3">
                  <Pagination
                    page={eventLog.page}
                    pageCount={eventLog.totalPages}
                    total={eventLog.totalItems}
                    rowsPerPage={eventLog.pageSize}
                    rowsPerPageOptions={ROW_OPTIONS}
                    onPage={eventLog.setPage}
                    onRowsPerPageChange={eventLog.setPageSize}
                    rowsLabel={`Showing ${eventLog.pageItems.length} of ${eventLog.totalItems.toLocaleString()} transform events`}
                  />
                </div>
              ) : null}
            </>
          ) : (
            <div className="flex min-h-28 items-center justify-center text-[13px] text-dd-muted">No transform events yet.</div>
          )}
        </CardContent>
      </Card>)
  };
  const controlLabels = {
    "pxpipe-status": ["status", null],
    "pxpipe-savings": ["savings", WINDOW_TABS.find((window) => window.value === windowId)?.label],
    "pxpipe-trend": ["daily estimates", "Last 30 days"],
    "pxpipe-history": ["history", "Recent decisions"],
    "pxpipe-events": ["events", "Recent transform events"],
  };
  // Feedback follows the resource consumed by each widget, never an unrelated global source.
  const resources = { status, stats, logs, health };
  const sourceKeys = { "pxpipe-status": ["status", "health", "stats"], "pxpipe-savings": ["stats"], "pxpipe-trend": ["stats"], "pxpipe-history": ["stats"], "pxpipe-events": ["logs"] };
  const independentSections = Object.fromEntries(Object.entries(sections).map(([id, content]) => {
    const [label, windowLabel] = controlLabels[id];
    const keys = sourceKeys[id];
    const primary = id === "pxpipe-status" ? "status" : id === "pxpipe-events" ? "logs" : "stats";
    const missing = !resources[primary];
    const errors = keys.filter((key) => resourceState[key]?.error);
    const sourceError = errors.length > 0;
    const pending = missing && loading;
    return [id, <div key={id}><div className="v5-dashboard-inline-actions">{id === "pxpipe-status" ? <div className="v5-pxpipe-window-picker"><Select aria-label="PXPIPE status window" options={WINDOW_TABS} value={windowId} onChange={setWindowId} size="sm" /></div> : <span className="v5-dashboard-description">{windowLabel}</span>}<Button size="sm" variant="ghost" aria-label={`Refresh PXPIPE ${label}`} loading={loading} onClick={refresh}><MotionIcon name="refresh" />Refresh</Button></div>{sourceError ? <div className="v5-dashboard-error" role="alert"><p>{errors.map((key) => resourceState[key].error).join(" ")}{!missing ? ` Last received records remain visible. Updated ${keys.map((key) => resourceState[key]?.at).filter(Boolean).sort()[0] || "previously"}; retained measurements may be stale.` : " No measurement received."}</p><Button size="sm" variant="secondary" icon="refresh" onClick={refresh} disabled={loading}>Retry PXPIPE {label}</Button></div> : null}{pending ? <div className="v5-dashboard-skeleton" role="status" aria-busy="true">Loading PXPIPE {label}</div> : missing && sourceError ? <p role="status">PXPIPE {label} unavailable.</p> : content}</div>];
  }));
  return <div className="v5-dashboard-resource">{renderSections ? renderSections(independentSections) : enabled ? <div className="v5-dashboard-sections">{Object.entries(independentSections).map(([id, content]) => <section key={id}>{content}</section>)}</div> : null}</div>;
}
