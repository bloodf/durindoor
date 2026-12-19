"use client";

import { useCallback, useState, useEffect, useRef } from "react";
import { ModelSelectModal, ManualConfigModal } from "@/shared/components";
import { Card } from "@/shared/ui/components/Card";
import Button from "@/shared/ui/components/Button";
import IconButton from "@/shared/ui/components/IconButton";
import { Badge } from "@/shared/ui/components/Badge";
import Image from "next/image";
import { CliSettingsActions, CliConnectionFields, CliModelField } from "./CliSettingsFields";
import { ensureV1, matchKnownEndpoint } from "./cliEndpointMatch";
import DocsLink from "@/shared/components/DocsLink";
import { previewCliUrl, useCliAliases, useCliStatus, useCliWrite } from "./cliToolState";
import api from "@/shared/utils/api";

const EMPTY_MODELS = [];
const SETTINGS_URL = "/api/cli-tools/opencode-settings";

// response.json() stays authoritative: malformed and empty replies (204/205 included) reject.
const STRICT_REPLY = { strictJson: true, parseEmptyJson: true };

/**
 * Settles a settings request with the parsed payload on any HTTP status, because the card
 * renders rejection bodies too. Transport and parse failures carry no status and still reject.
 */
async function readSettingsReply(request) {
  try {
    return { ok: true, data: await request };
  } catch (error) {
    if (error.status === undefined) throw error;
    return { ok: false, data: error.body };
  }
}

/*
 * Status-only writes (picker save, clear active model, remove model): the response status is the
 * whole outcome, so both skip options make the client settle on headers without touching the body.
 * HTTP rejections stay silent; anything without a status (transport, abort) is logged.
 */
const STATUS_ONLY = { skipSuccessBody: true, skipErrorBody: true };

