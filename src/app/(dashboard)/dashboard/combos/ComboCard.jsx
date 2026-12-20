"use client";


import { useId, useState, useRef } from "react";
import { ModelSelectModal } from "@/shared/components";
import Button from "@/shared/ui/components/Button.jsx";
import { ProviderLogo } from "@/shared/ui/components/ProviderLogo.jsx";
import { compactTokenCount, splitModelIdentity } from "@/shared/ui/v5/combos/model.js";
import Input from "@/shared/ui/components/Input.jsx";
import Select from "@/shared/ui/components/Select.jsx";
import Checkbox from "@/shared/ui/components/Checkbox.jsx";
import { Badge } from "@/shared/ui/components/Badge.jsx";
import IconButton from "@/shared/ui/components/IconButton.jsx";
import { INHERIT_COMBO_STRATEGY } from "@/shared/utils/comboStrategy";
import { aggregateComboCapabilities, overlayComboCapabilities } from "open-sse/providers/capabilities.js";
import { translate } from "@/i18n/runtime";
import ModelSummary from "@/shared/ui/v5/combos/ModelSummary.jsx";
import "@/shared/ui/v5/combos/combos.css";


export function getStrategyOptions(globalStrategy) {
  const options = [
    { value: "fallback", label: translate("Fallback — try in order") },
    { value: "round-robin", label: translate("Round Robin — rotate") },
    { value: "weighted", label: translate("Weighted — random by member weight") },
    { value: "smart-scoring", label: "Smart Scoring — best quota first" },
    { value: "smart", label: translate("Smart — complexity-aware routing") },
    { value: "fusion", label: translate("Fusion — panel + judge") },
  ];
  const globalLabel = options.find((option) => option.value === globalStrategy)?.label.split(" — ")[0];
  return [
    { value: INHERIT_COMBO_STRATEGY, label: `${translate("Inherit global")} (${globalLabel || globalStrategy})` },
    ...options,
  ];
}

