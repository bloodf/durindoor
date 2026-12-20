"use client";

import { requestSettings } from "@/store/settingsStore";

import { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import Button from "@/shared/ui/components/Button.jsx";
import { useRouter, useSearchParams } from "next/navigation";
import { Badge } from "@/shared/ui/components/Badge.jsx";
import { Chip } from "@/shared/ui/components/Chip.jsx";
import { Card, CardContent } from "@/shared/ui/components/Card.jsx";
import DataTable from "@/shared/ui/components/DataTable.jsx";
import PageHeader from "@/shared/ui/components/PageHeader.jsx";
import ProviderLogo from "@/shared/ui/components/ProviderLogo.jsx";
import SegmentedControl from "@/shared/ui/components/SegmentedControl.jsx";
import { StatusDot } from "@/shared/ui/components/StatusDot.jsx";
import Toggle from "@/shared/ui/components/Toggle.jsx";
import { createLiveReloadScheduler } from "./href.js";
import { buildConnectionNameMap, connectionDisplayName } from "@/shared/utils/connectionDisplay.js";
import TimelineSkeleton from "./TimelineSkeleton.jsx";
import TimelineSwimlane from "./components/TimelineSwimlane.jsx";
import TimelineWindowControls, { DEFAULT_LANE, DEFAULT_WINDOW, resolveLane, resolveWindow } from "./components/TimelineWindowControls.jsx";
import { statusTone } from "./timelineStatus.js";
import { useWindowedTraces } from "./useWindowedTraces.js";
import { get } from "@/shared/utils/api.js";

const FILTER_KEYS = ["provider", "model", "connectionId", "apiKeyId", "status", "endpoint", "startDate", "endDate", "q"];
const WINDOW_FILTER_KEYS = FILTER_KEYS.filter((key) => key !== "startDate" && key !== "endDate");
const VIEW_OPTIONS = [
  { value: "timeline", label: "Timeline", icon: "view_timeline" },
  { value: "table", label: "Table", icon: "table_rows" },
];

/**
 * Timeline reads run through the shared JSON client. The request stays a bare
 * no-store GET, an HTTP failure never reads the body and keeps the fixed
 * "Failed to load timeline" label, and every OK body (including 204/205) is
 * parsed strictly so a malformed payload surfaces the parser's own error and
 * missing trace records show a retry. A transport failure keeps its message and an
 * abort propagates untouched.
 */
async function readTimeline(url, signal) {
  try {
    const page = await get(url, {
      cache: "no-store",
      signal,
      defaultHeaders: false,
      skipErrorBody: true,
      strictSuccessJson: true,
      parseEmptyJson: true,
    });
    if (!Array.isArray(page?.traces) || page.traces.some((trace) => !trace?.id)) throw new Error("Timeline response is missing traces.");
    return page;
  } catch (error) {
    if (error?.name === "AbortError") throw error;
    // An HTTP status is a server answer, not a transport fault: keep the label.
    if (error && Object.hasOwn(error, "status")) throw new Error("Failed to load timeline", { cause: error });
    throw error;
  }
}

async function readTable(query, signal) {
  const params = new URLSearchParams(query);
  if (params.get("pageSize") !== "all") return readTimeline(`/api/timeline?${query}`, signal);

  // The server caps each page at 100, including when the table shows all.
  params.set("page", "1");
  params.set("pageSize", "100");
  const traces = [];
  let totalItems = 0;
  for (;;) {
    const page = await readTimeline(`/api/timeline?${params}`, signal);
    if (signal.aborted) return;
    traces.push(...page.traces);
    totalItems = page.pagination?.totalItems ?? traces.length;
    if (traces.length >= totalItems || page.traces.length === 0) break;
    params.set("page", String(Number(params.get("page")) + 1));
  }
  return { traces, pagination: { page: 1, pageSize: "all", totalItems, totalPages: 1 } };
}

export default function TimelinePage() {
  return <Suspense fallback={<TimelineSkeleton />}><TimelineList /></Suspense>;
}

function TimelineList() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const [snapshot, setSnapshot] = useState(null);
  const [capture, setCapture] = useState(null);
  const [connectionNames, setConnectionNames] = useState({});
  const [live, setLive] = useState(false);
  const [connection, setConnection] = useState(null);
  const [retry, setRetry] = useState(0);
  // Fixed date links belong in the table. The chart is always a rolling window.
  const fixedDates = Boolean(searchParams.get("startDate") || searchParams.get("endDate"));
  const selectedView = searchParams.get("view");
  const view = selectedView === "table" || (!selectedView && fixedDates) ? "table" : "timeline";
  const [refresh, setRefresh] = useState(0);
  const windowPreset = resolveWindow(searchParams.get("window"));
  const laneBy = resolveLane(searchParams.get("lane"));
  const windowFilterQuery = useMemo(() => {
    const next = new URLSearchParams();
    for (const key of WINDOW_FILTER_KEYS) {
      const value = searchParams.get(key);
      if (value) next.set(key, value);
    }
    return next.toString();
  }, [searchParams]);
  const windowed = useWindowedTraces({ enabled: view === "timeline", filterQuery: windowFilterQuery, windowMs: windowPreset.ms, live, retry: refresh + retry });
  const query = useMemo(() => {
    const next = new URLSearchParams();
    for (const key of FILTER_KEYS) {
      const value = searchParams.get(key);
      if (value) next.set(key, value);
    }
    next.set("page", searchParams.get("page") || "1");
    next.set("pageSize", searchParams.get("pageSize") || "20");
    return next.toString();
  }, [searchParams]);
  const request = useMemo(() => view === "table" ? { query, refresh, retry } : null, [view, query, refresh, retry]);
  const loading = Boolean(request) && snapshot?.request !== request;
  const data = snapshot?.request.query === query && snapshot.data ? snapshot.data : { traces: [] };
  const error = loading ? "" : snapshot?.error;
  const captureOn = capture?.request === request ? capture.enabled : null;
  const liveReload = useMemo(() => createLiveReloadScheduler(() => setRefresh((value) => value + 1)), []);
  useEffect(() => {
    if (!request) return undefined;
    const controller = new AbortController();
    const { signal } = controller;

    // Settings own the capture flag. A slow settings request must never
    // lock refresh or hide the rows returned by the independent table read.
    requestSettings({ cache: "no-store", signal })
      .then((response) => response.ok ? response.json() : null)
      .then((settings) => {
        if (settings && !signal.aborted) setCapture({ request, enabled: settings.enableProxyTimeline === true });
      })
      .catch(() => { /* Capture stays unknown when settings are unavailable. */ });
    readTable(request.query, signal)
      .then((data) => {
        if (!signal.aborted) setSnapshot({ request, data });
      })
      .catch((err) => {
        if (signal.aborted) return;
        setSnapshot((previous) => ({
          request,
          data: previous?.request.query === request.query ? previous.data : null,
          error: err?.name === "AbortError" ? "" : err?.message || "Failed to load timeline",
        }));
      });
    return () => controller.abort();
  }, [request]);
  // Connection ids render as names; fetch the catalog once (fail-open).
  useEffect(() => {
    let cancelled = false;
    get("/api/providers", { cache: "no-store", skipErrorBody: true })
      .then((body) => { if (!cancelled && body) setConnectionNames(buildConnectionNameMap(body.connections)); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);
  // Timeline observes mutable filter transitions and filters fetched metadata
  // locally. Keep its subscription stable across lane/window URL changes.
  const liveScheduler = view === "table" ? liveReload : windowed.liveRefresh;
  const streamQuery = view === "table" ? query : "";
  // Opening, retrying or changing a stream starts in the connecting state.
  // A stale connection cannot mark its replacement as listening.
  const stream = useMemo(() => live ? { streamQuery, liveScheduler, view, retry } : null, [live, streamQuery, liveScheduler, view, retry]);
  const streamState = !stream ? "paused" : connection?.stream === stream ? connection.state : "connecting";
  useEffect(() => {
    if (!stream) return undefined;
    const { streamQuery, liveScheduler, view } = stream;
    const report = (state) => setConnection((last) => last?.stream === stream && last.state === state ? last : { stream, state });
    let source;
    try { source = new EventSource(`/api/timeline/stream?${streamQuery}`); }
    catch { report("unavailable"); return undefined; }
    let interrupted = false;
    source.onopen = () => {
      report("listening");
      if (interrupted) {
        if (view === "table") liveScheduler.schedule();
        else liveScheduler.resume();
        interrupted = false;
      }
    };
    source.onmessage = (event) => { report("listening"); liveScheduler.schedule(event); };
    source.onerror = () => {
      interrupted = true;
      report(source.readyState === 2 ? "unavailable" : "reconnecting");
    };
    return () => {
      source.onopen = source.onmessage = source.onerror = null;
      liveScheduler.cancel();
      source.close();
    };
  }, [stream]);

  const setParam = (key, value, defaultValue) => {
    const next = new URLSearchParams(searchParams.toString());
    if (value === defaultValue && !(key === "view" && fixedDates)) next.delete(key);
    else next.set(key, value);
    const search = next.toString();
    router.replace(search ? `/dashboard/timeline?${search}` : "/dashboard/timeline");
  };
  const activeFilters = (view === "table" ? FILTER_KEYS : WINDOW_FILTER_KEYS).filter((key) => searchParams.get(key));
  const clearFilters = (keys) => {
    const next = new URLSearchParams(searchParams.toString());
    for (const key of keys) next.delete(key);
    next.delete("page");
    if (view === "table") next.set("view", view);
    const suffix = next.toString();
    router.replace(suffix ? `/dashboard/timeline?${suffix}` : "/dashboard/timeline");
  };
  const openTrace = (traceId) => router.push(`/dashboard/timeline/${encodeURIComponent(traceId)}`);
  const formatLane = (key) => (laneBy === "connection_id" ? connectionDisplayName(key, connectionNames) : key);

  const pagination = data.pagination || { page: 1, pageSize: 20, totalItems: 0, totalPages: 1 };
  const setPage = (page) => {
    const next = new URLSearchParams(searchParams.toString());
    next.set("page", String(page));
    router.replace(`/dashboard/timeline?${next.toString()}`);
  };
  const setRowsPerPage = (pageSize) => {
    const next = new URLSearchParams(searchParams.toString());
    next.set("page", "1");
    next.set("pageSize", String(pageSize));
    router.replace(`/dashboard/timeline?${next.toString()}`);
  };
  const columns = useMemo(() => [
    { key: "started_at", label: "Started", rowHeader: true, render: (trace) => <Link href={`/dashboard/timeline/${encodeURIComponent(trace.id)}`} className="inline-flex min-h-dd-control-sm min-w-dd-control-sm items-center whitespace-nowrap text-dd-accent outline-none hover:underline focus-visible:shadow-dd-focus">{trace.started_at}</Link> },
    { key: "status", label: "Status", render: (trace) => <Badge tone={statusTone(trace.status || "running")} size="sm">{trace.status || "running"}</Badge> },
    { key: "provider", label: "Provider", render: (trace) => trace.provider ? <span className="inline-flex items-center gap-2 whitespace-nowrap"><ProviderLogo provider={trace.provider} size={16} /><span>{trace.provider}</span></span> : "—" },
    { key: "model", label: "Model", mono: true, render: (trace) => trace.model || "—" },
    { key: "connection_id", label: "Connection", mono: true, render: (trace) => connectionDisplayName(trace.connection_id, connectionNames) },
    { key: "event_count", label: "Events", align: "right", render: (trace) => trace.event_count ?? 0 },
    { key: "fallback_count", label: "Fallbacks", align: "right", render: (trace) => trace.fallback_count ?? 0 },
    { key: "total_ms", label: "ms", align: "right", mono: true, render: (trace) => trace.total_ms ?? "—" },
  ], [connectionNames]);

  const captureOff = (view === "table" ? captureOn : windowed.captureOn) === false;
  const viewError = view === "table" ? error : windowed.error;
  const emptyState = {
    icon: "timeline",
    title: viewError ? "Timeline unavailable" : captureOff ? "Timeline capture is off" : "Waiting for a call",
    message: viewError ? "Retry to load trace measurements." : captureOff ? <span>Enable it in <Link href="/dashboard/profile#system" className="text-dd-accent underline outline-none focus-visible:shadow-dd-focus">Settings</Link>.</span> : "Redacted proxy hops appear here when requests arrive.",
  };
  const streamLabels = { paused: "Live updates paused", connecting: "Connecting to updates", listening: "Listening for updates", reconnecting: "Reconnecting to updates", unavailable: "Live updates unavailable" };
  const liveStatus = <div className="flex flex-wrap items-center gap-2 text-[13px] text-dd-muted"><StatusDot tone={live && streamState === "listening" ? "success" : streamState === "unavailable" ? "danger" : "neutral"} pulse={live && streamState === "listening"} label={live ? streamLabels[streamState] : streamLabels.paused} />{live && ["reconnecting", "unavailable"].includes(streamState) ? <Button size="sm" icon="refresh" variant="secondary" onClick={() => setRetry((value) => value + 1)}>Reconnect timeline</Button> : null}</div>;
  const windowCount = windowed.traces.length;
  const refreshing = view === "table" ? loading : windowed.loading;

  return (
    <div className="mx-auto flex w-full min-w-0 max-w-7xl flex-col gap-3">
      <PageHeader
        icon="timeline"
        title="Timeline"
        subtitle={view === "table" ? "Redacted request hops" : `${windowCount.toLocaleString()} trace${windowCount === 1 ? "" : "s"} in the last ${windowPreset.label}`}
        actions={(
          <div className="flex flex-wrap items-center gap-2">
            <SegmentedControl size="sm" aria-label="Timeline view" options={VIEW_OPTIONS} value={view} onChange={(value) => setParam("view", value, "timeline")} />
            <Button size="sm" variant="secondary" icon="refresh" loading={refreshing} onClick={() => setRefresh((value) => value + 1)}>Refresh</Button>
          </div>
        )}
      />
      {activeFilters.length > 0 && (
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {activeFilters.map((key) => (
            <Chip key={key} size="sm" label={`${key} · ${key === "connectionId" ? connectionDisplayName(searchParams.get(key), connectionNames) : searchParams.get(key)}`}
              onRemove={() => clearFilters([key])} />
          ))}
          {activeFilters.length > 1 && <Button size="sm" variant="ghost" onClick={() => clearFilters(activeFilters)}>Clear filters</Button>}
        </div>
      )}
      {viewError ? <p role="alert" className="rounded-dd border border-dd-danger/30 bg-dd-danger/10 px-3 py-2 text-[13px] text-dd-danger">{viewError} <Button icon="refresh" variant="secondary" size="sm" onClick={() => setRetry((value) => value + 1)}>Retry timeline</Button></p> : null}
      {view === "table" ? (
        <DataTable
          columns={columns}
          rows={data.traces}
          keyFn={(trace) => trace.id}
          caption="Timeline traces"
          density="compact"
          filterBar={(
            <div className="flex flex-wrap items-center gap-3">
              <Toggle size="sm" checked={live} onChange={setLive} label="Live" aria-label="Live timeline updates" />
              {liveStatus}
            </div>
          )}
          loading={loading && data.traces.length === 0}
          emptyState={emptyState}
          pagination={{ page: pagination.page, pageCount: pagination.totalPages, total: pagination.totalItems, rowsLabel: pagination.totalItems > 0 ? `${pagination.totalItems.toLocaleString()} traces` : "0 traces", onPage: setPage, rowsPerPage: pagination.pageSize, rowsPerPageOptions: pagination.pageSize === 20 ? [10, 20, 25, 50, 100, "all"] : [10, 25, 50, 100, "all"], onRowsPerPageChange: setRowsPerPage }}
        />
      ) : (
        <Card padding={false}>
          <CardContent className="flex min-w-0 flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <TimelineWindowControls
                windowKey={windowPreset.value}
                onWindowChange={(value) => setParam("window", value, DEFAULT_WINDOW)}
                laneBy={laneBy}
                onLaneByChange={(value) => setParam("lane", value, DEFAULT_LANE)}
                live={live}
                onLiveChange={setLive}
              />
              {liveStatus}
            </div>
            {windowed.loading && windowCount === 0 ? (
              <div role="status" aria-busy="true" className="h-40 animate-pulse rounded-dd bg-dd-surface-2"><span className="sr-only">Loading traces</span></div>
            ) : (
              <TimelineSwimlane
                traces={windowed.traces}
                windowStart={windowed.windowStart}
                windowEnd={windowed.nowMs}
                laneBy={laneBy}
                onSelect={openTrace}
                nowMs={windowed.nowMs}
                formatLane={formatLane}
                emptyState={emptyState}
              />
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