export default function OpenCodeToolCard({ tool, isExpanded, onToggle, baseUrl, apiKeys, activeProviders, keyRequired = false, cloudEnabled, initialStatus, tunnelEnabled, tunnelPublicUrl, tailscaleEnabled, tailscaleUrl }) {
  const readStatus = useCallback(async () => {
    try {
      const { data } = await readSettingsReply(api.get(SETTINGS_URL, { ...STRICT_REPLY, defaultHeaders: false }));
      return data;
    } catch (error) {
      return { installed: false, error: error.message };
    }
  }, []);
  const { status, checking, refresh: checkStatus } = useCliStatus(initialStatus, isExpanded, readStatus);
  const modelAliases = useCliAliases(isExpanded);
  const { applying, restoring, begin, finish } = useCliWrite();
  const [message, setMessage] = useState(null);
  const [selectedApiKey, setSelectedApiKey] = useState("");
  // Untouched fields follow status. Empty strings and lists are explicit clears.
  const [subagentDraft, setSubagentModel] = useState(null);
  const explorer = status?.config?.agent?.explorer?.model;
  const subagentModel = subagentDraft ?? (explorer?.startsWith("9router/") ? explorer.slice("9router/".length) : "");
  const [modalOpen, setModalOpen] = useState(false);
  const [subagentModalOpen, setSubagentModalOpen] = useState(false);
  const [showManualConfigModal, setShowManualConfigModal] = useState(false);
  const [customBaseUrl, setCustomBaseUrl] = useState("");
  const [modelsDraft, setSelectedModels] = useState(null);
  const [activeDraft, setActiveModel] = useState(null);
  const selectedModels = modelsDraft ?? status?.opencode?.models ?? EMPTY_MODELS;
  const activeModel = activeDraft ?? status?.opencode?.activeModel ?? "";
  const selectedModelsRef = useRef([]);

  useEffect(() => {
    selectedModelsRef.current = selectedModels;
  }, [selectedModels]);

  const saveModels = async (models) => {
    // Keep edits local while the gateway still needs a key, as for Apply.
    if ((keyRequired && !selectedApiKey.trim()) || applying || restoring) return;
    try {
      const keyToUse = (selectedApiKey && selectedApiKey.trim())
        ? selectedApiKey
        : (!cloudEnabled ? "sk_durindoor" : selectedApiKey);
      const validActiveModel = models.includes(activeModel) ? activeModel : (models[0] || "");
      // Best-effort save: the reply is ignored.
      await api.post(SETTINGS_URL, {
        baseUrl: effectiveBaseUrl,
        apiKey: keyToUse,
        models,
        activeModel: validActiveModel,
        subagentModel,
      }, STATUS_ONLY);
    } catch (error) {
      if (error.status === undefined) console.log("Error saving models:", error);
    }
  };

  const getConfigStatus = () => {
    if (!status?.installed) return null;
    if (!status.config) return "not_configured";
    if (!status.has9Router) return "not_configured";
    const url = status.config?.provider?.["9router"]?.options?.baseURL || "";
    return matchKnownEndpoint(url, { tunnelPublicUrl, tailscaleUrl }) ? "configured" : "other";
  };

  const configStatus = getConfigStatus();

  const effectiveBaseUrl = ensureV1(customBaseUrl || baseUrl);

  const handleApply = async () => {
    if ((keyRequired && !selectedApiKey.trim()) || !begin("apply")) return;
    setMessage(null);
    try {
      const keyToUse = (selectedApiKey && selectedApiKey.trim())
        ? selectedApiKey
        : (!cloudEnabled ? "sk_durindoor" : selectedApiKey);

      const { ok, data } = await readSettingsReply(api.post(SETTINGS_URL, {
        baseUrl: effectiveBaseUrl,
        apiKey: keyToUse,
        models: selectedModels,
        activeModel: activeModel === "" ? "" : (activeModel || selectedModels[0]),
        subagentModel: subagentModel
      }, STRICT_REPLY));
      if (ok) {
        setMessage({ type: "success", text: "Settings applied successfully!" });
        // A successful write can be followed by a partial status payload.
        setSelectedModels((draft) => draft ?? selectedModels);
        setActiveModel((draft) => draft ?? activeModel);
        setSubagentModel((draft) => draft ?? subagentModel);
        checkStatus();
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
      const { ok, data } = await readSettingsReply(api.del(SETTINGS_URL, { ...STRICT_REPLY, defaultHeaders: false }));
      if (ok) {
        setMessage({ type: "success", text: "Settings reset successfully!" });
        setSubagentModel("");
        setSelectedModels([]);
        setActiveModel("");
        checkStatus();
      } else {
        setMessage({ type: "error", text: data.error || "Failed to reset settings" });
      }
    } catch (error) {
      setMessage({ type: "error", text: error.message });
    } finally {
      finish();
    }
  };

  const getManualConfigs = () => {
    const modelsToShow = selectedModels.length > 0 ? selectedModels : ["provider/model-id"];
    const activeModelToShow = activeModel || selectedModels[0] || modelsToShow[0];
    const effectiveSubagentModel = subagentModel || activeModelToShow;

    const modelsObj = {};
    modelsToShow.forEach(m => {
      modelsObj[m] = { name: m, modalities: { input: ["text", "image"], output: ["text"] } };
    });

    return [{
      filename: "$XDG_CONFIG_HOME/opencode/opencode.jsonc (or ~/.config/opencode/opencode.jsonc)",
      content: JSON.stringify({
        provider: {
          "9router": {
            npm: "@ai-sdk/openai-compatible",
            options: { baseURL: previewCliUrl(effectiveBaseUrl), apiKey: "<API_KEY_FROM_DASHBOARD>" },
            models: modelsObj,
          },
        },
        model: `9router/${activeModelToShow}`,
        agent: {
          explorer: {
            description: "Fast explorer subagent for codebase exploration",
            mode: "subagent",
            model: `9router/${effectiveSubagentModel}`
          }
        }
      }, null, 2),
    }];
  };

  return (
    <Card padding={false} className="overflow-hidden p-4">
      <button type="button" aria-expanded={isExpanded} className="w-full min-h-11 text-left outline-none focus-visible:shadow-dd-focus flex items-start justify-between gap-3 hover:cursor-pointer sm:items-center" onClick={onToggle}>

        <div className="flex min-w-0 items-center gap-3">
          <div className="size-8 flex items-center justify-center shrink-0">
            <Image src={`${process.env.NEXT_PUBLIC_BASE_PATH || ""}/providers/opencode.png`} alt={tool.name} width={32} height={32} className="size-8 object-contain rounded-dd-lg" sizes="32px" onError={(e) => { e.target.style.display = "none"; }} />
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

      {isExpanded && (
        <div className="mt-4 pt-4 border-t border-dd-border flex flex-col gap-4">
          {checking && (
            <div className="flex items-center gap-2 text-dd-muted">
              <span aria-hidden="true" className="material-symbols-outlined animate-spin">progress_activity</span>
              <span>Checking OpenCode CLI...</span>
            </div>
          )}

          {!checking && status && !status.installed && (
            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-3 p-4 bg-dd-warning/10 border border-dd-warning/30 rounded-dd-lg">
                <div className="flex items-start gap-3">
                  <span aria-hidden="true" className="material-symbols-outlined text-dd-warning">warning</span>
                  <div className="flex-1">
                    <p className="font-medium text-dd-warning">OpenCode CLI not detected locally</p>
                    <p className="text-sm text-dd-muted">Manual configuration is still available if DurinDoor is deployed on a remote server.</p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 sm:pl-9">
                  <Button variant="secondary" size="sm" onClick={() => setShowManualConfigModal(true)} className="!bg-dd-surface !border-dd-warning/40 !text-dd-warning">
                    <span aria-hidden="true" className="material-symbols-outlined text-[18px] mr-1">content_copy</span>
                    Manual Config
                  </Button>
                  <DocsLink path="integrations/other-tools#install-commands" label="How to install" />
                </div>
              </div>
            </div>
          )}

          {!checking && status?.installed && (
            <>
              <div className="flex flex-col gap-2">
                {/* Current base URL */}
                {/* Endpoint (selector) */}
                <CliConnectionFields
                  endpoint={customBaseUrl || ensureV1(baseUrl)}
                  onEndpointChange={setCustomBaseUrl}
                  current={status?.config?.provider?.["9router"]?.options?.baseURL}
                  requiresExternalUrl={tool.requiresExternalUrl}
                  tunnelEnabled={tunnelEnabled} tunnelPublicUrl={tunnelPublicUrl}
                  tailscaleEnabled={tailscaleEnabled} tailscaleUrl={tailscaleUrl}
                  apiKey={selectedApiKey} onKeyChange={setSelectedApiKey}
                  apiKeys={apiKeys} keyRequired={keyRequired} cloudEnabled={cloudEnabled}
                />

                {/* Models */}
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-[8rem_auto_1fr] sm:items-start sm:gap-2">
                  <span className="w-32 shrink-0 text-sm font-semibold text-dd-text text-right pt-1">Models</span>
                  <span aria-hidden="true" className="material-symbols-outlined text-dd-muted text-[14px] mt-1.5">arrow_forward</span>
                  <div className="flex-1 flex flex-col gap-2">
                    <div className="flex flex-wrap gap-1.5 min-h-[28px] px-2 py-1.5 bg-dd-surface rounded-dd border border-dd-border">
                      {selectedModels.length === 0 ? (
                        <span className="text-xs text-dd-muted">No models selected</span>
                      ) : (
                        selectedModels.map((model) => (
                          <span
                            key={model}
                            className={`inline-flex items-center gap-1 rounded-dd border text-xs transition-colors ${
                              model === activeModel
                                ? "border-dd-accent bg-dd-accent-soft text-dd-accent"
                                : "border-transparent bg-dd-surface-2 text-dd-muted hover:border-dd-border"
                            }`}
                          >
                            <button
                              type="button"
                              onClick={async () => {
                                if (model === activeModel) {
                                  try {
                                    await api.patch(SETTINGS_URL, { clearActiveModel: true }, STATUS_ONLY);
                                    setSelectedModels((draft) => draft ?? selectedModels);
                                    setActiveModel((draft) => (draft ?? activeModel) === model ? "" : draft);
                                    checkStatus();
                                  } catch (error) {
                                    if (error.status === undefined) console.log("Error clearing active model:", error);
                                  }
                                } else {
                                  setSelectedModels(selectedModels);
                                  setActiveModel(model);
                                }
                              }}
                              className="inline-flex items-center gap-1 px-2 py-0.5 outline-none focus-visible:shadow-dd-focus"
                              title={model === activeModel ? "Click to clear active model" : "Click to set as active"}
                            >
                              {model === activeModel && <span aria-hidden="true" className="material-symbols-outlined text-[10px]">star</span>}
                              {model}
                            </button>
                            <IconButton
                              icon="close"
                              label={`Remove model ${model}`}
                              size="sm"
                              onClick={async () => {
                                try {
                                  await api.del(`${SETTINGS_URL}?model=${encodeURIComponent(model)}`, { ...STATUS_ONLY, defaultHeaders: false });
                                  // Independent removals can finish in either order. A partial
                                  // status read must not forget a surviving active model.
                                  setSelectedModels((draft) => (draft ?? selectedModels).filter((item) => item !== model));
                                  setActiveModel((draft) => {
                                    const current = draft ?? activeModel;
                                    return current === model ? "" : current;
                                  });
                                  checkStatus();
                                } catch (error) {
                                  if (error.status === undefined) console.log("Error removing model:", error);
                                }
                              }}
                              className="mr-0.5 hover:text-dd-danger"
                            />
                          </span>
                        ))
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button onClick={() => setModalOpen(true)} disabled={!activeProviders?.length} className={`px-2 py-1 rounded-dd border text-xs transition-colors ${activeProviders?.length ? "bg-dd-surface border-dd-border text-dd-text hover:border-dd-accent cursor-pointer" : "opacity-50 cursor-not-allowed border-dd-border"}`}>Add Model</Button>
                      <span className="text-xs text-dd-muted">
                        {selectedModels.length > 0 && activeModel ? (
                          <>Active: <span className="text-dd-accent">{activeModel}</span></>
                        ) : selectedModels.length > 0 ? (
                          <span className="text-dd-warning">Click a model to set/clear active</span>
                        ) : (
                          "Select models to add"
                        )}
                      </span>
                    </div>
                  </div>
                </div>

                <CliModelField
                  label="Subagent Model" inputLabel="Subagent model" clearLabel="Clear subagent model"
                  value={subagentModel} onChange={setSubagentModel}
                  placeholder="provider/model-id (defaults to main model)"
                  canPick={activeProviders?.length} onPick={() => setSubagentModalOpen(true)}
                />
              </div>

              {message && (
                <div className={`flex items-center gap-2 px-2 py-1.5 rounded-dd text-xs ${message.type === "success" ? "bg-dd-success/10 text-dd-success" : "bg-dd-danger/10 text-dd-danger"}`}>
                  <span aria-hidden="true" className="material-symbols-outlined text-[14px]">{message.type === "success" ? "check_circle" : "error"}</span>
                  <span>{message.text}</span>
                </div>
              )}

              <CliSettingsActions
                tool={tool} applying={applying} restoring={restoring}
                onApply={handleApply} onReset={handleReset} onManual={() => setShowManualConfigModal(true)}
                applyDisabled={(keyRequired && !selectedApiKey.trim()) || selectedModels.length === 0}
                resetDisabled={!status.has9Router}
              />
            </>
          )}
        </div>
      )}

      <ModelSelectModal
        isOpen={modalOpen}
        onClose={() => {
          setModalOpen(false);
          saveModels(selectedModelsRef.current);
        }}
        onSelect={(model) => {
          if (!selectedModels.includes(model.value)) {
            setSelectedModels([...selectedModels, model.value]);
            if (!activeModel) setActiveModel(model.value);
          }
        }}
        onDeselect={(model) => {
          const remaining = selectedModels.filter(m => m !== model.value);
          setSelectedModels(remaining);
          if (activeModel === model.value) {
            setActiveModel(remaining[0] || "");
          }
        }}
        selectedModel={null}
        activeProviders={activeProviders}
        modelAliases={modelAliases}
        addedModelValues={selectedModels}
        closeOnSelect={false}
        title="Add Model for OpenCode"
      />

      <ModelSelectModal
        isOpen={subagentModalOpen}
        onClose={() => setSubagentModalOpen(false)}
        onSelect={(model) => { setSubagentModel(model.value); setSubagentModalOpen(false); }}
        selectedModel={subagentModel}
        activeProviders={activeProviders}
        modelAliases={modelAliases}
        title="Select Subagent Model for OpenCode"
      />

      <ManualConfigModal
        isOpen={showManualConfigModal}
        onClose={() => setShowManualConfigModal(false)}
        title="OpenCode - Manual Configuration"
        configs={getManualConfigs()}
      />
    </Card>
  );
}
