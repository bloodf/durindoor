"use client";

import { useEffect, useState } from "react";
import PropTypes from "prop-types";
import { Card, CardContent, CardHeader } from "@/shared/ui/components/Card.jsx";
import { Badge } from "@/shared/ui/components/Badge.jsx";
import Disclosure from "@/shared/ui/components/Disclosure.jsx";
import { formatNumber, formatUsd, hasWindowLimit, meterBarClass } from "@/app/(dashboard)/dashboard/endpoint/components/ApiKeyLimits";
import { KEY_USAGE_POLL_MS } from "@/app/(dashboard)/dashboard/endpoint/endpointConstants";
import Button from "@/shared/ui/components/Button.jsx";
import { createVisiblePoller } from "@/shared/utils/visiblePoller.js";
import { isBoolean, isRecord, isString } from "@/shared/utils/typeChecks.js";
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

const isText = (value) => isString(value) && value.trim().length > 0;

function configuredLimits(usage) {
  if (!isRecord(usage) || (usage.limits !== undefined && !Array.isArray(usage.limits))) {
    throw new Error("Invalid key usage");
  }
  const rows = [];
  const fields = new Set();
  function add(item, field, label) {
    if (!isRecord(item) || !isText(field) || !isText(label) || fields.has(field) ||
        !Number.isFinite(item.used) || item.used < 0 ||
        (item.money !== undefined && !isBoolean(item.money)) ||
        (item.resetAt != null && (!isText(item.resetAt) || !Number.isFinite(Date.parse(item.resetAt))))) {
      throw new Error("Invalid limit row");
    }
    fields.add(field);
    if (item.limit === null || item.limit === 0) return;
    if (!hasWindowLimit(item.limit)) throw new Error("Invalid limit");
    rows.push({ ...item, field, label });
  }
  if (usage.rpm != null) add(usage.rpm, "rpmLimit", "Requests / minute");
  if (usage.tpm != null) add(usage.tpm, "tpmLimit", "Tokens / minute");
  for (const item of usage.limits ?? []) add(item, item?.field, item?.label);
  return rows;
}

// Validate the pair before replacing the snapshot. Missing collections still mean empty.
function limitsSnapshot(keysBody, usageBody) {
  if (!isRecord(keysBody) || !isRecord(usageBody)) throw new Error("Invalid limits response");
  const { keys = [] } = keysBody;
  const { usage = {} } = usageBody;
  if (!Array.isArray(keys) || !isRecord(usage)) throw new Error("Invalid limits collections");
  const ids = new Set();
  return keys.map((key) => {
    if (!isRecord(key) || !isText(key.id) || !isText(key.name) || ids.has(key.id)) {
      throw new Error("Invalid API key");
    }
    ids.add(key.id);
    return { key, rows: Object.hasOwn(usage, key.id) ? configuredLimits(usage[key.id]) : [] };
  }).sort((a, b) => (b.rows.length > 0) - (a.rows.length > 0));
}

// A narrow panel can occur even on desktop. Reflow the same cells and keep the
// header for screen readers so the inline labels don't repeat in cell names.
const cellClass = "px-4 py-2.5 @max-2xl:flex @max-2xl:items-center @max-2xl:justify-between @max-2xl:gap-2 @max-2xl:p-0";
const labelClass = "hidden @max-2xl:inline font-sans text-xs font-normal text-dd-muted";

