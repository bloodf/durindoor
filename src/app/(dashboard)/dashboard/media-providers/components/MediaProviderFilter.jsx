import Input from "@/shared/ui/components/Input.jsx";

/** Match only public catalog fields locally. Keep each group's catalog order stable. */
export function matchProviders(providers, connections, query) {
  const connected = new Set(connections.filter((row) => row.isActive !== false).map((row) => row.provider));
  const term = query.trim().toLowerCase();
  return providers
    .filter(({ name, id, prefix }) => !term || [name, id, prefix].some((value) => value?.toLowerCase().includes(term)))
    .sort((a, b) => Number(connected.has(b.id)) - Number(connected.has(a.id)));
}

export default function MediaProviderFilter({ query, onChange, children }) {
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <div className="min-w-0 max-w-sm flex-1 basis-52">
        <Input type="search" aria-label="Filter providers" placeholder="Find a provider" value={query} onChange={(event) => onChange(event.target.value)} />
      </div>
      {children}
    </div>
  );
}
