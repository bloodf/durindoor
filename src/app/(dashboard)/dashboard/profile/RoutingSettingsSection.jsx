"use client";

import { requestSettings } from "@/store/settingsStore";

import { useState, useEffect, useRef } from "react";
import Button from "@/shared/ui/components/Button.jsx";
import { Card, CardContent, CardHeader } from "@/shared/ui/components/Card.jsx";
import Field from "@/shared/ui/components/Field.jsx";
import Input from "@/shared/ui/components/Input.jsx";
import Select from "@/shared/ui/components/Select.jsx";
import Toggle from "@/shared/ui/components/Toggle.jsx";
import SegmentedControl from "@/shared/ui/components/SegmentedControl.jsx";
import { MODEL_AUTO_SYNC_INTERVALS } from "./profileHelpers.js";

const ACCOUNT_STRATEGIES = [
  { value: "fill-first", label: "Fill First" },
  { value: "round-robin", label: "Round Robin" },
  { value: "earliest-reset", label: "Earliest Reset" },
  { value: "cache-affinity", label: "Cache Affinity" },
  { value: "quota-weighted", label: "Quota Weighted" },
];

/** Routing tab: account and combo strategies, Vision Bridge, and model auto-update. */
export default function RoutingSettingsSection({ activeTab, settings, setSettings, loading }) {
  const [routingSave, setRoutingSave] = useState({ pending: false, failedPatch: null });
  const [routingDrafts, setRoutingDrafts] = useState({});
  const routingRequest = useRef({ mounted: false, pending: false });
  useEffect(() => {
    const request = routingRequest.current;
    request.mounted = true;
    return () => { request.mounted = false; };
  }, []);

  /**
   * Keep the accepted routing snapshot until PATCH succeeds. Show pending and
   * accessible failure feedback, retain rejected numeric drafts, and retry the
   * same patch. Completions after unmount do not update the page.
   */
  const saveRoutingPreference = async (patch) => {
    const request = routingRequest.current;
    if (request.pending) return;
    request.pending = true;
    setRoutingSave({ pending: true, failedPatch: null });
    try {
      const res = await requestSettings({
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch)
      });
      if (!res.ok) throw new Error("Routing preference was not saved.");
      if (!request.mounted) return;
      setSettings((prev) => ({ ...prev, ...patch }));
      setRoutingDrafts((prev) => {
        const next = { ...prev };
        for (const key of Object.keys(patch)) delete next[key];
        return next;
      });
      setRoutingSave({ pending: false, failedPatch: null });
    } catch {
      if (request.mounted) setRoutingSave({ pending: false, failedPatch: patch });
    } finally {
      request.pending = false;
    }
  };

  const busy = loading || routingSave.pending;
  const strategy = settings.fallbackStrategy || "fill-first";
  const comboRotate = settings.comboStrategy === "round-robin";
  const sticky = settings.stickyRoundRobinLimit ?? 3;
  const comboSticky = settings.comboStickyRoundRobinLimit ?? 1;
  const accountSummary = {
    "fill-first": "Currently using accounts in priority order (Fill First).",
    "round-robin": sticky === 0
      ? "Currently keeping the same account until it becomes unavailable."
      : `Currently distributing requests with ${sticky} calls per account.`,
    "earliest-reset": "Currently prioritizing accounts whose quota resets soonest.",
    "cache-affinity": "Currently pinning each conversation to one account (Cache Affinity). Requests without a conversation ID use priority order.",
    "quota-weighted": "Accounts with more remaining quota are chosen more often when quota is comparable.",
  };
  const editDraft = (key, value) => {
    setRoutingDrafts((prev) => ({ ...prev, [key]: value }));
    if (routingSave.failedPatch && Object.hasOwn(routingSave.failedPatch, key)) {
      setRoutingSave({ pending: false, failedPatch: null });
    }
  };

  // Save only the complete number, never the prefix of a multi-digit entry.
  const stickyInput = (key, label, current, max, hint) => {
    const draft = routingDrafts[key];
    const valid = draft === undefined || (/^\d+$/.test(draft) && Number(draft) >= 1 && Number(draft) <= max);
    return (
      <div className="max-w-xs">
        <Input label={label} hint={hint} type="number" min="1" max={max} value={draft ?? current} disabled={busy}
          error={valid ? undefined : `Enter a whole number between 1 and ${max}.`}
          onChange={(event) => editDraft(key, event.target.value)}
          onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }}
          onBlur={() => { if (valid && draft !== undefined && Number(draft) !== current) saveRoutingPreference({ [key]: Number(draft) }); }} />
      </div>
    );
  };

  const visionTarget = routingDrafts.visionBridgeModel ?? settings.visionBridgeModel ?? "";
  const visionChanged = visionTarget.trim() !== (settings.visionBridgeModel || "");
  const visionEnabled = settings.visionBridgeEnabled === true;
  const missingVisionTarget = visionEnabled && !visionTarget.trim();
  // The target and switch are one preference. Moving between them should
  // never race two saves, and leaving the group should apply a valid edit.
  const saveVisionOnExit = (event) => {
    if (event.currentTarget.contains(event.relatedTarget) || busy || missingVisionTarget) return;
    if (visionChanged) saveRoutingPreference({ visionBridgeModel: visionTarget.trim() });
  };
  const toggleVision = (enabled) => {
    const patch = { visionBridgeEnabled: enabled };
    if (visionChanged) patch.visionBridgeModel = visionTarget.trim();
    saveRoutingPreference(patch);
  };
  // Both layouts reflect the last confirmed value, including during a retry.
  const accountControl = {
    "aria-label": "Account selection",
    options: ACCOUNT_STRATEGIES,
    value: strategy,
    size: "sm",
    disabled: busy,
    onChange: (value) => { if (value !== strategy) saveRoutingPreference({ fallbackStrategy: value }); },
  };

  return (
    <section role="tabpanel" aria-label="Routing settings" hidden={activeTab !== "routing"} className="flex flex-col gap-4">
      <Card padding={false}>
        <CardHeader icon="route" title="Routing strategy" />
        <CardContent className="space-y-3">
          <Field group label="Account selection" className="@container min-w-0" hint={accountSummary[strategy] || `Current strategy: ${strategy}`}>
            <div className="@min-[35rem]:hidden"><Select {...accountControl} /></div>
            <div className="hidden @min-[35rem]:block"><SegmentedControl {...accountControl} /></div>
          </Field>
          {strategy === "round-robin" ? stickyInput("stickyRoundRobinLimit", "Sticky Limit", sticky, 10, "Calls per account before switching.") : null}
          <div className="space-y-2 border-t border-dd-border-subtle pt-3">
            <Toggle label="Combo Round Robin" checked={comboRotate} disabled={busy}
              description={comboRotate ? `Combos rotate after ${comboSticky} ${comboSticky === 1 ? "call" : "calls"} per model.` : "Combos always start with their first model."}
              onChange={(enabled) => saveRoutingPreference({ comboStrategy: enabled ? "round-robin" : "fallback" })} />
            {comboRotate ? stickyInput("comboStickyRoundRobinLimit", "Combo Sticky Limit", comboSticky, 100, "Calls per combo model before switching.") : null}
          </div>
        </CardContent>
      </Card>

      <Card padding={false}>
        <CardHeader icon="tune" title="Model preferences" />
        <CardContent className="space-y-3">
          <div className="grid gap-2 md:grid-cols-2 md:items-center md:gap-5" onBlur={saveVisionOnExit}>
            <Toggle label="Vision Bridge" description="Route image requests on text-only models to a vision model."
              checked={visionEnabled} onChange={toggleVision} id="vision-bridge-toggle"
              disabled={busy || (!visionEnabled && !visionTarget.trim())} />
            <Input id="vision-bridge-model-input" label="Vision Model" placeholder="openai/gpt-4o"
              hint={visionTarget.trim() ? "Use provider/model. An invalid target keeps the original model." : "Enter a provider/model target to enable Vision Bridge."}
              error={missingVisionTarget ? "Enter a vision model or turn off Vision Bridge." : undefined}
              value={visionTarget} disabled={busy} onChange={(event) => editDraft("visionBridgeModel", event.target.value)}
              onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }} />
          </div>
          <div className="grid gap-2 border-t border-dd-border-subtle pt-3 md:grid-cols-2 md:items-center md:gap-5">
            <div>
              <p className="text-[13px] font-medium text-dd-text">Model Auto-update</p>
              <p className="text-xs text-dd-muted">Refresh providers that have auto-update enabled. You can still sync manually when off.</p>
            </div>
            <Field label="Update interval">
              <Select aria-label="Model auto-update interval" options={MODEL_AUTO_SYNC_INTERVALS} disabled={busy}
                value={MODEL_AUTO_SYNC_INTERVALS.some((option) => option.value === settings.modelAutoSyncIntervalHours) ? settings.modelAutoSyncIntervalHours : 24}
                onChange={(value) => saveRoutingPreference({ modelAutoSyncIntervalHours: Number(value) })} />
            </Field>
          </div>
        </CardContent>
      </Card>
      {routingSave.pending ? <p role="status" className="text-xs text-dd-muted">Saving routing preference…</p> : null}
      {routingSave.failedPatch ? (
        <div className="flex flex-wrap items-center gap-3">
          <p role="alert" className="text-xs text-dd-danger">Could not confirm the routing save. Retry to apply this preference.</p>
          <Button variant="secondary" size="sm" onClick={() => saveRoutingPreference(routingSave.failedPatch)}>Retry routing save</Button>
        </div>
      ) : null}
    </section>
  );
}
