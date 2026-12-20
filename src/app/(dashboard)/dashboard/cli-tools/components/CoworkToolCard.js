"use client";

import { useState, useEffect, useRef } from "react";
import { ManualConfigModal, ComboFormModal, McpMarketplaceModal, ModelSelectModal } from "@/shared/components";
import { Card } from "@/shared/ui/components/Card";
import Button from "@/shared/ui/components/Button";
import IconButton from "@/shared/ui/components/IconButton";
import { Badge } from "@/shared/ui/components/Badge";
import Modal from "@/shared/ui/components/Modal";
import Input from "@/shared/ui/components/Input";
import Image from "next/image";
import { CliSettingsActions, CliConnectionFields } from "./CliSettingsFields";
import Disclosure from "@/shared/ui/components/Disclosure.jsx";
import { ensureV1 } from "./cliEndpointMatch";
import { previewCliUrl, useCliStatus } from "./cliToolState";
import { readModelAliases } from "@/shared/utils/modelAliases";
import { del, get, post } from "@/shared/utils/api";
import { isRecord, isString } from "@/shared/utils/typeChecks.js";

const ENDPOINT = "/api/cli-tools/cowork-settings";
// The settings flows parse the body on every status; malformed and empty (204/205 too) bodies reject.
const STRICT_BODY = { strictJson: true, parseEmptyJson: true };

/**
 * Return an HTTP rejection's parsed body as `{ ok: false, data }`, so the caller can render it
 * (a literal `null` stays `null`). Network, abort and parse errors carry no `body` and rethrow.
 */
async function settleHttp(pending) {
  try {
    return { ok: true, data: await pending };
  } catch (error) {
    if (!Object.hasOwn(error, "body")) throw error;
    return { ok: false, data: error.body };
  }
}

const stripV1 = (url) => (url || "").replace(/\/v1\/?$/, "");
async function readCoworkStatus() {
  try {
    // As before, even a non-OK status can carry a usable configuration.
    const { data } = await settleHttp(get(ENDPOINT, { ...STRICT_BODY, defaultHeaders: false }));
    return data;
  } catch (error) {
    return { installed: false, error: error.message };
  }
}

const list = (items) => Array.isArray(items) ? items : [];

// Applying replaces all configured models and plugins. Reject an unreadable
// projection as a whole instead of writing back a partially filtered list.
function readableSettings(status) {
  const optional = (value, valid) => value == null || valid(value);
  const rows = (items, valid) => optional(items, (value) => Array.isArray(value) && value.every(valid));
  const named = (item) => isString(item?.name) && optional(item.title, isString) &&
    optional(item.description, isString) && rows(item.toolNames, isString);
  const current = status?.cowork;
  return optional(current, isRecord) && optional(current?.baseUrl, isString) &&
    rows(current?.models, isString) && rows(current?.plugins, named) &&
    rows(current?.localPlugins, isString) && rows(current?.customPlugins, named) &&
    rows(status?.defaultPlugins, named) && rows(status?.localStdioPlugins, named);
}

