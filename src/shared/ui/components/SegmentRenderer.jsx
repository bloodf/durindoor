/** Shared radio DOM; adapters retain navigation and selection policy. */
export default function SegmentRenderer({ icon, preserveFalsyIcon, children, ...buttonProps }) {
  const glyph = <span aria-hidden="true" className="material-symbols-outlined text-[18px] leading-none">{icon}</span>;
  return (
    <button {...buttonProps}>
      {preserveFalsyIcon ? icon && glyph : icon ? glyph : null}
      {children}
    </button>
  );
}
