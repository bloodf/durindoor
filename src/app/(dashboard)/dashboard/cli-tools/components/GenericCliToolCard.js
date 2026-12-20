"use client";

import { useState, useRef, useCallback } from "react";
import { ModelSelectModal, ManualConfigModal } from "@/shared/components";
import { Card } from "@/shared/ui/components/Card";
import Button from "@/shared/ui/components/Button";
import IconButton from "@/shared/ui/components/IconButton";
import { Badge } from "@/shared/ui/components/Badge";
import Image from "next/image";
import { CliSettingsActions, CliConnectionFields, CliModelField } from "./CliSettingsFields";
import { ensureV1, matchKnownEndpoint } from "./cliEndpointMatch";
import { loadActiveCliModels } from "./loadActiveCliModels.js";
import { isBoolean, isRecord, isString } from "@/shared/utils/typeChecks";
import api from "@/shared/utils/api";
import { previewCliUrl, useCliStatus } from "./cliToolState.js";
import DocsLink from "@/shared/components/DocsLink";

const DEFAULT_MODEL = "provider/model-id";

// The settings route always answers in JSON, so an empty or malformed body is an error on any status.
const JSON_REPLY = { strictJson: true, parseEmptyJson: true };
// The status read and the reset send no headers.
const BARE_JSON_REPLY = { ...JSON_REPLY, defaultHeaders: false };

/**
 * Settle a settings call into `{ ok, data }`: a non-OK JSON payload is a reply the card renders,
 * not a failure. Network and parse errors carry no `body` and still reject.
 */
const readReply = async (call) => {
  try {
    return { ok: true, data: await call };
  } catch (error) {
    if (error.body === undefined) throw error;
    return { ok: false, data: error.body };
  }
};

// Pi takes a model list; the other tools take a single default model.
const isMultiModel = (toolId) => toolId === "pi";

const getDurinDoorProvider = (config) => config?.providers?.durindoor || config?.providers?.["9router"];

const getConfiguredModels = (config) => {
  const models = getDurinDoorProvider(config)?.models;
  return Array.isArray(models) ? models.map((m) => (isString(m) ? m : m?.id)).filter(isString) : [];
};

const getConfiguredModel = (config) =>
  config?.model || config?.openai?.model || getConfiguredModels(config)[0] || "";

const getConfiguredBaseUrl = (config) => {
  const provider = getDurinDoorProvider(config);
  return config?.baseUrl || config?.openai?.base_url || provider?.base_url || provider?.baseUrl || "";
};

/**
 * Settings card shared by CLI tools whose config is one OpenAI-compatible endpoint
 * (Pi, Crush, ForgeCode, Smelt, CodeWhale). Talks to `/api/cli-tools/<toolId>-settings`.
 */
export default function GenericCliToolCard(props) {
  // Never carry credentials or model drafts across different CLI configurations.
  return <GenericCliEditor key={props.tool.id} {...props} />;
}

