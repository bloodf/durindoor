import PropTypes from "prop-types";
import { CapacityBadges } from "@/shared/components";
import IconButton from "@/shared/ui/components/IconButton.jsx";
import InferenceStatus from "./InferenceStatus.jsx";

// Merged caps include defaults/patterns. Only declaration snapshots and saved
// overrides describe metadata support; neither proves runtime acceptance.
export function getDeclaredModelCapabilities(model, override) {
  return {
    ...(model.discoveredCapabilities ?? (model.metadataSources ? {} : model.capabilities)),
    ...override?.capabilities,
  };
}

const STATUS_TOKENS = {
  ok: { border: "border-dd-success/40", icon: "check_circle", iconClass: "text-dd-success" },
  error: { border: "border-dd-danger/40", icon: "cancel", iconClass: "text-dd-danger" },
  skipped: { border: "border-dd-border", icon: "info", iconClass: "text-dd-muted" },
  default: { border: "border-dd-border", icon: "smart_toy", iconClass: "text-dd-muted" },
};

// OmniRoute #14356 (port(omniroute)): the edit pencil is available to any
// caller that supplies `onEdit`, not only rows the caller marks `isCustom`.
// This lets a registry/synced model row (page.js's built-in model list) open
// the same capability editor a true custom model uses, so it can carry a
// context-window (or other capability) override without becoming a fully
// custom model entry.
export default function ModelRow({
  model,
  selected,
  onSelect,
  fullModel,
  alias,
  copied,
  onCopy,
  testStatus,
  isCustom,
  isFree,
  onDeleteAlias,
  onTest,
  isTesting,
  onDisable,
  onEdit,
  caps,
  declaredCaps,
  thinkingSuffix,
}) {
  const displayModel = thinkingSuffix ? `${fullModel}(${thinkingSuffix})` : fullModel;
  const token = STATUS_TOKENS[testStatus] || STATUS_TOKENS.default;

  return (
    <div className={`flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 rounded-dd border bg-dd-surface px-2 py-1.5 transition-colors hover:bg-dd-surface-2 ${token.border}`}>
      {onSelect && (
        <label className="inline-flex size-dd-control-sm shrink-0 items-center justify-center rounded">
          <input type="checkbox" aria-label={`Select ${fullModel}`} checked={selected} onChange={onSelect} className="size-4" />
        </label>
      )}
      <span aria-hidden="true" className={`material-symbols-outlined shrink-0 text-[17px] leading-none ${token.iconClass}`}>
        {token.icon}
      </span>
      <div className="min-w-0 flex-1 basis-40">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2">
          <code className="break-all font-mono text-xs text-dd-text">{displayModel}</code>
          {alias && <span className="break-all text-xs text-dd-muted">→ {alias}</span>}
          {isFree && <span className="text-xs text-dd-success">Free</span>}
        </div>
        {(testStatus || isTesting) && <InferenceStatus status={testStatus} testing={isTesting} />}
        <details className="text-xs text-dd-muted">
          <summary className="cursor-pointer hover:text-dd-accent">
            <span className="inline-flex max-w-full flex-wrap items-center gap-x-2 align-middle">
              {model.name && model.name !== model.id ? <span className="break-all">{model.name}</span> : "Details"}
              <CapacityBadges caps={caps} colorOverride="text-dd-subtle" size={12} />
              {caps?.contextWindow ? <span>{caps.contextWindow.toLocaleString("en-US")} ctx</span> : null}
            </span>
          </summary>
          <div className="flex flex-col gap-0.5 py-1">
            {!testStatus && !isTesting && <InferenceStatus />}
            {[["vision", "Vision"], ["tools", "Tools"]].map(([key, label]) => (
              <span key={key}>
                {label} metadata: {declaredCaps?.[key] === false ? "declared unsupported" :
                  declaredCaps?.[key] === true ? "declared supported" : "UNKNOWN"}
              </span>
            ))}
          </div>
        </details>
      </div>
      <div className="ms-auto flex shrink-0 items-center">
        {onTest && (
          <IconButton
            label={isTesting ? "Testing model" : "Test model"}
            size="sm"
            icon={isTesting ? "progress_activity" : "science"}
            className={isTesting ? "animate-spin motion-reduce:animate-none" : ""}
            onClick={onTest}
            disabled={isTesting}
          />
        )}
        <IconButton
          label="Copy model id"
          size="sm"
          icon={copied === `model-${model.id}` ? "check" : "content_copy"}
          onClick={() => onCopy(displayModel, `model-${model.id}`)}
        />
        {onEdit && <IconButton label="Edit capabilities" size="sm" icon="edit" onClick={onEdit} />}
        {isCustom ? (
          <IconButton label="Remove custom model" size="sm" icon="delete" onClick={onDeleteAlias} className="hover:text-dd-danger" />
        ) : onDisable ? (
          <IconButton label="Disable model" size="sm" icon="block" onClick={onDisable} className="hover:text-dd-danger" />
        ) : null}
      </div>
    </div>
  );
}

ModelRow.propTypes = {
  selected: PropTypes.bool,
  onSelect: PropTypes.func,
  model: PropTypes['shape']({ id: PropTypes.string.isRequired }).isRequired,
  fullModel: PropTypes.string.isRequired,
  alias: PropTypes.string,
  copied: PropTypes.string,
  onCopy: PropTypes.func.isRequired,
  testStatus: PropTypes.oneOf(["ok", "error", "skipped"]),
  isCustom: PropTypes.bool,
  isFree: PropTypes.bool,
  onDeleteAlias: PropTypes.func,
  onTest: PropTypes.func,
  isTesting: PropTypes.bool,
  onDisable: PropTypes.func,
  onEdit: PropTypes.func,
  caps: PropTypes.object,
  declaredCaps: PropTypes['shape']({ vision: PropTypes.bool, tools: PropTypes.bool }),
  thinkingSuffix: PropTypes.string,
};
