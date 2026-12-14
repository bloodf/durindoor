import { lockUsageIdentityRewrite, usageKeyIdentity } from "../helpers/apiKeyAttribution.js";
import { tableColumnNames } from "../helpers/tableColumns.js";

// Resolve ordinary keys inside PostgreSQL. Only the remaining legacy and MCP
// credentials need the application's keyed digest.
function rewritePostgres(db, hasKeys) {
  db.run(`UPDATE usageHistory SET apiKey = NULL
    WHERE id > 0 AND apiKey IS NOT NULL AND NULLIF(apiKeyId, '') IS NOT NULL
      AND provider IS DISTINCT FROM 'mcp-gateway'`);
  if (hasKeys) {
    db.run(`UPDATE usageHistory AS h SET apiKeyId = k.id, apiKey = NULL
      FROM apiKeys AS k WHERE h.id > 0 AND NULLIF(h.apiKeyId, '') IS NULL
        AND h.apiKey = k.key AND k.id <> '' AND h.provider IS DISTINCT FROM 'mcp-gateway'`);
  }
  let after = 0;
  for (;;) {
    const rows = db.all(`SELECT id, apiKey, apiKeyId, provider FROM usageHistory
      WHERE id > ? AND apiKey IS NOT NULL ORDER BY id LIMIT 500`, [after]);
    if (!rows.length) return;
    const values = [];
    for (const row of rows) {
      const identity = usageKeyIdentity(null, row.apiKey, row.provider) || null;
      const keyId = row.apiKeyId || null;
      if (identity !== row.apiKey || keyId !== row.apiKeyId) {
        values.push([row.id, identity, keyId]);
      }
    }
    if (values.length) {
      const tuples = values.map(() => "(CAST(? AS BIGINT), CAST(? AS TEXT), CAST(? AS TEXT))");
      db.run(`UPDATE usageHistory AS h SET apiKey = v.identity, apiKeyId = v.key_id
        FROM (VALUES ${tuples.join(", ")}) AS v(id, identity, key_id)
        WHERE h.id = v.id`, values.flat());
    }
    after = rows.at(-1).id;
  }
}

// Rewrite bounded pages; existing identity digests are stable on repeated runs.
export default {
  version: 36,
  name: "stop-raw-usage-api-keys",
  up(db) {
    const columns = tableColumnNames(db, "usageHistory");
    if (!columns.has("apiKey") || !columns.has("apiKeyId")) return;
    lockUsageIdentityRewrite(db);
    const hasKeys = tableColumnNames(db, "apiKeys").has("key");
    if (db.driver === "pg") return rewritePostgres(db, hasKeys);
    let after = 0;
    for (;;) {
      const rows = db.all("SELECT id, apiKey, apiKeyId, provider FROM usageHistory WHERE id > ? AND apiKey IS NOT NULL ORDER BY id LIMIT 500", [after]);
      if (!rows.length) break;
      for (const row of rows) {
        const id = row.apiKeyId || (hasKeys && row.provider !== "mcp-gateway" ? db.get("SELECT id FROM apiKeys WHERE key = ?", [row.apiKey])?.id : null);
        const identity = id && row.provider !== "mcp-gateway" ? null : (usageKeyIdentity(null, row.apiKey, row.provider) || null);
        db.run("UPDATE usageHistory SET apiKey = ?, apiKeyId = ? WHERE id = ?", [identity, id || null, row.id]);
      }
      after = rows.at(-1).id;
    }
  },
};
