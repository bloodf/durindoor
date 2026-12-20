"use client";

import { isString } from "@/shared/utils/typeChecks.js";
import { requestSettings } from "@/store/settingsStore";
import api from "@/shared/utils/api";

import { useState, useEffect, useCallback, useRef } from "react";
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";
import SetupDiagnosticCard from "@/shared/components/SetupDiagnosticCard";
import ReauthDialog from "@/shared/components/ReauthDialog.jsx";
import { usePasswordPrompt } from "@/shared/hooks/usePasswordPrompt";
import { chartTooltipContentStyle, chartTooltipLabelStyle, chartTooltipItemStyle } from "@/shared/components/chartTooltip";
import { usePagination } from "@/shared/hooks/usePagination";
import { Badge } from "@/shared/ui/components/Badge.jsx";
import Button from "@/shared/ui/components/Button.jsx";
import DataTable from "@/shared/ui/components/DataTable.jsx";
import PageHeader from "@/shared/ui/components/PageHeader.jsx";
import StatCard, { StatGroup } from "@/shared/ui/components/StatCard.jsx";
import SummaryPeriod from "../SummaryPeriod.jsx";
import Toggle from "@/shared/ui/components/Toggle.jsx";

const fmtTokens = (n) => !Number.isFinite(n) ? "—" : n >= 1000000 ? `${(n / 1000000).toFixed(2)}M` : n >= 1000 ? `${(n / 1000).toFixed(1)}K` : String(n || 0);
const REASON_LABELS = { disabled: "Disabled", missing_proxy_URL: "Missing proxy URL", missing_request_body: "Missing request body", "skipped:_openai-responses_tool/reasoning_input_is_not_safe_to_compress": "Unsafe responses input", unsupported_: "Unsupported request shape", "request_failed:_": "Request failed", "proxy_returned_HTTP_": "Proxy error", "proxy_response_missing_": "Proxy response missing", "proxy_response_did_not_": "Proxy response invalid", "proxy_response_has_": "Proxy response invalid", unexpected_error: "Unexpected error", skipped: "Skipped" };
const ERROR_REASON_PREFIXES = ["request_failed:", "proxy_returned_HTTP_", "proxy_response_missing_", "proxy_response_did_not_", "proxy_response_has_", "unexpected_error"];
function reasonLabel(reason) { if (!reason || !isString(reason)) return "—"; const exact = REASON_LABELS[reason]; if (exact) return exact; const prefix = Object.keys(REASON_LABELS).find((key) => key.endsWith("_") && reason.startsWith(key.slice(0, -1))); return prefix ? REASON_LABELS[prefix] : reason; }
function isErrorReason(reason) { return isString(reason) && ERROR_REASON_PREFIXES.some((prefix) => reason?.startsWith(prefix)); }

const STATUS_URL = "/api/headroom/status";
const STATS_URL = "/api/headroom/stats";
const STATUS_OPTIONS = { headers: { "Cache-Control": "no-store" } };

/**
 * Read one Headroom payload through the shared JSON client.
 *
 * Any HTTP response resolves to `{ ok, data }` without reading the error body
 * (`skipErrorBody: true`). Network failures and unparsable bodies, including
 * empty 204/205 ones, still reject. A JSON null stays null.
 */
async function readHeadroom(url, options) {
  try {
    const data = await api.get(url, { ...options, defaultHeaders: false, strictJson: true, parseEmptyJson: true, skipErrorBody: true });
    return { ok: true, data };
  } catch (error) {
    // Only HTTP failures carry a status.
    if (error?.status === undefined) throw error;
    return { ok: false, data: error.body };
  }
}

