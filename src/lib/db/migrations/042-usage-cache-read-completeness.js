import { pgHistoryTokensProjection, readHistoryText } from "../helpers/historyText.js";
import { tableColumnNames } from "../helpers/tableColumns.js";
import { parseJson } from "../helpers/jsonCol.js";
import { retainedCacheReadCompleteness } from "./usage-token-columns.js";

// Cache-read completeness beside the existing token columns. Additive and
// nullable: `cachedTokens` keeps its `REAL NOT NULL DEFAULT 0` shape, and this
// flag only records whether that number was reported by the upstream at all.
//
// No value is invented. A row written before this column existed is unknown
// (NULL) unless its retained `tokens` JSON proves otherwise — see
// retainedCacheReadCompleteness(). Older binaries ignore the column and keep
// writing coalesced counts; they simply cannot mark them known.
const migration = {
  version: 42,
  name: "usage-cache-read-completeness",
  up(db) {
    const pg = db.driver === "pg";
    const columns = tableColumnNames(db, "usageHistory");
    if (!columns.size) return;
    if (!columns.has("cachedTokensComplete")) {
      db.exec(`ALTER TABLE "usageHistory" ADD COLUMN "cachedTokensComplete" INTEGER`);
    }
    // Row-at-a-time is microseconds on SQLite but a round trip per row through
    // the synchronous worker bridge on PostgreSQL, which is an outage at this
    // table's size. Batch the PG writes into one statement per page; SQLite
    // keeps the simple path because `UPDATE ... FROM (VALUES ...)` with column
    // aliases is not dependable across its adapter fallbacks.
    const writePage = (rows) => {
      const provable = rows
        .map((row) => {
          const tokens = pg && Number(row.largeTokens) === 1
            ? readHistoryText(db, "tokens", "id", row.id)
            : row.tokens;
          return { id: row.id, flag: retainedCacheReadCompleteness(parseJson(tokens)) };
        })
        .filter((row) => row.flag !== null);
      if (!provable.length) return;
      if (!pg) {
        for (const row of provable) {
          db.run(`UPDATE "usageHistory" SET "cachedTokensComplete" = ? WHERE id = ? AND "cachedTokensComplete" IS NULL`, [row.flag, row.id]);
        }
        return;
      }
      db.run(
        `UPDATE "usageHistory" AS t SET "cachedTokensComplete" = v."cachedTokensComplete" ` +
        `FROM (VALUES ${provable.map(() => `(CAST(? AS BIGINT), CAST(? AS INTEGER))`).join(", ")}) AS v(id, "cachedTokensComplete") ` +
        `WHERE t.id = v.id AND t."cachedTokensComplete" IS NULL`,
        provable.flatMap((row) => [row.id, row.flag])
      );
    };
    let lastId = 0;
    for (;;) {
      const rows = db.all(
        `SELECT id, ${pg ? pgHistoryTokensProjection : "tokens"} FROM "usageHistory" WHERE id > ? AND "cachedTokensComplete" IS NULL ORDER BY id LIMIT 500`,
        [lastId]
      );
      if (!rows.length) break;
      writePage(rows);
      lastId = rows[rows.length - 1].id;
    }
  },
};

export default migration;
