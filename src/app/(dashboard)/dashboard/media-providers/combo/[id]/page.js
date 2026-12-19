"use client";

import { requestSettings } from "@/store/settingsStore";

import { useParams, notFound, useRouter } from "next/navigation";
import Image from "next/image";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Card } from "@/shared/ui/components/Card.jsx";
import Disclosure from "@/shared/ui/components/Disclosure.jsx";
import { updateComboStrategy } from "@/shared/utils/comboStrategy";
import Button from "@/shared/ui/components/Button.jsx";
import IconButton from "@/shared/ui/components/IconButton.jsx";
import Input from "@/shared/ui/components/Input.jsx";
import Toggle from "@/shared/ui/components/Toggle.jsx";
import ConfirmDialog from "@/shared/ui/components/ConfirmDialog.jsx";
import EmptyState from "@/shared/ui/components/EmptyState.jsx";
import { ModelSelectModal } from "@/shared/components";
import { ProviderLogo } from "@/shared/ui/components/ProviderLogo.jsx";
import { AI_PROVIDERS, MEDIA_PROVIDER_KINDS } from "@/shared/constants/providers";
import { filterActiveConnections } from "@/shared/utils/connectionStatus";
import api from "@/shared/utils/api.js";

// Parse "providerId/model" or just "providerId" → { providerId, model }
import { isObject, isString } from "../../../../../../shared/utils/typeChecks.js";
function parseModelEntry(entry) {
  if (!isString(entry)) return { providerId: "", model: "" };
  const idx = entry.indexOf("/");
  if (idx < 0) return { providerId: entry, model: "" };
  return { providerId: entry.slice(0, idx), model: entry.slice(idx + 1) };
}

const VALID_NAME_REGEX = /^[a-zA-Z0-9_.\-]+$/;

const KIND_LABELS = {
  webSearch: "Web Search",
  webFetch: "Web Fetch",
  image: "Text to Image",
  tts: "Text To Speech"
};

const EXAMPLE_PATHS = {
  webSearch: "/v1/search",
  webFetch: "/v1/web/fetch",
  image: "/v1/images/generations",
  tts: "/v1/audio/speech"
};

const EXAMPLE_BODIES = {
  webSearch: (n) => ({ model: n, query: "What is the latest news about AI?", search_type: "web", max_results: 5 }),
  webFetch: (n) => ({ model: n, url: "https://example.com", format: "markdown" }),
  image: (n) => ({ model: n, prompt: "A cute cat playing piano", n: 1, size: "1024x1024" }),
  tts: (n) => ({ model: n, input: "Hello, this is a test.", voice: "alloy" })
};

// Map combo.kind → listing route to go back to
function getListingHref(kind) {
  if (kind === "webSearch" || kind === "webFetch") return "/dashboard/media-providers/web";
  return `/dashboard/media-providers/${kind}`;
}

// Start only on Run.
function startPreviewTimer() {
  const start = performance.now();
  return () => Math.round(performance.now() - start);
}

export default function ComboDetailPage() {
  const { id } = useParams();
  return <ComboEditor key={id} id={id} />;
}

