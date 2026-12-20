"use client";

import { useState, useRef, useEffect } from "react";
import PropTypes from "prop-types";
import api from "@/shared/utils/api";
import { isString } from "@/shared/utils/typeChecks.js";
import IconButton from "@/shared/ui/components/IconButton.jsx";
import { Button, CapacityBadges, ConfirmModal } from "@/shared/components";
import { getProviderCustomModelRows } from "@/shared/utils/providerCustomModels";
import { filterModelsForImport } from "@/shared/utils/modelImportFilter";
import { importCompatibleModels } from "@/shared/utils/compatibleModelImport";
import { useMultiSelect } from "@/shared/hooks/useMultiSelect";
import { probeOutcome } from "@/lib/providers/conversationProbe.js";
import InferenceStatus from "./InferenceStatus.jsx";

/** Test failures arrive as a string or a `{ message }` object; anything else cannot be rendered. */
function errorText(value) {
  const text = isString(value) ? value : value?.message;
  return isString(text) ? text : undefined;
}

function CompatibleModelRow({ modelId, fullModel, capabilities, copied, onCopy, onDeleteAlias, onEdit, onTest, testStatus, testError, deleteStatus, isTesting, checkbox }) {
  const borderColor = deleteStatus === "deleting"
    ? "border-dd-warning/40"
    : testStatus === "ok"
    ? "border-dd-success/40"
    : testStatus === "error"
    ? "border-dd-danger/40"
    : testStatus === "testing"
    ? "border-dd-info/40"
    : "border-dd-border";

  const iconClass = deleteStatus === "deleting"
    ? "text-dd-warning"
    : testStatus === "ok"
    ? "text-dd-success"
    : testStatus === "error"
    ? "text-dd-danger"
    : "text-dd-muted";

  return (
    <div className={`flex min-w-0 flex-wrap items-center gap-2 rounded-dd border px-2 py-1.5 ${borderColor} hover:bg-dd-surface-2`}>
      {checkbox}
      <span className={`material-symbols-outlined shrink-0 text-base ${iconClass}`} aria-hidden="true">
        {deleteStatus === "deleting" ? "delete" : testStatus === "ok" ? "check_circle" : testStatus === "error" ? "cancel" : testStatus === "skipped" ? "info" : "smart_toy"}
      </span>
      {/* Truncate only the displayed ID. The title and copy action keep the full provider prefix. */}
      <div className="flex min-w-0 flex-1 basis-36 flex-col">
        <code className="min-w-0 truncate font-mono text-xs text-dd-text" title={fullModel}>{fullModel}</code>
        <div className="flex min-w-0 flex-wrap items-center gap-x-2">
          <InferenceStatus status={testStatus} testing={isTesting} />
          <CapacityBadges caps={capabilities} colorOverride="text-dd-subtle" size={12} />
        </div>
        {testStatus === "error" && !isTesting && testError ? (
          <p role="status" className="break-words text-xs text-dd-danger">{testError}</p>
        ) : null}
      </div>
      <div className="ms-auto flex shrink-0 items-center">
        {onTest && (
          <IconButton size="sm" icon={isTesting ? "progress_activity" : "science"}
            label={isTesting ? `Testing ${modelId}` : `Test ${modelId}`} onClick={onTest} disabled={isTesting}
            className={isTesting ? "motion-safe:[&>span]:animate-spin" : ""} />
        )}
        <IconButton size="sm" icon={copied === `model-${modelId}` ? "check" : "content_copy"}
          label={copied === `model-${modelId}` ? `${modelId} copied` : `Copy ${modelId}`}
          onClick={() => onCopy(fullModel, `model-${modelId}`)} />
        {onEdit && <IconButton size="sm" icon="edit" label={`Edit ${modelId} capabilities`} onClick={onEdit} />}
        <IconButton size="sm" icon="delete" label={`Remove ${modelId}`} onClick={onDeleteAlias}
          disabled={deleteStatus === "deleting"} className="hover:text-dd-danger" />
      </div>
    </div>
  );
}

