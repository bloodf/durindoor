"use client";

/**
 * Keep secondary controls and explanations close to their task. Native details
 * preserves unsaved input, and an invalid field must be visible for correction.
 * Keep failures, destructive warnings and the primary action outside the fold.
 */
export default function Disclosure({ title, summary, icon, defaultOpen = false, className = "", children, ...props }) {
  return (
    <details
      {...props}
      open={defaultOpen}
      onInvalidCapture={(event) => { event.currentTarget.open = true; }}
      className={`group/disclosure min-w-0 text-[13px] text-dd-text ${className}`}
    >
      <summary className="flex min-h-11 min-w-0 cursor-pointer list-none items-center gap-2 rounded-dd py-1.5 outline-none transition-colors hover:text-dd-accent focus-visible:shadow-dd-focus [&::-webkit-details-marker]:hidden">
        {icon && <span aria-hidden="true" className="material-symbols-outlined shrink-0 text-[17px] text-dd-muted">{icon}</span>}
        <span className="min-w-0 font-medium [overflow-wrap:anywhere]">{title}</span>
        {summary != null && <span className="ms-auto min-w-0 text-end text-xs text-dd-muted [overflow-wrap:anywhere]">{summary}</span>}
        <span aria-hidden="true" className={`material-symbols-outlined shrink-0 text-[18px] text-dd-muted transition-transform group-open/disclosure:rotate-180 motion-reduce:transition-none ${summary == null ? "ms-auto" : ""}`}>expand_more</span>
      </summary>
      <div className="min-w-0 pb-2 pt-1">{children}</div>
    </details>
  );
}
