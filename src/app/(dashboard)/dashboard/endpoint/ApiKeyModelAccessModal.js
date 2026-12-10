"use client";

import { useEffect, useId, useRef, useState } from "react";
import PropTypes from "prop-types";
import { Badge } from "@/shared/ui/components/Badge.jsx";
import Button from "@/shared/ui/components/Button.jsx";
import IconButton from "@/shared/ui/components/IconButton.jsx";
import Input from "@/shared/ui/components/Input.jsx";
import Modal from "@/shared/ui/components/Modal.jsx";
import SegmentedControl from "@/shared/ui/components/SegmentedControl.jsx";
import useSettingsStore from "@/store/settingsStore";
import api from "@/shared/utils/api";
import TokenSaverPolicyFields from "@/shared/components/TokenSaverPolicyFields.js";
import SecurityWarning from "./components/SecurityWarning";
import { useUiV5 } from "@/shared/ui/v5/production/uiVersion.js";

const ACCESS_OPTIONS = [
  { value: "all", label: "All models" },
  { value: "allow", label: "Allow only" },
  { value: "deny", label: "Block" },
];
const MAX_PATTERNS = 200;

/**
 * Edit a key's `policy.modelAccess` rule: allow or block models by glob
 * pattern (`openai/*`, `cx/gpt-5.6-sol`). `catalog` is the Keys page policy
 * catalog, offered as suggestions.
 */
