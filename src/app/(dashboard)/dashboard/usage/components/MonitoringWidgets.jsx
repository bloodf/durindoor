"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Card } from "@/shared/ui/components/Card.jsx";
import { formatUptime } from "@/shared/utils/usageFormat.js";
import Button from "@/shared/ui/components/Button.jsx";
import { cn } from "@/shared/utils/cn";
import { translate as t } from "@/i18n/runtime";
import { isString } from "@/shared/utils/typeChecks.js";
import api from "@/shared/utils/api";

const REFRESH_MS = 15000;

// Keep usable rows, but never report a broken list as measured inactivity.
function measuredRows(rows, valid) {
  if (!Array.isArray(rows)) return null;
  const usable = rows.filter(valid);
  return rows.length && !usable.length ? null : usable;
}

function formatLastUsed(value) {
  if (!isString(value) && !Number.isFinite(value)) return "—";
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleString() : "—";
}

/** Live runtime and recorded provider health, independent of the usage date filter. */
export default function MonitoringWidgets() {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [auto, setAuto] = useState(true);
  const [lastAt, setLastAt] = useState(null);
  const refresh = useRef(null);

  const load = useCallback(async (signal) => {
    setLoading(true);
    try {
      // Matches the former bare fetch: HTTP errors keep their status without reading the body
      // (skipErrorBody), and every OK body, including 204/205 (parseEmptyJson), goes through
      // json() strictly so its original parse error surfaces instead of an invalid-snapshot error.
      const json = await api.get("/api/monitoring", {
        cache: "no-store", signal, defaultHeaders: false, strictJson: true, skipErrorBody: true, parseEmptyJson: true,
      });
      if (json?.activity?.today === null) throw new Error("Monitoring activity unavailable");
      const activeDetail = measuredRows(json?.runtime?.activeDetail, (row) => Number.isFinite(row?.count));
      const health = measuredRows(json?.health, (row) => isString(row?.id) && row.id.trim());
      if (json?.ok === false || !Number.isFinite(json?.activity?.today?.requests) || !activeDetail || !health) {
        throw new Error("Invalid monitoring snapshot");
      }
      if (signal.aborted) return;
      setData({ ...json, runtime: { ...json.runtime, activeDetail }, health });
      setError("");
      setLastAt(new Date());
    } catch (e) {
      if (!signal.aborted) setError(e?.status !== undefined ? `HTTP ${e.status}` : e?.message || "Failed to load status");
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }, []);

  /** Manual and scheduled reads share one slot. Only a visible, live widget rearms it. */
  useEffect(() => {
    let timer;
    let controller;
    let pending = false;
    const cancel = () => {
      clearTimeout(timer);
      controller?.abort();
      pending = false;
    };
    const read = async () => {
      if (pending || document.hidden) return;
      cancel();
      pending = true;
      controller = new AbortController();
      const { signal } = controller;
      await load(signal);
      if (signal.aborted) return;
      pending = false;
      if (auto && !document.hidden) timer = setTimeout(read, REFRESH_MS);
    };
    const syncVisibility = () => {
      if (auto && !document.hidden) void read();
      else {
        cancel();
        setLoading(false);
      }
    };
    refresh.current = read;
    document.addEventListener("visibilitychange", syncVisibility);
    syncVisibility();
    return () => {
      cancel();
      refresh.current = null;
      document.removeEventListener("visibilitychange", syncVisibility);
    };
  }, [auto, load]);

  const rt = data?.runtime || {};
  const act = data?.activity || {};
  const today = act.today || {};
  const health = data?.health || [];

  const columns = [t("Provider"), t("Requests"), t("Errors"), t("Success rate"), t("Last used")];
  const sqlite = rt.dbEngine === "sqlite";
  const engine = sqlite ? "SQLite" : rt.dbEngine === "postgres" ? "PostgreSQL" : "—";
  const summary = [
    [t("Gateway"), error ? t("Error") : data ? t("Online") : loading ? t("Loading") : "—",
      error ? "text-dd-danger" : data ? "text-dd-success" : ""],
    [t("Gateway latency"), data?.latencyMs != null ? `${data.latencyMs} ms` : "—",
      data?.latencyMs > 1000 ? "text-dd-warning" : ""],
    [t("Activity (24h)"), formatNum(today.requests)],
    [t("Storage"), sqlite && isString(rt.dbSizeLabel) && rt.dbSizeLabel ? rt.dbSizeLabel : engine],
  ];
  const details = [
    [t("Version"), data?.version], [t("Uptime"), formatUptime(rt.processUptimeSec)],
    ["Node", rt.nodeVersion], [t("Memory"), rt.memoryRssMB != null ? `${rt.memoryRssMB} MB` : null],
    [t("Last error"), rt.errorProvider], [t("Prompt tokens"), formatNum(today.promptTokens)],
    [t("Completion tokens"), formatNum(today.completionTokens)], [t("Active providers"), formatNum(today.providers)],
    [t("Models used"), formatNum(today.models)], [t("Providers recorded"), formatNum(health.length)],
    [t("Type"), engine],
    ...(sqlite ? [[t("File"), basename(rt.dbPath)]] : []),
    [t("Data dir"), basename(rt.dataDir)],
    // Leave idle lists in the runtime summary. Rows surface on the first
    // measured activity without an extra click or a second empty panel.
    ...(!rt.activeDetail?.length ? [[t("Active requests"), t("No active requests")]] : []),
    ...(!health.length ? [[t("Provider health (7d)"), t("No provider activity")]] : []),
  ];

  return (
    <Card padding="sm" className="@container flex flex-col gap-3 [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-center justify-between gap-x-1 gap-y-1">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <h2 className="text-sm font-semibold text-dd-text">{t("Monitoring")}</h2>
          {lastAt && <span className="hidden text-xs text-dd-muted @xl:inline">{t("Updated")} {lastAt.toLocaleTimeString()}</span>}
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <Button
            className="@max-xl:px-1"
            size="sm"
            variant="ghost"
            aria-pressed={auto}
            title={auto ? t("Pause live updates") : t("Resume live updates")}
            icon={auto ? "pause" : "play_arrow"}
            onClick={() => setAuto((value) => !value)}
          >
            {auto ? t("Live") : t("Paused")}
          </Button>
          <Button className="@max-xl:px-1" size="sm" variant="ghost" icon="refresh" loading={loading} disabled={loading} onClick={() => refresh.current?.()}>
            {t("Refresh")}
          </Button>
        </div>
      </div>

      {error && (
        <div role="alert" className="flex items-start gap-2 rounded-dd border border-dd-danger bg-dd-surface-2 px-4 py-3 text-dd-danger">
          <span className="material-symbols-outlined mt-0.5 text-[18px]">
            warning
          </span>
          <div className="text-sm">
            <p className="font-medium">{t("Failed to load monitoring status")}</p>
            <p>{error}{data ? " Last received measurements remain visible and may be stale." : " No measurements received."}</p>
          </div>
        </div>
      )}

      <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,8rem),1fr))] gap-2 text-xs">
        {summary.map(([label, value, tone]) => (
          <div key={label}>
            <dt className="text-dd-muted">{label}</dt>
            <dd className={cn("text-base font-semibold tabular-nums", tone || "text-dd-text")}>{value}</dd>
          </div>
        ))}
      </dl>
      {data && <>
        <details className="text-xs text-dd-muted">
          <summary className="cursor-pointer font-medium">{t("Runtime and activity details")}</summary>
          <dl className="mt-2 grid grid-cols-[repeat(auto-fit,minmax(min(100%,13rem),1fr))] gap-x-6 gap-y-1">
            {lastAt && <div className="flex justify-between gap-2 @xl:hidden">
              <dt>{t("Updated")}</dt>
              <dd className="font-medium text-dd-text">{lastAt.toLocaleTimeString()}</dd>
            </div>}
            {details.map(([label, value]) => (
              <div key={label} className="flex justify-between gap-2">
                <dt>{label}</dt>
                <dd className="text-right font-medium text-dd-text">{value || "—"}</dd>
              </div>
            ))}
          </dl>
        </details>
        {rt.activeDetail.length > 0 && (
          <section className="border-t border-dd-border-subtle pt-2">
            <h3 className="mb-1 text-xs font-semibold text-dd-text">{t("Active requests")}</h3>
            <ul className="flex max-h-40 flex-col gap-1 overflow-auto text-xs text-dd-text">
              {rt.activeDetail.map((request, index) => (
                <li key={index} className="flex flex-wrap justify-between gap-2">
                  <span>{[request.provider, request.model, request.account].filter(isString).filter(Boolean).join(" · ") || "—"}</span>
                  <span className="font-mono">{formatNum(request.count)}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
        {health.length > 0 && (
          <section className="min-w-0 border-t border-dd-border-subtle pt-2" role="region" aria-label="Recorded provider health">
            <h3 className="mb-1 text-xs font-semibold text-dd-text">{t("Provider health (7d)")}</h3>
            <div role="region" aria-label="Recorded provider health table" tabIndex={0} className="max-h-72 overflow-auto">
              {/* One table keeps column associations while narrow panels stack each provider's values. */}
              <table className="w-full text-xs text-dd-text @max-xl:block">
                <thead className="text-left text-dd-muted @max-xl:sr-only"><tr>
                  {columns.map((label) => <th scope="col" key={label} className="p-2">{label}</th>)}
                </tr></thead>
                <tbody className="@max-xl:block">{health.map((provider) => (
                  <tr key={provider.id} className="border-t border-dd-border-subtle @max-xl:grid @max-xl:grid-cols-3 @max-xl:gap-1 @max-xl:py-2">
                    <th scope="row" className="text-left font-medium @max-xl:col-span-full @xl:p-2">
                      {(isString(provider.name) && provider.name.trim()) || provider.id}
                    </th>
                    {[
                      formatNum(provider.requests), formatNum(provider.errors),
                      Number.isFinite(provider.successRate) ? `${provider.successRate}%` : "—",
                      formatLastUsed(provider.lastUsed),
                    ].map((value, index) => (
                      <td key={columns[index + 1]} className="font-mono last:font-sans @max-xl:last:col-span-full @xl:p-2">
                        <span aria-hidden="true" className="block font-sans text-dd-muted @xl:hidden">{columns[index + 1]}</span>
                        {value}
                      </td>
                    ))}
                  </tr>
                ))}</tbody>
              </table>
            </div>
          </section>
        )}
      </>}
    </Card>
  );
}

function formatNum(n) {
  if (!Number.isFinite(n)) return "—";
  return n.toLocaleString("en-US");
}

function basename(p) {
  if (!isString(p)) return "";
  return p.split("/").filter(Boolean).pop() || "";
}
