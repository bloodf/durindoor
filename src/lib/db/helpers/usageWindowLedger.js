// Compact allowance accounting that survives analytics retention.
//
// Day, week, and month limits read usageHistory. A retention sweep deletes
// that history, so the sweep first adds the deleted rows that still sit inside
// an open allowance to this ledger, in the same transaction. Window reads add
// the ledger to the history that remains. Rows move in one direction, so a
// repeated sweep cannot count them twice.
//
// One row is one key and one server-local calendar day. It stores counts,
// tokens, cost, and unknown-cost only. scopeKey is the key's stable id, never
// a secret. Days older than every open allowance are deleted. This is not a
// per-request archive and it is not the lifetime counter.

import { getCommittedTokenCount } from "./committedTokens.js";
import { parseJson } from "./jsonCol.js";
import { usageKeyIdentity } from "./apiKeyAttribution.js";
import { QUOTA_WRITE_LOCK_SQL, QUOTA_WRITE_LOCK_SQL_PG } from "../repos/quotaSql.js";
import { toLocalDateKey } from "../../usagePeriods.js";

export const USAGE_WINDOW_LEDGER_VERSION = 1;

const EMPTY_TOTALS = () => ({ inputTokens: 0, outputTokens: 0, requests: 0, cost: 0, unknownCostRequests: 0 });

/** Serialize allowance writes with usage inserts. Same lock the usage writer takes. */
export function lockUsageWrite(db) {
  if (db.driver === "pg" || db.capabilities?.isPostgres) {
    if (!db.get(QUOTA_WRITE_LOCK_SQL_PG)) throw new Error("Usage storage is not initialized");
  } else {
    db.run(QUOTA_WRITE_LOCK_SQL);
  }
}

/**
 * Local midnight of the earliest day that can still affect a day, Monday-start
 * week, or calendar month allowance. `now` is the sweep clock, not the cutoff.
 */
export function earliestOpenAllowanceStart(now = new Date()) {
  const date = now instanceof Date ? now : new Date(now);
  if (!Number.isFinite(date.getTime())) throw new RangeError("Invalid allowance clock");
  const daysIntoWeek = (date.getDay() + 6) % 7;
  const week = new Date(date.getFullYear(), date.getMonth(), date.getDate() - daysIntoWeek);
  const month = new Date(date.getFullYear(), date.getMonth(), 1);
  return week < month ? week : month;
}

function emptyWindows(windows) {
  const totals = {};
  for (const [name] of windows) totals[name] = EMPTY_TOTALS();
  return totals;
}

function readNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function scopeForRow(db, row, liveKeys, resolvedSecrets) {
  if (row.apiKeyId != null) return liveKeys.has(row.apiKeyId) ? row.apiKeyId : null;
  if (!row.apiKey) return null;
  if (resolvedSecrets.has(row.apiKey)) return resolvedSecrets.get(row.apiKey);
  return null;
}

/**
 * Fold history that this sweep is about to delete into the compact ledger
 * when that history can still affect an open allowance. Callers delete the
 * history in the same transaction after this returns. `onAccepted` receives
 * the storage id of an accepted job that was folded, so a later settlement
 * can find its local day without keeping the request row.
 */
