"use client";

import { useEffect, useState } from "react";
import PropTypes from "prop-types";
import Modal from "@/shared/ui/components/Modal.jsx";
import Input from "@/shared/ui/components/Input.jsx";
import Button from "@/shared/ui/components/Button.jsx";
import api from "@/shared/utils/api.js";
import { useUiV5 } from "@/shared/ui/v5/production/uiVersion.js";
import { isString, isObject } from "@/shared/utils/typeChecks.js";

/**
 * Same-origin JSON write through the shared client, used by the node save. Model
 * registration stays on a raw call (see `register`) because it must not read the body
 * of a success or a conflict.
 *
 * The client answers with the parsed body only; an HTTP failure arrives as a
 * thrown error that carries `status` and the parsed `body`. The status travels
 * next to the body so the flow keeps reporting the live HTTP status it used to
 * read from the response, and a transport failure (no `status`) is rethrown so
 * the caller still reports it as a network error.
 *
 * `jsonParseFallback: {}` keeps the old "a malformed or empty body behaves like
 * an empty object" rule, while a body that really is JSON `null` stays `null`
 * and fails on the same property access the old code did. `parseEmptyJson`
 * keeps 204/205 on that same tolerant path instead of answering with a null body.
 */
async function writeJson(send, url, payload) {
  try {
    const body = await send(url, payload, { jsonParseFallback: {}, parseEmptyJson: true });
    return { status: null, body };
  } catch (error) {
    if (!error?.status) throw error;
    return { status: error.status, body: error.body };
  }
}

