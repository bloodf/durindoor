"use client";

import { cn } from "@/shared/utils/cn";

/**
 * Durin DS — Badge (status/category label).
 *
 * Small pill for metadata and semantic status. Gold (`accent`) marks
 * interactive/featured info; green/amber/red/blue are strictly semantic
 * (success/warning/danger/info). Colored tones paint the opaque
 * `--dd-*-soft` tint token — the 10% wash of the matching `--dd-*` token
 * over the surface, baked to a solid colour — and accent uses the dedicated
 * `--dd-accent-soft` token; neutral is a bordered `dd-surface-2` chip — every
 * utility resolves through `var(--dd-*)`, so badges follow the "Theme"
 * toolbar toggle.
 *
 * Class names are complete literal strings (Tailwind v4 scans source text);
 * tone/size variants are lookup maps of full literals.
 *
 * This module is the single Badge implementation. The design-system vocabulary
 * names a tone directly (`tone`), while the production vocabulary names the
 * same six tones through `variant` (`default`, `primary`, `success`,
 * `warning`, `error`, `info`). Both lanes share every tone, dot and icon
 * class, so a fix to the badge lands once. The lanes keep the differences the
 * source demonstrates: the production lane keeps its own medium spacing, its
 * large size, its status dot and its falsy-icon contract, and the
 * design-system lane keeps its own medium spacing.
 */

// One tone table serves both vocabularies: every production variant names
// one of these tones.
const TONE_CLASSES = {
  neutral: "border border-dd-border bg-dd-surface-2 text-dd-muted",
  accent: "bg-dd-accent-soft text-dd-accent",
  success: "bg-dd-success-soft text-dd-success",
  warning: "bg-dd-warning-soft text-dd-warning",
  danger: "bg-dd-danger-soft text-dd-danger",
  info: "bg-dd-info-soft text-dd-info",
};

const TONE_BY_VARIANT = {
  default: "neutral",
  primary: "accent",
  success: "success",
  warning: "warning",
  error: "danger",
  info: "info",
};

const DOT_CLASSES = {
  neutral: "bg-dd-muted",
  accent: "bg-dd-accent",
  success: "bg-dd-success",
  warning: "bg-dd-warning",
  danger: "bg-dd-danger",
  info: "bg-dd-info",
};

// The two lanes keep their own medium spacing; every other size is shared.
const SIZE_CLASSES = {
  sm: "gap-1 px-1.5 py-0.5 text-[11px]",
  md: "gap-1 px-2 py-0.5 text-xs",
};

const PRODUCTION_SIZE_CLASSES = {
  sm: "gap-1 px-1.5 py-0.5 text-[11px]",
  md: "gap-1.5 px-2 py-1 text-xs",
  lg: "gap-1.5 px-3 py-1.5 text-sm",
};

// The production lane adds the large icon; the design-system lane falls back
// to the medium icon for every size it does not define.
const ICON_CLASSES = {
  sm: "text-[12px]",
  md: "text-[14px]",
};

const PRODUCTION_ICON_CLASSES = {
  sm: "text-[12px]",
  md: "text-[14px]",
  lg: "text-[16px]",
};

/**
 * @param {object} props
 * @param {"neutral"|"accent"|"success"|"warning"|"danger"|"info"} [props.tone]
 * @param {"default"|"primary"|"success"|"warning"|"error"|"info"} [props.variant]
 *   Production vocabulary for the same tones.
 * @param {"sm"|"md"|"lg"} [props.size]
 * @param {boolean} [props.dot] Production status dot.
 * @param {string} [props.icon] Material Symbols ligature name.
 * @param {boolean} [props.legacy] Lane marker: render the production vocabulary.
 */
export function Badge({
  legacy = false,
  tone,
  variant,
  size = "md",
  dot,
  icon,
  className = "",
  children,
  ...props
}) {
  const resolvedTone = legacy
    ? TONE_BY_VARIANT[variant] || "neutral"
    : TONE_CLASSES[tone] ? tone : "neutral";
  const resolvedSize = legacy
    ? PRODUCTION_SIZE_CLASSES[size] ? size : "md"
    : SIZE_CLASSES[size] ? size : "md";

  // Each lane consumes its own vocabulary and forwards the other one, exactly
  // as the two separate implementations did.
  const domProps = { ...props };
  if (legacy) {
    if (tone !== undefined) domProps.tone = tone;
  } else {
    if (variant !== undefined) domProps.variant = variant;
    if (dot !== undefined) domProps.dot = dot;
  }

  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full font-medium whitespace-nowrap",
        TONE_CLASSES[resolvedTone],
        legacy ? PRODUCTION_SIZE_CLASSES[resolvedSize] : SIZE_CLASSES[resolvedSize],
        className
      )}
      {...domProps}
    >
      {legacy && dot && (
        <span aria-hidden="true" className={cn("size-1.5 shrink-0 rounded-full", DOT_CLASSES[resolvedTone])} />
      )}
      {legacy
        ? icon && (
            <span
              aria-hidden="true"
              className={cn("material-symbols-outlined leading-none", PRODUCTION_ICON_CLASSES[resolvedSize])}
            >
              {icon}
            </span>
          )
        : icon ? (
            <span aria-hidden="true" className={cn("material-symbols-outlined leading-none", ICON_CLASSES[resolvedSize])}>
              {icon}
            </span>
          ) : null}
      {children}
    </span>
  );
}

/**
 * Production binding of the shared Badge: the legacy vocabulary keeps its own
 * medium spacing, its large size, its status dot and its falsy-icon contract.
 */
export function LegacyBadge(props) {
  return <Badge {...props} legacy />;
}
