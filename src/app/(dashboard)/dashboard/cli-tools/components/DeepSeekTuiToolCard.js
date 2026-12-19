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
import api from "@/shared/utils/api";

const ENDPOINT = "/api/cli-tools/deepseek-tui-settings";
const JSON_OPTIONS = { strictJson: true, parseEmptyJson: true };

/** These endpoints parse JSON on every status, including failed responses. */
async function jsonResponse(request) {
  try {
    return { ok: true, data: await request() };
  } catch (error) {
    if (Object.hasOwn(error, "status")) return { ok: false, data: error.body };
    throw error;
  }
}

async function readStatus() {
  try {
    const { data } = await jsonResponse(() => api.get(ENDPOINT, { ...JSON_OPTIONS, defaultHeaders: false }));
    return data;
  } catch (error) {
    return { installed: false, error: error.message };
  }
}

export default function DeepSeekTuiToolCard({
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
  const { status: deepseekStatus, checking, refresh } = useCliStatus(initialStatus, isExpanded, readStatus);
  const { applying, restoring, begin, finish } = useCliWrite();
  const [message, setMessage] = useState(null);
  const [selectedApiKey, setSelectedApiKey] = useState("");
  // An explicit clear is a draft too. Only untouched fields follow status reads.
  const [modelDraft, setSelectedModel] = useState(null);
  const selectedModel = modelDraft ?? (deepseekStatus?.installed ? deepseekStatus.settings?.providers?.openai?.model ?? "" : "");
  const [modalOpen, setModalOpen] = useState(false);
  const modelAliases = useCliAliases(isExpanded);
  const [showManualConfigModal, setShowManualConfigModal] = useState(false);
  const [customBaseUrl, setCustomBaseUrl] = useState("");

  // Status settings retain confbox’s nested [providers.openai] TOML shape.
  const getConfigStatus = () => {
    if (!deepseekStatus?.installed) return null;
    const openaiSection = deepseekStatus.settings?.providers?.openai;
    if (!openaiSection?.base_url) return "not_configured";
    if (matchKnownEndpoint(openaiSection.base_url, { tunnelPublicUrl, tailscaleUrl })) return "configured";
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
    if ((keyRequired && !selectedApiKey.trim()) || !begin("apply")) return;
    setMessage(null);
    try {
      const keyToUse = selectedApiKey?.trim() || (
      !cloudEnabled ? "sk_durindoor" : null);

      const { ok, data } = await jsonResponse(() => api.post(ENDPOINT, {
        baseUrl: effectiveBaseUrl,
        apiKey: keyToUse,
        model: selectedModel
      }, JSON_OPTIONS));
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
      const { ok, data } = await jsonResponse(() => api.del(ENDPOINT, { ...JSON_OPTIONS, defaultHeaders: false }));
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

    const tomlContent = `[providers.openai]
base_url = "${previewCliUrl(effectiveBaseUrl)}"
api_key = "${keyToUse}"
model = "${selectedModel || "provider/model-id"}"
`;

    return [
    { filename: "~/.deepseek/config.toml", content: tomlContent }];

  };

  return (
    <Card padding={false} className="overflow-hidden p-4">
      <button type="button" aria-expanded={isExpanded} className="w-full min-h-11 text-left outline-none focus-visible:shadow-dd-focus flex items-start justify-between gap-3 hover:cursor-pointer sm:items-center" onClick={onToggle}>

        <div className="flex min-w-0 items-center gap-3">
          <div className="size-8 flex items-center justify-center shrink-0">
            <Image src={tool.image || "/providers/deepseek-tui.png"} alt={tool.name} width={32} height={32} className="size-8 object-contain rounded-dd-lg" sizes="32px" onError={(e) => {e.target.style.display = "none";}} />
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
              <span>Checking DeepSeek TUI...</span>
            </div>
        }

          {!checking && deepseekStatus && !deepseekStatus.installed &&
        <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-3 p-4 bg-dd-warning/10 border border-dd-warning/30 rounded-dd-lg">
                <div className="flex items-start gap-3">
                  <span aria-hidden="true" className="material-symbols-outlined text-dd-warning">warning</span>
                  <div className="flex-1">
                    <p className="font-medium text-dd-warning">DeepSeek TUI not detected locally</p>
                    <p className="text-sm text-dd-muted mt-1">Install via npm:</p>
                    <code className="block mt-2 p-2 bg-dd-surface-3 rounded-dd text-xs font-mono">npm install -g deepseek-tui</code>
                    <p className="text-sm text-dd-muted mt-2">Manual configuration is still available if DurinDoor is deployed on a remote server.</p>
                  </div>
                </div>
                <div className="flex items-center gap-2 pl-9">
                  <Button variant="secondary" size="sm" onClick={() => setShowManualConfigModal(true)} className="!bg-dd-surface !border-dd-warning/40 !text-dd-warning">
                    <span aria-hidden="true" className="material-symbols-outlined text-[18px] mr-1">content_copy</span>
                    Manual Config
                  </Button>
                </div>
              </div>
            </div>
        }

          {!checking && deepseekStatus?.installed &&
        <>
              <div className="flex flex-col gap-2">
                {tool.notes && tool.notes.length > 0 &&
            <div className="flex flex-col gap-2 mb-2">
                    {tool.notes.map((note, idx) =>
              <div key={idx} className={`flex items-start gap-2 p-2 rounded-dd text-xs ${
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
                  current={deepseekStatus?.settings?.providers?.openai?.base_url}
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
                resetDisabled={!deepseekStatus?.has9Router}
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
        title="Select Model for DeepSeek TUI" />
      

      <ManualConfigModal
        isOpen={showManualConfigModal}
        onClose={() => setShowManualConfigModal(false)}
        title="DeepSeek TUI - Manual Configuration"
        configs={getManualConfigs()} />
      
    </Card>);

}
