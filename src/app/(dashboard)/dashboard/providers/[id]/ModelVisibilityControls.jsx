"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import PropTypes from "prop-types";
import { isBoolean, isString } from "@/shared/utils/typeChecks.js";
import { Button, Card } from "@/shared/components";
import { canonicalVisibilityProvider, normalizeCombosOnlyProviders } from "@/shared/utils/providerCombosOnly.js";
import { normalizeVisibilityMode, resolveExplicitVisibility } from "@/shared/utils/modelVisibility.js";

const EMPTY_RECORDS = Object.freeze({});
const MODES = [["visible", "Visible"], ["combos_only", "Combos only"], ["hidden", "Hidden"]];
const SCOPES = [["", "All modalities"], ["chat", "Chat"], ["image", "Image"], ["tts", "Text to speech"], ["stt", "Speech to text"], ["embedding", "Embedding"], ["video", "Video"]];

async function readResponse(response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
  return data;
}

/** Model visibility is independent of the disabled-model and catalog allowlist controls. */
export default function ModelVisibilityControls({ provider, models, customModels }) {
  const [snapshot, setSnapshot] = useState(null);
  const [scope, setScope] = useState("");
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [revision, setRevision] = useState(0);
  const providerKey = Object.keys(snapshot?.records || {})[0] || canonicalVisibilityProvider(provider);
  const load = useCallback(async (signal) => {
    const response = await fetch(`/api/provider-models?provider=${encodeURIComponent(provider)}`, { cache: "no-store", signal });
    return readResponse(response);
  }, [provider]);

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal).then(setSnapshot).catch((err) => {
      if (!controller.signal.aborted) setError(err.message || "Could not load model visibility.");
    });
    return () => controller.abort();
  }, [load, revision]);

  const records = snapshot?.records?.[providerKey] || EMPTY_RECORDS;
  const rows = useMemo(() => {
    const ids = new Set([...models.map((model) => model.id), ...customModels.filter((model) => canonicalVisibilityProvider(model.providerAlias) === providerKey).map((model) => model.id), ...Object.keys(records)]);
    return [...ids].filter((id) => isString(id) && id.toLowerCase().includes(query.toLowerCase())).sort();
  }, [models, customModels, providerKey, records, query]);

  const saveModel = async (id, mode) => {
    setBusy(id); setError(""); setNotice("");
    try {
      const body = { modelIds: [id], visibilityMode: mode };
      if (scope) body.modality = scope;
      await readResponse(await fetch(`/api/provider-models?provider=${encodeURIComponent(provider)}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      }));
      setSnapshot(await load());
      setNotice(`Saved visibility for ${id}.`);
    } catch (err) { setError(err.message || "Could not save model visibility. Try again."); }
    finally { setBusy(""); }
  };

  const saveDefault = async (enabled) => {
    setBusy("provider"); setError(""); setNotice("");
    try {
      const [settings, nodeData] = await Promise.all([
        fetch("/api/settings", { cache: "no-store" }).then(readResponse),
        fetch("/api/provider-nodes", { cache: "no-store" }).then(readResponse),
      ]);
      const nodes = nodeData.nodes || [];
      const current = Array.isArray(settings.combosOnlyProviders) ? settings.combosOnlyProviders : [];
      const next = current.filter((entry) => !normalizeCombosOnlyProviders([entry], nodes).includes(canonicalVisibilityProvider(provider, nodes)));
      if (enabled) next.push(provider);
      await readResponse(await fetch("/api/settings", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ combosOnlyProviders: next }) }));
      setSnapshot(await load());
      setNotice("Provider default saved.");
    } catch (err) { setError(err.message || "Could not save provider default. Try again."); }
    finally { setBusy(""); }
  };

  return <Card className="p-4">
    <div className="flex min-w-0 flex-col gap-3">
      <h2 className="text-base font-semibold">Model visibility</h2>
      <p className="text-sm text-dd-muted">Combos-only models can be used in saved combos. Hidden models cannot be used. This setting is separate from disabling models and catalog allowlists.</p>
      {error && <div role="alert" className="text-sm text-dd-danger break-words">{error} <Button size="sm" variant="ghost" onClick={() => { setSnapshot(null); setError(""); setRevision((value) => value + 1); }}>Retry loading</Button></div>}
      {notice && <p role="status" className="text-sm text-dd-success">{notice}</p>}
      {!snapshot ? (!error && <p role="status">Loading model visibility...</p>) : <>
        <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={snapshot.providerCombosOnly} disabled={!!busy} onChange={(event) => saveDefault(event.target.checked)} /> Default this provider to combos only</label>
        <p className="text-xs text-dd-muted">Models without an explicit override inherit this default. Changing the default does not write model overrides. Modality overrides take precedence over the all-modalities setting.</p>
        <div className="flex flex-wrap gap-3">
          <label className="flex flex-col gap-1 text-sm">Scope<select aria-label="Visibility scope" value={scope} onChange={(event) => setScope(event.target.value)} disabled={!!busy} className="min-h-11 rounded-dd border border-dd-border bg-dd-surface px-2">{SCOPES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          <label className="flex min-w-0 flex-1 flex-col gap-1 text-sm">Search models<input value={query} onChange={(event) => setQuery(event.target.value)} className="min-h-11 min-w-0 rounded-dd border border-dd-border bg-dd-surface px-2" /></label>
        </div>
        <div className="max-h-96 overflow-y-auto rounded-dd border border-dd-border">
          {rows.map((id) => {
            const flags = records[id];
            const explicit = scope ? resolveExplicitVisibility(flags, scope) : resolveExplicitVisibility({ visibilityMode: flags?.visibilityMode, isHidden: flags?.isHidden });
            const mode = explicit || (snapshot.providerCombosOnly ? "combos_only" : "visible");
            const scopedOverride = scope && (normalizeVisibilityMode(flags?.visibilityModalities?.[scope]) || (!normalizeVisibilityMode(flags?.visibilityMode) && isBoolean(flags?.hiddenModalities?.[scope]) ? (flags.hiddenModalities[scope] ? "hidden" : "visible") : null));
            const directOverride = scope ? scopedOverride : explicit;
            return <div key={id} className="flex min-w-0 flex-wrap items-center gap-2 border-b border-dd-border p-2 last:border-0">
              <div className="min-w-0 flex-1"><p className="break-all text-sm">{id}</p><p className="text-xs text-dd-muted">{directOverride ? "Explicit override" : explicit ? "Inherited model override" : snapshot.providerCombosOnly ? "Inherited provider default" : "Default visibility"}{busy === id ? " · Saving..." : ""}</p></div>
              <select aria-label={`Visibility for ${id}`} value={directOverride || ""} disabled={!!busy} onChange={(event) => saveModel(id, event.target.value)} className="min-h-11 max-w-full rounded-dd border border-dd-border bg-dd-surface px-2">{!directOverride && <option value="" disabled>Inherited: {MODES.find(([value]) => value === mode)?.[1]}</option>}{MODES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
            </div>;
          })}
          {!rows.length && <p className="p-4 text-sm text-dd-muted">No models match your search.</p>}
        </div>
      </>}
    </div>
  </Card>;
}

ModelVisibilityControls.propTypes = { provider: PropTypes.string.isRequired, models: PropTypes.array.isRequired, customModels: PropTypes.array.isRequired };