export default function CoworkToolCard({
  tool,
  isExpanded,
  onToggle,
  baseUrl,
  apiKeys,
  activeProviders,
  hasActiveProviders,
  keyRequired = false,
  cloudEnabled,
  cloudUrl,
  tunnelEnabled,
  tunnelPublicUrl,
  tailscaleEnabled,
  tailscaleUrl,
  initialStatus,
}) {
  const { status, checking, refresh: checkStatus } = useCliStatus(initialStatus, isExpanded, readCoworkStatus);
  const writing = useRef(false);
  const [applying, setApplying] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [message, setMessage] = useState(null);
  const [selectedApiKey, setSelectedApiKey] = useState("");
  const [modelDraft, setSelectedModels] = useState(null);
  const [showManualConfigModal, setShowManualConfigModal] = useState(false);
  const [urlDraft, setCustomBaseUrl] = useState(null);
  const [pluginDraft, setPlugins] = useState(null);
  const [localDraft, setLocalPlugins] = useState(null);
  const [customDraft, setCustomPlugins] = useState(null);
  // A later status refresh can fill untouched values. Clearing a list is an edit.
  const readable = readableSettings(status);
  const current = readable ? status?.cowork : null;
  const selectedModels = modelDraft ?? list(current?.models);
  const customBaseUrl = urlDraft ?? stripV1(current?.baseUrl || baseUrl);
  // An installed configuration with all plugins turned off must stay that way.
  const defaults = readable ? list(status?.defaultPlugins) : [];
  const plugins = pluginDraft ?? (current?.baseUrl || current?.plugins?.length ? current.plugins ?? defaults : defaults);
  const localPlugins = localDraft ?? list(current?.localPlugins);
  const customPlugins = customDraft ?? list(current?.customPlugins);
  const [modelAliases, setModelAliases] = useState({});
  const [comboModalOpen, setComboModalOpen] = useState(false);
  const [modelSelectOpen, setModelSelectOpen] = useState(false);
  const [marketplaceOpen, setMarketplaceOpen] = useState(false);
  const [addMcpOpen, setAddMcpOpen] = useState(false);
  const [addMcpForm, setAddMcpForm] = useState({ name: "", url: "" });

  useEffect(() => {
    if (!isExpanded) return;
    let active = true;
    readModelAliases({ skipErrorBody: true }).then((aliases) => {
      if (active) setModelAliases(aliases);
    }).catch(() => {});
    return () => { active = false; };
  }, [isExpanded]);

  const getEffectiveBaseUrl = () => ensureV1(customBaseUrl);

  const getConfigStatus = () => {
    if (!status?.installed) return null;
    const url = status?.cowork?.baseUrl;
    if (!url) return "not_configured";
    return status.has9Router ? "configured" : "other";
  };

  const configStatus = getConfigStatus();

  const handleApply = async () => {
    if (writing.current || (keyRequired && !selectedApiKey.trim())) return;
    setMessage(null);
    const effectiveUrl = getEffectiveBaseUrl();

    if (selectedModels.length === 0) {
      setMessage({ type: "error", text: "Please select at least one model" });
      return;
    }

    writing.current = true;
    setApplying(true);
    try {
      const keyToUse = selectedApiKey?.trim()
        || (!cloudEnabled ? "sk_durindoor" : null);

      const { ok, data } = await settleHttp(post(ENDPOINT, {
        baseUrl: effectiveUrl,
        apiKey: keyToUse,
        models: selectedModels,
        plugins,
        localPlugins,
        customPlugins,
      }, STRICT_BODY));
      if (ok) {
        setMessage({ type: "success", text: "Settings applied. Quit & reopen Claude Desktop to load." });
        checkStatus();
      } else {
        setMessage({ type: "error", text: data.error || "Failed to apply settings" });
      }
    } catch (error) {
      setMessage({ type: "error", text: error.message });
    } finally {
      writing.current = false;
      setApplying(false);
    }
  };

  const handleCreateCombo = async ({ name, models }) => {
    try {
      // Success resolves on headers and never reads the body: the combo already exists, so a slow
      // or bad body must not report failure. A rejection still parses strictly, so a malformed,
      // empty or literal `null` error body shows the parse or property-access error.
      const { ok, data } = await settleHttp(
        post("/api/combos", { name, models }, { ...STRICT_BODY, skipSuccessBody: true }),
      );
      if (!ok) {
        setMessage({ type: "error", text: data.error || "Failed to create combo" });
        return;
      }
      if (!selectedModels.includes(name)) {
        setSelectedModels([...selectedModels, name]);
      }
      setComboModalOpen(false);
      setMessage({ type: "success", text: `Combo "${name}" created and added.` });
    } catch (error) {
      setMessage({ type: "error", text: error.message });
    }
  };

  const handleAddModel = (model) => {
    const value = model?.value || model?.name || model;
    if (!value || selectedModels.includes(value)) return;
    setSelectedModels((prev) => [...(prev ?? selectedModels), value]);
  };

  const handleRemoveModel = (model) => {
    const value = model?.value || model?.name || model;
    setSelectedModels((prev) => (prev ?? selectedModels).filter((item) => item !== value));
  };

  const handleReset = async () => {
    if (writing.current) return;
    writing.current = true;
    setRestoring(true);
    setMessage(null);
    try {
      const { ok, data } = await settleHttp(del(ENDPOINT, { ...STRICT_BODY, defaultHeaders: false }));
      if (ok) {
        setMessage({ type: "success", text: "Settings reset successfully" });
        setSelectedModels([]);
        setPlugins(defaults);
        setLocalPlugins([]);
        setCustomPlugins([]);
        checkStatus();
      } else {
        setMessage({ type: "error", text: data.error || "Failed to reset" });
      }
    } catch (error) {
      setMessage({ type: "error", text: error.message });
    } finally {
      writing.current = false;
      setRestoring(false);
    }
  };

  const addPlugin = (p) => {
    if (plugins.some((x) => x.name === p.name)) return;
    setPlugins([...plugins, p]);
  };

  const removePlugin = (name) => {
    setPlugins(plugins.filter((p) => p.name !== name));
  };

  const getManualConfigs = () => {
    // Templates remain safe to copy and share, even with an active selection.
    const keyToUse = "<API_KEY_FROM_DASHBOARD>";

    const modelsToShow = selectedModels.length > 0 ? selectedModels : ["provider/model-id"];
    const cfg = {
      inferenceProvider: "gateway",
      inferenceGatewayBaseUrl: previewCliUrl(getEffectiveBaseUrl() || "https://your-public-host/v1"),
      inferenceGatewayApiKey: keyToUse,
      inferenceModels: modelsToShow.map((name) => ({ name })),
    };

    return [{
      filename: "~/Library/Application Support/Claude-3p/configLibrary/<appliedId>.json",
      content: JSON.stringify(cfg, null, 2),
    }];
  };

  return (
    <Card padding={false} className="overflow-hidden p-4">
      <button type="button" aria-expanded={isExpanded} className="w-full min-h-11 text-left outline-none focus-visible:shadow-dd-focus flex items-start justify-between gap-3 hover:cursor-pointer sm:items-center" onClick={onToggle}>

        <div className="flex min-w-0 items-center gap-3">
          <div className="size-8 flex items-center justify-center shrink-0">
            <Image src={tool.image} alt={tool.name} width={32} height={32} className="size-8 object-contain rounded-dd-lg" sizes="32px" onError={(e) => { e.target.style.display = "none"; }} />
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
              <span>Checking Claude Cowork...</span>
            </div>
          )}

          {!checking && status && !status.installed && (
            <div className="flex min-w-0 flex-wrap items-center gap-3 text-[13px]">
              <div className="flex min-w-0 flex-1 basis-80 items-start gap-2">
                <span aria-hidden="true" className="material-symbols-outlined text-dd-warning">warning</span>
                <div className="flex-1">
                  <p className="font-medium text-dd-warning">Claude Desktop (Cowork mode) not detected</p>
                  <p className="text-xs text-dd-muted">Open Claude Desktop → Help → Troubleshooting → Enable Developer mode → Configure third-party inference, then return here.</p>
                </div>
              </div>
              <div className="ms-auto">
                <Button variant="secondary" size="sm" onClick={() => setShowManualConfigModal(true)} className="!bg-dd-surface !border-dd-warning/40 !text-dd-warning">
                  <span aria-hidden="true" className="material-symbols-outlined text-[18px] mr-1">content_copy</span>
                  Manual Config
                </Button>
              </div>
            </div>
          )}

          {!checking && (status === null || (status?.installed && !readable)) && (
            <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-dd-danger">
              Could not read Cowork settings.
              <Button size="sm" variant="secondary" onClick={checkStatus}>Retry</Button>
            </div>
          )}
          {!checking && status?.installed && readable && (
            <>
              <div className="flex flex-col gap-2">
                <CliConnectionFields
                  endpoint={getEffectiveBaseUrl()}
                  onEndpointChange={(url) => setCustomBaseUrl(stripV1(url))}
                  current={status?.cowork?.baseUrl}
                  cloudUrl={cloudUrl}
                  tunnelEnabled={tunnelEnabled} tunnelPublicUrl={tunnelPublicUrl}
                  tailscaleEnabled={tailscaleEnabled} tailscaleUrl={tailscaleUrl}
                  apiKey={selectedApiKey} onKeyChange={setSelectedApiKey}
                  apiKeys={apiKeys} keyRequired={keyRequired} cloudEnabled={cloudEnabled}
                />

                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-[8rem_auto_1fr] sm:items-center sm:gap-2">
                  <span className="text-xs font-semibold text-dd-text sm:text-right sm:text-sm">Models</span>
                  <span aria-hidden="true" className="material-symbols-outlined hidden text-dd-muted text-[14px] sm:inline">arrow_forward</span>
                  <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                    {selectedModels.length === 0 && <span className="me-auto text-xs text-dd-muted">No models selected</span>}
                    {selectedModels.map((model) => (
                      <span key={model} className="inline-flex min-w-0 max-w-full items-center gap-1 rounded-dd bg-dd-surface-2 ps-2 text-xs">
                        <span className="min-w-0 [overflow-wrap:anywhere]">{model}</span>
                        <IconButton icon="close" label={`Remove model ${model}`} size="sm" onClick={() => handleRemoveModel(model)} />
                      </span>
                    ))}
                    <div className="flex flex-wrap items-center gap-1">
                      <Button size="sm" icon="add" onClick={() => setModelSelectOpen(true)} disabled={!hasActiveProviders}>Add model</Button>
                      <Button size="sm" variant="ghost" onClick={() => setComboModalOpen(true)} disabled={!hasActiveProviders}>+ Combo</Button>
                    </div>
                  </div>
                </div>

                <Disclosure title="MCP servers" icon="hub" className="border-t border-dd-border-subtle"
                  summary={`${plugins.filter((plugin) => plugin.name !== "exa").length + customPlugins.length} added`}>
                  <div className="flex min-w-0 flex-col gap-1">
                    {/* Preset plugins */}
                    {plugins.filter((p) => p.name !== "exa").map((p) => (
                      <div key={p.name} className="flex items-center gap-2 min-w-0 py-1">
                        <span className="text-xs font-medium min-w-0 truncate">{p.title || p.name}</span>
                        {p.oauth && <span className="text-[11px] text-dd-warning shrink-0">OAuth</span>}
                        <div className="flex max-h-6 flex-1 flex-wrap gap-1 overflow-hidden">
                          {Array.isArray(p.toolNames) && p.toolNames.slice(0, 6).map((t) => (
                            <span key={t} className="text-[11px] px-1 py-0.5 rounded-dd bg-dd-surface-2 text-dd-muted whitespace-nowrap">{t}</span>
                          ))}
                          {Array.isArray(p.toolNames) && p.toolNames.length > 6 && (
                            <span className="text-[11px] px-1 py-0.5 rounded-dd bg-dd-surface-2 text-dd-muted whitespace-nowrap">+{p.toolNames.length - 6}</span>
                          )}
                        </div>
                        <IconButton icon="close" label={`Remove plugin ${p.name}`} size="sm" onClick={() => removePlugin(p.name)} className="ml-auto shrink-0 hover:text-dd-danger" />
                      </div>
                    ))}
                    {/* Custom plugins */}
                    {customPlugins.map((p) => (
                      <div key={p.name} className="flex items-center gap-2 min-w-0 py-1">
                        <span className="text-xs font-medium min-w-0 truncate">{p.name}</span>
                        <span className="text-[11px] px-1 py-0.5 rounded-dd bg-dd-info/10 text-dd-info shrink-0">custom</span>
                        <span className="flex-1 text-[11px] text-dd-muted truncate">{previewCliUrl(p.url)}</span>
                        <IconButton icon="close" label={`Remove plugin ${p.name}`} size="sm" onClick={() => setCustomPlugins(customPlugins.filter((x) => x.name !== p.name))} className="ml-auto shrink-0 hover:text-dd-danger" />
                      </div>
                    ))}
                    {plugins.filter((p) => p.name !== "exa").length === 0 && customPlugins.length === 0 && (
                      <div className="px-2 py-1.5 bg-dd-surface rounded-dd border border-dd-border text-xs text-dd-muted">No MCPs added</div>
                    )}
                    {/* Actions row */}
                    <div className="flex flex-wrap items-center gap-2 mt-0.5">
                      <Button size="sm" onClick={() => setMarketplaceOpen(true)}>
                        + Browse
                      </Button>
                      <Button size="sm" onClick={() => { setAddMcpForm({ name: "", url: "" }); setAddMcpOpen(true); }}>
                        + Custom
                      </Button>
                      <a href="https://mcp.so" target="_blank" rel="noopener noreferrer" className="text-xs text-dd-muted hover:text-dd-accent underline ml-auto">Find MCPs →</a>
                    </div>
                  </div>
                </Disclosure>

                <Disclosure title="Tools" icon="construction" className="border-t border-dd-border-subtle"
                  summary={`${Number(plugins.some((plugin) => plugin.name === "exa")) + Number(localPlugins.includes("browsermcp"))} enabled`}>
                  <div className="flex-1 flex flex-col gap-1.5">
                    {(() => {
                      const exaEnabled = plugins.some((p) => p.name === "exa");
                      const exaDef = defaults.find((d) => d.name === "exa");
                      return (
                        <label className="flex items-start gap-2 cursor-pointer py-1.5">
                          <input
                            type="checkbox"
                            checked={exaEnabled}
                            disabled={!exaDef && !exaEnabled}
                            onChange={(e) => {
                              if (e.target.checked && exaDef) setPlugins([...plugins.filter((p) => p.name !== "exa"), exaDef]);
                              else setPlugins(plugins.filter((p) => p.name !== "exa"));
                            }}
                            className="mt-0.5"
                          />
                          <div className="flex-1 min-w-0">
                            <div className="text-xs font-medium">Web Search & Fetch (Exa)</div>
                            <p className="text-xs text-dd-muted leading-snug">Replaces built-in WebSearch/WebFetch. Auto-strips duplicates from tool list.</p>
                          </div>
                        </label>
                      );
                    })()}
                    {(() => {
                      const browserDef = (status?.localStdioPlugins || []).find((p) => p.name === "browsermcp");
                      if (!browserDef) return null;
                      const browserEnabled = localPlugins.includes("browsermcp");
                      return (
                        <label className="flex items-start gap-2 cursor-pointer py-1.5">
                          <input
                            type="checkbox"
                            checked={browserEnabled}
                            onChange={(e) => setLocalPlugins(e.target.checked ? [...localPlugins, "browsermcp"] : localPlugins.filter((n) => n !== "browsermcp"))}
                            className="mt-0.5"
                          />
                          <div className="flex-1 min-w-0">
                            <div className="text-xs font-medium">Browser Control (Browser MCP)</div>
                            <p className="text-xs text-dd-muted leading-snug">
                              Controls your running Chrome. Auto-strips Cowork&apos;s built-in browser tools.{" "}
                              <a href={browserDef.extensionUrl} target="_blank" rel="noopener noreferrer" className="text-dd-accent underline">Install Chrome extension</a>
                            </p>
                          </div>
                        </label>
                      );
                    })()}
                  </div>
                </Disclosure>

                {Array.isArray(status?.localStdioPlugins) && status.localStdioPlugins.filter((p) => p.name !== "browsermcp").length > 0 && (
                  <div className="min-w-0 border-t border-dd-border-subtle">
                    <Disclosure title="Local plugins" icon="extension" summary={`${localPlugins.filter((name) => name !== "browsermcp").length} enabled`}>
                      <div className="flex min-w-0 flex-col gap-2">
                        {status.localStdioPlugins.filter((p) => p.name !== "browsermcp").map((p) => {
                          const enabled = localPlugins.includes(p.name);
                          return (
                            <label key={p.name} className="flex items-start gap-2 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={enabled}
                                onChange={(e) => setLocalPlugins(e.target.checked ? [...localPlugins, p.name] : localPlugins.filter((n) => n !== p.name))}
                                className="mt-0.5"
                              />
                              <div className="flex-1 min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="text-xs font-medium">{p.title}</span>
                                  <span className="text-[11px] text-dd-warning">stdio</span>
                                </div>
                                <p className="text-xs text-dd-muted leading-snug">{p.description}</p>
                                {p.extensionUrl && (
                                  <a href={p.extensionUrl} target="_blank" rel="noopener noreferrer" className="text-xs text-dd-accent underline">Install Chrome extension</a>
                                )}
                              </div>
                            </label>
                          );
                        })}
                      </div>
                    </Disclosure>
                    <p className="flex items-start gap-1 text-xs text-dd-muted leading-snug">
                        <span aria-hidden="true" className="material-symbols-outlined text-[12px] text-dd-warning">warning</span>
                        <span>
                          Local plugins launch subprocesses via <code className="rounded-dd bg-dd-surface-2 px-1 py-0.5">npx</code>. Node.js is required.
                        </span>
                    </p>
                  </div>
                )}
              </div>

              {message && (
                <div role={message.type === "success" ? "status" : "alert"} className={`flex items-center gap-2 px-2 py-1.5 rounded-dd text-xs ${message.type === "success" ? "bg-dd-success/10 text-dd-success" : "bg-dd-danger/10 text-dd-danger"}`}>
                  <span aria-hidden="true" className="material-symbols-outlined text-[14px]">{message.type === "success" ? "check_circle" : "error"}</span>
                  <span>{message.text}</span>
                </div>
              )}

              <CliSettingsActions
                tool={tool} applying={applying} restoring={restoring}
                onApply={handleApply} onReset={handleReset} onManual={() => setShowManualConfigModal(true)}
                applyDisabled={(keyRequired && !selectedApiKey.trim()) || !selectedModels.length}
                resetDisabled={!status.has9Router}
              />
            </>
          )}
        </div>
      )}

      <ManualConfigModal
        isOpen={showManualConfigModal}
        onClose={() => setShowManualConfigModal(false)}
        title="Claude Cowork - Manual Configuration"
        configs={getManualConfigs()}
      />

      <ComboFormModal
        isOpen={comboModalOpen}
        combo={null}
        onClose={() => setComboModalOpen(false)}
        onSave={handleCreateCombo}
        activeProviders={activeProviders}
        forcePrefix="claude-"
        title="Create Cowork Combo"
      />

      <ModelSelectModal
        isOpen={modelSelectOpen}
        onClose={() => setModelSelectOpen(false)}
        onSelect={handleAddModel}
        onDeselect={handleRemoveModel}
        activeProviders={activeProviders}
        modelAliases={modelAliases}
        title="Select Cowork Model"
        addedModelValues={selectedModels}
        closeOnSelect={false}
      />

      <McpMarketplaceModal
        isOpen={marketplaceOpen}
        onClose={() => setMarketplaceOpen(false)}
        onAdd={addPlugin}
        addedNames={plugins.map((p) => p.name)}
      />

      {/* Add Custom MCP modal */}
      <Modal
        open={addMcpOpen}
        onClose={() => setAddMcpOpen(false)}
        title="Add Custom MCP"
        size="sm"
        footer={
          <div className="flex items-center justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => setAddMcpOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                const name = addMcpForm.name.trim();
                if (!name || !addMcpForm.url.trim()) return;
                setCustomPlugins((prev) => [...prev.filter((x) => x.name !== name), { name, url: addMcpForm.url.trim(), transport: "sse", custom: true }]);
                setAddMcpOpen(false);
              }}
            >
              Add
            </Button>
          </div>
        }
      >
        <div className="flex flex-col gap-3">
          <Input
            size="sm"
            label="Name"
            placeholder="my-mcp"
            value={addMcpForm.name}
            onChange={(e) => setAddMcpForm((f) => ({ ...f, name: e.target.value.replace(/\s+/g, "-").toLowerCase() }))}
          />
          <Input
            size="sm"
            label="SSE URL"
            placeholder="https://your-mcp-server.com/sse"
            value={addMcpForm.url}
            onChange={(e) => setAddMcpForm((f) => ({ ...f, url: e.target.value }))}
          />
        </div>
      </Modal>
    </Card>
  );
}
