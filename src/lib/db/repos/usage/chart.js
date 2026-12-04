/**
 * Usage chart series.
 *
 * Concern boundary: bucketed token/cost/throughput series for the dashboard
 * chart, read from usageHistory (today, 24h) or daily rollups (longer
 * periods). Read-only.
 *
 * Invariant: an invalid IANA time zone falls back to server-local buckets
 * through the safe diagnostic; a corrupt stored date key is skipped, never
 * fatal.
 */
import { getAdapter } from "../../driver.js";
import {
  EMPTY_ALL_TIME_CHART_DAYS, MAX_USAGE_CHART_BUCKETS, addLocalCalendarDays, getChartDayBucketCount,
  localDateFromKey, toLocalDateKey,
} from "../../../usagePeriods.js";
import { isString } from "../../../../shared/utils/typeChecks.js";
import { deriveLatencyRates } from "../../../../shared/utils/usageFormat.js";
import { logFallback } from "./safeDiagnostics.js";
import { LATENCY_SUM_SQL, latencyFromRow, loadDaysInRange } from "./aggregation.js";

function aggregateChartWindow(db, startTime, endTime, bucketMs, bucketCount) {
  const params = [];
  const cases = [];
  for (let i = 1; i < bucketCount; i++) {
    cases.push(`WHEN timestamp < ? THEN ${i - 1}`);
    params.push(new Date(startTime + i * bucketMs).toISOString());
  }
  params.push(new Date(startTime).toISOString(), new Date(endTime).toISOString());
  return db.all(`SELECT CASE ${cases.join(" ")} ELSE ${bucketCount - 1} END AS bucket,
    SUM(promptTokens) AS promptTokens, SUM(completionTokens) AS completionTokens,
    SUM(cachedTokens) AS cachedTokens, SUM(reasoningTokens) AS reasoningTokens,
    SUM(cacheCreationTokens) AS cacheCreationTokens, SUM(cost) AS cost,
    SUM(CASE WHEN cost IS NULL THEN 1 ELSE 0 END) AS unknownCostRequests,
    ${LATENCY_SUM_SQL}
    FROM usageHistory WHERE timestamp >= ? AND timestamp <= ? GROUP BY bucket`, params);
}

function isValidTimeZone(timeZone) {
  if (!timeZone || !isString(timeZone)) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch (error) {
    logFallback("time zone validation failed", error);
    return false;
  }
}

// Offset (ms) to add to a UTC instant to get the wall-clock time in `timeZone`.
function tzOffsetMs(date, timeZone) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit"
  }).
  formatToParts(date).
  reduce((acc, p) => {acc[p.type] = p.value;return acc;}, {});
  const asUTC = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  return asUTC - date.getTime();
}

// Start of "today" (00:00) expressed as a UTC epoch ms, for the given IANA timeZone.
function startOfDayInTz(now, timeZone) {
  const offset = tzOffsetMs(now, timeZone);
  const localNow = new Date(now.getTime() + offset);
  localNow.setUTCHours(0, 0, 0, 0);
  return localNow.getTime() - offset;
}

