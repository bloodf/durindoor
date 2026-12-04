"use client";

import { useState, useEffect, useRef } from "react";
import { ModelSelectModal, ManualConfigModal } from "@/shared/components";
import { Card } from "@/shared/ui/components/Card";
import Button from "@/shared/ui/components/Button";
import IconButton from "@/shared/ui/components/IconButton";
import { Badge } from "@/shared/ui/components/Badge";
import Image from "next/image";
import BaseUrlSelect from "./BaseUrlSelect";
import ApiKeySelect from "./ApiKeySelect";
import { matchKnownEndpoint } from "./cliEndpointMatch";
import { isBrowser } from "../../../../../shared/utils/typeChecks.js";
import { loadModelAliases } from "@/shared/utils/modelAliases";
import { get, post, del } from "@/shared/utils/api";

const ENDPOINT = "/api/cli-tools/grok-build-settings";
const MODEL_SLOT = "9router";

// The old raw calls parsed every response body before checking `ok`, so parse
// failures (including empty 204/205 bodies) must reject on any status.
const STRICT_JSON = { strictJson: true, parseEmptyJson: true };

/** True for api.js HTTP rejections, which carry the parsed non-OK body. */
const isHttpError = (error) => error instanceof Error && Object.hasOwn(error, "status") && Object.hasOwn(error, "body");

/**
 * Resolve to `{ ok, data }` like the old `res.ok`/`res.json()` pair: non-OK
 * JSON payloads are returned for the caller to render; network, abort and
 * parse failures still reject.
 */
const settle = (promise) => promise.then(
  (data) => ({ ok: true, data }),
  (error) => {
    if (isHttpError(error)) return { ok: false, data: error.body };
    throw error;
  }
);

