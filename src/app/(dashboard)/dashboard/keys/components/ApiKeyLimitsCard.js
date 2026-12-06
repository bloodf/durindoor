"use client";

import { useEffect, useState } from "react";
import PropTypes from "prop-types";
import { Card, CardContent, CardHeader } from "@/shared/ui/components/Card.jsx";
import { Badge } from "@/shared/ui/components/Badge.jsx";
import { formatNumber, formatUsd, meterBarClass } from "@/app/(dashboard)/dashboard/endpoint/components/ApiKeyLimits";
import { KEY_USAGE_POLL_MS } from "@/app/(dashboard)/dashboard/endpoint/endpointConstants";
import { useUiV5 } from "@/shared/ui/v5/production/uiVersion.js";
import Button from "@/shared/ui/components/Button.jsx";
import api from "@/shared/utils/api.js";

function formatReset(resetAt) {
  if (!resetAt) return "Rolling 60s";
  const ms = new Date(resetAt).getTime() - Date.now();
  if (ms <= 0) return "Now";
  const hours = Math.floor(ms / 3600000);
  const minutes = Math.floor((ms % 3600000) / 60000);
  if (hours >= 48) return new Date(resetAt).toLocaleDateString();
  return hours > 0 ? `in ${hours}h ${minutes}m` : `in ${minutes}m`;
}

// Only the limits that are set, per-minute windows first.
function configuredLimits(usage) {
  const rows = [];
  if (usage.rpm?.limit != null) {
    rows.push({ field: "rpmLimit", label: "Requests / minute", used: usage.rpm.used, limit: usage.rpm.limit, money: false, resetAt: null });
  }
  if (usage.tpm?.limit != null) {
    rows.push({ field: "tpmLimit", label: "Tokens / minute", used: usage.tpm.used, limit: usage.tpm.limit, money: false, resetAt: null });
  }
  for (const l of usage.limits || []) if (l.limit != null) rows.push(l);
  return rows;
}

function LimitRow({ row }) {
  const format = row.money ? formatUsd : formatNumber;
  const ratio = row.used / row.limit;
  const exhausted = row.used >= row.limit;
  return (
    <tr className="border-t border-dd-border-subtle">
      <td className="px-4 py-2.5">{row.label}</td>
      <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono">
        {format(row.used)} <span className="text-dd-muted">/ {format(row.limit)}</span>
      </td>
      <td className={`whitespace-nowrap px-4 py-2.5 text-right font-mono ${exhausted ? "font-semibold text-dd-danger" : ""}`}>
        {exhausted ? "Exhausted" : format(Math.max(row.limit - row.used, 0))}
      </td>
      <td className="min-w-[140px] px-4 py-2.5">
        <div className="flex items-center gap-2">
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-dd-surface-2">
            <div className={`h-full rounded-full ${meterBarClass(ratio)}`} style={{ width: `${Math.min(ratio, 1) * 100}%` }} />
          </div>
          <span className="w-10 text-right text-xs text-dd-muted">{Math.min(Math.round(ratio * 100), 999)}%</span>
        </div>
      </td>
      <td className="whitespace-nowrap px-4 py-2.5 text-right text-dd-muted">{formatReset(row.resetAt)}</td>
    </tr>
  );
}

LimitRow.propTypes = { row: PropTypes.object.isRequired };

// A bare same-origin GET. Successful bodies (204/205 too) must be JSON; error bodies are never read.
const READ_OPTIONS = { cache: "no-store", defaultHeaders: false, strictSuccessJson: true, parseEmptyJson: true, skipErrorBody: true };

/**
 * One of the card's two paired reads. A transport failure rejects at once. An HTTP
 * status or an unreadable body resolves as `error`, so it cannot end the refresh
 * while the other read is still waiting for its response. The shared client reads
 * each body as its response arrives.
 */
const readLimits = (url) => api.get(url, READ_OPTIONS).then(
  (body) => ({ body }),
  (error) => {
    if (error.status === undefined && error.name !== "SyntaxError") throw error;
    return { error };
  },
);

/**
 * Keys-page card: each key's configured limits, used and remaining.
 *
 * `revision` is an optional re-read signal from the page that owns the key
 * list. The card keeps its own key list and otherwise only refreshes on its
 * own poll, so a key revoked on the page stayed listed here until that poll
 * fired. Bumping `revision` re-runs the same paired read immediately; the card
 * still renders whatever the backend returns, so a revoke the server did not
 * apply keeps showing the key.
 */
