"use client";

import { useState } from "react";
import { ModelSelectModal, ManualConfigModal } from "@/shared/components";
import { Card } from "@/shared/ui/components/Card";
import Button from "@/shared/ui/components/Button";
import IconButton from "@/shared/ui/components/IconButton";
import { Badge } from "@/shared/ui/components/Badge";
import Image from "next/image";
import { CliSettingsActions, CliConnectionFields } from "./CliSettingsFields";
import { ensureV1, matchKnownEndpoint } from "./cliEndpointMatch";
import { isUndefined } from "../../../../../shared/utils/typeChecks.js";
import DocsLink from "@/shared/components/DocsLink";
import { isDurinDoorDroidModel } from "@/shared/utils/droidConfig";
import { previewCliUrl, useCliAliases, useCliStatus, useCliWrite } from "./cliToolState";
import api from "@/shared/utils/api";

const CLOUD_URL = process.env.NEXT_PUBLIC_CLOUD_URL;
const SETTINGS_URL = "/api/cli-tools/droid-settings";
// This card reads the body of every status, and an unreadable or empty body is a failure.
const READ_BODY = { strictJson: true, parseEmptyJson: true };

/**
 * Settle a droid-settings call on HTTP status. A rejected status keeps its parsed body
 * (JSON null included); network, parse and abort errors still reject.
 */
const settle = (call) => call.then(
  (body) => ({ ok: true, body }),
  (error) => {
    if (!Object.hasOwn(error, "body")) throw error;
    return { ok: false, body: error.body };
  }
);

// Render parsed HTTP error bodies just like successful reads.
async function readStatus() {
  try {
    const { body } = await settle(api.get(SETTINGS_URL, { ...READ_BODY, defaultHeaders: false }));
    return body;
  } catch (error) {
    return { installed: false, error: error.message };
  }
}

const isManagedModel = (model) => model?.durinDoorManaged === true || isDurinDoorDroidModel(model);

function savedModels(status) {
  if (!status?.installed) return [];
  const models = status.settings?.customModels || [];
  const managed = models.filter(isManagedModel)
    .sort((a, b) => (a.index || 0) - (b.index || 0))
    .map((model) => model.model);
  if (managed.length) return managed;
  const legacy = models.find((model) => model.id === "custom:9Router-0");
  return legacy?.model ? [legacy.model] : [];
}

