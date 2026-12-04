import { TABLES, buildCreateTableSql } from "../schema.js";
import { translateCreateTable } from "../dialects/postgres/translate.js";

// Additive only. Old binaries ignore this table. No credential, API-key, or
// provider secret is read or rewritten; shadow keys are created on first use.
// Every binding column, including the expiry baseline and ceiling, is NOT NULL
// and validated on read, so an inconsistent binding denies rather than admits.
const TABLES_TO_CREATE = ["entraPrincipals"];

const migration = {
  version: 41,
  name: "entra-principals",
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
