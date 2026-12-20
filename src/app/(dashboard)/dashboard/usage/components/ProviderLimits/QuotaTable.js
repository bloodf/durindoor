"use client";

import { useMemo, useState } from "react";
import DataTable from "@/shared/ui/components/DataTable.jsx";
import Pagination from "@/shared/ui/components/Pagination.jsx";
import IconButton from "@/shared/ui/components/IconButton.jsx";
import { formatResetTime, getRemainingPercentage, quotaStatusLevel } from "./utils";
import { MERGE_MODE } from "./grouping";
import { isFunction } from "../../../../../../shared/utils/typeChecks.js";

const PAGE_SIZE = 10;

const TONES = {
  healthy: { text: "text-dd-success", bar: "bg-dd-success", surface: "bg-dd-surface-2" },
  warning: { text: "text-dd-warning", bar: "bg-dd-warning", surface: "bg-dd-surface-2" },
  danger: { text: "text-dd-danger", bar: "bg-dd-danger", surface: "bg-dd-surface-2" },
  credit: { text: "text-dd-info", bar: "bg-dd-info", surface: "bg-dd-surface-2" },
};

// Thresholds live in ./utils (quotaStatusLevel); this file only maps level -> tone.
const TONE_BY_LEVEL = { green: TONES.healthy, yellow: TONES.warning, red: TONES.danger };

function toneFor(remaining) {
  return TONE_BY_LEVEL[quotaStatusLevel(remaining)];
}

function formatResetTimeDisplay(resetTime) {
  if (!resetTime) return null;
  try {
    const resetDate = new Date(resetTime);
    const now = new Date();
    const isToday = resetDate.toDateString() === now.toDateString();
    const isTomorrow = resetDate.toDateString() === new Date(now.getTime() + 86400000).toDateString();
    const timeStr = resetDate.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", hour12: true });
    if (isToday) return `Today, ${timeStr}`;
    if (isTomorrow) return `Tomorrow, ${timeStr}`;
    return resetDate.toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: true });
  } catch {
    return null;
  }
}

function sortQuotas(quotas, sortMode) {
  if (sortMode === "remaining-asc") return [...quotas].sort((a, b) => a.remaining - b.remaining || a.name.localeCompare(b.name));
  if (sortMode === "remaining-desc") return [...quotas].sort((a, b) => b.remaining - a.remaining || a.name.localeCompare(b.name));
  return quotas;
}

