"use client";

import { useState, useEffect, useRef } from "react";
import { readProviderStream } from "./readProviderStream.js";
import { get, post } from "@/shared/utils/api.js";
import dynamic from "next/dynamic";
import { loader } from "@monaco-editor/react";
import { isRecord, isString } from "../../../../shared/utils/typeChecks.js";
import { useCopyToClipboard } from "@/shared/hooks/useCopyToClipboard";
import { useTheme } from "@/shared/hooks/useTheme";
import Button from "@/shared/ui/components/Button.jsx";
import { Badge } from "@/shared/ui/components/Badge.jsx";
import { Card } from "@/shared/ui/components/Card.jsx";
import Disclosure from "@/shared/ui/components/Disclosure.jsx";
import IconButton from "@/shared/ui/components/IconButton.jsx";
import PageHeader from "@/shared/ui/components/PageHeader.jsx";
import { StatusDot } from "@/shared/ui/components/StatusDot.jsx";
import { registerEditorThemes } from "@/shared/ui/editorTheme.js";
import MotionIcon from "@/shared/ui/v5/motion/MotionIcon.jsx";

const Editor = dynamic(async () => {
  // Bundle Monaco and its only required language worker with Next so the
  // translator remains fully functional when outbound network access is off.
  globalThis.MonacoEnvironment = {
    getWorker(_moduleId, label) {
      return label === "json"
        ? new Worker(new URL("monaco-editor/esm/vs/language/json/json.worker.js", import.meta.url), { type: "module" })
        : new Worker(new URL("monaco-editor/esm/vs/editor/editor.worker.js", import.meta.url), { type: "module" });
    },
  };
  const [editorModule, monaco] = await Promise.all([
    import("@monaco-editor/react"),
    import("monaco-editor/esm/vs/editor/editor.api.js"),
  ]);
  // editor.api excludes language contributions. Register JSON only after its
  // editor API dependency is initialized, preserving local schema diagnostics.
  await import("monaco-editor/esm/vs/language/json/monaco.contribution.js");
  loader.config({ monaco });
  return editorModule.default;
}, { ssr: false });

export const STEPS = [
  { id: 1, label: "Client Request", file: "1_req_client.json", lang: "json", desc: "Raw request from client" },
  { id: 2, label: "Source Body", file: "2_req_source.json", lang: "json", desc: "After initial conversion" },
  { id: 3, label: "OpenAI Intermediate", file: "3_req_openai.json", lang: "json", desc: "source → openai" },
  { id: 4, label: "Target Request", file: "4_req_target.json", lang: "json", desc: "openai → target + URL + headers" },
  { id: 5, label: "Provider Response", file: "5_res_provider.txt", lang: "text", desc: "Raw SSE from provider" },
  { id: 6, label: "OpenAI Response", file: "6_res_openai.txt", lang: "text", desc: "target → openai (response)" },
  { id: 7, label: "Client Response", file: "7_res_client.txt", lang: "text", desc: "Final response to client" },
];

const EDITOR_OPTIONS = {
  minimap: { enabled: false },
  fontSize: 12,
  lineNumbers: "on",
  scrollBeyondLastLine: false,
  wordWrap: "on",
  automaticLayout: true,
};

// Parse the body on every status, and let empty or malformed bodies reject.
const PARSE_ALWAYS = { strictJson: true, parseEmptyJson: true };

/**
 * Translator routes describe failures in the body (`success`, `error`), so an HTTP
 * error resolves to its parsed payload (JSON null included). Network, abort and
 * parse failures carry no `body` and still reject.
 */
async function payloadOf(request) {
  try {
    return await request;
  } catch (caught) {
    if (!Object.hasOwn(Object(caught), "body")) throw caught;
    return caught.body;
  }
}

const translate = (step, body) => payloadOf(post("/api/translator/translate", { step, body }, PARSE_ALWAYS));

function TranslatorNotice({ error, onDismiss }) {
  if (!error) return null;
  return (
    <div role="alert" className="flex items-start gap-3 rounded-dd border border-dd-danger/30 bg-dd-danger/10 px-4 py-3 text-[13px] text-dd-danger">
      <MotionIcon name="error" size={18} className="text-dd-danger" />
      <p className="min-w-0 flex-1 [overflow-wrap:anywhere]">{error}</p>
      <IconButton icon="close" label="Dismiss error" size="sm" onClick={onDismiss} />
    </div>
  );
}

