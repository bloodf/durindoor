"use client";

import PropTypes from "prop-types";
import Tooltip from "@/shared/ui/components/Tooltip.jsx";
import { formatCompactToken, formatUsageCost } from "@/shared/utils/formatCompact";
import { formatDurationMs, formatTps } from "@/shared/utils/usageFormat";

const fmt = (n) => new Intl.NumberFormat().format(n || 0);
const compactToken = (n) => formatCompactToken(n || 0);

/**
 * Say which requests the speed figure describes. Rows recorded before timing
 * existed carry no duration, so the rate covers a subset of the period and the
 * card should not imply otherwise.
 */
function speedHint(stats) {
  const timed = stats.timedRequests || 0;
  if (!timed) return "No timed requests in this period";
  const parts = [`${formatDurationMs(stats.avgDurationMs)} per request`];
  if (stats.avgTtftMs) parts.push(`${formatDurationMs(stats.avgTtftMs)} to first token`);
  parts.push(`${fmt(timed)} timed request${timed === 1 ? "" : "s"}`);
  return parts.join(" | ");
}

function costHint(unknownCostRequests) {
  const unknown = Number(unknownCostRequests) || 0;
  if (unknown <= 0) return "Estimated, not actual billing";
  return `Estimated, not actual billing. Excludes ${fmt(unknown)} request${unknown === 1 ? "" : "s"} with unknown cost`;
}

function Metric({ label, value, hint, warning }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 bg-dd-surface px-3 py-3 @min-[60rem]/metrics:px-4">
      <dt className="flex min-h-5 items-center gap-1 text-xs font-medium text-dd-muted">
        <span>{label}</span>
        {hint ? (
          <Tooltip content={hint}>
            <button type="button" aria-label={`About ${label}`}
              className={`grid size-5 place-items-center rounded hover:bg-dd-surface-2 ${warning ? "text-dd-warning" : "text-dd-subtle"}`}>
              <span aria-hidden="true" className="material-symbols-outlined text-[16px]">{warning ? "warning" : "info"}</span>
            </button>
          </Tooltip>
        ) : null}
      </dt>
      <dd className="dd-tnum break-words text-xl font-semibold leading-tight tracking-tight text-dd-text">
        <span>{value}</span>
      </dd>
    </div>
  );
}

function tokenCount(value) {
  const { display, title } = compactToken(value);
  return <span role="img" title={title} aria-label={title}>{display}</span>;
}

/** One responsive strip keeps all six totals in view, including narrow saved layouts. */
export default function OverviewCards({ stats }) {
  const cost = formatUsageCost(stats.totalCost);
  return (
    <div className="@container/metrics min-w-0">
      <dl data-usage-overview className="grid min-w-0 grid-cols-2 gap-px overflow-hidden rounded-dd-lg border border-dd-border bg-dd-border-subtle @min-[28rem]/metrics:grid-cols-3 @min-[53rem]/metrics:grid-cols-6">
        <Metric label="Total requests" value={fmt(stats.totalRequests)} />
        <Metric label="Input tokens" value={tokenCount(stats.totalPromptTokens)} />
        <Metric label="Cached tokens" value={tokenCount(stats.totalCachedTokens)} />
        <Metric label="Output tokens" value={tokenCount(stats.totalCompletionTokens)} />
        <Metric label="Est. cost" value={/^[<>]/.test(cost) ? cost : `~${cost}`} hint={costHint(stats.unknownCostRequests)} warning={stats.unknownCostRequests > 0} />
        <Metric label="Output speed" value={<>{formatTps(stats.avgTps)} <small className="text-xs font-medium tracking-normal text-dd-muted">tok/s</small></>} hint={speedHint(stats)} />
      </dl>
    </div>
  );
}

OverviewCards.propTypes = {
  stats: PropTypes.object.isRequired,
};
