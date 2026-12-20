/**
 * Durin DS — IconButton.
 *
 * Icon-only action control for toolbars and dense rows. `label` is required
 * because it is the button's only accessible name (aria-label); the glyph
 * itself is aria-hidden. Colors resolve through `var(--dd-*)` utilities and
 * flip with the Storybook "Theme" toggle.
 *
 * All class names are full literal strings on purpose: Tailwind v4 scans
 * source text, and interpolated class fragments would generate no CSS.
 */

import { yieldToCaller } from "./yieldToCaller.js";

const VARIANTS = {
  ghost: "text-dd-muted hover:bg-dd-surface-2 hover:text-dd-text",
  secondary:
    "bg-dd-surface-2 border border-dd-border text-dd-text hover:bg-dd-surface-3",
};

/* Use the same sizing scale as Button, including touch devices. */
const SIZES = {
  md: "size-dd-control",
  sm: "size-dd-control-sm",
};

/* Standalone icon buttons use 16–18px glyphs. */
const ICON_SIZES = {
  md: "text-[18px]",
  sm: "text-[16px]",
};

/**
 * @param {object} props
 * @param {string} props.icon Material Symbols ligature name (required).
 * @param {string} props.label Accessible name, applied as aria-label (required).
 * @param {"sm"|"md"} [props.size] Use sm for row actions.
 * @param {boolean} [props.disabled]
 * @param {string} [props.className] Appended last; its colours replace the variant's.
 */
export default function IconButton({
  icon,
  label,
  variant = "ghost",
  size = "md",
  disabled = false,
  className = "",
  type = "button",
  ...rest
}) {
  if (!label) {
    throw new Error("IconButton requires a non-empty `label` for screen readers.");
  }
  const resolvedSize = SIZES[size] ? size : "md";
  const classes = [
    "inline-flex shrink-0 items-center justify-center rounded-dd outline-none transition-colors focus-visible:shadow-dd-focus disabled:pointer-events-none disabled:opacity-50",
    yieldToCaller(VARIANTS[variant] ?? VARIANTS.ghost, className),
    SIZES[resolvedSize],
    className,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <button
      {...rest}
      type={type}
      disabled={disabled}
      aria-label={label}
      title={rest.title ?? label}
      className={classes}
    >
      <span
        aria-hidden="true"
        className={`material-symbols-outlined leading-none ${ICON_SIZES[resolvedSize]}`}
      >
        {icon}
      </span>
    </button>
  );
}