export default function ApiKeyModelAccessModal({ apiKey, catalog = [], onClose, onSave }) {
  const uiV5 = useUiV5();
  const current = apiKey?.policy?.modelAccess;
  const [mode, setMode] = useState(() => (ACCESS_OPTIONS.some((o) => o.value === current?.mode) ? current.mode : "all"));
  const [patterns, setPatterns] = useState(() => (Array.isArray(current?.patterns) ? current.patterns : []));
  const [newPattern, setNewPattern] = useState("");
  const settings = useSettingsStore((state) => state.settings);
  const requireApiKey = settings ? settings.requireApiKey === true : true;
  const [tokenSaver, setTokenSaver] = useState(() => apiKey?.policy?.tokenSaver ?? null);
  const [saverTouched, setSaverTouched] = useState(false);
  const savePending = useRef(false);
  const [saving, setSaving] = useState(false);
  // Keep rule-input validation errors separate from save failures so each alert renders once.
  const [ruleError, setRuleError] = useState("");
  const [saveError, setSaveError] = useState("");
  const suggestionsId = useId();

  useEffect(() => { void useSettingsStore.getState().fetchSettings(); }, []);

  const addPattern = () => {
    const pattern = newPattern.trim();
    if (!pattern) return;
    if (patterns.some((p) => p.toLowerCase() === pattern.toLowerCase())) {
      setRuleError("That rule is already in the list.");
      return;
    }
    if (patterns.length >= MAX_PATTERNS) {
      setRuleError(`You can add up to ${MAX_PATTERNS} rules.`);
      return;
    }
    setPatterns((prev) => [...prev, pattern]);
    setNewPattern("");
    setRuleError("");
  };

  const handleSave = async () => {
    if (savePending.current) return;
    savePending.current = true;
    setSaving(true);
    setRuleError("");
    setSaveError("");
    try {
      const payload = { modelAccess: { mode, patterns } };
      if (saverTouched) payload.tokenSaver = tokenSaver;
      // The shared client reads the status before the body: an HTTP failure carries the parsed
      // body, a transport failure carries none. A malformed body falls back to `{}`, exactly like
      // the former `res.json().catch(() => ({}))`, while a literal JSON `null` stays `null` and
      // still fails the unguarded property read below.
      let data;
      try {
        data = await api.put(`/api/keys/${apiKey.id}`, payload, { jsonParseFallback: {} });
      } catch (failure) {
        if (failure.status === undefined) throw failure;
        // Unguarded on purpose: a JSON `null` error body raised a TypeError in the old code, and
        // that runtime message is what the user saw.
        throw new Error(failure.body.error || "Failed to save model access rules.");
      }
      if (!data?.key || data.key.id !== apiKey.id) throw new Error("The saved key response was incomplete. Retry.");
      onSave(data.key);
      onClose();
    } catch (e) {
      setSaveError(e.message || "Failed to save model access rules.");
    } finally {
      savePending.current = false;
      setSaving(false);
    }
  };

  return (
    <Modal
      open={!!apiKey}
      onClose={onClose}
      title={`Model access for ${apiKey?.name || "API key"}`}
      subtitle="Checked after model resolution, on every endpoint. /v1/models only lists what the key may call."
      pending={saving}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button variant="primary" onClick={handleSave} loading={saving}>Save</Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <SegmentedControl size="sm" options={ACCESS_OPTIONS} value={mode} onChange={(next) => { setMode(next); if (next === "all") setRuleError(""); }} aria-label="Model access mode" />

        {!requireApiKey ? (
          <SecurityWarning message="Rules only apply to requests that send this key. Turn on Require API key so requests without a key are rejected." />
        ) : null}

        {mode !== "all" ? (
          <div className="flex flex-col gap-3">
            {patterns.length === 0 ? (
              <p className="rounded-dd border border-dashed border-dd-border px-3 py-4 text-center text-xs text-dd-muted">
                No rules yet. {mode === "allow" ? "An empty allowlist blocks every model." : "An empty blocklist blocks nothing."}
              </p>
            ) : (
              <RuleListRegion enabled={uiV5} label={mode === "allow" ? "Allow list" : "Block list"}>
              <ul className="flex max-h-48 flex-wrap gap-1.5 overflow-y-auto rounded-dd border border-dd-border p-2" aria-label="Model rules">
                {patterns.map((pattern) => (
                  <li key={pattern} className="flex items-center">
                    <Badge tone={mode === "allow" ? "accent" : "warning"} className="font-mono">{pattern}</Badge>
                    <IconButton
                      icon="close"
                      label={`Remove ${pattern}`}
                      variant="ghost"
                      size="sm"
                      onClick={() => setPatterns((prev) => prev.filter((p) => p !== pattern))}
                    />
                  </li>
                ))}
              </ul>
              </RuleListRegion>
            )}
            <div className="flex items-end gap-2">
              <Input
                label="Add a rule"
                hint="Use ids as shown in /v1/models. * is a wildcard, e.g. openai/*"
                value={newPattern}
                list={suggestionsId}
                onChange={(e) => setNewPattern(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addPattern();
                  }
                }}
                placeholder="provider/model or provider/*"
                error={ruleError || undefined}
                className="min-w-0 flex-1"
              />
              <Button icon="add" onClick={addPattern} disabled={!newPattern.trim()}>Add</Button>
            </div>
            <datalist id={suggestionsId}>
              {catalog.map((model) => (
                <option key={model.id} value={model.displayId || model.id} />
              ))}
            </datalist>
          </div>
        ) : null}
        <fieldset disabled={saving} className="min-w-0">
          <TokenSaverPolicyFields disabled={saving} value={tokenSaver} onChange={(next) => { setTokenSaver(next); setSaverTouched(true); }} />
        </fieldset>
        {saveError ? <p role="alert" className="text-xs text-dd-danger">{saveError}</p> : null}
      </div>
    </Modal>
  );
}

/** V5: the rule list is a named, focusable region; otherwise the list renders bare. */
function RuleListRegion({ enabled, label, children }) {
  if (!enabled) return children;
  return <div role="region" aria-label={label} tabIndex={0} className="rounded-dd outline-none focus-visible:shadow-dd-focus">{children}</div>;
}

ApiKeyModelAccessModal.propTypes = {
  apiKey: PropTypes.object,
  catalog: PropTypes.array,
  onClose: PropTypes.func.isRequired,
  onSave: PropTypes.func.isRequired,
};