/** Token-backed quota table: DS DataTable + Pagination, preserving sort/hide/compact contract. Renders frameless — the parent provider card is the surface, so no nested bordered panel. Merged rows (`mergeMode` from grouping.js) label their aggregation honestly instead of showing fabricated absolutes. */
export default function QuotaTable({ quotas = [], compact = false, sortMode = "default", showSortLabel = false, onHideQuota = null }) {
  const [paging, setPaging] = useState({ sortMode, pageSize: PAGE_SIZE, page: 1 });

  const normalizedQuotas = useMemo(
    () => quotas.map((quota, index) => ({ ...quota, index, remaining: quota.notReported ? null : getRemainingPercentage(quota) })),
    [quotas],
  );
  const sortedQuotas = useMemo(() => sortQuotas(normalizedQuotas, sortMode), [normalizedQuotas, sortMode]);
  const totalPages = Math.max(1, Math.ceil(sortedQuotas.length / PAGE_SIZE));

  // Refreshes replace rows. Only a new ordering or page size restarts pagination.
  const reset = paging.sortMode !== sortMode || paging.pageSize !== PAGE_SIZE;
  const page = reset ? 1 : Math.min(paging.page, totalPages);
  // Remember a clamp so later growth cannot restore an obsolete page.
  if (reset || page !== paging.page) {
    setPaging({ sortMode, pageSize: PAGE_SIZE, page });
  }

  if (!quotas || quotas.length === 0) return null;

  const hasHideAction = isFunction(onHideQuota);
  const currentPageRows = sortedQuotas.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const density = compact ? "compact" : "comfortable";

  const columns = [
    {
      key: "name",
      label: "Quota",
      rowHeader: true,
      render: (quota) => <span title={quota.title} className={`truncate font-medium ${quota.notReported ? "text-dd-muted" : "text-dd-text"} ${compact ? "text-[11px]" : "text-[13px]"}`}>{quota.name}</span>,
    },
    {
      key: "remaining",
      label: "Remaining",
      render: (quota) => {
        if (quota.notReported) return <span className="text-dd-muted" title={quota.title}>—</span>;
        const isCreditBalance = quota.isCreditBalance === true;
        // Money already spent in a rolling window: not a balance and not a quota.
        const isSpend = quota.isSpend === true;
        const hasWindow = !isCreditBalance && !isSpend;
        const tone = hasWindow ? toneFor(quota.remaining) : TONES.credit;
        const isMerged = quota.mergeMode === MERGE_MODE.ABSOLUTE || quota.mergeMode === MERGE_MODE.PERCENTAGE;
        // A DeepSeek-style credit balance is a running total, not a used/total
        // window — no bar, no percentage, just the balance and its currency.
        const absoluteLabel = isSpend
          ? `${quota.total.toFixed(2)} ${quota.currency || "USD"} spent · ${(Number(quota.requestCount) || 0).toLocaleString()} req`
          : isCreditBalance
          ? `Credit: ${quota.total.toFixed(2)} ${quota.currency || ""}`.trim()
          : quota.mergeMode === MERGE_MODE.PERCENTAGE
          ? `min across ${quota.accountCount} accounts`
          : `${quota.used.toLocaleString()} / ${quota.total > 0 ? quota.total.toLocaleString() : "∞"}${quota.unit ? ` ${quota.unit}` : ""}`;
        return (
          <div className="flex flex-col gap-1">
            {hasWindow ? (
              <div className={`${compact ? "h-1" : "h-1.5"} overflow-hidden rounded-dd ${tone.surface}`} role="meter" aria-label={`${quota.name} remaining`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.max(0, Math.min(Number(quota.remaining) || 0, 100))}>
                <div className={`h-full rounded-dd ${tone.bar} transition-[width] motion-reduce:transition-none`} style={{ width: `${Math.min(quota.remaining, 100)}%` }} />
              </div>
            ) : null}
            <div className={`flex items-center justify-between ${compact ? "text-[10px]" : "text-xs"} text-dd-muted`}>
              <span className="dd-tnum">{absoluteLabel}</span>
              <span className={`dd-tnum font-medium ${tone.text}`}>{hasWindow ? `${quota.remaining}%` : ""}</span>
            </div>
            {isMerged ? <span className={`${compact ? "text-[10px]" : "text-xs"} italic text-dd-subtle`}>merged across {quota.accountCount} account{quota.accountCount !== 1 ? "s" : ""}</span> : null}
          </div>
        );
      },
    },
    {
      key: "reset",
      label: "Reset",
      render: (quota) => {
        if (quota.notReported) return <span className={`italic text-dd-muted ${compact ? "text-[11px]" : "text-[13px]"}`} title={quota.title}>not reported</span>;
        // Qoder open-ended plans carry `neverExpires`; return "-" so the branches
        // below fall to the display text instead of an empty countdown.
        const countdown = quota.neverExpires ? "-" : formatResetTime(quota.resetAt);
        // Add-on grants have no per-bucket reset date, only a detail page.
        const seeDetails = !quota.neverExpires && !quota.resetAt && Boolean(quota.detailUrl);
        const resetDisplay = quota.neverExpires ? "Never expires" : seeDetails ? "See details" : formatResetTimeDisplay(quota.resetAt);
        const resetNode = (className) => seeDetails ? (
          <a href={quota.detailUrl} target="_blank" rel="noopener noreferrer" className={`${className} hover:underline`} title={`Open usage details: ${quota.detailUrl}`} aria-label={`Open usage details for ${quota.name}`}>
            {resetDisplay}
          </a>
        ) : resetDisplay;
        const recurring = quota.recurring !== false;
        const countdownLabel = recurring ? `in ${countdown}` : `expires in ${countdown}`;
        if (countdown === "-" && !resetDisplay) {
          return <span className={`italic text-dd-subtle ${compact ? "text-[11px]" : "text-[13px]"}`}>N/A</span>;
        }
        if (compact) {
          return <span className="truncate text-[11px] font-medium text-dd-text" title={resetDisplay || ""}>{countdown !== "-" ? countdownLabel : resetNode("text-[11px]")}</span>;
        }
        return (
          <div className="flex flex-col gap-0.5">
            {countdown !== "-" ? <span className="text-[13px] font-medium text-dd-text">{countdownLabel}</span> : null}
            {resetDisplay ? <span className="text-xs text-dd-muted">{resetNode("text-xs")}</span> : null}
          </div>
        );
      },
    },
    ...(hasHideAction
      ? [{
          key: "hide",
          label: "",
          align: "right",
          render: (quota) => quota.notReported ? null : <IconButton label={`Hide quota ${quota.name}`} icon="visibility_off" size="sm" onClick={() => onHideQuota(quota)} />,
        }]
      : []),
  ];

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2 text-[11px] text-dd-muted">
        <span>{sortedQuotas.length} quota{sortedQuotas.length !== 1 ? "s" : ""}</span>
        {showSortLabel ? <span className="rounded-dd border border-dd-border bg-dd-surface-2 px-2 py-1 text-[11px] text-dd-muted">Sorted by account remaining</span> : null}
      </div>
      <DataTable columns={columns} rows={currentPageRows} keyFn={(quota) => `${quota.name}-${quota.index}`} density={density} framed={false} caption="Provider quotas" />
      {totalPages > 1 ? (
        <Pagination
          page={page}
          pageCount={totalPages}
          total={sortedQuotas.length}
          rowsLabel={`Showing ${(page - 1) * PAGE_SIZE + 1}-${Math.min(page * PAGE_SIZE, sortedQuotas.length)} of ${sortedQuotas.length}`}
          onPage={(nextPage) => setPaging({ ...paging, page: nextPage })}
        />
      ) : null}
    </div>
  );
}