function GenericCliEditor({
  tool,
  isExpanded,
  onToggle,
  baseUrl,
  apiKeys,
  keyRequired = false,
  activeProviders = [],
  hasActiveProviders,
  cloudEnabled,
  initialStatus,
  tunnelEnabled,
  tunnelPublicUrl,
  tailscaleEnabled,
  tailscaleUrl
}) {
  const writeLock = useRef(false);
  const [applying, setApplying] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [message, setMessage] = useState(null);
  const [selectedApiKey, setSelectedApiKey] = useState("");
  const [modelDraft, setSelectedModel] = useState(null);
  const [modelsDraft, setModelsDraft] = useState(null);
  const [loadingActiveModels, setLoadingActiveModels] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [showManualConfigModal, setShowManualConfigModal] = useState(false);
  const [customBaseUrl, setCustomBaseUrl] = useState("");

  const endpointUrl = `/api/cli-tools/${tool.id}-settings`;
  const multiModel = isMultiModel(tool.id);
  const canSelectModel = hasActiveProviders ?? activeProviders.length > 0;

  const read = useCallback(async () => {
    const { data } = await readReply(api.get(endpointUrl, BARE_JSON_REPLY));
    if (!isRecord(data) || !isBoolean(data.installed)) {
      throw new Error(data?.error || "Could not read the local configuration.");
    }
    return data;
  }, [endpointUrl]);
  const { status, checking, error: readError, refresh: checkStatus } = useCliStatus(initialStatus, isExpanded, read);
  const selectedModel = modelDraft ?? getConfiguredModel(status?.config);
  const selectedModels = modelsDraft ?? getConfiguredModels(status?.config);
  const updateModels = (change) => setModelsDraft((draft) => change(draft ?? selectedModels));

  const getEffectiveBaseUrl = () => ensureV1(customBaseUrl.trim() || baseUrl);

  const currentBaseUrl = getConfiguredBaseUrl(status?.config);

  const getConfigStatus = () => {
    if (!status?.installed) return null;
    if (!status.has9Router) return "not_configured";
    if (!currentBaseUrl || matchKnownEndpoint(currentBaseUrl, { tunnelPublicUrl, tailscaleUrl })) return "configured";
    return "other";
  };

  const configStatus = getConfigStatus();

  const getKeyToUse = (fallback) => selectedApiKey.trim() || (!cloudEnabled && !keyRequired ? "sk_durindoor" : fallback);
  // Placeholders belong in manual examples only. Never write them to a client configuration.
  const applyDisabled = (keyRequired && !selectedApiKey.trim()) ||
    (multiModel ? !selectedModels.length || loadingActiveModels : !selectedModel.trim());

  const handleApply = async () => {
    if (writeLock.current || applyDisabled) return;
    writeLock.current = true;
    setApplying(true);
    setMessage(null);
    try {
      const payload = { baseUrl: getEffectiveBaseUrl(), apiKey: getKeyToUse(null) };
      if (multiModel) payload.models = selectedModels;
      else payload.model = selectedModel.trim();

      const { ok, data } = await readReply(api.post(endpointUrl, payload, JSON_REPLY));
      if (ok && isRecord(data)) {
        setMessage({ type: "success", text: data.message || "Settings applied successfully!" });
        await checkStatus();
      } else {
        setMessage({ type: "error", text: data?.error || "Failed to apply settings" });
      }
    } catch (error) {
      setMessage({ type: "error", text: error.message });
    } finally {
      writeLock.current = false;
      setApplying(false);
    }
  };

  const handleReset = async () => {
    if (writeLock.current || !status?.has9Router) return;
    writeLock.current = true;
    setRestoring(true);
    setMessage(null);
    try {
      const { ok, data } = await readReply(api.del(endpointUrl, BARE_JSON_REPLY));
      if (ok && isRecord(data)) {
        setMessage({ type: "success", text: data.message || "Settings reset successfully!" });
        await checkStatus();
      } else {
        setMessage({ type: "error", text: data?.error || "Failed to reset settings" });
      }
    } catch (error) {
      setMessage({ type: "error", text: error.message });
    } finally {
      writeLock.current = false;
      setRestoring(false);
    }
  };

  const handleSelectModel = (model) => {
    if (multiModel) updateModels((prev) => (prev.includes(model.value) ? prev : [...prev, model.value]));
    else setSelectedModel(model.value);
    setModalOpen(false);
  };

  const handleAddAllActiveModels = async () => {
    setLoadingActiveModels(true);
    setMessage(null);
    try {
      const models = await loadActiveCliModels();
      updateModels((previous) => [...new Set([...previous, ...models])]);
    } catch (error) {
      setMessage({ type: "error", text: error.message });
    } finally {
      setLoadingActiveModels(false);
    }
  };

  const getManualConfigs = () => {
    const url = previewCliUrl(getEffectiveBaseUrl());
    const key = "<API_KEY_FROM_DASHBOARD>";
    const model = selectedModel || DEFAULT_MODEL;

    switch (tool.id) {
      case "pi": {
        const ids = selectedModels.length > 0 ? selectedModels : [model];
        const models = ids.map((id) => ({ id, name: id, contextWindow: 128000, maxTokens: 16384 }));
        const content = { providers: { durindoor: { baseUrl: url, apiKey: key, api: "openai-completions", models } } };
        return [{ filename: "~/.pi/agent/models.json", content: JSON.stringify(content, null, 2) }];
      }
      case "crush": {
        const content = { providers: { durindoor: { type: "openai-compat", base_url: url, api_key: key, models: [{ id: model, name: model, context_window: 128000 }] } } };
        return [{ filename: "~/.config/crush/crush.json", content: JSON.stringify(content, null, 2) }];
      }
      case "forge":
        return [{ filename: "~/.forge/config.toml", content: `# ForgeCode config - managed by DurinDoor\n\n[openai]\napi_key = "${key}"\nbase_url = "${url}"\nmodel = "${model}"\n` }];
      case "smelt":
        return [{ filename: "~/.smelt/config.json", content: JSON.stringify({ baseUrl: url, apiKey: key, model, _managedBy: "durindoor" }, null, 2) }];
      case "codewhale":
        return [{ filename: "~/.codewhale/config.toml", content: `# CodeWhale config - managed by DurinDoor\n\n[openai]\napi_key = "${key}"\nbase_url = "${url}"\nmodel = "${model}"\n` }];
      default:
        return [];
    }
  };

  return (
    <Card padding={false} className="overflow-hidden p-4">
      <button type="button" aria-expanded={isExpanded} className="w-full min-h-11 text-left outline-none focus-visible:shadow-dd-focus flex items-start justify-between gap-3 hover:cursor-pointer sm:items-center" onClick={onToggle}>
        <div className="flex min-w-0 items-center gap-3">
          <div className="size-8 flex items-center justify-center shrink-0">
            {tool.image ?
              <Image src={tool.image} alt={tool.name} width={32} height={32} className="size-8 object-contain rounded-dd-lg" sizes="32px" onError={(e) => {e.target.style.display = "none";}} /> :
              <span aria-hidden="true" className="material-symbols-outlined text-[28px] text-dd-accent">terminal</span>
            }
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
      <div className="mt-3 flex flex-col gap-3 border-t border-dd-border pt-3">
          {checking &&
        <div className="flex items-center gap-2 text-dd-muted">
              <span aria-hidden="true" className="material-symbols-outlined animate-spin">progress_activity</span>
              <span>Checking {tool.name}...</span>
            </div>
        }

          {!checking && (readError || status?.installed === false) && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <div className="min-w-0 flex-[1_1_14rem]">
                <p className="font-medium text-dd-warning">{readError || `${tool.name} not detected locally`}</p>
                <p className="text-dd-muted">For a remote installation, copy the manual configuration.</p>
              </div>
              <Button variant="secondary" size="sm" icon="refresh" onClick={checkStatus}>Check again</Button>
              {!status?.installed && <Button variant="ghost" size="sm" icon="content_copy" onClick={() => setShowManualConfigModal(true)}>Manual Config</Button>}
              <DocsLink path="integrations/other-tools#install-commands" label="How to install" />
            </div>
          )}

          {!checking && status?.installed &&
        <>
              <div className="flex flex-col gap-2">
                {tool.notes?.length > 0 &&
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
                  endpoint={customBaseUrl || getEffectiveBaseUrl()}
                  onEndpointChange={setCustomBaseUrl}
                  current={currentBaseUrl}
                  requiresExternalUrl={tool.requiresExternalUrl}
                  tunnelEnabled={tunnelEnabled} tunnelPublicUrl={tunnelPublicUrl}
                  tailscaleEnabled={tailscaleEnabled} tailscaleUrl={tailscaleUrl}
                  apiKey={selectedApiKey} onKeyChange={setSelectedApiKey}
                  apiKeys={apiKeys} keyRequired={keyRequired} cloudEnabled={cloudEnabled}
                />

                {multiModel ?
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-[8rem_auto_1fr] sm:items-start sm:gap-2">
                    <span className="text-xs font-semibold text-dd-text sm:text-right sm:text-sm sm:mt-1.5">Models</span>
                    <span aria-hidden="true" className="material-symbols-outlined hidden text-dd-muted text-[14px] sm:inline sm:mt-2">arrow_forward</span>
                    <div className="flex min-w-0 flex-col gap-2">
                      <div className="flex min-h-9 flex-wrap gap-1.5 rounded-dd border border-dd-border bg-dd-surface p-2">
                        {selectedModels.length === 0 ?
                  <span className="text-xs italic text-dd-muted">No models selected. Add models to use in {tool.name}.</span> :
                  selectedModels.map((modelId) =>
                  <span key={modelId} className="inline-flex items-center gap-1 rounded-dd border border-dd-border bg-dd-surface-2 pl-2 text-xs text-dd-text">
                            <span className="break-all">{modelId}</span>
                            <IconButton icon="close" label={`Remove ${modelId}`} size="sm" onClick={() => updateModels((prev) => prev.filter((m) => m !== modelId))} className="text-dd-muted hover:text-dd-danger" />
                          </span>
                  )
                  }
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Button variant="secondary" size="sm" onClick={() => setModalOpen(true)} disabled={!canSelectModel}>
                          <span aria-hidden="true" className="material-symbols-outlined text-[14px] mr-1">add</span>Add Model
                        </Button>
                        <Button variant="ghost" size="sm" loading={loadingActiveModels} disabled={loadingActiveModels} onClick={handleAddAllActiveModels}>Add All Active Models</Button>
                        {selectedModels.length > 0 &&
                  <Button variant="ghost" size="sm" onClick={() => setModelsDraft([])} className="ml-auto text-dd-muted hover:text-dd-danger">Clear all</Button>
                  }
                      </div>
                    </div>
                  </div> :

                  <CliModelField
                    label="Default Model" value={selectedModel} onChange={setSelectedModel}
                    placeholder={DEFAULT_MODEL}
                    canPick={canSelectModel}
                    onPick={() => setModalOpen(true)}
                  />
            }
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
                applyDisabled={applyDisabled}
                resetDisabled={!status?.has9Router}
              />
            </>
        }
        </div>
      }

      <ModelSelectModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onSelect={handleSelectModel}
        selectedModel={multiModel ? null : selectedModel}
        activeProviders={activeProviders}
        title={`Select Model for ${tool.name}`} />

      <ManualConfigModal
        isOpen={showManualConfigModal}
        onClose={() => setShowManualConfigModal(false)}
        title={`${tool.name} - Manual Configuration`}
        configs={getManualConfigs()} />
    </Card>);

}
