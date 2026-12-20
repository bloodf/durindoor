"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Disclosure from "@/shared/ui/components/Disclosure.jsx";
import Button from "@/shared/ui/components/Button.jsx";
import { Badge } from "@/shared/ui/components/Badge.jsx";
import IconButton from "@/shared/ui/components/IconButton.jsx";
import Select from "@/shared/ui/components/Select.jsx";
import EmptyState from "@/shared/ui/components/EmptyState.jsx";
import { getThinkingLevels } from "open-sse/providers/thinkingLevels.js";
import { createLimiter, readCompareSelections, writeCompareSelections, MAX_COMPARE_COLUMNS, MAX_PARALLEL_COMPARE_RUNS, MIN_COMPARE_COLUMNS, streamCompletion } from "@/lib/playground/compare";
import { getConnectionOptions, getModelReasoningOptions } from "./playgroundHelpers";

const GRID_CLASSES = {
  2: "grid min-h-0 flex-1 grid-cols-1 gap-3 md:grid-cols-2",
  3: "grid min-h-0 flex-1 grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3",
  4: "grid min-h-0 flex-1 grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4"
};

const STATUS_BADGE = {
  queued: { tone: "neutral", icon: "schedule", label: "Queued" },
  running: { tone: "accent", icon: "progress_activity", label: "Streaming" },
  done: { tone: "success", icon: "check", label: "Done" },
  error: { tone: "danger", icon: "error", label: "Error" },
  cancelled: { tone: "warning", icon: "stop", label: "Cancelled" }
};

let columnSeq = 0;
function newColumn(modelId = "") {
  columnSeq += 1;
  return { id: `col-${columnSeq}`, modelId, connectionId: "auto", status: "idle", text: "", error: "", latencyMs: null, ttftMs: null, usage: null };
}

function formatMs(value) {
  return Number.isFinite(value) ? `${Math.round(value)} ms` : "—";
}

/**
 * Side-by-side Compare panel. The prompt, image attachments and reasoning
 * effort come from the shared playground composer (`content`, `reasoningEffort`)
 * and are never cleared by a run. Each column streams independently, can be
 * stopped on its own, and at most MAX_PARALLEL_COMPARE_RUNS requests are in
 * flight at once.
 */
