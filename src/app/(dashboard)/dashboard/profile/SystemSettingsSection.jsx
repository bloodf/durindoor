"use client";

import { requestSettings } from "@/store/settingsStore";

import { useState } from "react";
import Button from "@/shared/ui/components/Button.jsx";
import { Card, CardContent, CardFooter, CardHeader } from "@/shared/ui/components/Card.jsx";
import ConfirmDialog from "@/shared/ui/components/ConfirmDialog.jsx";
import Field from "@/shared/ui/components/Field.jsx";
import Input from "@/shared/ui/components/Input.jsx";
import Select from "@/shared/ui/components/Select.jsx";
import Toggle from "@/shared/ui/components/Toggle.jsx";
import { APP_CONFIG } from "@/shared/constants/config";
import SelectiveTransferPanel from "./SelectiveTransferPanel";
import api from "@/shared/utils/api";
import { DATA_RETENTION_PRESETS, describeRetentionRun, statusClass } from "./profileHelpers.js";

/** System & Data tab: backups, observability, data retention, shutdown, and logout. */
export default function SystemSettingsSection({
  activeTab, settings, setSettings, loading, confirmPassword, isRemoteHost,
  retentionStatus, setRetentionStatus, setShutdownOpen,
  dbLoading, dbStatus, setDbAuth, importFileRef, handleImportDatabase
}) {
  const [toolSourcesSaving, setToolSourcesSaving] = useState(false);
  const [toolSourcesError, setToolSourcesError] = useState("");
  const [observabilityError, setObservabilityError] = useState("");
  const [observabilitySaving, setObservabilitySaving] = useState(false);
  const [timelineSaving, setTimelineSaving] = useState(false);
  const [timelineError, setTimelineError] = useState("");
  const [retentionSaving, setRetentionSaving] = useState(false);
  const [retentionError, setRetentionError] = useState("");
  const [cleanupDays, setCleanupDays] = useState(null);
  const [retentionRunning, setRetentionRunning] = useState(false);
  const [retentionCustomMode, setRetentionCustomMode] = useState(false);
  const [retentionCustomInput, setRetentionCustomInput] = useState(null);

  const updateLogToolSources = async (enabled) => {
    setToolSourcesSaving(true);
    setToolSourcesError("");
    try {
      const res = await requestSettings( {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ logToolSources: enabled }),
        confirmPassword
      });
      if (!res.ok) throw new Error((await res.json()).error || "Settings update failed");
      setSettings((prev) => ({ ...prev, logToolSources: enabled }));
    } catch {
      setToolSourcesError("Could not save tool source diagnostics. Try again.");
    } finally {
      setToolSourcesSaving(false);
    }
  };

  const updateObservabilityEnabled = async (enabled) => {
    setObservabilitySaving(true);
    setObservabilityError("");
    try {
      const res = await requestSettings({
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enableObservability: enabled }),
        confirmPassword
      });
      if (res.ok) {
        setSettings((prev) => ({ ...prev, enableObservability: enabled }));
      } else {
        setObservabilityError((await res.json()).error || "Failed to update observability");
      }
    } catch (err) {
      setObservabilityError("Failed to update observability");
    } finally {
      setObservabilitySaving(false);
    }
  };

  const updateTimeline = async (patch) => {
    setTimelineSaving(true);
    setTimelineError("");
    try {
      const res = await requestSettings({
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      if (!res.ok) throw new Error();
      setSettings((prev) => ({ ...prev, ...patch }));
    } catch {
      setTimelineError("Could not save the timeline setting. Try again.");
    } finally {
      setTimelineSaving(false);
    }
  };

  const updateDataRetention = async (patch) => {
    setRetentionError("");
    setRetentionSaving(true);
    try {
      const res = await requestSettings({
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      if (!res.ok) throw new Error();
      if (patch.dataRetentionDays != null) setRetentionCustomInput(null);
      setSettings((prev) => ({ ...prev, ...patch }));
    } catch {
      setRetentionError("Could not save the retention setting. Try again.");
    } finally {
      setRetentionSaving(false);
    }
  };

  // Never truncate a fractional day or clean against a window that is still saving.
  const commitCustomRetentionDays = (event) => {
    const value = event.currentTarget.value;
    const days = Number(value);
    if (!/^\d+$/.test(value) || !Number.isInteger(days) || days < 1 || days > 3650) {
      setRetentionError("Enter a whole number of days between 1 and 3650.");
      return;
    }
    if (days === dataRetentionDays) {
      setRetentionCustomInput(null);
      setRetentionError("");
      return;
    }
    void updateDataRetention({ dataRetentionDays: days });
  };

  const runRetentionNow = async () => {
    if (!cleanupDays || retentionRunning) return;
    setRetentionRunning(true);
    setRetentionStatus("Cleaning old data…");
    try {
      // POST exactly the window shown in the confirmation, even if another tab has changed it.
      const data = await api.post("/api/data-retention", { days: cleanupDays });
      setRetentionStatus(describeRetentionRun(data));
    } catch (err) {
      setRetentionStatus(err?.body?.error || "Cleanup failed.");
    } finally {
      setRetentionRunning(false);
      setCleanupDays(null);
    }
  };

  const observabilityEnabled = settings.enableObservability === true;
  const proxyTimelineEnabled = settings.enableProxyTimeline === true;
  const proxyTimelineRetentionDays = [1, 3, 7].includes(settings.proxyTimelineRetentionDays)
    ? settings.proxyTimelineRetentionDays
    : 1;
  const dataRetentionEnabled = settings.dataRetentionEnabled === true;
  const dataRetentionDays = Number.isInteger(settings.dataRetentionDays) && settings.dataRetentionDays > 0
    ? settings.dataRetentionDays
    : 30;
  const retentionPreset = retentionCustomMode || !DATA_RETENTION_PRESETS.includes(dataRetentionDays)
    ? "custom"
    : dataRetentionDays;

  const retentionLocked = loading || retentionSaving || retentionRunning;
  const retentionDraft = retentionPreset === "custom" && retentionCustomInput != null && retentionCustomInput !== String(dataRetentionDays);

  const handleLogout = async () => {
    try {
      await api.post("/api/auth/logout");
      window.location.assign((process.env.NEXT_PUBLIC_BASE_PATH || "") + "/login");
    } catch (err) {
      console.error("Failed to logout:", err);
    }
  };

  return (
    <section role="tabpanel" aria-label="System and data settings" hidden={activeTab !== "system"} className="flex flex-col gap-4">
      <Card padding={false}>
        <CardHeader icon="storage" title="Data & backups" />
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-[13px] font-medium text-dd-text">Full database backup</p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" icon="download" onClick={() => setDbAuth({ open: true, mode: "export", password: "" })} loading={dbLoading}>Download Backup</Button>
              <Button size="sm" icon="upload" onClick={() => importFileRef.current?.click()} disabled={dbLoading}>Import Backup</Button>
              <input ref={importFileRef} tabIndex={-1} aria-label="Import database backup" type="file" accept="application/json,.json" className="sr-only" onChange={handleImportDatabase} />
            </div>
          </div>
          {dbStatus.message ? <p role="status" className={`text-xs ${statusClass(dbStatus)}`}>{dbStatus.message}</p> : null}
          <SelectiveTransferPanel />
        </CardContent>
      </Card>

      <Card padding={false}>
        <CardHeader icon="monitoring" title="Observability" />
        <CardContent className="space-y-3">
          <Toggle label="Enable Observability" description="Record request details for inspection in logs."
            checked={observabilityEnabled} onChange={updateObservabilityEnabled} disabled={loading || observabilitySaving} />
          {observabilityError ? <p role="alert" className="text-xs text-dd-danger">{observabilityError}</p> : null}
          <Toggle label="Log tool sources" description="Log tool names and source counts for authenticated requests when LOG_LEVEL=DEBUG. Tool names may disclose identifiers."
            checked={settings.logToolSources === true} onChange={updateLogToolSources} disabled={loading || toolSourcesSaving} />
          {toolSourcesError ? <p role="alert" className="text-xs text-dd-danger">{toolSourcesError}</p> : null}
          <Toggle label="Proxy timeline" description="Capture redacted hops in a sidecar database."
            checked={proxyTimelineEnabled} onChange={(enabled) => updateTimeline({ enableProxyTimeline: enabled })} disabled={loading || timelineSaving} />
          {proxyTimelineEnabled ? (
            <div className="max-w-xs">
              <Field label="Timeline retention" hint="Days to keep sidecar traces.">
                <Select aria-label="Timeline retention" options={[{ value: 1, label: "1 day" }, { value: 3, label: "3 days" }, { value: 7, label: "7 days" }]}
                  value={proxyTimelineRetentionDays} disabled={loading || timelineSaving} onChange={(days) => updateTimeline({ proxyTimelineRetentionDays: Number(days) })} />
              </Field>
            </div>
          ) : null}
          {timelineError ? <p role="alert" className="text-xs text-dd-danger">{timelineError}</p> : null}
          <div className="space-y-3 border-t border-dd-border-subtle pt-3">
            <Toggle label="Auto-clean old data" description="Every hour, delete usage history, request details, timeline traces and quota snapshots older than the window below."
              checked={dataRetentionEnabled} onChange={(value) => updateDataRetention({ dataRetentionEnabled: value === true })}
              disabled={retentionLocked || retentionDraft} />
            <div className="flex flex-wrap items-end gap-3">
              <Field label="Keep data for">
                <Select aria-label="Data retention window"
                  options={[...DATA_RETENTION_PRESETS.map((days) => ({ value: days, label: `${days} days` })), { value: "custom", label: "Custom" }]}
                  value={retentionPreset} disabled={retentionLocked}
                  onChange={(value) => {
                    setRetentionError("");
                    setRetentionCustomInput(null);
                    setRetentionCustomMode(value === "custom");
                    if (value !== "custom" && Number(value) !== dataRetentionDays) void updateDataRetention({ dataRetentionDays: Number(value) });
                  }}
                />
              </Field>
              {retentionPreset === "custom" ? (
                <div className="w-28">
                  <Input label="Days" type="number" min="1" max="3650" inputMode="numeric" aria-label="Custom retention days"
                    value={retentionCustomInput ?? String(dataRetentionDays)} disabled={retentionLocked}
                    onChange={(event) => { setRetentionCustomInput(event.target.value); setRetentionError(""); }}
                    onBlur={commitCustomRetentionDays} onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }} />
                </div>
              ) : null}
              <Button size="sm" icon="cleaning_services" onClick={() => setCleanupDays(dataRetentionDays)}
                disabled={retentionLocked || retentionDraft || Boolean(retentionError)}>Clean now</Button>
            </div>
            {retentionError ? <p role="alert" className="text-xs text-dd-danger">{retentionError}</p> : null}
            {retentionSaving ? <p role="status" className="text-xs text-dd-muted">Saving retention setting…</p>
              : retentionStatus ? <p role="status" className="text-xs text-dd-muted">{retentionStatus}</p> : null}
          </div>
        </CardContent>
      </Card>

      <Card padding={false}>
        <CardFooter className="justify-between">
          <div>
            <p className="dd-tnum text-xs font-medium text-dd-text">{APP_CONFIG.name} v{APP_CONFIG.version}</p>
            <p className="text-xs text-dd-muted">{isRemoteHost ? "Remote Mode" : "Local Mode - All data stored on your machine"}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" icon="logout" onClick={handleLogout}>Logout</Button>
            <Button size="sm" variant="danger" icon="power_settings_new" onClick={() => setShutdownOpen(true)}>Shutdown</Button>
          </div>
        </CardFooter>
      </Card>
      <ConfirmDialog open={cleanupDays != null} pending={retentionRunning} title="Delete old data?"
        message={`Permanently delete usage history, request details, timeline traces and quota snapshots older than ${cleanupDays} ${cleanupDays === 1 ? "day" : "days"}. This cannot be undone.`}
        confirmLabel="Delete old data" pendingLabel="Cleaning…" onCancel={() => setCleanupDays(null)} onConfirm={runRetentionNow} />
    </section>
  );
}
