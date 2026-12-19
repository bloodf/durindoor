"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { isRecord } from "@/shared/utils/typeChecks.js";
import SetupDiagnosticCard from "@/shared/components/SetupDiagnosticCard";
import Button from "@/shared/ui/components/Button.jsx";
import Select from "@/shared/ui/components/Select.jsx";
import SegmentedControl from "@/shared/ui/components/SegmentedControl.jsx";
import { USAGE_PERIOD_OPTIONS, localDateFromKey } from "@/lib/usagePeriods.js";
import { chartTooltipContentStyle, chartTooltipLabelStyle, chartTooltipItemStyle } from "@/shared/components/chartTooltip";
import { get } from "@/shared/utils/api.js";

export const formatBytes = (value) => { const n = Number(value) || 0; return n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : n >= 1024 ? `${(n / 1024).toFixed(1)} KB` : `${n} B`; };
const number = (value) => value == null ? "—" : new Intl.NumberFormat().format(value);
const bytes = (value) => value == null ? "—" : formatBytes(value);

/** Older streams can omit individual measurements. Never invent zeros or
 * replace a useful reading with a count-only update or a broken series. */
function readSnapshot(raw, period) {
  const data = JSON.parse(raw);
  const count = data?.requestsObserved;
  if (count !== false && (!Number.isSafeInteger(count) || count < 0)) throw new Error("Invalid count");
  if (data.period !== undefined && data.period !== period) throw new Error("Wrong period");
  if (!count) return { requestsObserved: 0 };

  for (const group of [data.rtk, data.headroom, data.pxpipe, data.totals]) {
    if (group === undefined) continue;
    if (!isRecord(group)) throw new Error("Invalid metrics");
    for (const [key, value] of Object.entries(group)) {
      if (group === data.headroom && key === "skipReasons") {
        if (!isRecord(value) || !Object.values(value).every((n) => Number.isSafeInteger(n) && n >= 0)) {
          throw new Error("Invalid skip reasons");
        }
      } else if (!Number.isFinite(value)) throw new Error("Invalid metric");
    }
  }
  if (![data.rtk?.bytesSaved, data.totals?.actualBytesSaved, data.headroom?.tokensSaved,
    data.headroom?.skipped, data.pxpipe?.tokensSavedEst].some(Number.isFinite)) {
    throw new Error("Missing measurements");
  }
  const { dailyPoints = [] } = data;
  if (!Array.isArray(dailyPoints)) throw new Error("Invalid daily series");
  const points = dailyPoints.map((point) => {
    if (!Number.isFinite(point?.actualBytesSaved)) throw new Error("Invalid daily savings");
    const date = localDateFromKey(point.dateKey);
    return { ...point, label: date.toLocaleDateString(undefined, { month: "short", day: "numeric" }) };
  });
  return { ...data, points };
}

/** Share one period selection across all aggregate widgets, including in a narrow pane. */
export function SaverPeriod({ period, setPeriod, paired = false }) {
  const control = { "aria-label": "Token Saver period", options: USAGE_PERIOD_OPTIONS, value: period, onChange: setPeriod, size: "sm" };
  if (paired) {
    return (
      <div className="flex min-w-0 max-w-56 flex-1 flex-col gap-1 text-xs text-dd-muted @min-[33rem]:flex-row @min-[33rem]:items-center @min-[33rem]:gap-2">
        <span>Token Saver</span>
        <div className="min-w-0 flex-1"><Select {...control} /></div>
      </div>
    );
  }
  return (
    <div className="v5-dashboard-resource-toolbar @container min-w-0 flex-1">
      <span className="hidden @min-[15rem]:inline">Period</span>
      <div className="w-32 max-w-full @min-[32rem]:hidden"><Select {...control} /></div>
      <div className="v5-dashboard-period hidden @min-[32rem]:block"><SegmentedControl {...control} /></div>
    </div>
  );
}

