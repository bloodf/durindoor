"use client";

import api from "@/shared/utils/api";

import { useLayoutEffect, useRef, useState } from "react";
import PropTypes from "prop-types";
import Button from "@/shared/ui/components/Button.jsx";
import Modal from "@/shared/ui/components/Modal.jsx";
import { V5NativeSelect } from "@/shared/ui/v5/NativeSelect.jsx";
import CapacityBadges from "@/shared/components/CapacityBadges";
import { buildCustomCapabilities } from "./customModelCapabilities";
import { probeOutcome } from "@/lib/providers/conversationProbe.js";

const BOOLEAN_CAP_KEYS = [
  { key: "vision", label: "Vision", icon: "visibility" },
  { key: "pdf", label: "PDF", icon: "picture_as_pdf" },
  { key: "audioInput", label: "Audio input", icon: "mic" },
  { key: "videoInput", label: "Video input", icon: "videocam" },
  { key: "imageOutput", label: "Image output", icon: "image" },
  { key: "audioOutput", label: "Audio output", icon: "volume_up" },
  { key: "search", label: "Search", icon: "travel_explore" },
  { key: "reasoning", label: "Reasoning", icon: "psychology" },
  { key: "tools", label: "Tools", icon: "build" },
];

const THINKING_FORMATS = [
  { value: "", label: "Auto (derive from provider)" },
  { value: "openai", label: "OpenAI reasoning" },
  { value: "claude-adaptive", label: "Claude adaptive" },
  { value: "claude-budget", label: "Claude budget" },
  { value: "gemini-level", label: "Gemini level" },
  { value: "gemini-budget", label: "Gemini budget" },
  { value: "zai", label: "Zai / GLM" },
  { value: "qwen", label: "Qwen" },
  { value: "deepseek", label: "DeepSeek" },
  { value: "kimi", label: "Kimi" },
  { value: "minimax", label: "MiniMax" },
  { value: "hunyuan", label: "Hunyuan" },
  { value: "step", label: "Step" },
  { value: "kiro", label: "Kiro" },
];

