/**
 * Usage day aggregation and bounded history windows.
 *
 * Concern boundary: pure folding of usage entries into a day blob, plus the
 * read-only SQL that rebuilds a day (or today) from usageHistory. Shared by
 * the billing ledger (daily rollup increments), reporting, charts and
 * retention (boundary-day rebuilds). All functions are synchronous so the
 * ledger and retention may call them inside a transaction callback.
 *
 * Invariant: a numeric aggregate is known spend only; `unknownCostRequests`
 * keeps the count of unpriced requests in every dimension.
 */
import { addLatency, addToCounter } from "../../helpers/usageCounters.js";
import { readUsageDailyRollups } from "../../helpers/usageDailyRollups.js";
import { usageHistoryKeyColumnsSql, usageKeyIdentity, usageKeyStatsKey } from "../../helpers/apiKeyAttribution.js";
import { usageTokenColumns } from "../../migrations/usage-token-columns.js";
import { USAGE_COST_FIELDS } from "../../../../shared/utils/usageCostAllocation.js";
import { toLocalDateKey } from "../../../usagePeriods.js";

export function aggregateEntryToDay(day, entry) {
  const promptTokens = entry.tokens?.prompt_tokens ?? entry.tokens?.input_tokens ?? 0;
  const completionTokens = entry.tokens?.completion_tokens ?? entry.tokens?.output_tokens ?? 0;
  const { cachedTokens, reasoningTokens, cacheCreationTokens } = usageTokenColumns(entry.tokens);
  const cost = entry.cost ?? 0;
  // A numeric aggregate is known spend only; retain unpriced request counts
  // in every dimension, including buckets rebuilt from raw history.
  const unknownCostRequests = Number(entry.unknownCostRequests ?? (entry.cost === null ? entry.requests ?? 1 : 0));
  const vals = {
    requests: entry.requests ?? 1, promptTokens, completionTokens, cachedTokens, reasoningTokens, cacheCreationTokens, cost,
    unknownCostRequests,
    latencyMs: entry.latencyMs || 0, ttftMs: entry.ttftMs || 0,
    latencySamples: entry.latencySamples, ttftSamples: entry.ttftSamples,
    timedCompletionTokens: entry.timedCompletionTokens,
    ...Object.fromEntries(USAGE_COST_FIELDS.map((field) => [field, entry[field]]))
  };
  addLatency(day, vals, completionTokens);

  day.requests = (day.requests || 0) + (entry.requests ?? 1);
  day.promptTokens = (day.promptTokens || 0) + promptTokens;
  day.completionTokens = (day.completionTokens || 0) + completionTokens;
  day.cachedTokens = (day.cachedTokens || 0) + cachedTokens;
  day.reasoningTokens = (day.reasoningTokens || 0) + reasoningTokens;
  day.cacheCreationTokens = (day.cacheCreationTokens || 0) + cacheCreationTokens;
  day.cost = (day.cost || 0) + cost;
  day.unknownCostRequests = (day.unknownCostRequests || 0) + unknownCostRequests;

  day.byProvider ||= {};
  day.byModel ||= {};
  day.byAccount ||= {};
  day.byApiKey ||= {};
  day.byEndpoint ||= {};

  if (entry.provider) addToCounter(day.byProvider, entry.provider, vals);

  const modelKey = entry.provider ? `${entry.model}|${entry.provider}` : entry.model;
  addToCounter(day.byModel, modelKey, { ...vals, meta: { rawModel: entry.model, provider: entry.provider } });

  if (entry.connectionId) {
    // One counter per connection and model, as the live path groups them.
    // Blobs saved before this used the bare connection id and mixed models.
    const accountKey = `${entry.connectionId}|${entry.model}|${entry.provider || ""}`;
    addToCounter(day.byAccount, accountKey, { ...vals, meta: { connectionId: entry.connectionId, rawModel: entry.model, provider: entry.provider } });
  }

  const keyIdentity = entry.keyIdentity ?? usageKeyIdentity(entry.apiKeyId, entry.apiKey, entry.provider);
  const akModelKey = usageKeyStatsKey(keyIdentity, entry.model, entry.provider);
  addToCounter(day.byApiKey, akModelKey, { ...vals, meta: { rawModel: entry.model, provider: entry.provider, apiKey: keyIdentity } });

  const endpoint = entry.endpoint || "Unknown";
  const epKey = `${endpoint}|${entry.model}|${entry.provider || "unknown"}`;
  addToCounter(day.byEndpoint, epKey, { ...vals, meta: { endpoint, rawModel: entry.model, provider: entry.provider } });
}