/** Source fields and period-keyed stream match TokenSaverOverview; bytes never become billed token claims. */
export default function SaverWidgets({ renderSections, period: periodProp, setPeriod: setPeriodProp, hidePeriodSelector = false, enabled = true, combineEmpty = false }) {
  const [localPeriod, setLocalPeriod] = useState("30d");
  const period = periodProp ?? localPeriod;
  const setPeriod = setPeriodProp ?? setLocalPeriod;
  const [snapshot, setSnapshot] = useState(null);
  const [retry, setRetry] = useState(0);
  const request = useMemo(() => ({ period, retry, enabled }), [period, retry, enabled]);
  const [failure, setFailure] = useState(null);
  const error = failure?.request === request ? failure.message : "";
  const loading = snapshot?.request !== request && !error;
  const [diagnostic, setDiagnostic] = useState(null);
  const chartId = useId();
  useEffect(() => {
    if (!request.enabled) return undefined;
    const { period } = request;
    let active = true;
    const fail = (message) => {
      setFailure({ request, message });
    };
    // Keep native SSE reconnects alive. Only retry or cleanup retires this stream.
    const stream = new EventSource(`/api/token-saver/stream?period=${period}`);
    // The server sends a snapshot on connect, but a stalled stream can stay
    // silent without an error. Offer retry while still accepting a late frame.
    const firstSampleTimer = setTimeout(() => {
      if (active) fail("Token Saver metrics are delayed.");
    }, 10_000);
    stream.onerror = () => {
      clearTimeout(firstSampleTimer);
      if (active) fail("Token Saver stream is unavailable. Retry to reconnect.");
    };
    stream.onmessage = (event) => {
      if (!active) return;
      clearTimeout(firstSampleTimer);
      try {
        setSnapshot({ request, stats: readSnapshot(event.data, period) });
        setFailure(null);
      } catch {
        fail("Token Saver returned an invalid metrics snapshot. Try again.");
      }
    };
    return () => {
      active = false;
      clearTimeout(firstSampleTimer);
      stream.close();
    };
  }, [request]);
  useEffect(() => {
    if (!enabled) return undefined;
    const abort = new AbortController();
    // Same-origin JSON read of the Headroom setup status. defaultHeaders keeps
    // the JSON Content-Type off this request, skipErrorBody keeps the old
    // "read the payload only on a 2xx" branch, and strictSuccessJson with
    // parseEmptyJson keep a malformed or empty 2xx body an error rather than
    // an empty default.
    get("/api/headroom/status", { headers: { "Cache-Control": "no-store" }, signal: abort.signal, defaultHeaders: false, skipErrorBody: true, strictSuccessJson: true, parseEmptyJson: true })
      .then((data) => { if (!abort.signal.aborted) setDiagnostic(data?.ok === false ? data.diagnostic : null); })
      .catch((error) => {
        // Cancellation is not a failure: the effect was torn down, so the
        // last diagnostic stays and nothing is reported.
        if (abort.signal.aborted || error?.name === "AbortError") return;
        // An HTTP failure carries a status and no body: the old branch read
        // the payload only on a 2xx, so the card is cleared without it.
        if (error?.status !== undefined) { setDiagnostic(null); return; }
        // A transport failure or a malformed/empty body leaves the card as it
        // was instead of pretending the setup check succeeded.
      });
    return () => abort.abort();
  }, [enabled]);
  // A different period is only a labelled fallback after failure, never a
  // reading for the newly selected window while its first event is pending.
  const previous = snapshot && snapshot.request.period !== period;
  const stats = previous && !error ? null : snapshot?.stats;
  const rtk = stats?.rtk || {};
  const headroom = stats?.headroom || {};
  const pxpipe = stats?.pxpipe || {};
  const points = stats?.points || [];
  const pending = !stats || !stats.requestsObserved ? (
    <span className="v5-dashboard-description">{!stats ? (error ? "Unavailable" : "Loading…") : "No events"}</span>
  ) : null;
  const sections = {
    "saver-summary": pending || <dl className="v5-dashboard-metrics">
      <div><dt>RTK bytes saved</dt><dd>{bytes(rtk.bytesSaved)}<span className="v5-dashboard-metric-hint">{number(rtk.requestsWithHits)} requests with {number(rtk.hits)} hits</span></dd></div>
      <div><dt>Headroom token delta</dt><dd>{number(headroom.tokensSaved)}<span className="v5-dashboard-metric-hint">{number(headroom.compressed)} compressed requests</span></dd></div>
      <div><dt>Actual payload shrink</dt><dd>{bytes(stats?.totals?.actualBytesSaved)}<span className="v5-dashboard-metric-hint">{bytes(headroom.bodyBytesBefore)} → {bytes(headroom.bodyBytesAfter)} Headroom body</span></dd></div>
      <div><dt>Headroom skipped</dt><dd>{number(headroom.skipped)}<span className="v5-dashboard-metric-hint">{number(headroom.phantomSavings)} sub-5% body shrink</span></dd></div>
    </dl>,
    "saver-bytes": pending || <div><p className="v5-dashboard-description">RTK output + Headroom body reduction.</p>{!points.length ? <p>Daily measurements unavailable.</p> : points.some((point) => point.actualBytesSaved > 0) ? <><div className="v5-dashboard-chart" role="img" aria-label="Actual bytes saved per day"><ResponsiveContainer width="100%" height="100%"><AreaChart data={points} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}><defs><linearGradient id={chartId} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="var(--dd-accent)" stopOpacity={0.14} /><stop offset="100%" stopColor="var(--dd-accent)" stopOpacity={0} /></linearGradient></defs><CartesianGrid strokeDasharray="3 3" stroke="var(--dd-border)" vertical={false} /><XAxis dataKey="label" tick={{ fontSize: 11, fill: "var(--dd-text-muted)" }} /><YAxis tickFormatter={formatBytes} tick={{ fontSize: 11, fill: "var(--dd-text-muted)" }} width={70} /><Tooltip contentStyle={chartTooltipContentStyle} labelStyle={chartTooltipLabelStyle} itemStyle={chartTooltipItemStyle} formatter={formatBytes} /><Area isAnimationActive={false} type="monotone" dataKey="actualBytesSaved" stroke="var(--dd-accent)" fill={`url(#${chartId})`} strokeWidth={2} /></AreaChart></ResponsiveContainer></div><p className="sr-only">Actual bytes saved per day: {points.map((point) => `${point.dateKey}: ${formatBytes(point.actualBytesSaved)}`).join("; ")}</p></> : <p>No actual bytes saved in this period.</p>}</div>,
    "saver-estimate": pending || <div><p className="v5-dashboard-description">Estimated image tokens. Separate from actual bytes.</p><p className="v5-dashboard-value">{number(pxpipe.tokensSavedEst)}</p><p>{number(pxpipe.applied)} requests, {number(pxpipe.imageCount)} images</p></div>,
    "saver-skips": pending || <div>{!headroom.skipReasons ? <p>Skip reasons unavailable.</p> : Object.keys(headroom.skipReasons).length ? <dl className="v5-dashboard-reasons">{Object.entries(headroom.skipReasons).sort((a, b) => b[1] - a[1]).map(([reason, count]) => <div key={reason}><dt>{reason}</dt><dd>{number(count)}</dd></div>)}</dl> : <p>No skipped Headroom requests in this period.</p>}</div>,
  };
  // One confirmed empty snapshot explains the whole group. Keep the stream live
  // and the widget identities available for editing and the next nonempty event.
  const content = combineEmpty && stats?.requestsObserved === 0
    ? Object.fromEntries(Object.keys(sections).map((id) => [id, null]))
    : sections;
  return (
    <div className="v5-dashboard-resource">
      {enabled && !hidePeriodSelector && <SaverPeriod period={period} setPeriod={setPeriod} />}
      {enabled && diagnostic && <SetupDiagnosticCard diagnostic={diagnostic} />}
      {enabled && error ? (
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm" role="alert">
          <p>{error} {previous
            ? `Showing previous ${USAGE_PERIOD_OPTIONS.find((option) => option.value === snapshot.request.period)?.label || snapshot.request.period} snapshot.`
            : stats ? "Previously received metrics remain visible." : "Token Saver metrics unavailable."}</p>
          <Button size="sm" variant="secondary" onClick={() => setRetry((value) => value + 1)}>Retry Token Saver stream</Button>
        </div>
      ) : enabled && (!stats || loading) ? (
        <p role="status" className="v5-dashboard-description">{stats ? "Updating" : "Loading"} Token Saver metrics</p>
      ) : enabled && !stats.requestsObserved ? (
        <p role="status" className="v5-dashboard-description">No Token Saver events yet. Send a request through DurinDoor after enabling RTK or Headroom.</p>
      ) : null}
      {renderSections ? renderSections(enabled ? content : {}) : enabled ? Object.entries(sections).map(([id, content]) => <section key={id}>{content}</section>) : null}
    </div>
  );
}