export default function PlaygroundCompare({ providerGroups = [], modelOptions = [], content = "", reasoningEffort = "auto", fetchImpl }) {
  // Preserve existing unique selectors. A bare id shared by providers cannot
  // safely restore an account, so require an explicit choice for ambiguous saves.
  const modelById = useMemo(() => {
    const counts = new Map();
    for (const { id } of modelOptions) counts.set(id, (counts.get(id) || 0) + 1);
    return new Map(modelOptions.map((model) => [
      counts.get(model.id) === 1 ? model.id : JSON.stringify([model.providerId, model.id]), model
    ]));
  }, [modelOptions]);
  const modelSelectOptions = useMemo(() => Array.from(modelById, ([value, model]) => ({
    value, label: `${model.providerName} · ${model.name}`
  })), [modelById]);
  const defaultModel = (index) => modelSelectOptions[index % modelSelectOptions.length]?.value || "";
  // Compare mounts on demand. Restore selectors before the first persistence
  // pass, without restoring a prompt, response or running request.
  const [columns, setColumns] = useState(() => {
    const saved = readCompareSelections();
    return saved ? saved.map((selection) => ({ ...newColumn(), ...selection })) :
      [newColumn(defaultModel(0)), newColumn(defaultModel(1))];
  });
  const controllers = useRef(new Map());
  const limiter = useMemo(() => createLimiter(MAX_PARALLEL_COMPARE_RUNS), []);
  const selection = (column, index) => {
    const modelId = column.modelId || defaultModel(index);
    const model = modelById.get(modelId);
    const group = providerGroups.find((item) => item.providerId === model?.providerId);
    const connectionOptions = getConnectionOptions(group);
    const missingPin = column.connectionId !== "auto" && !connectionOptions.some(({ value }) => value === column.connectionId);
    return { modelId, model, connectionOptions, missingPin };
  };

  const selectors = columns.map(({ modelId, connectionId }, index) => ({
    modelId: modelId || defaultModel(index), connectionId
  }));
  const lastSaved = useRef("");
  useEffect(() => {
    const key = JSON.stringify(selectors);
    if (modelById.size && lastSaved.current !== key) {
      writeCompareSelections(selectors);
      lastSaved.current = key;
    }
  }, [selectors, modelById.size]);

  useEffect(() => () => {
    for (const controller of controllers.current.values()) controller.abort();
  }, []);

  const patch = (id, update) => setColumns((prev) => prev.map((column) => column.id === id ? { ...column, ...update } : column));
  const hasPrompt = Array.isArray(content) ? content.length > 0 : String(content || "").trim().length > 0;
  const isBusy = (column) => column.status === "queued" || column.status === "running";

  const runColumn = (column, index) => {
    const { model, missingPin } = selection(column, index);
    if (!model || missingPin || !hasPrompt || isBusy(column) || controllers.current.has(column.id)) return;
    const controller = new AbortController();
    controllers.current.set(column.id, controller);
    patch(column.id, { status: "queued", text: "", error: "", latencyMs: null, ttftMs: null, usage: null });

    const body = { model: model.requestModel || model.id, messages: [{ role: "user", content }] };
    const effortOptions = getModelReasoningOptions(model.providerId, model.requestModel, { getThinkingLevels });
    if (reasoningEffort !== "auto" && effortOptions?.includes(reasoningEffort)) body.reasoning_effort = reasoningEffort;
    const group = providerGroups.find((item) => item.providerId === model.providerId);
    const connectionValid = getConnectionOptions(group).some((option) => option.value === column.connectionId);
    const headers = connectionValid && column.connectionId !== "auto" ? { "x-connection-id": column.connectionId } : {};

    limiter(() => {
      if (controller.signal.aborted) return null;
      patch(column.id, { status: "running" });
      return streamCompletion({ fetchImpl: fetchImpl || globalThis.fetch, body, headers, signal: controller.signal, onText: (text) => patch(column.id, { text }) });
    }).
    then((result) => {
      if (!result) return;
      patch(column.id, { status: "done", text: result.text, latencyMs: result.latencyMs, ttftMs: result.ttftMs, usage: result.usage });
    }).
    catch((error) => {
      patch(column.id, error?.name === "AbortError" ? { status: "cancelled" } : { status: "error", error: error?.message || "Request failed" });
    }).
    finally(() => {
      if (controllers.current.get(column.id) === controller) controllers.current.delete(column.id);
    });
  };

  const stopColumn = (column) => {
    controllers.current.get(column.id)?.abort();
    if (column.status === "queued") {
      controllers.current.delete(column.id);
      patch(column.id, { status: "cancelled" });
    }
  };

  const removeColumn = (column) => {
    stopColumn(column);
    setColumns((prev) => prev.filter((item) => item.id !== column.id));
  };

  const addColumn = () => setColumns((prev) => prev.length >= MAX_COMPARE_COLUMNS ? prev : [...prev, newColumn(defaultModel(prev.length))]);

  const copy = (text) => globalThis.navigator?.clipboard?.writeText(text).catch(() => {});

  if (modelOptions.length === 0) {
    return <EmptyState icon="compare_arrows" title="No models to compare" message="Connect a provider with chat models, then compare them here." />;
  }

  return (
    <section aria-label="Compare models" className="flex min-h-full flex-col gap-2">
      <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 bg-dd-bg-alt py-2">
        <p className="hidden text-xs text-dd-muted sm:block">One prompt · Up to {MAX_PARALLEL_COMPARE_RUNS} simultaneous requests</p>
        <div className="ms-auto flex items-center gap-2">
          <Button variant="secondary" size="sm" icon="add" onClick={addColumn} disabled={columns.length >= MAX_COMPARE_COLUMNS}>Add model</Button>
          <Button variant="primary" size="sm" icon="play_arrow" onClick={() => columns.forEach((column, index) => runColumn(column, index))} disabled={!hasPrompt || columns.some((column, index) => {
            const { model, missingPin } = selection(column, index);
            return !model || missingPin || isBusy(column);
          })}>Run all</Button>
        </div>
      </div>
      <ol className={GRID_CLASSES[columns.length] || GRID_CLASSES[4]}>
        {columns.map((column, index) => {
          const { modelId, model, connectionOptions, missingPin } = selection(column, index);
          const resetResult = { status: "idle", text: "", error: "", latencyMs: null, ttftMs: null, usage: null };
          const badge = STATUS_BADGE[column.status];
          const tokens = column.usage ? `${column.usage.prompt_tokens ?? "?"} in · ${column.usage.completion_tokens ?? "?"} out` : "—";
          return (
            <li key={column.id} className="flex min-h-0 min-w-0 flex-col rounded-dd-lg border border-dd-border-subtle bg-dd-surface">
              <div className="flex flex-col gap-2 border-b border-dd-border-subtle p-3">
                <div className="flex items-center gap-2">
                  <div className="min-w-0 flex-1"><Select aria-label={`Model for column ${index + 1}`} options={modelSelectOptions} value={modelId} onChange={(modelId) => modelId !== column.modelId && patch(column.id, { ...resetResult, modelId, connectionId: "auto" })} placeholder="Choose a replacement model" disabled={isBusy(column)} /></div>
                  <IconButton icon="close" label={`Remove column ${index + 1}`} size="sm" onClick={() => removeColumn(column)} disabled={columns.length <= MIN_COMPARE_COLUMNS} />
                </div>
                {!model && <p className="text-xs text-dd-warning">Saved model unavailable. Choose a model to run.</p>}
                {model && missingPin && <Button size="sm" onClick={() => patch(column.id, { ...resetResult, connectionId: "auto" })}>Account unavailable · Use Auto</Button>}
                {connectionOptions.length > 1 && !missingPin ? <Select aria-label={`Connection for column ${index + 1}`} options={connectionOptions} value={connectionOptions.some((option) => option.value === column.connectionId) ? column.connectionId : "auto"} onChange={(connectionId) => connectionId !== column.connectionId && patch(column.id, { ...resetResult, connectionId })} placeholder="Select connection" disabled={isBusy(column)} /> : null}
                <div className="flex items-center justify-between gap-2">
                  {badge ? <Badge tone={badge.tone} size="sm" icon={badge.icon}>{badge.label}</Badge> : <span className="text-xs text-dd-subtle">Ready</span>}
                  <div className="flex items-center gap-1">
                    <IconButton icon="content_copy" label={`Copy response ${index + 1}`} size="sm" onClick={() => copy(column.text)} disabled={!column.text} />
                    {isBusy(column) ? <Button variant="secondary" size="sm" icon="stop" onClick={() => stopColumn(column)}>Stop</Button> : <Button variant="secondary" size="sm" icon="play_arrow" onClick={() => runColumn(column, index)} disabled={!model || missingPin || !hasPrompt}>Run</Button>}
                  </div>
                </div>
              </div>
              <div role="region" tabIndex={0} aria-label={`Response from ${model?.name || `column ${index + 1}`}`} aria-busy={isBusy(column)} className="min-h-12 max-h-[45dvh] flex-1 overflow-y-auto whitespace-pre-wrap [overflow-wrap:anywhere] px-3 py-3 text-[13px] leading-6 text-dd-text">
                {column.status === "error" && <p role="alert" className="text-dd-danger">{column.error}</p>}
                {column.text || (column.status !== "error" &&  <span className="text-dd-subtle">{column.status === "queued" ? "Waiting for a free slot…" : column.status === "running" ? "Waiting for the first token…" : "No response yet."}</span>)}
              </div>
              <Disclosure title="Run details" summary={column.latencyMs != null ? formatMs(column.latencyMs) : null} className="border-t border-dd-border-subtle px-3">
              <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
                <dt className="text-dd-subtle">Latency</dt><dd className="dd-tnum text-end text-dd-muted">{formatMs(column.latencyMs)}</dd>
                <dt className="text-dd-subtle">First token</dt><dd className="dd-tnum text-end text-dd-muted">{formatMs(column.ttftMs)}</dd>
                <dt className="text-dd-subtle">Tokens</dt><dd className="dd-tnum text-end text-dd-muted">{tokens}</dd>
                <dt className="text-dd-subtle">Authoritative cost</dt><dd className="text-end text-dd-muted" title="The completion stream does not report an authoritative charge.">Unknown</dd>
              </dl>
              </Disclosure>
            </li>);
        })}
      </ol>
    </section>);
}
