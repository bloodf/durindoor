"use client";

import { useEffect, useState } from "react";
import PropTypes from "prop-types";
import Button from "@/shared/ui/components/Button.jsx";
import { createLatestRequestGuard } from "@/shared/utils/requestFreshness";
import api from "@/shared/utils/api";
import { isObject } from "@/shared/utils/typeChecks.js";
import { Card, CardContent, CardHeader } from "@/shared/ui/components/Card.jsx";
import { Badge } from "@/shared/ui/components/Badge.jsx";
import { formatNumber, formatUsd, meterBarClass } from "@/app/(dashboard)/dashboard/endpoint/components/ApiKeyLimits";
import { KEY_USAGE_POLL_MS } from "@/app/(dashboard)/dashboard/endpoint/endpointConstants";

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

// A bare same-origin GET: no request headers, no body, no cached reply. A 2xx
// body must parse as JSON (204/205 included); an HTTP status never reads its
// body, so a failing read keeps the card's fixed request label.
const READ_OPTIONS = { cache: "no-store", defaultHeaders: false, strictSuccessJson: true, parseEmptyJson: true, skipErrorBody: true };

/**
 * One of the card's two paired reads. A transport failure rejects at once. An
 * HTTP status or an unreadable body resolves as `error`, so both reads settle
 * before the card decides: a transport failure outranks an HTTP status, and an
 * HTTP status outranks a body that cannot be read.
 */
const readLimits = (url, signal) => api.get(url, { ...READ_OPTIONS, signal }).then(
  (body) => ({ body }),
  (error) => {
    if (error.status === undefined && error.name !== "SyntaxError") throw error;
    return { error };
  },
);

/** Review-only request feedback/retry; key-limit schemas, row calculations and polling match production. */
export default function ReviewApiKeyLimitsCard() {
  const [keys, setKeys] = useState(null);
  const [usage, setUsage] = useState({});

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);
  const [requestGuard] = useState(createLatestRequestGuard);

  useEffect(() => {
    let controller;
    const load = async () => {
      controller?.abort();
      controller = new AbortController();
      const signal = controller.signal;
      const token = requestGuard.begin();
      setLoading(true);
      setError(false);
      try {
        const reads = await Promise.all([readLimits("/api/keys", signal), readLimits("/api/keys/usage", signal)]);
        // An HTTP status ends the whole refresh under the card's fixed label; the
        // structured status and body stay reachable on the cause, so an HTTP
        // failure is never read as a transport failure.
        const httpFailure = reads.find((read) => read.error?.status !== undefined);
        if (httpFailure) throw new Error("API key limits request failed", { cause: httpFailure.error });
        // A body that cannot be parsed is not an HTTP failure and keeps its own error.
        const unreadable = reads.find((read) => read.error);
        if (unreadable) throw unreadable.error;
        const [keysData, usageData] = reads.map((read) => read.body);
        if (!Array.isArray(keysData?.keys) || !usageData?.usage || !isObject(usageData.usage) || Array.isArray(usageData.usage)) throw new Error("Invalid API key limits response");
        if (!signal.aborted && token.isCurrent()) {
          setKeys(keysData.keys);
          setUsage(usageData.usage);
        }
      } catch (cause) {
        if (cause?.name !== "AbortError" && !signal.aborted && token.isCurrent()) setError(true);
      } finally {
        if (!signal.aborted && token.isCurrent()) setLoading(false);
      }
    };
    load();
    const timer = setInterval(load, KEY_USAGE_POLL_MS);
    return () => {
      controller?.abort();
      clearInterval(timer);
    };
  }, [retryNonce, requestGuard]);

  if (keys?.length === 0 && !loading && !error) return null;

  const withRows = (keys || [])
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
        {loading ? <p role="status" className="text-dd-muted">{keys ? "Updating API key limits…" : "Loading API key limits…"}</p> : null}
        {error ? <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-dd border border-dd-danger/30 p-3 text-dd-danger"><div><p>Unable to load API key limits.</p>{keys ? <p className="text-dd-muted">Showing the last loaded key limits.</p> : null}</div><Button onClick={() => setRetryNonce((value) => value + 1)}>Retry key limits</Button></div> : null}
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
              <div tabIndex={0} role="region" aria-label="API key rate and budget limits" className="overflow-x-auto rounded-dd border border-dd-border outline-none focus-visible:shadow-dd-focus">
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
