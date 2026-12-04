/**
 * Token Saver telemetry persistence and period aggregation.
 *
 * Concern boundary: the tokenSaverEvents table and its daily summaries.
 * Retention and reset of these tables live in ./retention.js with the usage
 * tables they are reported alongside.
 *
 * Invariants:
 * - Writes are serialized through one module-level promise chain, so a burst
 *   of concurrent events inserts in call order; a failed write never breaks
 *   the chain or the request path (fail-open).
 * - Each write's transaction callback is synchronous.
 * - Only the canonical normalized event is persisted.
 */
import { getAdapter } from "../../driver.js";
import { stringifyJson } from "../../helpers/jsonCol.js";
import { addLocalCalendarDays, getUsageCalendarCutoff, toLocalDateKey, VALID_USAGE_STATS_PERIODS } from "../../../usagePeriods.js";
import { normalizeTokenSaverEvent, aggregateTokenSaverEvents, tokenSaverEventColumns } from "open-sse/rtk/index.js";
import { isObject, isString } from "../../../../shared/utils/typeChecks.js";
import { TOKEN_SAVER_SUM_COLUMNS, TOKEN_SAVER_DAILY_COLUMNS, TOKEN_SAVER_AGGREGATES } from "../../migrations/token-saver-daily-schema.js";
import { scheduleStatsEvent } from "./runtimeState.js";

// ─── Token Saver telemetry persistence (port of decolua/9router #2562) ─────
// Durable per-request event store + period aggregation for the dashboard.
// One row per persisted logical request. The caller (handleSingleModelChat)
// keeps the LATEST routing attempt's event and persists it ONCE after the
// final routing decision, so fallback retries supersede in memory instead of
// double-counting, and fusion panels each persist their own event. The repo
// generates a fresh row id per persisted event. Aggregation reads the stored
// per-request event JSON and folds via the pure open-sse aggregator.

const TOKEN_SAVER_TABLE = "tokenSaverEvents";
// Retention: none. Rows are small (one per request) and the dashboard +
// /api/usage/stats support an "all" (all-time) period, so we keep full history
// rather than silently cap it. Pruning can be added later with a documented
// cap; for now accuracy of the aggregate takes precedence.
// Schema ownership: the table + indexes are declared in ../schema.js TABLES
// and created by migration 010 (and the declarative syncSchemaFromTables on
// fresh DBs), so backups/export include them. No lazy CREATE here.

// Serialize telemetry writes so a burst of concurrent requests completes one
// insert before the next begins. better-sqlite3 is sync, but this async chain
// keeps ordering deterministic across the await boundary.
let tokenSaverWriteChain = Promise.resolve();

/**
 * Persist one logical request's normalized token-saver event. The caller has
 * already resolved routing (latest attempt wins), so each call inserts one new
 * row (DB autoincrement id). Fail-open: telemetry must never break the request
 * path.
 * @param {object} event normalized event from normalizeTokenSaverEvent
 * @param {Date} [now]
 */
export async function recordTokenSaverEvent(event, now = new Date()) {
  if (!event || !isObject(event)) return;
  const ts = now instanceof Date ? now : new Date(now);
  if (!Number.isFinite(ts.getTime())) return; // fail-open; never misdate a row
  const run = tokenSaverWriteChain.then(async () => {
    const db = await getAdapter();
    // Persist only the canonical normalized event (port of 9router #2562).
    // normalizeTokenSaverEvent strips/allowlists diagnostics (no raw URLs or
    // upstream error text) and coerces unknown fields to safe zeros, so the
    // public API can never write attacker-controlled data into the dashboard.
    const normalized = normalizeTokenSaverEvent(event);
    const columns = tokenSaverEventColumns(normalized);
    const names = Object.keys(columns);
    db.transaction(() => {
      db.run(
        `INSERT INTO ${TOKEN_SAVER_TABLE} (timestamp, dateKey, data, ${names.join(", ")}) VALUES (?, ?, ?, ${names.map(() => "?").join(", ")})`,
        [ts.toISOString(), toLocalDateKey(ts), stringifyJson(normalized), ...Object.values(columns)]
      );
      const values = [1, ...TOKEN_SAVER_SUM_COLUMNS.map((name) => columns[name]), ...["compressed", "skipped", "disabled"].map((state) => columns.hrState === state ? 1 : 0)];
      db.run(`INSERT INTO tokenSaverDaily(dateKey, localDateKey, ${TOKEN_SAVER_DAILY_COLUMNS.join(", ")})
        VALUES (?, ?, ${values.map(() => "?").join(", ")})
        ON CONFLICT (dateKey, localDateKey) DO UPDATE SET ${TOKEN_SAVER_DAILY_COLUMNS.map((name) => `${name} = tokenSaverDaily.${name} + excluded.${name}`).join(", ")}`,
        [ts.toISOString().slice(0, 10), toLocalDateKey(ts), ...values]);
      if (columns.hrState === "skipped") {
        db.run(`INSERT INTO tokenSaverDailyReasons(dateKey, localDateKey, hrSkipReason, count) VALUES (?, ?, ?, 1)
          ON CONFLICT (dateKey, localDateKey, hrSkipReason) DO UPDATE SET count = tokenSaverDailyReasons.count + excluded.count`,
          [ts.toISOString().slice(0, 10), toLocalDateKey(ts), columns.hrSkipReason || ""]);
      }
    });
  });
  tokenSaverWriteChain = run.catch(() => {});
  try {await run;} catch (e) {console.warn("[usageRepo] recordTokenSaverEvent failed:", e.message);return;}
  scheduleStatsEvent("update");
  // Targeted event for the Token Saver overview live stream (port of 9router
  // #2562), so its SSE refreshes on token-saver writes without subscribing to
  // every normal usage update.
  scheduleStatsEvent("token-saver");
}