export async function getChartData(period = "7d", timeZone) {
  const db = await getAdapter();
  const nowDate = new Date();
  const now = nowDate.getTime();
  const tz = isValidTimeZone(timeZone) ? timeZone : undefined;

  if (period === "today") {
    const bucketMs = 3600000;
    let startTime;
    let bucketCount;
    if (tz) {
      startTime = startOfDayInTz(nowDate, tz);
      bucketCount = 24;
    } else {
      const startOfDay = new Date(nowDate);
      startOfDay.setHours(0, 0, 0, 0);
      const nextDay = new Date(startOfDay);
      nextDay.setDate(nextDay.getDate() + 1);
      bucketCount = Math.round((nextDay.getTime() - startOfDay.getTime()) / bucketMs);
      startTime = startOfDay.getTime();
    }
    const endTime = startTime + bucketCount * bucketMs;
    const labelFn = (ts) => new Date(ts).toLocaleTimeString("en-US", {
      hour: "2-digit", minute: "2-digit", hour12: false, timeZoneName: "short",
      ...(tz ? { timeZone: tz } : null)
    });
    const buckets = Array.from({ length: bucketCount }, (_, i) => ({
      label: labelFn(startTime + i * bucketMs), tokens: 0, cachedTokens: 0,
      reasoningTokens: 0, cacheCreationTokens: 0, cost: 0, unknownCostRequests: 0, tps: null
    }));

    const rows = aggregateChartWindow(db, startTime, Math.min(now, endTime - 1), bucketMs, bucketCount);
    for (const r of rows) {
      const bucket = buckets[Number(r.bucket)];
      bucket.tokens = Number(r.promptTokens || 0) + Number(r.completionTokens || 0);
      bucket.cachedTokens = Number(r.cachedTokens || 0);
      bucket.reasoningTokens = Number(r.reasoningTokens || 0);
      bucket.cacheCreationTokens = Number(r.cacheCreationTokens || 0);
      bucket.cost = Number(r.cost || 0);
      bucket.unknownCostRequests = Number(r.unknownCostRequests) || 0;
      bucket.tps = deriveLatencyRates(latencyFromRow(r)).avgTps;
    }
    return buckets;
  }

  if (period === "24h") {
    const bucketCount = 24;
    const bucketMs = 3600000;
    const labelFn = (ts) => new Date(ts).toLocaleTimeString("en-US", {
      hour: "2-digit", minute: "2-digit", hour12: false, ...(tz ? { timeZone: tz } : null)
    });
    const startTime = now - bucketCount * bucketMs;
    const buckets = Array.from({ length: bucketCount }, (_, i) => ({
      label: labelFn(startTime + i * bucketMs), tokens: 0, cachedTokens: 0,
      reasoningTokens: 0, cacheCreationTokens: 0, cost: 0, unknownCostRequests: 0, tps: null
    }));

    const rows = aggregateChartWindow(db, startTime, now, bucketMs, bucketCount);
    for (const r of rows) {
      const bucket = buckets[Number(r.bucket)];
      bucket.tokens = Number(r.promptTokens || 0) + Number(r.completionTokens || 0);
      bucket.cachedTokens = Number(r.cachedTokens || 0);
      bucket.reasoningTokens = Number(r.reasoningTokens || 0);
      bucket.cacheCreationTokens = Number(r.cacheCreationTokens || 0);
      bucket.cost = Number(r.cost || 0);
      bucket.unknownCostRequests = Number(r.unknownCostRequests) || 0;
      bucket.tps = deriveLatencyRates(latencyFromRow(r)).avgTps;
    }
    return buckets;
  }

  const fixedDays = getChartDayBucketCount(period);
  // Historical charts need only each day’s total row.
  const dayRows = [];
  for (const row of loadDaysInRange(db, fixedDays, nowDate, true)) {
    try { localDateFromKey(row.dateKey); } catch (error) { logFallback("chart date validation failed", error); continue; }
    const { day } = row;
    dayRows.push({ dateKey: row.dateKey, day: {
      promptTokens: day.promptTokens, completionTokens: day.completionTokens,
      cachedTokens: day.cachedTokens, reasoningTokens: day.reasoningTokens,
      cacheCreationTokens: day.cacheCreationTokens, cost: day.cost,
      unknownCostRequests: day.unknownCostRequests,
      latencyMs: day.latencyMs, ttftMs: day.ttftMs,
      latencySamples: day.latencySamples, ttftSamples: day.ttftSamples,
      timedCompletionTokens: day.timedCompletionTokens,
    } });
  }
  const todayKey = toLocalDateKey(nowDate);
  let firstDate;
  if (fixedDays != null) {
    firstDate = addLocalCalendarDays(nowDate, -fixedDays + 1);
  } else if (dayRows.length > 0) {
    firstDate = localDateFromKey(dayRows[0].dateKey);
  } else {
    firstDate = addLocalCalendarDays(nowDate, -EMPTY_ALL_TIME_CHART_DAYS + 1);
  }
  firstDate.setHours(0, 0, 0, 0);

  const firstOrdinal = Date.UTC(firstDate.getFullYear(), firstDate.getMonth(), firstDate.getDate()) / 86400000;
  const todayOrdinal = Date.UTC(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate()) / 86400000;
  const totalDays = Math.max(1, todayOrdinal - firstOrdinal + 1);
  const bucketSize = fixedDays == null ? Math.max(1, Math.ceil(totalDays / MAX_USAGE_CHART_BUCKETS)) : 1;
  const bucketCount = Math.ceil(totalDays / bucketSize);
  const withYear = fixedDays == null;
  const formatDay = (date) => date.toLocaleDateString("en-US", {
    month: "short", day: "numeric", ...(withYear ? { year: "numeric" } : null)
  });
  const buckets = Array.from({ length: bucketCount }, (_, index) => {
    const start = addLocalCalendarDays(firstDate, index * bucketSize);
    const end = addLocalCalendarDays(start, Math.min(bucketSize, totalDays - index * bucketSize) - 1);
    return {
      label: bucketSize === 1 ? formatDay(start) : `${formatDay(start)} – ${formatDay(end)}`,
      tokens: 0,
      cachedTokens: 0,
      reasoningTokens: 0,
      cacheCreationTokens: 0,
      cost: 0,
      unknownCostRequests: 0,
      // Latency sums live on the bucket only long enough to become `tps` below;
      // a multi-day bucket may merge several days, so the rate is derived once
      // after every contributing day has been added.
      latencyMs: 0,
      ttftMs: 0,
      timedCompletionTokens: 0,
      tps: null
    };
  });

  for (const row of dayRows) {
    const date = localDateFromKey(row.dateKey);
    const ordinal = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000;
    const index = Math.floor((ordinal - firstOrdinal) / bucketSize);
    if (index < 0 || index >= buckets.length || row.dateKey > todayKey) continue;
    const day = row.day;
    buckets[index].tokens += (day.promptTokens || 0) + (day.completionTokens || 0);
    buckets[index].cachedTokens += day.cachedTokens || 0;
    buckets[index].reasoningTokens += day.reasoningTokens || 0;
    buckets[index].cacheCreationTokens += day.cacheCreationTokens || 0;
    buckets[index].cost += day.cost || 0;
    buckets[index].unknownCostRequests += Number(day.unknownCostRequests) || 0;
    buckets[index].latencyMs += day.latencyMs || 0;
    buckets[index].ttftMs += day.ttftMs || 0;
    buckets[index].timedCompletionTokens += day.timedCompletionTokens || 0;
  }
  for (const bucket of buckets) bucket.tps = deriveLatencyRates(bucket).avgTps;
  return buckets;
}