export default function AddSystemoneCompatibleModal({ isOpen, onClose, onCreated, onSaved, node }) {
  const v5 = useUiV5();
  const isEdit = !!node;
  const [form, setForm] = useState({ name: "", prefix: "", baseUrl: "http://localhost:3000/v1" });
  const [apiKey, setApiKey] = useState("");
  const [saving, setSaving] = useState(false);
  const [checking, setChecking] = useState(false);
  const [registering, setRegistering] = useState("");
  const [error, setError] = useState("");
  const [discovery, setDiscovery] = useState("");
  const [models, setModels] = useState([]);

  useEffect(() => {
    if (!isOpen) return;
    setForm({ name: node?.name || "", prefix: node?.prefix || "", baseUrl: node?.baseUrl || "http://localhost:3000/v1" });
    setApiKey("");
    setError("");
    setDiscovery("");
    setModels([]);
  }, [isOpen, node]);

  const discover = async () => {
    setChecking(true);
    setError("");
    setDiscovery("");
    setModels([]);
    try {
      // Residual raw call: the failure label below reports the live HTTP status of
      // the check ("Check failed (200)"), and the shared client answers a successful
      // request with the parsed body only, so that status is not available here.
      // Migrating it would freeze the label on a single status code.
      const res = await fetch("/api/provider-nodes/validate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type: "systemone-compatible", baseUrl: form.baseUrl, apiKey }) });
      const data = await res.json().catch(() => ({}));
      if (data.valid) {
        const ids = [...new Map((data.models || []).map((model) => isString(model) ? [model.trim(), { id: model.trim() }] : [model?.id?.trim(), { id: model?.id?.trim(), name: model?.name }]).filter(([id]) => id)).values()];
        setModels(ids);
        setDiscovery(ids.length ? "Choose discovered native model IDs to register." : "No models returned. Register native model ID manually after saving.");
      } else if (data.skipped || data.unsupported) setDiscovery(data.error);
      else setError(data.error || `Check failed (${res.status})`);
    } catch { setError("Network error while checking endpoint"); } finally { setChecking(false); }
  };

  const register = async (model) => {
    if (!node || form.prefix.trim() !== node.prefix) { setError("Save prefix changes before registering models"); return; }
    const id = model.id;
    setRegistering(id);
    setError("");
    try {
      // Residual raw call: registration settles from the status line alone. A success or a
      // conflict (the model is registered already) never reads the body, so a slow or stalled
      // body cannot hold the model in the list or keep its button busy; the shared client parses
      // every non-empty body before answering. Only a rejection reads the body for its message,
      // with the old fallback: malformed or empty behaves like `{}`, JSON `null` fails on access.
      const res = await fetch("/api/models/custom", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ providerAlias: node.prefix, id, name: model.name, type: "systemone" }) });
      if (!res.ok && res.status !== 409) {
        const data = await res.json().catch(() => ({}));
        setError(data.error || `Could not register ${id}`);
        return;
      }
      setModels((current) => current.filter((candidate) => candidate.id !== id));
      setDiscovery(res.status === 409 ? `${id} already registered.` : `Registered ${id}.`);
    } catch { setError(`Network error while registering ${id}`); } finally { setRegistering(""); }
  };

  const save = async (event) => {
    event?.preventDefault();
    setSaving(true);
    setError("");
    try {
      const url = isEdit ? `/api/provider-nodes/${node.id}` : "/api/provider-nodes";
      const payload = isEdit ? form : { ...form, type: "systemone-compatible" };
      const { status, body } = await writeJson(isEdit ? api.put : api.post, url, payload);
      if (status !== null) {
        setError(body.error || `Save failed (${status})`);
        return;
      }
      if (isEdit) onSaved?.(body.node); else onCreated?.(body.node);
    } catch { setError("Network error while saving node"); } finally { setSaving(false); }
  };

  return <Modal surfaceClassName={v5 ? "max-[480px]:max-h-[calc(100dvh-2rem)] max-[480px]:w-full max-[480px]:max-w-none" : ""} open={isOpen} title={isEdit ? "Edit Custom System One" : "Add Custom System One"} subtitle="Native System One endpoint. Connections use saved URL only." onClose={onClose} size="md" footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" form="systemone-node-form" variant="primary" loading={saving} disabled={!form.name.trim() || !form.prefix.trim() || !form.baseUrl.trim()}>Save</Button></>}><form id="systemone-node-form" onSubmit={save} className="flex flex-col gap-4">{error && <p role="alert" className="rounded-dd border border-dd-danger/30 bg-dd-danger/10 px-3 py-2 text-sm text-dd-danger">{error}</p>}<Input label="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Local System One" autoFocus /><Input label="Prefix" value={form.prefix} onChange={(e) => setForm({ ...form, prefix: e.target.value })} placeholder="systemone-local" /><Input label="Base URL" value={form.baseUrl} onChange={(e) => setForm({ ...form, baseUrl: e.target.value })} placeholder="http://localhost:3000/v1" /><div className={v5 ? "flex min-w-0 flex-wrap gap-2 sm:flex-nowrap" : "flex gap-2"}><Input label="API Key (optional)" type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder="Only used for discovery" className="flex-1" /><div className="pt-6"><Button type="button" variant="secondary" onClick={discover} loading={checking} disabled={!form.baseUrl.trim()}>Check</Button></div></div>{discovery && <p role="status" className="text-xs text-dd-muted">{discovery}</p>}{models.length > 0 && (isEdit ? <>{form.prefix.trim() !== node.prefix && <p className="text-xs text-dd-warning">Save prefix change before registering models.</p>}<div className="flex flex-wrap gap-2">{models.map((model) => <Button key={model.id} type="button" size="sm" variant="secondary" onClick={() => register(model)} loading={registering === model.id} disabled={form.prefix.trim() !== node.prefix}>{model.name || model.id}</Button>)}</div></> : <p className="text-xs text-dd-muted">Save node, reopen Edit, then register discovered model IDs.</p>)}<p className="text-xs text-dd-muted">Use base URL or full <code>/systemone</code> endpoint. Manual registration remains available in Models.</p></form></Modal>;
}

AddSystemoneCompatibleModal.propTypes = { isOpen: PropTypes.bool.isRequired, onClose: PropTypes.func.isRequired, onCreated: PropTypes.func, onSaved: PropTypes.func, node: PropTypes.object };
