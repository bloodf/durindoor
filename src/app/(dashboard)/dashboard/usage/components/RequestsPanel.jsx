"use client";

import { useCallback, useMemo, useState, useSyncExternalStore } from "react";
import { Card } from "@/shared/ui/components/Card.jsx";
import EmptyState from "@/shared/ui/components/EmptyState.jsx";
import Tabs from "@/shared/ui/components/Tabs.jsx";
import { StatusDot } from "@/shared/ui/components/StatusDot.jsx";
import { formatCompactToken } from "@/shared/utils/formatCompact";
import { isString } from "@/shared/utils/typeChecks";

const ENDED_VISIBILITY_MS = 15_000;
const EMPTY = [];
const serverTime = () => null;

function timestampMs(value) {
  if (Number.isFinite(value)) return value;
  return isString(value) || value instanceof Date ? new Date(value).getTime() : NaN;
}

/** Only wake when a visible relative label changes or a completed session expires. */
export function nextActivityDelay(now, recent, rows) {
  let next = Infinity;
  for (const row of rows) {
    if (!recent && row.status === "active") continue;
    const age = now - timestampMs(recent ? row.timestamp : row.completedAt);
    if (!Number.isFinite(age)) continue;
    const unit = age < 60_000 ? 1_000 : age < 3_600_000 ? 60_000 : age < 86_400_000 ? 3_600_000 : 86_400_000;
    const delay = recent
      ? age < 0 ? 1_000 - age : unit - (age % unit)
      : ENDED_VISIBILITY_MS - age;
    if (delay > 0) next = Math.min(next, delay);
  }
  return next === Infinity ? null : Math.min(2_147_483_647, Math.ceil(next));
}

function createClock() {
  let now = Date.now();
  return { read: () => now, tick: () => { now = Date.now(); } };
}

function useActivityClock(recent, rows) {
  const [clock] = useState(createClock);
  const subscribe = useCallback((notify) => {
    if (!rows.length) return () => {};
    let timer;
    const update = () => {
      clearTimeout(timer);
      if (document.hidden) return;
      clock.tick();
      const delay = nextActivityDelay(clock.read(), recent, rows);
      if (delay !== null) timer = setTimeout(update, delay);
      notify();
    };
    update();
    document.addEventListener("visibilitychange", update);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, [clock, recent, rows]);
  return useSyncExternalStore(subscribe, clock.read, serverTime);
}

function timeAgo(timestamp, now) {
  if (now === null) return "—";
  const seconds = Math.max(0, Math.floor((now - timestampMs(timestamp)) / 1000));
  if (!Number.isFinite(seconds)) return "—";
  if (seconds < 60) return `${seconds}s ago`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  return `${Math.floor(seconds / 86400)}d ago`;
}

function tokens(value, formatToken) {
  const compact = formatToken(value);
  return <span role="img" className="dd-tnum" title={compact.title} aria-label={compact.title}>{compact.display}</span>;
}

/** Prompt tokens are cache-inclusive, so cached / prompt is the hit rate (capped at 100). */
export function cacheHitRate(request) {
  if (!request?.cachedTokens || !request?.promptTokens) return 0;
  return Math.min(100, Math.round((request.cachedTokens / request.promptTokens) * 100));
}

export default function RequestsPanel({ recentRequests = EMPTY, activeSessions = EMPTY, formatToken = formatCompactToken }) {
  const [tab, setTab] = useState("recent");
  const recent = tab === "recent";
  const now = useActivityClock(recent, recent ? recentRequests : activeSessions);
  const visibleSessions = useMemo(
    () => activeSessions.filter((session) => {
      if (session.status === "active") return true;
      const completedAtMs = timestampMs(session.completedAt);
      return !Number.isFinite(completedAtMs) || now - completedAtMs < ENDED_VISIBILITY_MS;
    }),
    [activeSessions, now],
  );
  const rows = recent ? recentRequests : visibleSessions;
  const activeCount = visibleSessions.filter((session) => session.status === "active").length;
  return (
    <Card padding={false} className="flex max-h-72 min-w-0 flex-col overflow-hidden">
      <Tabs
        tabs={[{ value: "recent", label: "Recent requests" }, { value: "sessions", label: "Sessions", count: activeCount || undefined }]}
        value={tab}
        onChange={setTab}
        className="shrink-0"
      />
      {rows.length ? (
        <ul aria-label={recent ? "Recent requests" : "Active sessions"} className="min-h-0 divide-y divide-dd-border-subtle overflow-y-auto">
          {rows.map((row, index) => {
            const accepted = recent && row.status === "accepted";
            const success = recent ? !row.status || row.status === "ok" || row.status === "success" : row.status === "active";
            const tone = accepted ? "warning" : success ? "success" : recent || row.status === "error" ? "danger" : "neutral";
            const name = recent ? row.model : row.clientId;
            const subline = recent ? row.keyName || "Local (No API Key)" : [row.model, row.provider].filter(Boolean).join(" · ");
            return (
              <li key={row.requestId ?? `${row.timestamp ?? row.clientId}-${index}`} className="flex min-w-0 items-start gap-2 px-3 py-2.5">
                <StatusDot className="mt-1.5 shrink-0" tone={tone} pulse={!recent && success}
                  title={accepted ? "Provider accepted the job; outcome not observed" : row.status || "Success"} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-medium text-dd-text" title={name}>{name || "—"}</p>
                  <p className="truncate text-xs text-dd-muted" title={subline}>
                    {accepted ? <span className="text-dd-warning">Accepted · </span> : null}
                    {recent && row.cachedTokens > 0 ? `${timeAgo(row.timestamp, now)} · ` : null}{subline}
                  </p>
                </div>
                <div className="dd-tnum shrink-0 text-right text-xs leading-5">
                  <p title="Input / output tokens" className="text-dd-text">
                    {row.promptTokens != null || row.completionTokens != null
                      ? <>{tokens(row.promptTokens, formatToken)} / {tokens(row.completionTokens, formatToken)}</> : "—"}
                  </p>
                  {recent ? (
                    <p className="text-dd-muted">
                      {row.cachedTokens > 0 ? (
                        <span title={`Cache read tokens · ${cacheHitRate(row)}% of input`}>
                          Cache {tokens(row.cachedTokens, formatToken)} · {cacheHitRate(row)}%
                        </span>
                      ) : timeAgo(row.timestamp, now)}
                    </p>
                  ) : <p className="capitalize text-dd-muted">{row.status}</p>}
                </div>
              </li>
            );
          })}
        </ul>
      ) : <EmptyState icon="inbox" title={recent ? "No requests yet" : "No active sessions"} />}
    </Card>
  );
}
