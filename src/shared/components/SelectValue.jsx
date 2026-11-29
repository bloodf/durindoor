"use client";

/**
 * Shared trigger content; wrappers retain IDs, events, classes and API semantics.
 *
 * `iconFallback` preserves the legacy adapter's `selected.icon && ...` rendering:
 * a falsy `0` icon rendered the literal `0` there, while the DS adapter's
 * conditional rendered nothing. The legacy adapter passes its own icon through
 * as the fallback, so both lanes keep their original output.
 */
export default function SelectValue({ selected, placeholder, iconFallback = null }) {
  return (
    <>{selected ? (
          <span className="flex min-w-0 items-center gap-2">
            {selected.icon ? <span aria-hidden="true" className="material-symbols-outlined text-[18px] leading-none text-dd-muted">{selected.icon}</span> : iconFallback}
            <span className="truncate">{selected.label}</span>
          </span>
        ) : <span className="truncate text-dd-subtle">{placeholder}</span>}</>
  );
}