// Latency sums shared by the chart and stats windows. `latencySamples` counts
// only rows that were actually timed, and throughput tokens only rows with
// decode time, so the rate divides by the same subset whose tokens it multiplied. Portable across SQLite and PostgreSQL.
export const LATENCY_SUM_SQL = `SUM(latencyMs) AS latencyMs, SUM(ttftMs) AS ttftMs,
  SUM(CASE WHEN latencyMs > 0 THEN 1 ELSE 0 END) AS latencySamples,
  SUM(CASE WHEN ttftMs > 0 THEN 1 ELSE 0 END) AS ttftSamples,
  SUM(CASE WHEN latencyMs > ttftMs THEN completionTokens ELSE 0 END) AS timedCompletionTokens`;

/** Coerce the driver-specific numeric types of {@link LATENCY_SUM_SQL} to numbers. */
export function latencyFromRow(row) {
  return {
    latencyMs: Number(row.latencyMs || 0),
    ttftMs: Number(row.ttftMs || 0),
    latencySamples: Number(row.latencySamples || 0),
    ttftSamples: Number(row.ttftSamples || 0),
    timedCompletionTokens: Number(row.timedCompletionTokens || 0)
  };
}

// Rows without a stored split group apart from rows with one, so every
// group's split sums are either complete or NULL, never a partial total.
export function aggregateUsageWindow(db, start, end) {
  return db.all(`SELECT provider, model, connectionId, endpoint, ${usageHistoryKeyColumnsSql(db)},
      MAX(timestamp) AS timestamp, COUNT(*) AS requests,
      SUM(promptTokens) AS promptTokens, SUM(completionTokens) AS completionTokens,
      SUM(cachedTokens) AS cachedTokens, SUM(reasoningTokens) AS reasoningTokens,
      SUM(cacheCreationTokens) AS cacheCreationTokens, SUM(cost) AS cost,
      SUM(CASE WHEN cost IS NULL THEN 1 ELSE 0 END) AS unknownCostRequests,
      ${USAGE_COST_FIELDS.map((field) => `SUM(${field}) AS ${field}`).join(", ")},
      ${LATENCY_SUM_SQL}
    FROM usageHistory h WHERE timestamp >= ? AND timestamp <= ?
    GROUP BY 1, 2, 3, 4, 5, 6, (inputCost IS NULL) ORDER BY MIN(id) ASC`, [start, end]).map((row) => ({
      ...row, keyIdentity: usageKeyIdentity(row.usageKeyId, row.legacyKey, row.provider),
      ...latencyFromRow(row), requests: Number(row.requests), tokens: {
        prompt_tokens: Number(row.promptTokens), completion_tokens: Number(row.completionTokens),
        cached_tokens: Number(row.cachedTokens), reasoning_tokens: Number(row.reasoningTokens),
        cache_creation_input_tokens: Number(row.cacheCreationTokens),
      },
    }));
}

export function aggregateRowsToDay(rows) {
  const day = {};
  for (const row of rows) aggregateEntryToDay(day, row);
  return day;
}

export function* loadDaysInRange(adapter, maxDays, now = new Date(), totalsOnly = false) {
  const todayKey = toLocalDateKey(now);
  const params = [];
  let lowerBound = "";
  if (maxDays != null) {
    const cutoff = new Date(now);
    cutoff.setHours(0, 0, 0, 0);
    cutoff.setDate(cutoff.getDate() - maxDays + 1);
    lowerBound = "dateKey >= ? AND ";
    params.push(toLocalDateKey(cutoff));
  }
  params.push(todayKey);
  yield* readUsageDailyRollups(adapter, `${lowerBound}dateKey < ?`, params, totalsOnly);

  // The current day is reconstructed from bounded history so a future-dated
  // imported row cannot contaminate any calendar-period aggregate.
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const todayRows = aggregateUsageWindow(adapter, startOfToday.toISOString(), now.toISOString());
  if (todayRows.length > 0) {
    const day = aggregateRowsToDay(todayRows);
    yield { dateKey: todayKey, day };
  }
}

// Like loadDaysInRange but bounded by explicit inclusive local date keys
// (YYYY-MM-DD) instead of a rolling day count. Used by the usage page's custom
// calendar range. `endKey` >= today reconstructs the current day from live
// history, matching loadDaysInRange.
export function* loadDaysInDateRange(adapter, startKey, endKey, now = new Date()) {
  const todayKey = toLocalDateKey(now);
  yield* readUsageDailyRollups(adapter, "dateKey >= ? AND dateKey <= ? AND dateKey < ?", [startKey, endKey, todayKey]);
  if (endKey >= todayKey && startKey <= todayKey) {
    const startOfToday = new Date(now);
    startOfToday.setHours(0, 0, 0, 0);
    const todayRows = aggregateUsageWindow(adapter, startOfToday.toISOString(), now.toISOString());
    if (todayRows.length > 0) {
      const day = aggregateRowsToDay(todayRows);
      yield { dateKey: todayKey, day };
    }
  }
}