export function preservePrunedWindowAccounting(db, cutoffMs, nowMs = Date.now(), onAccepted = null) {
  lockUsageWrite(db);
  const cutoff = new Date(cutoffMs);
  if (!Number.isFinite(cutoff.getTime())) throw new RangeError("Invalid retention cutoff");
  const keepFrom = earliestOpenAllowanceStart(nowMs);
  const keepKey = toLocalDateKey(keepFrom);
  db.run(`DELETE FROM usageWindowLedger WHERE dateKey < ?`, [keepKey]);

  const cutoffIso = cutoff.toISOString();
  const rows = db.all(
    `SELECT apiKeyId, apiKey, provider, status, timestamp, promptTokens, completionTokens, cost, tokens, usageEventId
     FROM usageHistory WHERE timestamp < ?`,
    [cutoffIso]
  );
  const keys = db.all(`SELECT id, key FROM apiKeys`);
  const liveKeys = new Set(keys.map((row) => row.id));
  // Match the history reader's legacy raw-secret and HMAC associations.
  // Build once per sweep; neither representation is written to the ledger.
  const resolvedSecrets = new Map();
  for (const key of keys) {
    resolvedSecrets.set(key.key, key.id);
    resolvedSecrets.set(usageKeyIdentity(null, key.key), key.id);
  }
  const buckets = new Map();
  for (const row of rows) {
    if ((row.provider || "") === "mcp-gateway" && (row.status || "") === "error") continue;
    const at = new Date(row.timestamp);
    if (!Number.isFinite(at.getTime()) || at < keepFrom) continue;
    const scopeKey = scopeForRow(db, row, liveKeys, resolvedSecrets);
    if (!scopeKey) continue;
    const dateKey = toLocalDateKey(at);
    if (dateKey < keepKey) continue;
    const bucketKey = `${scopeKey}\0${dateKey}`;
    let bucket = buckets.get(bucketKey);
    if (!bucket) {
      bucket = {
        scopeKey, dateKey, inputTokens: 0, outputTokens: 0, requests: 0, cost: 0,
        unknownCostRequests: 0, committedTokens: 0,
      };
      buckets.set(bucketKey, bucket);
    }
    bucket.inputTokens += readNumber(row.promptTokens);
    bucket.outputTokens += readNumber(row.completionTokens);
    bucket.requests += 1;
    if (row.cost == null) bucket.unknownCostRequests += 1;
    else bucket.cost += readNumber(row.cost);
    bucket.committedTokens += getCommittedTokenCount(parseJson(row.tokens, {}), row);
    if (row.status === "accepted" && row.usageEventId && onAccepted) onAccepted(row.usageEventId, dateKey);
  }

  for (const bucket of buckets.values()) {
    db.run(
      `INSERT INTO usageWindowLedger(scopeKey, dateKey, inputTokens, outputTokens, requests, cost, unknownCostRequests, committedTokens, coveredUntil, ledgerVersion)
       VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(scopeKey, dateKey) DO UPDATE SET
         inputTokens = usageWindowLedger.inputTokens + excluded.inputTokens,
         outputTokens = usageWindowLedger.outputTokens + excluded.outputTokens,
         requests = usageWindowLedger.requests + excluded.requests,
         cost = usageWindowLedger.cost + excluded.cost,
         unknownCostRequests = usageWindowLedger.unknownCostRequests + excluded.unknownCostRequests,
         committedTokens = usageWindowLedger.committedTokens + excluded.committedTokens,
         coveredUntil = CASE WHEN excluded.coveredUntil > usageWindowLedger.coveredUntil THEN excluded.coveredUntil ELSE usageWindowLedger.coveredUntil END,
         ledgerVersion = ?`,
      [
        bucket.scopeKey, bucket.dateKey, bucket.inputTokens, bucket.outputTokens, bucket.requests,
        bucket.cost, bucket.unknownCostRequests, bucket.committedTokens, cutoffIso, USAGE_WINDOW_LEDGER_VERSION,
        USAGE_WINDOW_LEDGER_VERSION,
      ]
    );
  }
}

/** Add preserved days to history totals. `windows` is `[name, startIso]`. */
export function sumPreservedWindows(db, scopeKey, windows) {
  const totals = emptyWindows(windows);
  if (!scopeKey || !windows.length) return totals;
  const columns = [];
  const params = [];
  for (const [name, start] of windows) {
    const cap = name[0].toUpperCase() + name.slice(1);
    const dateKey = toLocalDateKey(start);
    columns.push(
      `COALESCE(SUM(CASE WHEN dateKey >= ? THEN inputTokens ELSE 0 END), 0) AS in${cap}`,
      `COALESCE(SUM(CASE WHEN dateKey >= ? THEN outputTokens ELSE 0 END), 0) AS out${cap}`,
      `COALESCE(SUM(CASE WHEN dateKey >= ? THEN requests ELSE 0 END), 0) AS req${cap}`,
      `COALESCE(SUM(CASE WHEN dateKey >= ? THEN cost ELSE 0 END), 0) AS cost${cap}`,
      `COALESCE(SUM(CASE WHEN dateKey >= ? THEN unknownCostRequests ELSE 0 END), 0) AS unk${cap}`
    );
    params.push(dateKey, dateKey, dateKey, dateKey, dateKey);
  }
  const row = db.get(
    `SELECT ${columns.join(", ")}
     FROM usageWindowLedger WHERE scopeKey = ? AND ledgerVersion = ?`,
    [...params, scopeKey, USAGE_WINDOW_LEDGER_VERSION]
  );
  for (const [name] of windows) {
    const cap = name[0].toUpperCase() + name.slice(1);
    totals[name] = {
      inputTokens: readNumber(row?.[`in${cap}`]),
      outputTokens: readNumber(row?.[`out${cap}`]),
      requests: readNumber(row?.[`req${cap}`]),
      cost: readNumber(row?.[`cost${cap}`]),
      unknownCostRequests: readNumber(row?.[`unk${cap}`]),
    };
  }
  return totals;
}

