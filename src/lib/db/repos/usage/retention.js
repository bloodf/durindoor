/**
 * Usage retention and reset.
 *
 * Concern boundary: removal of usage history, daily rollups, last-seen rows
 * and token-saver telemetry, either by retention age (`pruneUsageOlderThan`)
 * or by an operator reset window (`resetUsageHistory`), followed by rebuilding
 * the boundary day and the lifetime counter.
 *
 * Invariants:
 * - Event receipts are backfilled in the same transaction before any history
 *   row is deleted, so a pruned or reset event can never be charged again.
 * - Retention runs under the quota writer lock and refuses the whole sweep
 *   when it would erase consumption still counted by an open, enforced
 *   API-key quota window (QUOTA_RETENTION_REFUSAL).
 * - Transaction callbacks are synchronous; ring and emitter updates run after
 *   commit.
 */
import { COUNTED_USAGE_SQL, USAGE_LIMITS, limitOf, periodBounds } from "../../helpers/retentionQuotaWindow.js";
import { getAdapter } from "../../driver.js";
import { parseJson } from "../../helpers/jsonCol.js";
import { insertUsageDailyRollup } from "../../helpers/usageDailyRollups.js";
import { addLocalCalendarDays, localDateFromKey } from "../../../usagePeriods.js";
import { apiKeyUsageScope, upsertUsageLastSeen } from "../../helpers/apiKeyAttribution.js";
import { QUOTA_WRITE_LOCK_SQL, QUOTA_WRITE_LOCK_SQL_PG } from "../quotaSql.js";
import { getCommittedTokenCount } from "../../helpers/committedTokens.js";
import { isApiKeyExpired } from "../../../../shared/utils/apiKeyExpiry.js";
import { backfillTokenSaverDaily } from "../../migrations/token-saver-daily-schema.js";
import { aggregateRowsToDay, aggregateUsageWindow } from "./aggregation.js";
import { historyLastSeen } from "./lastSeen.js";
import { backfillUsageEventReceiptsSync } from "./billingLedger.js";
import { recentRing, statsEmitter } from "./runtimeState.js";

const RESET_PERIOD_MS = {
  "5m": 5 * 60 * 1000,
  "1h": 60 * 60 * 1000,
  "3h": 3 * 60 * 60 * 1000,
  "6h": 6 * 60 * 60 * 1000,
  "12h": 12 * 60 * 60 * 1000,
  "1d": 24 * 60 * 60 * 1000,
  "7d": 7 * 24 * 60 * 60 * 1000,
  "30d": 30 * 24 * 60 * 60 * 1000
};

const VALID_RESET_PERIODS = new Set(["5m", "1h", "3h", "6h", "12h", "1d", "7d", "30d", "all"]);

function rebuildDailyKeyInTx(db, dateKey) {
  const start = localDateFromKey(dateKey);
  const end = addLocalCalendarDays(start, 1);
  const rows = aggregateUsageWindow(db, start.toISOString(), new Date(Math.min(end.getTime() - 1, Date.now())).toISOString());
  db.run(`DELETE FROM usageDailyRollups WHERE dateKey = ?`, [dateKey]);
  if (rows.length === 0) return;
  const day = aggregateRowsToDay(rows);
  insertUsageDailyRollup(db, dateKey, day);
}

/**
 * Delete usage rows, daily rollups and token-saver events recorded before
 * `cutoffMs`, then rebuild the boundary day and the lifetime counter.
 * Returns the number of usageHistory rows removed.
 */
