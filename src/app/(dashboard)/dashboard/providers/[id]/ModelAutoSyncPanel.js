"use client";

import api from "@/shared/utils/api";

import { requestSettings } from "@/store/settingsStore";

import { useCallback, useEffect, useRef, useState } from "react";
import Button from "@/shared/ui/components/Button.jsx";
import ModelCatalogProvenance from "./ModelCatalogProvenance";
import Toggle from "@/shared/ui/components/Toggle.jsx";
import MotionIcon from "@/shared/ui/v5/motion/MotionIcon.jsx";
import { isBoolean, isRecord, isString } from "@/shared/utils/typeChecks.js";
import "@/shared/ui/v5/providers/providers.css";

/**
 * Model auto-sync controls for one provider: the "Auto-update models" toggle,
 * the last sync result (new and removed models) and "Sync now".
 *
 * Reports the provider's effective synced model list through `onModelsChange`
 * (null = use the registry defaults) so the page lists the same models
 * /v1/models does. Status reads abort on unmount and ignore responses from an
 * older provider; settings PATCHes merge `modelAutoSyncProviders`; failed
 * manual refreshes retain the displayed catalog and release pending controls.
 * Failed post-toggle and post-sync catalog refreshes show a friendly refresh
 * message while preserving prior sync errors when requested.
 */
