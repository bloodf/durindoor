import Link from "next/link";

export const REPO = "https://github.com/bloodf/durindoor";
export const DOCS = "https://durindoor.vercel.app/docs";
export const LINK = "inline-flex min-h-11 items-center gap-1 rounded-dd text-[13px] font-medium text-dd-muted hover:text-dd-text focus-visible:shadow-dd-focus";

export function Brand({ className = "size-8" }) {
  return (
    <span
      aria-hidden="true"
      className={`shrink-0 bg-contain bg-no-repeat ${className}`}
      style={{ backgroundImage: `url("${process.env.NEXT_PUBLIC_BASE_PATH || ""}/favicon.svg")` }}
    />
  );
}

export function DashboardLink() {
  return (
    <Link href="/dashboard" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-dd bg-dd-accent px-3 text-[13px] font-semibold text-dd-on-accent hover:opacity-90 focus-visible:shadow-dd-focus">
      Open dashboard
      <span aria-hidden="true" className="material-symbols-outlined text-[16px] rtl:rotate-180">arrow_forward</span>
    </Link>
  );
}