function pruneUsageBeforeInTx(db, cutoffMs) {
  const cutoffIso = new Date(cutoffMs).toISOString();
  const cutoffDate = new Date(cutoffMs);
  const cutoffKey = `${cutoffDate.getFullYear()}-${String(cutoffDate.getMonth() + 1).padStart(2, "0")}-${String(cutoffDate.getDate()).padStart(2, "0")}`;
  const before = db.get(`SELECT COUNT(*) AS cnt FROM usageHistory WHERE timestamp < ?`, [cutoffIso]);
  backfillUsageEventReceiptsSync(db, cutoffIso);

  // Delete usageHistory entries older than the cutoff (keep recent data within the period)
  db.run(`DELETE FROM usageHistory WHERE timestamp < ?`, [cutoffIso]);
  db.run(`DELETE FROM usageLastSeen WHERE lastUsed < ?`, [cutoffIso]);

  // Delete usageDaily entries older than the cutoff
  db.run(`DELETE FROM usageDailyRollups WHERE dateKey < ?`, [cutoffKey]);
  // Keep token-saver telemetry consistent with the usage windows it is
  // reported alongside (Codex P2 on #306).
  db.run(`DELETE FROM tokenSaverEvents WHERE timestamp < ?`, [cutoffIso]);
  const utcCutoffDay = cutoffIso.slice(0, 10);
  db.run("DELETE FROM tokenSaverDaily WHERE dateKey <= ?", [utcCutoffDay]);
  db.run("DELETE FROM tokenSaverDailyReasons WHERE dateKey <= ?", [utcCutoffDay]);
  backfillTokenSaverDaily(db, "WHERE timestamp >= ? AND timestamp < ?", [
    cutoffIso, new Date(Date.parse(`${utcCutoffDay}T00:00:00.000Z`) + 86400000).toISOString(),
  ]);
  rebuildDailyKeyInTx(db, cutoffKey);

  // Recalculate totalRequestsLifetime from remaining history
  const remaining = db.get(`SELECT COUNT(*) AS cnt FROM usageHistory`);
  db.run(`INSERT INTO _meta(key, value) VALUES('totalRequestsLifetime', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`, [String(remaining.cnt)]);
  return Number(before?.cnt) || 0;
}

/**
 * Delete usage rows, daily rollups and token-saver events recorded on or after
 * `cutoffMs` (the selected recent reset window), then rebuild the boundary day
 * and the lifetime counter from remaining older history.
 */
function deleteUsageSinceInTx(db, cutoffMs) {
  const cutoffIso = new Date(cutoffMs).toISOString();
  const cutoffDate = new Date(cutoffMs);
  const cutoffKey = `${cutoffDate.getFullYear()}-${String(cutoffDate.getMonth() + 1).padStart(2, "0")}-${String(cutoffDate.getDate()).padStart(2, "0")}`;
  backfillUsageEventReceiptsSync(db, cutoffIso, ">=");

  // Delete usageHistory entries within the selected recent window (keep older history)
  db.run(`DELETE FROM usageHistory WHERE timestamp >= ?`, [cutoffIso]);
  const utcCutoffDay = cutoffIso.slice(0, 10);
  const utcCutoffDayStart = `${utcCutoffDay}T00:00:00.000Z`;
  db.run(`DELETE FROM usageLastSeen WHERE lastUsed >= ?`, [cutoffIso]);
  // Rebuild the boundary day using the same key identity as normal writes.
  const remainingLastSeen = historyLastSeen(db, "timestamp >= ? AND timestamp < ?", [utcCutoffDayStart, cutoffIso]);
  upsertUsageLastSeen(db, remainingLastSeen.map((row) => ({
    dateKey: row.timestamp.slice(0, 10), provider: row.provider || "", model: row.model || "",
    connectionId: row.connectionId || "", apiKey: row.apiKey, endpoint: row.endpoint || "", lastUsed: row.timestamp,
  })));

  // Delete usageDaily entries after the cutoff day and rebuild the boundary day
  db.run(`DELETE FROM usageDailyRollups WHERE dateKey > ?`, [cutoffKey]);
  db.run(`DELETE FROM tokenSaverEvents WHERE timestamp >= ?`, [cutoffIso]);
  db.run("DELETE FROM tokenSaverDaily WHERE dateKey >= ?", [utcCutoffDay]);
  db.run("DELETE FROM tokenSaverDailyReasons WHERE dateKey >= ?", [utcCutoffDay]);
  backfillTokenSaverDaily(db, "WHERE timestamp >= ? AND timestamp < ?", [
    utcCutoffDayStart, cutoffIso,
  ]);
  rebuildDailyKeyInTx(db, cutoffKey);

  // Recalculate totalRequestsLifetime from remaining history
  const remaining = db.get(`SELECT COUNT(*) AS cnt FROM usageHistory`);
  db.run(`INSERT INTO _meta(key, value) VALUES('totalRequestsLifetime', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`, [String(remaining.cnt)]);
}

/**
 * Retention refuses the whole usage sweep if it would erase consumption still
 * counted by an enforced open quota window. Operators see errors.usage instead
 * of a purge count; other stores continue. Retry after the window closes or use
 * a longer retention period. Explicit resets/epochs keep their separate semantics.
 * Windows are measured on the wall clock that admission uses. The daily
 * `dailyLimitTokens` cap is protected by committed tokens since local midnight,
 * which a 24-hour cutoff can reach on a 25-hour DST fall-back day.
 */
