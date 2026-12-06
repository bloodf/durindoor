// Adapted from Animate UI's MIT-licensed primitives-buttons-button registry.
// https://animate-ui.com/r/primitives-buttons-button.json
// Native button semantics are retained; reduced-motion disables scale feedback.
//
// Scale feedback on this primitive may only ever grow the control's own box.
// The button carries the 44px pointer-target floor (`min-h-11`/`min-w-11`), and
// a transform shrinks the painted target under that floor: QA measured a modal
// footer Save at 44px * 0.98 = 43.117px (Firefox rounds to 1/60px app units).
// The shrinking press scale was also not transient: motion's press gesture also
// starts on a keyboard Enter and only ends on a matching keyup/pointerup or a
// blur, so a control that disables itself while its own activation runs - a
// Save button entering its saving state - keeps `transform: scale(0.98)` for
// good. Press feedback is therefore no longer a shrink of the control box.
import { motion, useReducedMotion } from "motion/react";

export default function AnimateButton({ hoverScale = 1.015, disabled, ...props }) {
  const reduced = useReducedMotion();
  // A caller may not reintroduce the shrink through the hover scale either.
  const hover = Math.max(1, Number(hoverScale) || 1);
  return <motion.button {...props} disabled={disabled}
    whileHover={reduced || disabled || hover === 1 ? undefined : { scale: hover }}
    transition={{ duration: 0.16 }} />;
}