export default function CompatibleModelsSection({ providerStorageAlias, providerDisplayAlias, modelAliases, customModels, copied, onCopy, onDeleteAlias, onAddCustomModel, onDeleteCustomModel, onEditCustomModel, onRefresh, connections, isAnthropic }) {
  const [newModel, setNewModel] = useState("");
  const [query, setQuery] = useState("");
  const [feedback, setFeedback] = useState(null);
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importFilter, setImportFilter] = useState("all");
  const [testingModelIds, setTestingModelIds] = useState(() => new Set());
  const [modelTestResults, setModelTestResults] = useState({});
  // Failure text per model; only shown while that model's result is "error".
  const [modelTestErrors, setModelTestErrors] = useState({});
  const [confirmState, setConfirmState] = useState(null);
  const [bulkTesting, setBulkTesting] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [deleteStatus, setDeleteStatus] = useState({});

  const abortControllerRef = useRef(null);
  const confirmFiredRef = useRef(false);

  useEffect(() => {
    return () => { abortControllerRef.current?.abort(); };
  }, []);

  const handleTestModel = async (modelId) => {
    if (testingModelIds.has(modelId)) return;
    setTestingModelIds((prev) => new Set(prev).add(modelId));
    try {
      const connectionId = connections.find((connection) => connection.isActive !== false)?.id;
      const data = await api.post("/api/models/test", {
          model: `${providerStorageAlias}/${modelId}`,
          connectionId,
        });
      const outcome = probeOutcome(data);
      setModelTestResults((prev) => ({ ...prev, [modelId]: outcome }));
      setModelTestErrors((prev) => ({ ...prev, [modelId]: errorText(data?.error) }));
    } catch (error) {
      setModelTestResults((prev) => ({ ...prev, [modelId]: "error" }));
      setModelTestErrors((prev) => ({ ...prev, [modelId]: errorText(error?.body?.error) || errorText(error) }));
    } finally {
      setTestingModelIds((prev) => { const next = new Set(prev); next.delete(modelId); return next; });
    }
  };

  const allModels = getProviderCustomModelRows({
    customModels,
    modelAliases,
    providerAlias: providerStorageAlias,
    type: "llm",
  });

  const { selectedItems, toggleItem, clearSelection, setSelectedIds } = useMultiSelect(allModels, "id");
  const selectedIds = selectedItems.map((model) => model.id);
  const filter = query.trim().toLowerCase();
  const visibleModels = filter ? allModels.filter(({ id, alias }) =>
    [id, alias, `${providerDisplayAlias}/${id}`].some((value) => value?.toLowerCase().includes(filter))
  ) : allModels;
  const visibleIds = new Set(visibleModels.map((model) => model.id));
  const hiddenCount = selectedIds.filter((id) => !visibleIds.has(id)).length;
  const allSelected = visibleModels.length > 0 && visibleModels.every(({ id }) => selectedIds.includes(id));
  const toggleAll = () => setSelectedIds(allSelected
    ? selectedIds.filter((id) => !visibleIds.has(id))
    : [...new Set([...selectedIds, ...visibleIds])]);

  const selectedItemsRef = useRef(selectedItems);
  useEffect(() => { selectedItemsRef.current = selectedItems; }, [selectedItems]);

  const handleBulkDelete = () => {
    if (bulkDeleting || bulkTesting || selectedItems.length === 0) return;
    // Confirm and delete the same snapshot, even if the catalog refreshes.
    const targets = selectedItems;
    setConfirmState({
      title: "Delete Compatible Models",
      message: `Delete ${targets.length} selected model(s)?${hiddenCount ? ` ${hiddenCount} are hidden by the current filter.` : ""}`,
      onConfirm: async () => {
        if (confirmFiredRef.current) return;
        confirmFiredRef.current = true;
        setConfirmState(null);
        setFeedback(null);
        setBulkDeleting(true);
        setDeleteStatus(Object.fromEntries(targets.map((model) => [model.id, "deleting"])));
        const failed = [];
        try {
          for (const model of targets) {
            try {
              if (model.source === "custom") {
                const params = new URLSearchParams({ providerAlias: providerStorageAlias, id: model.id, type: "llm" });
                await api.del(`/api/models/custom?${params}`, { defaultHeaders: false });
              } else if (model.alias) {
                await api.del(`/api/models/alias?alias=${encodeURIComponent(model.alias)}`, { defaultHeaders: false });
              } else {
                failed.push(model.id);
              }
            } catch {
              failed.push(model.id);
            }
          }
          if (failed.length < targets.length) await onRefresh();
          if (failed.length) setFeedback({ error: true, message: `Could not remove ${failed.length} model(s). They remain selected for retry.` });
        } catch {
          setFeedback({ error: true, message: "Could not refresh the model list. Reload to see which models were removed." });
        } finally {
          setSelectedIds(failed);
          setDeleteStatus({});
          setBulkDeleting(false);
          confirmFiredRef.current = false;
        }
      },
    });
  };

  const readSSEStream = async (response, onResult) => {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";

        for (const line of lines) {
          if (line.startsWith("data: ")) {
            const json = line.slice(6);
            try {
              const data = JSON.parse(json);
              if (data.done || data.error) {
                if (!data.done) onResult(data);
              } else {
                onResult(data);
              }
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
            if (!data.done) onResult(data);
          } catch (err) {
            console.error("SSE parse error:", err);
          }
        }
      }
    } finally {
      try { reader.releaseLock(); } catch {}
    }
  };

  const handleCancelBulkTest = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
  };

  const handleBulkTest = async () => {
    if (bulkTesting || selectedItems.length === 0) return;
    if (bulkDeleting) return;
    if (selectedItems.length > 200) {
      setFeedback({ error: true, message: "Select up to 200 models for each test." });
      return;
    }
    setFeedback(null);
    const currentSelected = selectedItemsRef.current;
    setBulkTesting(true);
    const abortCtrl = new AbortController();
    abortControllerRef.current = abortCtrl;

    setModelTestResults(prev => {
      const updated = { ...prev };
      currentSelected.forEach(m => { updated[m.id] = "testing"; });
      return updated;
    });

    try {
      const connectionId = connections.find((connection) => connection.isActive !== false)?.id;
      const models = currentSelected.map((m) => ({
        model: `${providerStorageAlias}/${m.id}`,
        kind: "llm",
      }));
      const requestedModelIds = new Map(models.map((model, index) => [model.model, currentSelected[index].id]));
      // SSE responses require streaming, which the dashboard client does not support.
      const res = await fetch("/api/models/test/batch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ models, connectionId }),
        signal: abortCtrl.signal,
      });

      if (!res.ok) {
        setFeedback({ error: true, message: "Could not start the model tests. Try again." });
        setModelTestResults(prev => {
          const updated = { ...prev };
          currentSelected.forEach(m => {
            if (updated[m.id] === "testing") delete updated[m.id];
          });
          return updated;
        });
        return;
      }

      await readSSEStream(res, (result) => {
        if (result.model) {
          /** Attribute evidence only to exact outbound IDs in this batch, preserving namespaces. */
          const modelId = requestedModelIds.get(result.model);
          if (modelId === undefined) return;
          const status = probeOutcome(result);
          setModelTestResults(prev => ({ ...prev, [modelId]: status }));
          setModelTestErrors(prev => ({ ...prev, [modelId]: errorText(result.error) }));
        } else if (result.error) {
          setFeedback({ error: true, message: "The model test did not finish. Retry any untested models." });
        }
      });

      setModelTestResults(prev => {
        const updated = { ...prev };
        let changed = false;
        for (const key in updated) {
          if (updated[key] === "testing") { delete updated[key]; changed = true; }
        }
        return changed ? updated : prev;
      });
    } catch (err) {
      if (err.name !== "AbortError") setFeedback({ error: true, message: "The model test was interrupted. Retry any untested models." });
      setModelTestResults(prev => {
        const updated = { ...prev };
        currentSelected.forEach(m => {
          if (updated[m.id] === "testing") delete updated[m.id];
        });
        return updated;
      });
    } finally {
      setBulkTesting(false);
      abortControllerRef.current = null;
    }
  };

  const handleAdd = async () => {
    if (!newModel.trim() || adding) return;
    const modelId = newModel.trim();
    if (allModels.some((model) => model.id === modelId)) {
      setFeedback({ error: true, message: "Model already exists for this provider." });
      return;
    }

    setAdding(true);
    setFeedback(null);
    try {
      if (await onAddCustomModel(modelId) === false) throw new Error();
      setNewModel("");
      setQuery("");
    } catch {
      setFeedback({ error: true, message: "Could not add this model. Check its ID and try again." });
    } finally {
      setAdding(false);
    }
  };

  const handleImport = async () => {
    if (importing) return;
    const activeConnection = connections.find((conn) => conn.isActive !== false);
    if (!activeConnection) return;

    setFeedback(null);
    setImporting(true);
    try {
      const data = await api.get(`/api/providers/${activeConnection.id}/models`, { defaultHeaders: false });
      if (!Array.isArray(data?.models)) throw new Error();
      const models = filterModelsForImport(data.models, importFilter);
      if (models.length === 0) {
        setFeedback({ message: importFilter === "all"
          ? "No models returned from /models."
          : "No models match the selected price filter. Try All models if pricing is unavailable." });
        return;
      }
      const { imported, failed, skipped } = await importCompatibleModels(models, allModels, onAddCustomModel);
      if (imported) setQuery("");
      setFeedback({
        error: failed > 0,
        message: `${imported} imported, ${skipped} skipped, ${failed} failed.${failed ? " Retry to import failed models." : ""}`,
      });
    } catch (error) {
      const message = error?.body?.error;
      setFeedback({
        error: true,
        message: isString(message) && message.trim()
          ? message
          : "Could not import the model list. Check the connection and try again.",
      });
    } finally {
      setImporting(false);
    }
  };

  const canImport = connections.some((conn) => conn.isActive !== false);

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-0 flex-1 basis-48">
          <label htmlFor="new-compatible-model-input" className="text-xs text-dd-muted mb-1 block">Model ID</label>
          <input
            disabled={adding || importing}
            id="new-compatible-model-input"
            type="text"
            value={newModel}
            onChange={(e) => setNewModel(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleAdd()}
            placeholder={isAnthropic ? "claude-3-opus-20240229" : "gpt-4o"}
            className="min-h-11 w-full px-3 py-2 text-sm border border-dd-border rounded-lg bg-dd-surface focus:outline-none focus:border-dd-accent"
          />
        </div>
        <Button size="sm" icon="add" onClick={handleAdd} disabled={!newModel.trim() || adding || importing}>
          {adding ? "Adding..." : "Add"}
        </Button>
        <div>
          <label htmlFor="compatible-model-import-filter" className="text-xs text-dd-muted mb-1 block">Import price filter</label>
          <select
            id="compatible-model-import-filter"
            value={importFilter}
            onChange={(e) => setImportFilter(e.target.value)}
            disabled={!canImport || importing || adding}
            className="min-h-11 px-3 py-2 text-sm border border-dd-border rounded-lg bg-dd-surface focus:outline-none focus:border-dd-accent"
          >
            <option value="all">All models</option>
            <option value="free">Free only</option>
            <option value="paid">Paid only</option>
          </select>
        </div>
        <Button size="sm" variant="secondary" icon="download" onClick={handleImport} disabled={!canImport || importing || adding}>
          {importing ? "Importing..." : "Import discovered models"}
        </Button>
      </div>

      {feedback && (
        <p role={feedback.error ? "alert" : "status"} className={`text-xs ${feedback.error ? "text-dd-danger" : "text-dd-muted"}`}>
          {feedback.message}
        </p>
      )}
      {canImport && importFilter !== "all" && (
        <p className="text-xs text-dd-muted">
          Price filters use the provider catalog. Models with unknown pricing are included only in All models.
        </p>
      )}

      {!canImport && (
        <p className="text-xs text-dd-muted">
          Add a connection to enable importing models.
        </p>
      )}

      {allModels.length > 0 && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <input type="search" aria-label="Filter models" placeholder="Filter models" value={query}
              onChange={(event) => setQuery(event.target.value)}
              className="min-h-11 min-w-0 flex-1 basis-48 rounded-dd border border-dd-border bg-dd-surface px-2 py-1.5 text-xs text-dd-text" />
            <label className="flex min-h-11 items-center gap-1.5 text-xs text-dd-muted cursor-pointer">
              <input
                type="checkbox"
                aria-label={filter ? "Select visible models" : "Select all models"}
                disabled={!visibleModels.length || bulkDeleting || bulkTesting}
                checked={allSelected}
                onChange={toggleAll}
                className="size-4 rounded border-dd-border"
              />
              {allSelected ? "Deselect" : "Select"} {filter ? "visible" : "all"} ({visibleModels.length})
            </label>
          </div>

          {selectedIds.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-dd-accent/30 bg-dd-accent-soft px-3 py-2">
              <span className="material-symbols-outlined text-[18px] text-dd-accent">checklist</span>
              <span className="text-xs font-medium text-dd-accent">{selectedIds.length} selected{hiddenCount > 0 && ` · ${hiddenCount} hidden`}</span>
              <div className="ml-auto flex flex-wrap items-center gap-2">
                <Button size="sm" variant="secondary" icon="delete" onClick={handleBulkDelete} disabled={bulkDeleting}>
                  Delete Selected ({selectedIds.length})
                </Button>
                {connections.length > 0 && (
                  bulkTesting ? (
                    <Button size="sm" variant="ghost" icon="close" onClick={handleCancelBulkTest}>
                      Cancel
                    </Button>
                  ) : (
                    <Button size="sm" variant="ghost" onClick={handleBulkTest}>
                      Test Selected ({selectedIds.length})
                    </Button>
                  )
                )}
                <Button size="sm" variant="ghost" onClick={clearSelection}>
                  Clear
                </Button>
              </div>
            </div>
          )}

          {!visibleModels.length && <p className="text-xs text-dd-muted">No matching models.</p>}
          <div className="grid min-w-0 grid-cols-[repeat(auto-fill,minmax(min(100%,27rem),1fr))] gap-2">
            {visibleModels.map(({ id, alias, source, capabilities }) => (
              <CompatibleModelRow
                key={`${source}-${providerStorageAlias}/${id}`}
                modelId={id}
                fullModel={`${providerDisplayAlias}/${id}`}
                capabilities={capabilities}
                copied={copied}
                onCopy={onCopy}
                onDeleteAlias={() => source === "custom" ? onDeleteCustomModel(id) : onDeleteAlias(alias)}
                onEdit={onEditCustomModel ? () => onEditCustomModel(id) : undefined}
                onTest={canImport ? () => handleTestModel(id) : undefined}
                testStatus={modelTestResults[id]}
                testError={modelTestErrors[id]}
                deleteStatus={deleteStatus[id]}
                isTesting={testingModelIds.has(id)}
                checkbox={
                  <label className="inline-flex size-dd-control-sm shrink-0 items-center justify-center rounded">
                    <input
                      type="checkbox"
                      aria-label={`Select ${id}`}
                      checked={selectedIds.includes(id)}
                      disabled={bulkDeleting || bulkTesting}
                      onChange={() => toggleItem(id)}
                      className="size-4 shrink-0 rounded border-dd-border"
                    />
                  </label>
                }
              />
            ))}
          </div>
        </>
      )}

      <ConfirmModal
        isOpen={!!confirmState}
        onClose={() => setConfirmState(null)}
        onConfirm={confirmState?.onConfirm}
        title={confirmState?.title || "Confirm"}
        message={confirmState?.message}
        variant="danger"
      />
    </div>
  );
}

CompatibleModelsSection.propTypes = {
  providerStorageAlias: PropTypes.string.isRequired,
  providerDisplayAlias: PropTypes.string.isRequired,
  modelAliases: PropTypes.object.isRequired,
  customModels: PropTypes.arrayOf(PropTypes.object),
  copied: PropTypes.string,
  onCopy: PropTypes.func.isRequired,
  onDeleteAlias: PropTypes.func.isRequired,
  onAddCustomModel: PropTypes.func.isRequired,
  onDeleteCustomModel: PropTypes.func.isRequired,
  onEditCustomModel: PropTypes.func,
  onRefresh: PropTypes.func.isRequired,
  connections: PropTypes.arrayOf(PropTypes['shape']({
    id: PropTypes.string,
    isActive: PropTypes.bool,
  })).isRequired,
  isAnthropic: PropTypes.bool,
};
