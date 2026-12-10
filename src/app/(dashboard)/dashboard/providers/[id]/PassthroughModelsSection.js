"use client";

import { useState, useRef, useEffect } from "react";
import PropTypes from "prop-types";
import api from "@/shared/utils/api";
import { Button, ConfirmModal } from "@/shared/components";
import { getProviderCustomModelRows } from "@/shared/utils/providerCustomModels";
import { useMultiSelect } from "@/shared/hooks/useMultiSelect";
import { probeOutcome } from "@/lib/providers/conversationProbe.js";
import InferenceStatus from "./InferenceStatus.jsx";

function PassthroughModelRow({ modelId, fullModel, copied, onCopy, onDeleteAlias, onTest, testStatus, deleteStatus, isTesting, checkbox }) {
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
    <div className={`flex items-center gap-3 p-3 rounded-lg border ${borderColor} hover:bg-dd-surface-2/50`}>
      {checkbox}
      <span
        className={`material-symbols-outlined shrink-0 text-base ${iconClass}`}
      >
        {deleteStatus === "deleting" ? "delete" : testStatus === "ok" ? "check_circle" : testStatus === "error" ? "cancel" : testStatus === "skipped" ? "info" : "smart_toy"}
      </span>

      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium truncate">{modelId}</p>
        <InferenceStatus status={testStatus} testing={isTesting} />

        {/* Truncate the model-id chip within min-w-0 so long provider/model IDs never overlap action buttons or overflow 360px viewports. */}
        <div className="mt-1 flex min-w-0 items-center gap-1">
          <code className="min-w-0 truncate text-xs text-dd-muted font-mono bg-dd-surface-2 px-1.5 py-0.5 rounded" title={fullModel}>{fullModel}</code>
          <div className="relative shrink-0 group/btn">
            <button
              type="button"
              aria-label={copied === `model-${modelId}` ? `${modelId} copied` : `Copy ${modelId}`}
              onClick={() => onCopy(fullModel, `model-${modelId}`)}
              className="-m-2 inline-flex size-11 items-center justify-center rounded text-dd-muted hover:bg-dd-surface-2 hover:text-dd-accent"
            >
              <span aria-hidden="true" className="material-symbols-outlined text-sm">
                {copied === `model-${modelId}` ? "check" : "content_copy"}
              </span>
            </button>
            <span className="pointer-events-none absolute top-5 left-1/2 -translate-x-1/2 text-[10px] text-dd-muted whitespace-nowrap opacity-0 group-hover/btn:opacity-100 transition-opacity">
              {copied === `model-${modelId}` ? "Copied!" : "Copy"}
            </span>
          </div>
          {onTest && (
            <div className="relative shrink-0 group/btn">
              <button
                type="button"
                aria-label={isTesting ? `Testing ${modelId}` : `Test ${modelId}`}
                onClick={onTest}
                disabled={isTesting}
                className="-m-2 inline-flex size-11 items-center justify-center rounded text-dd-muted hover:bg-dd-surface-2 hover:text-dd-accent transition-colors"
              >
                <span aria-hidden="true" className={`material-symbols-outlined text-sm ${isTesting ? "animate-spin motion-reduce:animate-none" : ""}`}>
                  {isTesting ? "progress_activity" : "science"}
                </span>
              </button>
              <span className="pointer-events-none absolute top-5 left-1/2 -translate-x-1/2 text-[10px] text-dd-muted whitespace-nowrap opacity-0 group-hover/btn:opacity-100 transition-opacity">
                {isTesting ? "Testing..." : "Test"}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Delete button */}
      <button
        type="button"
        aria-label={`Remove ${modelId}`}
        onClick={onDeleteAlias}
        className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded hover:bg-dd-danger/10 text-dd-danger"
      >
        <span aria-hidden="true" className="material-symbols-outlined text-sm">delete</span>
      </button>
    </div>
  );
}

