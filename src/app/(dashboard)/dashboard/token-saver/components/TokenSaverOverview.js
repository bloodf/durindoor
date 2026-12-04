"use client";

import { useEffect, useState } from "react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import SetupDiagnosticCard from "@/shared/components/SetupDiagnosticCard";
import { USAGE_PERIOD_OPTIONS } from "@/lib/usagePeriods.js";
import { chartTooltipContentStyle, chartTooltipLabelStyle, chartTooltipItemStyle } from "@/shared/components/chartTooltip";
import { Badge } from "@/shared/ui/components/Badge.jsx";
import EmptyState from "@/shared/ui/components/EmptyState.jsx";
import PageHeader from "@/shared/ui/components/PageHeader.jsx";
import SegmentedControl from "@/shared/ui/components/SegmentedControl.jsx";
import StatCard from "@/shared/ui/components/StatCard.jsx";
import api from "@/shared/utils/api.js";

const bytes = (value) => { const n = Number(value) || 0; return n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : n >= 1024 ? `${(n / 1024).toFixed(1)} KB` : `${n} B`; };
const number = (value) => new Intl.NumberFormat().format(Number(value) || 0);

export default function TokenSaverOverview() {
  const [period, setPeriod] = useState("30d");
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [headroomDiagnostic, setHeadroomDiagnostic] = useState(null);
  // Residual raw transport: this is a long-lived SSE stream, which the JSON client does not cover.
  useEffect(() => { setLoading(true); const stream = new EventSource(`/api/token-saver/stream?period=${period}`); stream.onerror = () => setLoading(false); stream.onmessage = (event) => { try { setStats(JSON.parse(event.data)); setLoading(false); } catch {} }; return () => stream.close(); }, [period]);
  // One-shot best-effort read. The route sends its diagnostic on non-OK statuses too, so a parsed
  // error body is applied like a success; network and parse failures leave the banner unchanged.
  useEffect(() => {
    let cancelled = false;
    const applyStatus = (data) => { if (!cancelled) setHeadroomDiagnostic(data && data.ok === false && data.diagnostic ? data.diagnostic : null); };
    api.get("/api/headroom/status", { headers: { "Cache-Control": "no-store" }, defaultHeaders: false, strictJson: true, parseEmptyJson: true })
      .then(applyStatus)
      // Only HTTP failures from the client carry a status.
      .catch((error) => { if (error?.status !== undefined) applyStatus(error.body); });
    return () => { cancelled = true; };
  }, []);
  const rtk = stats?.rtk || {}; const headroom = stats?.headroom || {}; const pxpipe = stats?.pxpipe || {};
  const points = (stats?.dailyPoints || []).map((point) => ({ ...point, label: new Date(`${point.dateKey}T00:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" }) }));
  const skipReasons = Object.entries(headroom.skipReasons || {}).sort((a, b) => b[1] - a[1]);
  return <section className="mx-auto flex w-full max-w-7xl flex-col gap-6"><PageHeader icon="savings" title="Token Saver" subtitle="Aggregate pre-provider compression metrics. No provider billing estimate." actions={<SegmentedControl aria-label="Usage period" options={USAGE_PERIOD_OPTIONS.map(({ value, label }) => ({ value, label }))} value={period} onChange={setPeriod} size="sm" />} />{headroomDiagnostic ? <SetupDiagnosticCard diagnostic={headroomDiagnostic} /> : null}{loading ? <div className="rounded-dd-lg border border-dd-border bg-dd-surface p-8"><EmptyState icon="hourglass_top" title="Loading Token Saver metrics" message="Waiting for the aggregate stream." /></div> : !stats?.requestsObserved ? <div className="rounded-dd-lg border border-dd-border bg-dd-surface"><EmptyState icon="inbox" title="No Token Saver events yet" message="Send a request through DurinDoor after enabling RTK or Headroom." /></div> : <><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><StatCard icon="data_object" label="RTK bytes saved" value={bytes(rtk.bytesSaved)} tone="success" hint={`${number(rtk.requestsWithHits)} requests with ${number(rtk.hits)} hits`} /><StatCard icon="compress" label="Headroom token delta" value={number(headroom.tokensSaved)} tone="accent" hint={`${number(headroom.compressed)} compressed requests`} /><StatCard icon="compress" label="Actual payload shrink" value={bytes(stats?.totals?.actualBytesSaved)} hint={`${bytes(headroom.bodyBytesBefore)} → ${bytes(headroom.bodyBytesAfter)} Headroom body`} /><StatCard icon="skip_next" label="Headroom skipped" value={number(headroom.skipped)} tone={headroom.skipped || headroom.phantomSavings ? "warning" : "default"} hint={`${number(headroom.phantomSavings)} sub-5% body shrink`} /></div><section className="rounded-dd-lg border border-dd-border bg-dd-surface p-5"><h2 className="text-sm font-semibold text-dd-text">Actual bytes saved</h2><p className="mb-3 text-xs text-dd-muted">RTK output reduction plus non-negative Headroom body reduction.</p>{points.some((point) => point.actualBytesSaved > 0) ? <><div className="h-56" role="img" aria-label="Actual bytes saved per day"><ResponsiveContainer width="100%" height="100%"><AreaChart data={points} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}><defs><linearGradient id="tokenSaverBytes" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="var(--dd-accent)" stopOpacity={0.14} /><stop offset="100%" stopColor="var(--dd-accent)" stopOpacity={0} /></linearGradient></defs><CartesianGrid strokeDasharray="3 3" stroke="var(--dd-border)" vertical={false} /><XAxis dataKey="label" axisLine={false} tickLine={false} tickMargin={10} tick={{ fontSize: 11, fill: "var(--dd-text-muted)" }} /><YAxis axisLine={false} tickLine={false} tickFormatter={bytes} tick={{ fontSize: 11, fill: "var(--dd-text-muted)" }} width={70} /><Tooltip contentStyle={chartTooltipContentStyle} labelStyle={chartTooltipLabelStyle} itemStyle={chartTooltipItemStyle} formatter={(value) => bytes(value)} /><Area type="monotone" dataKey="actualBytesSaved" stroke="var(--dd-accent)" fill="url(#tokenSaverBytes)" strokeWidth={2} /></AreaChart></ResponsiveContainer></div><p className="sr-only">Per-day values are displayed on chart hover.</p></> : <EmptyState icon="query_stats" title="No actual bytes saved" message="No actual bytes were saved in this period yet." />}</section><div className="grid gap-3 lg:grid-cols-2"><section className="rounded-dd-lg border border-dd-border bg-dd-surface p-5"><h2 className="text-sm font-semibold text-dd-text">pxpipe image estimate</h2><p className="mt-1 text-xs text-dd-muted">Estimated token savings from image downsizing. Separate from actual bytes.</p><p className="dd-tnum mt-4 text-2xl font-semibold text-dd-text">{number(pxpipe.tokensSavedEst)}</p><p className="mt-1 text-xs text-dd-subtle">{number(pxpipe.applied)} requests, {number(pxpipe.imageCount)} images</p></section><section className="rounded-dd-lg border border-dd-border bg-dd-surface p-5"><h2 className="text-sm font-semibold text-dd-text">Headroom skip reasons</h2><p className="mt-1 text-xs text-dd-muted">Why Headroom did not compress a request.</p>{skipReasons.length ? <ul className="mt-4 space-y-2">{skipReasons.map(([reason, count]) => <li key={reason} className="flex items-center justify-between gap-3"><span className="min-w-0 truncate text-[13px] text-dd-muted">{reason}</span><Badge tone="neutral" size="sm">{number(count)}</Badge></li>)}</ul> : <p className="mt-4 text-[13px] text-dd-muted">No skipped Headroom requests in this period.</p>}</section></div></>}</section>;
}
