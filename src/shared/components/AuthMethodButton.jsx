"use client";

/** Use the same compact row for each explicit provider sign-in choice. */
export default function AuthMethodButton({ icon, title, description, hidden, onClick }) {
  return (
    <button
      type="button"
      hidden={hidden}
      onClick={onClick}
      className="flex min-h-11 w-full items-center gap-3 rounded-dd px-2 py-2 text-start text-[13px] text-dd-text outline-none transition-colors hover:bg-dd-surface-2 focus-visible:shadow-dd-focus [&[hidden]]:hidden"
    >
      <span aria-hidden="true" className="material-symbols-outlined shrink-0 text-[19px] leading-none text-dd-accent">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{title}</span>
        <span className="block text-xs text-dd-muted">{description}</span>
      </span>
      <span aria-hidden="true" className="material-symbols-outlined shrink-0 text-[18px] leading-none text-dd-muted">chevron_right</span>
    </button>
  );
}