/**
 * Aggregate pre-normalized numeric columns in SQL, transferring only daily
 * totals and bounded diagnostic counts, never per-request JSON.
 *
 * Period predicates mirror getUsageStats so every visible period option is
 * correct:
 *   today     → rows on/after local midnight (timestamp)
 *   24h       → rolling last-24-hours (exact timestamp)
 *   Nd (7d…)  → inclusive local-calendar day window (dateKey)
 *   all       → unfiltered
 * @param {string} period usage period key
 * @param {Date} [now] reference time (injectable for tests)
 * @returns {Promise<object>} aggregate from aggregateTokenSaverEvents
 */
export async function getTokenSaverStats(period = "7d", now = new Date()) {
  if (!VALID_USAGE_STATS_PERIODS.has(period)) {
    throw new RangeError(`Invalid usage period: ${period}`);
  }
  try {
    const db = await getAdapter();
    now = now instanceof Date ? now : new Date(now);
    const nowIso = now.toISOString();
    let where = "timestamp <= ?";
    let params = [nowIso];
    if (period === "today") {
      const midnight = new Date(now);midnight.setHours(0, 0, 0, 0);
      where = "timestamp >= ? AND timestamp <= ?";
      params = [midnight.toISOString(), nowIso];
    } else if (period === "24h") {
      const since = new Date(now.getTime() - 24 * 60 * 60 * 1000);
      where = "timestamp >= ? AND timestamp <= ?";
      params = [since.toISOString(), nowIso];
    } else if (period !== "all") {
      const cutoff = getUsageCalendarCutoff(period, now);
      if (cutoff) {
        where = "dateKey >= ? AND timestamp <= ?";
        params = [toLocalDateKey(cutoff), nowIso];
      }
    }
    let rows;
    let reasonRows;
    if (period === "today" || period === "24h") {
      rows = db.all(`SELECT dateKey, ${TOKEN_SAVER_AGGREGATES} FROM ${TOKEN_SAVER_TABLE} WHERE ${where} GROUP BY dateKey`, params);
      reasonRows = db.all(`SELECT hrSkipReason, COUNT(*) AS count FROM ${TOKEN_SAVER_TABLE}
        WHERE ${where} AND hrState = 'skipped' GROUP BY hrSkipReason`, params);
    } else {
      // UTC keys bound the read; persisted local keys retain the existing
      // chart buckets, including imported keys that differ from timestamps.
      const utcDay = nowIso.slice(0, 10);
      const localCutoff = period === "all" ? null : toLocalDateKey(getUsageCalendarCutoff(period, now));
      const summaryWhere = `dateKey < ?${localCutoff ? " AND localDateKey >= ?" : ""}`;
      const rawWhere = `timestamp >= ? AND timestamp <= ?${localCutoff ? " AND dateKey >= ?" : ""}`;
      const boundedParams = [utcDay, ...(localCutoff ? [localCutoff] : []),
        `${utcDay}T00:00:00.000Z`, nowIso, ...(localCutoff ? [localCutoff] : [])];
      rows = db.all(`SELECT dateKey, ${TOKEN_SAVER_DAILY_COLUMNS.map((name) => `SUM(${name}) AS ${name}`).join(", ")}
        FROM (
          SELECT localDateKey AS dateKey, ${TOKEN_SAVER_DAILY_COLUMNS.join(", ")} FROM tokenSaverDaily WHERE ${summaryWhere}
          UNION ALL
          SELECT dateKey, ${TOKEN_SAVER_AGGREGATES} FROM tokenSaverEvents WHERE ${rawWhere} GROUP BY dateKey
        ) AS bounded GROUP BY dateKey`, boundedParams);
      reasonRows = db.all(`SELECT hrSkipReason, SUM(count) AS count FROM (
          SELECT hrSkipReason, count FROM tokenSaverDailyReasons WHERE ${summaryWhere}
          UNION ALL
          SELECT hrSkipReason, COUNT(*) AS count FROM tokenSaverEvents WHERE ${rawWhere} AND hrState = 'skipped' GROUP BY hrSkipReason
        ) AS bounded GROUP BY hrSkipReason`, boundedParams);
    }
    const agg = aggregateTokenSaverEvents([]);
    const byDay = new Map();
    for (const row of rows) {
      const n = (key) => Number(row[key] ?? 0);
      const day = {
        requestsObserved: n("requestsObserved"),
        rtk: {
          requestsWithHits: n("rtkRequestsWithHits"), hits: n("rtkHits"),
          bytesBefore: n("rtkBytesBefore"), bytesAfter: n("rtkBytesAfter"), bytesSaved: n("rtkBytesSaved"),
        },
        headroom: {
          compressed: n("compressed"), skipped: n("skipped"), disabled: n("disabled"),
          tokensBefore: n("hrTokensBefore"), tokensAfter: n("hrTokensAfter"), tokensSaved: n("hrTokensSaved"),
          bodyBytesBefore: n("hrBodyBytesBefore"), bodyBytesAfter: n("hrBodyBytesAfter"), phantomSavings: n("hrPhantomSavings"),
        },
        pxpipe: {
          applied: n("pxApplied"), tokensBeforeEst: n("pxTokensBeforeEst"), tokensAfterEst: n("pxTokensAfterEst"),
          tokensSavedEst: n("pxTokensSavedEst"), imageCount: n("pxImageCount"),
        },
        totals: { actualBytesSaved: n("totalActualBytesSaved") },
      };
      agg.requestsObserved += day.requestsObserved;
      for (const group of ["rtk", "headroom", "pxpipe", "totals"]) {
        for (const [key, value] of Object.entries(day[group])) agg[group][key] += value;
      }
      // Corrupt imported date keys contribute totals, but never chart points.
      if (isString(row.dateKey) && /^\d{4}-\d{2}-\d{2}$/.test(row.dateKey)) byDay.set(row.dateKey, day);
    }
    for (const row of reasonRows) {
      agg.headroom.skipReasons[row.hrSkipReason || "other-skip"] = Number(row.count ?? 0);
    }
    // Bounded windows retain their contiguous zero-filled chart axis;
    // all-time remains observed-only.
    const foldDay = (dateKey) => {
      const day = byDay.get(dateKey) || aggregateTokenSaverEvents([]);
      return {
        dateKey,
        actualBytesSaved: day.totals.actualBytesSaved,
        rtkBytesSaved: day.rtk.bytesSaved,
        headroomBodyShrink: Math.max(0, day.headroom.bodyBytesBefore - day.headroom.bodyBytesAfter),
        headroomTokensSaved: day.headroom.tokensSaved,
        requestsObserved: day.requestsObserved
      };
    };
    const nextDateKey = (dateKey) => {
      const d = new Date(`${dateKey}T00:00:00`);
      d.setDate(d.getDate() + 1);
      return toLocalDateKey(d);
    };
    const todayKey = toLocalDateKey(now);
    let fillStart = null;
    if (period === "today") fillStart = todayKey;else
    if (period === "24h") fillStart = toLocalDateKey(addLocalCalendarDays(now, -1)); // fixed 2-day window: stable x-axis
    else if (period !== "all") {
      const cutoff = getUsageCalendarCutoff(period, now);
      fillStart = cutoff ? toLocalDateKey(cutoff) : byDay.size ? [...byDay.keys()].sort()[0] : todayKey;
    }
    if (fillStart) {
      agg.dailyPoints = [];
      for (let k = fillStart; k <= todayKey; k = nextDateKey(k)) agg.dailyPoints.push(foldDay(k));
    } else {
      agg.dailyPoints = [...byDay.keys()].sort().map(foldDay);
    }
    return agg;
  } catch (e) {
    console.warn("[usageRepo] getTokenSaverStats failed:", e.message);
    const agg = aggregateTokenSaverEvents([]);
    agg.dailyPoints = [];
    return agg;
  }
}
