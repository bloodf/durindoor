import Modal from "./Modal";

/**
 * Legacy width tokens kept from the pre-V5 drawer module.
 *
 * The legacy module took `width` as a token and defaulted to "md" (500px);
 * the V5 component takes a numeric or CSS width and defaults to 420px.
 */
const LEGACY_WIDTH_PX = { sm: 400, md: 500, lg: 600, xl: 800 };
const LEGACY_DEFAULT_WIDTH = 500;
const DEFAULT_WIDTH = 420;

/**
 * Resolve the width of the drawer surface.
 *
 * Legacy tokens ("sm"|"md"|"lg"|"xl") keep their historic pixel widths and
 * "full" maps to "100%" so the inline width style wins over the primitive's
 * default width. A numeric width is used as given. A legacy caller that omits
 * `width` keeps the legacy default of 500px; a V5 caller keeps 420px.
 */
function resolveWidth(width, legacy) {
  if (Number.isFinite(width)) return width;
  if (width === "full") return "100%";
  if (Object.hasOwn(LEGACY_WIDTH_PX, width)) return LEGACY_WIDTH_PX[width];
  if (legacy) return LEGACY_DEFAULT_WIDTH;
  return width ?? DEFAULT_WIDTH;
}

/**
 * Right-edge native-dialog sheet.
 *
 * Mirrors Modal dismissal, focus, nesting, and scroll-lock semantics while
 * preserving Drawer `width`, `title`, `footer`, and children APIs.
 *
 * This is the single drawer implementation: the V5 path uses it directly and
 * the legacy path (`@/shared/components/Drawer.js`) re-exports it. Legacy
 * callers pass `isOpen` instead of `open` and a token `width`; both APIs and
 * their defaults are resolved here so a fix lands in one place.
 */
export default function Drawer({
  open,
  isOpen,
  onClose,
  title,
  subtitle,
  width,
  footer,
  children,
  className,
  closeOnOverlay,
  closeOnEscape,
  pending,
  initialFocus,
}) {
  const legacy = isOpen !== undefined;
  return (
    <Modal
      open={open ?? isOpen ?? false}
      onClose={onClose}
      title={title}
      subtitle={subtitle}
      footer={footer}
      className={className}
      closeOnOverlay={closeOnOverlay}
      closeOnEscape={closeOnEscape}
      pending={pending}
      initialFocus={initialFocus}
      layout="drawer"
      width={resolveWidth(width, legacy)}
    >
      {children}
    </Modal>
  );
}
