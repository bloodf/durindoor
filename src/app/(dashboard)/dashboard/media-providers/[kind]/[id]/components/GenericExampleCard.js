"use client";

import Image from "next/image";
import Disclosure from "@/shared/ui/components/Disclosure.jsx";
import { useState, useEffect, useSyncExternalStore } from "react";
import PropTypes from "prop-types";
import { Card } from "@/shared/ui/components/Card.jsx";
import Button from "@/shared/ui/components/Button.jsx";
import IconButton from "@/shared/ui/components/IconButton.jsx";
import Input from "@/shared/ui/components/Input.jsx";
import Select from "@/shared/ui/components/Select.jsx";
import { MEDIA_PROVIDER_KINDS, getProviderAlias, resolveProviderId } from "@/shared/constants/providers";
import { getModelsByProviderId, getModelKind } from "@/shared/constants/models";
import { useCopyToClipboard } from "@/shared/hooks/useCopyToClipboard";
import api from "@/shared/utils/api";
import { Row, KIND_EXAMPLE_CONFIG } from "./exampleShared";
import { isNumber, isObject, isString } from "../../../../../../../shared/utils/typeChecks.js";

const CLOUDFLARE_TEST_IMAGE_URL = "https://pub-1fb693cb11cc46b2b2f656f51e015a2c.r2.dev/dog.png";
const CLOUDFLARE_TEST_MASK_URL = "https://pub-1fb693cb11cc46b2b2f656f51e015a2c.r2.dev/dog-mask.png";
// HuggingFace router edit models need a source image; reuse the public dog sample so
// the card is runnable as-is. The router derives it from inputs, not from the Hub host.
const HUGGINGFACE_TEST_IMAGE_URL = CLOUDFLARE_TEST_IMAGE_URL;

// Tunnel, connection and custom-model reads ignore HTTP status: a rejection's JSON body
// is consumed like a success body. Parse failures (including empty 204/205 replies) and
// transport failures still reach each caller's own catch.
const STATUS_BLIND_READ = { defaultHeaders: false, strictJson: true, parseEmptyJson: true };
function rejectionBodyAsData(error) {
  // Only the shared client's HTTP errors carry `body`; it may be JSON null.
  if (error.body === undefined) throw error;
  return error.body;
}

// The auto-sync catalog is read only from an OK reply; a rejected body is never read.
const OK_ONLY_READ = { defaultHeaders: false, strictSuccessJson: true, parseEmptyJson: true, skipErrorBody: true };
function rejectionAsNull(error) {
  // `status` marks an HTTP error; parse and transport failures have none.
  if (error.status === undefined) throw error;
  return null;
}

function getImageEditDefaults(providerId, modelId) {
  if (providerId === "nvidia" && ["black-forest-labs/flux.1-dev", "black-forest-labs/flux.1-kontext-dev"].includes(modelId)) {
    return { image: "data:image/png;example_id,0" };
  }
  if (providerId === "huggingface") {
    return { image: HUGGINGFACE_TEST_IMAGE_URL };
  }
  if (providerId !== "cloudflare-ai") return {};
  if (modelId === "@cf/runwayml/stable-diffusion-v1-5-img2img") {
    return { image: CLOUDFLARE_TEST_IMAGE_URL };
  }
  if (modelId === "@cf/runwayml/stable-diffusion-v1-5-inpainting") {
    return { image: CLOUDFLARE_TEST_IMAGE_URL, mask_image: CLOUDFLARE_TEST_MASK_URL };
  }
  return {};
}

function toImagePreviewSrc(value) {
  const trimmed = isString(value) ? value.trim() : "";
  if (!trimmed) return "";
  if (/^(data:image\/|https?:\/\/)/i.test(trimmed)) return trimmed;
  return `data:image/png;base64,${trimmed}`;
}

// Origin is constant for this document. Keep the server and hydration snapshots identical.
const subscribeOrigin = () => () => {};
const readOrigin = () => window.location.origin;
const serverOrigin = () => "";

