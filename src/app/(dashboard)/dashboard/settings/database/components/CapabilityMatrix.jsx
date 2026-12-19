"use client";

import Disclosure from "@/shared/ui/components/Disclosure.jsx";

/** Read-only comparison of operator choices and actual cluster capabilities. */
export function CapabilityMatrix({ features, effective }) {
  const ids = Object.keys(features || {});
  const active = ids.filter((id) => effective?.[id]?.enabled).length;
  return (
    <Disclosure
      icon="tune"
      title="Feature matrix"
      summary={ids.length ? `${active} of ${ids.length} active` : "No features configured"}
      className="rounded-dd border border-dd-border bg-dd-surface px-3"
    >
      <p className="text-[13px] text-dd-muted">
        Features need both operator approval and a compatible PostgreSQL version.
      </p>
      {ids.length > 0 && (
      <div className="overflow-x-auto">
        <table className="w-full text-[13px]" aria-label="Per-feature capability matrix">
          <thead>
            <tr className="text-left text-dd-muted">
              <th className="px-2 py-2 font-medium">Feature</th>
              <th className="px-2 py-2 font-medium">Operator</th>
              <th className="px-2 py-2 font-medium">Requires</th>
              <th className="px-2 py-2 font-medium">Effective</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-dd-border-subtle">
            {ids.map((id) => {
              const def = features[id] || {};
              const eff = effective?.[id] || {};
              const enabled = eff.enabled;
              return (
                <tr key={id}>
                  <td className="px-2 py-2 font-mono text-dd-text">{id}</td>
                  <td className="px-2 py-2">{def.enabled ? "on" : "off"}</td>
                  <td className="px-2 py-2 font-mono text-dd-muted">{def.requires || "-"}</td>
                  <td className="px-2 py-2">
                    <span
                      className={
                        enabled
                          ? "inline-flex items-center gap-1 rounded-full bg-dd-success/10 px-2 py-0.5 text-dd-success"
                          : "inline-flex items-center gap-1 rounded-full bg-dd-muted/10 px-2 py-0.5 text-dd-muted"
                      }
                    >
                      <span className="material-symbols-outlined text-[14px]">
                        {enabled ? "check_circle" : "remove"}
                      </span>
                      {enabled ? "active" : "off"}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      )}
    </Disclosure>
  );
}
