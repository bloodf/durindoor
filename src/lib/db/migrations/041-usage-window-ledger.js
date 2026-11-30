import { TABLES, buildCreateTableSql } from "../schema.js";
import { translateCreateTable } from "../dialects/postgres/translate.js";

// Additive only. Older binaries ignore the table. It holds allowance counts
// for a key id and a local day, never a key secret or a request payload.
const TABLES_TO_CREATE = ["usageWindowLedger"];

const migration = {
  version: 41,
  name: "usage-window-ledger",
  up(db) {
    const pg = db.driver === "pg";
    for (const name of TABLES_TO_CREATE) {
      const def = TABLES[name];
      if (pg) {
        const translated = translateCreateTable(name, def);
        db.exec(translated.createSql);
        for (const indexSql of translated.indexSqls) db.exec(indexSql);
      } else {
        db.exec(buildCreateTableSql(name, def));
        for (const indexSql of def.indexes || []) db.exec(indexSql);
      }
    }
  },
};

export default migration;
