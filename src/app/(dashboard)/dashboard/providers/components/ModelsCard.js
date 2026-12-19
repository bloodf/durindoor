"use client";

import api from "@/shared/utils/api";
import { isBoolean, isRecord, isString } from "@/shared/utils/typeChecks.js";

import { useState, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef } from "react";
import PropTypes from "prop-types";
import { Card, Button, Modal, ConfirmModal } from "@/shared/components";
import IconButton from "@/shared/ui/components/IconButton.jsx";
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

const hasText = (value) => isString(value) && value.trim().length > 0;
const isNamedRow = (row) => isRecord(row) && hasText(row.id) && (row.name == null || isString(row.name));
const isConnection = (row) => isNamedRow(row) && hasText(row.provider)
  && (row.isActive === undefined || isBoolean(row.isActive));
const isCustomModel = (row) => isNamedRow(row) && hasText(row.providerAlias)
  && (row.kind == null || hasText(row.kind)) && (row.type == null || hasText(row.type));

// A partial first load can show usable rows. Never replace a confirmed list, even an empty one.
function applyRows(input, valid, setRows) {
  if (!Array.isArray(input)) return false;
  const rows = input.filter(valid);
  const complete = rows.length === input.length;
  setRows((previous) => complete ? rows : previous ?? rows);
  return complete;
}