// Start only on Run. Streaming previews measure through the final chunk.
function startPreviewTimer() {
  const start = performance.now();
  return () => Math.round(performance.now() - start);
}

export function GenericExampleCard({ providerId, kind, providerAliasOverride }) {
  return <GenericPreview key={JSON.stringify([providerId, kind, providerAliasOverride])} providerId={providerId} kind={kind} providerAliasOverride={providerAliasOverride} />;
}

function GenericPreview({ providerId, kind, providerAliasOverride }) {
  const providerAlias = providerAliasOverride || getProviderAlias(providerId);
  const resolvedId = resolveProviderId(providerAlias);
  const safeProviderAlias = providerAliasOverride || (resolvedId === providerId ? providerAlias : providerId);
  const kindConfig = MEDIA_PROVIDER_KINDS.find((k) => k.id === kind);
  const exConfig = KIND_EXAMPLE_CONFIG[kind];
  const safeExConfig = exConfig || {};

  // Get models for this kind (e.g., type="image")
  const [registered, setRegisteredModels] = useState([]);
  const [synced, setSyncedModels] = useState([]);
  const staticModels = getModelsByProviderId(providerId).filter((m) => getModelKind(m) === kind);
  const kindModels = [...staticModels, ...synced.filter((m) => !staticModels.some((row) => row.id === m.id)), ...registered.filter((m) => !staticModels.some((row) => row.id === m.id) && !synced.some((row) => row.id === m.id))];
  // Kinds that need a model identifier in the request (image/video/music/systemone)
  const KIND_NEEDS_MODEL = new Set(["image", "video", "music", "imageToText", "systemone"]);
  const needsModel = KIND_NEEDS_MODEL.has(kind);
  const allowManualModel = needsModel && kindModels.length === 0;
  const [selection, setSelection] = useState({ id: kindModels[0]?.id ?? "", manual: allowManualModel });
  // A late catalog can suggest a match, but must not redirect an entered request.
  const manualDraft = selection.manual && selection.id && !kindModels.some((m) => m.id === selection.id);
  const choices = manualDraft ? [{ id: selection.id, name: `${selection.id} (manual)` }, ...kindModels] : kindModels;
  const selectedModel = choices.some((m) => m.id === selection.id) ? selection.id : kindModels[0]?.id ?? "";
  const setSelectedModel = (id) => setSelection({ id, manual: allowManualModel });
  const selectedModelObj = kindModels.find((m) => m.id === selectedModel);
  const supportsEdit = Array.isArray(selectedModelObj?.capabilities) && selectedModelObj.capabilities.includes("edit");
  const supportsMask = Array.isArray(selectedModelObj?.capabilities) && selectedModelObj.capabilities.includes("mask");

  const [input, setInput] = useState(safeExConfig.defaultInput || "");
  const [question, setQuestion] = useState("Does this request require urgent attention?");
  const [refImage, setRefImage] = useState("");
  const [maskImage, setMaskImage] = useState("");
  const [extraValues, setExtraValues] = useState(() =>
  (safeExConfig.extraFields || []).reduce((acc, f) => {acc[f.key] = f.default ?? "";return acc;}, {})
  );
  const [apiKey, setApiKey] = useState("");
  const [useTunnel, setUseTunnel] = useState(false);
  const localEndpoint = useSyncExternalStore(subscribeOrigin, readOrigin, serverOrigin);
  const [tunnelEndpoint, setTunnelEndpoint] = useState("");
  const [result, setResult] = useState(null);
  const [progress, setProgress] = useState(null); // { stage, bytesReceived }
  const [partialImage, setPartialImage] = useState(null);
  const [imageOutputFormat, setImageOutputFormat] = useState("json"); // json | binary
  const [binaryImageUrl, setBinaryImageUrl] = useState("");
  useEffect(() => () => {
    if (binaryImageUrl) URL.revokeObjectURL(binaryImageUrl);
  }, [binaryImageUrl]);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const [connections, setConnections] = useState([]);
  const [pinnedConnectionId, setPinnedConnectionId] = useState("");
  const { copied: copiedCurl, copy: copyCurl } = useCopyToClipboard();
  const { copied: copiedRes, copy: copyRes } = useCopyToClipboard();

  useEffect(() => {
    let active = true;
    api.get("/api/tunnel/status", STATUS_BLIND_READ).
    catch(rejectionBodyAsData).
    then((d) => {if (active && d.publicUrl) setTunnelEndpoint(d.publicUrl);}).
    catch(() => {});
    // Load active connections of this provider for pinning
    api.get("/api/providers/client", STATUS_BLIND_READ).
    catch(rejectionBodyAsData).
    then((d) => {
      const conns = (d.connections || []).filter((c) => c.provider === providerId && c.isActive !== false);
      if (active) setConnections(conns);
    }).
    catch(() => {});
    return () => { active = false; };
  }, [providerId]);

  useEffect(() => {
    if (kind !== "image") return;
    let active = true;
    api.get(`/api/models/auto-sync?provider=${encodeURIComponent(providerId)}`, { cache: "no-store", ...OK_ONLY_READ })
      .catch(rejectionAsNull)
      .then((data) => {
        const status = data?.providers?.[providerId];
        if (!active || !status?.eligible || !Array.isArray(status.models)) return;
        setSyncedModels(status.models.filter((row) => getModelKind(row) === "image" && isString(row.id)));
      })
      .catch(() => {});
    return () => { active = false; };
  }, [providerId, kind]);

  useEffect(() => {
    if (kind !== "systemone" && kind !== "image") return;
    let active = true;
    let generation = 0;
    const load = () => {
      const requestGeneration = ++generation;
      return api.get("/api/models/custom", { cache: "no-store", ...STATUS_BLIND_READ }).catch(rejectionBodyAsData).then((data) => {
        if (!active || requestGeneration !== generation) return;
        const models = (data.models || []).filter((row) => row.providerAlias === safeProviderAlias && (row.kind || row.type) === kind);
        setRegisteredModels(models);
      }).catch(() => { if (active && requestGeneration === generation) setRegisteredModels([]); });
    };
    load();
    window.addEventListener("focus", load);
    window.addEventListener("customModelChanged", load);
    return () => { active = false; window.removeEventListener("focus", load); window.removeEventListener("customModelChanged", load); };
  }, [kind, safeProviderAlias]);

  // Safe to early-return now that all hooks are declared
  if (!kindConfig || !exConfig) return null;

  const endpoint = useTunnel ? tunnelEndpoint : localEndpoint;
  /** Together uses the local async job contract, preserving vendor model IDs with slashes. */
  const apiPath = (providerId === "xai" || providerId === "together") && kind === "video" ?
  "/v1/videos/generations" :
  kindConfig.endpoint.path;
  // webSearch/webFetch: use safeProviderAlias only. Other kinds: append model when present.
  const modelFull = !needsModel ?
  safeProviderAlias :
  selectedModel ? `${safeProviderAlias}/${selectedModel}` : allowManualModel ? "" : safeProviderAlias;
  const imageEditDefaults = getImageEditDefaults(providerId, selectedModel);
  const showRefImage = supportsEdit && !(providerId === "nvidia" && selectedModel === "black-forest-labs/flux.1-dev" && (extraValues.mode || "base") === "base");
  const effectiveRefImage = refImage.trim() || imageEditDefaults.image || "";
  const effectiveMaskImage = maskImage.trim() || imageEditDefaults.mask_image || "";
  // Keep private sources in the browser. Capture failures to avoid Next Image retrying src on mount.
  const refImagePreviewSrc = toImagePreviewSrc(effectiveRefImage);
  const maskImagePreviewSrc = toImagePreviewSrc(effectiveMaskImage);

  // Build request body with optional extra fields (only non-empty values)
  const extraBodyFromFields = Object.entries(extraValues).reduce((acc, [k, v]) => {
    if (providerId === "nvidia" && kind === "image" && !selectedModelObj?.params?.includes(k)) return acc;
    if (v === "" || v === null || v === undefined) return acc;
    if (isNumber(v) && Number.isNaN(v)) return acc;
    acc[k] = v;
    return acc;
  }, {});
  const systemoneQuestions = kind === "systemone" ? {
    questions: {
      is_urgent: {
        type: "noul",
        instructions: question.trim() || "Does this request require urgent attention?",
      },
    },
  } : null;
  const requestBody = {
    model: modelFull,
    [exConfig.bodyKey]: input,
    ...exConfig.extraBody,
    ...extraBodyFromFields,
    ...systemoneQuestions,
  };
  if (showRefImage && effectiveRefImage) requestBody.image = effectiveRefImage;
  if (supportsMask && effectiveMaskImage) requestBody.mask_image = effectiveMaskImage;

  // Streaming supported for codex image (Plus/Pro accounts) — disabled when binary output requested
  const wantBinary = kind === "image" && imageOutputFormat === "binary";
  const useStreaming = kind === "image" && providerId === "codex" && !wantBinary;
  const apiPathWithQuery = `${apiPath}${wantBinary ? "?response_format=binary" : ""}`;
  const headersPreview = `-H "Content-Type: application/json" \\\n  -H "Authorization: Bearer YOUR_KEY"${pinnedConnectionId ? ` \\\n  -H "x-connection-id: ${pinnedConnectionId}"` : ""}${useStreaming ? ` \\\n  -H "Accept: text/event-stream"` : ""}`;
  const extraFields = (exConfig.extraFields || []).filter((field) =>
    !kindModels.length || (Array.isArray(selectedModelObj?.params) && selectedModelObj.params.includes(field.key))
  );
  // Keep secrets out of the preview and clipboard. Only Run uses the entered key.
  const curlSnippet = `curl -X ${kindConfig.endpoint.method} ${endpoint}${apiPathWithQuery} \\
  ${headersPreview.replace(/\\\n  /g, "\\\n  ")} \\
  -d '${JSON.stringify(requestBody)}'${wantBinary ? " \\\n  --output image.png" : ""}`;

  const handleRun = async () => {
    if (!input.trim() || !modelFull) return;
    setRunning(true);
    setError("");
    setResult(null);
    setProgress(null);
    setPartialImage(null);
    setBinaryImageUrl("");
    const elapsed = startPreviewTimer();
    try {
      const headers = { "Content-Type": "application/json" };
      if (apiKey) headers["Authorization"] = `Bearer ${apiKey}`;
      if (pinnedConnectionId) headers["x-connection-id"] = pinnedConnectionId;
      if (useStreaming) headers["Accept"] = "text/event-stream";
      const body = { ...requestBody, model: modelFull };
      const res = await fetch(`/api${apiPathWithQuery}`, {
        method: kindConfig.endpoint.method,
        headers,
        body: JSON.stringify(body)
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data?.error?.message || data?.error || `HTTP ${res.status}`);
        return;
      }
      const ctype = res.headers.get("content-type") || "";
      // Binary image response — convert to blob URL
      if (ctype.startsWith("image/")) {
        const blob = await res.blob();
        const objUrl = URL.createObjectURL(blob);
        setBinaryImageUrl(objUrl);
        setResult({ data: { binary: true, mime: ctype, size: blob.size }, latencyMs: elapsed() });
        return;
      }
      const isSse = ctype.includes("text/event-stream");
      if (isSse && res.body) {
        // Parse SSE: progress / partial_image / done / error
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buf = "";
        let finalData = null;
        let streamErr = null;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          let sep;
          while ((sep = buf.indexOf("\n\n")) !== -1) {
            const block = buf.slice(0, sep);
            buf = buf.slice(sep + 2);
            let evt = null,dataStr = "";
            for (const line of block.split("\n")) {
              if (line.startsWith("event:")) evt = line.slice(6).trim();else
              if (line.startsWith("data:")) dataStr += line.slice(5).trim();
            }
            if (!evt) continue;
            try {
              const payload = dataStr ? JSON.parse(dataStr) : {};
              if (evt === "progress") setProgress(payload);else
              if (evt === "partial_image") setPartialImage(payload);else
              if (evt === "done") finalData = payload;else
              if (evt === "error") streamErr = payload?.message || "Stream error";
            } catch {}
          }
        }
        const latencyMs = elapsed();
        if (streamErr) {setError(streamErr);return;}
        if (finalData) setResult({ data: finalData, latencyMs });
      } else {
        const data = await res.json();
        const latencyMs = elapsed();
        setResult({ data, latencyMs });
      }
    } catch (e) {
      setError(e.message || "Network error");
    } finally {
      setRunning(false);
    }
  };

  // Mask large b64_json strings in JSON view to keep it readable
  const maskB64 = (obj) => {
    if (!obj || !isObject(obj)) return obj;
    if (Array.isArray(obj)) return obj.map(maskB64);
    const out = {};
    for (const [k, v] of Object.entries(obj)) {
      out[k] = k === "b64_json" && isString(v) && v.length > 100 ?
      `<${v.length} chars base64>` :
      maskB64(v);
    }
    return out;
  };
  const resultJson = result ? JSON.stringify(maskB64(result.data), null, 2) : "";

  return (
    <Card>
      <h2 className="mb-2 text-base font-semibold text-dd-text">Example</h2>
      <div className="flex min-w-0 flex-col gap-2">
        {kindModels.length > 0 ? (
          <Row label="Model"><Select aria-label="Model" value={selectedModel} onChange={setSelectedModel} options={choices.map((m) => ({ value: m.id, label: m.name || m.id }))} /></Row>
        ) : allowManualModel ? (
          <Row label="Model"><Input aria-label="Model" value={selectedModel} onChange={(e) => setSelectedModel(e.target.value)} placeholder="Enter model id (provider-specific)" className="font-mono" /></Row>
        ) : null}

        <Row label="Endpoint">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <div className="min-w-0 flex-1"><Input aria-label="Endpoint" value={`${endpoint}${apiPath}`} readOnly className="font-mono" /></div>
            {tunnelEndpoint && <Button size="sm" variant={useTunnel ? "primary" : "secondary"} icon="wifi_tethering" onClick={() => setUseTunnel((v) => !v)}>{useTunnel ? "Tunnel" : "Local"}</Button>}
          </div>
        </Row>

        <Row label="API Key"><Input aria-label="API Key" type="password" value={apiKey} onChange={(event) => setApiKey(event.target.value)} autoComplete="off" placeholder="Paste a saved API key secret" className="font-mono" /></Row>

        {connections.length > 0 && (
          <Row label="Connection">
            <Select
              aria-label="Connection"
              value={pinnedConnectionId}
              onChange={setPinnedConnectionId}
              placeholder="Auto (by priority)"
              options={[{ value: "", label: "Auto (by priority)" }, ...connections.map((c) => {
                const plan = c.providerSpecificData?.chatgptPlanType;
                const label = c.email || c.name || c.id.slice(0, 8);
                return { value: c.id, label: `${label}${plan ? ` [${plan}]` : ""}` };
              })]}
            />
          </Row>
        )}

        <Row label={exConfig.inputLabel}>
          <div className="relative">
            <Input aria-label={exConfig.inputLabel} value={input} onChange={(e) => setInput(e.target.value)} placeholder={exConfig.inputPlaceholder} className="pe-12" />
            {input && <IconButton icon="close" label="Clear input" size="sm" onClick={() => setInput("")} className="absolute end-0 top-1/2 -translate-y-1/2" />}
          </div>
        </Row>

        {kind === "systemone" && (
          <Row label="Question">
            <div className="relative">
              <Input aria-label="Question" value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Enter evaluation question or criteria" className="pe-12" />
              {question && <IconButton icon="close" label="Clear question" size="sm" onClick={() => setQuestion("")} className="absolute end-0 top-1/2 -translate-y-1/2" />}
            </div>
          </Row>
        )}

        {showRefImage && (
          <Row label="Ref Image (URL)">
            <div className="flex flex-col gap-2">
              <div className="relative">
                <Input aria-label="Ref Image URL" value={refImage} onChange={(e) => setRefImage(e.target.value)} placeholder={imageEditDefaults.image || "https://example.com/source.png"} className="pe-12" />
                {refImage && <IconButton icon="close" label="Clear reference image" size="sm" onClick={() => setRefImage("")} className="absolute end-0 top-1/2 -translate-y-1/2" />}
              </div>
              {refImagePreviewSrc && <Image unoptimized width={512} height={512} loading="eager" src={refImagePreviewSrc} alt="Reference" className="mt-1.5 h-auto w-auto max-h-40 rounded-dd border border-dd-border bg-dd-surface-2 object-contain" onErrorCapture={(e) => {e.currentTarget.style.display = "none";}} onLoad={(e) => {e.currentTarget.style.display = "block";}} />}
            </div>
          </Row>
        )}

        {supportsMask && (
          <Row label="Mask (URL)">
            <div className="flex flex-col gap-2">
              <div className="relative">
                <Input aria-label="Mask URL" value={maskImage} onChange={(e) => setMaskImage(e.target.value)} placeholder={imageEditDefaults.mask_image || "https://example.com/mask.png"} className="pe-12" />
                {maskImage && <IconButton icon="close" label="Clear mask image" size="sm" onClick={() => setMaskImage("")} className="absolute end-0 top-1/2 -translate-y-1/2" />}
              </div>
              {maskImagePreviewSrc && <Image unoptimized width={512} height={512} loading="eager" src={maskImagePreviewSrc} alt="Mask" className="mt-1.5 h-auto w-auto max-h-40 rounded-dd border border-dd-border bg-dd-surface-2 object-contain" onErrorCapture={(e) => {e.currentTarget.style.display = "none";}} onLoad={(e) => {e.currentTarget.style.display = "block";}} />}
            </div>
          </Row>
        )}

        {(extraFields.length > 0 || kind === "image") && (
          <Disclosure title="Request options" icon="tune">
            <div className="grid min-w-0 gap-2 xl:grid-cols-2">
              {extraFields
                .map((f) => (
                  <Row key={f.key} label={f.label}>
                    {f.type === "select" ? (
                      <Select aria-label={f.label} value={extraValues[f.key] ?? ""} onChange={(value) => setExtraValues((s) => ({ ...s, [f.key]: value }))} options={(f.options || []).map((opt) => ({ value: opt, label: opt === "" ? "(default)" : opt }))} />
                    ) : f.type === "text" ? (
                      <Input aria-label={f.label} type="text" value={extraValues[f.key] ?? ""} placeholder={f.placeholder} onChange={(e) => setExtraValues((s) => ({ ...s, [f.key]: e.target.value }))} />
                    ) : (
                      <Input aria-label={f.label} type="number" value={extraValues[f.key] ?? ""} min={f.min} max={f.max} step={f.step} onChange={(e) => setExtraValues((s) => ({ ...s, [f.key]: e.target.value === "" ? "" : Number(e.target.value) }))} />
                    )}
                  </Row>
                ))}

              {kind === "image" && (
                <Row label="Output Format">
                  <Select aria-label="Output Format" value={imageOutputFormat} onChange={setImageOutputFormat} options={[{ value: "json", label: "JSON (Base64)" }, { value: "binary", label: "Binary File" }]} />
                </Row>
              )}
            </div>
          </Disclosure>
        )}

        <div className="mt-1">
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-dd-muted">Request</span>
            <div className="flex gap-2">
              <Button size="sm" variant="ghost" icon={copiedCurl ? "check" : "content_copy"} onClick={() => copyCurl(curlSnippet)}>{copiedCurl ? "Copied" : "Copy"}</Button>
              <Button size="sm" variant="primary" icon="play_arrow" loading={running} onClick={handleRun} disabled={!input.trim() || !modelFull}>Run</Button>
            </div>
          </div>
          <pre tabIndex={0} aria-label="Request example" className="max-h-44 overflow-auto whitespace-pre-wrap break-all rounded-dd bg-dd-surface-2 p-3 text-xs text-dd-text" role="region">{curlSnippet}</pre>
        </div>

        {(running || progress) && useStreaming && (
          <div className="flex flex-col gap-2 rounded-dd bg-dd-surface-2 px-3 py-2 sm:flex-row sm:items-center sm:gap-3">
            <span aria-hidden="true" className={`material-symbols-outlined text-[16px] text-dd-accent ${running ? "animate-spin" : ""}`}>{running ? "progress_activity" : "check_circle"}</span>
            <span className="text-xs text-dd-muted">{progress?.stage || "starting"}{!running && progress?.bytesReceived ? ` · ${(progress.bytesReceived / 1024).toFixed(1)} KB` : ""}</span>
          </div>
        )}

        {partialImage?.b64_json && !result && (
          <div>
            <span className="text-xs font-semibold uppercase tracking-wider text-dd-muted">Partial preview</span>
            <Image unoptimized width={512} height={512} loading="eager" src={`data:image/png;base64,${partialImage.b64_json}`} alt="Partial" className="mt-1.5 h-auto w-auto max-w-full rounded-dd border border-dd-border opacity-80" />
          </div>
        )}

        {error && <p role="alert" className="break-words text-xs text-dd-danger">{error}</p>}

        <div>
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-dd-muted">Response {result && <span className="font-normal normal-case">⚡ {result.latencyMs}ms</span>}</span>
            {result && <Button size="sm" variant="ghost" icon={copiedRes ? "check" : "content_copy"} onClick={() => copyRes(resultJson)}>{copiedRes ? "Copied" : "Copy"}</Button>}
          </div>
          <pre tabIndex={0} aria-label="Response output" className="max-h-44 overflow-auto whitespace-pre-wrap break-all rounded-dd bg-dd-surface-2 p-3 text-xs text-dd-text" role="region">{result ? resultJson : exConfig.defaultResponse}</pre>
          {kind === "image" && (binaryImageUrl || result?.data?.data?.[0]) && (
            <div className="mt-2">
              <div className="mb-1.5 flex items-center justify-end">
                <a href={binaryImageUrl || (result?.data?.data?.[0]?.b64_json ? `data:image/png;base64,${result.data.data[0].b64_json}` : result?.data?.data?.[0]?.url || "")} download="image.png" className="inline-flex min-h-11 min-w-11 items-center gap-1 text-xs text-dd-muted outline-none transition-colors hover:text-dd-accent focus-visible:shadow-dd-focus">
                  <span aria-hidden="true" className="material-symbols-outlined text-[14px]">download</span>Download
                </a>
              </div>
              <Image unoptimized width={512} height={512} loading="eager" src={binaryImageUrl || (result?.data?.data?.[0]?.b64_json ? `data:image/png;base64,${result.data.data[0].b64_json}` : result?.data?.data?.[0]?.url)} alt="Generated" className="h-auto w-auto max-w-full rounded-dd border border-dd-border" />
            </div>
          )}
        </div>
      </div>
    </Card>
  );
}

GenericExampleCard.propTypes = {
  providerId: PropTypes.string.isRequired,
  kind: PropTypes.string.isRequired,
  providerAliasOverride: PropTypes.string
};
