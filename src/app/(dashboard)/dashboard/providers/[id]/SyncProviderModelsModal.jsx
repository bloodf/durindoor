"use client";

import { useEffect, useRef, useState } from "react";
import { Button, Modal } from "@/shared/components";
import api from "@/shared/utils/api";
import { isString } from "@/shared/utils/typeChecks.js";

function normalizeModels(items) {
  const unique = new Map();
  for (const item of Array.isArray(items) ? items : []) {
    const id = isString(item) ? item : item?.id || item?.modelId || item?.model;
    if (isString(id) && id.trim() && !unique.has(id)) {
      unique.set(id, { id, name: item?.name || item?.modelName || id });
    }
  }
  return [...unique.values()];
}

function failure(error, fallback) {
  const message = error?.status ? error.body?.error : error?.message;
  return isString(message) && message ? message : fallback;
}

/** A provider or connection change discards the draft. Refreshes keep it until discovery succeeds. */
export default function SyncProviderModelsModal({ connections = [], ...props }) {
  const [choice, setChoice] = useState(connections[0]?.id || "");
  const connectionId = connections.find(({ id }) => id === choice)?.id || connections[0]?.id || "";
  const [saving, setSaving] = useState(false);
  if (choice !== connectionId) setChoice(connectionId);

  return <ModelPicker key={JSON.stringify([props.providerAlias, connectionId])}
    {...props} connections={connections} connectionId={connectionId} setConnectionId={setChoice}
    saving={saving} setSaving={setSaving} />;
}

function ModelPicker({ connections, connectionId, setConnectionId, existingIds = [], providerAlias,
  passthrough, onClose, onSaved, saving, setSaving }) {
  const [models, setModels] = useState([]);
  const [selected, setSelected] = useState([]);
  const [query, setQuery] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(Boolean(connectionId));
  const [warning, setWarning] = useState("");
  const [discoveryError, setDiscoveryError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [added, setAdded] = useState(false);
  const writing = useRef(false);
  const active = useRef(true);

  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  useEffect(() => {
    if (!connectionId) return;
    const controller = new AbortController();
    const { signal } = controller;
    async function discover() {
      try {
        const data = await api.get(`/api/providers/${encodeURIComponent(connectionId)}/models`, {
          cache: "no-store", signal, defaultHeaders: false,
        });
        // A transport may still resolve after cleanup, including after a switch back to the same ID.
        if (signal.aborted) return;
        const next = normalizeModels(data.models);
        const ids = new Set(next.map(({ id }) => id));
        setModels(next);
        setSelected((previous) => previous.filter((id) => ids.has(id)));
        setWarning(data.warning || "");
      } catch (error) {
        if (!signal.aborted) setDiscoveryError(failure(error, "Model discovery failed"));
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    }
    discover();
    return () => controller.abort();
  }, [connectionId, refresh]);

  function reload() {
    setLoading(true);
    setDiscoveryError("");
    setWarning("");
    setSaveError("");
    setRefresh((value) => value + 1);
  }

  const existing = new Set(existingIds);
  const term = query.trim().toLowerCase();
  const visible = models.filter((model) => `${model.id} ${model.name}`.toLowerCase().includes(term));
  const available = selected.filter((id) => !existing.has(id));
  const checked = new Set(available);
  const matches = visible.map(({ id }) => id).filter((id) => !existing.has(id) && !checked.has(id));
  const ready = connectionId && !loading && !discoveryError && !added;

  async function save() {
    if (!ready || saving || writing.current || !available.length) return;
    writing.current = true;
    setSaving(true);
    setSaveError("");
    try {
      await api.post("/api/models/discovered", { providerAlias, ids: available, passthrough });
      // The write is complete even if reloading the dashboard fails. Never offer to post it again.
      setAdded(true);
      setSelected([]);
      try {
        await onSaved();
        if (active.current) onClose();
      } catch {
        setSaveError("Models added. Reload the dashboard to refresh the list.");
      }
    } catch (error) {
      writing.current = false;
      setSaveError(`${failure(error, "Could not add selected models")}. Your selection is kept; retry.`);
    } finally {
      setSaving(false);
    }
  }

  const status = !connectionId ? "No active connections." : loading ? "Loading models…"
    : discoveryError || saveError || (added ? "Models added." : !models.length
      ? "No models returned by this connection." : !visible.length ? "No matching models." : "");
  const field = "min-h-11 min-w-0 w-full rounded-dd border border-dd-border bg-dd-surface px-2 text-sm";

  return (
    <Modal isOpen pending={saving} onClose={onClose} title="Sync upstream models" size="lg" footer={
      <>
        <span className="mr-auto text-sm text-dd-muted" aria-live="polite">{available.length} selected</span>
        <Button size="sm" variant="secondary" onClick={onClose} disabled={saving}>{added ? "Close" : "Cancel"}</Button>
        {!added && <Button size="sm" onClick={save} disabled={!ready || saving || !available.length}>
          {saving ? "Adding…" : "Add selected"}
        </Button>}
      </>
    }>
      <div className="flex min-w-0 flex-col gap-2">
        {connectionId && !added && <>
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2 sm:grid-cols-[1fr_1fr_auto]">
            <label className="min-w-0 text-xs">Connection
              <select className={field} value={connectionId} disabled={saving}
                onChange={(event) => setConnectionId(event.target.value)}>
                {connections.map((connection) => <option key={connection.id} value={connection.id}>
                  {connection.name || connection.email || connection.id}
                </option>)}
              </select>
            </label>
            <label className="col-span-2 row-start-2 min-w-0 text-xs sm:col-span-1 sm:row-auto">Search models
              <input className={field} type="search" value={query} disabled={saving}
                onChange={(event) => setQuery(event.target.value)} />
            </label>
            <Button size="sm" variant="secondary" disabled={loading || saving} onClick={reload}>Refresh models</Button>
          </div>
          {ready && models.length > 0 && <div className="flex flex-wrap items-center gap-2">
            <span className="mr-auto text-dd-muted">{visible.length} of {models.length} shown</span>
            <Button size="sm" variant="secondary" disabled={saving || !matches.length}
              onClick={() => setSelected([...available, ...matches])}>Select all</Button>
            <Button size="sm" variant="ghost" disabled={saving || !available.length}
              onClick={() => setSelected([])}>Clear</Button>
          </div>}
        </>}
        {(status || warning) && <div role="status" className="break-words text-sm text-dd-muted">
          {warning && <p>{warning}</p>}
          {status && <p>{status}</p>}
        </div>}
        {ready && visible.length > 0 && (
          <div className="max-h-[clamp(8rem,42dvh,28rem)] overflow-y-auto rounded-dd border border-dd-border px-2">
            {visible.map(({ id }) => (
              <label className="flex min-h-11 items-center gap-2 break-all text-sm" key={id}>
                <input type="checkbox" disabled={saving || existing.has(id)} checked={checked.has(id)}
                  onChange={(event) => setSelected(event.target.checked
                    ? [...available, id] : available.filter((value) => value !== id))} />
                <span>{id}{existing.has(id) ? " (added)" : ""}</span>
              </label>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
}
