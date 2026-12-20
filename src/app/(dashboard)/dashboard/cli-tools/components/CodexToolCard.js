"use client";

import { isBoolean, isString } from "@/shared/utils/typeChecks.js";
import { useState, useRef, useMemo } from "react";
import { ModelSelectModal, ManualConfigModal } from "@/shared/components";
import { Card } from "@/shared/ui/components/Card";
import Disclosure from "@/shared/ui/components/Disclosure.jsx";
import Button from "@/shared/ui/components/Button";
import { Badge } from "@/shared/ui/components/Badge";
import Image from "next/image";
import { CliSettingsActions, CliConnectionFields, CliModelField } from "./CliSettingsFields";
import { previewCliUrl, useCliAliases, useCliStatus } from "./cliToolState.js";
import { ensureV1, matchKnownEndpoint } from "./cliEndpointMatch";
import { parseTOML } from "confbox";
import ContextWindowSelect from "./ContextWindowSelect";
import CodexProfileControls from "./CodexProfileControls";
import DocsLink from "@/shared/components/DocsLink";
import { get, post, del } from "@/shared/utils/api";

const SETTINGS_URL = "/api/cli-tools/codex-settings";
// Every status, 204/205 included, must carry readable JSON; a parse failure outranks the HTTP status.
const STRICT_JSON = { strictJson: true, parseEmptyJson: true };

/**
 * Replace an HTTP failure with the server's `error` text or this card's fixed label.
 * Network and parse errors pass through. A null error body uses the fixed label.
 */
const withErrorLabel = (label) => (error) => {
  if (error.status === undefined) throw error;
  throw new Error(error.body?.error || label);
};

// A profile or subagent can also have a "model" field. Only the root key is the main model.
function readCodexConfig(content) {
  if (!isString(content) || !content.trim()) return {};
  try {
    const config = parseTOML(content);
    const provider = config.model_providers?.[config.model_provider];
    return {
      model: isString(config.model) ? config.model : "",
      subagent: isString(config.agents?.subagent?.model) ? config.agents.subagent.model : "",
      context: String(config.model_context_window ?? ""),
      url: provider?.base_url ?? config.base_url ?? (!config.model_provider ? content.match(/base_url\s*=\s*"([^"]+)"/)?.[1] : ""),
    };
  } catch {
    return {};
  }
}

async function readStatus() {
  try {
    return await get(SETTINGS_URL, { ...STRICT_JSON, defaultHeaders: false });
  } catch {
    // A failed refresh leaves the previous snapshot in useCliStatus. Hide it until retry.
    throw new Error("Installation status unavailable.");
  }
}

