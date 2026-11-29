import { createElement, forwardRef } from "react";

/** Shared native DOM; adapters retain their classes, icons and loading policy.
 * Explicit native attributes override rest props, matching both public Buttons.
 */
const NativeButton = forwardRef(function NativeButton(
  { as: Element = "button", rest, type, disabled, loading, className, children }, ref
) {
  return createElement(Element, {
    ref, ...rest, type, disabled,
    "aria-busy": loading || undefined, className,
  }, children);
});

export default NativeButton;
