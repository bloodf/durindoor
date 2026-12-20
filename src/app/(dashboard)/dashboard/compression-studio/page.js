"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { V5NativeSelect } from "@/shared/ui/v5/NativeSelect.jsx";
import { Badge } from "@/shared/ui/components/Badge.jsx";
import Button from "@/shared/ui/components/Button.jsx";
import { Card, CardContent, CardHeader } from "@/shared/ui/components/Card.jsx";
import DataTable from "@/shared/ui/components/DataTable.jsx";
import EmptyState from "@/shared/ui/components/EmptyState.jsx";
import Field from "@/shared/ui/components/Field.jsx";
import Input from "@/shared/ui/components/Input.jsx";
import PageHeader from "@/shared/ui/components/PageHeader.jsx";
import Select from "@/shared/ui/components/Select.jsx";
import Textarea from "@/shared/ui/components/Textarea.jsx";
import Toggle from "@/shared/ui/components/Toggle.jsx";
import ModelSelectModal from "@/shared/components/ModelSelectModal";
import { filterActiveConnections } from "@/shared/utils/connectionStatus";
import { ENGINE_IDS, isEngineAvailable, engineMeta } from "open-sse/services/compression/engineCatalog.js";
import { isRecord, isString } from "../../../../shared/utils/typeChecks.js";
import { get, post } from "@/shared/utils/api.js";

const PRESETS = [
  { label: "Simple chat", icon: "chat_bubble", value: { model: "openai/gpt-4o", messages: [{ role: "user", content: "hello" }] } },
  { label: "Multi-turn conversation", icon: "forum", value: { model: "openai/gpt-4o", messages: [{ role: "system", content: "You are a helpful assistant." }, { role: "user", content: "What is token compression?" }, { role: "assistant", content: "It reduces the number of tokens sent to the model." }, { role: "user", content: "Why does that matter?" }] } },
  { label: "Repeated code block", icon: "code_blocks", value: { model: "openai/gpt-4o", messages: [{ role: "system", content: "You review code snippets." }, { role: "user", content: "Fix this function:\n\n```js\nfunction add(a, b) { return a + b; }\n```\n\n```js\nfunction add(a, b) { return a + b; }\n```" }] } },
  { label: "Long system prompt", icon: "notes", value: { model: "anthropic/claude-3-5-sonnet-20240620", messages: [{ role: "system", content: "You are a senior software engineer. You write concise, well-tested code. You prefer TypeScript, React hooks, and small pure functions. You never emit comments that restate the code." }, { role: "user", content: "Write a useDebounce hook." }] } },
];

function simpleRequest(model, content) {
  return { model: model.trim() || "openai/gpt-4o", messages: [{ role: "user", content }] };
}

// The plain editor can round-trip one user message. Keep everything else,
// including a partially typed JSON request, in a separate draft.
function fitsSimpleEditor(payload) {
  const messages = payload?.messages;
  return isRecord(payload) && isString(payload.model) && payload.model.trim() !== ""
    && Object.keys(payload).length === 2 && Array.isArray(messages) && messages.length === 1
    && messages[0]?.role === "user" && isString(messages[0].content)
    && Object.keys(messages[0]).length === 2;
}

/**
 * POST a Test Savers preview. Success must be valid JSON (204/205 included), so
 * an empty or malformed body stays an error. HTTP failures show the body's
 * `error.message`, otherwise the fixed status label. An unreadable failure body
 * becomes `{}` (status label), but a parsed JSON `null` stays null, so reading
 * its error throws the runtime TypeError the page shows, as before the shared
 * client. Network and success-parse errors propagate unchanged.
 */
async function requestPreview(body) {
  try {
    return await post("/api/compression/preview", body, { strictSuccessJson: true, parseEmptyJson: true, jsonParseFallback: {} });
  } catch (failure) {
    if (failure?.status === undefined) throw failure;
    throw new Error(failure.body.error?.message || `Preview failed (${failure.status})`);
  }
}

