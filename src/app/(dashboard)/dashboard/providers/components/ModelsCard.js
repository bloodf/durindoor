"use client";

import api from "@/shared/utils/api";

import { useState, useCallback, useEffect, useId, useMemo, useRef } from "react";
import PropTypes from "prop-types";
import { Card, Button, Modal, ConfirmModal } from "@/shared/components";
import { getModelsByProviderId, getModelKind } from "@/shared/constants/models";
import { getProviderAlias, getProviderModelsFetcher } from "@/shared/constants/providers";
import { fetchSuggestedModels } from "@/shared/utils/providerModelsFetcher";
import { useCopyToClipboard } from "@/shared/hooks/useCopyToClipboard";
import { useMultiSelect } from "@/shared/hooks/useMultiSelect";
import { probeOutcome } from "@/lib/providers/conversationProbe.js";
import { createBatchResultCollector, loadModelTestResults, modelTestResultKey, persistModelTestResults } from "@/shared/utils/modelTestResults.js";

import useModelProbeErrors from "../[id]/hooks/useModelProbeErrors.js";

/**
 * For replies whose body is rendered or applied: an unreadable or empty body (204/205 too)
 * must reject, never become `null` and then an empty list.
 */
const REQUIRE_JSON = { strictJson: true, parseEmptyJson: true };

// ── ModelRow ───────────────────────────────────────────────────
export function ModelRow({ model, fullModel, copied, onCopy, testStatus, deleteStatus, isCustom, isFree, onDeleteAlias, onTest, isTesting, testDisabled, checkbox }) {
  const borderColor = deleteStatus === "deleting" ? "border-dd-warning/40" : testStatus === "ok" ? "border-dd-success/40" : testStatus === "error" ? "border-dd-danger/40" : testStatus === "testing" ? "border-dd-info/40" : "border-dd-border";
  const iconClass = deleteStatus === "deleting" ? "text-dd-warning" : testStatus === "ok" ? "text-dd-success" : testStatus === "error" ? "text-dd-danger" : "text-dd-muted";

  return (
    <div className={`group px-3 py-2 rounded-lg border ${borderColor} hover:bg-dd-surface-2/50`}>
      <div className="flex items-center gap-2">
        {checkbox}
        <span className={`material-symbols-outlined text-base ${iconClass}`}>
          {deleteStatus === "deleting" ? "delete" : testStatus === "ok" ? "check_circle" : testStatus === "error" ? "cancel" : testStatus === "skipped" ? "info" : "smart_toy"}
        </span>
        <div className="flex min-w-0 flex-col gap-1">
          <code className="break-all text-xs text-dd-muted font-mono bg-dd-surface-2 px-1.5 py-0.5 rounded">{fullModel}</code>
          {model.name && <span className="text-xs text-dd-subtle italic pl-1">{model.name}</span>}
        </div>
        <span role="status" className="text-xs text-dd-muted">
          {testStatus === "testing" ? "Testing…" : testStatus === "ok" ? "Passed" : testStatus === "error" ? "Failed" : testStatus === "skipped" ? "Skipped" : "Not tested"}
        </span>
        {onTest && (
          <div className="relative group/btn">
            <button
              type="button"
              aria-label={isTesting ? `Testing ${model.id}` : `Test ${model.id}`}
              onClick={onTest}
              disabled={isTesting || testDisabled}
              className={`-m-2 inline-flex size-11 items-center justify-center rounded text-dd-muted transition-opacity hover:bg-dd-surface-2 hover:text-dd-accent ${isTesting ? "opacity-100" : "opacity-0 group-hover:opacity-100"}`}
            >
              <span aria-hidden="true" className={`material-symbols-outlined text-sm ${isTesting ? "animate-spin motion-reduce:animate-none" : ""}`}>
                {isTesting ? "progress_activity" : "science"}
              </span>
            </button>
            <span className="pointer-events-none absolute mt-1 top-5 left-1/2 -translate-x-1/2 text-[10px] text-dd-muted whitespace-nowrap opacity-0 group-hover/btn:opacity-100 transition-opacity">
              {isTesting ? "Testing..." : "Test"}
            </span>
          </div>
        )}
        <div className="relative group/btn">
          <button
            type="button"
            aria-label={copied === `model-${model.id}` ? `${model.id} copied` : `Copy ${model.id}`}
            onClick={() => onCopy(fullModel, `model-${model.id}`)}
            className="-m-2 inline-flex size-11 items-center justify-center rounded text-dd-muted hover:bg-dd-surface-2 hover:text-dd-accent"
          >
            <span aria-hidden="true" className="material-symbols-outlined text-sm">{copied === `model-${model.id}` ? "check" : "content_copy"}</span>
          </button>
          <span className="pointer-events-none absolute mt-1 top-5 left-1/2 -translate-x-1/2 text-[10px] text-dd-muted whitespace-nowrap opacity-0 group-hover/btn:opacity-100 transition-opacity">
            {copied === `model-${model.id}` ? "Copied!" : "Copy"}
          </span>
        </div>
        {isFree && <span className="text-[10px] font-bold text-dd-success bg-dd-success/10 px-1.5 py-0.5 rounded">FREE</span>}
        {isCustom && (
          <button
            type="button"
            aria-label={`Remove custom model ${model.id}`}
            onClick={onDeleteAlias}
            className="p-0.5 hover:bg-dd-danger/10 rounded text-dd-muted hover:text-dd-danger opacity-0 group-hover:opacity-100 transition-opacity ml-auto"
          >
            <span aria-hidden="true" className="material-symbols-outlined text-sm">close</span>
          </button>
        )}
      </div>
    </div>
  );
}