export default function CodexToolCard({ tool, isExpanded, onToggle, baseUrl, apiKeys, keyRequired = false, activeProviders, cloudEnabled, initialStatus, tunnelEnabled, tunnelPublicUrl, tailscaleEnabled, tailscaleUrl }) {
  const { status, error: statusError, checking: checkingCodex, refresh: checkCodexStatus } = useCliStatus(initialStatus, isExpanded, readStatus);
  const codexStatus = !statusError && isBoolean(status?.installed) ? status : null;
  const [applying, setApplying] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [message, setMessage] = useState(null);
  const [selectedApiKey, setSelectedApiKey] = useState("");
  const configured = useMemo(() => readCodexConfig(codexStatus?.config), [codexStatus?.config]);
  // Refresh untouched fields from disk while retaining explicit edits, including clears.
  const [edits, setDraft] = useState({});
  const updateDraft = (field, value) => setDraft((previous) => ({ ...previous, [field]: value }));
  const selectedModel = edits.model ?? configured.model ?? "";
  const contextWindow = edits.context ?? configured.context ?? "";
  const subagentModel = edits.subagent ?? configured.subagent ?? "";
  const setSelectedModel = (value) => updateDraft("model", value);
  const setContextWindow = (value) => updateDraft("context", value);
  const setSubagentModel = (value) => updateDraft("subagent", value);
  const actionLock = useRef(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [subagentModalOpen, setSubagentModalOpen] = useState(false);
  const modelAliases = useCliAliases(isExpanded);
  const [showManualConfigModal, setShowManualConfigModal] = useState(false);
  const [customBaseUrl, setCustomBaseUrl] = useState("");

  const currentBaseUrl = isString(configured.url) ? configured.url : "";

  const getConfigStatus = () => {
    if (!codexStatus?.installed) return null;
    if (!codexStatus.config) return "not_configured";
    return matchKnownEndpoint(currentBaseUrl, { tunnelPublicUrl, tailscaleUrl }) ? "configured" : "other";
  };

  const configStatus = getConfigStatus();

  const getEffectiveBaseUrl = () => ensureV1(customBaseUrl.trim() || baseUrl);

  const handleApplySettings = async () => {
    if (actionLock.current || (keyRequired && !selectedApiKey.trim())) return;
    actionLock.current = true;
    setApplying(true);
    setMessage(null);
    try {
      // Use sk_durindoor for localhost if no key, otherwise use selected key
      const keyToUse = (selectedApiKey && selectedApiKey.trim())
        ? selectedApiKey
        : (!cloudEnabled ? "sk_durindoor" : selectedApiKey);

      await post(SETTINGS_URL, {
        baseUrl: getEffectiveBaseUrl(),
        apiKey: keyToUse,
        model: selectedModel,
        subagentModel: subagentModel || selectedModel,
        contextWindow: contextWindow || null
      }, STRICT_JSON).catch(withErrorLabel("Failed to apply settings"));
      setMessage({ type: "success", text: "Settings applied. Restart or reopen Codex manually to use the change." });
      checkCodexStatus();
    } catch (error) {
      setMessage({ type: "error", text: error.message });
    } finally {
      actionLock.current = false;
      setApplying(false);
    }
  };

  const handleResetSettings = async () => {
    if (actionLock.current) return;
    actionLock.current = true;
    setRestoring(true);
    setMessage(null);
    try {
      await del(SETTINGS_URL, { ...STRICT_JSON, defaultHeaders: false })
        .catch(withErrorLabel("Failed to reset settings"));
      setMessage({ type: "success", text: "Settings reset successfully!" });
      setDraft({});
      checkCodexStatus();
    } catch (error) {
      setMessage({ type: "error", text: error.message });
    } finally {
      actionLock.current = false;
      setRestoring(false);
    }
  };

  const handleModelSelect = (model) => {
    setSelectedModel(model.value);
    // Leave an empty subagent selection linked to the main model until explicitly overridden.
    setModalOpen(false);
  };

  const getManualConfigs = () => {
    const keyToUse = "<API_KEY_FROM_DASHBOARD>";
    const effectiveSubagentModel = subagentModel || selectedModel;

    const configContent = `# DurinDoor Configuration for Codex CLI
model = "${selectedModel}"
model_provider = "9router"
${contextWindow ? `model_context_window = ${contextWindow}\n` : ""}
[model_providers.9router]
name = "DurinDoor"
base_url = "${previewCliUrl(getEffectiveBaseUrl())}"
wire_api = "responses"

[agents.subagent]
model = "${effectiveSubagentModel}"
`;

    const authContent = JSON.stringify({
      auth_mode: "apikey",
      OPENAI_API_KEY: keyToUse
    }, null, 2);

    return [
      {
        filename: "~/.codex/config.toml",
        content: configContent,
      },
      {
        filename: "~/.codex/auth.json",
        content: authContent,
      },
    ];
  };

  return (
    <Card padding={false} className="overflow-hidden p-4">
      <button type="button" aria-expanded={isExpanded} className="w-full min-h-11 text-left outline-none focus-visible:shadow-dd-focus flex items-start justify-between gap-3 hover:cursor-pointer sm:items-center" onClick={onToggle}>

        <div className="flex min-w-0 items-center gap-3">
          <div className="size-8 flex items-center justify-center shrink-0">
            <Image src={`${process.env.NEXT_PUBLIC_BASE_PATH || ""}/providers/codex.png`} alt={tool.name} width={32} height={32} className="size-8 object-contain rounded-dd-lg" sizes="32px" onError={(e) => { e.target.style.display = "none"; }} />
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
          {checkingCodex && (
            <div className="flex items-center gap-2 text-dd-muted">
              <span aria-hidden="true" className="material-symbols-outlined animate-spin">progress_activity</span>
              <span>Checking Codex CLI...</span>
            </div>
          )}

          {!checkingCodex && !codexStatus?.installed && (
            <div className="flex flex-wrap items-center gap-2">
              <span role={codexStatus ? undefined : "alert"} className="min-w-0 flex-[1_1_13rem] text-[13px] text-dd-muted">
                {codexStatus ? "Codex CLI not detected locally" : "Installation status unavailable."}
              </span>
              {codexStatus && <DocsLink path="integrations/codex" label="How to install" />}
              <Button size="sm" variant="ghost" icon="refresh" onClick={checkCodexStatus}>Check again</Button>
              <Button variant="secondary" size="sm" icon="content_copy" onClick={() => setShowManualConfigModal(true)}>
                Manual Config
              </Button>
            </div>
          )}

          {!checkingCodex && codexStatus?.installed && (
            <>
              <div className="flex flex-col gap-2">
                {/* Endpoint (selector) */}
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

                {/* Model */}
                <CliModelField
                  label="Model" value={selectedModel} onChange={setSelectedModel}
                  canPick={activeProviders?.length}
                  onPick={() => setModalOpen(true)}
                />

                <Disclosure title="Context and subagent" icon="tune" summary={subagentModel || (contextWindow ? `${contextWindow} tokens` : "Model defaults")}>
                  <div className="flex min-w-0 flex-col gap-3">
                    <ContextWindowSelect value={contextWindow} onChange={setContextWindow} disabled={applying || restoring} />

                    {/* Subagent Model */}
                    <CliModelField
                      label="Subagent Model" inputLabel="Subagent model" clearLabel="Clear subagent model"
                      value={subagentModel} onChange={setSubagentModel}
                      placeholder={selectedModel || "provider/model-id (defaults to main model)"}
                      canPick={activeProviders?.length} onPick={() => setSubagentModalOpen(true)}
                    />
                  </div>
                </Disclosure>
              </div>

              {message && (
                <div role={message.type === "error" ? "alert" : "status"} className={`flex items-center gap-2 px-2 py-1.5 rounded-dd text-xs ${message.type === "success" ? "bg-dd-success/10 text-dd-success" : "bg-dd-danger/10 text-dd-danger"}`}>
                  <span aria-hidden="true" className="material-symbols-outlined text-[14px]">{message.type === "success" ? "check_circle" : "error"}</span>
                  <span>{message.text}</span>
                </div>
              )}

              <CliSettingsActions
                tool={tool} applying={applying} restoring={restoring}
                onApply={handleApplySettings} onReset={handleResetSettings} onManual={() => setShowManualConfigModal(true)}
                applyDisabled={(!selectedApiKey.trim() && (keyRequired || (cloudEnabled && apiKeys.length > 0))) || !selectedModel}
              />
              <Disclosure title="Saved profiles" icon="account_tree">
                <CodexProfileControls />
              </Disclosure>
            </>
          )}
        </div>
      )}

      <ModelSelectModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onSelect={handleModelSelect}
        selectedModel={selectedModel}
        activeProviders={activeProviders}
        modelAliases={modelAliases}
        title="Select Model for Codex"
      />

      <ModelSelectModal
        isOpen={subagentModalOpen}
        onClose={() => setSubagentModalOpen(false)}
        onSelect={(model) => { setSubagentModel(model.value); setSubagentModalOpen(false); }}
        selectedModel={subagentModel}
        activeProviders={activeProviders}
        modelAliases={modelAliases}
        title="Select Subagent Model for Codex"
      />

      <ManualConfigModal
        isOpen={showManualConfigModal}
        onClose={() => setShowManualConfigModal(false)}
        title="Codex CLI - Manual Configuration"
        configs={getManualConfigs()}
      />
    </Card>
  );
}