export default function DroidToolCard({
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
  const { status: droidStatus, checking: checkingDroid, refresh: checkDroidStatus } =
    useCliStatus(initialStatus, isExpanded, readStatus);
  const modelAliases = useCliAliases(isExpanded);
  const { applying, restoring, begin, finish } = useCliWrite();
  const [message, setMessage] = useState(null);
  const [selectedApiKey, setSelectedApiKey] = useState("");
  const [editedModels, setModelList] = useState(null);
  const [modelInput, setModelInput] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [showManualConfigModal, setShowManualConfigModal] = useState(false);
  const [customBaseUrl, setCustomBaseUrl] = useState("");

  // An empty draft means the user removed every model.
  const modelList = editedModels ?? savedModels(droidStatus);

  const getConfigStatus = () => {
    if (!droidStatus?.installed) return null;
    // Check for any 9Router model entry (support multi-model: custom:9Router-0, custom:9Router-1, ...)
    const currentConfig = droidStatus.settings?.customModels?.find(isManagedModel);
    if (!currentConfig) return "not_configured";
    return matchKnownEndpoint(currentConfig.baseUrl, { tunnelPublicUrl, tailscaleUrl, cloudUrl: cloudEnabled ? CLOUD_URL : null }) ? "configured" : "other";
  };

  const configStatus = getConfigStatus();

  const effectiveBaseUrl = ensureV1(customBaseUrl || baseUrl);

  const addModel = () => {
    const val = modelInput.trim();
    if (!val || modelList.includes(val)) return;
    setModelList([...modelList, val]);
    setModelInput("");
  };

  const removeModel = (id) => setModelList(modelList.filter((m) => m !== id));

  const handleModelSelect = (model) => {
    if (!model.value || modelList.includes(model.value)) return;
    setModelList([...modelList, model.value]);
    setModalOpen(false);
  };

  const handleApplySettings = async () => {
    if ((keyRequired && !selectedApiKey.trim()) || !begin("apply")) return;
    setMessage(null);
    try {
      const keyToUse = selectedApiKey?.trim() || (
      !cloudEnabled ? "sk_durindoor" : null);

      const { ok, body } = await settle(api.post(SETTINGS_URL, {
        baseUrl: effectiveBaseUrl,
        apiKey: keyToUse,
        models: modelList,
        activeModel: modelList[0] || ""
      }, READ_BODY));
      if (ok) {
        setMessage({ type: "success", text: "Settings applied successfully!" });
        checkDroidStatus();
      } else {
        setMessage({ type: "error", text: body.error || "Failed to apply settings" });
      }
    } catch (error) {
      setMessage({ type: "error", text: error.message });
    } finally {
      finish();
    }
  };

  const handleResetSettings = async () => {
    if (!begin("reset")) return;
    setMessage(null);
    try {
      const { ok, body } = await settle(api.del(SETTINGS_URL, { ...READ_BODY, defaultHeaders: false }));
      if (ok) {
        setMessage({ type: "success", text: "Settings reset successfully!" });
        setModelList([]);
        checkDroidStatus();
      } else {
        setMessage({ type: "error", text: body.error || "Failed to reset settings" });
      }
    } catch (error) {
      setMessage({ type: "error", text: error.message });
    } finally {
      finish();
    }
  };

  const getManualConfigs = () => {
    const settingsContent = {
      customModels: modelList.map((m, i) => ({
        model: m,
        id: `custom:DurinDoor-${i}`,
        index: i,
        baseUrl: previewCliUrl(effectiveBaseUrl),
        apiKey: "<API_KEY_FROM_DASHBOARD>",
        displayName: m,
        maxOutputTokens: 131072,
        noImageSupport: false,
        provider: "generic-chat-completion-api"
      }))
    };

    const platform = !isUndefined(globalThis.navigator) && navigator.platform;
    const isWindows = platform?.toLowerCase().includes("win");
    const settingsPath = isWindows ?
    "%USERPROFILE%\\.factory\\settings.json" :
    "~/.factory/settings.json";

    return [
    {
      filename: settingsPath,
      content: JSON.stringify(settingsContent, null, 2)
    }];

  };

  return (
    <Card padding={false} className="overflow-hidden p-4">
      <button type="button" aria-expanded={isExpanded} className="w-full min-h-11 text-left outline-none focus-visible:shadow-dd-focus flex items-start justify-between gap-3 hover:cursor-pointer sm:items-center" onClick={onToggle}>

        <div className="flex min-w-0 items-center gap-3">
          <div className="size-8 flex items-center justify-center shrink-0">
            <Image src={`${process.env.NEXT_PUBLIC_BASE_PATH || ""}/providers/droid.png`} alt={tool.name} width={32} height={32} className="size-8 object-contain rounded-dd-lg" sizes="32px" onError={(e) => {e.target.style.display = "none";}} />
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
          {checkingDroid &&
        <div className="flex items-center gap-2 text-dd-muted">
              <span aria-hidden="true" className="material-symbols-outlined animate-spin">progress_activity</span>
              <span>Checking Factory Droid CLI...</span>
            </div>
        }

          {!checkingDroid && droidStatus && !droidStatus.installed &&
        <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-3 p-4 bg-dd-warning/10 border border-dd-warning/30 rounded-dd-lg">
                <div className="flex items-start gap-3">
                  <span aria-hidden="true" className="material-symbols-outlined text-dd-warning">warning</span>
                  <div className="flex-1">
                    <p className="font-medium text-dd-warning">Factory Droid CLI not detected locally</p>
                    <p className="text-sm text-dd-muted">Manual configuration is still available if DurinDoor is deployed on a remote server.</p>
                  </div>
                </div>
                <div className="flex items-center gap-2 pl-9">
                  <Button variant="secondary" size="sm" onClick={() => setShowManualConfigModal(true)} className="!bg-dd-surface !border-dd-warning/40 !text-dd-warning">
                    <span aria-hidden="true" className="material-symbols-outlined text-[18px] mr-1">content_copy</span>
                    Manual Config
                  </Button>
                  <DocsLink path="integrations/other-tools#install-commands" label="How to install" />
                </div>
              </div>
            </div>
        }

          {!checkingDroid && droidStatus?.installed &&
        <>
              <div className="flex flex-col gap-2">
                {/* Endpoint (selector) */}
                <CliConnectionFields
                  endpoint={customBaseUrl || effectiveBaseUrl}
                  onEndpointChange={setCustomBaseUrl}
                  current={droidStatus?.settings?.customModels?.find(isManagedModel)?.baseUrl}
                  requiresExternalUrl={tool.requiresExternalUrl}
                  tunnelEnabled={tunnelEnabled} tunnelPublicUrl={tunnelPublicUrl}
                  tailscaleEnabled={tailscaleEnabled} tailscaleUrl={tailscaleUrl}
                  apiKey={selectedApiKey} onKeyChange={setSelectedApiKey}
                  apiKeys={apiKeys} keyRequired={keyRequired} cloudEnabled={cloudEnabled}
                />

                {/* Models */}
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-[8rem_auto_1fr_auto] sm:items-center sm:gap-2">
                  <span className="text-xs font-semibold text-dd-text sm:text-right sm:text-sm">
                    Models {modelList.length > 0 && <span className="text-dd-accent">({modelList.length})</span>}
                  </span>
                  <span aria-hidden="true" className="material-symbols-outlined hidden text-dd-muted text-[14px] sm:inline">arrow_forward</span>
                  <div className="flex-1 flex flex-col gap-1">
                    {/* Model list */}
                    {modelList.length > 0 &&
                <div className="flex flex-col gap-0.5 mb-1">
                        {modelList.map((id) =>
                  <div key={id} className="flex items-center gap-1.5 px-2 py-1 bg-dd-surface-2 rounded-dd border border-dd-border">
                            <span className="flex-1 text-xs font-mono truncate">{id}</span>
                            <IconButton icon="close" label={`Remove model ${id}`} size="sm" onClick={() => removeModel(id)} className="text-dd-muted hover:text-dd-danger shrink-0" />
                          </div>
                  )}
                      </div>
                }
                    {/* Model input row */}
                    <div className="flex items-center gap-1.5">
                      <input
                    type="text" aria-label="Model ID"
                    value={modelInput}
                    onChange={(e) => setModelInput(e.target.value)}
                    onKeyDown={(e) => {if (e.key === "Enter") {e.preventDefault();addModel();}}}
                    placeholder="provider/model-id"
                    className="w-full min-w-0 px-2 py-2 bg-dd-surface rounded-dd border border-dd-border text-xs focus:outline-none focus:ring-1 focus-visible:shadow-dd-focus sm:py-1.5" />
                  
                      <Button
                    onClick={() => setModalOpen(true)}
                    disabled={!hasActiveProviders}
                    className={`px-2 py-1.5 rounded-dd border text-xs shrink-0 ${hasActiveProviders ? "bg-dd-surface border-dd-border hover:border-dd-accent cursor-pointer" : "opacity-50 cursor-not-allowed border-dd-border"}`}>
                    
                        Select
                      </Button>
                      <Button aria-label="Add model" onClick={addModel} disabled={!modelInput.trim()} className="px-2 py-1.5 rounded-dd border bg-dd-surface border-dd-border hover:border-dd-accent text-xs shrink-0 disabled:opacity-50" title="Add model">
                        <span aria-hidden="true" className="material-symbols-outlined text-[14px]">add</span>
                      </Button>
                    </div>
                  </div>
                </div>
              </div>

              {message &&
          <div className={`flex items-center gap-2 px-2 py-1.5 rounded-dd text-xs ${message.type === "success" ? "bg-dd-success/10 text-dd-success" : "bg-dd-danger/10 text-dd-danger"}`}>
                  <span aria-hidden="true" className="material-symbols-outlined text-[14px]">{message.type === "success" ? "check_circle" : "error"}</span>
                  <span>{message.text}</span>
                </div>
          }

              <CliSettingsActions
                tool={tool} applying={applying} restoring={restoring}
                onApply={handleApplySettings} onReset={handleResetSettings} onManual={() => setShowManualConfigModal(true)}
                applyDisabled={(keyRequired && !selectedApiKey.trim()) || modelList.length === 0}
                resetDisabled={!droidStatus?.has9Router}
              />
            </>
        }
        </div>
      }

      <ModelSelectModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onSelect={handleModelSelect}
        selectedModel={null}
        activeProviders={activeProviders}
        modelAliases={modelAliases}
        title="Select Model for Factory Droid" />
      

      <ManualConfigModal
        isOpen={showManualConfigModal}
        onClose={() => setShowManualConfigModal(false)}
        title="Factory Droid - Manual Configuration"
        configs={getManualConfigs()} />
      
    </Card>);

}