export default function ComboCard({ combo, getCaps, comboByName = {}, activeProviders = [], copied, onCopy, onEdit, onDelete, strategy = {}, globalComboStrategy = "fallback", onSetStrategy, allowListEditor, selected = false, onToggleSelect, prunedMembers = [] }) {
  const [showJudgeSelect, setShowJudgeSelect] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [inspected, setInspected] = useState(false);
  const detailId = useId();
  const [timeoutDraft, setTimeoutDraft] = useState(null);
  const [writeState, setWriteState] = useState({ pending: false, error: "", retry: false });
  const rowPending = useRef(false);
  const retryPatch = useRef(null);
  const savePatch = async (patch) => {
    if (rowPending.current) return;
    rowPending.current = true;
    retryPatch.current = patch;
    setWriteState({ pending: true, error: "", retry: false });
    try {
      const result = await onSetStrategy(patch);
      if (result?.ok === false) throw new Error(result.error);
      if (Object.hasOwn(patch, "timeoutMs")) setTimeoutDraft(null);
      setWriteState({ pending: false, error: "", retry: false });
    } catch (error) {
      setWriteState({ pending: false, error: error?.message || translate("Routing change could not be saved."), retry: true });
    } finally {
      rowPending.current = false;
    }
  };
  const saveTimeout = () => {
    if (timeoutDraft === null || rowPending.current) return;
    const seconds = Number(timeoutDraft);
    if (timeoutDraft.trim() === "" || !Number.isSafeInteger(seconds) || seconds < 0 || !Number.isSafeInteger(seconds * 1000)) {
      setWriteState({ pending: false, error: translate("Enter a whole number of seconds, zero or greater."), retry: false });
      return;
    }
    if (seconds * 1000 === (strategy.timeoutMs || 0)) {
      setTimeoutDraft(null);
      return;
    }
    savePatch({ timeoutMs: seconds * 1000 });
  };
  const current = strategy.fallbackStrategy || INHERIT_COMBO_STRATEGY;
  const judge = strategy.judgeModel || "";
  const isFusion = (strategy.fallbackStrategy || globalComboStrategy) === "fusion";
  // Resolve nested model capabilities only for the row being inspected.
  const comboCaps = expanded
    ? overlayComboCapabilities(aggregateComboCapabilities(combo.models, comboByName), combo.capabilities)
    : null;
  const first = combo.models[0];
  const provider = first && (Object.hasOwn(comboByName, first) ? "combo" : splitModelIdentity(first).provider);
  const restricted = combo.allowedConnectionIds?.length || 0;

  return (
    <article className={`group v5-combo-item min-w-0${selected ? " bg-dd-accent-soft/40" : ""}`}>
      <div className="v5-combo-summary">
        <div className="flex min-w-0 items-center gap-2.5">
          <Checkbox checked={selected} onChange={onToggleSelect} disabled={!onToggleSelect} aria-label={`Select ${combo.name}`} className="shrink-0" />
          <button
            type="button"
            aria-label={`Details for ${combo.name}`}
            aria-expanded={expanded}
            aria-controls={detailId}
            className="group/toggle flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-dd text-start outline-none hover:text-dd-accent focus-visible:shadow-dd-focus"
            onClick={() => { setExpanded(!expanded); setInspected(true); }}
          >
            <span aria-hidden="true" className={`material-symbols-outlined shrink-0 text-[18px] text-dd-muted group-hover/toggle:text-dd-accent${expanded ? " rotate-180" : ""}`}>expand_more</span>
            <span className="grid min-w-0 gap-1">
              <code className="truncate font-mono text-[13px] font-semibold" title={combo.name}>{combo.name}</code>
              <span className="flex min-w-0 items-center gap-1.5 text-xs text-dd-muted">
                {provider && <ProviderLogo provider={provider === "google" ? "gemini" : provider} size={16} />}
                <code className="truncate" title={first}>{first || translate("No models")}</code>
                {combo.models.length > 1 && <span className="shrink-0 font-medium text-dd-accent" title={`${combo.models.length} models`}>+{combo.models.length - 1}</span>}
                {restricted > 0 && <span className="inline-flex shrink-0 items-center gap-0.5" title="Restricted connections"><span aria-hidden="true" className="material-symbols-outlined text-[14px]">lock</span>{restricted}</span>}
                {!isFusion && strategy.timeoutMs > 0 && <span className="shrink-0 dd-tnum">· {strategy.timeoutMs / 1000}s</span>}
              </span>
              {prunedMembers.length > 0 && (
                <Badge tone="warning" size="sm" icon="warning" title={`No longer listed by the provider: ${prunedMembers.join(", ")}`}>
                  {prunedMembers.length === 1 ? "1 model no longer listed" : `${prunedMembers.length} models no longer listed`}
                </Badge>
              )}
            </span>
          </button>
        </div>
        <div className="v5-combo-strategy min-w-0">
          <Select
            aria-label={`Strategy for ${combo.name}`}
            options={getStrategyOptions(globalComboStrategy)}
            value={current}
            disabled={writeState.pending}
            onChange={(value) => {
              if (value === current) return;
              if ((value === INHERIT_COMBO_STRATEGY ? globalComboStrategy : value) === "fusion") {
                setExpanded(true);
                setInspected(true);
              }
              savePatch({ fallbackStrategy: value });
            }}
            size="sm"
          />
        </div>
        <div className="flex items-center justify-end gap-0.5">
          <IconButton
            icon={copied === `combo-${combo.id}` ? "check" : "content_copy"}
            label="Copy combo name"
            size="sm"
            onClick={() => onCopy(combo.name, `combo-${combo.id}`)}
            className="text-dd-muted hover:bg-dd-surface-2 hover:text-dd-accent"
          />
          <IconButton icon="edit" label="Edit" size="sm" onClick={onEdit} className="text-dd-muted hover:bg-dd-surface-2 hover:text-dd-accent" />
          <IconButton icon="delete" label="Delete" size="sm" onClick={onDelete} className="text-dd-muted hover:bg-dd-danger/10 hover:text-dd-danger" />
        </div>
      </div>
      {writeState.pending && <p role="status" className="px-3 pb-2 text-xs text-dd-muted">{translate("Saving…")}</p>}
      {writeState.error && (
        <div role="alert" className="flex items-center gap-2 px-3 pb-2 text-xs text-dd-danger">
          {writeState.error}
          {writeState.retry && <Button variant="ghost" size="sm" onClick={() => savePatch(retryPatch.current)}>{translate("Retry")}</Button>}
        </div>
      )}
      <div id={detailId} hidden={!expanded}>
        <div className="v5-combo-details grid min-w-0 gap-4 border-t border-dd-border-subtle bg-dd-surface-2/40 px-3 py-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
              <span className="font-medium text-dd-text">{translate("Models")} ({combo.models.length})</span>
              {comboCaps?.contextWindow > 0 && <span className="text-dd-muted dd-tnum">Context {compactTokenCount(comboCaps.contextWindow)}</span>}
              {comboCaps?.maxOutput > 0 && <span className="text-dd-muted dd-tnum">Output {compactTokenCount(comboCaps.maxOutput)}</span>}
            </div>
            {expanded && <ModelSummary models={combo.models} getCaps={getCaps} comboByName={comboByName} />}
          </div>
          <div className="min-w-0">
            {isFusion ? (
              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                <span className="text-xs font-medium text-dd-muted">{translate("Judge")}</span>
                <button
                  type="button"
                  aria-label="Pick the model that fuses panel answers"
                  onClick={() => setShowJudgeSelect(true)}
                  disabled={writeState.pending}
                  className="inline-flex min-h-11 dd-control-sm max-w-full items-center gap-1 rounded-dd border border-dd-border bg-dd-surface px-2 font-mono text-xs text-dd-accent outline-none hover:bg-dd-accent-soft focus-visible:shadow-dd-focus"
                >
                  <span aria-hidden="true" className="material-symbols-outlined text-[16px]">gavel</span>
                  <span className="truncate">{judge || `${translate("Auto")} — ${first || translate("first model")}`}</span>
                </button>
                {judge && (
                  <IconButton icon="close" label="Reset judge to Auto" size="sm" disabled={writeState.pending}
                    onClick={() => savePatch({ judgeModel: "" })} />
                )}
              </div>
            ) : (
              <div className="v5-combo-timeout text-xs text-dd-muted">
                <span>{translate("Timeout")}</span>
                <Input
                  aria-label={`Timeout for ${combo.name}`}
                  type="number"
                  min="0"
                  step="1"
                  size="sm"
                  value={timeoutDraft ?? String((strategy.timeoutMs || 0) / 1000)}
                  disabled={writeState.pending}
                  onBlur={saveTimeout}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") { event.preventDefault(); saveTimeout(); }
                    if (event.key === "Escape") {
                      setTimeoutDraft(null);
                      setWriteState({ pending: false, error: "", retry: false });
                    }
                  }}
                  onChange={(event) => {
                    setTimeoutDraft(event.target.value);
                    setWriteState({ pending: false, error: "", retry: false });
                  }}
                  className="text-center dd-tnum [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                  placeholder="0"
                  title={translate("Max seconds per model before fallback. 0 = use fetch connect timeout (60s)")}
                />
                <span>{translate("s per model · 0 uses default")}</span>
              </div>
            )}
            {inspected && allowListEditor}
          </div>
        </div>
      </div>
      {showJudgeSelect && (
        <ModelSelectModal
          isOpen
          onClose={() => setShowJudgeSelect(false)}
          onSelect={(model) => { savePatch({ judgeModel: model?.value || "" }); setShowJudgeSelect(false); }}
          activeProviders={activeProviders}
          title={translate("Select Judge Model")}
          addedModelValues={judge ? [judge] : []}
          closeOnSelect
        />
      )}
    </article>
  );
}
