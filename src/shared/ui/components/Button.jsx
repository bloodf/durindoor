import NativeButton from "../../components/ButtonRenderer.jsx";
import { forwardRef } from "react";
import { useUiV5 } from "@/shared/ui/v5/production/uiVersion.js";
import AnimateButton from "@/shared/ui/v5/motion/AnimateButton.jsx";
import MotionIcon from "@/shared/ui/v5/motion/MotionIcon.jsx";
import { inferredButtonIcon } from "@/shared/ui/v5/motion/ReviewNativeButton.jsx";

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

/* Content remains dense while every interactive box is at least 44px square. */
const SIZES = {
  md: "min-h-11 min-w-11 px-3.5 text-[13px] font-medium",
  sm: "min-h-11 min-w-11 px-2.5 text-[13px] font-medium",
};

/**
 * Leading/trailing glyph. Always aria-hidden — the accessible name comes
 * from the button's visible text (or an aria-label passed via `...rest`).
 * Reserve one glyph advance while the font loads: fallback ligature text must
 * not widen the button and move adjacent click targets.
 * The local size overrides the legacy unlayered 24px icon rule.
 */
function ButtonIcon({ name, spin = false }) {
  return (
    <span
      aria-hidden="true"
      className={
        spin
          ? "material-symbols-outlined w-[1em] shrink-0 overflow-hidden animate-spin text-[18px]! leading-none"
          : "material-symbols-outlined w-[1em] shrink-0 overflow-hidden text-[18px]! leading-none"
      }
    >
      {name}
    </span>
  );
}

/**
 * @param {object} props
 * @param {"primary"|"secondary"|"ghost"|"danger"} [props.variant] Visual style; primary uses emerald and danger is destructive only.
 * @param {"sm"|"md"} [props.size] Both sizes keep a 44px pointer target; sm only reduces horizontal padding.
 * @param {string} [props.icon] Material Symbols ligature name, rendered before the label.
 * @param {string} [props.iconTrailing] Material Symbols ligature name, rendered after the label.
 * @param {boolean} [props.loading] Replaces the leading icon with a spinner and disables the button.
 * @param {boolean} [props.disabled]
 * @param {React.ReactNode} [props.children] Visible label.
 * @param {string} [props.className] Appended last so callers can override spacing/width.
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
  const v5 = useUiV5();
  if (v5) {
    const leadingIcon = icon || inferredButtonIcon(children, { ...rest, iconTrailing, loading });
    return <AnimateButton {...rest} ref={ref} type={type} disabled={disabled || loading} aria-busy={loading || undefined}
      className={`inline-flex items-center justify-center gap-2 rounded-dd outline-none transition-colors focus-visible:shadow-dd-focus disabled:opacity-50 ${VARIANTS[variant] ?? VARIANTS.secondary} ${SIZES[size] ?? SIZES.md} ${className}`}>
      {loading ? <MotionIcon name="progress_activity" /> : leadingIcon ? <MotionIcon name={leadingIcon} /> : null}
      {children}
      {iconTrailing ? <MotionIcon name={iconTrailing} /> : null}
    </AnimateButton>;
  }
  const classes = [
    "inline-flex items-center justify-center gap-1.5 rounded-dd outline-none transition-colors focus-visible:shadow-dd-focus disabled:pointer-events-none disabled:opacity-50",
    VARIANTS[variant] ?? VARIANTS.secondary,
    SIZES[size] ?? SIZES.md,
    className,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <NativeButton ref={ref} rest={rest} type={type} disabled={disabled || loading}
      loading={loading} className={classes}>

      {loading ? (
        <ButtonIcon name="progress_activity" spin />
      ) : icon ? (
        <ButtonIcon name={icon} />
      ) : null}
      {children}
      {iconTrailing ? <ButtonIcon name={iconTrailing} /> : null}
    </NativeButton>
  );
});

export default Button;
