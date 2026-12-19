"use client";

import { useLayoutEffect, useRef, useState } from "react";
import PropTypes from "prop-types";
import Modal from "@/shared/ui/components/Modal.jsx";
import Input from "@/shared/ui/components/Input.jsx";
import Button from "@/shared/ui/components/Button.jsx";
import api from "@/shared/utils/api.js";
import { isString } from "@/shared/utils/typeChecks.js";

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
  const isEdit = !!node;
  const [apiKey, setApiKey] = useState("");
  const [pending, setPending] = useState(null);
  const [error, setError] = useState("");
  const [discovery, setDiscovery] = useState("");
  const [models, setModels] = useState([]);
  const [createdPrefix, setCreatedPrefix] = useState("");
  const active = useRef(null);
  const session = useRef(null);
  const writes = useRef(new Set());
  const [inFlight, setInFlight] = useState([]);
  const target = isEdit ? node.id : null;
  const name = node?.name || "";
  const prefix = node?.prefix || "";
  const baseUrl = node?.baseUrl || "http://localhost:3000/v1";

  const saved = { name, prefix, baseUrl };
  const [form, setForm] = useState(saved);
  const [previous, setPrevious] = useState({ isOpen, target, ...saved });

  // Ignore superseded replies, but keep identical writes locked until they settle,
  // even if the operator closes and reopens the dialog in the meantime.
  function resetResults() {
    setPending(null);
    setError("");
    setDiscovery("");
    setModels([]);
  }

  if (previous.isOpen !== isOpen || previous.target !== target || previous.name !== name ||
      previous.prefix !== prefix || previous.baseUrl !== baseUrl) {
    setPrevious({ isOpen, target, ...saved });
    setCreatedPrefix("");
    resetResults();
    if (isOpen && previous.isOpen && previous.target === target) {
      setForm({
        name: form.name === previous.name ? name : form.name,
        prefix: form.prefix === previous.prefix ? prefix : form.prefix,
        baseUrl: form.baseUrl === previous.baseUrl ? baseUrl : form.baseUrl,
      });
      if (previous.baseUrl !== baseUrl) setApiKey("");
    } else {
      setForm(saved);
      setApiKey("");
    }
  }

  useLayoutEffect(() => {
    active.current = null;
    if (isOpen) session.current = { closed: false };
    else if (session.current) session.current.closed = true;
  }, [isOpen, target, name, prefix, baseUrl]);

  function resetDiscovery() {
    active.current = null;
    resetResults();
  }

  function begin(kind, key, id) {
    if (active.current || (key && writes.current.has(key))) return null;
    if (key) {
      writes.current.add(key);
      setInFlight([...writes.current]);
    }
    const request = { kind, key, id };
    active.current = request;
    setPending(request);
    setError("");
    return request;
  }

  function finish(request) {
    if (request.key) {
      writes.current.delete(request.key);
      setInFlight([...writes.current]);
    }
    if (active.current === request) {
      active.current = null;
      setPending(null);
    }
  }

  const saveKey = JSON.stringify(["save", target, isEdit ? null : form.prefix.trim()]);
  const providerAlias = createdPrefix || prefix;
  const registrationKey = (id) => JSON.stringify(["register", providerAlias, id]);
  const saving = pending?.kind === "save";
  const prefixChanged = form.prefix.trim() !== providerAlias;

  const discover = async () => {
    const request = begin("check");
    if (!request) return;
    setDiscovery("");
    setModels([]);
    try {
      // Residual raw call: the failure label below reports the live HTTP status of
      // the check ("Check failed (200)"), and the shared client answers a successful
      // request with the parsed body only, so that status is not available here.
      // Migrating it would freeze the label on a single status code.
      const res = await fetch("/api/provider-nodes/validate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type: "systemone-compatible", baseUrl: form.baseUrl, apiKey }) });
      const data = await res.json().catch(() => ({}));
      if (active.current !== request) return;
      if (data.valid) {
        const unique = new Map();
        for (const model of Array.isArray(data.models) ? data.models : []) {
          const id = isString(model) ? model.trim() : isString(model?.id) ? model.id.trim() : "";
          if (id) unique.set(id, { id, name: isString(model?.name) ? model.name : undefined });
        }
        const ids = [...unique.values()];
        setModels(ids);
        if (!ids.length) setDiscovery("No models returned. Register native model ID manually after saving.");
        else if (isEdit) setDiscovery("Choose discovered native model IDs to register.");
        else setDiscovery(`Found ${ids.length} ${ids.length === 1 ? "model" : "models"}. Save to choose which to register.`);
      } else if (data.skipped || data.unsupported) setDiscovery(data.error);
      else setError(data.error || `Check failed (${res.status})`);
    } catch {
      if (active.current === request) setError("Network error while checking endpoint");
    } finally {
      finish(request);
    }
  };

  const register = async (model) => {
    if (!providerAlias || prefixChanged) { setError("Save prefix changes before registering models"); return; }
    const id = model.id;
    const request = begin("register", registrationKey(id), id);
    if (!request) return;
    try {
      // Residual raw call: registration settles from the status line alone. A success or a
      // conflict (the model is registered already) never reads the body, so a slow or stalled
      // body cannot hold the model in the list or keep its button busy; the shared client parses
      // every non-empty body before answering. Only a rejection reads the body for its message,
      // with the old fallback: malformed or empty behaves like `{}`, JSON `null` fails on access.
      const res = await fetch("/api/models/custom", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ providerAlias, id, name: model.name, type: "systemone" }) });
      if (active.current !== request) return;
      if (!res.ok && res.status !== 409) {
        const data = await res.json().catch(() => ({}));
        if (active.current !== request) return;
        setError(data.error || `Could not register ${id}`);
        return;
      }
      setModels((current) => current.filter((candidate) => candidate.id !== id));
      setDiscovery(res.status === 409 ? `${id} already registered.` : `Registered ${id}.`);
    } catch {
      if (active.current === request) setError(`Network error while registering ${id}`);
    } finally {
      finish(request);
    }
  };

  const save = async (event) => {
    event?.preventDefault();
    if (createdPrefix) return;
    const request = begin("save", saveKey);
    if (!request) return;
    const owner = session.current;
    try {
      const url = isEdit ? `/api/provider-nodes/${node.id}` : "/api/provider-nodes";
      const payload = isEdit ? form : { ...form, type: "systemone-compatible" };
      const { status, body } = await writeJson(isEdit ? api.put : api.post, url, payload);
      // A closed dialog still reports a committed save until another session opens.
      if (owner !== session.current || (active.current !== request && !owner.closed)) return;
      if (status !== null) {
        if (active.current === request) setError(body.error || `Save failed (${status})`);
        return;
      }
      // Keep only the checked models for this saved endpoint. Registration
      // still needs a separate click per ID and never repeats the key check.
      const created = body.node;
      if (isEdit) onSaved?.(created);
      else if (!owner.closed && models.length && created?.id && created.prefix &&
               created.prefix === form.prefix.trim() && created.baseUrl === form.baseUrl.trim()) {
        setApiKey("");
        setCreatedPrefix(created.prefix);
        setDiscovery("Provider saved. Select a model to register it.");
        onCreated?.(created, { chooseModels: true });
      } else onCreated?.(created);
    } catch {
      if (active.current === request) setError("Network error while saving node");
    } finally {
      finish(request);
    }
  };

  const waitingForSave = inFlight.includes(saveKey);
  const status = saving || waitingForSave ? "Saving node…"
    : pending?.kind === "check" ? "Checking endpoint…"
    : pending?.kind === "register" ? `Registering ${pending.id}…`
    : discovery;

  return (
    <Modal
      surfaceClassName="max-[480px]:max-h-[calc(100dvh-2rem)] max-[480px]:w-full max-[480px]:max-w-none"
      open={isOpen}
      title={createdPrefix ? "Register System One models" : isEdit ? "Edit Custom System One" : "Add Custom System One"}
      subtitle={createdPrefix ? form.name : "Native System One endpoint. Connections use saved URL only."}
      onClose={onClose}
      pending={!!createdPrefix && !!pending}
      size="md"
      footer={createdPrefix ? <Button variant="primary" onClick={onClose} disabled={!!pending}>Done</Button> :
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button
            type="submit"
            form="systemone-node-form"
            variant="primary"
            loading={waitingForSave}
            disabled={!!pending || !form.name.trim() || !form.prefix.trim() || !form.baseUrl.trim()}
          >
            Save
          </Button>
        </>
      }
    >
      <form id="systemone-node-form" onSubmit={save} className="flex min-w-0 flex-col gap-3 [overflow-wrap:anywhere]">
        {!createdPrefix && <>
        <div className="grid gap-3 sm:grid-cols-2">
          <Input label="Name" value={form.name} disabled={saving} autoFocus placeholder="Local System One"
            onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <Input label="Prefix" value={form.prefix} disabled={saving || pending?.kind === "register"} placeholder="systemone-local"
            onChange={(e) => setForm({ ...form, prefix: e.target.value })} />
        </div>
        <Input
          label="Base URL"
          value={form.baseUrl}
          disabled={saving}
          placeholder="http://localhost:3000/v1"
          onChange={(e) => {
            resetDiscovery();
            setForm({ ...form, baseUrl: e.target.value });
          }}
        />
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
          <Input
            label="API Key (optional)"
            type="password"
            value={apiKey}
            disabled={saving}
            placeholder="Discovery only"
            onChange={(e) => {
              resetDiscovery();
              setApiKey(e.target.value);
            }}
          />
          <Button type="button" onClick={discover} loading={pending?.kind === "check"} disabled={!!pending || !form.baseUrl.trim()}>
            Check
          </Button>
        </div>
        </>}
        {error && <p role="alert" className="rounded-dd border border-dd-danger/30 bg-dd-danger/10 px-3 py-2 text-sm text-dd-danger">{error}</p>}
        {status && <p role="status" className="text-xs text-dd-muted">{status}</p>}
        {models.length > 0 && (isEdit || createdPrefix) && (
          <>
            {prefixChanged && <p className="text-xs text-dd-warning">Save prefix change before registering models.</p>}
            <div className="flex max-h-64 flex-col gap-1 overflow-y-auto">
              {models.map((model) => (
                <Button
                  key={model.id}
                  type="button"
                  size="sm"
                  variant="secondary"
                  className="min-w-0 justify-start whitespace-normal text-start"
                  onClick={() => register(model)}
                  loading={inFlight.includes(registrationKey(model.id))}
                  disabled={!!pending || prefixChanged}
                >
                  {model.name || model.id}
                </Button>
              ))}
            </div>
          </>
        )}
        {!createdPrefix && <details className="text-xs text-dd-muted">
          <summary className="cursor-pointer">Endpoint and model details</summary>
          <p className="mt-2">Use the base URL or full <code>/systemone</code> endpoint. The key is only used for discovery.
            You can also register models manually in Models.</p>
        </details>}
      </form>
    </Modal>
  );
}

AddSystemoneCompatibleModal.propTypes = { isOpen: PropTypes.bool.isRequired, onClose: PropTypes.func.isRequired, onCreated: PropTypes.func, onSaved: PropTypes.func, node: PropTypes.object };