function ComboEditor({ id }) {
  const router = useRouter();
  const generation = useRef(null);
  const [saving, setSaving] = useState(false);
  const [combo, setCombo] = useState(null);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState("");
  const [nameError, setNameError] = useState("");
  const [providers, setProviders] = useState([]);
  const [roundRobin, setRoundRobin] = useState(false);
  const [showPicker, setShowPicker] = useState(false);
  const [logs, setLogs] = useState([]);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState(null);
  useEffect(() => () => {
    if (testResult?.blobUrl) URL.revokeObjectURL(testResult.blobUrl);
  }, [testResult]);
  const [testError, setTestError] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [connections, setConnections] = useState([]);
  const [modelAliases, setModelAliases] = useState({});
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [saveError, setSaveError] = useState("");

  // Raw reads on purpose: every status arrives first, then bodies parse one at a
  // time in this order, so a late malformed body keeps what is already shown.
  // The shared client parses eagerly and would change that.
  const fetchAll = useCallback(() => {
    const read = Symbol();
    generation.current = read;
    return Promise.all([
      fetch(`/api/combos/${id}`, { cache: "no-store" }),
      requestSettings({ cache: "no-store" }),
      fetch("/api/usage/logs", { cache: "no-store" }),
      fetch("/api/providers", { cache: "no-store" }),
      fetch("/api/models/alias", { cache: "no-store" }),
    ]).then(async ([comboRes, settingsRes, logsRes, connsRes, aliasesRes]) => {
      const aliases = aliasesRes.ok ? (await aliasesRes.json()).aliases : {};
      const connections = connsRes.ok ? (await connsRes.json()).connections : [];
      if (read !== generation.current) return;
      setModelAliases(aliases || {});
      setConnections(filterActiveConnections(connections));
      if (!comboRes.ok) {setCombo(null);return;}
      const c = await comboRes.json();
      if (read !== generation.current) return;
      setCombo(c);
      setName(c.name);
      setProviders(c.models || []);
      const s = settingsRes.ok ? await settingsRes.json() : {};
      if (read !== generation.current) return;
      setRoundRobin(s.comboStrategies?.[c.name]?.fallbackStrategy === "round-robin");
      const allLogs = logsRes.ok ? await logsRes.json() : [];
      if (read !== generation.current) return;
      setLogs(allLogs.filter((l) => isString(l) && l.includes(c.name)).slice(0, 50));
    }).catch(() => {}).finally(() => {
      if (read === generation.current) setLoading(false);
    });
  }, [id]);

  useEffect(() => { fetchAll(); return () => { generation.current = null; }; }, [fetchAll]);

  const validateName = (v) => {
    if (!v.trim()) {setNameError("Name is required");return false;}
    if (!VALID_NAME_REGEX.test(v)) {setNameError("Only letters, numbers, -, _ and .");return false;}
    setNameError("");
    return true;
  };

  // Writes go through the shared JSON client: save and delete resolve at the
  // response headers, so a success whose body never finishes still saves or
  // leaves. A refusal carries the parsed body and only its `error` field is
  // shown; a malformed or null body falls back to the generic message, while a
  // transport failure keeps its own message.
  const saveCombo = async (patch) => {
    try {
      // The client resolves at the response headers, so an accepted save never
      // waits on a body that may never arrive.
      await api.put(`/api/combos/${id}`, patch, {
        skipSuccessBody: true,
        parseEmptyJson: true,
        jsonParseFallback: {},
      });
      setSaveError("");
      return true;
    } catch (error) {
      // An HTTP refusal keeps its parsed body; a transport failure keeps its own message.
      setSaveError(
        error?.body !== undefined
          ? (error.body?.error || "Failed to save")
          : (error?.message || "Failed to save")
      );
      return false;
    }
  };

  const handleSaveName = async () => {
    if (!validateName(name)) return;
    if (name === combo.name) return;
    setSaving(true);
    try {
      if (await saveCombo({ name })) await fetchAll();
    } finally {
      setSaving(false);
    }
  };

  // Commit the visible order only after acknowledgement. A failed move can be retried.
  const saveOrder = async (next) => {
    if (saving) return;
    setSaving(true);
    try {
      if (await saveCombo({ models: next })) setProviders(next);
    } finally {
      setSaving(false);
    }
  };

  const handleAddModel = async (model) => {
    const value = model?.value || model;
    if (!value || providers.includes(value)) return;
    const next = [...providers, value];
    await saveOrder(next);
  };

  const handleDeselectModel = async (model) => {
    const value = model?.value || model;
    if (!value || !providers.includes(value)) return;
    const next = providers.filter((p) => p !== value);
    await saveOrder(next);
  };

  const handleRemoveProvider = async (idx) => {
    const next = providers.filter((_, i) => i !== idx);
    await saveOrder(next);
  };

  const handleMove = async (idx, dir) => {
    const next = [...providers];
    const swap = idx + dir;
    if (swap < 0 || swap >= next.length) return;
    [next[idx], next[swap]] = [next[swap], next[idx]];
    await saveOrder(next);
  };

  const handleToggleRoundRobin = async (enabled) => {
    setSaving(true);
    try {
      const response = await requestSettings({ cache: "no-store" });
      if (!response.ok) throw new Error();
      const settings = await response.json();
      const strategies = updateComboStrategy(settings.comboStrategies || {}, combo.name, {
        fallbackStrategy: enabled ? "round-robin" : "inherit",
      });
      const saved = await requestSettings({
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ comboStrategies: { [combo.name]: strategies[combo.name] } }),
      });
      if (!saved.ok) throw new Error();
      setRoundRobin(enabled);
      setSaveError("");
    } catch {
      setSaveError("Could not update round robin. Try again.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    setDeleteError("");
    try {
      // defaultHeaders:false keeps the delete bare, and the client resolves at the
      // response headers, so an accepted delete navigates even when the unused
      // success body never arrives.
      await api.del(`/api/combos/${id}`, {
        defaultHeaders: false,
        skipSuccessBody: true,
        parseEmptyJson: true,
        jsonParseFallback: {},
      });
      router.push(getListingHref(combo.kind));
    } catch (error) {
      // An HTTP refusal keeps its parsed body; a transport failure keeps its own message.
      setDeleteError(
        error?.body !== undefined
          ? (error.body?.error || "Failed to delete combo")
          : (error?.message || "Failed to delete combo")
      );
    } finally {
      setShowDeleteConfirm(false);
    }
  };
  // Raw fetch on purpose: the content type decides whether the response is read
  // as a binary image or audio blob, or as JSON.
  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    setTestError("");
    const elapsed = startPreviewTimer();
    try {
      const path = EXAMPLE_PATHS[combo.kind];
      const body = EXAMPLE_BODIES[combo.kind](combo.name);
      const headers = { "Content-Type": "application/json" };
      if (apiKey) headers["Authorization"] = `Bearer ${apiKey}`;
      const res = await fetch(`/api${path}`, { method: "POST", headers, body: JSON.stringify(body) });
      const latencyMs = elapsed();
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setTestError(d?.error?.message || d?.error || `HTTP ${res.status}`);
        setTestResult({ json: JSON.stringify(d, null, 2), latencyMs });
        return;
      }
      const ctype = res.headers.get("content-type") || "";
      // Binary image
      if (ctype.startsWith("image/")) {
        const blob = await res.blob();
        const blobUrl = URL.createObjectURL(blob);
        setTestResult({ imageUrl: blobUrl, blobUrl, latencyMs });
        return;
      }
      // Binary audio
      if (ctype.startsWith("audio/") || ctype === "application/octet-stream") {
        const blob = await res.blob();
        const blobUrl = URL.createObjectURL(blob);
        setTestResult({ audioUrl: blobUrl, blobUrl, latencyMs });
        return;
      }
      // JSON — could be image (data[0].b64_json/url) or generic
      const data = await res.json();
      const first = data?.data?.[0];
      const imageUrl = first?.b64_json ?
      `data:image/png;base64,${first.b64_json}` :
      first?.url || "";
      setTestResult({ json: JSON.stringify(maskB64(data), null, 2), imageUrl, latencyMs });
    } catch (e) {
      setTestError(e.message || "Network error");
    } finally {
      setTesting(false);
    }
  };

  // Mask large b64_json strings to keep JSON view readable
  function maskB64(obj) {
    if (!obj || !isObject(obj)) return obj;
    if (Array.isArray(obj)) return obj.map(maskB64);
    const out = {};
    for (const [k, v] of Object.entries(obj)) {
      out[k] = k === "b64_json" && isString(v) && v.length > 100 ?
      `<${v.length} chars base64>` :
      maskB64(v);
    }
    return out;
  }

  if (loading) return <div className="py-12 text-center text-sm text-dd-muted">Loading...</div>;
  if (!combo) return notFound();

  const kindLabel = KIND_LABELS[combo.kind] || MEDIA_PROVIDER_KINDS.find((k) => k.id === combo.kind)?.label || "Combo";
  const examplePath = EXAMPLE_PATHS[combo.kind];
  const exampleBody = combo.kind && EXAMPLE_BODIES[combo.kind] ? EXAMPLE_BODIES[combo.kind](combo.name) : null;
  const curlExample = examplePath ?
  `curl -X POST ${window.location.origin}${examplePath} \\\n  -H "Content-Type: application/json" \\\n  -H "Authorization: Bearer YOUR_KEY" \\\n  -d '${JSON.stringify(exampleBody)}'` :
  "";
  const backHref = getListingHref(combo.kind);

  return (
    <div className="mx-auto flex w-full max-w-7xl min-w-0 flex-col gap-3 text-dd-text">
      {deleteError && <p role="alert" className="rounded-dd border border-dd-danger/30 bg-dd-danger/10 px-4 py-3 text-[13px] text-dd-danger">{deleteError}</p>}
      {saveError && <p role="alert" className="rounded-dd border border-dd-danger/30 bg-dd-danger/10 px-4 py-3 text-[13px] text-dd-danger">{saveError}</p>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-3">
          <Link href={backHref} aria-label={`Back to ${kindLabel} providers`} className="flex min-h-11 min-w-11 items-center justify-center rounded-dd text-dd-muted outline-none hover:text-dd-accent focus-visible:shadow-dd-focus"><span aria-hidden="true" className="material-symbols-outlined">arrow_back</span></Link>
          <span aria-hidden="true" className="flex size-11 items-center justify-center rounded-dd bg-dd-accent-soft text-dd-accent"><span aria-hidden="true" className="material-symbols-outlined">layers</span></span>
          <div className="min-w-0"><p className="text-xs text-dd-muted">{kindLabel} Combo</p><code className="block truncate text-base font-semibold text-dd-text">{combo.name}</code></div>
        </div>
        <Button disabled={saving} size="sm" variant="danger" icon="delete" onClick={() => setShowDeleteConfirm(true)}>Delete</Button>
      </div>

      <Card>
        <div className="grid min-w-0 items-center gap-3 lg:grid-cols-2">
          <div>
            <Input label="Combo Name" value={name} onChange={(e) => {setName(e.target.value);validateName(e.target.value);}} disabled={saving} error={nameError} />
            {name !== combo.name && (
              <div className="mt-1 flex flex-wrap gap-1">
                <Button size="sm" variant="primary" disabled={saving || !!nameError} onClick={handleSaveName}>Save name</Button>
                <Button size="sm" variant="ghost" disabled={saving} onClick={() => { setName(combo.name); setNameError(""); }}>Discard</Button>
              </div>
            )}
          </div>
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[13px] font-medium text-dd-text">Round Robin</p>
              <p className="text-xs text-dd-muted">Rotate providers across requests instead of strict fallback order.</p>
            </div>
            <Toggle disabled={saving} aria-label="Round Robin" checked={roundRobin} onChange={handleToggleRoundRobin} />
          </div>
        </div>
      </Card>

      <Card>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-dd-text">Providers</h2>
            <p className="text-xs text-dd-muted">Tried in order (top-down) or rotated when round-robin is on.</p>
          </div>
          <Button size="sm" variant="primary" icon="add" disabled={saving} onClick={() => setShowPicker(true)}>Add Provider</Button>
        </div>
        {providers.length === 0 ? (
          <EmptyState icon="layers" title="No providers yet" message="Add a provider to build this combo." />
        ) : (
          <div className="flex flex-col gap-2">
            {providers.map((entry, idx) => {
              const { providerId, model } = parseModelEntry(entry);
              const p = AI_PROVIDERS[providerId];
              return (
                <div key={`${entry}-${idx}`} className="flex items-center gap-3 rounded-dd bg-dd-surface-2 p-2">
                  <span className="w-5 shrink-0 text-center text-xs text-dd-muted">{idx + 1}</span>
                  <ProviderLogo provider={providerId} size={24} className="shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-medium text-dd-text">{p?.name || providerId}</div>
                    {model && <code className="block truncate text-[11px] text-dd-muted">{model}</code>}
                  </div>
                  <div className="flex items-center gap-0.5">
                    <IconButton size="sm" icon="arrow_upward" label="Move up" onClick={() => handleMove(idx, -1)} disabled={saving || idx === 0} />
                    <IconButton size="sm" icon="arrow_downward" label="Move down" onClick={() => handleMove(idx, 1)} disabled={saving || idx === providers.length - 1} />
                    <IconButton size="sm" icon="close" label="Remove provider" disabled={saving} onClick={() => handleRemoveProvider(idx)} />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {combo.kind && examplePath && (
        <Card>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-dd-text">Test Example</h2>
            <Button size="sm" variant="primary" icon="play_arrow" onClick={handleTest} disabled={saving || testing || providers.length === 0}>
              {testing ? "Running..." : "Run"}
            </Button>
          </div>
          <Input type="password" label="API key secret" value={apiKey} onChange={(event) => setApiKey(event.target.value)} autoComplete="off" placeholder="Paste a saved API key secret" className="font-mono" />
          <Disclosure title="cURL example" icon="code">
            <pre tabIndex={0} aria-label="API request example" className="mt-3 max-h-44 overflow-auto whitespace-pre-wrap break-all rounded-dd bg-dd-surface-2 p-3 text-xs text-dd-text" role="region">{curlExample}</pre>
          </Disclosure>
          {testError && <p role="alert" className="mt-3 break-words text-xs text-dd-danger">{testError}</p>}
          {testResult && (
            <div className="mt-3 flex flex-col gap-3">
              {testResult.latencyMs != null && <span className="text-[11px] text-dd-muted">⚡ {testResult.latencyMs}ms</span>}
              {testResult.imageUrl && (
                <div>
                  <div className="mb-1.5 flex items-center justify-end">
                    <a href={testResult.imageUrl} download="image.png" className="inline-flex items-center gap-1 text-xs text-dd-muted outline-none transition-colors hover:text-dd-accent focus-visible:shadow-dd-focus">
                      <span aria-hidden="true" className="material-symbols-outlined text-[14px]">download</span>Download
                    </a>
                  </div>
                  <Image unoptimized width={512} height={512} loading="eager" src={testResult.imageUrl} alt="Generated" className="h-auto w-auto max-w-full rounded-dd border border-dd-border" />
                </div>
              )}
              {testResult.audioUrl && (
                <div>
                  <div className="mb-1.5 flex items-center justify-end">
                    <a href={testResult.audioUrl} download="speech.mp3" className="inline-flex items-center gap-1 text-xs text-dd-muted outline-none transition-colors hover:text-dd-accent focus-visible:shadow-dd-focus">
                      <span aria-hidden="true" className="material-symbols-outlined text-[14px]">download</span>Download
                    </a>
                  </div>
                  <audio controls src={testResult.audioUrl} className="w-full" />
                </div>
              )}
              {testResult.json && <pre tabIndex={0} aria-label="API response output" className="max-h-[300px] overflow-auto whitespace-pre-wrap break-all rounded-dd bg-dd-surface-2 p-3 text-xs text-dd-text" role="region">{testResult.json}</pre>}
            </div>
          )}
        </Card>
      )}

      <Disclosure title="Usage Logs" summary={logs.length} icon="history">
        {logs.length === 0 ? (
          <p className="text-xs italic text-dd-muted">No usage yet.</p>
        ) : (
          <pre tabIndex={0} aria-label="Connection logs" className="max-h-[400px] overflow-auto whitespace-pre-wrap rounded-dd bg-dd-surface-2 p-3 text-[11px] text-dd-text" role="region">{logs.join("\n")}</pre>
        )}
      </Disclosure>

      <ModelSelectModal
        isOpen={showPicker}
        onClose={() => setShowPicker(false)}
        onSelect={handleAddModel}
        onDeselect={handleDeselectModel}
        activeProviders={connections}
        modelAliases={modelAliases}
        title={`Add ${kindLabel} Model`}
        kindFilter={combo.kind}
        addedModelValues={providers}
        closeOnSelect={false} />
      <ConfirmDialog
        open={showDeleteConfirm}
        title={`Delete combo "${combo.name}"?`}
        message="This removes the combo and cannot be undone."
        confirmLabel="Delete"
        cancelLabel="Cancel"
        tone="danger"
        onConfirm={handleDelete}
        onCancel={() => setShowDeleteConfirm(false)}
      />
      
    </div>);

}