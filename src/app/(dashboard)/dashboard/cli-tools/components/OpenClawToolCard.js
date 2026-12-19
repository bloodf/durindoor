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

const SETTINGS_URL = "/api/cli-tools/openclaw-settings";
// Every status, 204/205 included, must carry readable JSON; a parse failure outranks the HTTP status.
const STRICT_JSON = { strictJson: true, parseEmptyJson: true };

/** The status read renders any parsed payload, HTTP failures included. Network and parse errors pass through. */
const keepHttpBody = (error) => {
  if (error.status === undefined) throw error;
  return error.body;
};

/**
 * Replace an HTTP failure with the server's `error` text or this card's fixed label.
 * Network and parse errors pass through. A `null` error body still throws its TypeError.
 */
const withErrorLabel = (label) => (error) => {
  if (error.status === undefined) throw error;
  throw new Error(error.body.error || label);
};

// Render parsed HTTP error bodies just like successful reads.
async function readStatus() {
  try {
    return await get(SETTINGS_URL, { ...STRICT_JSON, defaultHeaders: false }).catch(keepHttpBody);
  } catch (error) {
    return { installed: false, error: error.message };
  }
}

export default function OpenClawToolCard({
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
  const { status: openclawStatus, checking: checkingOpenclaw, refresh: checkOpenclawStatus } =
    useCliStatus(initialStatus, isExpanded, readStatus);
  const modelAliases = useCliAliases(isExpanded);
  const { applying, restoring, begin, finish } = useCliWrite();
  const [message, setMessage] = useState(null);
  const [selectedApiKey, setSelectedApiKey] = useState("");
  // Only untouched fields follow refreshed settings. Clearing a field is an edit.
  const [editedModel, setSelectedModel] = useState(null);
  const settings = openclawStatus?.settings;
  const primary = settings?.models?.providers?.["9router"] && settings.agents?.defaults?.model?.primary;
  const selectedModel = editedModel ?? primary?.replace("9router/", "") ?? "";
  const [agentEdits, setAgentModels] = useState({});
  const agentModels = Object.fromEntries((openclawStatus?.agents || [])
    .filter((agent) => agent.currentModel || Object.hasOwn(agentEdits, agent.id))
    .map((agent) => [agent.id, agentEdits[agent.id] ?? agent.currentModel]));
  const [agentModalFor, setAgentModalFor] = useState(null); // agentId opening modal
  const [modalOpen, setModalOpen] = useState(false);
  const [showManualConfigModal, setShowManualConfigModal] = useState(false);
  const [customBaseUrl, setCustomBaseUrl] = useState("");

  const getConfigStatus = () => {
    if (!openclawStatus?.installed) return null;
    const currentProvider = openclawStatus.settings?.models?.providers?.["9router"];
    if (!currentProvider) return "not_configured";
    return matchKnownEndpoint(currentProvider.baseUrl, { tunnelPublicUrl, tailscaleUrl }) ? "configured" : "other";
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

  const handleApplySettings = async () => {
    if ((keyRequired && !selectedApiKey.trim()) || !begin("apply")) return;
    setMessage(null);
    try {
      const keyToUse = selectedApiKey?.trim() || (
      !cloudEnabled ? "sk_durindoor" : null);

      await post(SETTINGS_URL, {
        baseUrl: effectiveBaseUrl,
        apiKey: keyToUse,
        model: selectedModel,
        agentModels
      }, STRICT_JSON).catch(withErrorLabel("Failed to apply settings"));
      setMessage({ type: "success", text: "Settings applied successfully!" });
      checkOpenclawStatus();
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
      await del(SETTINGS_URL, { ...STRICT_JSON, defaultHeaders: false })
        .catch(withErrorLabel("Failed to reset settings"));
      setMessage({ type: "success", text: "Settings reset successfully!" });
      setSelectedModel("");
      setSelectedApiKey("");
      checkOpenclawStatus();
    } catch (error) {
      setMessage({ type: "error", text: error.message });
    } finally {
      finish();
    }
  };

  const handleModelSelect = (model) => {
    if (agentModalFor) {
      setAgentModels((prev) => ({ ...prev, [agentModalFor]: model.value }));
      setAgentModalFor(null);
    } else {
      setSelectedModel(model.value);
    }
    setModalOpen(false);
  };

  const getManualConfigs = () => {
    const settingsContent = {
      agents: {
        defaults: {
          model: {
            primary: `9router/${selectedModel || "provider/model-id"}`
          }
        }
      },
      models: {
        providers: {
          "9router": {
            baseUrl: previewCliUrl(effectiveBaseUrl),
            apiKey: "<API_KEY_FROM_DASHBOARD>",
            api: "openai-completions",
            models: [
            {
              id: selectedModel || "provider/model-id",
              name: (selectedModel || "provider/model-id").split("/").pop()
            }]

          }
        }
      }
    };

    return [
    {
      filename: "~/.openclaw/openclaw.json",
      content: JSON.stringify(settingsContent, null, 2)
    }];

  };

  return (
    <Card padding={false} className="overflow-hidden p-4">
      <button type="button" aria-expanded={isExpanded} className="w-full min-h-11 text-left outline-none focus-visible:shadow-dd-focus flex items-start justify-between gap-3 hover:cursor-pointer sm:items-center" onClick={onToggle}>

        <div className="flex min-w-0 items-center gap-3">
          <div className="size-8 flex items-center justify-center shrink-0">
            <Image src={`${process.env.NEXT_PUBLIC_BASE_PATH || ""}/providers/openclaw.png`} alt={tool.name} width={32} height={32} className="size-8 object-contain rounded-dd-lg" sizes="32px" onError={(e) => {e.target.style.display = "none";}} />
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
          {checkingOpenclaw &&
        <div className="flex items-center gap-2 text-dd-muted">
              <span aria-hidden="true" className="material-symbols-outlined animate-spin">progress_activity</span>
              <span>Checking Open Claw CLI...</span>
            </div>
        }

          {!checkingOpenclaw && openclawStatus && !openclawStatus.installed &&
        <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-3 p-4 bg-dd-warning/10 border border-dd-warning/30 rounded-dd-lg">
                <div className="flex items-start gap-3">
                  <span aria-hidden="true" className="material-symbols-outlined text-dd-warning">warning</span>
                  <div className="flex-1">
                    <p className="font-medium text-dd-warning">Open Claw CLI not detected locally</p>
                    <p className="text-sm text-dd-muted">Manual configuration is still available if DurinDoor is deployed on a remote server.</p>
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

          {!checkingOpenclaw && openclawStatus?.installed &&
        <>
              <div className="flex flex-col gap-2">
                {/* Endpoint (selector) */}
                <CliConnectionFields
                  endpoint={customBaseUrl || effectiveBaseUrl}
                  onEndpointChange={setCustomBaseUrl}
                  current={openclawStatus?.settings?.models?.providers?.["9router"]?.baseUrl}
                  requiresExternalUrl={tool.requiresExternalUrl}
                  tunnelEnabled={tunnelEnabled} tunnelPublicUrl={tunnelPublicUrl}
                  tailscaleEnabled={tailscaleEnabled} tailscaleUrl={tailscaleUrl}
                  apiKey={selectedApiKey} onKeyChange={setSelectedApiKey}
                  apiKeys={apiKeys} keyRequired={keyRequired} cloudEnabled={cloudEnabled}
                />

                {/* Default Model */}
                <CliModelField
                  label="Default Model" value={selectedModel} onChange={setSelectedModel}
                  canPick={hasActiveProviders}
                  onPick={() => { setAgentModalFor(null); setModalOpen(true); }}
                />

                {/* Per-agent model overrides */}
                {(openclawStatus.agents || []).filter((a) => a.agentDir).map((agent) =>
            <CliModelField
              key={agent.id} label={`Agent ${agent.name || agent.id}`}
              inputLabel={`Agent ${agent.name || agent.id} model`} clearLabel={`Clear ${agent.id} model`}
              value={agentModels[agent.id] || ""} placeholder={`default (${selectedModel || "provider/model-id"})`}
              onChange={(value) => setAgentModels((prev) => ({ ...prev, [agent.id]: value }))}
              canPick={hasActiveProviders} onPick={() => { setAgentModalFor(agent.id); setModalOpen(true); }}
            />
            )}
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
                applyDisabled={(keyRequired && !selectedApiKey.trim()) || !selectedModel}
                resetDisabled={!openclawStatus?.has9Router}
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
        title="Select Model for Open Claw" />
      

      <ManualConfigModal
        isOpen={showManualConfigModal}
        onClose={() => setShowManualConfigModal(false)}
        title="Open Claw - Manual Configuration"
        configs={getManualConfigs()} />
      
    </Card>);

}