const QUOTA_RETENTION_REFUSAL = "Usage retention refused: consumption is protected by an open API-key quota window. Retry after reset or increase retention days.";

export async function pruneUsageOlderThan(cutoffMs) {
  const db = await getAdapter();
  let removed = 0;
  db.transaction(() => {
    // Serialize with quota/usage writers before reading policies or history.
    if (db.driver === "pg") db.get(QUOTA_WRITE_LOCK_SQL_PG);
    else db.run(QUOTA_WRITE_LOCK_SQL);
    // Admission clock, not a caller-supplied historical reference.
    const now = new Date();
    const bounds = periodBounds(now);
    const cutoff = new Date(cutoffMs).toISOString();
    // PG policy updates lock these rows too; SQLite's writer lock covers them.
    const keys = db.all(`SELECT id, key, isActive, expiresAt, dailyLimitTokens, policy FROM apiKeys${db.driver === "pg" ? " FOR UPDATE" : ""}`);
    const consumption = {
      tokens: "(COALESCE(promptTokens, 0) <> 0 OR COALESCE(completionTokens, 0) <> 0)",
      inputTokens: "COALESCE(promptTokens, 0) <> 0",
      outputTokens: "COALESCE(completionTokens, 0) <> 0",
      requests: "1 = 1",
      cost: "(cost IS NULL OR cost <> 0)",
    };
    for (const row of keys) {
      const record = { ...row, policy: parseJson(row.policy, null) };
      const scope = apiKeyUsageScope(db, { apiKeyId: row.id, apiKey: row.key });
      // `dailyLimitTokens` is enforced by getApiKeyUsageLimitStatus, not by
      // checkApiKeyLimits: committed tokens (JSON totals, then column fallback)
      // of every scoped row since local midnight, for an active unexpired key,
      // without the MCP-error exemption. Refuse when the deleted rows would
      // lower that sum.
      const dayStart = bounds.day.toISOString();
      if (row.dailyLimitTokens != null && row.dailyLimitTokens !== ""
        && (row.isActive === 1 || row.isActive === true)
        && !isApiKeyExpired(row.expiresAt, now.getTime()) && cutoff > dayStart) {
        const dayRows = db.all(`SELECT promptTokens, completionTokens, tokens FROM usageHistory WHERE ${scope.clause}
          AND timestamp >= ? AND timestamp < ?`, [...scope.params, dayStart, cutoff]);
        if (dayRows.some((usage) => getCommittedTokenCount(parseJson(usage.tokens, {}) || {}, usage) > 0)) {
          throw new Error(QUOTA_RETENTION_REFUSAL);
        }
      }
      for (const def of USAGE_LIMITS) {
        if (def.enforce === false || limitOf(record, def.field) == null) continue;
        const start = bounds[def.period].toISOString();
        if (cutoff <= start) continue;
        if (db.get(`SELECT 1 FROM usageHistory WHERE ${scope.clause}
          AND timestamp >= ? AND timestamp < ? AND ${COUNTED_USAGE_SQL}
          AND ${consumption[def.metric]} LIMIT 1`, [...scope.params, start, cutoff])) {
          throw new Error(QUOTA_RETENTION_REFUSAL);
        }
      }
    }
    removed = pruneUsageBeforeInTx(db, cutoffMs);
  });
  if (removed > 0) {
    recentRing.items = recentRing.items.filter((item) => !item?.timestamp || item.timestamp >= new Date(cutoffMs).toISOString());
    statsEmitter.emit("update");
  }
  return removed;
}

export async function resetUsageHistory(period) {
  if (!VALID_RESET_PERIODS.has(period)) {
    throw new Error(`Invalid reset period: ${period}`);
  }

  const db = await getAdapter();

  db.transaction(() => {
    if (period === "all") {
      backfillUsageEventReceiptsSync(db);
      // Delete everything
      db.run(`DELETE FROM usageHistory`);
      db.run(`DELETE FROM usageLastSeen`);
      db.run(`DELETE FROM usageDailyRollups`);
      db.run(`DELETE FROM tokenSaverEvents`);
      db.run("DELETE FROM tokenSaverDaily");
      db.run("DELETE FROM tokenSaverDailyReasons");
      db.run(`DELETE FROM _meta WHERE key = 'totalRequestsLifetime'`);
    } else {
      deleteUsageSinceInTx(db, Date.now() - RESET_PERIOD_MS[period]);
    }
  });

  // Clear in-memory ring buffer
  recentRing.items = [];

  // Emit update so connected clients refresh
  statsEmitter.emit("update");
}
