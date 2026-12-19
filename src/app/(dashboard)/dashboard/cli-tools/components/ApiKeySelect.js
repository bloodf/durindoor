"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { isRecord, isString } from "@/shared/utils/typeChecks.js";
import Input from "@/shared/ui/components/Input.jsx";
import CliOptionSelect from "./CliOptionSelect.js";
import IconButton from "@/shared/ui/components/IconButton.jsx";
import PromptDialog from "@/shared/ui/components/PromptDialog.jsx";
import ConfirmDialog from "@/shared/ui/components/ConfirmDialog.jsx";
import {
  readKeyPresets,
  upsertKeyPreset,
  deleteKeyPreset,
  subscribeKeyPresets,
  formatKeyPresetLabel,
  maskApiKey,
} from "./cliEndpointPresets";

const CUSTOM_VALUE = "__custom__";
const SAVE_VALUE = "__save_key__";

// API key field with browser-local saved presets (upstream c24a8542 behavior),
// rebuilt on Durin DS primitives (Select/PromptDialog/ConfirmDialog/IconButton).
// Show only masked metadata here. The user must explicitly provide a secret or select a local preset.
export default function ApiKeySelect({ value, onChange, apiKeys = [], keyRequired = false, cloudEnabled = false, className = "", label = "API key" }) {
  const [savedKeys, setSavedKeys] = useState([]);
  // Custom mode is sticky once the user picks it, so the input doesn't jump back to a saved option
  const [customMode, setCustomMode] = useState(false);
  const [saveOpen, setSaveOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const [presetError, setPresetError] = useState("");
  const managedKeys = Array.isArray(apiKeys) ? apiKeys.filter((key) =>
    isRecord(key) && (key.id || key.name) && (key.id == null || isString(key.id)) &&
    (key.name == null || isString(key.name)) && (key.maskedKey == null || isString(key.maskedKey))
  ) : [];

  useEffect(() => {
    const sync = () => setSavedKeys(readKeyPresets());
    sync();
    return subscribeKeyPresets(sync);
  }, []);

  const options = useMemo(
    () => [
      ...savedKeys.map((preset) => ({ value: `saved:${preset.name}`, label: formatKeyPresetLabel(preset), key: preset.key })),
      { value: CUSTOM_VALUE, label: "Custom…", key: "" },
    ],
    [savedKeys]
  );

  // Derive the active option from value — no sync effects needed when the parent updates it
  const matched = value ? options.find((option) => option.key && option.key === value) : null;
  const mode = matched && !customMode ? matched.value : CUSTOM_VALUE;
  const isSaved = mode.startsWith("saved:");
  const canSave = !isSaved && (value || "").trim().length > 0;
  const selectOptions = [...options, ...(canSave ? [{ value: SAVE_VALUE, label: "+ Save current as…" }] : [])];

  const handleSelect = (next) => {
    setPresetError("");
    if (next === SAVE_VALUE) {
      if ((value || "").trim()) setSaveOpen(true);
      return;
    }
    if (next === CUSTOM_VALUE) {
      setCustomMode(true);
      // Only clear when leaving a saved preset — reselecting Custom while an
      // unsaved key is already typed must not discard the secret.
      if (mode !== CUSTOM_VALUE) onChange("");
      return;
    }
    setCustomMode(false);
    const option = options.find((item) => item.value === next);
    if (option) onChange(option.key);
  };

  const savePreset = (name) => {
    const trimmed = (value || "").trim();
    setSaveOpen(false);
    if (!upsertKeyPreset(trimmed, name)) {
      setPresetError("Could not save the key. Check this browser’s storage and try again.");
      return;
    }
    setPresetError("");
    // Normalize the controlled value to the stored (trimmed) key so the
    // exact-match lookup re-selects the new preset after the change event.
    if (trimmed !== (value || "")) onChange(trimmed);
    setCustomMode(false);
  };

  const handleDelete = () => {
    if (!isSaved) return;
    setConfirmDelete(false);
    if (!deleteKeyPreset(mode.slice(6))) {
      setPresetError("Could not delete the saved key. Check this browser’s storage and try again.");
      return;
    }
    setPresetError("");
    // The deleted preset's key stays in the input as a custom value
    setCustomMode(true);
  };

  return (
    <div className={`flex min-w-0 flex-col gap-1.5 ${className}`}>
      <div className="flex min-w-0 flex-wrap items-end gap-2">
        {!isSaved && (
          <div className="min-w-0 flex-[2_1_12rem]">
            <Input
              label={label}
              aria-label={label || "API key"}
              type="password"
              value={value || ""}
              onChange={(event) => { setPresetError(""); setCustomMode(true); onChange(event.target.value); }}
              autoComplete="off"
              placeholder={keyRequired || cloudEnabled ? "Paste the API key secret" : "sk_durindoor or a saved secret"}
              size="sm"
            />
          </div>
        )}
        {(savedKeys.length > 0 || canSave) && (
          <div className="flex min-w-0 flex-[1_1_9rem] items-center gap-2">
            <CliOptionSelect value={mode} onChange={handleSelect} options={selectOptions} size="sm" aria-label="API key preset" className="min-w-0 flex-1" />
            {isSaved && <IconButton icon="delete" label="Delete saved key" size="sm" onClick={() => setConfirmDelete(true)} />}
          </div>
        )}
      </div>
      {presetError && <p role="alert" className="text-xs text-dd-danger">{presetError}</p>}
      {keyRequired && !(value || "").trim() && (
        <p className="text-xs text-dd-muted">
          API key required. <Link href="/dashboard/keys" target="_blank" rel="noopener noreferrer" className="text-dd-accent hover:underline">Get a key</Link>
        </p>
      )}
      {managedKeys.length > 0 && (
        <details className="text-xs text-dd-muted">
          <summary className="cursor-pointer hover:text-dd-text">Managed keys ({managedKeys.length})</summary>
          <ul className="mt-1.5 space-y-1">
            {managedKeys.map((key) => (
              <li key={key.id || key.name} className="flex flex-wrap gap-2 [overflow-wrap:anywhere]">
                <span>{key.name || "Key"}</span><code>{key.maskedKey || "***"}</code>
              </li>
            ))}
          </ul>
          <Link href="/dashboard/keys" target="_blank" rel="noopener noreferrer" className="mt-1.5 inline-block text-dd-accent hover:underline">Manage API keys</Link>
        </details>
      )}
      <PromptDialog
        open={saveOpen}
        title="Save API key in this browser"
        label="Preset name"
        defaultValue={maskApiKey((value || "").trim())}
        submitLabel="Save"
        onSubmit={savePreset}
        onCancel={() => setSaveOpen(false)}
      />
      <ConfirmDialog
        open={confirmDelete}
        title={`Delete saved key "${mode.slice(6)}"?`}
        message="This removes the saved key from this browser."
        confirmLabel="Delete"
        tone="danger"
        onConfirm={handleDelete}
        onCancel={() => setConfirmDelete(false)}
      />
    </div>
  );
}
