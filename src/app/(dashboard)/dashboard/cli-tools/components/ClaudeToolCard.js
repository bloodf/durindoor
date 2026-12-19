"use client";

import { useState, useEffect, useRef } from "react";
import { ModelSelectModal, ManualConfigModal, Tooltip } from "@/shared/components";
import { Card } from "@/shared/ui/components/Card";
import Disclosure from "@/shared/ui/components/Disclosure.jsx";
import Button from "@/shared/ui/components/Button";
import { Badge } from "@/shared/ui/components/Badge";
import CliOptionSelect from "./CliOptionSelect.js";
import Image from "next/image";
import { CliSettingsActions, CliConnectionFields, CliModelField } from "./CliSettingsFields";
import { previewCliUrl, useCliAliases, useCliStatus } from "./cliToolState.js";
import { ensureV1, matchKnownEndpoint } from "./cliEndpointMatch";
import useSettingsStore from "@/store/settingsStore";
import DocsLink from "@/shared/components/DocsLink";
import api from "@/shared/utils/api";
import { isBoolean } from "@/shared/utils/typeChecks.js";

const CLOUD_URL = process.env.NEXT_PUBLIC_CLOUD_URL;
const CLAUDE_SETTINGS_URL = "/api/cli-tools/claude-settings";
// Every status must carry parseable JSON; an empty 204/205 body is an error, not "no data".
const STRICT_JSON = { strictJson: true, parseEmptyJson: true };

/** True for the api client's non-2xx rejection, as opposed to a network, abort or parse failure. */
const isHttpError = (error) => Object.hasOwn(error ?? {}, "body");

// Context window presets. UI shows the round number; the value written is nudged
// down 2K to stay safely under the upstream hard cap.
const CONTEXT_OPTIONS = [
  { label: "Default", value: "" },
  { label: "200K", value: "198000" },
  { label: "300K", value: "298000" },
  { label: "500K", value: "498000" },
  { label: "1M", value: "998000" },
];

async function readStatus() {
  try {
    return await api.get(CLAUDE_SETTINGS_URL, { ...STRICT_JSON, defaultHeaders: false });
  } catch (error) {
    // Claude can return installed settings on non-2xx. A failed read cannot confirm absence.
    if (isHttpError(error) && error.body?.installed === true) return error.body;
    throw new Error("Installation status unavailable.");
  }
}