ModelRow.propTypes = {
  model: PropTypes['shape']({ id: PropTypes.string.isRequired }).isRequired,
  fullModel: PropTypes.string.isRequired,
  copied: PropTypes.string,
  onCopy: PropTypes.func.isRequired,
  testStatus: PropTypes.oneOf(["ok", "error", "skipped", "testing"]),
  deleteStatus: PropTypes.oneOf(["deleting"]),
  isCustom: PropTypes.bool,
  isFree: PropTypes.bool,
  onDeleteAlias: PropTypes.func,
  onTest: PropTypes.func,
  isTesting: PropTypes.bool,
  testDisabled: PropTypes.bool,
  checkbox: PropTypes.node,
};

// ── AddCustomModelModal ────────────────────────────────────────
function AddCustomModelModal({ isOpen, onSave, onClose }) {
  const modelIdInputId = useId();
  const [modelId, setModelId] = useState("");

  const handleSave = () => {
    if (!modelId.trim()) return;
    onSave(modelId.trim());
    setModelId("");
  };

  return (
    <Modal isOpen={isOpen} title="Add Custom Model" onClose={onClose}>
      <div className="flex flex-col gap-4">
        <div>
          <label htmlFor={modelIdInputId} className="text-xs text-dd-muted mb-1 block">Model ID</label>
          <input
            id={modelIdInputId}
            className="w-full px-3 py-2 text-sm border border-dd-border rounded-lg bg-dd-surface focus:outline-none focus:border-dd-accent"
            value={modelId}
            onChange={(e) => setModelId(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleSave()}
            placeholder="e.g. tts-1-hd"
            autoFocus
          />
        </div>
        <div className="flex gap-2">
          <Button onClick={handleSave} fullWidth disabled={!modelId.trim()}>Add</Button>
          <Button onClick={onClose} variant="ghost" fullWidth>Cancel</Button>
        </div>
      </div>
    </Modal>
  );
}

AddCustomModelModal.propTypes = {
  isOpen: PropTypes.bool.isRequired,
  onSave: PropTypes.func.isRequired,
  onClose: PropTypes.func.isRequired,
};

// ── ModelsCard ─────────────────────────────────────────────────
// Self-contained card: shows models for a provider, filtered by optional `kindFilter`.
// kindFilter: if provided, only shows models with matching type/kinds field.
export default function ModelsCard(props) {
  return <ModelsCardContext key={JSON.stringify([props.providerId, props.kindFilter, props.providerAliasOverride])} {...props} />;
}

function ModelsCardContext({ providerId, kindFilter, providerAliasOverride }) {
  const { copied, copy } = useCopyToClipboard();
  const [modelAliases, setModelAliases] = useState({});
  const [customModels, setCustomModels] = useState([]);
  const [modelTestResults, setModelTestResults] = useState({});
  const [testingModelIds, setTestingModelIds] = useState(() => new Set());
  const [testingBulk, setTestingBulk] = useState(false);
  const [batchMessage, setBatchMessage] = useState("");
  const [batchError, setBatchError] = useState("");
  const [probeConnectionId, setProbeConnectionId] = useState("");
  const [showAddCustomModel, setShowAddCustomModel] = useState(false);
  const [connections, setConnections] = useState([]);
  const [confirmState, setConfirmState] = useState(null);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [deleteStatus, setDeleteStatus] = useState({});
  const abortControllerRef = useRef(null);
  const confirmFiredRef = useRef(false);

  useEffect(() => {
    return () => { abortControllerRef.current?.abort(); abortControllerRef.current = null; };
  }, []);

  const [suggestedModels, setSuggestedModels] = useState([]);

  const providerAlias = providerAliasOverride || getProviderAlias(providerId);
  const effectiveType = kindFilter || "llm";

  const refreshGeneration = useRef(0);
  /**
   * A readable HTTP error skips only its own list. An unreadable body or network failure keeps
   * all three; JSON null throws on access, keeping that list and the ones applied after it.
   */
  const fetchData = useCallback(async () => {
    const generation = ++refreshGeneration.current;
    const read = (url, options) => api.get(url, { ...options, ...REQUIRE_JSON, defaultHeaders: false })
      .catch((error) => { if (error.status) return undefined; throw error; });
    try {
      const [aliasData, connData, customData] = await Promise.all([
        read("/api/models/alias"),
        read("/api/providers", { cache: "no-store" }),
        read("/api/models/custom", { cache: "no-store" }),
      ]);
      if (generation !== refreshGeneration.current) return;
      if (aliasData !== undefined) setModelAliases(aliasData.aliases || {});
      if (connData !== undefined) setConnections((connData.connections || []).filter((c) => c.provider === providerId));
      if (customData !== undefined) setCustomModels(customData.models || []);
    } catch (e) { console.log("ModelsCard fetch error:", e); }
  }, [providerId]);

  useEffect(() => { fetchData(); return () => { refreshGeneration.current++; }; }, [fetchData]);

  useEffect(() => {
    let cancelled = false;
    setSuggestedModels([]);
    const fetcher = getProviderModelsFetcher(providerId, effectiveType);
    if (fetcher) fetchSuggestedModels(fetcher).then((models) => { if (!cancelled) setSuggestedModels(models); });
    return () => { cancelled = true; };
  }, [providerId, effectiveType]);

  const activeConnections = connections.filter((connection) => connection.isActive !== false);
  const activeConnectionId = activeConnections.find((connection) => connection.id === probeConnectionId)?.id || activeConnections[0]?.id;

  useEffect(() => {
    setModelTestResults({});
    setTestingModelIds(new Set());
    setTestingBulk(false);
    setBatchMessage("");
    setBatchError("");
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
  }, [activeConnectionId]);

  useEffect(() => {
    setModelTestResults({});
    setTestingModelIds(new Set());
    setTestingBulk(false);
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
  }, [activeConnectionId]);

  // Restore the last persisted status for this provider's models on the active
  // connection. Live results from this session win over stored ones.
  useEffect(() => {
    let cancelled = false;
    const prefix = `${providerAlias}/`;
    loadModelTestResults(activeConnectionId).then((stored) => {
      if (cancelled) return;
      const restored = {};
      for (const [fullModel, value] of Object.entries(stored)) {
        if (fullModel.startsWith(prefix)) restored[fullModel.slice(prefix.length)] = value.state;
      }
      if (Object.keys(restored).length > 0) setModelTestResults((prev) => ({ ...restored, ...prev }));
    });
    return () => { cancelled = true; };
  }, [providerAlias, activeConnectionId]);

  const handleSetAlias = async (modelId, alias) => {
    const fullModel = `${providerAlias}/${modelId}`;
    try {
      await api.put("/api/models/alias", { model: fullModel, alias });
      await fetchData();
    } catch (e) { console.log("set alias error:", e); }
  };

  const handleDeleteAlias = async (alias) => {
    try {
      await api.del(`/api/models/alias?alias=${encodeURIComponent(alias)}`, { defaultHeaders: false });
      await fetchData();
    } catch (e) { console.log("delete alias error:", e); }
  };

  const handleAddCustomModel = async (modelId) => {
    try {
      await api.post("/api/models/custom", { providerAlias, id: modelId, type: effectiveType });
      await fetchData();
      window.dispatchEvent(new CustomEvent("customModelChanged"));
    } catch (e) { console.log("add custom model error:", e); }
  };

  const handleDeleteCustomModel = async (modelId) => {
    try {
      const params = new URLSearchParams({ providerAlias, id: modelId, type: effectiveType });
      await api.del(`/api/models/custom?${params}`, { defaultHeaders: false });
      await fetchData();
      window.dispatchEvent(new CustomEvent("customModelChanged"));
    } catch (e) { console.log("delete custom model error:", e); }
  };

  const handleTestModel = async (modelId) => {
    if (testingModelIds.has(modelId)) return;
    if (abortControllerRef.current) return;
    setTestingModelIds((prev) => new Set(prev).add(modelId));
    const connectionId = activeConnectionId;
    try {
      // A readable HTTP error body is a probe result; only transport and parse failures are network errors.
      const data = await api.post("/api/models/test", { model: `${providerAlias}/${modelId}`, kind: kindFilter, connectionId }, REQUIRE_JSON).catch((error) => {
        if (error.status) return error.body;
        throw error;
      });
      const outcome = probeOutcome(data);
      if (!isCurrentProbe(modelId)) return;
      setModelTestResults((prev) => ({ ...prev, [modelId]: outcome }));
      recordProbeError(modelId, outcome === "error" ? data.error || "Model not reachable" : null);
      persistModelTestResults({
        [modelTestResultKey(`${providerAlias}/${modelId}`, connectionId)]: { state: outcome, error: data.error || null },
      });
    } catch {
      if (!isCurrentProbe(modelId)) return;
      setModelTestResults((prev) => ({ ...prev, [modelId]: "error" }));
      recordProbeError(modelId, "Network error");
    } finally { if (isCurrentProbe(modelId)) setTestingModelIds((prev) => { const next = new Set(prev); next.delete(modelId); return next; }); }
  };

  // Built-in models — filter by kindFilter if provided
  const allBuiltIn = getModelsByProviderId(providerId);
  const builtInModels = kindFilter
    ? allBuiltIn.filter((m) => {
        if (m.kinds) return m.kinds.includes(kindFilter);
        return getModelKind(m, "llm") === kindFilter;
      })
    : allBuiltIn;

  // Custom models for this provider + kind, dedupe vs built-in
  const myCustomModels = customModels.filter(
    (m) => m.providerAlias === providerAlias
      && getModelKind(m, "llm") === effectiveType
      && !builtInModels.some((b) => b.id === m.id)
  );

  // The media surface can change provider/kind without changing its alias.
  const { error: testError, recordError: recordProbeError, isCurrent: isCurrentProbe } = useModelProbeErrors(
    providerAlias, activeConnectionId, [...builtInModels, ...myCustomModels].map((model) => model.id),
    JSON.stringify([providerId, effectiveType]),
  );

  const probeInventory = JSON.stringify([...builtInModels, ...myCustomModels].map((model) => model.id).sort());
  useEffect(() => {
    const ids = new Set(JSON.parse(probeInventory));
    setTestingModelIds((previous) => new Set([...previous].filter((id) => ids.has(id))));
    setModelTestResults((previous) => Object.fromEntries(Object.entries(previous).filter(([id]) => ids.has(id))));
  }, [probeInventory]);

  const displayModels = builtInModels;
  const suggestedNotAdded = suggestedModels.filter((model) =>
    !builtInModels.some((item) => item.id === model.id) && !myCustomModels.some((item) => item.id === model.id)
  );

  const keyedCustomModels = useMemo(() =>
    myCustomModels.map(m => ({ ...m, _key: `${m.providerAlias}:${m.id}:${m.type}` })),
    [myCustomModels]
  );
  const keyedModels = useMemo(() => [
    ...displayModels.map((model) => ({ ...model, providerAlias, type: kindFilter || getModelKind(model, "llm"), _key: `builtin:${model.id}` })),
    ...keyedCustomModels,
  ], [displayModels, providerAlias, kindFilter, keyedCustomModels]);
  const { selectedIds, selectedItems, allSelected, toggleItem, toggleAll, clearSelection, setSelectedIds } = useMultiSelect(keyedModels, "_key");
  const selectedCustomCount = selectedItems.filter((model) => keyedCustomModels.some((custom) => custom._key === model._key)).length;

  const selectedItemsRef = useRef(selectedItems);
  useEffect(() => { selectedItemsRef.current = selectedItems; }, [selectedItems]);

  /** Keep failed custom-model deletions visible in the confirmation for retry. */
  const handleBulkDelete = () => {
    if (bulkDeleting || selectedCustomCount === 0) return;
    if (testingBulk) return;
    setDeleteError("");
    setConfirmState({
      title: "Delete Custom Models",
      message: `Delete ${selectedCustomCount} custom model(s)?`,
      onConfirm: async () => {
        if (confirmFiredRef.current) return; confirmFiredRef.current = true;
        setDeleteError("");
        setBulkDeleting(true);
        const currentSelected = selectedItemsRef.current.filter((model) => keyedCustomModels.some((custom) => custom._key === model._key));
        setDeleteStatus(Object.fromEntries(currentSelected.map(m => [m.id, "deleting"])));
        try {
          let ok = 0; let failed = 0;
          const deletedKeys = new Set();
          for (const model of currentSelected) {
            try {
              const params = new URLSearchParams({ providerAlias: model.providerAlias, id: model.id, type: model.type });
              await api.del(`/api/models/custom?${params}`, { defaultHeaders: false });
              ok++;
              deletedKeys.add(model._key);
            } catch (err) { console.error("Delete failed:", model.id, err); failed++; }
          }
          // Acknowledged deletions stay removed even when the following refresh fails.
          if (ok > 0) {
            selectedItemsRef.current = currentSelected.filter((model) => !deletedKeys.has(model._key));
            setSelectedIds((previous) => previous.filter((id) => !deletedKeys.has(id)));
            setCustomModels((previous) => previous.filter((model) => !deletedKeys.has(`${model.providerAlias}:${model.id}:${model.type}`)));
            window.dispatchEvent(new CustomEvent("customModelChanged"));
          }
          await fetchData();
          if (failed > 0) {
            setDeleteError("Could not delete custom models. Try again.");
          } else {
            clearSelection();
            setConfirmState(null);
          }
        } finally {
          setDeleteStatus({});
          setBulkDeleting(false);
          confirmFiredRef.current = false;
        }
      }
    });
  };

  const readSSEStream = async (response, onResult, signal) => {
    const reader = response.body.getReader();
    const cancel = () => { reader.cancel().catch(() => {}); };
    signal.addEventListener("abort", cancel, { once: true });
    if (signal.aborted) cancel();
    const decoder = new TextDecoder();
    let buffer = "";
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done || signal.aborted) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";
        for (const line of lines) {
          if (line.startsWith("data: ")) {
            try {
              const data = JSON.parse(line.slice(6));
              onResult(data);
            } catch (err) {
              console.error("SSE parse error:", err);
            }
          }
        }
      }
      if (buffer.trim()) {
        const line = buffer.trim();
        if (line.startsWith("data: ")) {
          try {
            const data = JSON.parse(line.slice(6));
            onResult(data);
          } catch (err) {
            console.error("SSE parse error:", err);
          }
        }
      }
    } finally {
      signal.removeEventListener("abort", cancel);
      try { reader.releaseLock(); } catch {}
    }
  };

  const handleCancelBulkTest = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
  };

  const handleBulkTest = async () => {
    if (abortControllerRef.current || testingBulk || testingModelIds.size > 0 || selectedItems.length === 0) return;
    if (bulkDeleting) return;
    const currentSelected = selectedItemsRef.current;
    if (currentSelected.length > 200) { setBatchError("Select at most 200 models, then retry."); return; }
    if (!activeConnectionId) { setBatchError("Add an active account before testing models."); return; }
    setBatchError("");
    setBatchMessage(`Testing 0 of ${currentSelected.length} models…`);
    setTestingBulk(true);
    const abortCtrl = new AbortController();
    abortControllerRef.current = abortCtrl;
    const connectionId = activeConnectionId;
    const collector = createBatchResultCollector(abortCtrl.signal, connectionId);
    const expected = new Map(currentSelected.map((model) => [`${model.providerAlias}/${model.id}`, model.id]));
    const completed = new Set();
    let streamDone = false;
    let streamError = "";

    setModelTestResults(prev => {
      const updated = { ...prev };
      currentSelected.forEach(m => { updated[m.id] = "testing"; });
      return updated;
    });

    try {
      const models = currentSelected.map(model => ({
        model: `${model.providerAlias}/${model.id}`,
        kind: model.type || "llm",
      }));

      // Stays on raw fetch: success is an SSE stream, and api.post would consume it as JSON.
      // The JSON error read below belongs to the same stream response: only non-OK replies are JSON.
      const res = await fetch("/api/models/test/batch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ models, connectionId }),
        signal: abortCtrl.signal,
      });

      if (abortControllerRef.current !== abortCtrl) return;
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.error || `Request failed (${res.status}). Retry selected models.`);
      }

      await readSSEStream(res, (result) => {
        if (abortControllerRef.current !== abortCtrl || abortCtrl.signal.aborted) return;
        if (result.done) { streamDone = true; return; }
        if (result.model) {
          if (!expected.has(result.model) || completed.has(result.model)) return;
          const status = probeOutcome(result);
          const modelId = expected.get(result.model);
          // Reject context changes as well as events arriving after Stop.
          if (!result.model.startsWith(`${providerAlias}/`) || !isCurrentProbe(modelId)) return;
          if (!collector.accept(result.model, status, result.error)) return;
          completed.add(result.model);
          setBatchMessage(`Testing ${completed.size} of ${currentSelected.length} models…`);
          recordProbeError(modelId, status === "error" ? result.error || "Model not reachable" : null);
          setModelTestResults(prev => ({ ...prev, [modelId]: status }));
        } else if (result.error) {
          streamError = result.error;
        }
      }, abortCtrl.signal);

      if (abortControllerRef.current !== abortCtrl) return;
      if (!abortCtrl.signal.aborted && (streamError || !streamDone || completed.size !== currentSelected.length)) {
        setBatchError(streamError || "The batch ended before all selected models completed. Retry selected models.");
      }
      setBatchMessage(`${abortCtrl.signal.aborted ? "Cancelled" : "Completed"} ${completed.size} of ${currentSelected.length} models.`);
      setModelTestResults(prev => {
        const updated = { ...prev };
        let changed = false;
        for (const key in updated) {
          if (updated[key] === "testing") { delete updated[key]; changed = true; }
        }
        return changed ? updated : prev;
      });
    } catch (err) {
      if (abortControllerRef.current !== abortCtrl) return;
      if (!abortCtrl.signal.aborted) setBatchError(err.message || "Batch test failed. Retry selected models.");
      setBatchMessage(`${abortCtrl.signal.aborted ? "Cancelled" : "Completed"} ${completed.size} of ${currentSelected.length} models.`);
      setModelTestResults(prev => {
        const updated = { ...prev };
        currentSelected.forEach(m => {
          if (updated[m.id] === "testing") delete updated[m.id];
        });
        return updated;
      });
    } finally {
      // A retired context cannot write over its replacement run.
      if (abortControllerRef.current === abortCtrl) persistModelTestResults(collector.results());
      if (abortControllerRef.current === abortCtrl) {
        setTestingBulk(false);
        abortControllerRef.current = null;
      }
    }
  };

  return (
    <>
      <Card>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold">Models{kindFilter ? ` — ${kindFilter.toUpperCase()}` : ""}</h2>
        </div>
        <p role="status" aria-live="polite" className="text-xs text-dd-danger mb-3 break-words">{testError}</p>

        <label className="mb-3 flex flex-wrap items-center gap-2 text-xs text-dd-muted">
          Probe account
          <select aria-label="Probe account" value={activeConnectionId || ""} onChange={(event) => setProbeConnectionId(event.target.value)} className="rounded border border-dd-border bg-dd-surface px-2 py-1 text-dd-text">
            {activeConnections.length === 0 && <option value="">No active account</option>}
            {activeConnections.map((connection) => <option key={connection.id} value={connection.id}>{connection.name || connection.id}</option>)}
          </select>
        </label>
        <p role="status" aria-live="polite" className="mb-2 text-xs text-dd-muted">{batchMessage}</p>
        {batchError && <p role="alert" className="mb-3 break-words text-xs text-dd-danger">{batchError}</p>}
        {keyedModels.length > 0 && (
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 text-xs text-dd-muted cursor-pointer">
              <input
                type="checkbox"
                checked={allSelected}
                onChange={toggleAll}
                disabled={testingBulk || bulkDeleting}
                className="size-4 rounded border-dd-border"
              />
              {allSelected ? "Unselect all" : "Select all"}
            </label>
          </div>
        )}

        {selectedIds.length > 0 && (
          <div className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border border-dd-accent/30 bg-dd-accent-soft px-3 py-2">
            <span className="material-symbols-outlined text-[18px] text-dd-accent">checklist</span>
            <span className="text-xs font-medium text-dd-accent">{selectedIds.length} selected</span>
            <div className="ml-auto flex flex-wrap items-center gap-2">
              {testingBulk ? (
                <Button size="sm" variant="ghost" icon="close" onClick={handleCancelBulkTest}>
                  Cancel
                </Button>
              ) : (
                <Button size="sm" variant="secondary" icon="science" onClick={handleBulkTest} disabled={testingModelIds.size > 0 || !activeConnectionId || selectedIds.length > 200}>
                  Test Selected ({selectedIds.length})
                </Button>
              )}
              <Button size="sm" variant="secondary" icon="delete" onClick={handleBulkDelete} disabled={bulkDeleting || testingBulk || selectedCustomCount === 0}>
                Delete Selected ({selectedCustomCount})
              </Button>
              <Button size="sm" variant="ghost" onClick={clearSelection} disabled={testingBulk || bulkDeleting}>
                Clear
              </Button>
            </div>
          </div>
        )}

        <div className="flex flex-wrap gap-3">
          {displayModels.map((model) => {
            const fullModel = `${providerAlias}/${model.id}`;
            const existingAlias = Object.entries(modelAliases).find(([, m]) => m === fullModel)?.[0];
            return (
              <ModelRow
                key={model.id}
                model={model}
                fullModel={`${providerAlias}/${model.id}`}
                alias={existingAlias}
                copied={copied}
                onCopy={copy}
                onSetAlias={(alias) => handleSetAlias(model.id, alias)}
                onDeleteAlias={() => handleDeleteAlias(existingAlias)}
                testStatus={modelTestResults[model.id]}
                deleteStatus={deleteStatus[model.id]}
                onTest={connections.length > 0 ? () => handleTestModel(model.id) : undefined}
                isTesting={testingModelIds.has(model.id) || modelTestResults[model.id] === "testing"}
                testDisabled={testingBulk}
                isFree={model.isFree}
                checkbox={<input type="checkbox" aria-label={`Select ${model.id}`} checked={selectedIds.includes(`builtin:${model.id}`)} onChange={() => toggleItem(`builtin:${model.id}`)} disabled={testingBulk || bulkDeleting} className="size-4 shrink-0 rounded border-dd-border" />}
              />
            );
          })}

          {keyedCustomModels.map((model) => (
              <ModelRow
                key={model._key}
                model={{ id: model.id, name: model.name }}
                fullModel={`${providerAlias}/${model.id}`}
                copied={copied}
                onCopy={copy}
                onSetAlias={() => {}}
                onDeleteAlias={() => handleDeleteCustomModel(model.id)}
                testStatus={modelTestResults[model.id]}
                deleteStatus={deleteStatus[model.id]}
                onTest={connections.length > 0 ? () => handleTestModel(model.id) : undefined}
                isTesting={testingModelIds.has(model.id) || modelTestResults[model.id] === "testing"}
                testDisabled={testingBulk}
                isCustom
                checkbox={
                  <input
                    type="checkbox"
                    aria-label={`Select ${model.id}`}
                    disabled={testingBulk || bulkDeleting}
                    checked={selectedIds.includes(model._key)}
                    onChange={() => toggleItem(model._key)}
                    className="size-4 shrink-0 rounded border-dd-border"
                  />
                }
              />
          ))}

          <button
            onClick={() => setShowAddCustomModel(true)}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-dashed border-dd-border text-xs text-dd-muted hover:text-dd-accent hover:border-dd-accent/40 transition-colors"
          >
            <span className="material-symbols-outlined text-sm">add</span>
            Add Model
          </button>
        </div>
        {suggestedNotAdded.length > 0 && (
          <div className="mt-4">
            <p className="mb-2 text-xs text-dd-muted">Suggested models from provider:</p>
            <div className="flex flex-wrap gap-2">
              {suggestedNotAdded.map((model) => (
                <button key={model.id} type="button" onClick={() => handleAddCustomModel(model.id)}
                  className="rounded-lg border border-dd-border px-3 py-2 text-xs text-dd-muted hover:border-dd-accent hover:text-dd-accent"
                  title={model.name}>{model.id}</button>
              ))}
            </div>
          </div>
        )}
      </Card>

      <AddCustomModelModal
        isOpen={showAddCustomModel}
        onSave={async (modelId) => {
          await handleAddCustomModel(modelId);
          setShowAddCustomModel(false);
        }}
        onClose={() => setShowAddCustomModel(false)}
      />

      <ConfirmModal
        isOpen={!!confirmState}
        onClose={() => { if (!bulkDeleting) setConfirmState(null); }}
        onConfirm={confirmState?.onConfirm}
        title={confirmState?.title || "Confirm"}
        message={<>{confirmState?.message}{deleteError && <span role="alert" className="block text-dd-danger mt-2">{deleteError}</span>}</>}
        loading={bulkDeleting}
        variant="danger"
      />
    </>
  );
}

ModelsCard.propTypes = ModelsCardContext.propTypes = {
  providerId: PropTypes.string.isRequired,
  kindFilter: PropTypes.string, // e.g. "tts", "embedding" — filters models shown
  providerAliasOverride: PropTypes.string, // override alias (e.g. for custom-embedding nodes using prefix)
};
