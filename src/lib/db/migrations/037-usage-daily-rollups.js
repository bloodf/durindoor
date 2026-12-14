import { buildCreateTableSql } from "../schema.js";
import { translateCreateTable } from "../dialects/postgres/translate.js";
import { tableColumnNames } from "../helpers/tableColumns.js";
import { parseJson } from "../helpers/jsonCol.js";
import {
  insertUsageDailyRollup,
  readLegacyUsageDailyData,
  USAGE_DAILY_ROLLUP_TABLE,
} from "../helpers/usageDailyRollups.js";

// Called inside the migration/import transaction. A blob remains intact
// until its rows have been stored. Failure rolls back both sides and retry
// has no completed blobs left to count twice.
export function convertLegacyUsageDaily(db) {
  if (!tableColumnNames(db, "usageDaily").size) return;
  let after = null;
  for (;;) {
    const row = db.get(`SELECT dateKey FROM usageDaily
      ${after === null ? "" : "WHERE dateKey > ?"} ORDER BY dateKey LIMIT 1`, after === null ? [] : [after]);
    if (!row) return;
    insertUsageDailyRollup(db, row.dateKey, parseJson(readLegacyUsageDailyData(db, row.dateKey), {}) || {});
    db.run("DELETE FROM usageDaily WHERE dateKey = ?", [row.dateKey]);
    after = row.dateKey;
  }
}

const migration = {
  version: 37,
  name: "usage-daily-rollups",
  up(db) {
    const table = "usageDailyRollups";
    const schema = USAGE_DAILY_ROLLUP_TABLE;
    const { createSql, indexSqls } = db.driver === "pg"
      ? translateCreateTable(table, schema)
      : { createSql: buildCreateTableSql(table, schema), indexSqls: schema.indexes };
    db.exec(createSql);
    for (const sql of indexSqls) db.exec(sql);
    convertLegacyUsageDaily(db);
  },
};

export default migration;