export default function ModelAutoSyncPanel({ providerId, hasConnection, onModelsChange }) {
  const [status, setStatus] = useState(null);
  const [phase, setPhase] = useState("loading");
  const [message, setMessage] = useState("");
  const [seenProviderId, setSeenProviderId] = useState(providerId);
  const operation = useRef(0);
  const controller = useRef(null);
  const onModelsChangeRef = useRef(onModelsChange);

  if (seenProviderId !== providerId) {
    setSeenProviderId(providerId);
    setStatus(null);
    setPhase("loading");
    setMessage("");
  }

  useEffect(() => {
    onModelsChangeRef.current = onModelsChange;
  }, [onModelsChange]);

  const begin = () => {
    const generation = ++operation.current;
    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;
    return { generation, signal: abort.signal };
  };

  const load = useCallback(async (generation, signal, { keepMessage = false, preserveError = false, errorMessage = "" } = {}) => {
    try {
      const data = await api.get(`/api/models/auto-sync?provider=${encodeURIComponent(providerId)}`, { cache: "no-store", signal, defaultHeaders: false }).catch((error) => { if (error.status) throw new Error("Model sync status is unavailable."); throw error; });
      if (signal?.aborted || generation !== operation.current) return;
      const next = data?.providers?.[providerId];
      if (!isRecord(next) || !isBoolean(next.eligible) || !isBoolean(next.enabled)) {
        throw new Error("Model sync status is unavailable.");
      }
      if (signal?.aborted || generation !== operation.current) return;
      setStatus({ ...next, intervalHours: data.intervalHours });
      if (!preserveError) setPhase("ready");
      if (!keepMessage) setMessage("");
      onModelsChangeRef.current?.(next.eligible && Array.isArray(next.models) ? next.models : null);
    } catch (error) {
      if (error?.name === "AbortError" || signal?.aborted || generation !== operation.current) return;
      setPhase("error");
      if (!preserveError) setMessage(errorMessage || error.message || "Model sync status is unavailable.");
    }
  }, [providerId]);

  useEffect(() => {
    const { generation, signal } = begin();
    // Status arrives after paint so the loading state is the first render.
    const pending = Promise.resolve().then(() => {
      if (generation === operation.current) load(generation, signal);
    });
    return () => {
      operation.current += 1;
      controller.current?.abort();
      void pending;
    };
  }, [load]);

  const setEnabled = async (value) => {
    const { generation, signal } = begin();
    setPhase("saving");
    setMessage("");
    try {
      const settingsResponse = await requestSettings( { cache: "no-store" });
      if (!settingsResponse.ok) throw new Error("Could not save the auto-update setting.");
      const current = await settingsResponse.json();
      if (!isRecord(current) || (current.modelAutoSyncProviders != null && !isRecord(current.modelAutoSyncProviders))) {
        throw new Error("Could not load existing automatic update settings.");
      }
      if (generation !== operation.current) return;
      const res = await requestSettings( {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ modelAutoSyncProviders: { ...(current.modelAutoSyncProviders || {}), [providerId]: value === true } })
      });
      if (generation !== operation.current) return;
      if (!res.ok) throw new Error("Could not save the auto-update setting.");
      setStatus((previous) => previous ? { ...previous, enabled: value === true } : previous);
      setMessage(value === true ? "Automatic updates enabled." : "Automatic updates paused.");
      await load(generation, signal, { keepMessage: true, errorMessage: "Could not refresh the model list. The displayed list is unchanged. Try Sync now again." });
    } catch (error) {
      if (error?.name === "AbortError" || generation !== operation.current) return;
      setMessage(error.message || "Could not save the auto-update setting.");
      setPhase("error");
    }
  };

  const syncNow = async () => {
    const { generation, signal } = begin();
    setPhase("syncing");
    setMessage("Syncing models…");
    try {
      let httpError = null;
      const data = await api.post("/api/models/auto-sync", { provider: providerId }).catch((error) => {
        if (!error.status) throw error;
        httpError = error;
        return error.body;
      });
      if (generation !== operation.current) return;
      const result = data?.results?.[0];
      const failed = Boolean(httpError) || result?.status === "failed" || Boolean(result?.error);
      if (httpError) setMessage(data?.error || "Sync failed.");
      else if (result?.status === "synced") setMessage(`Synced ${result.modelCount} models.`);
      else setMessage(result?.error ? `Sync failed: ${result.error}. The previous model list is kept.` : "Nothing to sync.");
      if (failed) setPhase("error");
      await load(generation, signal, { keepMessage: true, preserveError: failed, errorMessage: "Could not refresh the model list. The displayed list is unchanged. Try Sync now again." });
    } catch (error) {
      if (error?.name === "AbortError" || generation !== operation.current) return;
      setMessage("Could not sync models. The displayed list is unchanged. Try Sync now again.");
      setPhase("error");
    }
  };

  const retry = () => {
    const { generation, signal } = begin();
    setPhase("loading");
    setMessage("");
    load(generation, signal);
  };

  const busy = phase === "loading" || phase === "saving" || phase === "syncing";
  const eligible = status?.eligible === true;
  const unsupported = status?.eligible === false;
  const newIds = Array.isArray(status?.newModelIds) ? status.newModelIds.filter(isString) : [];
  const removedIds = Array.isArray(status?.removedModelIds) ? status.removedModelIds.filter(isString) : [];
  const stateLabel = phase === "syncing" ? "Syncing" : phase === "saving" ? "Saving" : phase === "loading" ? "Loading" : unsupported || !status ? "Unavailable" : status?.enabled ? "Enabled" : "Paused";
  const stateIcon = unsupported || !status ? "block" : status?.enabled ? "check" : "pause";
  const intervalHours = Number(status?.intervalHours) > 0 ? status.intervalHours : null;

  return (
    <section className="v5-provider-sync" aria-labelledby="v5-provider-sync-title" aria-busy={busy ? "true" : undefined}>
      <div className="v5-provider-sync-heading">
        <h2 id="v5-provider-sync-title"><MotionIcon name="sync" />Model auto-sync</h2>
        <span className="v5-provider-sync-state"><MotionIcon name={stateIcon} size={16} />{stateLabel}</span>
        {eligible && (
          <Toggle label="Auto-update models" size="sm" checked={status.enabled} onChange={setEnabled}
            disabled={busy} title={intervalHours ? `Every ${intervalHours} hours. Custom models are always kept.` : "Custom models are always kept."} />
        )}
        {phase === "error" && <Button variant="secondary" size="sm" onClick={retry}>Retry status</Button>}
        {phase !== "loading" && !unsupported && (
          <Button size="sm" variant="secondary" icon="sync" onClick={syncNow}
            title={!status?.enabled ? "Enable auto-updates to sync now" : undefined}
            disabled={busy || !hasConnection || !status?.enabled || !eligible}>
            {phase === "syncing" ? "Syncing…" : "Sync now"}
          </Button>
        )}
      </div>
      {phase === "loading" && <p role="status">Loading model sync status…</p>}
      {unsupported && <p>This provider has no model-list API. Manage its catalog in Available Models.</p>}
      {status?.error && <p className="v5-provider-sync-error" role="alert">Last attempt failed: {status.error}</p>}
      {!hasConnection && eligible && <p>Add an active connection to sync this provider’s catalog.</p>}
      {message && <p role={phase === "error" ? "alert" : "status"} className={phase === "error" ? "v5-provider-sync-error" : "v5-provider-sync-message"}>{message}</p>}
      {eligible && (
        <details className="v5-provider-sync-changes">
          <summary>{newIds.length || removedIds.length ? "Catalog changes" : "Sync details"}</summary>
          <dl className="v5-provider-sync-metrics">
            <div><dt>Last sync</dt><dd>{status.syncedAt ? new Date(status.syncedAt).toLocaleString() : "Not synced"}</dd></div>
            <div><dt>Models</dt><dd>{status.models?.length || 0}</dd></div>
            <div><dt>Added</dt><dd>{newIds.length}</dd></div>
            <div><dt>Removed</dt><dd>{removedIds.length}</dd></div>
          </dl>
          <p>{intervalHours ? `Every ${intervalHours} hours. ` : ""}Custom models are always kept.</p>
          <ModelCatalogProvenance providerId={providerId} status={status} />
          <div>
            {newIds.length > 0 && <div><h3>Added</h3><ul>{newIds.map((id) => <li key={id}><MotionIcon name="add" size={16} /><code>{id}</code></li>)}</ul></div>}
            {removedIds.length > 0 && <div><h3>Removed</h3><ul>{removedIds.map((id) => <li key={id}><MotionIcon name="remove" size={16} /><code>{id}</code></li>)}</ul></div>}
          </div>
        </details>
      )}
    </section>
  );
}