export default function AddCustomModelModal({ isOpen, providerAlias, providerDisplayAlias, initialModel, onSave, onClose, connections = [] }) {
  const isEdit = Boolean(initialModel);
  const [modelId, setModelId] = useState("");
  const [modelType, setModelType] = useState("llm");
  const [caps, setCaps] = useState({ tools: true });
  // Track which boolean caps the user (or the stored record) actually set —
  // untouched checkboxes must not override static/provider defaults (e.g. a
  // catalog entry with tools:false).
  const [capsTouched, setCapsTouched] = useState(new Set());
  const [contextWindow, setContextWindow] = useState("");
  const [maxOutput, setMaxOutput] = useState("");
  const [thinkingFormat, setThinkingFormat] = useState("");
  const [thinkingCanDisable, setThinkingCanDisable] = useState(true);
  // Only persist thinkingCanDisable when the user touched it (or the stored
  // model already carried it) — otherwise the true default would override
  // provider/pattern fallbacks like thinkingCanDisable:false.
  const [thinkingCanDisableTouched, setThinkingCanDisableTouched] = useState(false);
  const [thinkingRangeMin, setThinkingRangeMin] = useState("");
  const [thinkingRangeMax, setThinkingRangeMax] = useState("");
  const [testStatus, setTestStatus] = useState(null); // null | "testing" | "ok" | "error"
  const [testError, setTestError] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const savingRef = useRef(false);
  const activeRequest = useRef(null);
  const [showCaps, setShowCaps] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);

  const reset = (model = null) => {
    setModelId(model ? model.id : "");
    setModelType(model?.kind || model?.type || "llm");
    const existing = model && model.capabilities ? model.capabilities : {};
    const nextCaps = { tools: true };
    const touched = new Set();
    for (const key of BOOLEAN_CAP_KEYS) {
      if (Object.hasOwn(existing, key.key)) {
        nextCaps[key.key] = existing[key.key];
        touched.add(key.key);
      }
    }
    setCaps(nextCaps);
    setCapsTouched(touched);
    setContextWindow(existing.contextWindow?.toString() ?? "");
    setMaxOutput(existing.maxOutput?.toString() ?? "");
    setThinkingFormat(existing.thinkingFormat ?? "");
    setThinkingCanDisable(existing.thinkingCanDisable !== false);
    setThinkingCanDisableTouched(Object.hasOwn(existing, "thinkingCanDisable"));
    setThinkingRangeMin(existing.thinkingRange?.min?.toString() ?? "");
    setThinkingRangeMax(existing.thinkingRange?.max?.toString() ?? "");
    setTestStatus(null);
    setTestError("");
    setSaveError("");
    // An edit opens on the capability toggles (Vision, Tools, ...), its main purpose.
    setShowCaps(Boolean(model) || touched.size > 0);
    setShowAdvanced(Boolean(existing.thinkingFormat || existing.thinkingRange || existing.contextWindow || existing.maxOutput));
  };

  // Read the latest snapshot only on entry. Refreshes can recreate the same row.
  const initialType = initialModel?.kind || initialModel?.type || "llm";
  const target = isOpen ? JSON.stringify([providerAlias, isEdit, initialModel?.id, initialType]) : null;
  const [draftTarget, setDraftTarget] = useState(null);
  if (target !== draftTarget) {
    setDraftTarget(target);
    if (isOpen) reset(initialModel);
  }
  useLayoutEffect(() => () => { activeRequest.current = null; }, [target]);

  // Strip provider's own alias prefix (e.g. "cc/model" -> "model" for cc provider)
  const stripAlias = (id) => {
    const prefix = `${providerAlias}/`;
    return id.startsWith(prefix) ? id.slice(prefix.length) : id;
  };

  const toggleCap = (key) => {
    setCaps((prev) => ({ ...prev, [key]: !prev[key] }));
    setCapsTouched((prev) => new Set(prev).add(key));
  };

  const handleTest = async () => {
    const cleanId = stripAlias(modelId.trim());
    if (!cleanId || savingRef.current || testStatus === "testing") return;
    const request = Symbol();
    activeRequest.current = request;
    setTestStatus("testing");
    setTestError("");
    try {
      const connectionId = connections.find((connection) => connection.isActive !== false)?.id;
      const data = await api.post("/api/models/test", { model: `${providerAlias}/${cleanId}`, connectionId, kind: modelType }).catch((error) => {
        if (error.body) return error.body;
        throw error;
      });
      if (request !== activeRequest.current) return;
      setTestStatus(probeOutcome(data));
      setTestError(data.error || "");
    } catch (err) {
      if (request !== activeRequest.current) return;
      setTestStatus("error");
      setTestError(err.message);
    }
  };

  const handleSave = async () => {
    const cleanId = stripAlias(modelId.trim());
    if (!cleanId || savingRef.current || testStatus === "testing") return;
    const request = Symbol();
    activeRequest.current = request;
    savingRef.current = true;
    setSaving(true);
    setSaveError("");
    try {
      await onSave({
        id: cleanId,
        type: modelType,
        capabilities: modelType === "llm" ? buildCustomCapabilities({
          booleanCaps: Object.fromEntries(Object.entries(caps).filter(([k]) => capsTouched.has(k))),
          contextWindow,
          maxOutput,
          thinkingFormat,
          thinkingCanDisable: thinkingCanDisableTouched ? thinkingCanDisable : undefined,
          thinkingRangeMin,
          thinkingRangeMax,
        }) : undefined,
      });
    } catch (err) {
      // Keep the modal open with the user's inputs; the parent only closes on
      // success. Surface the API's validation message (e.g. invalid maxOutput).
      if (request !== activeRequest.current) return;
      setSaveError(err?.message || "Failed to save model");
      return;
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === "Enter" && !isEdit) handleTest();
  };

  return (
    <Modal
      pending={saving}
      initialFocus="#custom-model-id"
      footer={<>
        <Button onClick={onClose} variant="ghost" disabled={saving}>Cancel</Button>
        <Button variant="primary" onClick={handleSave} loading={saving} disabled={!modelId.trim() || saving || testStatus === "testing"}>{saving ? (isEdit ? "Saving..." : "Adding...") : (isEdit ? "Save" : "Add Model")}</Button>
      </>}
      surfaceClassName="max-[480px]:max-h-[calc(100dvh-2rem)] max-[480px]:w-full max-[480px]:max-w-none" open={isOpen} onClose={onClose} title={isEdit ? "Edit Custom Model" : "Add Custom Model"}>
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-medium text-dd-muted" htmlFor="custom-model-id">Model ID</label>
          <div className="flex gap-2">
            <input
              id="custom-model-id"
              type="text"
              value={modelId}
              onChange={(e) => { activeRequest.current = null; setModelId(e.target.value); setTestStatus(null); setTestError(""); setSaveError(""); }}
              onKeyDown={handleKeyDown}
              placeholder="e.g. claude-opus-4-5"
              className="h-11 min-w-0 flex-1 rounded-dd border border-dd-border bg-dd-surface px-3 text-[13px] text-dd-text outline-none transition-colors placeholder:text-dd-subtle hover:border-dd-border-subtle focus:border-dd-accent focus-visible:shadow-dd-focus disabled:cursor-not-allowed disabled:opacity-60"
              autoFocus
              disabled={isEdit || saving}
            />
            {!isEdit ? (
              <Button variant="secondary" icon="science" loading={testStatus === "testing"} onClick={handleTest} disabled={!modelId.trim() || saving || testStatus === "testing"}>
                {testStatus === "testing" ? "Testing..." : "Test"}
              </Button>
            ) : null}
          </div>
          <p className="text-xs text-dd-muted break-all">Sent to provider as: <code className="rounded-dd bg-dd-surface-2 px-1 font-mono text-dd-text">{stripAlias(modelId.trim()) || "model-id"}</code></p>
        </div>

        {testStatus === "ok" ? <div className="flex items-center gap-2 text-sm text-dd-success"><span aria-hidden="true" className="material-symbols-outlined text-base">check_circle</span>Model is reachable</div> : null}
        {testStatus === "skipped" ? <div className="flex items-start gap-2 text-sm text-dd-muted" role="status"><span aria-hidden="true" className="material-symbols-outlined text-base shrink-0">info</span><span>{testError}</span></div> : null}
        {testStatus === "error" ? <div className="flex items-start gap-2 text-sm text-dd-danger" role="alert"><span aria-hidden="true" className="material-symbols-outlined text-base shrink-0">cancel</span><span>{testError || "Model not reachable"}</span></div> : null}
        {saveError ? <div className="flex items-center gap-1.5 text-sm text-dd-danger" role="alert"><span aria-hidden="true" className="material-symbols-outlined text-base shrink-0">cancel</span><span>{saveError}</span></div> : null}

        {!isEdit ? (
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-dd-muted">Model type</span>
            <V5NativeSelect aria-label="Model type" size="sm" value={modelType} disabled={saving} onChange={(event) => { const id = modelId; activeRequest.current = null; reset(); setModelId(id); setModelType(event.target.value); }}><option value="llm">Chat / LLM</option><option value="stt">Speech to text</option></V5NativeSelect>
          </div>
        ) : null}
        {modelType === "llm" ? <fieldset disabled={saving} className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" aria-expanded={showCaps} onClick={() => setShowCaps((v) => !v)} className="flex min-h-11 items-center gap-1 text-sm text-dd-muted outline-none hover:text-dd-text focus-visible:shadow-dd-focus">
              <span aria-hidden="true" className="material-symbols-outlined text-sm">{showCaps ? "expand_less" : "expand_more"}</span>
              Capabilities
            </button>
            <CapacityBadges caps={caps} className="flex-wrap" size={14} />
          </div>
          {showCaps ? (
            <div className="flex flex-wrap gap-2">
              {BOOLEAN_CAP_KEYS.map(({ key, label }) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={Boolean(caps[key])}
                  onClick={() => toggleCap(key)}
                  className={`inline-flex min-h-11 items-center gap-1.5 rounded-full border px-2.5 text-xs outline-none transition-colors focus-visible:shadow-dd-focus ${caps[key] ? "border-dd-accent bg-dd-accent-soft text-dd-accent" : "border-dd-border bg-dd-surface-2 text-dd-muted hover:bg-dd-surface-3"}`}
                >
                  <span aria-hidden="true" className="material-symbols-outlined text-sm">{caps[key] ? "check_box" : "check_box_outline_blank"}</span>
                  {label}
                </button>
              ))}
            </div>
          ) : null}

          <button type="button" aria-expanded={showAdvanced} onClick={() => setShowAdvanced((v) => !v)} className="inline-flex min-h-11 items-center gap-1 text-sm text-dd-muted outline-none hover:text-dd-text focus-visible:shadow-dd-focus">
            <span aria-hidden="true" className="material-symbols-outlined text-sm">{showAdvanced ? "expand_less" : "expand_more"}</span>
            Advanced
          </button>

          {showAdvanced ? (
            <div className="grid grid-cols-2 gap-3 rounded-dd-lg bg-dd-surface-2 p-3">
              <label className="flex flex-col gap-1 text-xs font-medium text-dd-muted">Context window
                <input type="number" min={1} value={contextWindow} onChange={(e) => setContextWindow(e.target.value)} placeholder="tokens" className="min-h-11 w-full rounded-dd border border-dd-border bg-dd-surface px-2 text-[13px] text-dd-text outline-none placeholder:text-dd-subtle focus:border-dd-accent focus-visible:shadow-dd-focus" />
              </label>
              <label className="flex flex-col gap-1 text-xs font-medium text-dd-muted">Max output
                <input type="number" min={1} value={maxOutput} onChange={(e) => setMaxOutput(e.target.value)} placeholder="tokens" className="min-h-11 w-full rounded-dd border border-dd-border bg-dd-surface px-2 text-[13px] text-dd-text outline-none placeholder:text-dd-subtle focus:border-dd-accent focus-visible:shadow-dd-focus" />
              </label>
              <div className="col-span-2 flex flex-col gap-1"><span className="text-xs font-medium text-dd-muted">Thinking format</span><V5NativeSelect value={thinkingFormat} onChange={(event) => setThinkingFormat(event.target.value)} aria-label="Thinking format" size="sm">{THINKING_FORMATS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</V5NativeSelect></div>
              <label className="col-span-2 flex min-h-11 items-center gap-2 text-xs text-dd-text"><input id="thinkingCanDisable" type="checkbox" checked={thinkingCanDisable} onChange={(e) => { setThinkingCanDisable(e.target.checked); setThinkingCanDisableTouched(true); }} className="size-4 rounded border-dd-border accent-[var(--dd-accent)]" />Thinking can be disabled</label>
              <label className="flex flex-col gap-1 text-xs font-medium text-dd-muted">Thinking budget min
                <input type="number" min={0} value={thinkingRangeMin} onChange={(e) => setThinkingRangeMin(e.target.value)} placeholder="tokens" className="min-h-11 w-full rounded-dd border border-dd-border bg-dd-surface px-2 text-[13px] text-dd-text outline-none placeholder:text-dd-subtle focus:border-dd-accent focus-visible:shadow-dd-focus" />
              </label>
              <label className="flex flex-col gap-1 text-xs font-medium text-dd-muted">Thinking budget max
                <input type="number" min={0} value={thinkingRangeMax} onChange={(e) => setThinkingRangeMax(e.target.value)} placeholder="tokens" className="min-h-11 w-full rounded-dd border border-dd-border bg-dd-surface px-2 text-[13px] text-dd-text outline-none placeholder:text-dd-subtle focus:border-dd-accent focus-visible:shadow-dd-focus" />
              </label>
            </div>
          ) : null}

        </fieldset> : null}

      </div>
    </Modal>
  );
}

AddCustomModelModal.propTypes = {
  isOpen: PropTypes.bool.isRequired,
  providerAlias: PropTypes.string.isRequired,
  providerDisplayAlias: PropTypes.string.isRequired,
  initialModel: PropTypes['shape']({ id: PropTypes.string, kind: PropTypes.string, type: PropTypes.string, capabilities: PropTypes.object }),
  onSave: PropTypes.func.isRequired,
  connections: PropTypes.arrayOf(PropTypes['shape']({ id: PropTypes.string, isActive: PropTypes.bool })),
  onClose: PropTypes.func.isRequired,
};