export default function HeadroomClient() {
  const [loadError, setLoadError] = useState(false);
  const [settingsReady, setSettingsReady] = useState(false);
  const [settings, setSettings] = useState({ headroomEnabled: false, headroomCompressUserMessages: false });
  const persistedSettings = useRef(settings);
  const [stats, setStats] = useState(null);
  const [status, setStatus] = useState({ installed: false, running: false, loading: true });
  const [windowId, setWindowId] = useState("last7d");
  const [diagnostic, setDiagnostic] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const applyStatus = useCallback((data) => {
    if (data?.ok === false && data.diagnostic) {
      setDiagnostic(data.diagnostic);
      setStatus({ installed: false, running: false, loading: false });
    } else {
      setDiagnostic(null);
      setStatus(data);
    }
  }, []);

  const applySettings = useCallback((data) => {
    const next = {
      headroomEnabled: !!data.headroomEnabled,
      headroomCompressUserMessages: !!data.headroomCompressUserMessages,
    };
    setSettings(next);
    persistedSettings.current = next;
    setSettingsReady(true);
  }, []);

  // Both responses must succeed before updating status. A malformed stats
  // body leaves the new status and previous stats visible.
  const refreshStats = useCallback(async () => {
    setLoading(true);
    try {
      const [statusRead, statsRes] = await Promise.all([readHeadroom(STATUS_URL, STATUS_OPTIONS), fetch(STATS_URL)]);
      if (!statusRead.ok || !statsRes.ok) throw new Error("Headroom data unavailable");
      applyStatus(statusRead.data);
      setStats(await statsRes.json());
      setLoadError(false);
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, [applyStatus]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const [settingsRes, statusRead, statsRead] = await Promise.all([
          requestSettings(STATUS_OPTIONS),
          readHeadroom(STATUS_URL, STATUS_OPTIONS),
          readHeadroom(STATS_URL),
        ]);
        if (!settingsRes.ok || !statusRead.ok || !statsRead.ok) throw new Error("Headroom data unavailable");
        const settingsData = await settingsRes.json();
        if (cancelled) return;
        applySettings(settingsData);
        applyStatus(statusRead.data);
        setStats(statsRead.data);
        setLoadError(false);
      } catch {
        if (!cancelled) setLoadError(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => { cancelled = true; };
  }, [applySettings, applyStatus]);

  // Both Refresh and Retry must reload missing settings. A stats-only
  // refresh cannot make the initial defaults safe to edit.
  const retryLoad = async () => {
    if (loading || saving) return;
    if (!settingsReady) {
      setLoading(true);
      try {
        const response = await requestSettings(STATUS_OPTIONS);
        if (!response.ok) throw new Error("Settings unavailable");
        applySettings(await response.json());
      } catch {
        setLoadError(true);
        setLoading(false);
        return;
      }
    }
    await refreshStats();
  };
  const { confirmPassword, prompt: reauth } = usePasswordPrompt();
  const [saveError, setSaveError] = useState("");
  const locked = saving || loading || !settingsReady;
  async function saveSetting(key, value) {
    if (locked) return;
    const patchValue = { [key]: value };
    setSaving(true);
    setSaveError("");
    setSettings((current) => ({ ...current, ...patchValue }));
    try {
      const res = await requestSettings({
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patchValue),
        confirmPassword,
      });
      if (!res.ok) throw new Error((await res.json())?.error || "Headroom setting could not be saved.");
      persistedSettings.current = { ...persistedSettings.current, ...patchValue };
      if (key === "headroomEnabled") await refreshStats();
    } catch (error) {
      setSettings(persistedSettings.current);
      setSaveError(error.message || "Headroom setting could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  const w = stats?.windows?.[windowId];
  const statusLabel = !status || (loadError && status.loading) ? "—" : status.loading ? "Loading…" : status.running ? "Running" : status.installed ? "Stopped" : "Not installed";
  const timeline = Array.isArray(stats?.timeline) ? stats.timeline.filter((entry) => isString(entry?.date)) : [];
  const history = usePagination({ items: Array.isArray(stats?.recent) ? stats.recent.filter(Boolean) : [], pageSize: 20 });
  const hasChart = timeline.some((point) => point.requests > 0 || point.tokensSaved > 0);
  // A failed refresh can retain metrics even when the status is fresh. Exclude empty summaries.
  const hasMetrics = hasChart || history.totalItems > 0 ||
    [w?.requests, w?.compressed, w?.bypassed, w?.tokensSaved, w?.errors, w?.avgCompressionMs,
      stats?.windows?.all?.requests].some(Number.isFinite);
  const columns = [{ key: "time", label: "Time", rowHeader: true, render: (ev) => new Date(ev.ts).toLocaleString() }, { key: "model", label: "Provider / Model", render: (ev) => ev.provider ? `${ev.provider} / ${ev.model}` : "—" }, { key: "result", label: "Result", render: (ev) => ev.applied ? <Badge tone="success" size="sm">Compressed</Badge> : <Badge tone={isErrorReason(ev.reason) ? "danger" : "neutral"} size="sm">{reasonLabel(ev.reason)}</Badge> }, { key: "tokensBefore", label: "Tokens before", align: "right", mono: true, render: (ev) => fmtTokens(ev.tokensBefore) }, { key: "tokensSaved", label: "Tokens saved", align: "right", mono: true, render: (ev) => fmtTokens(ev.tokensSaved) }];
  return (
    <div className="mx-auto flex w-full min-w-0 max-w-7xl flex-col gap-4 text-dd-text">
      <PageHeader icon="compress" title="Headroom" subtitle="Review context compression before requests reach providers."
        actions={<>
          <a href={`${process.env.NEXT_PUBLIC_BASE_PATH || ""}/dashboard/token-saver/settings`}
            className="inline-flex min-h-dd-control-sm items-center gap-1.5 rounded-dd px-2 text-[13px] font-medium text-dd-accent hover:bg-dd-accent-soft">
            <span aria-hidden="true" className="material-symbols-outlined text-[18px]">settings</span>
            Token Saver settings
          </a>
          <Button variant="secondary" size="sm" icon="refresh" loading={loading} disabled={saving} onClick={retryLoad}>Refresh</Button>
        </>} />
      {loadError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-dd-danger">
          <span>Headroom data could not be loaded.{hasMetrics && " Showing previous metrics."}</span>
          <Button variant="secondary" size="sm" disabled={loading || saving} onClick={retryLoad}>Retry</Button>
        </div>
      )}
      {diagnostic && <SetupDiagnosticCard diagnostic={diagnostic} onRetry={retryLoad} />}
      <section className="grid gap-3 rounded-dd-lg border border-dd-border bg-dd-surface p-3 lg:grid-cols-2 lg:gap-5">
        <Toggle label="Enable Headroom" checked={settings.headroomEnabled}
          description={!settingsReady ? "Waiting for settings." : status?.running ? "Compress outgoing chat through the proxy." : "The proxy is unavailable. It starts with DurinDoor."}
          onChange={(value) => saveSetting("headroomEnabled", value)} disabled={locked || !status?.running} />
        <Toggle label="Compress user messages" description="Include user turns alongside system and tool context."
          checked={settings.headroomCompressUserMessages} onChange={(value) => saveSetting("headroomCompressUserMessages", value)}
          disabled={locked} />
      </section>
      {saveError && <p role="alert" className="text-xs text-dd-danger">{saveError}</p>}
      <SummaryPeriod label="Summary period" value={windowId} onChange={setWindowId} />
      <StatGroup aria-label="Headroom status summary">
        <StatCard icon="power" label="Status" value={statusLabel} tone={status?.running ? "success" : "default"} />
        <StatCard label="Total requests" value={fmtTokens(w?.requests)}
          hint={windowId !== "all" && stats?.windows?.all?.requests != null ? `All time: ${fmtTokens(stats.windows.all.requests)}` : undefined} />
        <StatCard label="Compressed" value={fmtTokens(w?.compressed)} hint={w?.bypassed != null ? `${fmtTokens(w.bypassed)} bypassed` : undefined} />
        <StatCard label="Tokens saved" value={fmtTokens(w?.tokensSaved)} tone="success"
          hint={w?.tokensBefore > 0 && w.savedPct != null ? `${w.savedPct}% of ${fmtTokens(w.tokensBefore)}` : undefined} />
        <StatCard label="Errors" value={fmtTokens(w?.errors)} tone={w?.errors ? "danger" : "default"} />
        <StatCard label="Avg latency" value={w?.avgCompressionMs != null ? `${w.avgCompressionMs}ms` : "—"} />
      </StatGroup>
      <p className="text-xs text-dd-muted">Headroom reports saved tokens. Provider billing may differ.</p>
      {hasChart && (
        <section className="min-w-0 rounded-dd-lg border border-dd-border bg-dd-surface p-3">
          <h2 className="mb-3 text-sm font-semibold text-dd-text">Tokens saved per day · Last 30 days</h2>
          <div className="h-52" role="img" aria-label="Tokens saved per day chart">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={timeline}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--dd-border)" vertical={false} />
                <XAxis dataKey="date" tick={{ fontSize: 12, fill: "var(--dd-text-muted)" }} tickFormatter={(date) => date.slice(5)} />
                <YAxis tick={{ fontSize: 12, fill: "var(--dd-text-muted)" }} tickFormatter={fmtTokens} />
                <Tooltip contentStyle={chartTooltipContentStyle} labelStyle={chartTooltipLabelStyle}
                  itemStyle={chartTooltipItemStyle} formatter={(value) => [fmtTokens(value), "Tokens saved"]} labelFormatter={(label) => `Date: ${label}`} />
                <Area type="monotone" dataKey="tokensSaved" stroke="var(--dd-accent)" fill="var(--dd-accent)" fillOpacity={0.15} strokeWidth={2} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>
      )}
      {(!loadError || stats) && (
        <DataTable columns={columns} rows={history.pageItems} keyFn={(ev, i) => `${ev.ts}-${(history.page - 1) * history.pageSize + i}`}
          caption="Recent Headroom compression events" density="compact" loading={loading}
          emptyState={{ icon: "inbox", title: "No events recorded", message: "Events appear after Headroom processes requests." }}
          pagination={{
            page: history.page, pageCount: history.totalPages, total: history.totalItems,
            rowsLabel: `${history.totalItems} recent events`, onPage: history.setPage,
            rowsPerPage: history.pageSize, onRowsPerPageChange: history.setPageSize,
          }} />
      )}
      <ReauthDialog prompt={reauth} />
    </div>
  );
}
