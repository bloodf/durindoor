/**
 * Usage repository facade.
 *
 * This file is the stable public surface for usage storage. Callers (routes,
 * SSE handlers, the db barrel and tests that `vi.mock` this path) import from
 * here; the implementation lives in single-concern modules under ./usage/:
 *
 * - runtimeState.js     process-global pending/session/ring state and the
 *                       debounced stats emitter (no SQL, no other usage deps)
 * - requestTracking.js  pending counters, live sessions, recent ring, live
 *                       active-request snapshot
 * - keyIdentity.js      key attribution and credential-free public identities
 * - aggregation.js      day folding and bounded history windows (sync)
 * - lastSeen.js         per-dimension last-seen summary maintenance (sync)
 * - billingLedger.js    billing epochs, exactly-once receipts, the usage write
 *                       lifecycle and per-key quota window totals
 * - reporting.js        history pages, dashboard stats, logs, key sessions
 * - costBreakdown.js    per-rate cost split of stats buckets
 * - chart.js            dashboard chart series
 * - retention.js        retention pruning and operator resets
 * - tokenSaver.js       token-saver telemetry writes and aggregation
 * - safeDiagnostics.js  credential-free fallback logging
 *
 * The dependency graph is acyclic: runtimeState and safeDiagnostics are
 * leaves, and no module under ./usage/ imports this facade. The export list
 * below is exactly the historical one; adding names here would change what
 * `export *`/named re-exports of this module resolve to.
 */
export { addCostSplit, addLatency } from "../helpers/usageCounters.js";
export { statsEmitter } from "./usage/runtimeState.js";
export { aggregateEntryToDay } from "./usage/aggregation.js";
export {
  getRecentlyActiveConnectionIds, finishActiveSession, finishPendingRequest, trackPendingRequest, getActiveRequests,
} from "./usage/requestTracking.js";
export {
  getBillingEpochSync, getBillingEpoch, assertBillingEpochSync, backfillUsageEventReceiptsSync,
  saveRequestUsage, retractAcceptedUsage, getApiKeyWindowUsageTotals,
} from "./usage/billingLedger.js";
export {
  getUsageHistory, listUsageHistoryPage, getUsageStats, appendRequestLog, getRecentLogs, listKeyUsageSessions,
} from "./usage/reporting.js";
export { applyCostBreakdowns } from "./usage/costBreakdown.js";
export { getChartData } from "./usage/chart.js";
export { pruneUsageOlderThan, resetUsageHistory } from "./usage/retention.js";
export { recordTokenSaverEvent, getTokenSaverStats } from "./usage/tokenSaver.js";