function RawOutput({ id, raw }) {
  return <section aria-label={`${id} raw output`} className="rounded-dd border border-dd-border-subtle bg-dd-surface-2 p-3"><h3 className="mb-1 text-xs font-semibold text-dd-muted">{id} raw output</h3><pre tabIndex={0} className="max-h-56 overflow-auto whitespace-pre-wrap [overflow-wrap:anywhere] font-mono text-xs leading-5 text-dd-text">{isString(raw) ? raw : JSON.stringify(raw, null, 2)}</pre></section>;
}

export default function CompressionStudioPage() {
  const [simpleModel, setSimpleModel] = useState("");
  const [inputText, setInputText] = useState("");
  const [advancedJSON, setAdvancedJSON] = useState(null);
  const [useAdvanced, setUseAdvanced] = useState(false);
  const [engineId, setEngineId] = useState("all");
  const [selectedPreset, setSelectedPreset] = useState("");
  const previewRevision = useRef(0);
  const [results, setResults] = useState(null);
  const [engines, setEngines] = useState([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [rawOpen, setRawOpen] = useState({});
  const [modalOpen, setModalOpen] = useState(false);
  const [activeProviders, setActiveProviders] = useState([]);
  const [activeProvidersError, setActiveProvidersError] = useState(false);

  const engineOptions = useMemo(() => [{ value: "all", label: "All engines" }, ...ENGINE_IDS.map((id) => { const meta = engineMeta(id); const available = isEngineAvailable(id); return { value: id, label: available ? meta.label : `${meta.label} (unavailable)`, disabled: !available }; })], []);
  const presetOptions = useMemo(() => [{ value: "", label: "Choose an example…" }, ...PRESETS.map((preset) => ({ value: preset.label, label: preset.label, icon: preset.icon }))], []);
  const parsedJSON = useMemo(() => {
    if (!advancedJSON?.trim()) return null;
    try { return JSON.parse(advancedJSON); } catch { return null; }
  }, [advancedJSON]);
  const model = useAdvanced ? (isString(parsedJSON?.model) ? parsedJSON.model : "") : simpleModel;
  const isPayloadValid = useAdvanced ? isRecord(parsedJSON) : Boolean(model.trim() || inputText.trim());
  const jsonError = advancedJSON?.trim() && !isRecord(parsedJSON)
    ? "Enter a JSON object with the request fields."
    : undefined;

  useEffect(() => {
    get("/api/providers", { skipErrorBody: true })
      .then((data) => setActiveProviders(filterActiveConnections(data.connections)))
      .catch(() => setActiveProvidersError(true));
  }, []);

  function resetPreview() {
    // An edit can arrive while a preview is pending. Discard both stale results and errors.
    previewRevision.current += 1;
    setResults(null);
    setError("");
    setRawOpen({});
  }

  function changeEditor(advanced) {
    resetPreview();
    setSelectedPreset("");
    if (advanced && advancedJSON == null) {
      setAdvancedJSON(isPayloadValid ? JSON.stringify(simpleRequest(simpleModel, inputText), null, 2) : "");
    } else if (!advanced && (fitsSimpleEditor(parsedJSON) || !advancedJSON?.trim())) {
      if (parsedJSON) {
        setSimpleModel(parsedJSON.model);
        setInputText(parsedJSON.messages[0].content);
      }
      setAdvancedJSON(null);
    }
    setUseAdvanced(advanced);
  }

  function handlePresetChange(label) {
    setSelectedPreset(label);
    const preset = PRESETS.find((item) => item.label === label);
    if (!preset) return;
    resetPreview();
    setAdvancedJSON(JSON.stringify(preset.value, null, 2));
    setUseAdvanced(true);
  }

  function handleModelSelect(selected) {
    const nextModel = selected?.value || "";
    resetPreview();
    setSelectedPreset("");
    if (useAdvanced) {
      if (jsonError) return;
      setAdvancedJSON(JSON.stringify({ ...parsedJSON, model: nextModel }, null, 2));
    } else {
      setSimpleModel(nextModel);
    }
  }

  async function handleRun() {
    if (!isPayloadValid || loading) return;
    resetPreview();
    const revision = previewRevision.current;
    setLoading(true);
    const payload = useAdvanced ? parsedJSON : simpleRequest(model, inputText);
    const { engine: ignoredEngine, ...cleanPayload } = payload;
    const body = engineId === "all" ? cleanPayload : { engine: engineId, ...cleanPayload };
    try {
      const data = await requestPreview(body);
      if (revision !== previewRevision.current) return;
      setEngines(Array.isArray(data.engines) ? data.engines : []);
      setResults(data.results || {});
    } catch (caught) {
      if (revision !== previewRevision.current) return;
      setError(caught?.message || String(caught));
    } finally {
      setLoading(false);
    }
  }

  const columns = [
    { key: "id", label: "Engine", mono: true, rowHeader: true,
      render: (row) => <span className="font-medium [overflow-wrap:anywhere]">{row.id}</span> },
    { key: "compressed", label: "Compressed", render: (row) => (
      <div className="@max-lg/table:text-right">
        <span aria-hidden="true" className="hidden text-xs text-dd-muted @max-lg/table:block">Compressed</span>
        <Badge tone={row.unavailable || row.errored ? "warning" : row.compressed ? "success" : "neutral"} size="sm">
          {row.unavailable ? "unavailable" : row.errored ? "error" : row.compressed ? "yes" : "no"}
        </Badge>
      </div>
    ) },
    { key: "savings", label: "Est. savings", align: "right", mono: true, render: (row) => (
      <div className="dd-tnum text-[13px] text-dd-muted [overflow-wrap:anywhere] @max-lg/table:text-left">
        <span aria-hidden="true" className="hidden font-sans text-xs @max-lg/table:block">Est. savings</span>
        {row.unavailable || row.errored || !Number.isFinite(row.savingsPercent) ? "—" : `${row.savingsPercent.toFixed(2)}%`}
      </div>
    ) },
    { key: "raw", label: "Output", align: "right", render: (row) => row.raw === undefined || row.unavailable || row.errored ? null : (
      <Button variant="ghost" size="sm" className="whitespace-nowrap" aria-expanded={Boolean(rawOpen[row.id])}
        onClick={() => setRawOpen((current) => ({ ...current, [row.id]: !current[row.id] }))}
        icon={rawOpen[row.id] ? "visibility_off" : "visibility"}>
        <span><span className="@max-lg/table:sr-only">{rawOpen[row.id] ? "Hide raw " : "Show raw "}</span>JSON</span>
      </Button>
    ) },
  ];
  const rows = engines.map((id) => { const result = results?.[id] || {}; return { id, compressed: result.compressed, savingsPercent: result.savingsPercent, unavailable: result.status === "unavailable", errored: result.status === "error", raw: result.raw ?? result.compressedBody }; });

  const chooseModel = (
    <Button variant="secondary" size="sm" disabled={loading || Boolean(useAdvanced && jsonError)}
      onClick={() => setModalOpen(true)} icon="search">
      Select model
    </Button>
  );

  return (
    <div className="mx-auto flex w-full min-w-0 max-w-7xl flex-col gap-4 text-dd-text">
      <PageHeader icon="science" title="Test Savers" subtitle="Compare compression engines on one request." />
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(21rem,2fr)_minmax(0,3fr)]">
        <Card padding={false}>
          <CardHeader icon="tune" title="Preview request" subtitle="No request is sent to a provider." />
          <CardContent className="space-y-3">
            <div className="grid min-w-0 gap-3 sm:grid-cols-2">
              <Field label="Engine">
                <V5NativeSelect aria-label="Engine" value={engineId} disabled={loading}
                  onChange={(event) => { resetPreview(); setEngineId(event.target.value); }}>
                  {engineOptions.map((option) => (
                    <option key={option.value} value={option.value} disabled={option.disabled}>
                      {option.disabled ? `${option.label} — not included in this build` : option.label}
                    </option>
                  ))}
                </V5NativeSelect>
              </Field>
              <Field label="Example preset">
                <Select aria-label="Example preset" value={selectedPreset} disabled={loading}
                  onChange={handlePresetChange} options={presetOptions} placeholder="Select a preset" />
              </Field>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Toggle size="sm" checked={useAdvanced} disabled={loading} onChange={changeEditor} label="Advanced JSON mode" />
              {useAdvanced && chooseModel}
            </div>
            {useAdvanced ? (
              <Textarea label="Request body (JSON)" value={advancedJSON ?? ""} disabled={loading}
                onChange={(event) => { resetPreview(); setSelectedPreset(""); setAdvancedJSON(event.target.value); }}
                rows={10} className="font-mono" spellCheck={false} error={jsonError} />
            ) : (
              <>
                {advancedJSON != null && <p className="text-xs text-dd-muted">Your advanced request is kept separately. Switch back to JSON to edit it.</p>}
                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
                  <div className="min-w-0">
                    <Input label="Model" placeholder="openai/gpt-4o" value={model} disabled={loading}
                      onChange={(event) => { resetPreview(); setSimpleModel(event.target.value); }} className="font-mono" />
                  </div>
                  {chooseModel}
                </div>
                <Textarea label="Input text" disabled={loading} value={inputText}
                  onChange={(event) => { resetPreview(); setInputText(event.target.value); }}
                  rows={6} placeholder="Type a user message…" spellCheck={false} />
              </>
            )}
            {activeProvidersError && <p className="text-xs text-dd-danger" role="alert">Could not load providers</p>}
            <div className="flex flex-wrap items-center gap-3">
              <Button variant="primary" onClick={handleRun} loading={loading} disabled={!isPayloadValid} icon="play_arrow">
                {loading ? "Running…" : "Run preview"}
              </Button>
              {!isPayloadValid && !jsonError && <p className="text-xs text-dd-muted">{useAdvanced ? "Enter a request or select a preset." : "Add a model, message or preset."}</p>}
            </div>
            {error && <p className="break-words text-[13px] text-dd-danger" role="alert">{error}</p>}
          </CardContent>
        </Card>
        <div className="min-w-0">
          {/* On failure the alert beside the retry action already describes the preview. */}
          {error ? null : results ? (
            <section className="space-y-3" aria-labelledby="compression-results">
              <h2 id="compression-results" className="text-sm font-semibold text-dd-text">Results</h2>
              {rows.length ? (
                <>
                  {/* Reflow the same cells in narrow split panes, regardless of viewport width. */}
                  <div className="[&_table]:@max-lg/table:block [&_thead]:@max-lg/table:sr-only [&_tbody]:@max-lg/table:block
                    [&_tbody_tr]:@max-lg/table:grid [&_tbody_tr]:@max-lg/table:grid-cols-[minmax(0,1fr)_auto] [&_tbody_tr]:@max-lg/table:items-center">
                    <DataTable caption="Compression engine preview results" ariaLabel="Compression results" columns={columns}
                      rows={rows} keyFn={(row) => row.id} getRowLabel={(row) => row.id} density="compact" />
                  </div>
                  {rows.filter((row) => rawOpen[row.id] && row.raw !== undefined).map((row) => (
                    <RawOutput key={row.id} id={row.id} raw={row.raw} />
                  ))}
                </>
              ) : <EmptyState icon="inbox" title="No engines reported" message="The preview response did not include compression engines." />}
            </section>
          ) : (
            <div className="flex flex-wrap items-center gap-2 py-2 text-[13px] text-dd-muted" role="status">
              <span className="material-symbols-outlined text-[18px]">compare_arrows</span>
              <span>{loading ? "Comparing engines…" : "No preview yet"}</span>
            </div>
          )}
        </div>
      </div>
      <ModelSelectModal isOpen={modalOpen} onClose={() => setModalOpen(false)} onSelect={handleModelSelect}
        selectedModel={model} activeProviders={activeProviders} title="Select model" />
    </div>
  );
}
