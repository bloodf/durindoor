import { pgHistoryTokensProjection, readHistoryText } from "./historyText.js";
import { getCommittedTokenCount } from "./committedTokens.js";
import { parseJson } from "./jsonCol.js";
import { tableColumnNames } from "./tableColumns.js";
import { apiKeyUsageScope } from "./apiKeyAttribution.js";

export { tableColumnNames };

const HISTORY_PAGE_SIZE = 500;

export function ensureApiKeyUsageTotalsTable(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS apiKeyUsageTotals (
      apiKeyId TEXT PRIMARY KEY REFERENCES apiKeys(id) ON DELETE CASCADE,
      totalTokens INTEGER NOT NULL DEFAULT 0,
      totalCost REAL NOT NULL DEFAULT 0,
      totalRequests INTEGER NOT NULL DEFAULT 0,
      updatedAt TEXT
    )
  `);
}

// NULL delegates to the JS parser. JSONB rejects some valid JSON texts,
// including objects with an escaped NUL in an unrelated field.
export function pgUnknownCostMetaPredicate(col = "meta") {
  return `CASE WHEN pg_input_is_valid(${col}, 'jsonb')
    THEN COALESCE(((${col})::jsonb -> 'costStatus') = '"unknown"'::jsonb, FALSE)
    ELSE NULL END`;
}

/**
 * Add legacy metadata-flagged unknown-cost counts (`cost IS NOT NULL` and
 * `meta.costStatus === "unknown"`) into `counts` (`Map<apiKeyId, number>`).
 *
 * On PostgreSQL, aggregates per key inside the database so `usageHistory.meta`
 * never crosses the 32 MiB sync-worker transport limit. On SQLite, reads
 * bounded keyset pages when `usageHistory.id` is available.
 */
export function collectUnknownCostCountsFromMeta(db, counts, { join, eligibility = "", historyColumns = null }) {
  const cols = historyColumns || tableColumnNames(db, "usageHistory");
  if (!cols.has("meta")) return counts;

  if (db.driver === "pg") {
    const rows = db.all(`
      SELECT k.id AS "apiKeyId", COUNT(h.id) AS "unknownCostRequests"
      FROM "apiKeys" k
      JOIN "usageHistory" h ON ${join}
      WHERE h.cost IS NOT NULL AND h.meta IS NOT NULL ${eligibility}
        AND ${pgUnknownCostMetaPredicate("h.meta")}
      GROUP BY k.id
    `);
    for (const row of rows) {
      counts.set(row.apiKeyId, (counts.get(row.apiKeyId) || 0) + (Number(row.unknownCostRequests) || 0));
    }
    // JSONB cannot represent every JavaScript JSON value. Fetch only these
    // exceptional rows in bounded slices and apply the historical JS rule.
    let lastId = null;
    for (;;) {
      const page = db.all(
        `SELECT h.id AS "historyId", k.id AS "apiKeyId"
         FROM "apiKeys" k JOIN "usageHistory" h ON ${join}
         WHERE h.cost IS NOT NULL AND h.meta IS NOT NULL ${eligibility}
           AND NOT pg_input_is_valid(h.meta, 'jsonb')
           ${lastId === null ? "" : "AND h.id > ?"}
         ORDER BY h.id LIMIT ${HISTORY_PAGE_SIZE}`,
        lastId === null ? [] : [lastId],
      );
      for (const row of page) {
        if (parseJson(readHistoryText(db, "meta", "id", row.historyId))?.costStatus === "unknown") {
          counts.set(row.apiKeyId, (counts.get(row.apiKeyId) || 0) + 1);
        }
      }
      if (page.length < HISTORY_PAGE_SIZE) break;
      lastId = page[page.length - 1].historyId;
    }
    return counts;
  }

  if (cols.has("id")) {
    let lastId = null;
    for (;;) {
      const pageFilter = lastId === null ? "" : "h.id > ? AND ";
      const params = lastId === null ? [] : [lastId];
      const rows = db.all(
        `SELECT h.id AS "historyId", k.id AS "apiKeyId", h.meta
         FROM "apiKeys" k
         JOIN "usageHistory" h ON ${join}
         WHERE ${pageFilter}h.cost IS NOT NULL AND h.meta IS NOT NULL ${eligibility}
         ORDER BY h.id LIMIT ${HISTORY_PAGE_SIZE}`,
        params,
      );
      if (!rows.length) break;
      for (const row of rows) {
        if (parseJson(row.meta)?.costStatus === "unknown") {
          counts.set(row.apiKeyId, (counts.get(row.apiKeyId) || 0) + 1);
        }
      }
      lastId = rows[rows.length - 1].historyId;
      if (rows.length < HISTORY_PAGE_SIZE) break;
    }
    return counts;
  }

  for (const row of db.all(`
    SELECT k.id AS "apiKeyId", h.meta
    FROM "apiKeys" k
    JOIN "usageHistory" h ON ${join}
    WHERE h.cost IS NOT NULL AND h.meta IS NOT NULL ${eligibility}
  `)) {
    if (parseJson(row.meta)?.costStatus === "unknown") {
      counts.set(row.apiKeyId, (counts.get(row.apiKeyId) || 0) + 1);
    }
  }
  return counts;
}

/**
 * The MCP failure exemption for a usageHistory alias.
 *
 * Only an explicit failed MCP call is exempt: the exact lowercase
 * provider/status pair. Other providers' errors and rows without a provider
 * or status keep counting. History shapes without both attribution columns
 * cannot prove an exemption, so they keep their counts as well.
 */
export function unknownCostEligibilitySql(db, alias = "usageHistory") {
  const columns = tableColumnNames(db, "usageHistory");
  if (!columns.has("provider") || !columns.has("status")) return "";
  return `AND NOT (COALESCE(${alias}.provider, '') = 'mcp-gateway' AND COALESCE(${alias}.status, '') = 'error')`;
}

/**
 * True when the durable totals table carries the unknown-cost column. Older
 * databases reach the rebuild helpers before migration 026 adds it.
 */
export function hasUnknownCostColumn(db) {
  return tableColumnNames(db, "apiKeyUsageTotals").has("unknownCostRequests");
}

/**
 * True when a retained history row represents an unpriced request.
 *
 * Mirrors migration 026: a null cost, or a numeric legacy cost whose
 * metadata marks it unknown. The branches are disjoint, so one row counts
 * once. Malformed metadata is tolerated and counts as a priced request.
 */
export function isUnknownCostRow(row, { hasMeta = true } = {}) {
  if (row.cost === null || row.cost === undefined) return true;
  if (!hasMeta) return false;
  return parseJson(row.meta)?.costStatus === "unknown";
}

/**
 * Rebuild durable per-key totals from retained request history. This is safe to
 * call after legacy JSON import or an older backup import and never mutates the
 * API-key secret used for attribution. Failed MCP calls remain in history for
 * attribution but do not consume key policy totals, including after rebuilds.
 *
 * The unknown-cost count is a lifetime disclosure counter. Retained history
 * proves only a lower bound of it, because pruning and history resets delete
 * rows without touching the durable totals. A rebuild therefore raises that
 * count to the reconstructed bound and never lowers it. The token, cost and
 * request totals keep their existing rebuild-and-replace behaviour.
 */
export function backfillApiKeyUsageTotals(db, { overwrite = false } = {}) {
  ensureApiKeyUsageTotalsTable(db);
  const pg = db.driver === "pg";
  const historyColumns = tableColumnNames(db, "usageHistory");
  const hasId = historyColumns.has("id");
  const hasAttribution = historyColumns.has("provider") && historyColumns.has("status");
  const hasMeta = historyColumns.has("meta");
  const selected = [];
  if (hasId) selected.push("id");
  selected.push("timestamp", "promptTokens", "completionTokens", "cost");
  const locator = hasId ? "id" : "ctid";
  if (pg) {
    // Evaluate unknown-cost metadata inside PostgreSQL so large meta blobs
    // never cross the 32 MiB sync-worker transport boundary.
    if (!hasId) selected.push('ctid::text AS "historyLocator"');
    selected.push(
      pgHistoryTokensProjection,
      hasMeta
        ? `CASE WHEN cost IS NULL THEN 1 WHEN meta IS NULL THEN 0 ELSE (${pgUnknownCostMetaPredicate("meta")})::integer END AS "isUnknownCost"`
        : `CASE WHEN cost IS NULL THEN 1 ELSE 0 END AS "isUnknownCost"`,
    );
  } else {
    selected.push("tokens");
    if (hasMeta) selected.push("meta");
  }
  const eligibility = hasAttribution
    ? `AND NOT (COALESCE(provider, '') = 'mcp-gateway' AND COALESCE(status, '') = 'error')`
    : "";
  const withUnknownCost = hasUnknownCostColumn(db);
  const keys = db.all(`SELECT id, key FROM apiKeys`);
  for (const key of keys) {
    // The rebuild reads the key's rows, not its secret's rows: rows carrying
    // the stable id match directly, legacy rows without one keep their
    // existing scoped association through the secret they stored. The two
    // branches are disjoint, so no row is counted twice.
    const scope = apiKeyUsageScope(db, { apiKeyId: key.id, apiKey: key.key });
    const totals = { totalTokens: 0, totalCost: 0, totalRequests: 0, unknownCostRequests: 0 };
    let latestTimestamp = "";
    const accumulate = (rows) => {
      for (const row of rows) {
        const historyId = hasId ? row.id : row.historyLocator;
        const tokenText = pg && Number(row.largeTokens) === 1
          ? readHistoryText(db, "tokens", locator, historyId)
          : row.tokens;
        let tokens = {};
        try { tokens = tokenText ? JSON.parse(tokenText) : {}; } catch { tokens = {}; }
        totals.totalTokens += getCommittedTokenCount(tokens, row);
        const cost = Number(row.cost);
        totals.totalCost += Number.isFinite(cost) && cost > 0 ? cost : 0;
        totals.totalRequests += 1;
        if (pg && row.isUnknownCost === null) {
          row.meta = readHistoryText(db, "meta", locator, historyId);
        }
        const unknown = pg && row.isUnknownCost !== null
          ? Number(row.isUnknownCost) === 1
          : isUnknownCostRow(row, { hasMeta });
        if (unknown) totals.unknownCostRequests += 1;
        const ts = String(row.timestamp || "");
        if (ts > latestTimestamp) latestTimestamp = ts;
      }
    };
    if (hasId) {
      let lastId = null;
      for (;;) {
        const pageClause = lastId === null ? "" : "AND id > ?";
        const pageParams = lastId === null ? scope.params : [...scope.params, lastId];
        const page = db.all(
          `SELECT ${selected.join(", ")} FROM usageHistory WHERE (${scope.clause}) ${eligibility} ${pageClause} ORDER BY id LIMIT ${HISTORY_PAGE_SIZE}`,
          pageParams,
        );
        if (!page.length) break;
        accumulate(page);
        lastId = page[page.length - 1].id;
        if (page.length < HISTORY_PAGE_SIZE) break;
      }
    } else {
      accumulate(db.all(
        `SELECT ${selected.join(", ")} FROM usageHistory WHERE (${scope.clause}) ${eligibility}`,
        scope.params,
      ));
    }
    const updatedAt = latestTimestamp || null;
    const columns = withUnknownCost
      ? "apiKeyId, totalTokens, totalCost, totalRequests, unknownCostRequests, updatedAt"
      : "apiKeyId, totalTokens, totalCost, totalRequests, updatedAt";
    const values = withUnknownCost
      ? [key.id, totals.totalTokens, totals.totalCost, totals.totalRequests, totals.unknownCostRequests, updatedAt]
      : [key.id, totals.totalTokens, totals.totalCost, totals.totalRequests, updatedAt];
    const conflict = overwrite
      ? `ON CONFLICT(apiKeyId) DO UPDATE SET totalTokens=excluded.totalTokens, totalCost=excluded.totalCost, totalRequests=excluded.totalRequests${
        // The portable monotonic form. A two-argument max() exists in SQLite
        // but not in PostgreSQL, where the column is a bigint.
        withUnknownCost ? ", unknownCostRequests=CASE WHEN apiKeyUsageTotals.unknownCostRequests < excluded.unknownCostRequests THEN excluded.unknownCostRequests ELSE apiKeyUsageTotals.unknownCostRequests END" : ""
      }, updatedAt=excluded.updatedAt`
      : `ON CONFLICT(apiKeyId) DO NOTHING`;
    db.run(
      `INSERT INTO apiKeyUsageTotals(${columns})
       VALUES(${values.map(() => "?").join(", ")})
       ${conflict}`,
      values,
    );
  }
}
