import Link from "next/link";

const FEATURES = [
  ["link", "Providers", "Connect accounts, API keys or local models.", "providers"],
  ["key", "API keys", "Create and revoke client access keys.", "keys"],
  ["terminal", "CLI tools", "Configure clients to use your gateway.", "cli-tools"],
  ["alt_route", "Combos", "Set a fallback order for models.", "combos"],
  ["monitoring", "Usage", "Review token counts and estimated costs.", "usage"],
  ["dashboard", "Monitoring", "Inspect requests and provider errors.", "monitoring"],
];

export default function Features() {
  return (
    <section className="scroll-mt-16 py-6" id="features">
      <h2 className="mb-3 text-lg font-semibold">Dashboard features</h2>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {FEATURES.map(([icon, title, description, path]) => (
          <Link key={path} href={`/dashboard/${path}`} prefetch={false}
            className="flex gap-3 rounded-dd border border-dd-border bg-dd-surface p-3 hover:bg-dd-surface-2 focus-visible:shadow-dd-focus">
            <span aria-hidden="true" className="material-symbols-outlined text-[20px] text-dd-accent">{icon}</span>
            <div>
              <h3 className="text-sm font-semibold">{title}</h3>
              <p className="mt-1 text-[13px] leading-5 text-dd-muted">{description}</p>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}
