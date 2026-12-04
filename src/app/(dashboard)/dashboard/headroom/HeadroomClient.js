"use client";

import { requestSettings } from "@/store/settingsStore";
import api from "@/shared/utils/api";

import { useState, useEffect, useCallback, useRef } from "react";
import { useUiV5 } from "@/shared/ui/v5/production/uiVersion.js";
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
import StatCard from "@/shared/ui/components/StatCard.jsx";
import Tabs from "@/shared/ui/components/Tabs.jsx";
import Toggle from "@/shared/ui/components/Toggle.jsx";

const fmtTokens = (n) => n >= 1000000 ? `${(n / 1000000).toFixed(2)}M` : n >= 1000 ? `${(n / 1000).toFixed(1)}K` : String(n || 0);
const WINDOW_TABS = [{ id: "today", label: "Today" }, { id: "yesterday", label: "Yesterday" }, { id: "last7d", label: "7 days" }, { id: "last30d", label: "30 days" }, { id: "all", label: "All time" }];
const REASON_LABELS = { disabled: "Disabled", missing_proxy_URL: "Missing proxy URL", missing_request_body: "Missing request body", "skipped:_openai-responses_tool/reasoning_input_is_not_safe_to_compress": "Unsafe responses input", unsupported_: "Unsupported request shape", "request_failed:_": "Request failed", "proxy_returned_HTTP_": "Proxy error", "proxy_response_missing_": "Proxy response missing", "proxy_response_did_not_": "Proxy response invalid", "proxy_response_has_": "Proxy response invalid", unexpected_error: "Unexpected error", skipped: "Skipped" };
const ERROR_REASON_PREFIXES = ["request_failed:", "proxy_returned_HTTP_", "proxy_response_missing_", "proxy_response_did_not_", "proxy_response_has_", "unexpected_error"];
function reasonLabel(reason) { if (!reason) return "—"; const exact = REASON_LABELS[reason]; if (exact) return exact; const prefix = Object.keys(REASON_LABELS).find((key) => key.endsWith("_") && reason.startsWith(key.slice(0, -1))); return prefix ? REASON_LABELS[prefix] : reason; }
function isErrorReason(reason) { return ERROR_REASON_PREFIXES.some((prefix) => reason?.startsWith(prefix)); }

const STATUS_URL = "/api/headroom/status";
const STATS_URL = "/api/headroom/stats";
const STATUS_OPTIONS = { headers: { "Cache-Control": "no-store" } };

/**
 * Read one Headroom payload through the shared JSON client.
 *
 * Any HTTP response resolves to `{ ok, data }` so the caller keeps its status
 * branch: the legacy page renders the body of a failed response, while v5
 * rejects the load and never reads that body. Network failures and unparsable
 * bodies, including empty 204/205 ones, still reject. A JSON null stays null.
 */
async function readHeadroom(url, options) {
  const skipErrorBody = globalThis.document?.documentElement.dataset.ui === "v5";
  try {
    const data = await api.get(url, { ...options, defaultHeaders: false, strictJson: true, parseEmptyJson: true, skipErrorBody });
    return { ok: true, data };
  } catch (error) {
    // Only HTTP failures carry a status.
    if (error?.status === undefined) throw error;
    return { ok: false, data: error.body };
  }
}

