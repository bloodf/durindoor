"use client";

import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import CliOptionSelect from "./CliOptionSelect.js";
import Input from "@/shared/ui/components/Input.jsx";
import IconButton from "@/shared/ui/components/IconButton.jsx";
import PromptDialog from "@/shared/ui/components/PromptDialog.jsx";
import { UPDATER_CONFIG } from "@/shared/constants/config";
import {
  ENDPOINT_PRESETS_STORAGE_KEY, formatEndpointPresetLabel, migrateEndpointPresets,
  readLastCustomUrl, writeLastCustomUrl,
} from "./cliEndpointPresets";
import { isBrowser } from "../../../../../shared/utils/typeChecks.js";
import { ensureV1 } from "./cliEndpointMatch.js";

// One tool is mounted per detail route. Its draft survives collapsing the card,
// but it must never become the default for another client.
export const EndpointDefaults = createContext(null);

const CUSTOM_VALUE = "__custom__";
const SAVE_VALUE = "__save__";

// Names are select values. Keep the first valid row for each name.
export function uniqueEndpointPresets(rows) {
  const names = new Set();
  return rows.filter(({ name }) => {
    if (names.has(name)) return false;
    names.add(name);
    return true;
  });
}

export function readSavedPresets() {
  if (!isBrowser()) return [];
  try {
    const value = JSON.parse(window.localStorage.getItem(ENDPOINT_PRESETS_STORAGE_KEY) || "[]");
    return uniqueEndpointPresets(migrateEndpointPresets(value));
  } catch {
    return [];
  }
}

// Both pickers need a write result before changing their displayed selection.
// Use the same sanitizer as the fire-and-forget writeEndpointPresets helper.
export function persistEndpointPresets(presets) {
  if (!isBrowser()) return false;
  try {
    window.localStorage.setItem(ENDPOINT_PRESETS_STORAGE_KEY, JSON.stringify(migrateEndpointPresets(presets)));
    return true;
  } catch {
    return false;
  }
}

function buildOptions({
  localPort, requiresExternalUrl, tunnelEnabled, tunnelPublicUrl, tailscaleEnabled, tailscaleUrl,
  cloudEnabled, cloudUrl, savedPresets, withV1,
}) {
  const options = [];
  const wrap = (url) => withV1 ? ensureV1(url) : (url || "").replace(/\/+$/, "");
  if (!requiresExternalUrl) options.push({ value: "local", label: "Local (127.0.0.1)", url: wrap(`http://127.0.0.1:${localPort}`) });
  if (tunnelEnabled && tunnelPublicUrl) options.push({ value: "tunnel", label: "Public tunnel", url: wrap(tunnelPublicUrl) });
  if (tailscaleEnabled && tailscaleUrl) options.push({ value: "tailscale", label: "Tailscale", url: wrap(tailscaleUrl) });
  if (cloudEnabled && cloudUrl) options.push({ value: "cloud", label: "Cloud", url: wrap(cloudUrl) });
  savedPresets.forEach((preset) => options.push({ value: `saved:${preset.name}`, label: formatEndpointPresetLabel(preset), url: preset.baseUrl }));
  options.push({ value: CUSTOM_VALUE, label: "Custom URL…", url: "" });
  return options;
}

