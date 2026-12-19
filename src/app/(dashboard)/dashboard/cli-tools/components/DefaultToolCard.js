"use client";

import { useState } from "react";
import { ModelSelectModal } from "@/shared/components";
import { Card } from "@/shared/ui/components/Card";
import IconButton from "@/shared/ui/components/IconButton";
import { useCopyToClipboard } from "@/shared/hooks/useCopyToClipboard";
import Image from "next/image";
import Link from "next/link";
import { previewCliUrl } from "./cliToolState";
import { ensureV1 } from "./cliEndpointMatch";
import { isString } from "@/shared/utils/typeChecks";
import BaseUrlSelect from "./BaseUrlSelect";

export default function DefaultToolCard({ toolId, tool, isExpanded, onToggle, baseUrl, apiKeys = [], activeProviders = [], cloudEnabled = false, cloudUrl = "", tunnelEnabled = false, tunnelPublicUrl = "", tailscaleEnabled = false, tailscaleUrl = "" }) {
  const { copied, copy } = useCopyToClipboard();
  const [showModelModal, setShowModelModal] = useState(false);
  const [modelValue, setModelValue] = useState("");
  const [customBaseUrl, setCustomBaseUrl] = useState(null);

  const externalUrl = (tunnelEnabled && tunnelPublicUrl) || (cloudEnabled && cloudUrl) || (tailscaleEnabled && tailscaleUrl);
  const endpoint = tool.requiresExternalUrl ? externalUrl : customBaseUrl ?? baseUrl;
  // Guides only produce examples. Keep secrets out of both the DOM and clipboard.
  const variables = {
    baseUrl: previewCliUrl(ensureV1(endpoint)),
    apiKey: "<API_KEY_FROM_DASHBOARD>",
    model: modelValue || "provider/model-id",
  };
  const example = (text, language) => text.replace(/\{\{(baseUrl|apiKey|model)\}\}/g, (_, key) => {
    const value = variables[key];
    if (language === "json") return JSON.stringify(value).slice(1, -1);
    if (language === "shell") return "'" + value.replaceAll("'", "'\\''") + "'";
    return value;
  });
  const config = tool.codeBlock && example(tool.codeBlock.code, tool.codeBlock.language);

  // The hook owns failure notifications, overlapping writes and feedback expiry.
  const copyButton = (text, field, label) => (
    <IconButton
      icon={copied === field ? "check" : "content_copy"}
      label={copied === field ? `Copied ${label}` : `Copy ${label}`}
      size="sm"
      onClick={() => copy(text, field)}
    />
  );

  const handleSelectModel = (model) => {
    const value = isString(model) ? model : model?.value || model?.name;
    if (isString(value)) setModelValue(value);
  };

  const renderKeyHelp = () => (
    <div className="text-sm text-dd-muted">
      {tool.codeBlock?.code.includes("{{apiKey}}")
        ? "Replace <API_KEY_FROM_DASHBOARD> in your local copy."
        : `Enter your DurinDoor key directly in ${tool.name}.`}{" "}
      <Link href="/dashboard/keys" target="_blank" rel="noopener noreferrer" className="text-dd-accent underline">Manage API keys</Link>
      {apiKeys.length > 0 && (
        <details className="mt-1 text-xs">
          <summary className="cursor-pointer">Available keys ({apiKeys.length})</summary>
          {apiKeys.map(({ id, name, maskedKey }, index) => (
            <p key={id ?? index}>{name || "Key"} <code>{maskedKey || "***"}</code></p>
          ))}
        </details>
      )}
    </div>
  );

  const renderModelSelector = () => (
    <div className="mt-1 flex min-w-0 flex-wrap items-center gap-1">
      <input
        type="text" aria-label="Model ID"
        value={modelValue}
        onChange={(e) => setModelValue(e.target.value)}
        placeholder="provider/model-id"
        className="h-dd-control-sm min-w-0 flex-[1_1_10rem] rounded-dd border border-dd-border bg-dd-surface-2 px-2 text-sm focus-visible:shadow-dd-focus"
      />
      <div className="flex items-center">
        <IconButton icon="list" label="Select model" size="sm" disabled={!activeProviders.length} onClick={() => setShowModelModal(true)} />
        {modelValue && (
          <>
            {copyButton(modelValue, "model", "model")}
            <IconButton icon="close" label="Clear model" size="sm" onClick={() => setModelValue("")} />
          </>
        )}
      </div>
    </div>
  );

  const renderNotes = () => {
    const notes = tool.notes || [];
    const tips = notes.filter((note) => note.type === "info");
    return (
      <>
        {notes.map((note, index) => {
          if (note.type === "info" || (note.type === "cloudCheck" && externalUrl)) return null;
          const warning = note.type === "warning";
          return (
            <div key={index} className={`flex items-start gap-2 text-sm ${warning ? "text-dd-warning" : "text-dd-danger"}`}>
              <span aria-hidden="true" className="material-symbols-outlined text-[16px]">{warning ? "warning" : "error"}</span>
              <p>{note.text} {note.type === "cloudCheck" && (
                <Link className="underline" href="/dashboard/endpoint">Enable a public endpoint</Link>
              )}</p>
            </div>
          );
        })}
        {tips.length > 0 && (
          <details className="text-sm text-dd-muted">
            <summary className="cursor-pointer">How {tool.name} connects</summary>
            {tips.map((note, index) => <p key={index}>{note.text}</p>)}
          </details>
        )}
      </>
    );
  };

  const canShowGuide = () => {
    if (tool.requiresExternalUrl && !externalUrl) return false;
    if (tool.requiresCloud && !cloudEnabled) return false;
    return true;
  };

  const renderGuideSteps = () => {
    if (!tool.guideSteps) return tool.notes?.length ? renderNotes() : <p className="text-dd-muted text-sm">Coming soon...</p>;

    return (
      <div className="flex min-w-0 flex-col gap-3 [overflow-wrap:anywhere]">
        {renderNotes()}
        {canShowGuide() && tool.guideSteps.map((item) => {
          const value = item.value && example(item.value);
          return (
            <div key={item.step} className="flex items-start gap-3">
              <div
                className="size-6 shrink-0 rounded-full bg-dd-surface-2 text-dd-muted flex items-center justify-center text-xs font-semibold"
              >
                {item.step}
              </div>
              <div className="flex-1 min-w-0">
                <p className="font-medium text-dd-text">{item.title}</p>
                {item.desc && <p className="text-sm text-dd-muted mt-0.5">{item.desc}</p>}
                {item.type === "apiKeySelector" && renderKeyHelp()}
                {item.type === "baseUrlSelector" && (
                  <div className="mt-2">
                    <BaseUrlSelect
                      value={customBaseUrl ?? baseUrl}
                      onChange={setCustomBaseUrl}
                      tunnelEnabled={tunnelEnabled}
                      tunnelPublicUrl={tunnelPublicUrl}
                      tailscaleEnabled={tailscaleEnabled}
                      tailscaleUrl={tailscaleUrl}
                      cloudEnabled={cloudEnabled}
                      cloudUrl={cloudUrl}
                    />
                  </div>
                )}
                {item.type === "modelSelector" && renderModelSelector()}
                {item.value && (
                  <div className="mt-2 flex min-w-0 items-center gap-2">
                    <code className="min-w-0 flex-1 select-all break-all rounded-dd bg-dd-surface-2 px-2 py-1.5 font-mono text-xs">
                      {value}
                    </code>
                    {item.copyable && copyButton(value, `step-${item.step}`, item.title)}
                  </div>
                )}
              </div>
            </div>
          );
        })}

        {canShowGuide() && config && (
          <div className="min-w-0">
            <div className="flex items-center justify-between">
              <span className="text-xs text-dd-muted uppercase tracking-wide">{tool.codeBlock.language}</span>
              {copyButton(config, "codeblock", "configuration")}
            </div>
            <pre tabIndex={0} aria-label={`${tool.name} configuration`} className="p-2 sm:p-4 bg-dd-surface-2 rounded-dd-lg border border-dd-border overflow-x-auto" role="region">
              <code className="text-xs sm:text-sm font-mono whitespace-pre">{config}</code>
            </pre>
          </div>
        )}
      </div>
    );
  };

  const renderIcon = () => {
    if (tool.image) {
      return (
        <Image
          src={tool.image}
          alt={tool.name}
          width={32}
          height={32}
          className="size-8 object-contain rounded-dd-lg"
          sizes="32px"
          onError={(e) => { e.target.style.display = "none"; }}
        />
      );
    }
    if (tool.icon) {
      return <span aria-hidden="true" className="material-symbols-outlined text-xl text-dd-accent">{tool.icon}</span>;
    }
    return (
      <Image
        src={`${process.env.NEXT_PUBLIC_BASE_PATH || ""}/providers/${toolId}.png`}
        alt={tool.name}
        width={32}
        height={32}
        className="size-8 object-contain rounded-dd-lg"
        sizes="32px"
        onError={(e) => { e.target.style.display = "none"; }}
      />
    );
  };

  return (
    <Card padding={false} className="overflow-hidden overflow-x-hidden p-4">
      <button type="button" aria-expanded={isExpanded} className="flex min-h-11 w-full items-center justify-between rounded-dd text-left outline-none hover:cursor-pointer focus-visible:shadow-dd-focus" onClick={onToggle}>

        <div className="flex min-w-0 items-center gap-3">
          <div className="size-8 rounded-dd-lg flex items-center justify-center shrink-0">
            {renderIcon()}
          </div>
          <div className="min-w-0">
            <h3 className="font-medium text-sm">{tool.name}</h3>
            <p className="text-xs text-dd-muted truncate">{tool.description}</p>
          </div>
        </div>
        <span aria-hidden="true" className={`material-symbols-outlined text-dd-muted text-[20px] transition-transform ${isExpanded ? "rotate-180" : ""}`}>expand_more</span>
      </button>

      {isExpanded && (
        <div className="mt-3 pt-3 border-t border-dd-border">
          {renderGuideSteps()}
        </div>
      )}

      <ModelSelectModal
        isOpen={showModelModal}
        onClose={() => setShowModelModal(false)}
        onSelect={handleSelectModel}
        selectedModel={modelValue}
        activeProviders={activeProviders}
        title="Select Model"
      />
    </Card>
  );
}
