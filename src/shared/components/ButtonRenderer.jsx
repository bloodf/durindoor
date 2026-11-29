import { forwardRef } from "react";

/** Shared native DOM; adapters retain their classes, icons and loading policy.
 * Explicit native attributes override rest props, matching both public Buttons.
 */
const NativeButton = forwardRef(function NativeButton(
  { rest, type, disabled, loading, className, children }, ref
) {
  return (
    <button ref={ref} {...rest} type={type} disabled={disabled}
      aria-busy={loading || undefined} className={className}>
      {children}
    </button>
  );
});

export default NativeButton;