export function TranslatorStepCard({ step, content, expanded, loading, busy, onToggle, onLoad, onFormat, onCopy, action }) {
  const { isDark } = useTheme();
  return (
    <div className="min-w-0 px-3 py-1 sm:px-4">
      <div className="flex flex-wrap items-center gap-x-3">
        <button type="button" aria-expanded={expanded} aria-label={`${expanded ? "Collapse" : "Expand"} ${step.label}`}
          onClick={onToggle} className="flex min-h-11 min-w-0 flex-1 basis-48 items-center gap-2 py-2 text-start hover:text-dd-accent">
          <MotionIcon name={expanded ? "expand_more" : "chevron_right"} size={18} />
          <span className="dd-tnum text-xs text-dd-subtle">{step.id}</span>
          <span className="font-medium">{step.label}</span>
          <span className="hidden truncate text-xs text-dd-muted lg:inline">{step.desc}</span>
        </button>
        {(content || loading) && <StatusDot className="ms-auto shrink-0" tone={loading ? "info" : "success"} pulse={loading} label={loading ? "Loading" : `${content.length} chars`} />}
        {(expanded || content || loading) && <div className="ms-auto flex max-w-full flex-wrap items-center justify-end gap-1">
          <Button size="sm" variant="ghost" icon="folder_open" loading={loading} disabled={busy} onClick={onLoad}>Load</Button>
          {expanded && step.lang === "json" && <IconButton size="sm" icon="data_object" label="Format JSON" disabled={busy || !content} onClick={() => onFormat()} />}
          {expanded && <IconButton size="sm" icon="content_copy" label="Copy" disabled={!content} onClick={onCopy} />}
          {action}
        </div>}
      </div>
      {expanded && <div className="pb-2">
        <div className="flex flex-wrap justify-between gap-x-3 gap-y-1 py-2 text-xs text-dd-muted">
          <code>{step.file}</code>
          {step.id === 4 && <span className="text-dd-warning">Send contacts the provider and may incur charges.</span>}
          {step.id === 1 && !content && <span>Paste request JSON or load a capture.</span>}
        </div>
        <div role="region" tabIndex={0} aria-label={`${step.label} editor`} className="dd-monaco-surface min-h-11 overflow-hidden rounded-dd bg-dd-surface-2 outline-none focus-visible:shadow-dd-focus">
          <Editor
            height="clamp(12rem, 40dvh, 32rem)"
            defaultLanguage={step.lang === "text" ? "plaintext" : "json"}
            value={content}
            onChange={(value) => { if (!busy && value !== content) onFormat?.(value, true); }}
            beforeMount={registerEditorThemes}
            theme={isDark ? "durin-dark" : "durin-light"}
            options={{ ...EDITOR_OPTIONS, readOnly: Boolean(busy) }}
          />
        </div>
      </div>}
    </div>
  );
}

