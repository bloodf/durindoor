// Separate OS process using the production synchronous PostgreSQL adapter.
// Bundled with esbuild by tests/unit/db/postgres-migrations-32mib-live.test.js
// so it executes cleanly with empty execArgv against a real PostgreSQL cluster.

const { createPostgresAdapter } = await import("../../src/lib/db/adapters/pgAdapter.js");
const { backfillApiKeyUsageTotals } = await import("../../src/lib/db/helpers/apiKeyUsageTotals.js");
const { ensureAndBackfillApiKeyUsageTotals } = await import("../../src/lib/db/migrations/apiKeyUsageTotalsBackfill.js");
const { applyVersionedMigrations } = await import("../../src/lib/db/migrate.js");
const { PG_MIGRATIONS, bootstrapPgMetaTable } = await import("../../src/lib/db/migrations/postgres/index.js");

const { backfillUsageHistoryApiKeyIds } = await import("../../src/lib/db/migrations/030-usage-history-api-key-id.js");
const { default: stopRawUsageApiKeys } = await import("../../src/lib/db/migrations/036-stop-raw-usage-api-keys.js");
const { usageKeyIdentity } = await import("../../src/lib/db/helpers/apiKeyAttribution.js");
const maxBootstrapVersion = Number(process.env.DURINDOOR_TEST_BOOTSTRAP_VERSION || 25);
const adapter = await createPostgresAdapter({ url: process.env.DURINDOOR_PG_URL });
bootstrapPgMetaTable(adapter);
if (maxBootstrapVersion > 0) {
  applyVersionedMigrations(
    adapter,
    PG_MIGRATIONS.filter((migration) => migration.version <= maxBootstrapVersion),
  );
}

process.send({
  ready: true,
  pid: process.pid,
  driver: adapter.driver,
  backend: adapter.get("SELECT pg_backend_pid() AS pid").pid,
});

process.on("message", async ({ id, action, args }) => {
  try {
    let value;
    if (action === "unboundedMetaQuery") {
      // Negative control: reproduces the pre-fix unbounded meta transfer.
      value = adapter.all(`
        SELECT k.id AS "apiKeyId", h.meta
        FROM "apiKeys" k
        JOIN "usageHistory" h ON h."apiKey" = k.key
        WHERE h.cost IS NOT NULL AND h.meta IS NOT NULL
      `).length;
    } else if (action === "unboundedDailyQuery") {
      // Negative control: reproduces the pre-fix unchunked usageDaily read.
      value = adapter.get(`SELECT "dateKey", data FROM "usageDaily" ORDER BY "dateKey" LIMIT 1`)?.dateKey ?? null;
    } else if (action === "migrateAll") {
      value = applyVersionedMigrations(adapter, PG_MIGRATIONS);
    } else if (action === "legacyBackfill") {
      ensureAndBackfillApiKeyUsageTotals(adapter);
      value = true;
    } else if (action === "currentBackfill") {
      backfillApiKeyUsageTotals(adapter, { overwrite: args === "overwrite" });
      value = true;
    } else if (action === "backfillStableIds") {
      value = backfillUsageHistoryApiKeyIds(adapter);
    } else if (action === "rewriteCredentials") {
      adapter.transaction(() => stopRawUsageApiKeys.up(adapter));
      value = usageKeyIdentity(null, args);
    } else if (action === "totals") {
      value = adapter.all(
        `SELECT "apiKeyId", "totalTokens", "totalCost", "totalRequests", "unknownCostRequests"
         FROM "apiKeyUsageTotals" ORDER BY "apiKeyId"`,
      );
    } else if (action === "close") {
      await adapter.close();
      process.send({ id, ok: true }, () => {
        process.removeAllListeners("message");
        process.disconnect();
      });
      return;
    } else {
      throw new Error(`Unsupported action: ${action}`);
    }
    process.send({ id, ok: true, value });
  } catch (error) {
    process.send({ id, ok: false, error: error.message });
  }
});
