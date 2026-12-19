"use client";

import { isString } from "@/shared/utils/typeChecks.js";
import { useState, useEffect, useMemo } from "react";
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
import Button from "@/shared/ui/components/Button.jsx";
import Disclosure from "@/shared/ui/components/Disclosure.jsx";
import DataTable from "@/shared/ui/components/DataTable.jsx";
import PageHeader from "@/shared/ui/components/PageHeader.jsx";
import SummaryPeriod from "../SummaryPeriod.jsx";
import StatCard, { StatGroup } from "@/shared/ui/components/StatCard.jsx";
import Pagination from "@/shared/ui/components/Pagination.jsx";
import { Badge } from "@/shared/ui/components/Badge.jsx";
import { StatusDot } from "@/shared/ui/components/StatusDot.jsx";
import { usePagination } from "@/shared/hooks/usePagination";
import api from "@/shared/utils/api";
import { formatPxpipeEvent, fmtTokens, PXPIPE_REASON_LABELS as REASON_LABELS } from "./formatPxpipeEvent.js";
import { getPxpipeStatusView, fetchPxpipeStatus, formatPxpipeUptime } from "./pxpipeStatus.js";

const ROW_OPTIONS = [10, 25, 50, 100, "all"];
const REFRESH_TIMEOUT_MS = 15_000;


const count = (value) => Number.isFinite(value) ? value.toLocaleString() : "—";
const tokens = (value) => Number.isFinite(value) ? fmtTokens(value) : "—";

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
 * Best-effort panel read.
 *
 * The raw reads this replaced (`fetch(...).then(r => (r.ok ? r.json() : null)).catch(() => null)`)
 * resolved to `null` for every failure mode: a network error, a non-OK status and
 * an unparsable body all left the panel empty instead of raising. The shared client
 * rejects on HTTP errors, so the rejection is absorbed here to keep that contract.
 * `AbortError` is not a panel failure and keeps propagating, so an aborted read is
 * never turned into an empty successful result.
 */
async function readPanel(request) {
  try {
    return await request();
  } catch (error) {
    if (error?.name === "AbortError") throw error;
    return null;
  }
}