export default function GrokBuildToolCard({
  tool,
  isExpanded,
  onToggle,
  baseUrl,
  hasActiveProviders,
  apiKeys,
  activeProviders,
  cloudEnabled,
  initialStatus,
  tunnelEnabled,
  tunnelPublicUrl,
  tailscaleEnabled,
  tailscaleUrl
}) {
  const [grokStatus, setGrokStatus] = useState(initialStatus || null);
  const [checking, setChecking] = useState(false);
  const [applying, setApplying] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [message, setMessage] = useState(null);
  const [selectedApiKey, setSelectedApiKey] = useState("");
  const [selectedModel, setSelectedModel] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [modelAliases, setModelAliases] = useState({});
  const [showManualConfigModal, setShowManualConfigModal] = useState(false);
  const [customBaseUrl, setCustomBaseUrl] = useState("");
  const hasInitializedModel = useRef(false);

  const getConfigStatus = () => {
    if (!grokStatus?.installed) return null;
    const cfg = grokStatus.settings?.model;
    if (!cfg?.base_url) return "not_configured";
    if (matchKnownEndpoint(cfg.base_url, { tunnelPublicUrl, tailscaleUrl })) return "configured";
    return "other";
  };

  const configStatus = getConfigStatus();

  useEffect(() => {
    if (initialStatus) setGrokStatus(initialStatus);
  }, [initialStatus]);

  useEffect(() => {
    if (isExpanded && !grokStatus) {
      checkStatus();
      fetchModelAliases();
    }
    if (isExpanded) fetchModelAliases();
  }, [isExpanded]);

  const fetchModelAliases = () => loadModelAliases(setModelAliases);

  useEffect(() => {
    if (grokStatus?.installed && !hasInitializedModel.current) {
      hasInitializedModel.current = true;
      const cfg = grokStatus.settings?.model;
      if (cfg?.model) setSelectedModel(cfg.model);
    }
  }, [grokStatus]);

  const checkStatus = async () => {
    setChecking(true);
    try {
      // Bare one-argument read; non-OK JSON payloads are still shown as status.
      const { data } = await settle(get(ENDPOINT, { ...STRICT_JSON, defaultHeaders: false }));
      setGrokStatus(data);
    } catch (error) {
      setGrokStatus({ installed: false, error: error.message });
    } finally {
      setChecking(false);
    }
  };

  const normalizeLocalhost = (url) => url.replace("://localhost", "://127.0.0.1");

  const getLocalBaseUrl = () => {
    if (isBrowser()) {
      return normalizeLocalhost(window.location.origin);
    }
    return "http://127.0.0.1:20128";
  };

  const getEffectiveBaseUrl = () => {
    const url = customBaseUrl || getLocalBaseUrl();
    return url.endsWith("/v1") ? url : `${url}/v1`;
  };

  const handleApply = async () => {
    if (cloudEnabled && !selectedApiKey?.trim()) {
      setMessage({ type: "error", text: "Please paste your API key secret" });
      return;
    }
    setApplying(true);
    setMessage(null);
    try {
      const keyToUse = selectedApiKey?.trim() || "sk_durindoor";

      const { ok, data } = await settle(post(ENDPOINT, {
        baseUrl: getEffectiveBaseUrl(),
        apiKey: keyToUse,
        model: selectedModel
      }, { ...STRICT_JSON, headers: { "Content-Type": "application/json" } }));
      if (ok) {
        setMessage({ type: "success", text: "Settings applied successfully!" });
        checkStatus();
      } else {
        setMessage({ type: "error", text: data.error || "Failed to apply settings" });
      }
    } catch (error) {
      setMessage({ type: "error", text: error.message });
    } finally {
      setApplying(false);
    }
  };

  const handleReset = async () => {
    setRestoring(true);
    setMessage(null);
    try {
      const { ok, data } = await settle(del(ENDPOINT, { ...STRICT_JSON, defaultHeaders: false }));
      if (ok) {
        setMessage({ type: "success", text: "Settings reset successfully!" });
        setSelectedModel("");
        checkStatus();
      } else {
        setMessage({ type: "error", text: data.error || "Failed to reset settings" });
      }
    } catch (error) {
      setMessage({ type: "error", text: error.message });
    } finally {
      setRestoring(false);
    }
  };

  const handleModelSelect = (model) => {
    setSelectedModel(model.value);
    setModalOpen(false);
  };

  const getManualConfigs = () => {
    const keyToUse = selectedApiKey && selectedApiKey.trim() ?
    selectedApiKey :
    !cloudEnabled ? "sk_durindoor" : "<API_KEY_FROM_DASHBOARD>";

    const modelId = selectedModel || "provider/model-id";
    const tomlContent = `[models]
default = "${MODEL_SLOT}"

[model.${MODEL_SLOT}]
model = "${modelId}"
base_url = "${getEffectiveBaseUrl()}"
name = "DurinDoor"
description = "Routed via DurinDoor gateway"
api_backend = "chat_completions"
api_key = "${keyToUse}"
`;

    return [
    { filename: "~/.grok/config.toml", content: tomlContent }];

  };

  return (
    <Card padding={false} className="overflow-hidden p-4">
      <button type="button" aria-expanded={isExpanded} className="w-full min-h-11 text-left outline-none focus-visible:shadow-dd-focus flex items-start justify-between gap-3 hover:cursor-pointer sm:items-center" onClick={onToggle}>

        <div className="flex min-w-0 items-center gap-3">
          <div className="size-8 flex items-center justify-center shrink-0">
            <Image
              src={tool.image || "/providers/grok-web.png"}
              alt={tool.name}
              width={32}
              height={32}
              className="size-8 object-contain rounded-dd-lg"
              sizes="32px"
              onError={(e) => {e.target.style.display = "none";}} />
            
          </div>
          <div className="min-w-0">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <h3 className="font-medium text-sm">{tool.name}</h3>
              {configStatus === "configured" && <Badge tone="success" size="sm">Connected</Badge>}
              {configStatus === "not_configured" && <Badge tone="warning" size="sm">Not configured</Badge>}
              {configStatus === "other" && <Badge tone="info" size="sm">Other</Badge>}
            </div>
            <p className="text-xs text-dd-muted truncate">{tool.description}</p>
          </div>
        </div>
        <span aria-hidden="true" className={`material-symbols-outlined text-dd-muted text-[20px] transition-transform ${isExpanded ? "rotate-180" : ""}`}>expand_more</span>
      </button>

      {isExpanded &&
      <div className="mt-4 pt-4 border-t border-dd-border flex flex-col gap-4">
          {checking &&
        <div className="flex items-center gap-2 text-dd-muted">
              <span aria-hidden="true" className="material-symbols-outlined animate-spin">progress_activity</span>
              <span>Checking Grok Build...</span>
            </div>
        }

          {!checking && grokStatus && !grokStatus.installed &&
        <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-3 p-4 bg-dd-warning/10 border border-dd-warning/30 rounded-dd-lg">
                <div className="flex items-start gap-3">
                  <span aria-hidden="true" className="material-symbols-outlined text-dd-warning">warning</span>
                  <div className="flex-1">
                    <p className="font-medium text-dd-warning">Grok Build not detected locally</p>
                    <p className="text-sm text-dd-muted mt-1">Install:</p>
                    <code className="block mt-2 p-2 bg-dd-surface-3 rounded-dd text-xs font-mono">curl -fsSL https://x.ai/cli/install.sh | bash</code>
                    <p className="text-sm text-dd-muted mt-2">Manual configuration is still available if DurinDoor is deployed on a remote server.</p>
                  </div>
                </div>
                <div className="flex flex-col sm:flex-row sm:items-center gap-2 pl-0 sm:pl-9">
                  <Button
                variant="secondary"
                size="sm"
                onClick={() => setShowManualConfigModal(true)}
                className="w-full sm:w-auto !bg-dd-surface !border-dd-warning/40 !text-dd-warning">
                
                    <span aria-hidden="true" className="material-symbols-outlined text-[18px] mr-1">content_copy</span>
                    Manual Config
                  </Button>
                </div>
              </div>
            </div>
        }

          {!checking && grokStatus?.installed &&
        <>
              <div className="flex flex-col gap-2">
                {tool.notes && tool.notes.length > 0 &&
            <div className="flex flex-col gap-2 mb-2">
                    {tool.notes.map((note, idx) =>
              <div
                key={idx}
                className={`flex items-start gap-2 p-2 rounded-dd text-xs ${
                note.type === "warning" ? "bg-dd-warning/10 text-dd-warning" :
                note.type === "error" ? "bg-dd-danger/10 text-dd-danger" :
                "bg-dd-info/10 text-dd-info"}`
                }>
                
                        <span aria-hidden="true" className="material-symbols-outlined text-[14px] mt-0.5">
                          {note.type === "warning" ? "warning" : note.type === "error" ? "error" : "info"}
                        </span>
                        <span>{note.text}</span>
                      </div>
              )}
                  </div>
            }

                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-[8rem_auto_1fr] sm:items-center sm:gap-2">
                  <span className="text-xs font-semibold text-dd-text sm:text-right sm:text-sm">Select Endpoint</span>
                  <span aria-hidden="true" className="material-symbols-outlined hidden text-dd-muted text-[14px] sm:inline">arrow_forward</span>
                  <BaseUrlSelect
                value={customBaseUrl || getEffectiveBaseUrl()}
                onChange={setCustomBaseUrl}
                requiresExternalUrl={tool.requiresExternalUrl}
                tunnelEnabled={tunnelEnabled}
                tunnelPublicUrl={tunnelPublicUrl}
                tailscaleEnabled={tailscaleEnabled}
                tailscaleUrl={tailscaleUrl} />
              
                </div>

                {grokStatus?.settings?.model?.base_url &&
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-[8rem_auto_1fr_auto] sm:items-center sm:gap-2">
                    <span className="text-xs font-semibold text-dd-text sm:text-right sm:text-sm">Current</span>
                    <span aria-hidden="true" className="material-symbols-outlined hidden text-dd-muted text-[14px] sm:inline">arrow_forward</span>
                    <span className="min-w-0 truncate rounded-dd bg-dd-surface-2 px-2 py-2 text-xs text-dd-muted sm:py-1.5">
                      {grokStatus.settings.model.base_url}
                      {grokStatus.settings.model.model ? ` · ${grokStatus.settings.model.model}` : ""}
                    </span>
                  </div>
            }

                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-[8rem_auto_1fr_auto] sm:items-center sm:gap-2">
                  <span className="text-xs font-semibold text-dd-text sm:text-right sm:text-sm">API Key</span>
                  <span aria-hidden="true" className="material-symbols-outlined hidden text-dd-muted text-[14px] sm:inline">arrow_forward</span>
                  <ApiKeySelect value={selectedApiKey} onChange={setSelectedApiKey} apiKeys={apiKeys} cloudEnabled={cloudEnabled} />
                </div>

                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-[8rem_auto_1fr_auto] sm:items-center sm:gap-2">
                  <span className="text-xs font-semibold text-dd-text sm:text-right sm:text-sm">Default Model</span>
                  <span aria-hidden="true" className="material-symbols-outlined hidden text-dd-muted text-[14px] sm:inline">arrow_forward</span>
                  <div className="relative w-full min-w-0">
                    <input
                  type="text" aria-label="Model ID"
                  value={selectedModel}
                  onChange={(e) => setSelectedModel(e.target.value)}
                  placeholder="provider/model-id"
                  className="w-full min-w-0 pl-2 pr-12 py-2 bg-dd-surface rounded-dd border border-dd-border text-xs focus:outline-none focus:ring-1 focus-visible:shadow-dd-focus sm:py-1.5" />
                
                    {selectedModel && (
                      <IconButton
                        icon="close"
                        label="Clear model"
                        size="sm"
                        onClick={() => setSelectedModel("")}
                        className="absolute right-1 top-1/2 -translate-y-1/2 text-dd-muted hover:text-dd-danger"
                      />
                    )}
                  </div>
                  <Button
                onClick={() => setModalOpen(true)}
                disabled={!hasActiveProviders}
                className={`w-full sm:w-auto rounded-dd border px-2 py-2 text-xs transition-colors sm:py-1.5 whitespace-nowrap sm:shrink-0 ${
                hasActiveProviders ?
                "bg-dd-surface border-dd-border text-dd-text hover:border-dd-accent cursor-pointer" :
                "opacity-50 cursor-not-allowed border-dd-border"}`
                }>
                
                    Select
                  </Button>
                </div>
              </div>

              {message &&
          <div className={`flex items-center gap-2 px-2 py-1.5 rounded-dd text-xs ${message.type === "success" ? "bg-dd-success/10 text-dd-success" : "bg-dd-danger/10 text-dd-danger"}`}>
                  <span aria-hidden="true" className="material-symbols-outlined text-[14px]">{message.type === "success" ? "check_circle" : "error"}</span>
                  <span>{message.text}</span>
                </div>
          }

              <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                <Button variant="primary" size="sm" onClick={handleApply} disabled={!selectedModel} loading={applying} className="w-full sm:w-auto">
                  <span aria-hidden="true" className="material-symbols-outlined text-[14px] mr-1">save</span>Apply
                </Button>
                <Button variant="secondary" size="sm" onClick={handleReset} disabled={!grokStatus?.has9Router} loading={restoring} className="w-full sm:w-auto">
                  <span aria-hidden="true" className="material-symbols-outlined text-[14px] mr-1">restore</span>Reset
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setShowManualConfigModal(true)} className="w-full sm:w-auto">
                  <span aria-hidden="true" className="material-symbols-outlined text-[14px] mr-1">content_copy</span>Manual Config
                </Button>
              </div>
            </>
        }
        </div>
      }

      <ModelSelectModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onSelect={handleModelSelect}
        selectedModel={selectedModel}
        activeProviders={activeProviders}
        modelAliases={modelAliases}
        title="Select Model for Grok Build" />
      

      <ManualConfigModal
        isOpen={showManualConfigModal}
        onClose={() => setShowManualConfigModal(false)}
        title="Grok Build - Manual Configuration"
        configs={getManualConfigs()} />
      
    </Card>);

}