export default function ApiKeyLimitsCard({ revision = 0 }) {
  const [keys, setKeys] = useState(null);
  const [usage, setUsage] = useState({});
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);
  const uiV5 = useUiV5();

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const reads = await Promise.all([readLimits("/api/keys"), readLimits("/api/keys/usage")]);
        // An unreadable body fails the whole refresh; an HTTP status only drops its own read.
        for (const { error } of reads) if (error && error.status === undefined) throw error;
        const [keysRead, usageRead] = reads;
        // A JSON null body throws here instead of becoming an empty result.
        const keysData = keysRead.error ? null : keysRead.body.keys || [];
        const usageData = usageRead.error ? null : usageRead.body.usage || {};
        if (uiV5 && (keysRead.error || usageRead.error)) throw new Error("Unable to load API key limits");
        if (cancelled) return;
        if (keysData) setKeys(keysData);
        if (usageData) setUsage(usageData);
        if (uiV5) setLoadError(false);
      } catch { if (uiV5 && !cancelled) setLoadError(true); /* keep the last data; the card is best-effort */ }
      finally { if (!cancelled) setIsLoading(false); }
    };
    load();
    const timer = setInterval(load, KEY_USAGE_POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [retryNonce, uiV5, revision]);

  if (!keys || keys.length === 0) {
    if (uiV5 && isLoading) return <Card padding={false}><CardContent role="status" className="text-sm text-dd-muted">Loading API key limits…</CardContent></Card>;
    if (!uiV5 || !loadError) return null;
    return <Card padding={false}><CardContent className="flex items-center justify-between gap-3"><p role="alert" className="text-sm text-dd-danger">Unable to load API key limits.</p><Button variant="secondary" size="sm" onClick={() => setRetryNonce((value) => value + 1)}>Retry limits</Button></CardContent></Card>;
  }

  const withRows = keys
    .map((key) => ({ key, rows: usage[key.id] ? configuredLimits(usage[key.id]) : [] }))
    .sort((a, b) => (b.rows.length > 0) - (a.rows.length > 0));

  return (
    <Card padding={false} className="flex min-w-0 flex-col gap-0">
      <CardHeader
        icon="speed"
        title="API key limits"
        subtitle="Current usage against each key's limits. Daily limits reset at the server's midnight, monthly ones on the 1st."
      />
      <CardContent className="flex flex-col gap-4">
        {uiV5 && loadError ? <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-dd border border-dd-danger/30 p-3 text-sm text-dd-danger"><span>Unable to refresh API key limits. Showing the last loaded data.</span><Button variant="secondary" size="sm" onClick={() => setRetryNonce((value) => value + 1)}>Retry limits</Button></div> : null}
        {withRows.map(({ key, rows }) => (
          <div key={key.id} className="min-w-0">
            <div className="flex items-center gap-2 pb-1.5">
              <span className="text-[13px] font-medium text-dd-text">{key.name}</span>
              {key.isActive === false ? <Badge tone="warning" size="sm">Paused</Badge> : null}
              {rows.some((r) => r.used >= r.limit) ? <Badge tone="danger" size="sm">Limit reached</Badge> : null}
            </div>
            {rows.length === 0 ? (
              <p className="text-xs text-dd-muted">No limits set. Edit them on the Keys page.</p>
            ) : (
              <div tabIndex={0} role="region" aria-label={`API key limits for ${key.name || key.id}`} className="min-h-11 min-w-0 overflow-x-auto rounded-dd border border-dd-border outline-none focus-visible:shadow-dd-focus">
                <table className="w-full text-[13px]">
                  <thead className="bg-dd-surface-2 text-xs uppercase text-dd-muted">
                    <tr>
                      <th className="px-4 py-2 text-left font-semibold">Limit</th>
                      <th className="px-4 py-2 text-right font-semibold">Used</th>
                      <th className="px-4 py-2 text-right font-semibold">Remaining</th>
                      <th className="px-4 py-2 text-left font-semibold">Usage</th>
                      <th className="px-4 py-2 text-right font-semibold">Resets</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => <LimitRow key={row.field} row={row} />)}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

ApiKeyLimitsCard.propTypes = {
  // Optional: callers that do not own a key list (the usage page, Storybook)
  // render the card without it and keep the poll-only refresh.
  revision: PropTypes.number,
};