PassthroughModelRow.propTypes = {
  modelId: PropTypes.string.isRequired,
  fullModel: PropTypes.string.isRequired,
  copied: PropTypes.string,
  onCopy: PropTypes.func.isRequired,
  onDeleteAlias: PropTypes.func.isRequired,
  onTest: PropTypes.func,
  testStatus: PropTypes.oneOf(["ok", "error", "skipped", "testing"]),
  isTesting: PropTypes.bool,
  checkbox: PropTypes.node,
};

export default function PassthroughModelsSection({ providerAlias, modelAliases, customModels, copied, onCopy, onDeleteAlias, onAddCustomModel, onDeleteCustomModel, onRefresh, connections = [] }) {
  const [newModel, setNewModel] = useState("");
  const [adding, setAdding] = useState(false);
  const [testingModelId, setTestingModelId] = useState(null);
  const [modelTestResults, setModelTestResults] = useState({});
  const [confirmState, setConfirmState] = useState(null);
  const [bulkTesting, setBulkTesting] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [deleteStatus, setDeleteStatus] = useState({});
  const abortControllerRef = useRef(null);
  const confirmFiredRef = useRef(false);

  useEffect(() => {
    return () => { abortControllerRef.current?.abort(); };
  }, []);

  const allModels = getProviderCustomModelRows({
    customModels,
    modelAliases,
    providerAlias,
    type: "llm",
  });

  const { selectedIds, selectedItems, allSelected, toggleItem, toggleAll, clearSelection } = useMultiSelect(allModels, "id");

  const selectedItemsRef = useRef(selectedItems);
  useEffect(() => { selectedItemsRef.current = selectedItems; }, [selectedItems]);

  const handleTestModel = async (id) => {
    if (testingModelId) return;
    setTestingModelId(id);
    try {
      const connectionId = connections.find((connection) => connection.isActive !== false)?.id;
      const data = await api.post("/api/models/test", { model: `${providerAlias}/${id}`, connectionId });
      const outcome = probeOutcome(data);
      setModelTestResults((prev) => ({ ...prev, [id]: outcome }));
    } catch {
      setModelTestResults((prev) => ({ ...prev, [id]: "error" }));
    } finally {
      setTestingModelId(null);
    }
  };

  const handleBulkDelete = () => {
    if (bulkDeleting || bulkTesting || selectedItems.length === 0) return;
    setConfirmState({
      title: "Delete Passthrough Models",
      message: `Delete ${selectedItems.length} selected model(s)?`,
      onConfirm: async () => {
        if (confirmFiredRef.current) return; confirmFiredRef.current = true;
        setConfirmState(null);
        setBulkDeleting(true);
        const currentSelected = selectedItemsRef.current;
        setDeleteStatus(Object.fromEntries(currentSelected.map(m => [m.id, "deleting"])));
        try {
          let ok = 0; let failed = 0;
          for (const model of currentSelected) {
            try {
              if (model.source === "custom") {
                const params = new URLSearchParams({ providerAlias, id: model.id, type: "llm" });
                await api.del(`/api/models/custom?${params}`, { defaultHeaders: false });
                ok++;
              } else if (model.alias) {
                await api.del(`/api/models/alias?alias=${encodeURIComponent(model.alias)}`, { defaultHeaders: false });
                ok++;
              } else {
                failed++;
              }
            } catch (err) { console.error("Delete failed:", model.id, err); failed++; }
          }
          if (ok > 0) await onRefresh();
        } finally {
          clearSelection();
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
    if (selectedItems.length > 200) return;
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
        model: `${providerAlias}/${m.id}`,
        kind: "llm",
      }));
      // SSE responses require streaming, which the dashboard client does not support.
      const res = await fetch("/api/models/test/batch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ models, connectionId }),
        signal: abortCtrl.signal,
      });

      if (!res.ok) {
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
          const modelId = result.model.substring(result.model.lastIndexOf("/") + 1);
          const status = probeOutcome(result);
          setModelTestResults(prev => ({ ...prev, [modelId]: status }));
        } else if (result.error) {
          console.error("Batch test server error:", result.error);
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
      if (err.name !== "AbortError") console.error("Bulk test failed:", err);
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
      alert("Model already exists for this provider.");
      return;
    }

    setAdding(true);
    try {
      await onAddCustomModel(modelId);
      setNewModel("");
    } catch (error) {
      console.log("Error adding model:", error);
    } finally {
      setAdding(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-dd-muted">
        OpenRouter supports any model. Add models and create aliases for quick access.
      </p>

      {/* Add new model */}
      <div className="flex items-end gap-2">
        <div className="flex-1">
          <label htmlFor="new-model-input" className="text-xs text-dd-muted mb-1 block">Model ID (from OpenRouter)</label>
          <input
            id="new-model-input"
            type="text"
            value={newModel}
            onChange={(e) => setNewModel(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleAdd()}
            placeholder="anthropic/claude-3-opus"
            className="min-h-11 w-full px-3 py-2 text-sm border border-dd-border rounded-lg bg-dd-surface focus:outline-none focus:border-dd-accent"
          />
        </div>
        <Button size="sm" icon="add" onClick={handleAdd} disabled={!newModel.trim() || adding}>
          {adding ? "Adding..." : "Add"}
        </Button>
      </div>

      {/* Models list */}
      {allModels.length > 0 && (
        <div className="flex flex-col gap-3">
          {/* Select all */}
          <label className="flex min-h-11 items-center gap-1.5 text-xs text-dd-muted cursor-pointer">
            <input
              type="checkbox"
              aria-label="Select all passthrough models"
              checked={allSelected}
              onChange={toggleAll}
              className="size-4 rounded border-dd-border"
            />
            {allSelected ? "Unselect all" : "Select all"}
          </label>

          {/* Bulk action bar */}
          {selectedIds.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-dd-accent/30 bg-dd-accent-soft px-3 py-2">
              <span className="material-symbols-outlined text-[18px] text-dd-accent">checklist</span>
              <span className="text-xs font-medium text-dd-accent">{selectedIds.length} selected</span>
              <div className="ml-auto flex flex-wrap items-center gap-2">
                {bulkTesting ? (
                  <Button size="sm" variant="ghost" icon="close" onClick={handleCancelBulkTest}>
                    Cancel
                  </Button>
                ) : (
                  <Button size="sm" variant="secondary" icon="science" onClick={handleBulkTest}>
                    Test Selected ({selectedIds.length})
                  </Button>
                )}
                <Button size="sm" variant="secondary" icon="delete" onClick={handleBulkDelete} disabled={bulkDeleting}>
                  Delete Selected ({selectedIds.length})
                </Button>
                <Button size="sm" variant="ghost" onClick={clearSelection}>
                  Clear
                </Button>
              </div>
            </div>
          )}

          {allModels.map(({ id, fullModel, alias, source }) => (
            <PassthroughModelRow
              key={`${source}-${fullModel}`}
              modelId={id}
              fullModel={fullModel}
              copied={copied}
              onCopy={onCopy}
              onDeleteAlias={() => source === "custom" ? onDeleteCustomModel(id) : onDeleteAlias(alias)}
              onTest={() => handleTestModel(id)}
              testStatus={modelTestResults[id]}
              deleteStatus={deleteStatus[id]}
              isTesting={testingModelId === id}
              checkbox={
                <label className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded">
                  <input
                    type="checkbox"
                    aria-label={`Select ${id}`}
                    checked={selectedIds.includes(id)}
                    onChange={() => toggleItem(id)}
                    className="size-4 shrink-0 rounded border-dd-border"
                  />
                </label>
              }
            />
          ))}
        </div>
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

PassthroughModelsSection.propTypes = {
  providerAlias: PropTypes.string.isRequired,
  modelAliases: PropTypes.object.isRequired,
  customModels: PropTypes.arrayOf(PropTypes.object),
  copied: PropTypes.string,
  onCopy: PropTypes.func.isRequired,
  onDeleteAlias: PropTypes.func.isRequired,
  onAddCustomModel: PropTypes.func.isRequired,
  onDeleteCustomModel: PropTypes.func.isRequired,
  onRefresh: PropTypes.func.isRequired,
};