export default function PxpipeClient({ embedded = false }) {
  const [status, setStatus] = useState(null);
  const [health, setHealth] = useState(null);
  const [stats, setStats] = useState(null);
  const [logs, setLogs] = useState(null);
  const [windowId, setWindowId] = useState("last7d");
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const [openLogs, setOpenLogs] = useState(false);

  // Preserve direct links to the transform log even when the panel starts closed.
  useEffect(() => {
    const syncFragment = () => setOpenLogs(window.location.hash === "#logs");
    syncFragment();
    window.addEventListener("hashchange", syncFragment);
    return () => window.removeEventListener("hashchange", syncFragment);
  }, []);

  function refresh() {
    setLoading(true);
    setRevision((current) => current + 1);
  }

  useEffect(() => {
    // Some panel reads must remain bare requests. Discard their results if
    // the dashboard has since moved to another refresh or been unmounted.
    let current = true;
    // Bound only the UI wait. A timed-out read keeps its previous data and
    // loses the race permanently, without changing or retrying the request.
    let timer;
    const deadline = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error("PXPIPE refresh timed out")), REFRESH_TIMEOUT_MS);
    });
    const reads = [
      // Residual raw read: the status payload contract (the `Cache-Control: no-store`
      // probe and the `error`/`loading` shape) belongs to the neighboring
      // `pxpipeStatus.js` module, so this call keeps its own transport.
      fetchPxpipeStatus(),
      // Status-first reads: a non-OK answer is decided by its status alone and its
      // body is never read, keeping the original `response.ok ? response.json() : null`
      // contract. `defaultHeaders: false` keeps both reads a bare single-argument fetch.
      readPanel(() => api.get("/api/pxpipe/stats", { defaultHeaders: false, skipErrorBody: true })),
      readPanel(() => api.get("/api/pxpipe/logs?limit=50", { defaultHeaders: false, skipErrorBody: true })),
      // Status-first probe: a non-OK answer is decided by its status alone and
      // its body is never read, so a 503 whose body never settles cannot stall
      // the allSettled refresh. `defaultHeaders: false` keeps the probe a
      // bodyless, header-free POST, and `strictSuccessJson` with
      // `parseEmptyJson` parses the OK body strictly, so a malformed or empty
      // payload resolves the same empty panel through `readPanel`'s catch.
      readPanel(() => api.post("/api/pxpipe/health", undefined, {
        defaultHeaders: false,
        skipErrorBody: true,
        strictSuccessJson: true,
        parseEmptyJson: true,
      })),
    ];
    Promise.allSettled(reads.map((read) => Promise.race([read, deadline]))).then(([
      statusResult, statsResult, logsResult, healthResult,
    ]) => {
      if (!current) return;
      clearTimeout(timer);
      if (statusResult.status === "fulfilled" && statusResult.value) setStatus(statusResult.value);
      if (statsResult.status === "fulfilled") setStats(statsResult.value || null);
      if (logsResult.status === "fulfilled") setLogs(logsResult.value || null);
      if (healthResult.status === "fulfilled") setHealth(healthResult.value || null);
      setLoading(false);
    });
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [revision]);

  const recent = Array.isArray(stats?.recent) ? stats.recent.filter(Boolean) : [];
  const events = Array.isArray(logs?.events) ? logs.events.filter(Boolean) : [];
  const timeline = Array.isArray(stats?.timeline) ? stats.timeline.filter((point) => isString(point?.date)) : [];
  const history = usePagination({ items: recent, pageSize: 25 });
  const eventLog = usePagination({ items: events, pageSize: 25 });
  const windowStats = stats?.windows?.[windowId];
  const statsError = !loading && !stats;
  const logsError = !loading && !Array.isArray(logs?.events);
  const statusView = getPxpipeStatusView(status || { loading }, health);
  const dotTone = statusDotTone(status, health);

  const historyColumns = useMemo(() => [
    { key: "time", label: "Time", render: (event) => event.ts ? new Date(event.ts).toLocaleString() : "—" },
    { key: "model", label: "Model", mono: true, render: (event) => event.provider ? `${event.provider}/${event.model}` : event.model || "—" },
    { key: "original", label: "Original", align: "right", mono: true, render: (event) => event.applied ? tokens(event.tokensBeforeEst) : "—" },
    { key: "compressed", label: "Compressed", align: "right", mono: true, render: (event) => event.applied ? tokens(event.tokensAfterEst) : "—" },
    { key: "saved", label: "Saved", align: "right", mono: true, render: (event) => event.applied ? <span className="text-dd-success">{tokens(event.tokensSavedEst)}</span> : "—" },
    { key: "percentage", label: "%", align: "right", mono: true, render: (event) => event.applied ? `${event.savedPct}%` : "—" },
    { key: "duration", label: "Duration", align: "right", mono: true, render: (event) => event.durationMs != null ? `${event.durationMs}ms` : "—" },
    { key: "status", label: "Status", render: (event) => <Badge tone={eventTone(event)} size="sm" title={event.detail || ""}>{event.applied ? "Compressed" : REASON_LABELS[event.reason] || event.reason || "Skipped"}</Badge> },
  ], []);

  return (
    <div className="mx-auto w-full min-w-0 max-w-7xl space-y-4 text-dd-text">
      {!embedded ? (
        <PageHeader
          icon="image"
          title="PXPIPE Dashboard"
          subtitle="Compression activity and estimated token savings."
          actions={<>
            <a href={`${process.env.NEXT_PUBLIC_BASE_PATH || ""}/dashboard/token-saver/settings`} className="inline-flex min-h-dd-control-sm items-center rounded-dd px-3 text-[13px] font-medium text-dd-accent outline-none hover:bg-dd-accent-soft focus-visible:shadow-dd-focus">Token Saver settings</a>
            <Button variant="secondary" size="sm" icon="refresh" loading={loading} onClick={refresh}>Refresh</Button>
          </>}
        />
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold tracking-tight text-dd-text">PXPIPE Dashboard</h2>
          <Button variant="secondary" size="sm" icon="refresh" loading={loading} onClick={refresh}>Refresh</Button>
        </div>
      )}

      {(statsError || logsError) && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-dd-danger">
          <p>{statsError && "PXPIPE statistics could not be loaded. "}{logsError && "Transform events could not be loaded."}</p>
          <Button size="sm" variant="secondary" onClick={refresh}>Retry</Button>
        </div>
      )}
      <SummaryPeriod heading="Activity summary" label="Savings time window" segmented
        value={windowId} onChange={setWindowId} />
      <StatGroup aria-label="PXPIPE status summary">
        <SummaryCard
          icon="monitor_heart"
          label="Status"
          value={<StatusDot tone={dotTone} pulse={statusView.label === "Running" || statusView.label === "Healthy"} label={statusView.label} />}
          tone={statusToneToken(status, health)}
          sub={statusView.error || (status?.enabled ? "Enabled in pipeline" : "Disabled in pipeline")}
        />
        <SummaryCard icon="sell" label="Version" value={status?.version ? `v${status.version}` : "—"} sub="pxpipe-proxy" />
        <SummaryCard icon="schedule" label="Uptime" value={formatPxpipeUptime(status?.uptimeMs)} sub="module loaded" />
        <SummaryCard icon="receipt_long" label="Requests" value={count(windowStats?.requests)} />
        <SummaryCard icon="compress" label="Compressed" value={count(windowStats?.compressed)} tone="success" />
        <SummaryCard icon="skip_next" label="Bypassed" value={count(windowStats?.bypassed)} />
      </StatGroup>

      <Card padding={false}>
        <CardHeader icon="savings" title="Token savings (estimated)" />
        <CardContent>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div>
              <p className="text-xs text-dd-muted">Original tokens</p>
              <p className="dd-tnum text-lg font-semibold text-dd-text">{tokens(windowStats?.tokensBeforeEst)}</p>
            </div>
            <div>
              <p className="text-xs text-dd-muted">After PXPIPE</p>
              <p className="dd-tnum text-lg font-semibold text-dd-text">{tokens(windowStats?.tokensAfterEst)}</p>
            </div>
            <div>
              <p className="text-xs text-dd-muted">Saved</p>
              <p className="dd-tnum text-lg font-semibold text-dd-success">{tokens(windowStats?.tokensSavedEst)}</p>
            </div>
            <div>
              <p className="text-xs text-dd-muted">Reduction</p>
              <p className="dd-tnum text-lg font-semibold text-dd-success">{Number.isFinite(windowStats?.savedPct) ? `${windowStats.savedPct}%` : "—"}</p>
            </div>
          </div>
          <p className="mt-3 text-xs text-dd-muted">
            Based on body size before and after imaging. See Usage for billing. Images: {count(windowStats?.imagesGenerated)} · Average compression time: {Number.isFinite(windowStats?.avgCompressionMs) ? `${windowStats.avgCompressionMs}ms` : "—"} · Errors: {count(windowStats?.errors)}
          </p>
        </CardContent>
      </Card>

      {timeline.some((point) => point.tokensSavedEst > 0) ? (
        <Card padding={false} className="min-w-0">
          <CardHeader icon="area_chart" title="Estimated tokens saved · Last 30 days" />
          <CardContent>
            <div className="h-52" role="img" aria-label="Area chart of PXPIPE tokens saved over the last 30 days">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={timeline} margin={{ top: 8, right: 8, left: 4, bottom: 0 }}>
                  <rect width="100%" height="100%" fill="var(--dd-surface)" />
                  <defs>
                    <linearGradient id="pxpipeTokensFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--dd-accent)" stopOpacity={0.14} />
                      <stop offset="100%" stopColor="var(--dd-accent)" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="var(--dd-border-subtle)" strokeDasharray="3 3" vertical={false} />
                  <Area isAnimationActive={false} type="monotone" dataKey="tokensSavedEst" stroke="var(--dd-accent)" strokeWidth={2} fill="url(#pxpipeTokensFill)" activeDot={{ fill: "var(--dd-accent)", stroke: "var(--dd-surface)", strokeWidth: 2 }} />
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
            <p className="sr-only">Tokens saved per day: {timeline.map((point) => `${point.date}: ${fmtTokens(point.tokensSavedEst)} tokens`).join("; ")}</p>
          </CardContent>
        </Card>
      ) : !loading && !statsError && timeline.length > 0 ? (
        <p className="text-[13px] text-dd-muted">No savings recorded in the last 30 days.</p>
      ) : null}

      {!statsError && (
        <section aria-labelledby="pxpipe-history-title" className="space-y-2">
          <h2 id="pxpipe-history-title" className="text-sm font-semibold text-dd-text">History</h2>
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
        </section>
      )}

      {!logsError && (
        <Disclosure id="logs" icon="terminal" title="Transform events" defaultOpen={openLogs}
          summary={loading ? "Loading…" : `${events.length} recent events`}
          className="rounded-dd-lg border border-dd-border bg-dd-surface px-3">
          {events.length ? (
            <>
              <pre tabIndex={0} aria-label="PXPIPE transform events" className="min-h-dd-control-sm max-h-64 overflow-auto rounded-dd bg-dd-surface-2 p-3 font-mono text-xs text-dd-text whitespace-pre-wrap break-words" role="region">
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
            <div className="text-[13px] text-dd-muted">{loading ? "Loading events…" : "No transform events yet."}</div>
          )}
        </Disclosure>
      )}
    </div>
  );
}

PxpipeClient.propTypes = { embedded: PropTypes.bool };
