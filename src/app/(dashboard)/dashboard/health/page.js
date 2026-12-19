"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Button from "@/shared/ui/components/Button.jsx";
import DataTable from "@/shared/ui/components/DataTable.jsx";
import PageHeader from "@/shared/ui/components/PageHeader.jsx";
import { ProviderLogo } from "@/shared/ui/components/ProviderLogo.jsx";
import { StatusDot } from "@/shared/ui/components/StatusDot.jsx";
import { usePagination } from "@/shared/hooks/usePagination";
import { del, get } from "@/shared/utils/api.js";
import { createVisiblePoller } from "@/shared/utils/visiblePoller";

const STATE_TONE = { healthy: "success", degraded: "warning", down: "danger", blocked: "danger", unconfigured: "neutral", unknown: "neutral" };
const STATE_LABEL = { healthy: "Healthy", degraded: "Degraded", down: "Down", blocked: "Blocked (SSRF)", unconfigured: "Unconfigured", unknown: "Unknown" };

const COUNT_COLORS = { danger: "text-dd-danger", success: "text-dd-success", warning: "text-dd-warning" };
const SUMMARY_FILTERS = [
  { key: "total", label: "Total", tone: "default" },
  { key: "healthy", label: "Healthy", tone: "success" },
  { key: "degraded", label: "Degraded", tone: "warning" },
  { key: "down", label: "Down", tone: "danger" },
  { key: "blocked", label: "Blocked", tone: "danger" },
  { key: "unconfigured", label: "Unconfigured", tone: "neutral" },
];