export default function HeadroomClient() {
  const v5 = useUiV5();
  const [loadError, setLoadError] = useState(false);
  const [settingsLoadError, setSettingsLoadError] = useState(false);
  const [settings, setSettings] = useState({ headroomEnabled: false, headroomCompressUserMessages: false });
  const persistedSettings = useRef(settings);
  const [stats, setStats] = useState(null);
  const [status, setStatus] = useState({ installed: false, running: false, loading: true });
  const [windowId, setWindowId] = useState("last7d");
  const [diagnostic, setDiagnostic] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  // The stats read here stays a raw fetch: both requests must answer before anything
  // is applied, but the status is applied before the stats body is read, so a bad
  // stats body keeps the fresh status. `api.get` cannot separate those two phases.
  const refreshStats = useCallback(async () => { setLoading(true); try { const [statusRead, statsRes] = await Promise.all([readHeadroom(STATUS_URL, STATUS_OPTIONS), fetch(STATS_URL)]); if (globalThis.document?.documentElement.dataset.ui === "v5" && (!statusRead.ok || !statsRes.ok)) throw new Error("Headroom data unavailable"); const statusData = statusRead.data; if (statusData && statusData.ok === false && statusData.diagnostic) { setDiagnostic(statusData.diagnostic); setStatus({ installed: false, running: false, loading: false }); } else { setDiagnostic(null); setStatus(statusData); } setStats(await statsRes.json()); setLoadError(false); } catch { setLoadError(true); } finally { setLoading(false); } }, []);
  useEffect(() => { let cancelled = false; const load = async () => { try { const [settingsRes, statusRead, statsRead] = await Promise.all([requestSettings( { headers: { "Cache-Control": "no-store" } }), readHeadroom(STATUS_URL, STATUS_OPTIONS), readHeadroom(STATS_URL)]); if (globalThis.document?.documentElement.dataset.ui === "v5" && (!settingsRes.ok || !statusRead.ok || !statsRead.ok)) throw new Error("Headroom data unavailable"); const settingsData = await settingsRes.json(); const statusData = statusRead.data; const statsData = statsRead.data; if (cancelled) return; const next = { headroomEnabled: !!settingsData.headroomEnabled, headroomCompressUserMessages: !!settingsData.headroomCompressUserMessages }; setSettings(next); persistedSettings.current = next; if (statusData && statusData.ok === false && statusData.diagnostic) { setDiagnostic(statusData.diagnostic); setStatus({ installed: false, running: false, loading: false }); } else { setDiagnostic(null); setStatus(statusData); } setStats(statsData); setLoadError(false); } catch { if (!cancelled) { setLoadError(true); setSettingsLoadError(true); } } finally { if (!cancelled) setLoading(false); } }; load(); return () => { cancelled = true; }; }, []);
  // A failed initial load also needs settings, which the normal refresh does not fetch.
  const retryLoad = async () => {
    if (settingsLoadError) {
      try {
        const response = await requestSettings( { headers: { "Cache-Control": "no-store" } });
        if (!response.ok) throw new Error("Settings unavailable");
        const data = await response.json();
        const next = { headroomEnabled: !!data.headroomEnabled, headroomCompressUserMessages: !!data.headroomCompressUserMessages };
        setSettings(next); persistedSettings.current = next; setSettingsLoadError(false);
      } catch { setLoadError(true); return; }
    }
    await refreshStats();
  };
  const { confirmPassword, prompt: reauth } = usePasswordPrompt();
  const [saveError, setSaveError] = useState("");
  const patch = async (patchValue) => { setSaving(true); setSaveError(""); try { const res = await requestSettings( { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patchValue), confirmPassword }); if (!res.ok) throw new Error((await res.json())?.error || "settings update failed"); persistedSettings.current = { ...persistedSettings.current, ...patchValue }; return true; } catch (error) { console.log("Error updating headroom settings:", error); setSaveError(error.message || "Headroom setting could not be saved."); return false; } finally { setSaving(false); } };
  const handleToggleEnabled = async (value) => { setSettings((s) => ({ ...s, headroomEnabled: value })); const ok = await patch({ headroomEnabled: value }); if (!ok) setSettings((s) => ({ ...s, headroomEnabled: persistedSettings.current.headroomEnabled })); else refreshStats(); };
  const handleToggleCompressUserMessages = async (value) => { setSettings((s) => ({ ...s, headroomCompressUserMessages: value })); const ok = await patch({ headroomCompressUserMessages: value }); if (!ok) setSettings((s) => ({ ...s, headroomCompressUserMessages: persistedSettings.current.headroomCompressUserMessages })); };
  const w = stats?.windows?.[windowId];
  const statusLabel = !status ? "—" : status.loading ? "Loading…" : status.running ? "Running" : status.installed ? "Stopped" : "Not installed";
  const { pageItems: recentPageItems, page: recentPage, pageSize: recentPageSize, setPage: setRecentPage, setPageSize: setRecentPageSize, totalItems: recentTotalItems, totalPages: recentTotalPages } = usePagination({ items: stats?.recent || [], pageSize: 20, resetKey: windowId });
  const columns = [{ key: "time", label: "Time", rowHeader: true, render: (ev) => new Date(ev.ts).toLocaleString() }, { key: "model", label: "Provider / Model", render: (ev) => ev.provider ? `${ev.provider} / ${ev.model}` : "—" }, { key: "result", label: "Result", render: (ev) => ev.applied ? <Badge tone="success" size="sm">Compressed</Badge> : <Badge tone={isErrorReason(ev.reason) ? "danger" : "neutral"} size="sm">{reasonLabel(ev.reason)}</Badge> }, { key: "tokensBefore", label: "Tokens before", align: "right", mono: true, render: (ev) => fmtTokens(ev.tokensBefore) }, { key: "tokensSaved", label: "Tokens saved", align: "right", mono: true, render: (ev) => fmtTokens(ev.tokensSaved) }];
  return <div className={`mx-auto flex w-full max-w-7xl flex-col gap-6 p-4 sm:p-6${v5 ? " min-w-0 text-dd-text" : ""}`}><PageHeader icon="compress" title="Headroom" subtitle="Observe and control pre-provider context compression." actions={<><a href={`${process.env.NEXT_PUBLIC_BASE_PATH || ""}/dashboard/token-saver`} className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-dd border border-dd-border bg-dd-surface-2 px-3.5 text-[13px] font-medium text-dd-text outline-none transition-colors hover:bg-dd-surface-3 focus-visible:shadow-dd-focus"><span aria-hidden="true" className="material-symbols-outlined text-[18px] leading-none">settings</span>Token Saver settings</a><Button variant="secondary" icon="refresh" loading={loading} onClick={refreshStats}>Refresh</Button></>} />{saveError ? <p role="alert" className="text-xs text-dd-danger">{saveError}</p> : null}{v5 && loadError ? <div role="alert" className="rounded-dd border border-dd-danger p-4 text-dd-text">Headroom data could not be loaded. <Button variant="secondary" onClick={retryLoad}>Retry</Button></div> : null}{diagnostic ? <SetupDiagnosticCard diagnostic={diagnostic} onRetry={refreshStats} /> : null}<section className="rounded-dd-lg border border-dd-border bg-dd-surface p-5"><Toggle label="Enable Headroom" description={status?.running ? "Compress outgoing chat messages via Headroom proxy." : "Headroom proxy is not running; it starts automatically with DurinDoor."} checked={settings.headroomEnabled} onChange={handleToggleEnabled} disabled={saving || !status?.running} /><div className="my-4 border-t border-dd-border-subtle" /><Toggle label="Compress user messages" description="Also compress user turns, not just system/tool context." checked={settings.headroomCompressUserMessages} onChange={handleToggleCompressUserMessages} disabled={saving} /></section><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6"><StatCard icon="power" label="Status" value={statusLabel} tone={status?.running ? "success" : "default"} /><StatCard label="Total requests" value={fmtTokens(w?.requests)} hint={windowId === "all" ? undefined : `All time: ${fmtTokens(stats?.windows?.all?.requests)}`} /><StatCard label="Compressed" value={fmtTokens(w?.compressed)} hint={`${fmtTokens(w?.bypassed)} bypassed`} /><StatCard label="Tokens saved" value={fmtTokens(w?.tokensSaved)} tone="success" hint={w?.tokensBefore > 0 ? `${w.savedPct}% of ${fmtTokens(w.tokensBefore)}` : "No data"} /><StatCard label="Errors" value={fmtTokens(w?.errors)} tone={w?.errors ? "danger" : "default"} hint="Failures/timeouts" /><StatCard label="Avg latency" value={w?.avgCompressionMs ? `${w.avgCompressionMs}ms` : "—"} hint="Per compression request" /></div><p className="text-xs text-dd-muted">Saved tokens are reported by Headroom proxy; provider billing may differ.</p><Tabs tabs={WINDOW_TABS.map((tab) => ({ value: tab.id, label: tab.label }))} value={windowId} onChange={setWindowId} /><section className="rounded-dd-lg border border-dd-border bg-dd-surface p-5"><h2 className="mb-3 text-sm font-semibold text-dd-text">Tokens saved per day</h2><div className="h-64" role="img" aria-label="Tokens saved per day chart"><ResponsiveContainer width="100%" height="100%"><AreaChart data={stats?.timeline || []}><CartesianGrid strokeDasharray="3 3" stroke="var(--dd-border)" /><XAxis dataKey="date" tick={{ fontSize: 12, fill: "var(--dd-text-muted)" }} tickFormatter={(d) => d.slice(5)} /><YAxis tick={{ fontSize: 12, fill: "var(--dd-text-muted)" }} tickFormatter={fmtTokens} /><Tooltip contentStyle={chartTooltipContentStyle} labelStyle={chartTooltipLabelStyle} itemStyle={chartTooltipItemStyle} formatter={(value) => [fmtTokens(value || 0), "Tokens saved"]} labelFormatter={(label) => `Date: ${label}`} /><Area type="monotone" dataKey="tokensSaved" stroke="var(--dd-accent)" fill="var(--dd-accent)" fillOpacity={0.2} strokeWidth={2} /></AreaChart></ResponsiveContainer></div><p className="sr-only">Detailed values are available in recent events table.</p></section><DataTable columns={columns} rows={recentPageItems} keyFn={(ev, i) => `${ev.ts}-${(recentPage - 1) * recentPageSize + i}`} caption="Recent Headroom compression events" density="compact" loading={loading} emptyState={{ icon: "inbox", title: "No events recorded", message: "Events appear after Headroom processes requests." }} pagination={{ page: recentPage, pageCount: recentTotalPages, total: recentTotalItems, rowsLabel: `${recentTotalItems} recent events`, onPage: setRecentPage, rowsPerPage: recentPageSize, onRowsPerPageChange: setRecentPageSize }} /><ReauthDialog prompt={reauth} /></div>;
}