function LimitRow({ row }) {
  const format = row.money ? formatUsd : formatNumber;
  const ratio = row.used / row.limit;
  const exhausted = row.used >= row.limit;
  const percent = Math.min(Math.round(ratio * 100), 999);
  return (
    <tr className="border-t border-dd-border-subtle @max-2xl:grid @max-2xl:grid-cols-1 @max-2xl:gap-1 @max-2xl:p-2 @max-2xl:text-xs">
      <td className={cellClass}>
        <span aria-hidden="true" className={labelClass}>Limit</span>
        <span className="@max-2xl:text-right @max-2xl:font-medium [overflow-wrap:anywhere]">{row.label}</span>
      </td>
      <td className={`${cellClass} text-right font-mono @2xl:whitespace-nowrap`}>
        <span aria-hidden="true" className={labelClass}>Used</span>
        <span className="[overflow-wrap:anywhere]">
          {format(row.used, row.limit)} <span className="text-dd-muted">/ {format(row.limit, row.limit)}</span>
        </span>
      </td>
      <td className={`${cellClass} text-right font-mono @2xl:whitespace-nowrap ${exhausted ? "font-semibold text-dd-danger" : ""}`}>
        <span aria-hidden="true" className={labelClass}>Remaining</span>
        <span className="[overflow-wrap:anywhere]">{exhausted ? "Exhausted" : format(Math.max(row.limit - row.used, 0))}</span>
      </td>
      <td className={`${cellClass} @2xl:min-w-[140px]`}>
        <span aria-hidden="true" className={labelClass}>Usage</span>
        <div className="flex flex-1 items-center gap-2">
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-dd-surface-2">
            <div className={`h-full rounded-full ${meterBarClass(ratio)}`} style={{ width: `${Math.min(ratio, 1) * 100}%` }} />
          </div>
          <span className="w-10 text-right text-xs text-dd-muted">{!exhausted && percent === 100 ? "<100%" : `${percent}%`}</span>
        </div>
      </td>
      <td className={`${cellClass} text-right text-dd-muted @2xl:whitespace-nowrap`}>
        <span aria-hidden="true" className={labelClass}>Resets</span>
        <span>{formatReset(row.resetAt)}</span>
      </td>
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
const readLimits = (url, signal) => api.get(url, { ...READ_OPTIONS, signal }).then(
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
export default function ApiKeyLimitsCard({ revision = 0, compact = false }) {
  const [withRows, setWithRows] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);

  useEffect(() => {
    let active;
    const load = async () => {
      const controller = new AbortController();
      active = controller;
      const { signal } = controller;
      try {
        const [keys, usage] = await Promise.all([
          readLimits("/api/keys", signal),
          readLimits("/api/keys/usage", signal),
        ]);
        if (signal.aborted) return;
        if (keys.error || usage.error) throw new Error("Unable to load API key limits");
        setWithRows(limitsSnapshot(keys.body, usage.body));
        setLoadError(false);
      } catch {
        if (signal.aborted) return;
        controller.abort(); // A transport failure can leave the sibling read pending.
        setLoadError(true);
      } finally {
        active = null;
      }
      setIsLoading(false);
    };
    const poller = createVisiblePoller({ callback: load, intervalMs: KEY_USAGE_POLL_MS, jitter: 0 });
    // Start the timer after the initial pair settles so even a slow first read runs alone.
    let disposed = false;
    if (document.hidden) poller.start();
    else void load().then(() => { if (!disposed) poller.start(); });
    return () => {
      disposed = true;
      poller.stop();
      active?.abort();
    };
  }, [retryNonce, revision]);

  if (!withRows?.length) {
    if (isLoading) return <Card padding={false}><CardContent role="status" className="text-sm text-dd-muted">Loading API key limits…</CardContent></Card>;
    if (!loadError) return null;
    return <Card padding={false}><CardContent className="flex items-center justify-between gap-3"><p role="alert" className="text-sm text-dd-danger">Unable to load API key limits.</p><Button variant="secondary" size="sm" onClick={() => setRetryNonce((value) => value + 1)}>Retry limits</Button></CardContent></Card>;
  }

  const configured = withRows.filter(({ rows }) => rows.length > 0).length;
  const exhausted = withRows.filter(({ rows }) => rows.some((row) => row.used >= row.limit)).length;
  const visibleRows = compact ? withRows.filter(({ rows }) => rows.length > 0) : withRows;
  const content = (
    <div className="flex min-w-0 flex-col gap-3">
      {visibleRows.map(({ key, rows }) => (
        <div key={key.id} className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 pb-1.5">
            <span className="min-w-0 text-[13px] font-medium text-dd-text [overflow-wrap:anywhere]">{key.name}</span>
            {key.isActive === false ? <Badge tone="warning" size="sm">Paused</Badge> : null}
            {rows.some((r) => r.used >= r.limit) ? <Badge tone="danger" size="sm">Limit reached</Badge> : null}
          </div>
          {rows.length === 0 ? (
            <p className="text-xs text-dd-muted">No limits set. Edit them on the Keys page.</p>
          ) : (
            <div tabIndex={0} role="region" aria-label={`API key limits for ${key.name || key.id}`} className="@container min-h-11 min-w-0 overflow-x-auto rounded-dd border border-dd-border outline-none focus-visible:shadow-dd-focus">
              <table className="w-full text-[13px] @max-2xl:block">
                <thead className="@max-2xl:sr-only bg-dd-surface-2 text-xs uppercase text-dd-muted">
                  <tr>
                    <th className="px-4 py-2 text-left font-semibold">Limit</th>
                    <th className="px-4 py-2 text-right font-semibold">Used</th>
                    <th className="px-4 py-2 text-right font-semibold">Remaining</th>
                    <th className="px-4 py-2 text-left font-semibold">Usage</th>
                    <th className="px-4 py-2 text-right font-semibold">Resets</th>
                  </tr>
                </thead>
                <tbody className="@max-2xl:block">
                  {rows.map((row) => <LimitRow key={row.field} row={row} />)}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ))}
      {compact && configured < withRows.length && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-dd-muted">
          <p>No limits set</p>
          {withRows.filter(({ rows }) => !rows.length).map(({ key }) => (
            <span key={key.id} className="break-all text-dd-text">{key.name}</span>
          ))}
        </div>
      )}
    </div>
  );

  return (
    <Card padding={false}>
      {!compact && (
        <CardHeader icon="speed" title="API key limits" subtitle="Daily limits reset at the server's midnight, monthly ones on the 1st." />
      )}
      <CardContent className="flex min-w-0 flex-col gap-3">
        {loadError ? <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-dd border border-dd-danger/30 p-3 text-sm text-dd-danger"><span>Unable to refresh API key limits. Showing the last loaded data.</span><Button variant="secondary" size="sm" onClick={() => setRetryNonce((value) => value + 1)}>Retry limits</Button></div> : null}
        {compact ? (
          <Disclosure
            title="API key limits"
            icon="speed"
            summary={<>{configured} of {withRows.length} configured{exhausted > 0 && <span className="text-dd-danger"> · {exhausted} reached</span>}</>}
          >
            {content}
          </Disclosure>
        ) : content}
      </CardContent>
    </Card>
  );
}

ApiKeyLimitsCard.propTypes = {
  compact: PropTypes.bool,
  // Optional: callers that do not own a key list (the usage page, Storybook)
  // render the card without it and keep the poll-only refresh.
  revision: PropTypes.number,
};