export default function HealthPage() {
  const [stateFilter, setStateFilter] = useState("total");
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [headroom, setHeadroom] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [headroomError, setHeadroomError] = useState("");
  const [headroomLoading, setHeadroomLoading] = useState(true);
  const request = useRef({ manual: false, abort: null });

  /** Independent source reads retain last accepted measurements and reject superseded refreshes. */
  const load = useCallback(async (force = false) => {
    const active = request.current;
    // Reserve both the cache clear and the subsequent reads before a poll can intervene.
    if (active.manual) return;
    active.manual = force;
    active.abort?.abort();
    const abort = new AbortController();
    active.abort = abort;
    const current = () => !abort.signal.aborted;
    if (force) {
      setRefreshing(true);
      try {
        // Best effort. Keep DELETE header-free and never wait for either response body.
        await del("/api/health/providers", { skipSuccessBody: true, skipErrorBody: true, defaultHeaders: false });
      } catch {
        // A failed cache clear still allows a forced read.
      }
      if (!current()) return;
    }
    setLoading(true); setHeadroomLoading(true);
    // Parse failures yield an empty snapshot. A successful JSON null leaves the snapshot unknown.
    const read = async (url) => {
      try {
        return await get(url, { cache: "no-store", signal: abort.signal, jsonParseFallback: {} });
      } catch (failure) {
        if (Object.hasOwn(failure, "status") && Object.hasOwn(failure, "body")) {
          throw new Error(failure.body?.error || `Health request failed (${failure.status})`);
        }
        throw failure;
      }
    };
    await Promise.allSettled([
      read(force ? "/api/health/providers?force=1" : "/api/health/providers").then((body) => {
        if (current()) { setData(body); setError(""); }
      }).catch((failure) => { if (current()) setError(failure.message || "Provider health unavailable"); })
        .finally(() => { if (current()) setLoading(false); }),
      read("/api/headroom/status").then((body) => {
        if (current()) { setHeadroom(body); setHeadroomError(""); }
      }).catch((failure) => { if (current()) setHeadroomError(failure.message || "Headroom health unavailable"); })
        .finally(() => { if (current()) setHeadroomLoading(false); }),
    ]);
    if (force && current()) {
      active.manual = false;
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    const active = request.current;
    let disposed = false;
    queueMicrotask(() => {
      if (!disposed) void load(false);
    });
    const poller = createVisiblePoller({ callback: () => load(false), intervalMs: 60_000 });
    poller.start();
    return () => {
      disposed = true;
      poller.stop();
      active.abort?.abort();
      active.manual = false;
    };
  }, [load]);

  const summary = data?.summary || {};
  const providers = Array.isArray(data?.providers) ? data.providers : [];
  // Filter the accepted snapshot locally. Only an explicit refresh bypasses the cache.
  const filtered = stateFilter === "total" ? providers : providers.filter(row => row.state === stateFilter);
  const filteredEmpty = stateFilter !== "total" && providers.length > 0 && !filtered.length;

  const { pageItems, page, pageSize, setPage, setPageSize, totalItems, totalPages } = usePagination({
    items: filtered,
    resetKey: stateFilter,
    pageSize: 20,
  });

  const offset = pageSize === "all" ? 0 : (page - 1) * pageSize;
  const headroomTone = !headroom || headroomError ? "neutral" : headroom?.running ? (headroom?.circuit?.degraded ? "warning" : "success") : "warning";
  const headroomLabel = headroomLoading ? "Checking…" : headroomError ? headroom ? "Stale snapshot" : "Unknown" : !headroom ? "Unknown" : headroom?.running
    ? headroom?.circuit?.degraded
      ? `Degraded (${headroom.circuit.consecutiveFailures})`
      : "Healthy"
    : "Unavailable (fail-open)";

  const columns = [
    { key: "name", label: "Connection", render: (row) => <span className="text-[13px] font-medium text-dd-text">{row.name}</span> },
    { key: "provider", label: "Provider", render: (row) => <span className="inline-flex items-center gap-2"><ProviderLogo provider={row.provider} size={20} /><span className="text-[13px] text-dd-muted">{row.provider}</span></span> },
    { key: "state", label: "State", render: (row) => <StatusDot tone={STATE_TONE[row.state] || "neutral"} label={STATE_LABEL[row.state] || row.state} /> },
    { key: "status", label: "Status", mono: true, align: "right", render: (row) => <span className="dd-tnum text-[13px] text-dd-muted">{row.statusCode ?? "—"}</span> },
    { key: "latency", label: "Latency", mono: true, align: "right", render: (row) => <span className="dd-tnum text-[13px] text-dd-muted">{row.latencyMs != null ? `${row.latencyMs}ms` : "—"}</span> },
    { key: "error", label: "Error", render: (row) => <span className="block max-w-xs truncate text-[13px] text-dd-muted" title={row.error || ""}>{row.error || "—"}</span> },
  ];

  return <div className="v5-dashboard-page space-y-3">
    <PageHeader icon="health_and_safety" title="Provider Health" subtitle={data?.timestamp ? `Last computed: ${new Date(data.timestamp).toLocaleString()}` : "Connection reachability"} actions={<Button size="sm" variant="secondary" onClick={() => load(true)} disabled={refreshing} loading={refreshing} icon="refresh">{refreshing ? "Refreshing…" : "Refresh"}</Button>} />
    {error ? <div className="rounded-dd border border-dd-danger/30 bg-dd-danger/10 px-3 py-2 text-[13px] text-dd-danger" role="alert">{error}{data ? " Last received provider measurements remain visible and may be stale." : " Provider measurements are unknown."}</div> : null}
    <div className="overflow-hidden rounded-dd-lg border border-dd-border bg-dd-surface">
      <div className="grid grid-cols-3 gap-1 p-1 lg:grid-cols-6">
        {SUMMARY_FILTERS.map(({ key, label, tone }) => {
          const selected = key === stateFilter;
          const fallback = key === "total" ? providers.length : providers.filter(row => row.state === key).length;
          const count = summary[key] ?? (Array.isArray(data?.providers) ? fallback : "—");
          return (
            <button key={key} type="button" aria-pressed={selected} onClick={() => setStateFilter(selected ? "total" : key)}
              className={`flex min-h-dd-control min-w-0 flex-wrap items-center justify-center gap-x-2 rounded-dd px-1 py-1.5 text-xs hover:bg-dd-surface-2 ${selected ? "bg-dd-accent-soft text-dd-accent" : "text-dd-muted"}`}>
              <span className="min-w-0 [overflow-wrap:anywhere]">{label}</span>
              <span className={`dd-tnum text-sm font-semibold ${count > 0 && COUNT_COLORS[tone] || "text-dd-text"}`}>{count}</span>
            </button>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-dd-border-subtle px-3 py-2">
        <span className="text-[13px] font-medium text-dd-text">Headroom compression proxy</span>
        <span className="me-auto min-w-0 text-xs text-dd-muted [overflow-wrap:anywhere]">{headroom?.url || (headroom ? "Not configured" : "Configuration not yet known")}</span>
        {headroom?.circuit?.degraded ? <span className="text-xs text-dd-warning">Circuit degraded: {headroom.circuit.consecutiveFailures} consecutive failures</span> : null}
        <StatusDot tone={headroomTone} label={headroomLabel} pulse={headroomTone === "success"} />
      </div>
    </div>
    {headroomError ? <div role="alert" className="flex flex-wrap items-center justify-between gap-2 text-sm text-dd-danger"><p>Headroom status: {headroomError}{headroom ? ". Last received status remains visible." : ". Status is unknown."}</p><Button size="sm" icon="refresh" variant="secondary" disabled={refreshing} onClick={() => load(false)}>Retry health status</Button></div> : null}
    <DataTable
      caption="Configured provider connections and their reachability probes"
      ariaLabel="Provider health connections"
      columns={columns}
      rows={pageItems}
      keyFn={(row) => row.id}
      getRowLabel={(row) => row.name}
      density="compact"
      loading={loading && providers.length === 0}
      emptyState={filteredEmpty ? { icon: "filter_alt", title: "No matching connections", message: "No connections have this status.", action: { label: "Show all", onClick: () => setStateFilter("total") } } : { icon: "monitor_heart", title: error && !data ? "Provider health unavailable" : "No active connections", message: error && !data ? "Retry to load provider measurements." : "No active connections configured." }}
      pagination={{ page, pageCount: totalPages, total: totalItems, rowsLabel: `Showing ${totalItems === 0 ? 0 : offset + 1}–${offset + pageItems.length} of ${totalItems}`, onPage: setPage, rowsPerPage: pageSize, onRowsPerPageChange: setPageSize }}
    />
  </div>;
}
