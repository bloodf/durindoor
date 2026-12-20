"use client";

import { useEffect, useState } from "react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import SetupDiagnosticCard from "@/shared/components/SetupDiagnosticCard";
import { USAGE_PERIOD_OPTIONS, localDateFromKey } from "@/lib/usagePeriods.js";
import { chartTooltipContentStyle, chartTooltipLabelStyle, chartTooltipItemStyle } from "@/shared/components/chartTooltip";
import { Badge } from "@/shared/ui/components/Badge.jsx";
import EmptyState from "@/shared/ui/components/EmptyState.jsx";
import Button from "@/shared/ui/components/Button.jsx";
import Select from "@/shared/ui/components/Select.jsx";
import { isRecord } from "@/shared/utils/typeChecks.js";
import SegmentedControl from "@/shared/ui/components/SegmentedControl.jsx";
import StatCard from "@/shared/ui/components/StatCard.jsx";
import api from "@/shared/utils/api.js";


function bytes(value) {
  const n = Number(value) || 0;
  if (n >= 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  if (n >= 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${n} B`;
}

const number = (value) => new Intl.NumberFormat().format(Number(value) || 0);

/** Validate before replacing the last good snapshot. The empty-state story fixtures use false for zero. */
function readSnapshot(data) {
  const stats = JSON.parse(data);
  const count = stats?.requestsObserved;
  if (count !== false && (!Number.isSafeInteger(count) || count < 0)) throw new Error("Invalid count");

  for (const group of [stats.rtk, stats.headroom, stats.pxpipe, stats.totals]) {
    if (group === undefined) continue;
    if (!isRecord(group)) throw new Error("Invalid metrics");
    for (const [key, value] of Object.entries(group)) {
      if (key === "skipReasons" && group === stats.headroom) {
        if (!isRecord(value) || !Object.values(value).every(Number.isFinite)) throw new Error("Invalid reasons");
      } else if (!Number.isFinite(value)) throw new Error("Invalid metric");
    }
  }

  const { dailyPoints = [] } = stats;
  if (!Array.isArray(dailyPoints)) throw new Error("Invalid daily series");
  const points = dailyPoints.map((point) => {
    if (!Number.isFinite(point?.actualBytesSaved)) throw new Error("Invalid daily savings");
    const date = localDateFromKey(point.dateKey);
    return { ...point, label: date.toLocaleDateString(undefined, { month: "short", day: "numeric" }) };
  });
  return { ...stats, points };
}

export default function TokenSaverOverview() {
  const [period, setPeriod] = useState("30d");
  const [headroomDiagnostic, setHeadroomDiagnostic] = useState(null);
  const control = { "aria-label": "Usage period", options: USAGE_PERIOD_OPTIONS, value: period, onChange: setPeriod };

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

  return (
    <section aria-label="Token Saver" className="mx-auto flex w-full min-w-0 max-w-7xl flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-dd-muted">Aggregate pre-provider compression metrics. No provider billing estimate.</p>
        <div className="w-full sm:w-36 xl:hidden"><Select {...control} size="sm" /></div>
        <div className="hidden xl:block"><SegmentedControl {...control} size="sm" /></div>
      </div>
      {headroomDiagnostic ? <SetupDiagnosticCard diagnostic={headroomDiagnostic} /> : null}
      {/* A new period starts empty immediately, even when returning to a previously viewed period. */}
      <PeriodMetrics key={period} period={period} />
    </section>
  );
}

function PeriodMetrics({ period }) {
  const [stats, setStats] = useState(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  // EventSource owns automatic reconnects. Manual retries close the previous subscription first.
  useEffect(() => {
    let active = true;
    const stream = new EventSource(`/api/token-saver/stream?period=${period}`);
    stream.onerror = () => {
      if (active) setError("Token Saver stream disconnected.");
    };
    stream.onmessage = (event) => {
      if (!active) return;
      try {
        setStats(readSnapshot(event.data));
        setError("");
      } catch {
        setError("Token Saver returned an invalid metrics snapshot.");
      }
    };
    return () => {
      active = false;
      stream.close();
    };
  }, [period, attempt]);

  return (
    <>
      {error && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-2 text-sm text-dd-warning">
          <span>{error}{stats && " Showing the last available metrics."}</span>
          <Button size="sm" variant="secondary" onClick={() => {
            setError("");
            setStats(null);
            setAttempt((value) => value + 1);
          }}>Retry</Button>
        </div>
      )}
      {stats ? (
        stats.requestsObserved ? <Metrics stats={stats} /> : (
          <EmptyState icon="inbox" title="No Token Saver events yet"
            message="Send a request through DurinDoor after enabling RTK or Headroom." />
        )
      ) : !error && (
        <EmptyState icon="hourglass_top" title="Loading Token Saver metrics" message="Waiting for the aggregate stream." />
      )}
    </>
  );
}

function Metrics({ stats }) {
  const { rtk = {}, headroom = {}, pxpipe = {}, points } = stats;
  const skipReasons = Object.entries(headroom.skipReasons || {}).sort((a, b) => b[1] - a[1]);

  return (
    <>
      <div className="grid grid-cols-2 gap-2 [overflow-wrap:anywhere] xl:grid-cols-4">
        <StatCard icon="data_object" label="RTK bytes saved"
          value={bytes(rtk.bytesSaved)} tone="success"
          hint={`${number(rtk.requestsWithHits)} requests with ${number(rtk.hits)} hits`}
        />
        <StatCard icon="compress" label="Headroom token delta"
          value={number(headroom.tokensSaved)} tone="accent"
          hint={`${number(headroom.compressed)} compressed requests`}
        />
        <StatCard icon="compress" label="Actual payload shrink"
          value={bytes(stats.totals?.actualBytesSaved)}
          hint={`${bytes(headroom.bodyBytesBefore)} → ${bytes(headroom.bodyBytesAfter)} Headroom body`}
        />
        <StatCard icon="skip_next" label="Headroom skipped"
          value={number(headroom.skipped)} tone={headroom.skipped || headroom.phantomSavings ? "warning" : "default"}
          hint={`${number(headroom.phantomSavings)} sub-5% body shrink`}
        />

      </div>
      <SavingsChart points={points} />
      <div className="grid items-start gap-2 lg:grid-cols-2">
        <details className="min-w-0 rounded-dd-lg border border-dd-border bg-dd-surface p-3">
          <summary className="cursor-pointer text-sm font-semibold text-dd-text">
            pxpipe image estimate
          </summary>
          <p className="mt-1 text-xs text-dd-muted">Estimated token savings from image downsizing. Separate from actual bytes.</p>
          <p className="dd-tnum mt-2 break-words text-base font-semibold text-dd-text">{number(pxpipe.tokensSavedEst)}</p>
          <p className="text-xs text-dd-subtle">{number(pxpipe.applied)} requests, {number(pxpipe.imageCount)} images</p>
        </details>
        <details className="min-w-0 rounded-dd-lg border border-dd-border bg-dd-surface p-3">
          <summary className="cursor-pointer text-sm font-semibold text-dd-text">Headroom skip reasons</summary>
          <p className="mt-1 text-xs text-dd-muted">Why Headroom did not compress a request.</p>
          {skipReasons.length ? (
            <ul className="mt-2 space-y-2">
              {skipReasons.map(([reason, count]) => (
                <li key={reason} className="flex items-center justify-between gap-3">
                  <span className="min-w-0 break-words text-[13px] text-dd-muted">{reason}</span>
                  <Badge tone="neutral" size="sm">{number(count)}</Badge>
                </li>
              ))}
            </ul>
          ) : <p className="mt-2 text-[13px] text-dd-muted">No skipped Headroom requests in this period.</p>}
        </details>
      </div>
    </>
  );
}

function SavingsChart({ points }) {
  return (
    <section className="min-w-0 rounded-dd-lg border border-dd-border bg-dd-surface p-3">
      <h2 className="text-sm font-semibold text-dd-text">Actual bytes saved</h2>
      <p className="mb-3 text-xs text-dd-muted">RTK output reduction plus non-negative Headroom body reduction.</p>
      {points.some((point) => point.actualBytesSaved > 0) ? (
        <div className="h-40 sm:h-48" role="img" aria-label="Actual bytes saved per day">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={points} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="tokenSaverBytes" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--dd-accent)" stopOpacity={0.14} />
                  <stop offset="100%" stopColor="var(--dd-accent)" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--dd-border)" vertical={false} />
              <XAxis dataKey="label" axisLine={false} tickLine={false} tickMargin={10} tick={{ fontSize: 11, fill: "var(--dd-text-muted)" }} />
              <YAxis axisLine={false} tickLine={false} tickFormatter={bytes} tick={{ fontSize: 11, fill: "var(--dd-text-muted)" }} width={70} />
              <Tooltip contentStyle={chartTooltipContentStyle} labelStyle={chartTooltipLabelStyle} itemStyle={chartTooltipItemStyle} formatter={(value) => bytes(value)} />
              <Area type="monotone" dataKey="actualBytesSaved" stroke="var(--dd-accent)" fill="url(#tokenSaverBytes)" strokeWidth={2} />
            </AreaChart>
          </ResponsiveContainer>
          <span className="sr-only">Per-day values are displayed on chart hover.</span>
        </div>
      ) : (
        <EmptyState icon="query_stats" title="No actual bytes saved" message="No actual bytes were saved in this period yet." />
      )}
    </section>
  );
}
