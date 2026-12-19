"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useHydrated } from "@/shared/hooks/useHydrated.js";
import { persistEndpointPresets, readSavedPresets } from "./BaseUrlSelect.js";
import CliOptionSelect from "./CliOptionSelect.js";
import Button from "@/shared/ui/components/Button.jsx";
import IconButton from "@/shared/ui/components/IconButton.jsx";
import PromptDialog from "@/shared/ui/components/PromptDialog.jsx";
import ConfirmDialog from "@/shared/ui/components/ConfirmDialog.jsx";
import {
  buildEndpointPreset,
  knownKeysForSecretMatch,
  readEndpointPresets,
  resolveEndpointPresetSecret,
} from "./cliEndpointPresets";

function presetKeyLabel(preset) {
  return preset?.maskedLabel || (preset?.apiKeyId ? "DurinDoor key" : "No API key");
}

function defaultPresetName(baseUrl) {
  try { return new URL(baseUrl).host; } catch { return baseUrl; }
}

/**
 * Browser-local endpoint presets. Stores base URL + DurinDoor key id (and a
 * masked label) only — never a raw API secret in localStorage (#2252).
 */
export default function EndpointPresetControl({
  baseUrl,
  apiKey,
  apiKeys = [],
  onBaseUrlChange,
  onApiKeyChange,
}) {
  const hydrated = useHydrated();
  const [presets, setPresets] = useState(readSavedPresets);
  const revision = useRef(0);
  const saving = useRef(null);
  const [selectedName, setSelectedName] = useState("");
  const [saveOpen, setSaveOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const [error, setError] = useState("");
  useEffect(() => {
    // Keep the existing legacy migration out of render.
    readEndpointPresets();
    return () => { revision.current += 1; };
  }, []);

  const selectedPreset = useMemo(
    () => presets.find((preset) => preset.name === selectedName) || null,
    [presets, selectedName],
  );
  const options = useMemo(
    () => [
      { value: "", label: "Manual / current endpoint" },
      ...(hydrated ? presets : []).map((preset) => ({
        value: preset.name,
        label: `${preset.name} — ${preset.baseUrl} (${presetKeyLabel(preset)})`,
      })),
    ],
    [presets, hydrated],
  );

  const handleSelect = async (name) => {
    const operation = ++revision.current;
    setError("");
    setSelectedName(name);
    const preset = presets.find((item) => item.name === name);
    if (!preset) return;
    const secret = await resolveEndpointPresetSecret(preset);
    if (operation !== revision.current) return;
    // Apply both draft fields together, and only for the latest selection.
    onBaseUrlChange(preset.baseUrl);
    onApiKeyChange(secret);
  };

  const handleSaveSubmit = async (name) => {
    if (saving.current === revision.current) return;
    const trimmedBaseUrl = (baseUrl || "").trim();
    const trimmedApiKey = (apiKey || "").trim();
    if (!trimmedBaseUrl || !trimmedApiKey) { setSaveOpen(false); return; }
    const operation = ++revision.current;
    saving.current = operation;
    const knownKeys = await knownKeysForSecretMatch(trimmedApiKey, apiKeys)
      .finally(() => { if (saving.current === operation) saving.current = null; });
    if (operation !== revision.current) return;
    const nextPreset = buildEndpointPreset(
      { name: name.trim(), baseUrl: trimmedBaseUrl, apiKey: trimmedApiKey },
      knownKeys,
    );
    if (!nextPreset) { setSaveOpen(false); return; }
    const nextPresets = [...presets.filter((preset) => preset.name !== nextPreset.name), nextPreset]
      .sort((a, b) => a.name.localeCompare(b.name));
    setSaveOpen(false);
    if (!persistEndpointPresets(nextPresets)) {
      setError("Couldn’t save this preset in this browser.");
      return;
    }
    setError("");
    setPresets(nextPresets);
    setSelectedName(nextPreset.name);
  };

  const handleDelete = () => {
    if (!selectedPreset) return;
    revision.current += 1;
    const nextPresets = presets.filter((preset) => preset.name !== selectedPreset.name);
    setConfirmDelete(false);
    if (!persistEndpointPresets(nextPresets)) {
      setError("Couldn’t delete this preset in this browser.");
      return;
    }
    setError("");
    setPresets(nextPresets);
    setSelectedName("");
  };

  const canSave = Boolean(baseUrl && apiKey);

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <span className="w-full shrink-0 text-left text-sm font-semibold text-dd-text sm:w-32 sm:text-right">Preset</span>
      <span className="material-symbols-outlined text-dd-muted text-[14px]" aria-hidden="true">arrow_forward</span>
      <CliOptionSelect aria-label="Endpoint preset" value={selectedName} onChange={handleSelect} options={options} size="sm" className="min-w-0 flex-1 basis-40" />
      <Button
        variant="secondary"
        size="sm"
        onClick={() => setSaveOpen(true)}
        disabled={!canSave}
        title="Save current Base URL and API key reference as a browser-local preset"
      >Save</Button>
      {selectedPreset ? (
        <IconButton icon="delete" label={`Delete preset ${selectedPreset.name}`} size="sm" onClick={() => setConfirmDelete(true)} />
      ) : null}
      {error && <span role="alert" className="w-full text-xs text-dd-danger">{error}</span>}
      <PromptDialog
        open={saveOpen}
        title="Save preset"
        label="Preset name"
        defaultValue={selectedPreset?.name || defaultPresetName((baseUrl || "").trim())}
        submitLabel="Save preset"
        onSubmit={handleSaveSubmit}
        onCancel={() => { revision.current += 1; setSaveOpen(false); }}
      />
      <ConfirmDialog open={confirmDelete} title={`Delete preset "${selectedPreset?.name || ""}"?`} message="This removes the saved endpoint from this browser." confirmLabel="Delete" tone="danger" onConfirm={handleDelete} onCancel={() => setConfirmDelete(false)} />
    </div>
  );
}