/** Committed tokens already folded for one local day. History still holds the rest. */
export function preservedCommittedTokens(db, scopeKey, dayStartIso) {
  if (!scopeKey) return 0;
  const row = db.get(
    `SELECT COALESCE(SUM(committedTokens), 0) AS committedTokens
     FROM usageWindowLedger WHERE scopeKey = ? AND dateKey = ? AND ledgerVersion = ?`,
    [scopeKey, toLocalDateKey(dayStartIso), USAGE_WINDOW_LEDGER_VERSION]
  );
  return readNumber(row?.committedTokens);
}

/**
 * Apply a settlement or retraction to a day retention already folded.
 * Missing rows are left missing: an explicit reset removed that day, and
 * inserting it again would put the reset usage back.
 */
export function adjustPreservedWindow(db, scopeKey, dateKey, delta) {
  if (!scopeKey || !dateKey) return 0;
  const result = db.run(
    `UPDATE usageWindowLedger SET
       inputTokens = inputTokens + ?,
       outputTokens = outputTokens + ?,
       requests = requests + ?,
       cost = cost + ?,
       unknownCostRequests = unknownCostRequests + ?,
       committedTokens = committedTokens + ?
     WHERE scopeKey = ? AND dateKey = ? AND ledgerVersion = ?`,
    [
      readNumber(delta.inputTokens), readNumber(delta.outputTokens), readNumber(delta.requests),
      readNumber(delta.cost), readNumber(delta.unknownCostRequests), readNumber(delta.committedTokens),
      scopeKey, dateKey, USAGE_WINDOW_LEDGER_VERSION,
    ]
  );
  return Number(result?.changes) || 0;
}

/**
 * Drop preserved accounting that an explicit history reset just removed.
 * A null cutoff clears every day. A rolling cutoff removes later local days,
 * and removes the cutoff's own day when its compacted range extends past the
 * cutoff. That day cannot be split, so spend earlier on it is removed too.
 * Days entirely older than the cutoff stay.
 */
export function clearPreservedLedger(db, cutoffMs = null) {
  lockUsageWrite(db);
  const cutoff = cutoffMs == null ? null : new Date(cutoffMs);
  if (cutoff && !Number.isFinite(cutoff.getTime())) throw new RangeError("Invalid reset cutoff");
  const cutoffKey = cutoff ? toLocalDateKey(cutoff) : null;
  const removed = new Set(db.all(
    `SELECT scopeKey, dateKey FROM usageWindowLedger${cutoff ? " WHERE dateKey > ? OR (dateKey = ? AND coveredUntil > ?)" : ""}`,
    cutoff ? [cutoffKey, cutoffKey, cutoff.toISOString()] : []
  ).map((row) => `${row.scopeKey}\0${row.dateKey}`));
  // Receipts must retain lifetime correction and idempotency, but lose their
  // allowance membership when reset removes that bucket. Otherwise an old job
  // could mutate a new bucket created for the same key/day after the reset.
  // Portable JSON parsing keeps SQLite and Postgres on the same code path.
  for (const row of db.all(`SELECT key, value FROM kv WHERE scope = 'usageEventReceipts' AND value <> '1'`)) {
    const receipt = parseJson(row.value, null);
    if (receipt?.state !== "accepted" || !receipt.dateKey ||
        !removed.has(`${receipt.apiKeyId}\0${receipt.dateKey}`)) continue;
    delete receipt.dateKey;
    db.run(`UPDATE kv SET value = ? WHERE scope = 'usageEventReceipts' AND key = ?`,
      [JSON.stringify(receipt), row.key]);
  }
  if (cutoffMs == null) {
    db.run(`DELETE FROM usageWindowLedger`);
    return;
  }
  db.run(`DELETE FROM usageWindowLedger WHERE dateKey > ?`, [cutoffKey]);
  db.run(
    `DELETE FROM usageWindowLedger WHERE dateKey = ? AND coveredUntil > ?`,
    [cutoffKey, cutoff.toISOString()]
  );
}
