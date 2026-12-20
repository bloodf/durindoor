"use client";

import Button from "@/shared/ui/components/Button";
import IconButton from "@/shared/ui/components/IconButton";
import Input from "@/shared/ui/components/Input";
import ApiKeySelect from "./ApiKeySelect";
import BaseUrlSelect from "./BaseUrlSelect";
import { previewCliUrl } from "./cliToolState";

function SettingRow({ label, children }) {
  return (
    <div className="grid min-w-0 grid-cols-1 gap-1.5 sm:grid-cols-[7rem_auto_minmax(0,1fr)] sm:items-center sm:gap-2">
      <span className="break-words text-xs font-semibold text-dd-text sm:text-right">{label}</span>
      <span aria-hidden="true" className="material-symbols-outlined hidden text-[14px] text-dd-muted sm:inline">arrow_forward</span>
      {children}
    </div>
  );
}

/** Keep the three setup actions together, shortening the manual option first. */
export function CliSettingsActions({
  tool, onApply, onReset, onManual, applying, restoring, applyDisabled, resetDisabled,
}) {
  return (
    <div role="group" aria-label={`${tool.name} settings`}
      className="@container/cli-actions flex min-w-0 flex-wrap items-center gap-1.5 border-t border-dd-border-subtle pt-3">
      <Button icon="save" variant="primary" size="sm" onClick={onApply} disabled={applyDisabled || restoring} loading={applying}>Apply</Button>
      <Button icon="restore" variant="secondary" size="sm" onClick={onReset} disabled={resetDisabled || applying} loading={restoring}>Reset</Button>
      <Button icon="content_copy" variant="ghost" size="sm" aria-label="Manual Config" title="Manual Config" onClick={onManual}>
        <span className="hidden @[16rem]/cli-actions:inline">Manual<span className="hidden @[20rem]/cli-actions:inline"> Config</span></span>
      </Button>
    </div>
  );
}

/** Show the installed endpoint only when it adds information to the draft. */
export function CliConnectionFields({
  current, currentModel, endpoint, onEndpointChange, requiresExternalUrl,
  tunnelEnabled, tunnelPublicUrl, tailscaleEnabled, tailscaleUrl, cloudEnabled, cloudUrl,
  apiKey, onKeyChange, apiKeys, keyRequired,
}) {
  return (
    <>
      <SettingRow label="Select Endpoint">
        <BaseUrlSelect
          value={endpoint}
          onChange={onEndpointChange}
          requiresExternalUrl={requiresExternalUrl}
          tunnelEnabled={tunnelEnabled}
          tunnelPublicUrl={tunnelPublicUrl}
          tailscaleEnabled={tailscaleEnabled}
          tailscaleUrl={tailscaleUrl}
          cloudEnabled={cloudEnabled}
          cloudUrl={cloudUrl}
        />
      </SettingRow>
      {current && (current !== endpoint || currentModel) && (
        <SettingRow label="Current">
          <code className="min-w-0 select-all break-all text-xs text-dd-muted">
            {current !== endpoint && previewCliUrl(current)}
            {current !== endpoint && currentModel && " · "}
            {currentModel}
          </code>
        </SettingRow>
      )}
      <SettingRow label="API Key">
        <ApiKeySelect label="" value={apiKey} onChange={onKeyChange} apiKeys={apiKeys} keyRequired={keyRequired} cloudEnabled={cloudEnabled} />
      </SettingRow>
    </>
  );
}

/**
 * Keep actions on the label line in tight columns so the model ID gets the full next line.
 *
 * Breakpoints (container query on this row, rem = 16px):
 * - below 19rem: ID on its own full line, actions beside the label (measured: 258px row, 236px input).
 * - 19rem: ID and actions share a line. Content left for the ID is width - 44 - 4 - 44 - 8 - 22, so the
 *   177px default Haiku ID needs a 299px row. The old 18rem (288px) left 166px and clipped it in 288..298px
 *   rows (e.g. a 360px viewport = 298px). 19rem = 304px leaves 182px; a 375px viewport (313px) keeps its
 *   side-by-side arrangement. Keep it in step with tests/unit/dashboard-json-claude-tool-v5.test.js.
 * - 30rem: label column returns (216px left for the ID), 36rem: "Select Model" text (235px left).
 */
export function CliModelField({
  label, inputLabel = "Model ID", clearLabel = "Clear model", placeholder = "provider/model-id",
  value, onChange, onPick, canPick,
}) {
  return (
    <div className="@container/cli-model min-w-0">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 @[30rem]/cli-model:grid-cols-[7rem_auto_minmax(0,1fr)_auto]">
        <span className="break-words text-xs font-semibold text-dd-text @[19rem]/cli-model:col-span-full @[30rem]/cli-model:col-span-1 @[30rem]/cli-model:text-right">{label}</span>
        <span aria-hidden="true" className="material-symbols-outlined hidden text-[14px] text-dd-muted @[30rem]/cli-model:inline">arrow_forward</span>
        <div className="col-span-full min-w-0 @[19rem]/cli-model:col-span-1">
          <Input size="sm" aria-label={inputLabel} value={value} title={value || undefined}
            onChange={(event) => onChange(event.target.value)} placeholder={placeholder} />
        </div>
        <div className="flex items-center gap-1 @max-[19rem]/cli-model:col-start-2 @max-[19rem]/cli-model:row-start-1">
          {value && <IconButton icon="close" label={clearLabel} size="sm" onClick={() => onChange("")}
            className="text-dd-muted hover:text-dd-danger" />}
          <Button icon="checklist" size="sm" variant="secondary" onClick={onPick} disabled={!canPick}
            aria-label={`Select model for ${label}`} title={`Select model for ${label}`}>
            <span className="hidden @[36rem]/cli-model:inline">Select Model</span>
          </Button>
        </div>
      </div>
    </div>
  );
}
