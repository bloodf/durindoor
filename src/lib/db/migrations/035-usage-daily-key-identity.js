import { addLocalCalendarDays, localDateFromKey } from "../../usagePeriods.js";
import { lockUsageIdentityRewrite, usageKeyIdentity, usageKeyStatsKey } from "../helpers/apiKeyAttribution.js";
import { addCostSplit, addToCounter } from "../helpers/usageCounters.js";
import { parseJson, stringifyJson } from "../helpers/jsonCol.js";
import { tableColumnNames } from "../helpers/tableColumns.js";
import { readLegacyUsageDailyData } from "../helpers/usageDailyRollups.js";

const PAGE_SIZE = 100;
const contextKey = (secret, provider, model) => JSON.stringify([secret, provider || "", model || ""]);

function migrateDay(db, row, hasHistory, hasKeys) {
  const day = parseJson(row.data, {});
  const buckets = Object.entries(day?.byApiKey || {});
  const legacy = buckets.filter(([key, bucket]) => bucket?.apiKey &&
    key !== usageKeyStatsKey(bucket.apiKey, bucket.rawModel, bucket.provider));
  if (!legacy.length) return;

  const recorded = new Map();
  let start;
  try { start = localDateFromKey(row.dateKey); } catch { /* Preserve counters for malformed legacy dates. */ }
  if (hasHistory && start) {
    const end = addLocalCalendarDays(start, 1);
    // The retained ID can identify a rotated secret. Scope to the original
    // day/model/provider so reuse elsewhere cannot reassign the archived bucket.
    const dims = "apiKey, COALESCE(provider, ''), COALESCE(model, '')";
    let cursor = [];
    for (;;) {
      const page = db.all(`SELECT apiKey, COALESCE(provider, '') AS provider, COALESCE(model, '') AS model,
        MIN(apiKeyId) AS resolvedId, COUNT(DISTINCT apiKeyId) AS identities
        FROM usageHistory WHERE timestamp >= ? AND timestamp < ? AND apiKey IS NOT NULL AND apiKeyId IS NOT NULL
        ${cursor.length ? `AND (${dims}) > (?, ?, ?)` : ""}
        GROUP BY 1, 2, 3 ORDER BY 1, 2, 3 LIMIT ${PAGE_SIZE}`,
      [start.toISOString(), end.toISOString(), ...cursor]);
      for (const item of page) {
        recorded.set(contextKey(item.apiKey, item.provider, item.model), Number(item.identities) === 1 ? item.resolvedId : null);
      }
      if (page.length < PAGE_SIZE) break;
      const last = page.at(-1);
      cursor = [last.apiKey, last.provider, last.model];
    }
  }

  for (const [key, bucket] of legacy) {
    const { apiKey, provider, rawModel } = bucket;
    const context = contextKey(apiKey, provider, rawModel);
    const id = recorded.has(context) ? recorded.get(context)
      : hasKeys && provider !== "mcp-gateway" ? db.get("SELECT id FROM apiKeys WHERE key = ?", [apiKey])?.id : null;
    const identity = usageKeyIdentity(id, apiKey, provider);
    const destination = usageKeyStatsKey(identity, rawModel, provider);
    delete day.byApiKey[key];
    if (Object.hasOwn(day.byApiKey, destination)) {
      addToCounter(day.byApiKey, destination, { ...bucket, requests: bucket.requests ?? 0 });
    } else {
      const migrated = { ...bucket, apiKey: identity };
      // Legacy buckets may have a cost but no explicit unsplit accumulator yet.
      if (bucket.inputCost == null && !bucket.unsplit) addCostSplit(migrated, bucket);
      day.byApiKey[destination] = migrated;
    }
  }
  db.run("UPDATE usageDaily SET data = ? WHERE dateKey = ?", [stringifyJson(day), row.dateKey]);
}

const migration = {
  version: 35,
  name: "usage-daily-key-identity",
  up(db) {
    if (!tableColumnNames(db, "usageDaily").size) return;
    lockUsageIdentityRewrite(db);
    const hasHistory = tableColumnNames(db, "usageHistory").has("apiKeyId");
    const hasKeys = tableColumnNames(db, "apiKeys").has("key");
    // A single day's JSON can exceed the 32 MiB PostgreSQL sync bridge limit;
    // select only the key first and read bounded character slices on PG.
    let after = null;
    for (;;) {
      const row = db.get(
        `SELECT dateKey FROM usageDaily ${after === null ? "" : "WHERE dateKey > ?"} ORDER BY dateKey LIMIT 1`,
        after === null ? [] : [after],
      );
      if (!row) break;
      const data = readLegacyUsageDailyData(db, row.dateKey);
      migrateDay(db, { dateKey: row.dateKey, data }, hasHistory, hasKeys);
      after = row.dateKey;
    }
  },
};

export default migration;
