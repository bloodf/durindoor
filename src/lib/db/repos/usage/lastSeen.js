/**
 * Last-seen timestamps per usage dimension (provider, model, account, key,
 * endpoint).
 *
 * Concern boundary: maintenance and reads of the `usageLastSeen` summary and
 * its derivation from usageHistory. Written by the billing ledger and
 * retention inside their transactions, read by reporting.
 *
 * Invariant: all functions are synchronous and use the same key identity as
 * normal writes (`usageKeyIdentity`), so a row that leaves a dimension group
 * (retraction, endpoint enrichment, reset) re-derives that group exactly.
 */
import { upsertUsageLastSeen, usageHistoryKeyColumnsSql, usageKeyIdentity } from "../../helpers/apiKeyAttribution.js";
import { apiKeyIdForSync } from "./keyIdentity.js";

export function upsertLastSeen(db, entry, apiKeyId = entry.apiKeyId || apiKeyIdForSync(db, entry.apiKey)) {
  upsertUsageLastSeen(db, [{
    dateKey: entry.timestamp.slice(0, 10),
    provider: entry.provider || "", model: entry.model || "", connectionId: entry.connectionId || "",
    apiKey: usageKeyIdentity(apiKeyId, entry.apiKey, entry.provider),
    endpoint: entry.endpoint || "", lastUsed: entry.timestamp,
  }]);
}

export function historyLastSeen(db, where, params) {
  return db.all(`SELECT NULLIF(provider, '') AS provider, NULLIF(model, '') AS model,
    NULLIF(connectionId, '') AS connectionId, NULLIF(endpoint, '') AS endpoint,
    ${usageHistoryKeyColumnsSql(db)}, MAX(timestamp) AS timestamp
    FROM usageHistory h WHERE ${where} GROUP BY 1, 2, 3, 4, 5, 6`, params).map((row) => ({
    ...row, apiKey: usageKeyIdentity(row.usageKeyId, row.legacyKey, row.provider),
  }));
}

export function readLastSeen(db, cutoff, end) {
  const endIso = end.toISOString();
  const endDay = endIso.slice(0, 10);
  const startIso = cutoff?.toISOString();
  const startDay = startIso?.slice(0, 10);
  const rows = db.all(`SELECT MAX(lastUsed) AS timestamp,
    NULLIF(provider, '') AS provider, NULLIF(model, '') AS model,
    NULLIF(connectionId, '') AS connectionId, apiKey, NULLIF(endpoint, '') AS endpoint
    FROM usageLastSeen WHERE dateKey < ?${startDay ? " AND dateKey > ?" : ""}
    GROUP BY provider, model, connectionId, apiKey, endpoint`, [endDay, ...(startDay ? [startDay] : [])]);
  // UTC interior days are summarized; only partial boundary days touch history.
  if (startDay && startDay < endDay) {
    for (const row of historyLastSeen(db, "timestamp >= ? AND timestamp < ?",
      [startIso, new Date(Date.parse(`${startDay}T00:00:00.000Z`) + 86400000).toISOString()])) rows.push(row);
  }
  for (const row of historyLastSeen(db, "timestamp >= ? AND timestamp <= ?",
    [startDay === endDay ? startIso : `${endDay}T00:00:00.000Z`, endIso])) rows.push(row);
  return rows;
}

// Re-derive one dimension's last-seen time after a row left it.
export function refreshLastSeenSync(db, row) {
  const day = row.timestamp.slice(0, 10);
  const keyId = row.apiKeyId || apiKeyIdForSync(db, row.apiKey);
  const identity = usageKeyIdentity(keyId, row.apiKey, row.provider);
  const dims = [row.provider || "", row.model || "", row.connectionId || "", row.endpoint || ""];
  db.run(`DELETE FROM usageLastSeen WHERE dateKey = ? AND provider = ? AND model = ?
    AND connectionId = ? AND endpoint = ? AND apiKey = ?`, [day, ...dims, identity]);
  const groups = historyLastSeen(db, `timestamp >= ? AND timestamp < ? AND COALESCE(provider, '') = ?
    AND COALESCE(model, '') = ? AND COALESCE(connectionId, '') = ? AND COALESCE(endpoint, '') = ?`,
    [`${day}T00:00:00.000Z`, new Date(Date.parse(`${day}T00:00:00.000Z`) + 86400000).toISOString(), ...dims]);
  let previous = null;
  for (const group of groups) {
    if (group.apiKey === identity && (!previous || group.timestamp > previous)) previous = group.timestamp;
  }
  if (previous) upsertLastSeen(db, { ...row, timestamp: previous }, keyId);
}
