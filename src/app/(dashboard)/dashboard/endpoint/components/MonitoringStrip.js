"use client";

import { useEffect, useState } from "react";
import { Card } from "@/shared/ui/components/Card.jsx";
import { formatUptime } from "@/shared/utils/usageFormat.js";
import Disclosure from "@/shared/ui/components/Disclosure.jsx";
import api from "@/shared/utils/api.js";
import { cn } from "@/shared/utils/cn";

const POLL_MS = 10000;

/** Keep live activity in view. Expand the two lists to inspect individual requests or providers. */
export default function MonitoringStrip() {
  const [data, setData] = useState(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    let revision = 0;
    const load = async () => {
      if (document.hidden) return;
      const request = ++revision;
      try {
        // A non-OK body is never read. Any 2xx body is parsed strictly, so an empty
        // (including 204/205) or malformed reply is an error, while JSON null is data.
        const json = await api.get("/api/monitoring", {
          cache: "no-store",
          defaultHeaders: false,
          skipErrorBody: true,
          strictSuccessJson: true,
          parseEmptyJson: true,
        });
        if (request !== revision) return;
        setData(json);
        setErr("");
      } catch (e) {
        if (request !== revision) return;
        // Only HTTP failures from the shared client carry a status.
        setErr(e?.status !== undefined ? `HTTP ${e.status}` : e?.message || "Failed to load activity");
      }
    };
    load();
    const t = setInterval(load, POLL_MS);
    document.addEventListener("visibilitychange", load);
    return () => {
      revision++;
      clearInterval(t);
      document.removeEventListener("visibilitychange", load);
    };
  }, []);

  const rt = data?.runtime || {};
  const health = Array.isArray(data?.health) ? data.health.filter(Boolean) : [];
  const recent = Array.isArray(data?.activity?.recent) ? data.activity.recent.filter(Boolean).slice(0, 8) : [];
  const errors = health.reduce((sum, item) => sum + (Number(item.errors) || 0), 0);
  const failed = recent.filter((item) => !isOk(item.status)).length;

  return (
    <div className="flex flex-col gap-4">
      {err && (
        <div className="flex items-start gap-2 rounded-lg border border-dd-danger/30 bg-dd-danger/10 px-2 py-2 text-sm text-dd-danger">
          <span className="material-symbols-outlined text-[16px]">warning</span>
          <span>{err}</span>
        </div>
      )}

      <Card padding="none" className="px-4">
        <div className="flex min-w-0 flex-wrap items-center gap-x-5 gap-y-2 py-3">
          <h2 className="me-auto text-sm font-semibold text-dd-text">Active Requests</h2>
          <Metric label="Active" value={formatNum(rt.activeRequests)} />
          <Metric label="Memory" value={rt.memoryRssMB != null ? `${rt.memoryRssMB} MB` : "—"} />
          <Metric label="Uptime" value={formatUptime(rt.processUptimeSec)} />
        </div>
        <Disclosure
          title="Provider Health"
          icon="health_and_safety"
          className="border-t border-dd-border-subtle"
          summary={<>{health.length} {health.length === 1 ? "provider" : "providers"} · 7 days{errors > 0 && <span className="text-dd-danger"> · {formatNum(errors)} {errors === 1 ? "error" : "errors"}</span>}</>}
        >
          {health.length === 0 ? (
            <p className="px-2 py-2 text-xs text-dd-muted">
              No provider activity recorded yet.
            </p>
          ) : (
            <div role="region" aria-label="Provider health" tabIndex={0} className="overflow-x-auto">
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="border-b border-dd-border-subtle text-left text-xs text-dd-muted">
                    <th className="px-2 py-2 font-semibold">Provider</th>
                    <th className="px-2 py-2 text-right font-semibold">Requests</th>
                    <th className="px-2 py-2 text-right font-semibold">Errors</th>
                    <th className="px-2 py-2 text-right font-semibold">Success</th>
                    <th className="px-2 py-2 text-right font-semibold">Last Used</th>
                  </tr>
                </thead>
                <tbody>
                  {health.slice(0, 10).map((p) => (
                    <tr
                      key={p.id}
                      className="border-b border-dd-border-subtle/50 last:border-0 hover:bg-dd-surface-2/50"
                    >
                      <td className="px-2 py-2 font-medium text-dd-text" title={p.id}>
                        {p.name}
                      </td>
                      <td className="px-2 py-2 text-right tabular-nums text-dd-muted">
                        {formatNum(p.requests)}
                      </td>
                      <td
                        className={cn(
                          "px-2 py-2 text-right tabular-nums",
                          p.errors > 0 ? "text-dd-danger" : "text-dd-muted"
                        )}
                      >
                        {formatNum(p.errors)}
                      </td>
                      <td className="px-2 py-2 text-right">
                        <SuccessBadge rate={p.successRate} />
                      </td>
                      <td className="px-2 py-2 text-right text-xs text-dd-muted">
                        {formatWhen(p.lastUsed)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {health.length > 10 && (
                <p className="border-t border-dd-border-subtle/50 px-2 py-2 text-xs text-dd-muted">
                  +{health.length - 10} more providers, see the Monitoring page
                </p>
              )}
            </div>
          )}
        </Disclosure>
        <Disclosure
          title="Recent Requests"
          icon="receipt_long"
          className="border-t border-dd-border-subtle"
          summary={<>{recent.length} {recent.length === 1 ? "request" : "requests"}{failed > 0 && <span className="text-dd-danger"> · {failed} failed</span>}</>}
        >
          {recent.length === 0 ? (
            <p className="px-2 py-2 text-xs text-dd-muted">
              No request logs yet.
            </p>
          ) : (
            <ul>
              {recent.map((l, i) => (
                <li
                  key={i}
                  className="flex items-center gap-3 border-b border-dd-border-subtle/50 px-2 py-2 text-sm last:border-0"
                >
                  <span
                    className={cn(
                      "material-symbols-outlined shrink-0 text-[16px]",
                      isOk(l.status) ? "text-dd-success" : "text-dd-danger"
                    )}
                  >
                    {isOk(l.status) ? "check_circle" : "cancel"}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-dd-text">
                    <span className="text-dd-muted">{l.provider}</span>
                    {l.provider && l.model ? " · " : ""}
                    <span className="font-mono text-xs">{l.model}</span>
                  </span>
                  <span className="shrink-0 text-xs text-dd-muted">
                    {formatWhen(l.timestamp)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Disclosure>
      </Card>
    </div>
  );
}

function Metric({ label, value }) {
  return (
    <span className="inline-flex items-baseline gap-1.5 text-xs text-dd-muted">
      {label}
      <span className="text-[13px] font-semibold tabular-nums text-dd-text">{value}</span>
    </span>
  );
}

function SuccessBadge({ rate }) {
  if (rate === null || rate === undefined) {
    return <span className="text-xs text-dd-muted">—</span>;
  }
  const good = rate >= 95;
  const mid = rate >= 80;
  return (
    <span
      className={cn(
        "inline-flex items-center rounded px-2 py-0.5 text-xs font-semibold tabular-nums",
        // Semantic tokens meet AA contrast in both themes.
        good && "bg-dd-success/10 text-dd-success",
        !good && mid && "bg-dd-warning/10 text-dd-warning",
        !good && !mid && "bg-dd-danger/10 text-dd-danger"
      )}
    >
      {rate}%
    </span>
  );
}

function isOk(status) {
  const s = String(status || "").toLowerCase();
  return s === "ok" || s === "success" || /^2\d{2}$/.test(s) || s === "";
}

function formatNum(n) {
  if (n === null || n === undefined) return "0";
  return Number(n).toLocaleString("en-US");
}

function formatWhen(ts) {
  if (!ts) return "—";

  // 9Router logs use "dd-mm-yyyy HH:MM:SS" (not ISO).
  const m = /^(\d{2})-(\d{2})-(\d{4})[ T](\d{2}):(\d{2}):(\d{2})$/.exec(String(ts).trim());
  let d;
  if (m) {
    d = new Date(
      Number(m[3]),
      Number(m[2]) - 1,
      Number(m[1]),
      Number(m[4]),
      Number(m[5]),
      Number(m[6])
    );
  } else {
    d = new Date(ts);
  }

  if (Number.isNaN(d.getTime())) return String(ts).slice(0, 16);

  try {
    const diff = (Date.now() - d.getTime()) / 1000;
    if (diff < 0) return d.toLocaleDateString();
    if (diff < 60) return "just now";
    if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
    if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
    return d.toLocaleDateString();
  } catch {
    return "—";
  }
}
