"use client";

import { cn } from "@/shared/utils/cn";

const LEGACY_VARIANT_CLASSES = {
  default: "border border-dd-border bg-dd-surface-2 text-dd-muted",
  primary: "bg-dd-accent-soft text-dd-accent",
  success: "bg-dd-success/10 text-dd-success",
  warning: "bg-dd-warning/10 text-dd-warning",
  error: "bg-dd-danger/10 text-dd-danger",
  info: "bg-dd-info/10 text-dd-info",
};

const LEGACY_DOT_CLASSES = {
  default: "bg-dd-muted",
  primary: "bg-dd-accent",
  success: "bg-dd-success",
  warning: "bg-dd-warning",
  error: "bg-dd-danger",
  info: "bg-dd-info",
};

const LEGACY_SIZE_CLASSES = {
  sm: "gap-1 px-1.5 py-0.5 text-[11px]",
  md: "gap-1.5 px-2 py-1 text-xs",
  lg: "gap-1.5 px-3 py-1.5 text-sm",
};

const LEGACY_ICON_CLASSES = {
  sm: "text-[12px]",
  md: "text-[14px]",
  lg: "text-[16px]",
};

export function LegacyBadge({
  children,
  variant = "default",
  size = "md",
  dot = false,
  icon,
  className,
  ...props
}) {
  const resolvedVariant = LEGACY_VARIANT_CLASSES[variant] ? variant : "default";
  const resolvedSize = LEGACY_SIZE_CLASSES[size] ? size : "md";

  return <BadgeMarkup className={cn("inline-flex items-center rounded-full font-medium whitespace-nowrap", LEGACY_VARIANT_CLASSES[resolvedVariant], LEGACY_SIZE_CLASSES[resolvedSize], className)} icon={icon} legacy iconClass={cn("material-symbols-outlined leading-none", LEGACY_ICON_CLASSES[resolvedSize])} dotClass={dot ? cn("size-1.5 shrink-0 rounded-full", LEGACY_DOT_CLASSES[resolvedVariant]) : undefined} {...{ children, props }} />;
}

/**
 * Durin DS — Badge (status/category label).
 *
 * Small pill for metadata and semantic status. Gold (`accent`) marks
 * interactive/featured info; green/amber/red/blue are strictly semantic
 * (success/warning/danger/info). Colored tones use a 10% alpha tint of the
 * matching `--dd-*` token (Tailwind v4 `color-mix` opacity modifier), accent
 * uses the dedicated `--dd-accent-soft` token, and neutral is a bordered
 * `dd-surface-2` chip — every utility resolves through `var(--dd-*)`, so
 * badges follow the "Theme" toolbar toggle.
 *
 * Class names are complete literal strings (Tailwind v4 scans source text);
 * tone/size variants are lookup maps of full literals.
 */

const TONE_CLASSES = {
  neutral: "border border-dd-border bg-dd-surface-2 text-dd-muted",
  accent: "bg-dd-accent-soft text-dd-accent",
  success: "bg-dd-success/10 text-dd-success",
  warning: "bg-dd-warning/10 text-dd-warning",
  danger: "bg-dd-danger/10 text-dd-danger",
  info: "bg-dd-info/10 text-dd-info",
};

const SIZE_CLASSES = {
  sm: "gap-1 px-1.5 py-0.5 text-[11px]",
  md: "gap-1 px-2 py-0.5 text-xs",
};

const ICON_CLASSES = {
  sm: "text-[12px]",
  md: "text-[14px]",
};

/**
 * @param {object} props
 * @param {"neutral"|"accent"|"success"|"warning"|"danger"|"info"} [props.tone]
 * @param {"sm"|"md"} [props.size]
 * @param {string} [props.icon] Material Symbols ligature name.
 */
export function Badge({ tone = "neutral", size = "md", icon, className = "", children, ...props }) {
  return <BadgeMarkup className={["inline-flex items-center rounded-full font-medium whitespace-nowrap", TONE_CLASSES[tone] || TONE_CLASSES.neutral, SIZE_CLASSES[size] || SIZE_CLASSES.md, className].filter(Boolean).join(" ")} icon={icon} iconClass={`material-symbols-outlined leading-none ${ICON_CLASSES[size] || ICON_CLASSES.md}`} {...{ children, props }} />;
}

function BadgeMarkup({ className, icon, iconClass, dotClass, children, props, legacy }) {
  return (
    <span className={className} {...props}>
      {dotClass && <span aria-hidden="true" className={dotClass} />}
      {legacy ? icon && <span aria-hidden="true" className={iconClass}>{icon}</span> : icon ? <span aria-hidden="true" className={iconClass}>{icon}</span> : null}
      {children}
    </span>
  );
}
