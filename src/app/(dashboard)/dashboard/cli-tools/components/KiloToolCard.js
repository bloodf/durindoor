"use client";

import { useCallback, useState } from "react";
import { ModelSelectModal, ManualConfigModal } from "@/shared/components";
import { Card } from "@/shared/ui/components/Card";
import Button from "@/shared/ui/components/Button";
import { Badge } from "@/shared/ui/components/Badge";
import Image from "next/image";
import { CliSettingsActions, CliConnectionFields, CliModelField } from "./CliSettingsFields";
import { ensureV1 } from "./cliEndpointMatch";
import DocsLink from "@/shared/components/DocsLink";
import { previewCliUrl, useCliAliases, useCliStatus, useCliWrite } from "./cliToolState";
import api from "@/shared/utils/api";

const SETTINGS_URL = "/api/cli-tools/kilo-settings";
// Every status is parsed strictly, 204/205 included: an empty or malformed body is an error, not null.
const STRICT_JSON = { strictJson: true, parseEmptyJson: true };

/**
 * The Kilo settings flows parse the body before they branch on status, so an HTTP
 * failure resolves with its parsed body. Network, abort and parse errors still reject.
 */
async function readSettingsResponse(pending) {
  try {
    return { ok: true, data: await pending };
  } catch (error) {
    if (error?.status === undefined) throw error;
    return { ok: false, data: error.body };
  }
}

export default function KiloToolCard({ tool, isExpanded, onToggle, baseUrl, apiKeys, activeProviders, keyRequired = false, cloudEnabled, initialStatus, tunnelEnabled, tunnelPublicUrl, tailscaleEnabled, tailscaleUrl }) {
  const readStatus = useCallback(async () => {
    try {
      // The status payload is shown whatever the HTTP status is.
      const { data } = await readSettingsResponse(api.get(SETTINGS_URL, { ...STRICT_JSON, defaultHeaders: false }));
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
  const [selectedModel, setSelectedModel] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [showManualConfigModal, setShowManualConfigModal] = useState(false);
  const [customBaseUrl, setCustomBaseUrl] = useState("");

  const getConfigStatus = () => {
    if (!status?.installed) return null;
    return status.has9Router ? "configured" : "not_configured";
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

      const payload = { baseUrl: effectiveBaseUrl, apiKey: keyToUse, model: selectedModel };
      const { ok, data } = await readSettingsResponse(api.post(SETTINGS_URL, payload, STRICT_JSON));
      if (ok) {
        setMessage({ type: "success", text: "Settings applied successfully!" });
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
      const { ok, data } = await readSettingsResponse(api.del(SETTINGS_URL, { ...STRICT_JSON, defaultHeaders: false }));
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
      finish();
    }
  };

  const getManualConfigs = () => {
    return [{
      filename: "~/.local/share/kilo/auth.json",
      content: JSON.stringify({
        "openai-compatible": {
          type: "api-key",
          apiKey: "<API_KEY_FROM_DASHBOARD>",
          baseUrl: previewCliUrl(effectiveBaseUrl),
          model: selectedModel || "provider/model-id",
        },
      }, null, 2),
    }];
  };

  return (
    <Card padding={false} className="overflow-hidden p-4">
      <button type="button" aria-expanded={isExpanded} className="w-full min-h-11 text-left outline-none focus-visible:shadow-dd-focus flex items-start justify-between gap-3 hover:cursor-pointer sm:items-center" onClick={onToggle}>

        <div className="flex min-w-0 items-center gap-3">
          <div className="size-8 flex items-center justify-center shrink-0">
            <Image src={`${process.env.NEXT_PUBLIC_BASE_PATH || ""}/providers/kilocode.png`} alt={tool.name} width={32} height={32} className="size-8 object-contain rounded-dd-lg" sizes="32px" onError={(e) => { e.target.style.display = "none"; }} />
          </div>
          <div className="min-w-0">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <h3 className="font-medium text-sm">{tool.name}</h3>
              {configStatus === "configured" && <Badge tone="success" size="sm">Connected</Badge>}
              {configStatus === "not_configured" && <Badge tone="warning" size="sm">Not configured</Badge>}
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
              <span>Checking Kilo Code...</span>
            </div>
          )}

          {!checking && status && !status.installed && (
            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-3 p-4 bg-dd-warning/10 border border-dd-warning/30 rounded-dd-lg">
                <div className="flex items-start gap-3">
                  <span aria-hidden="true" className="material-symbols-outlined text-dd-warning">warning</span>
                  <div className="flex-1">
                    <p className="font-medium text-dd-warning">Kilo Code not detected locally</p>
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
                <CliConnectionFields
                  endpoint={customBaseUrl || ensureV1(baseUrl)}
                  onEndpointChange={setCustomBaseUrl}
                  requiresExternalUrl={tool.requiresExternalUrl}
                  tunnelEnabled={tunnelEnabled} tunnelPublicUrl={tunnelPublicUrl}
                  tailscaleEnabled={tailscaleEnabled} tailscaleUrl={tailscaleUrl}
                  apiKey={selectedApiKey} onKeyChange={setSelectedApiKey}
                  apiKeys={apiKeys} keyRequired={keyRequired} cloudEnabled={cloudEnabled}
                />

                <CliModelField
                  label="Model" value={selectedModel} onChange={setSelectedModel}
                  canPick={activeProviders?.length}
                  onPick={() => setModalOpen(true)}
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
                applyDisabled={(keyRequired && !selectedApiKey.trim()) || (cloudEnabled && apiKeys.length > 0 && !selectedApiKey.trim()) || !selectedModel}
              />
            </>
          )}
        </div>
      )}

      <ModelSelectModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onSelect={(model) => { setSelectedModel(model.value); setModalOpen(false); }}
        selectedModel={selectedModel}
        activeProviders={activeProviders}
        modelAliases={modelAliases}
        title="Select Model for Kilo Code"
      />

      <ManualConfigModal
        isOpen={showManualConfigModal}
        onClose={() => setShowManualConfigModal(false)}
        title="Kilo Code - Manual Configuration"
        configs={getManualConfigs()}
      />
    </Card>
  );
}
