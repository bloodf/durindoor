import { forwardRef } from "react";
import AnimateButton from "@/shared/ui/v5/motion/AnimateButton.jsx";
import MotionIcon from "@/shared/ui/v5/motion/MotionIcon.jsx";
import { inferredButtonIcon } from "@/shared/ui/v5/motion/ReviewNativeButton.jsx";
import { yieldToCaller } from "./yieldToCaller.js";

/**
 * Durin DS — Button.
 *
 * Primary actions use emerald and danger is reserved for destructive actions.
 * Colors resolve only through Durin DS tokens so every theme keeps its
 * intended contrast.
 *
 * All class names are full literal strings on purpose: Tailwind v4 scans
 * source text, and interpolated class fragments would generate no CSS.
 */

const VARIANTS = {
  primary: "bg-dd-accent text-dd-on-accent hover:bg-dd-accent-hover",
  secondary:
    "bg-dd-surface-2 border border-dd-border text-dd-text hover:bg-dd-surface-3",
  ghost: "text-dd-muted hover:bg-dd-surface-2 hover:text-dd-text",
  danger:
    "bg-dd-danger-action text-dd-on-danger hover:bg-dd-danger-action-hover",
};

/* Align with the field and icon controls at each device density. */
const SIZES = {
  md: "min-h-11 min-w-11 px-3 text-[13px] font-medium",
  sm: "min-h-11 min-w-11 dd-control-sm px-2.5 text-xs font-medium",
};

/**
 * Renders AnimateButton with MotionIcon glyphs and inferred leading action icons.
 *
 * @param {object} props
 * @param {"primary"|"secondary"|"ghost"|"danger"} [props.variant] Visual style; primary uses emerald and danger is destructive only.
 * @param {"sm"|"md"} [props.size] Use sm for tables and secondary actions.
 * @param {string} [props.icon] Material Symbols ligature name, rendered before the label.
 * @param {string} [props.iconTrailing] Material Symbols ligature name, rendered after the label.
 * @param {boolean} [props.loading] Replaces the leading icon with a spinner and disables the button.
 * @param {boolean} [props.disabled]
 * @param {React.ReactNode} [props.children] Visible label.
 * @param {string} [props.className] Appended last; its colours replace the variant's.
 */
const Button = forwardRef(function Button({
  variant = "secondary",
  size = "md",
  icon,
  iconTrailing,
  loading = false,
  disabled = false,
  type = "button",
  children,
  className = "",
  ...rest
}, ref) {
  const leadingIcon = icon || inferredButtonIcon(children, { ...rest, iconTrailing, loading });
  const classes = [
    "inline-flex items-center justify-center max-w-full gap-1.5 rounded-dd [overflow-wrap:anywhere] outline-none transition-colors focus-visible:shadow-dd-focus disabled:opacity-50",
    yieldToCaller(VARIANTS[variant] ?? VARIANTS.secondary, className),
    SIZES[size] ?? SIZES.md,
    className,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <AnimateButton
      {...rest}
      ref={ref}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={classes}
    >
      {loading ? <MotionIcon name="progress_activity" /> : leadingIcon ? <MotionIcon name={leadingIcon} /> : null}
      {children}
      {iconTrailing ? <MotionIcon name={iconTrailing} /> : null}
    </AnimateButton>
  );
});

export default Button;