// ── ModelRow ───────────────────────────────────────────────────
export function ModelRow({ model, fullModel, copied, onCopy, testStatus, deleteStatus, isCustom, isFree, onDeleteAlias, onTest, isTesting, testDisabled, checkbox }) {
  const borderColor = deleteStatus === "deleting" ? "border-dd-warning/40" : testStatus === "ok" ? "border-dd-success/40" : testStatus === "error" ? "border-dd-danger/40" : testStatus === "testing" ? "border-dd-info/40" : "border-dd-border";
  const iconClass = deleteStatus === "deleting" ? "text-dd-warning" : testStatus === "ok" ? "text-dd-success" : testStatus === "error" ? "text-dd-danger" : "text-dd-muted";

  const removing = deleteStatus === "deleting";
  const status = removing ? "Removing…" : isTesting || testStatus === "testing" ? "Testing…" :
    testStatus === "ok" ? "Passed" : testStatus === "error" ? "Failed" : testStatus === "skipped" ? "Skipped" : "Not tested";
  const hasCopy = copied === `model-${model.id}`;

  return (
    <div className={`group @container min-w-0 rounded-dd border px-2.5 py-1.5 ${borderColor} hover:bg-dd-surface-2/50`}>
      <div className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-x-2 gap-y-0.5 @sm:grid-cols-[auto_minmax(0,1fr)_auto]">
        {checkbox}
        <div className="min-w-0">
          <code className="block break-all font-mono text-xs text-dd-text" title={fullModel}>{fullModel}</code>
          {model.name && model.name !== model.id && <span className="block break-words text-xs text-dd-muted">{model.name}</span>}
        </div>
        <div className="col-span-2 flex flex-wrap items-center justify-between gap-x-2 @sm:col-span-1">
          <div className={`flex items-center gap-1 text-xs ${iconClass}`}>
            <span aria-hidden="true" className="material-symbols-outlined text-base">
              {removing ? "delete" : testStatus === "ok" ? "check_circle" : testStatus === "error" ? "cancel" : testStatus === "skipped" ? "info" : "smart_toy"}
            </span>
            <span role="status">{status}</span>
            {isFree && <span className="text-[10px] font-semibold text-dd-success">FREE</span>}
          </div>
          <div className="ms-auto flex shrink-0 items-center">
            {onTest && (
              <IconButton size="sm" icon={isTesting ? "progress_activity" : "science"}
                label={isTesting ? `Testing ${model.id}` : `Test ${model.id}`}
                onClick={onTest} disabled={isTesting || testDisabled || removing} />
            )}
            <IconButton size="sm" icon={hasCopy ? "check" : "content_copy"}
              label={hasCopy ? `${model.id} copied` : `Copy ${model.id}`}
              onClick={() => onCopy(fullModel, `model-${model.id}`)} />
            {isCustom && (
              <IconButton size="sm" icon="delete" label={`Remove custom model ${model.id}`}
                disabled={removing} onClick={onDeleteAlias} className="hover:text-dd-danger" />
            )}
          </div>
        </div>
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
function AddCustomModelModal({ isOpen, onSave, onClose, saving, error }) {
  const modelIdInputId = useId();
  const [modelId, setModelId] = useState("");

  return (
    <Modal isOpen={isOpen} title="Add Custom Model" onClose={() => { if (!saving) onClose(); }}>
      <form className="flex flex-col gap-3" onSubmit={(event) => {
        event.preventDefault();
        if (!saving && modelId.trim()) onSave(modelId.trim());
      }}>
        <div>
          <label htmlFor={modelIdInputId} className="mb-1 block text-xs text-dd-muted">Model ID</label>
          <input
            id={modelIdInputId}
            className="w-full rounded-dd border border-dd-border bg-dd-surface px-3 py-2 text-sm focus:border-dd-accent focus:outline-none"
            value={modelId}
            disabled={saving}
            onChange={(e) => setModelId(e.target.value)}
            placeholder="e.g. tts-1-hd"
            autoFocus
          />
        </div>
        {error && <p role="alert" className="break-words text-xs text-dd-danger">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" size="sm" onClick={onClose} variant="ghost" disabled={saving}>Cancel</Button>
          <Button type="submit" size="sm" disabled={saving || !modelId.trim()}>{saving ? "Adding…" : "Add"}</Button>
        </div>
      </form>
    </Modal>
  );
}

AddCustomModelModal.propTypes = {
  saving: PropTypes.bool,
  error: PropTypes.string,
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

function ModelsCardContext({ providerId, kindFilter, providerAliasOverride, accounts }) {
  const { copied, copy } = useCopyToClipboard();
  const [modelAliases, setModelAliases] = useState({});
  const [customModels, setCustomModels] = useState(null);
  const [listError, setListError] = useState("");
  const [modelTestResults, setModelTestResults] = useState({});
  const [testingModelIds, setTestingModelIds] = useState(() => new Set());
  const [testingBulk, setTestingBulk] = useState(false);
  const [batchMessage, setBatchMessage] = useState("");
  const [batchError, setBatchError] = useState("");
  const [probeConnectionId, setProbeConnectionId] = useState("");
  const [showAddCustomModel, setShowAddCustomModel] = useState(false);
  const [savingModel, setSavingModel] = useState("");
  const [modelError, setModelError] = useState("");
  const addingRef = useRef(false);
  const removingRef = useRef(new Set());
  const [allConnections, setConnections] = useState(null);
  const [confirmState, setConfirmState] = useState(null);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [deleteStatus, setDeleteStatus] = useState({});
  const abortControllerRef = useRef(null);
  const confirmFiredRef = useRef(false);

  const [suggestedModels, setSuggestedModels] = useState([]);

  const providerAlias = providerAliasOverride || getProviderAlias(providerId);
  const effectiveType = kindFilter || "llm";
  // When an account editor is present, its confirmed choices also drive tests.
  // Standalone, OAuth and no-auth views still resolve their own accounts.
  const managedAccounts = accounts !== undefined;

  const refreshGeneration = useRef(null);
  /**
   * A readable HTTP error skips only its own list. An unreadable body or network failure keeps
   * all three; JSON null throws on access, keeping that list and the ones applied after it.
   */
  const fetchData = useCallback(async () => {
    const generation = Symbol();
    refreshGeneration.current = generation;
    const read = (url, options) => api.get(url, { ...options, ...REQUIRE_JSON, defaultHeaders: false })
      .catch((error) => { if (error.status) return undefined; throw error; });
    try {
      const [aliasData, connData, customData] = await Promise.all([
        read("/api/models/alias"),
        managedAccounts ? undefined : read("/api/providers", { cache: "no-store" }),
        read("/api/models/custom", { cache: "no-store" }),
      ]);
      if (generation !== refreshGeneration.current) return;
      const failed = [];
      const aliases = aliasData === undefined ? undefined : aliasData.aliases;
      if (isRecord(aliases) && Object.entries(aliases).every(([key, value]) => hasText(key) && hasText(value))) {
        setModelAliases(aliases);
      } else failed.push("aliases");
      if (!managedAccounts && (connData === undefined || !applyRows(connData.connections, isConnection, setConnections))) failed.push("accounts");
      if (customData === undefined || !applyRows(customData.models, isCustomModel, setCustomModels)) failed.push("custom models");
      setListError(failed.length ? `Could not load all ${failed.join(", ")}.` : "");
    } catch (e) {
      if (generation !== refreshGeneration.current) return;
      console.log("ModelsCard fetch error:", e);
      setListError("Could not load model data.");
    }
  }, [managedAccounts]);

  // The keyed parent starts a new catalog when provider or type changes.
  // Allow Strict Mode to retire its first mount before issuing any reads.
  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      fetchData();
      const fetcher = getProviderModelsFetcher(providerId, effectiveType);
      if (fetcher) fetchSuggestedModels(fetcher).then((models) => {
        if (!cancelled && Array.isArray(models)) setSuggestedModels(models.filter(isNamedRow));
      }).catch(() => { /* The primary catalog works without suggestions. */ });
    });
    return () => {
      cancelled = true;
      refreshGeneration.current = null;
    };
  }, [providerId, effectiveType, fetchData]);

  const connections = ((managedAccounts ? accounts : allConnections) ?? [])
    .filter((connection) => isConnection(connection) && connection.provider === providerId);
  const activeConnections = connections.filter((connection) => connection.isActive !== false);
  const activeConnectionId = activeConnections.find((connection) => connection.id === probeConnectionId)?.id || activeConnections[0]?.id;

  useLayoutEffect(() => () => {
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

  // A rejected write is retryable with the same draft. A failed refresh after
  // a successful write is a read error and must never repeat the mutation.
  const handleAddCustomModel = async (modelId) => {
    if (addingRef.current || bulkDeleting) return;
    addingRef.current = true;
    setSavingModel(modelId);
    setModelError("");
    try {
      await api.post("/api/models/custom", { providerAlias, id: modelId, type: effectiveType });
      setShowAddCustomModel(false);
      await fetchData();
      window.dispatchEvent(new CustomEvent("customModelChanged"));
    } catch {
      setModelError("Could not add the model. Check the model ID and try again.");
    } finally {
      addingRef.current = false;
      setSavingModel("");
    }
  };

  const handleDeleteCustomModel = async (modelId) => {
    if (bulkDeleting || removingRef.current.has(modelId)) return;
    removingRef.current.add(modelId);
    setModelError("");
    setDeleteStatus((previous) => ({ ...previous, [modelId]: "deleting" }));
    try {
      const params = new URLSearchParams({ providerAlias, id: modelId, type: effectiveType });
      await api.del(`/api/models/custom?${params}`, { defaultHeaders: false });
      await fetchData();
      window.dispatchEvent(new CustomEvent("customModelChanged"));
    } catch {
      setModelError(`Could not remove ${modelId}. Try again.`);
    } finally {
      removingRef.current.delete(modelId);
      setDeleteStatus((previous) => {
        const next = { ...previous };
        delete next[modelId];
        return next;
      });
    }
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

  const builtInModels = useMemo(() => {
    const catalog = getModelsByProviderId(providerId);
    if (!kindFilter) return catalog;
    return catalog.filter((model) => model.kinds
      ? model.kinds.includes(kindFilter)
      : getModelKind(model, "llm") === kindFilter);
  }, [providerId, kindFilter]);

  const keyedCustomModels = useMemo(() => {
    const registered = new Set(builtInModels.map((model) => model.id));
    return (customModels ?? []).filter((model) => model.providerAlias === providerAlias
      && getModelKind(model, "llm") === effectiveType && !registered.has(model.id))
      .map((model) => ({ ...model, _key: `${model.providerAlias}:${model.id}:${model.type}` }));
  }, [customModels, builtInModels, providerAlias, effectiveType]);
  const keyedModels = useMemo(() => [
    ...builtInModels.map((model) => ({ ...model, providerAlias, type: kindFilter || getModelKind(model, "llm"), _key: `builtin:${model.id}` })),
    ...keyedCustomModels,
  ], [builtInModels, providerAlias, kindFilter, keyedCustomModels]);

  // Never paint another account's probe results, even for a single frame.
  // Keep results for surviving IDs when only the inventory changes.
  const probeIds = useMemo(() => keyedModels.map((model) => model.id), [keyedModels]);
  const { error: testError, recordError: recordProbeError, isCurrent: isCurrentProbe } = useModelProbeErrors(
    providerAlias, activeConnectionId, probeIds, JSON.stringify([providerId, effectiveType]),
  );
  const inventory = useMemo(() => JSON.stringify([...probeIds].sort()), [probeIds]);
  const [probeScope, setProbeScope] = useState({ account: activeConnectionId, inventory });
  const availableIds = useMemo(() => new Set(probeIds), [probeIds]);
  if (probeScope.account !== activeConnectionId || probeScope.inventory !== inventory) {
    setProbeScope({ account: activeConnectionId, inventory });
    if (probeScope.account !== activeConnectionId) {
      setModelTestResults({});
      setTestingModelIds(new Set());
      setTestingBulk(false);
      setBatchMessage("");
      setBatchError("");
    } else {
      setTestingModelIds((previous) => new Set([...previous].filter((id) => availableIds.has(id))));
      setModelTestResults((previous) => Object.fromEntries(Object.entries(previous).filter(([id]) => availableIds.has(id))));
    }
  }
  const suggestedNotAdded = suggestedModels.filter((model) => !availableIds.has(model.id));
  const { selectedItems, allSelected, toggleItem, toggleAll, clearSelection, setSelectedIds } = useMultiSelect(keyedModels, "_key");
  const selectedIds = selectedItems.map((model) => model._key);
  const selectedCustomCount = selectedItems.filter((model) => keyedCustomModels.includes(model)).length;
  const removing = Object.keys(deleteStatus).length > 0;

  const selectedItemsRef = useRef(selectedItems);
  useEffect(() => { selectedItemsRef.current = selectedItems; }, [selectedItems]);

  /** Keep failed custom-model deletions visible in the confirmation for retry. */
  const handleBulkDelete = () => {
    if (bulkDeleting || removing || selectedCustomCount === 0) return;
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
            setCustomModels((previous) => previous?.filter((model) => !deletedKeys.has(`${model.providerAlias}:${model.id}:${model.type}`)));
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
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">Models{kindFilter ? ` · ${kindFilter.toUpperCase()}` : ""}</h2>
          <Button type="button" size="sm" variant="secondary" icon="add"
            disabled={Boolean(savingModel) || bulkDeleting}
            onClick={() => { setModelError(""); setShowAddCustomModel(true); }}>Add Model</Button>
        </div>
        <p role="status" aria-live="polite" className="mb-2 break-words text-xs text-dd-danger empty:hidden">{testError}</p>
        {!showAddCustomModel && modelError && <p role="alert" className="mb-2 break-words text-xs text-dd-danger">{modelError}</p>}

        {listError && (
          <p role="alert" className="mb-3 text-xs text-dd-danger">
            {listError} <button type="button" className="underline" onClick={fetchData}>Retry</button>
          </p>
        )}
        <div className="mb-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <label className="flex min-w-0 max-w-full flex-wrap items-center gap-2 text-xs text-dd-muted">
            Probe account
            <select aria-label="Probe account" value={activeConnectionId || ""} onChange={(event) => setProbeConnectionId(event.target.value)}
              className="min-h-dd-control-sm min-w-0 max-w-full rounded-dd border border-dd-border bg-dd-surface px-2 py-1 text-dd-text">
              {activeConnections.length === 0 && <option value="">{accounts === null ? "Accounts unavailable" : "No active account"}</option>}
              {activeConnections.map((connection) => <option key={connection.id} value={connection.id}>{connection.name || connection.id}</option>)}
            </select>
          </label>
          {keyedModels.length > 0 && (
            <label className="flex cursor-pointer items-center gap-1.5 text-xs text-dd-muted">
              <input type="checkbox" checked={allSelected} onChange={toggleAll}
                disabled={testingBulk || bulkDeleting} className="size-4 rounded border-dd-border" />
              {allSelected ? "Unselect all" : "Select all"}
            </label>
          )}
        </div>
        <p role="status" aria-live="polite" className="mb-2 text-xs text-dd-muted empty:hidden">{batchMessage}</p>
        {batchError && <p role="alert" className="mb-2 break-words text-xs text-dd-danger">{batchError}</p>}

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
              <Button size="sm" variant="secondary" icon="delete" onClick={handleBulkDelete} disabled={removing || bulkDeleting || testingBulk || selectedCustomCount === 0}>
                Delete Selected ({selectedCustomCount})
              </Button>
              <Button size="sm" variant="ghost" onClick={clearSelection} disabled={testingBulk || bulkDeleting}>
                Clear
              </Button>
            </div>
          </div>
        )}

        <div className="grid min-w-0 grid-cols-[repeat(auto-fill,minmax(min(100%,24rem),1fr))] gap-2">
          {builtInModels.map((model) => {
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
                onTest={activeConnectionId ? () => handleTestModel(model.id) : undefined}
                isTesting={testingModelIds.has(model.id) || modelTestResults[model.id] === "testing"}
                testDisabled={testingBulk || bulkDeleting}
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
                onTest={activeConnectionId ? () => handleTestModel(model.id) : undefined}
                isTesting={testingModelIds.has(model.id) || modelTestResults[model.id] === "testing"}
                testDisabled={testingBulk || bulkDeleting}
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

        </div>
        {suggestedNotAdded.length > 0 && (
          <div className="mt-4">
            <p className="mb-2 text-xs text-dd-muted">Suggested models from provider:</p>
            <div className="flex flex-wrap gap-2">
              {suggestedNotAdded.map((model) => (
                <button key={model.id} type="button" onClick={() => handleAddCustomModel(model.id)}
                  disabled={Boolean(savingModel) || bulkDeleting}
                  className="max-w-full break-all rounded-dd border border-dd-border px-2.5 py-1.5 text-xs text-dd-muted hover:border-dd-accent hover:text-dd-accent disabled:opacity-50"
                  title={model.name}>{savingModel === model.id ? "Adding…" : model.id}</button>
              ))}
            </div>
          </div>
        )}
      </Card>

      {showAddCustomModel && (
        <AddCustomModelModal
          isOpen
          saving={Boolean(savingModel)}
          error={modelError}
          onSave={handleAddCustomModel}
          onClose={() => { setModelError(""); setShowAddCustomModel(false); }}
        />
      )}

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
  accounts: PropTypes.array,
  kindFilter: PropTypes.string, // e.g. "tts", "embedding" — filters models shown
  providerAliasOverride: PropTypes.string, // override alias (e.g. for custom-embedding nodes using prefix)
};
