"use client";

import { useState } from "react";
import { ModelSelectModal, ManualConfigModal } from "@/shared/components";
import { Card } from "@/shared/ui/components/Card";
import Button from "@/shared/ui/components/Button";
import { Badge } from "@/shared/ui/components/Badge";
import Image from "next/image";
import { CliSettingsActions, CliConnectionFields, CliModelField } from "./CliSettingsFields";
import { ensureV1, matchKnownEndpoint } from "./cliEndpointMatch";
import { isBrowser } from "../../../../../shared/utils/typeChecks.js";
import { previewCliUrl, useCliAliases, useCliStatus, useCliWrite } from "./cliToolState";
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

async function readStatus() {
  try {
    // Bare one-argument read; non-OK JSON payloads are still shown as status.
    const { data } = await settle(get(ENDPOINT, { ...STRICT_JSON, defaultHeaders: false }));
    return data;
  } catch (error) {
    return { installed: false, error: error.message };
  }
}

export default function GrokBuildToolCard({
  tool,
  isExpanded,
  onToggle,
  baseUrl,
  hasActiveProviders,
  apiKeys,
  activeProviders,
  keyRequired = false,
  cloudEnabled,
  initialStatus,
  tunnelEnabled,
  tunnelPublicUrl,
  tailscaleEnabled,
  tailscaleUrl
}) {
  const { status: grokStatus, checking, refresh } = useCliStatus(initialStatus, isExpanded, readStatus);
  const { applying, restoring, begin, finish } = useCliWrite();
  const [message, setMessage] = useState(null);
  const [selectedApiKey, setSelectedApiKey] = useState("");
  // An explicit clear is a draft too. Only untouched fields follow status reads.
  const [modelDraft, setSelectedModel] = useState(null);
  const selectedModel = modelDraft ?? (grokStatus?.installed ? grokStatus.settings?.model?.model ?? "" : "");
  const [modalOpen, setModalOpen] = useState(false);
  const modelAliases = useCliAliases(isExpanded);
  const [showManualConfigModal, setShowManualConfigModal] = useState(false);
  const [customBaseUrl, setCustomBaseUrl] = useState("");

  const getConfigStatus = () => {
    if (!grokStatus?.installed) return null;
    const cfg = grokStatus.settings?.model;
    if (!cfg?.base_url) return "not_configured";
    if (matchKnownEndpoint(cfg.base_url, { tunnelPublicUrl, tailscaleUrl })) return "configured";
    return "other";
  };

  const configStatus = getConfigStatus();

  const normalizeLocalhost = (url) => url.replace("://localhost", "://127.0.0.1");

  const getLocalBaseUrl = () => {
    if (isBrowser()) {
      return normalizeLocalhost(window.location.origin);
    }
    return "http://127.0.0.1:20128";
  };

  const effectiveBaseUrl = ensureV1(customBaseUrl || getLocalBaseUrl());

  const handleApply = async () => {
    if (cloudEnabled && !selectedApiKey?.trim()) {
      setMessage({ type: "error", text: "Please paste your API key secret" });
      return;
    }
    if ((keyRequired && !selectedApiKey.trim()) || !begin("apply")) return;
    setMessage(null);
    try {
      const keyToUse = selectedApiKey?.trim() || "sk_durindoor";

      const { ok, data } = await settle(post(ENDPOINT, {
        baseUrl: effectiveBaseUrl,
        apiKey: keyToUse,
        model: selectedModel
      }, { ...STRICT_JSON, headers: { "Content-Type": "application/json" } }));
      if (ok) {
        setMessage({ type: "success", text: "Settings applied successfully!" });
        refresh();
      } else {
        setMessage({ type: "error", text: data.error || "Failed to apply settings" });
      }
    } catch (error) {
      setMessage({ type: "error", text: error.message });
    } finally {
      finish();
    }
  };

  const handleReset = async () => {
    if (!begin("reset")) return;
    setMessage(null);
    try {
      const { ok, data } = await settle(del(ENDPOINT, { ...STRICT_JSON, defaultHeaders: false }));
      if (ok) {
        setMessage({ type: "success", text: "Settings reset successfully!" });
        setSelectedModel("");
        refresh();
      } else {
        setMessage({ type: "error", text: data.error || "Failed to reset settings" });
      }
    } catch (error) {
      setMessage({ type: "error", text: error.message });
    } finally {
      finish();
    }
  };

  const handleModelSelect = (model) => {
    setSelectedModel(model.value);
    setModalOpen(false);
  };

  const getManualConfigs = () => {
    const keyToUse = cloudEnabled || selectedApiKey?.trim() ? "<API_KEY_FROM_DASHBOARD>" : "sk_durindoor";

    const modelId = selectedModel || "provider/model-id";
    const tomlContent = `[models]
default = "${MODEL_SLOT}"

[model.${MODEL_SLOT}]
model = "${modelId}"
base_url = "${previewCliUrl(effectiveBaseUrl)}"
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

                <CliConnectionFields
                  endpoint={customBaseUrl || effectiveBaseUrl}
                  onEndpointChange={setCustomBaseUrl}
                  current={grokStatus?.settings?.model?.base_url}
                  currentModel={grokStatus?.settings?.model?.model}
                  requiresExternalUrl={tool.requiresExternalUrl}
                  tunnelEnabled={tunnelEnabled} tunnelPublicUrl={tunnelPublicUrl}
                  tailscaleEnabled={tailscaleEnabled} tailscaleUrl={tailscaleUrl}
                  apiKey={selectedApiKey} onKeyChange={setSelectedApiKey}
                  apiKeys={apiKeys} keyRequired={keyRequired} cloudEnabled={cloudEnabled}
                />

                <CliModelField
                  label="Default Model" value={selectedModel} onChange={setSelectedModel}
                  canPick={hasActiveProviders}
                  onPick={() => setModalOpen(true)}
                />
              </div>

              {message &&
          <div className={`flex items-center gap-2 px-2 py-1.5 rounded-dd text-xs ${message.type === "success" ? "bg-dd-success/10 text-dd-success" : "bg-dd-danger/10 text-dd-danger"}`}>
                  <span aria-hidden="true" className="material-symbols-outlined text-[14px]">{message.type === "success" ? "check_circle" : "error"}</span>
                  <span>{message.text}</span>
                </div>
          }

              <CliSettingsActions
                tool={tool} applying={applying} restoring={restoring}
                onApply={handleApply} onReset={handleReset} onManual={() => setShowManualConfigModal(true)}
                applyDisabled={(keyRequired && !selectedApiKey.trim()) || !selectedModel}
                resetDisabled={!grokStatus?.has9Router}
              />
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
