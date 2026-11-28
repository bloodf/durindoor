import { TABLES, buildCreateTableSql } from "../schema.js";
import { translateCreateTable } from "../dialects/postgres/translate.js";

// Additive only. Old binaries ignore these tables. No credential, API-key,
// or provider secret is read or rewritten. Dropping this file later leaves
// the tables in place; that leftover data is harmless to older code.
const TABLES_TO_CREATE = ["passkeys", "passkeySessionRevocations"];

const migration = {
  version: 40,
  name: "passkeys",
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