export function TranslatorWorkspace({ initialContents = {}, initialMeta = null }) {
  const [contents, setContents] = useState(initialContents);
  const [expanded, setExpanded] = useState({ 1: true });
  const [loading, setLoading] = useState({});
  const [meta, setMeta] = useState(initialMeta);
  const [error, setError] = useState("");
  const [sendStatus, setSendStatus] = useState("");
  const busy = Object.values(loading).some(Boolean);
  const metaVersion = useRef(0);
  const sendRequest = useRef(null);
  useEffect(() => () => { sendRequest.current?.abort(); sendRequest.current = null; }, []);
  const { copy } = useCopyToClipboard();

  const setLoad = (key, value) => setLoading((previous) => ({ ...previous, [key]: value }));
  const setContent = (id, value) => setContents((previous) => ({ ...previous, [id]: value }));
  const toggle = (id) => setExpanded((previous) => ({ ...previous, [id]: !previous[id] }));
  const openNext = (nextId) => setExpanded(() => Object.fromEntries(STEPS.map((step) => [step.id, step.id === nextId])));
  const reportError = (message, outputStep) => {
    const reason = message || "Translator request failed";
    // Failed conversions leave the destination editable, including any manual edits.
    setError(outputStep && contents[outputStep]
      ? `Step ${outputStep} still shows the previous content. ${reason}`
      : reason);
  };

  const detectMeta = async (rawContent) => {
    // A late lookup must never supply the destination for a newer draft.
    const version = ++metaVersion.current;
    setMeta(null);
    try {
      const body = isString(rawContent) ? JSON.parse(rawContent) : rawContent;
      const data = await translate(1, body);
      if (version === metaVersion.current && data.success) setMeta(data.result);
    } catch {}
  };

  const handleLoad = async (stepId) => {
    const step = STEPS.find((item) => item.id === stepId);
    setError("");
    setSendStatus("");
    setLoad(`load-${stepId}`, true);
    try {
      const data = await payloadOf(get(`/api/translator/load?file=${step.file}`, { ...PARSE_ALWAYS, defaultHeaders: false }));
      if (!data.success) reportError(data.error || "File not found");
      else {
        setContent(stepId, data.content);
        setExpanded((previous) => ({ ...previous, [stepId]: true }));
        if (stepId === 1) await detectMeta(data.content);
      }
    } catch (caught) { reportError(caught.message); }
    setLoad(`load-${stepId}`, false);
  };

  // Best-effort capture: neither the result nor a failure affects the flow. Raw fetch, so
  // the unused response body is never read; only a transport rejection is swallowed.
  const save = (file, content) => fetch("/api/translator/save", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ file, content }) }).catch(() => {});

  const handleToOpenAI = async () => {
    setError("");
    setLoad("toOpenAI", true);
    try {
      const raw = contents[1];
      const body = JSON.parse(raw);
      if (!isRecord(body)) throw new Error("Expected a JSON request object.");
      save("1_req_client.json", raw);
      save("2_req_source.json", JSON.stringify({ timestamp: new Date().toISOString(), headers: {}, body: body.body || body }, null, 2));
      const data = await translate(2, body);
      if (!data.success) reportError(data.error, 3);
      else { setContent(3, JSON.stringify(data.result.body, null, 2)); openNext(3); }
    } catch (caught) { reportError(caught.message, 3); }
    setLoad("toOpenAI", false);
  };

  const handleToTarget = async () => {
    setError("");
    setLoad("toTarget", true);
    try {
      const raw = contents[3];
      const openaiBody = JSON.parse(raw);
      if (!meta?.provider || !meta?.model) throw new Error("Load or paste a client request to identify the target first.");
      save("3_req_openai.json", raw);
      const data = await translate(3, { ...openaiBody, provider: meta?.provider, model: meta?.model });
      if (!data.success) reportError(data.error, 4);
      else { setContent(4, JSON.stringify({ ...data.result, provider: meta?.provider, model: meta?.model }, null, 2)); openNext(4); }
    } catch (caught) { reportError(caught.message, 4); }
    setLoad("toTarget", false);
  };

  const handleSend = async () => {
    if (sendRequest.current) return;
    const controller = new AbortController();
    sendRequest.current = controller;
    setLoad("send", true); setError(""); setSendStatus("Connecting…");
    try {
      const raw = contents[4];
      const step4 = JSON.parse(raw);
      const provider = step4.provider || meta?.provider;
      const model = step4.model || meta?.model;
      if (!provider || !model) throw new Error("Missing provider or model. Load a request first.");
      save("4_req_target.json", raw);
      // Raw fetch: the success body is a stream, and only a failure is parsed as JSON.
      const response = await fetch("/api/translator/send", { method: "POST", headers: { "Content-Type": "application/json" }, signal: controller.signal, body: JSON.stringify({ provider, model, body: step4.body || step4 }) });
      if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error || `Send failed (${response.status})`);
      setContent(5, ""); openNext(5); setSendStatus("Streaming");
      const full = await readProviderStream(response, { signal: controller.signal, onChunk: (content) => {
        if (sendRequest.current === controller) setContent(5, content);
      } });
      // Raw fetch: only the status matters; the client would also wait on the unused body.
      const saved = await fetch("/api/translator/save", { method: "POST", headers: { "Content-Type": "application/json" }, signal: controller.signal, body: JSON.stringify({ file: "5_res_provider.txt", content: full }) });
      if (!saved.ok) throw new Error("Response received, but saving the capture failed. Copy the response to keep it.");
      if (sendRequest.current === controller) setSendStatus("Complete");
    } catch (caught) {
      if (sendRequest.current !== controller) return;
      if (controller.signal.aborted) setSendStatus("Cancelled. Received content retained.");
      else { setSendStatus("Failed. Received content retained."); reportError(caught.message); }
    } finally {
      if (sendRequest.current === controller) { sendRequest.current = null; setLoad("send", false); }
    }
  };

  const handleFormat = (id, value, changed) => {
    if (changed) { setContent(id, value || ""); if (id === 1) detectMeta(value || ""); return; }
    try {
      setContent(id, JSON.stringify(JSON.parse(contents[id]), null, 2));
      setError("");
    } catch (caught) { reportError(caught.message); }
  };
  // Only expose a live send alongside its expanded target and cost warning.
  const getAction = (id) => {
    const disabled = busy || !contents[id]?.trim();
    if (id === 1) return <Button size="sm" variant="primary" icon="arrow_forward" disabled={disabled} loading={loading.toOpenAI} onClick={handleToOpenAI}>To OpenAI</Button>;
    if (id === 3) return <Button size="sm" variant="primary" icon="arrow_forward" disabled={disabled} loading={loading.toTarget} onClick={handleToTarget}>To Target</Button>;
    if (id === 4 && expanded[id]) return <Button size="sm" variant="primary" icon="send" disabled={disabled} loading={loading.send} onClick={handleSend}>Send</Button>;
    return null;
  };

  return (
    <main className="mx-auto w-full min-w-0 max-w-6xl space-y-3 text-[13px] text-dd-text">
      <PageHeader icon="swap_horiz" title="Translator Debug" subtitle="Inspect captured requests and responses at each translation step." actions={meta ? <div className="flex flex-wrap justify-end gap-1.5"><MetaBadge label="Source" value={meta.sourceFormat} tone="info" /><MotionIcon name="arrow_forward" size={18} className="self-center text-dd-muted" /><MetaBadge label="Target" value={meta.targetFormat} tone="warning" /><MetaBadge label="Provider" value={meta.provider} tone="success" /><MetaBadge label="Model" value={meta.model} tone="accent" /></div> : null} />
      {sendStatus && <div className="sticky top-0 z-10 flex items-center justify-between gap-3 bg-dd-bg py-1" role="status"><span>{sendStatus}</span>{loading.send && <Button icon="stop" variant="secondary" onClick={() => sendRequest.current?.abort()}>Stop response</Button>}</div>}
      <TranslatorNotice error={error} onDismiss={() => setError("")} />
      <Card padding={false}>
        <section aria-label="Translation steps" className="divide-y divide-dd-border-subtle">
          {STEPS.map((step) => (
            <TranslatorStepCard
              key={step.id}
              step={step}
              busy={busy}
              content={contents[step.id] || ""}
              expanded={Boolean(expanded[step.id])}
              loading={Boolean(loading[`load-${step.id}`])}
              onToggle={() => toggle(step.id)}
              onLoad={() => handleLoad(step.id)}
              onFormat={(value, changed) => handleFormat(step.id, value, changed)}
              onCopy={() => contents[step.id] && copy(contents[step.id], `translator-step-${step.id}`)}
              action={getAction(step.id)}
            />
          ))}
        </section>
      </Card>
      <Disclosure title="How replay works" icon="info">
        Load replaces the selected editor with its capture. To OpenAI and To Target save request captures and open the next conversion.
        Only Send calls the provider. It also saves the target request and completed response.
      </Disclosure>
    </main>
  );
}


export function MetaBadge({ label, value, tone = "neutral" }) {
  return <Badge tone={tone} size="sm" className="max-w-full whitespace-normal [overflow-wrap:anywhere]"><span className="text-dd-subtle">{label}</span>{value}</Badge>;
}