export default function BaseUrlSelect({
  value, onChange, requiresExternalUrl = false, tunnelEnabled = false, tunnelPublicUrl = "",
  tailscaleEnabled = false, tailscaleUrl = "", cloudEnabled = false, cloudUrl = "", withV1 = true,
}) {
  const defaults = useContext(EndpointDefaults);
  const localPort = defaults?.localPort ?? UPDATER_CONFIG.appPort;
  const [savedPresets, setSavedPresets] = useState(readSavedPresets);
  const options = useMemo(() => buildOptions({
    localPort, requiresExternalUrl, tunnelEnabled, tunnelPublicUrl, tailscaleEnabled, tailscaleUrl,
    cloudEnabled, cloudUrl, savedPresets, withV1,
  }), [localPort, requiresExternalUrl, tunnelEnabled, tunnelPublicUrl, tailscaleEnabled, tailscaleUrl, cloudEnabled, cloudUrl, savedPresets, withV1]);
  // No saved or custom endpoint is selected without an explicit choice.
  const first = options.find((option) => option.value !== CUSTOM_VALUE && !option.value.startsWith("saved:"));
  const choice = defaults?.endpointChoice;
  // A name can be reused while the tool is collapsed. Never follow it to a new URL.
  const stale = choice && choice.mode !== CUSTOM_VALUE &&
    !options.some((option) => option.value === choice.mode && option.url === choice.url);
  const [mode, setMode] = useState(stale ? CUSTOM_VALUE : choice?.mode || first?.value || CUSTOM_VALUE);
  const [customInput, setCustomInput] = useState(mode === CUSTOM_VALUE ? choice?.url ?? value ?? "" : choice?.draft ?? "");
  const [error, setError] = useState("");
  const [saveOpen, setSaveOpen] = useState(false);
  const initialized = useRef(false);
  useEffect(() => {
    if (initialized.current) return;
    initialized.current = true;
    if (stale) defaults.setEndpointChoice({ mode: CUSTOM_VALUE, url: choice.url });
    if (choice || first) onChange(choice?.url ?? first.url);
  }, [choice, defaults, first, onChange, stale]);

  const choose = (next, url) => {
    setError("");
    setMode(next);
    if (next === CUSTOM_VALUE) setCustomInput(url);
    defaults?.setEndpointChoice({ mode: next, url, draft: next === CUSTOM_VALUE ? url : customInput });
    onChange(url);
  };

  const savePreset = (name) => {
    const trimmed = customInput.trim();
    const savedName = name.trim();
    const updated = [...savedPresets.filter((preset) => preset.name !== savedName), { name: savedName, baseUrl: trimmed }]
      .sort((a, b) => a.name.localeCompare(b.name));
    setSaveOpen(false);
    if (!persistEndpointPresets(updated)) {
      setError("Couldn’t save this endpoint in this browser.");
      return;
    }
    setSavedPresets(updated);
    choose(`saved:${savedName}`, trimmed);
  };

  const deletePreset = () => {
    const updated = savedPresets.filter((preset) => preset.name !== mode.slice(6));
    if (!persistEndpointPresets(updated)) {
      setError("Couldn’t delete this endpoint in this browser.");
      return;
    }
    setSavedPresets(updated);
    choose(CUSTOM_VALUE, (value || "").trim());
  };

  const handleSelect = (next) => {
    if (next === SAVE_VALUE) {
      if (customInput.trim()) setSaveOpen(true);
      return;
    }
    if (next === CUSTOM_VALUE) {
      choose(next, customInput || (value || "").trim() || readLastCustomUrl());
      return;
    }
    const option = options.find((item) => item.value === next);
    if (option) choose(next, option.url);
  };

  const isCustom = mode === CUSTOM_VALUE;
  const canSave = isCustom && customInput.trim().length > 0;
  const selectOptions = [...options, ...(canSave ? [{ value: SAVE_VALUE, label: "+ Save current as…" }] : [])];
  const suggestedName = () => {
    try { return new URL(customInput.trim()).host; } catch { return customInput.trim(); }
  };

  return (
    <>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <div className="flex min-w-0 max-w-full flex-[0_1_auto] items-center gap-2">
          <CliOptionSelect value={mode} onChange={handleSelect} options={selectOptions} size="sm" aria-label="Endpoint" />
          {mode.startsWith("saved:") && <IconButton icon="delete" label="Delete saved endpoint" size="sm" onClick={deletePreset} />}
        </div>
        {isCustom ? (
          <div className="min-w-0 flex-[2_1_12rem]">
            <Input
              size="sm"
              value={customInput}
              onChange={(event) => {
                const next = event.target.value;
                choose(CUSTOM_VALUE, next);
                if (next.trim()) writeLastCustomUrl(next.trim());
              }}
              placeholder={withV1 ? "https://example.com/v1" : "https://example.com"}
              aria-label="Custom endpoint URL"
            />
          </div>
        ) : (
          <code className="min-w-0 flex-[2_1_12rem] select-all break-all text-xs text-dd-muted">{value}</code>
        )}
        {error && <span role="alert" className="w-full text-xs text-dd-danger">{error}</span>}
      </div>
      <PromptDialog open={saveOpen} title="Save endpoint" label="Endpoint name" defaultValue={suggestedName()} submitLabel="Save" onSubmit={savePreset} onCancel={() => setSaveOpen(false)} />
    </>
  );
}
