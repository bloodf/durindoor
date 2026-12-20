"use client";

import { useState, useEffect, useMemo } from "react";
import PropTypes from "prop-types";
import Link from "next/link";
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { Card } from "@/shared/ui/components/Card.jsx";
import { chartTooltipContentStyle, chartTooltipLabelStyle, chartTooltipItemStyle } from "@/shared/components/chartTooltip";
import { formatCompactToken } from "@/shared/utils/formatCompact";
import { createLatestRequestGuard } from "@/shared/utils/requestFreshness";
import { get } from "@/shared/utils/api.js";
import Button from "@/shared/ui/components/Button.jsx";
import { isString } from "@/shared/utils/typeChecks.js";

// Chart labels use the same compact units as the other usage surfaces.
export const fmtTokens = (n) => formatCompactToken(n).display;

const fmtCost = (n) => `$${(n || 0).toFixed(4)}`;

/**
 * Upstream #3388: refetch persisted chart data when the stable request count changes.
 * Durin DS: one dual-axis area chart (tokens = `--dd-accent`, cost = `--dd-accent-2`)
 * instead of a tabbed tokens/cost sub-graph switch (golden rule #7). A visually-hidden
 * table mirrors the same series for assistive tech and non-visual consumption.
 */
export default function UsageChart({ period = "7d", refreshKey = 0, gettingStarted = false }) {
  const [response, setResponse] = useState(null);
  const [retryNonce, setRetryNonce] = useState(0);
  const [requestGuard] = useState(createLatestRequestGuard);
  const request = useMemo(() => ({ period, refreshKey, retryNonce }), [period, refreshKey, retryNonce]);
  const loading = response?.request !== request;
  const error = !loading && response.error;
  // Keep a chart visible during a background refresh only for the same period.
  const data = response?.request.period === period ? response.data : [];

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const token = requestGuard.begin();
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const url = `/api/usage/chart?period=${encodeURIComponent(request.period)}&tz=${encodeURIComponent(tz)}`;
    get(url, { signal, defaultHeaders: false, strictJson: true, skipErrorBody: true })
      .then((points) => {
        if (signal.aborted || !token.isCurrent()) return;
        if (!Array.isArray(points) || points.some((point) =>
          !isString(point?.label) || !Number.isFinite(point.tokens) || !Number.isFinite(point.cost))) {
          throw new Error("Invalid usage chart data.");
        }
        setResponse({ request, data: points, error: false });
      })
      .catch(() => {
        if (signal.aborted || !token.isCurrent()) return;
        setResponse((previous) => ({
          request, error: true,
          data: previous?.request.period === request.period ? previous.data : [],
        }));
      });
    return () => {
      controller.abort();
      token.cancel();
    };
  }, [request, requestGuard]);

  const hasData = data.some((d) => d.tokens > 0 || d.cost > 0);

  if (gettingStarted && !hasData && !error && !loading) {
    return (
      <Card padding={false} className="flex h-full min-h-40 flex-col items-start justify-center gap-3 p-4 sm:px-5">
        <div className="space-y-1">
          <h2 className="text-sm font-semibold text-dd-text">Send your first request</h2>
          <p className="text-[13px] text-dd-muted">Connect a provider and try a model in Playground. Tokens and costs will appear here.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-xs font-medium">
          <Link className="inline-flex min-h-dd-control-sm items-center gap-1.5 rounded-dd bg-dd-accent px-3 text-dd-on-accent hover:bg-dd-accent-hover" href="/dashboard/providers">
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">add</span>
            Connect a provider
          </Link>
          <Link href="/dashboard/playground" className="text-dd-accent hover:underline">Open Playground</Link>
        </div>
      </Card>
    );
  }

  return (
    <Card padding={false} className="flex min-w-0 flex-col gap-3 p-3 sm:p-4">
      <div className="flex flex-wrap items-center gap-3 text-xs font-medium text-dd-muted">
        <span className="mr-auto text-[13px] font-semibold text-dd-text">Usage trend</span>
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden="true" className="size-2 rounded-full bg-dd-accent" />
          Tokens
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden="true" className="size-2 rounded-full bg-dd-accent-2" />
          Cost
        </span>
      </div>
      {error ? <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-dd border border-dd-danger/30 p-3 text-dd-danger"><div><p>Unable to load usage chart.</p>{data.length > 0 ? <p className="text-dd-muted">Showing the last loaded chart data.</p> : null}</div><Button variant="secondary" size="sm" onClick={() => setRetryNonce((value) => value + 1)}>Retry chart</Button></div> : null}
      {loading && data.length > 0 ? <p role="status" className="text-dd-muted">Updating usage chart…</p> : null}
      {loading && data.length === 0 ? (
        <div role="status" className="flex min-h-10 items-center justify-center text-[13px] text-dd-muted">Loading…</div>
      ) : error && data.length === 0 ? null : !hasData ? (
        <div className="flex min-h-10 items-center justify-center text-[13px] text-dd-muted">No data for this period</div>
      ) : (
        <>
          <ResponsiveContainer width="100%" height={220}>
            <AreaChart data={data} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="gradTokens" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="var(--dd-accent)" stopOpacity={0.14} />
                  <stop offset="95%" stopColor="var(--dd-accent)" stopOpacity={0} />
                </linearGradient>
                <linearGradient id="gradCost" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="var(--dd-accent-2)" stopOpacity={0.14} />
                  <stop offset="95%" stopColor="var(--dd-accent-2)" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="var(--dd-border)" strokeDasharray="3 3" strokeOpacity={0.6} />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 10, fill: "var(--dd-text-muted)" }}
                tickLine={false}
                axisLine={false}
                interval="preserveStartEnd"
              />
              <YAxis
                yAxisId="tokens"
                tick={{ fontSize: 10, fill: "var(--dd-text-muted)" }}
                tickLine={false}
                axisLine={false}
                tickFormatter={fmtTokens}
                width={56}
              />
              <YAxis
                yAxisId="cost"
                orientation="right"
                tick={{ fontSize: 10, fill: "var(--dd-text-muted)" }}
                tickLine={false}
                axisLine={false}
                tickFormatter={fmtCost}
                width={64}
              />
              <Tooltip
                contentStyle={chartTooltipContentStyle}
                labelStyle={chartTooltipLabelStyle}
                itemStyle={chartTooltipItemStyle}
                formatter={(value, name) =>
                  name === "tokens" ? [fmtTokens(value), "Tokens"] : [fmtCost(value), "Cost"]
                }
              />
              <Area
                isAnimationActive={false}
                yAxisId="tokens"
                type="monotone"
                dataKey="tokens"
                stroke="var(--dd-accent)"
                strokeWidth={2}
                fill="url(#gradTokens)"
                dot={false}
                activeDot={{ r: 4 }}
              />
              <Area
                isAnimationActive={false}
                yAxisId="cost"
                type="monotone"
                dataKey="cost"
                stroke="var(--dd-accent-2)"
                strokeWidth={2}
                fill="url(#gradCost)"
                dot={false}
                activeDot={{ r: 4 }}
              />
            </AreaChart>
          </ResponsiveContainer>
          <dl className="sr-only" aria-label="Usage totals per interval">
            {data.map((point, index) => (
              <div key={`${index}:${point.label}`}>
                <dt>{point.label}</dt>
                <dd>{fmtTokens(point.tokens)} tokens, {fmtCost(point.cost)}</dd>
              </div>
            ))}
          </dl>
        </>
      )}
    </Card>
  );
}

UsageChart.propTypes = {
  gettingStarted: PropTypes.bool,
  period: PropTypes.string,
  refreshKey: PropTypes.number,
};