export default function ClaudeToolCard({
  tool,
  isExpanded,
  onToggle,
  activeProviders,
  modelMappings,
  onModelMappingChange,
  baseUrl,
  hasActiveProviders,
  apiKeys,
  keyRequired = false,
  cloudEnabled,
  initialStatus,
  tunnelEnabled,
  tunnelPublicUrl,
  tailscaleEnabled,
  tailscaleUrl,
}) {
  const { status, error: statusError, checking: checkingClaude, refresh: checkClaudeStatus, update: setClaudeStatus } = useCliStatus(initialStatus, isExpanded, readStatus);
  const claudeStatus = !statusError && isBoolean(status?.installed) ? status : null;
  const [applying, setApplying] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [message, setMessage] = useState(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [currentEditingAlias, setCurrentEditingAlias] = useState(null);
  const [selectedApiKey, setSelectedApiKey] = useState("");
  const modelAliases = useCliAliases(isExpanded);
  const [showManualConfigModal, setShowManualConfigModal] = useState(false);
  const [customBaseUrl, setCustomBaseUrl] = useState("");
  const settings = useSettingsStore((state) => state.settings);
  const settingsError = useSettingsStore((state) => state.error);
  const ccFilterNaming = settings?.ccFilterNaming === true;
  const claudeClassifierCompat = ["auto", "always"].includes(settings?.claudeClassifierCompat) ? settings.claudeClassifierCompat : "off";
  const actionLock = useRef(false);
  const [claudeClassifierCompatLoading, setClaudeClassifierCompatLoading] = useState(false);
  const [contextDraft, setMaxContextTokens] = useState(null);
  const maxContextTokens = contextDraft ?? claudeStatus?.settings?.env?.CLAUDE_CODE_MAX_CONTEXT_TOKENS ?? "";
  const hasInitializedModels = useRef(false);

  const getConfigStatus = () => {
    if (!claudeStatus?.installed) return null;
    const currentUrl = claudeStatus.settings?.env?.ANTHROPIC_BASE_URL;
    if (!currentUrl) return "not_configured";
    if (matchKnownEndpoint(currentUrl, { tunnelPublicUrl, tailscaleUrl, cloudUrl: cloudEnabled ? CLOUD_URL : null })) return "configured";
    return "other";
  };

  const configStatus = getConfigStatus();

  useEffect(() => { void useSettingsStore.getState().fetchSettings(); }, []);

  const handleCcFilterNamingToggle = (event) => {
    void useSettingsStore.getState().patchSettings({ ccFilterNaming: event.target.checked });
  };

  // Only display confirmed classifier settings. The server may reject a change
  // or omit it from the response if the operator is not authenticated.
  const CLASSIFIER_COMPAT_MODES = ["off", "auto", "always"];
  const CLASSIFIER_COMPAT_STYLES = {
    off: "bg-dd-muted/10 text-dd-muted border-dd-border",
    auto: "bg-dd-warning/10 text-dd-warning border-dd-warning/40",
    always: "bg-dd-success/10 text-dd-success border-dd-success/40",
  };

  const handleClassifierCompatCycle = async () => {
    const next = CLASSIFIER_COMPAT_MODES[(CLASSIFIER_COMPAT_MODES.indexOf(claudeClassifierCompat) + 1) % CLASSIFIER_COMPAT_MODES.length];
    setClaudeClassifierCompatLoading(true);
    try {
      await useSettingsStore.getState().patchSettings({ claudeClassifierCompat: next });
    } finally {
      setClaudeClassifierCompatLoading(false);
    }
  };

  useEffect(() => {
    if (claudeStatus?.installed && !hasInitializedModels.current) {
      hasInitializedModels.current = true;
      const env = claudeStatus.settings?.env || {};

      tool.defaultModels.forEach((model) => {
        if (model.envKey) {
          const value = env[model.envKey] || model.defaultValue || "";
          // Only sync initial values from file once
          if (value) {
            onModelMappingChange(model.alias, value);
          }
        }
      });
    }
  }, [claudeStatus, tool.defaultModels, onModelMappingChange]);

  const getEffectiveBaseUrl = () => ensureV1(customBaseUrl.trim() || baseUrl);

  /**
   * Run a settings write. An HTTP rejection shows the server's `error` or `fallback`.
   * Network and parse failures throw to the caller. An empty error body uses the fallback.
   */
  const writeClaudeSettings = async (send, fallback, onSaved) => {
    try {
      await send();
    } catch (error) {
      if (!isHttpError(error)) throw error;
      setMessage({ type: "error", text: error.body?.error || fallback });
      return;
    }
    onSaved();
  };

  const handleApplySettings = async () => {
    if (actionLock.current || (keyRequired && !selectedApiKey.trim())) return;
    actionLock.current = true;
    setApplying(true);
    setMessage(null);
    try {
      const env = { ANTHROPIC_BASE_URL: getEffectiveBaseUrl() };

      // Use only the explicitly supplied credential or the local no-auth placeholder.
      const keyToUse = selectedApiKey?.trim()
        || (!cloudEnabled ? "sk_durindoor" : null);

      if (keyToUse) {
        env.ANTHROPIC_AUTH_TOKEN = keyToUse;
      }

      tool.defaultModels.forEach((model) => {
        const targetModel = modelMappings[model.alias];
        if (targetModel && model.envKey) env[model.envKey] = targetModel;
      });
      if (maxContextTokens) {
        env.CLAUDE_CODE_MAX_CONTEXT_TOKENS = maxContextTokens;
      }

      await writeClaudeSettings(
        () => api.post(CLAUDE_SETTINGS_URL, { env, maxContextTokens }, STRICT_JSON),
        "Failed to apply settings",
        () => {
          setMessage({ type: "success", text: "Settings applied successfully!" });
          setClaudeStatus(prev => ({ ...prev, hasBackup: true, has9Router: true, settings: { ...prev?.settings, env } }));
        },
      );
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
      await writeClaudeSettings(
        () => api.del(CLAUDE_SETTINGS_URL, { ...STRICT_JSON, defaultHeaders: false }),
        "Failed to reset settings",
        () => {
          setMessage({ type: "success", text: "Settings reset successfully!" });
          setClaudeStatus((previous) => ({ ...previous, has9Router: false, settings: { ...previous?.settings, env: {} } }));
          setMaxContextTokens("");
          tool.defaultModels.forEach((model) => onModelMappingChange(model.alias, model.defaultValue || ""));
          setSelectedApiKey("");
        },
      );
    } catch (error) {
      setMessage({ type: "error", text: error.message });
    } finally {
      actionLock.current = false;
      setRestoring(false);
    }
  };

  const openModelSelector = (alias) => {
    setCurrentEditingAlias(alias);
    setModalOpen(true);
  };

  const handleModelSelect = (model) => {
    if (currentEditingAlias) onModelMappingChange(currentEditingAlias, model.value);
  };

  // Generate settings.json content for manual copy
  const getManualConfigs = () => {
    const keyToUse = "<API_KEY_FROM_DASHBOARD>";
    const env = { ANTHROPIC_BASE_URL: previewCliUrl(getEffectiveBaseUrl()), ANTHROPIC_AUTH_TOKEN: keyToUse };
    tool.defaultModels.forEach((model) => {
      const targetModel = modelMappings[model.alias];
      if (targetModel && model.envKey) env[model.envKey] = targetModel;
    });
    if (maxContextTokens) {
      env.CLAUDE_CODE_MAX_CONTEXT_TOKENS = maxContextTokens;
    }

    return [
      {
        filename: "~/.claude/settings.json",
        content: JSON.stringify({ hasCompletedOnboarding: true, env }, null, 2),
      },
    ];
  };

  return (
    <Card padding={false} className="overflow-hidden p-4">
      <button type="button" aria-expanded={isExpanded} className="w-full min-h-11 text-left outline-none focus-visible:shadow-dd-focus flex items-start justify-between gap-3 hover:cursor-pointer sm:items-center" onClick={onToggle}>

        <div className="flex min-w-0 items-center gap-3">
          <div className="size-8 flex items-center justify-center shrink-0">
            <Image src={`${process.env.NEXT_PUBLIC_BASE_PATH || ""}/providers/claude.png`} alt={tool.name} width={32} height={32} className="size-8 object-contain rounded-dd-lg" sizes="32px" onError={(e) => { e.target.style.display = "none"; }} />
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

      {isExpanded && settingsError && <p role="alert" className="text-dd-danger">{settingsError}</p>}
      {isExpanded && (
        <div className="mt-4 pt-4 border-t border-dd-border flex flex-col gap-4">
          {checkingClaude && (
            <div className="flex items-center gap-2 text-dd-muted">
              <span aria-hidden="true" className="material-symbols-outlined animate-spin">progress_activity</span>
              <span>Checking Claude CLI...</span>
            </div>
          )}

          {!checkingClaude && !claudeStatus?.installed && (
            <div className="flex flex-wrap items-center gap-2">
              <span role={claudeStatus ? undefined : "alert"} className="min-w-0 flex-[1_1_13rem] text-[13px] text-dd-muted">
                {claudeStatus ? "Claude CLI not detected locally" : "Installation status unavailable."}
              </span>
              {claudeStatus && <DocsLink path="integrations/claude-code" label="How to install" />}
              <Button size="sm" variant="ghost" icon="refresh" onClick={checkClaudeStatus}>Check again</Button>
              <Button variant="secondary" size="sm" icon="content_copy" onClick={() => setShowManualConfigModal(true)}>
                Manual Config
              </Button>
            </div>
          )}

          {!checkingClaude && claudeStatus?.installed && (
            <>
              <div className="flex flex-col gap-2">
                {/* Endpoint (selector) */}
                <CliConnectionFields
                  endpoint={customBaseUrl || getEffectiveBaseUrl()}
                  onEndpointChange={setCustomBaseUrl}
                  current={claudeStatus?.settings?.env?.ANTHROPIC_BASE_URL}
                  requiresExternalUrl={tool.requiresExternalUrl}
                  tunnelEnabled={tunnelEnabled} tunnelPublicUrl={tunnelPublicUrl}
                  tailscaleEnabled={tailscaleEnabled} tailscaleUrl={tailscaleUrl}
                  apiKey={selectedApiKey} onKeyChange={setSelectedApiKey}
                  apiKeys={apiKeys} keyRequired={keyRequired} cloudEnabled={cloudEnabled}
                />

                {/* Model Mappings */}
                {tool.defaultModels.map((model) => (
                  <CliModelField
                    key={model.alias} label={model.name}
                    inputLabel={`${model.name} model`} clearLabel={`Clear ${model.name} model`}
                    value={modelMappings[model.alias] || ""} onChange={(value) => onModelMappingChange(model.alias, value)}
                    canPick={hasActiveProviders} onPick={() => openModelSelector(model.alias)}
                  />
                ))}

                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-[7rem_auto_minmax(0,1fr)_auto] sm:items-center sm:gap-2">
                  <span className="text-xs font-semibold text-dd-text sm:text-right">Context window</span>
                  <span aria-hidden="true" className="material-symbols-outlined hidden text-dd-muted text-[14px] sm:inline">arrow_forward</span>
                  <CliOptionSelect
                    size="sm"
                    aria-label="Context window"
                    value={maxContextTokens}
                    onChange={setMaxContextTokens}
                    options={CONTEXT_OPTIONS.map((opt) => ({ value: opt.value, label: opt.label }))}
                  />
                </div>

                <Disclosure title="Claude Code options" icon="tune" summary={`Classifier ${claudeClassifierCompat}`}>
                  {/* CC Filter Naming */}
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-[7rem_auto_minmax(0,1fr)_auto] sm:items-center sm:gap-2">
                    <span className="text-xs font-semibold text-dd-text sm:text-right">Filter naming</span>
                    <span aria-hidden="true" className="material-symbols-outlined hidden text-dd-muted text-[14px] sm:inline">arrow_forward</span>
                    <div className="flex items-center gap-1.5">
                      <label className="flex min-h-dd-control-sm flex-1 items-center gap-1.5 cursor-pointer select-none">
                        <input type="checkbox" checked={ccFilterNaming} onChange={handleCcFilterNamingToggle} className="w-3.5 h-3.5 accent-dd-accent cursor-pointer" />
                        <span className="text-xs text-dd-muted">Filter naming requests</span>
                      </label>
                      <Tooltip text="Intercepts Claude Code's topic-naming requests and returns a fake response locally, saving API tokens.">
                        <button type="button" aria-label="About filter naming requests" className="inline-flex min-h-dd-control-sm min-w-dd-control-sm items-center justify-center rounded-dd outline-none focus-visible:shadow-dd-focus"><span aria-hidden="true" className="material-symbols-outlined text-dd-muted text-[14px] cursor-help">info</span></button>
                      </Tooltip>
                    </div>
                  </div>

                  {/* Claude Code auto-permission classifier compat */}
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-[7rem_auto_minmax(0,1fr)_auto] sm:items-center sm:gap-2">
                    <span className="text-xs font-semibold text-dd-text sm:text-right">Classifier</span>
                    <span aria-hidden="true" className="material-symbols-outlined hidden text-dd-muted text-[14px] sm:inline">arrow_forward</span>
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs text-dd-muted">Auto-allow classifier</span>
                      <Tooltip text="Claude Code --permission-mode auto sends an internal security-classifier request. When routed to a cheap model that returns empty content, every gated action (Bash, Edit, WebFetch) fails closed. auto and always detect the security-monitor marker and answer that request locally with a synthetic ALLOW, without calling upstream. off never mutates traffic.">
                        <button type="button" aria-label="About classifier compat" className="inline-flex min-h-dd-control-sm min-w-dd-control-sm items-center justify-center rounded-dd outline-none focus-visible:shadow-dd-focus"><span aria-hidden="true" className="material-symbols-outlined text-dd-muted text-[14px] cursor-help">info</span></button>
                      </Tooltip>
                    </div>
                    <button
                      type="button"
                      onClick={handleClassifierCompatCycle}
                      disabled={claudeClassifierCompatLoading}
                      className={`shrink-0 rounded border px-2 py-1 text-[10px] font-medium uppercase tracking-wide transition-colors disabled:opacity-50 ${CLASSIFIER_COMPAT_STYLES[claudeClassifierCompat]}`}
                    >
                      {claudeClassifierCompat}
                    </button>
                  </div>
                </Disclosure>
              </div>

              {message && (
                <div className={`flex items-center gap-2 px-2 py-1.5 rounded-dd text-xs ${message.type === "success" ? "bg-dd-success/10 text-dd-success" : "bg-dd-danger/10 text-dd-danger"}`}>
                  <span aria-hidden="true" className="material-symbols-outlined text-[14px]">{message.type === "success" ? "check_circle" : "error"}</span>
                  <span>{message.text}</span>
                </div>
              )}

              <CliSettingsActions
                tool={tool} applying={applying} restoring={restoring}
                onApply={handleApplySettings} onReset={handleResetSettings} onManual={() => setShowManualConfigModal(true)}
                applyDisabled={!hasActiveProviders || (keyRequired && !selectedApiKey.trim())}
                resetDisabled={!claudeStatus?.has9Router}
              />
            </>
          )}
        </div>
      )}

      <ModelSelectModal isOpen={modalOpen} onClose={() => setModalOpen(false)} onSelect={handleModelSelect} selectedModel={currentEditingAlias ? modelMappings[currentEditingAlias] : null} activeProviders={activeProviders} modelAliases={modelAliases} title={`Select model for ${currentEditingAlias}`} />

      <ManualConfigModal
        isOpen={showManualConfigModal}
        onClose={() => setShowManualConfigModal(false)}
        title="Claude CLI - Manual Configuration"
        configs={getManualConfigs()}
      />
    </Card>
  );
}
