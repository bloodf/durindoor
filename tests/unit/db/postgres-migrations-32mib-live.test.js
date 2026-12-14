// Opt-in live PostgreSQL test validating that migrations and totals backfill
// helpers survive > 32 MiB synthetic `usageHistory.meta` and `usageDaily.data`
// payloads while preserving totals, history, and pgAdapter's 32 MiB transport
// limit. Skips when DURINDOOR_TEST_PG_URL is unset; fails loudly if broken.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fork } from "node:child_process";
import pg from "pg";
import { build } from "esbuild";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const adminUrl = process.env.DURINDOOR_TEST_PG_URL;
const repo = fileURLToPath(new URL("../../../", import.meta.url));
const databaseName = `dd_pg_32mib_${process.pid}_${Date.now()}`;

const KEY_A = { id: "key-alpha", secret: "sk-live-32mib-alpha" };
const KEY_B = { id: "key-beta", secret: "sk-live-32mib-beta" };
const TS = "2026-10-19T12:00:00.000Z";

let admin;
let sql;
let dbUrl;
let tmpRoot;
let bundleDir;
let workerEntry;
let databaseCreated = false;
const workers = new Set();

async function spawnWorker(label, bootstrapVersion = 25) {
  const home = fs.mkdtempSync(path.join(tmpRoot, `${label}-`));
  const child = fork(workerEntry, [], {
    cwd: repo,
    execArgv: [],
    env: {
      PATH: process.env.PATH,
      HOME: home,
      DATA_DIR: path.join(home, "data"),
      TMPDIR: tmpRoot,
      LANG: "C",
      LC_ALL: "C",
      TZ: "UTC",
      DURINDOOR_DATABASE_ENGINE: "postgres",
      DURINDOOR_PG_URL: dbUrl,
      DURINDOOR_TEST_BOOTSTRAP_VERSION: String(bootstrapVersion),
    },
    stdio: ["ignore", "pipe", "pipe", "ipc"],
  });
  const state = { child, stderr: "", pending: new Map(), next: 0 };
  workers.add(state);
  child.stderr.on("data", (chunk) => { state.stderr += chunk; });

  let settleReady;
  let failReady;
  state.ready = new Promise((resolve, reject) => {
    settleReady = resolve;
    failReady = reject;
  });
  state.exited = new Promise((resolve) => { state.settleExit = resolve; });

  child.on("message", (msg) => {
    if (msg.ready) {
      settleReady(msg);
      return;
    }
    const pending = state.pending.get(msg.id);
    if (!pending) return;
    state.pending.delete(msg.id);
    if (msg.ok) pending.resolve(msg.value);
    else pending.reject(new Error(msg.error));
  });
  child.once("error", (err) => {
    failReady(err);
    for (const p of state.pending.values()) p.reject(err);
    state.pending.clear();
  });
  child.once("exit", (code, signal) => {
    state.settleExit({ code, signal });
    const err = new Error(`worker exited (${code}/${signal}): ${state.stderr}`);
    failReady(err);
    for (const p of state.pending.values()) p.reject(err);
    state.pending.clear();
  });

  state.identity = await state.ready;
  state.call = (action, args) => new Promise((resolve, reject) => {
    const id = ++state.next;
    state.pending.set(id, { resolve, reject });
    child.send({ id, action, args });
  });
  return state;
}

async function closeWorker(state) {
  if (!state || !workers.has(state)) return;
  workers.delete(state);
  try { await state.call("close"); } catch { /* already exited */ }
  await Promise.race([state.exited, new Promise((r) => setTimeout(r, 3000))]);
  if (state.child.exitCode === null) state.child.kill("SIGKILL");
}

describe.skipIf(!adminUrl)("PostgreSQL migrations and backfill helpers above the 32 MiB transport limit", () => {
  beforeAll(async () => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "dd-pg-32mib-"));
    const cache = path.join(repo, "node_modules/.cache");
    fs.mkdirSync(cache, { recursive: true });
    bundleDir = fs.mkdtempSync(path.join(cache, "pg-32mib-worker-"));
    workerEntry = path.join(bundleDir, "worker.mjs");
    const realtimeConfig = path.join(bundleDir, "realtimeConfig.cjs");
    fs.copyFileSync(path.join(repo, "src/shared/utils/realtimeConfig.js"), realtimeConfig);

    await build({
      entryPoints: [path.join(repo, "tests/fixtures/postgres-32mib-migration-worker.mjs")],
      outfile: workerEntry,
      bundle: true,
      platform: "node",
      format: "esm",
      packages: "external",
      banner: {
        js: 'import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);',
      },
      alias: { "@": path.join(repo, "src"), "open-sse": path.join(repo, "open-sse") },
      plugins: [{
        name: "shared-commonjs-source",
        setup(b) {
          b.onResolve({ filter: /realtimeConfig\.js$/ }, () => ({ path: realtimeConfig }));
        },
      }],
    });

    admin = new pg.Client({ connectionString: adminUrl, connectionTimeoutMillis: 5000 });
    await admin.connect();
    await admin.query(`CREATE DATABASE ${databaseName}`);
    databaseCreated = true;
    const target = new URL(adminUrl);
    target.pathname = `/${databaseName}`;
    dbUrl = target.toString();
    sql = new pg.Client({ connectionString: dbUrl });
    await sql.connect();
  }, 60_000);

  afterAll(async () => {
    for (const w of workers) w.child.kill("SIGKILL");
    workers.clear();
    try { await sql?.end(); } catch { /* noop */ }
    if (databaseCreated) {
      try { await admin?.query(`DROP DATABASE IF EXISTS ${databaseName}`); } catch { /* noop */ }
    }
    try { await admin?.end(); } catch { /* noop */ }
    try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch { /* noop */ }
    try { fs.rmSync(bundleDir, { recursive: true, force: true }); } catch { /* noop */ }
  });

  it("migrates v25 to latest and runs backfills on > 36 MiB usageHistory.meta and > 33 MiB usageDaily.data while preserving the 32 MiB limit", async () => {
    const state = await spawnWorker("v25-upgrade", 25);
    try {
      expect(state.identity.driver).toBe("pg");

      // Simulate pre-v26 installation (like 4.11.0): drop unknownCostRequests so
      // migration 026 truly adds and backfills it from scratch.
      await sql.query(`ALTER TABLE "apiKeyUsageTotals" DROP COLUMN IF EXISTS "unknownCostRequests"`);
      await sql.query(`ALTER TABLE "usageHistory" DROP COLUMN IF EXISTS "apiKeyId"`);

      await sql.query(
        `INSERT INTO "apiKeys"("id","key","name","isActive","allowedCombos","createdAt")
         VALUES ($1,$2,'Alpha',1,'[]',$5), ($3,$4,'Beta',1,'[]',$5)`,
        [KEY_A.id, KEY_A.secret, KEY_B.id, KEY_B.secret, TS],
      );
      await sql.query(
        `INSERT INTO "apiKeyUsageTotals"("apiKeyId","totalTokens","totalCost","totalRequests","updatedAt")
         VALUES ($1, 500, 1.25, 10, $2)`,
        [KEY_A.id, TS],
      );

      // Seed > 36 MiB of synthetic usageHistory.meta across 40 rows (~950 KiB each),
      // exercising every edge case alongside huge payloads.
      const pad950k = "x".repeat(950 * 1024);
      const pad100k = "y".repeat(100 * 1024);
      const rows = [];

      // 36 priced rows on KEY_A with large normal metadata (~34.2 MiB): priced (0 unknown)
      for (let i = 0; i < 36; i += 1) {
        rows.push([KEY_A.secret, "openai", "ok", 10, 5, 0.05, JSON.stringify({ costStatus: "known", pad: pad950k })]);
      }
      // 2 legacy priced rows on KEY_A with large unknown metadata (~1.9 MiB): +2 unknown
      rows.push([KEY_A.secret, "openai", "ok", 10, 5, 0, JSON.stringify({ costStatus: "unknown", escaped: "\u0000\ud800", pad: pad950k })]);
      rows.push([KEY_A.secret, "openai", "ok", 10, 5, 0.1, `{"\\u0063ostStatus":"\\u0075nknown","pad":"${pad950k}"}`]);
      // 1 NULL-cost row on KEY_A: +1 unknown
      rows.push([KEY_A.secret, "openai", "ok", 10, 5, null, JSON.stringify({ pad: pad100k })]);
      // 1 MCP error row on KEY_A with NULL cost & unknown meta: exempt (+0)
      rows.push([KEY_A.secret, "mcp-gateway", "error", 10, 5, null, JSON.stringify({ costStatus: "unknown", pad: pad100k })]);
      // Edge cases on KEY_A that MUST NOT count as unknown:
      rows.push([KEY_A.secret, "openai", "ok", 10, 5, 0.02, `{broken-${pad100k}`]);
      rows.push([KEY_A.secret, "openai", "ok", 10, 5, 0.02, "null"]);
      rows.push([KEY_A.secret, "openai", "ok", 10, 5, 0.02, "[]"]);
      rows.push([KEY_A.secret, "openai", "ok", 10, 5, 0.02, JSON.stringify({ costStatus: 123 })]);
      rows.push([KEY_A.secret, "openai", "ok", 10, 5, 0.02, JSON.stringify({ costStatus: ["unknown"] })]);
      rows.push([KEY_A.secret, "openai", "ok", 10, 5, 0.02, `{"costStatus":"unknown","costStatus":"known","pad":"${pad100k}"}`]);
      // KEY_B: 1 legacy unknown row + 1 NULL cost row = 2 unknown
      rows.push([KEY_B.secret, "openai", "ok", 20, 10, 0, JSON.stringify({ costStatus: "unknown", escaped: "\u0000\ud800", pad: pad950k })]);
      rows.push([KEY_B.secret, "openai", "ok", 20, 10, null, "{broken"]);

      for (const [secret, provider, status, pt, ct, cost, meta] of rows) {
        await sql.query(
          `INSERT INTO "usageHistory"("timestamp","provider","model","apiKey","promptTokens","completionTokens","cost","status","tokens","meta")
           VALUES ($1,$2,'gpt-5',$3,$4,$5,$6,$7,$8,$9)`,
          [TS, provider, secret, pt, ct, cost, status, JSON.stringify({ prompt_tokens: pt, completion_tokens: ct, pad: pad950k }), meta],
        );
      }

      // Also seed a single > 33 MiB usageDaily.data row to prove 035 + 037 handle it.
      const bigBucketPad = "z".repeat(33 * 1024 * 1024);
      const legacyDayJson = JSON.stringify({
        total: { requests: 1, promptTokens: 10, completionTokens: 5, cost: 0.05 },
        byApiKey: {
          [`${KEY_A.secret}:gpt-5`]: {
            apiKey: KEY_A.secret,
            rawModel: "gpt-5",
            provider: "openai",
            requests: 1,
            promptTokens: 10,
            completionTokens: 5,
            cost: 0.05,
            note: bigBucketPad,
          },
        },
      });
      await sql.query(
        `INSERT INTO "usageDaily"("dateKey","data") VALUES ('2026-10-19', $1)
         ON CONFLICT ("dateKey") DO UPDATE SET data = excluded.data`,
        [legacyDayJson],
      );

      const byteCheck = (await sql.query(
        `SELECT SUM(OCTET_LENGTH(meta))::bigint AS meta_bytes, COUNT(*)::int AS row_count FROM "usageHistory"`,
      )).rows[0];
      expect(Number(byteCheck.meta_bytes)).toBeGreaterThan(36 * 1024 * 1024);
      expect(byteCheck.row_count).toBe(rows.length);

      // Negative controls: prove the 32 MiB transport limit is still enforced and
      // that the synthetic dataset genuinely triggers it on unbounded reads.
      await expect(state.call("unboundedMetaQuery")).rejects.toThrow("exceeds the 32 MiB transport limit");
      await expect(state.call("unboundedDailyQuery")).rejects.toThrow("exceeds the 32 MiB transport limit");

      // Run full PG migration chain from v25 -> latest (v42) including 026, 028, 030, 033, 035, 036, 037, 042.
      const migResult = await state.call("migrateAll");
      expect(migResult.from).toBe(25);
      expect(migResult.to).toBeGreaterThanOrEqual(42);
      expect(migResult.applied).toBeGreaterThan(0);

      // Existing totals on KEY_A must be preserved; unknownCostRequests must equal 3 (KEY_A) and 2 (KEY_B).
      const afterMig = await state.call("totals");
      expect(afterMig.map((r) => ({
        apiKeyId: r.apiKeyId,
        totalTokens: Number(r.totalTokens),
        totalCost: Number(r.totalCost),
        totalRequests: Number(r.totalRequests),
        unknownCostRequests: Number(r.unknownCostRequests),
      }))).toEqual([
        { apiKeyId: KEY_A.id, totalTokens: 500, totalCost: 1.25, totalRequests: 10, unknownCostRequests: 3 },
        { apiKeyId: KEY_B.id, totalTokens: 0, totalCost: 0, totalRequests: 0, unknownCostRequests: 2 },
      ]);

      // History row count and total meta bytes must remain 100% preserved.
      const afterHistory = (await sql.query(
        `SELECT SUM(OCTET_LENGTH(meta))::bigint AS meta_bytes, COUNT(*)::int AS row_count FROM "usageHistory"`,
      )).rows[0];
      expect(afterHistory.row_count).toBe(rows.length);
      expect(Number(afterHistory.meta_bytes)).toBe(Number(byteCheck.meta_bytes));

      // usageDaily must have been cleanly converted into usageDailyRollups by 035 + 037.
      expect((await sql.query(`SELECT COUNT(*)::int AS n FROM "usageDaily"`)).rows[0].n).toBe(0);
      expect((await sql.query(`SELECT COUNT(*)::int AS n FROM "usageDailyRollups" WHERE "dateKey" = '2026-10-19'`)).rows[0].n)
        .toBeGreaterThan(0);

      // Verify ensureAndBackfillApiKeyUsageTotals and backfillApiKeyUsageTotals on the > 36 MiB dataset.
      // Raise KEY_A's durable unknownCostRequests to 9 first to prove monotonicity is preserved.
      await sql.query(`UPDATE "apiKeyUsageTotals" SET "unknownCostRequests" = 9 WHERE "apiKeyId" = $1`, [KEY_A.id]);

      await state.call("legacyBackfill");
      const afterLegacy = await state.call("totals");
      expect(afterLegacy.map((r) => ({
        apiKeyId: r.apiKeyId,
        totalTokens: Number(r.totalTokens),
        totalRequests: Number(r.totalRequests),
        unknownCostRequests: Number(r.unknownCostRequests),
      }))).toEqual([
        { apiKeyId: KEY_A.id, totalTokens: 45 * 15, totalRequests: 45, unknownCostRequests: 9 },
        { apiKeyId: KEY_B.id, totalTokens: 2 * 30, totalRequests: 2, unknownCostRequests: 2 },
      ]);

      await state.call("currentBackfill", "overwrite");
      const afterCurrent = await state.call("totals");
      expect(afterCurrent.map((r) => ({
        apiKeyId: r.apiKeyId,
        totalTokens: Number(r.totalTokens),
        totalRequests: Number(r.totalRequests),
        unknownCostRequests: Number(r.unknownCostRequests),
      }))).toEqual([
        { apiKeyId: KEY_A.id, totalTokens: 45 * 15, totalRequests: 45, unknownCostRequests: 9 },
        { apiKeyId: KEY_B.id, totalTokens: 2 * 30, totalRequests: 2, unknownCostRequests: 2 },
      ]);
      // Exercise both shared backfill callers and the 036 rewrite on the real
      // PG adapter. Key secrets are unique by schema, so an ambiguous match
      // cannot be seeded. Include an already-bound row pointing elsewhere.
      const start = 2_000_000;
      await sql.query(`INSERT INTO "usageHistory"(id, timestamp, "apiKey")
        SELECT n, $1, $2 FROM generate_series($3::int, $3::int + 999) n`,
        [TS, KEY_A.secret, start]);
      const unknown = "SYNTHETIC-unmatched";
      const digest = "hmac:" + "a".repeat(64);
      const cases = [
        [0, KEY_A.secret, null, null],
        [-1, KEY_A.secret, null, null],
        [start + 1000, KEY_A.secret, KEY_B.id, null],
        [start + 1001, unknown, null, null],
        [start + 1002, unknown, KEY_B.id, "mcp-gateway"],
        [start + 1003, digest, null, "mcp-gateway"],
      ];
      for (const [id, key, keyId, provider] of cases) {
        await sql.query(`INSERT INTO "usageHistory"(id, timestamp, "apiKey", "apiKeyId", provider)
          VALUES ($1, $2, $3, $4, $5)`, [id, TS, key, keyId, provider]);
      }
      expect(await state.call("backfillStableIds")).toBe(1000);
      expect(await state.call("backfillStableIds")).toBe(0);
      // Rows admitted between 033 and 036 can still lack an id. A normal
      // row binds on the secret while the same MCP credential is hashed.
      await sql.query(`INSERT INTO "usageHistory"(id, timestamp, "apiKey", provider)
        VALUES ($1, $2, $3, NULL), ($4, $2, $3, 'mcp-gateway')`,
        [start + 1004, TS, KEY_A.secret, start + 1005]);
      const hashedUnknown = await state.call("rewriteCredentials", unknown);
      const hashedMcp = await state.call("rewriteCredentials", KEY_A.secret);
      const rowsAfterRetry = (await sql.query(`SELECT id::int, "apiKey", "apiKeyId"
        FROM "usageHistory" WHERE id <= 0 OR id >= $1 ORDER BY id`, [start + 1000])).rows;
      expect(rowsAfterRetry).toEqual([
        { id: -1, apiKey: KEY_A.secret, apiKeyId: null },
        { id: 0, apiKey: KEY_A.secret, apiKeyId: null },
        { id: start + 1000, apiKey: null, apiKeyId: KEY_B.id },
        { id: start + 1001, apiKey: hashedUnknown, apiKeyId: null },
        { id: start + 1002, apiKey: hashedUnknown, apiKeyId: KEY_B.id },
        { id: start + 1003, apiKey: digest, apiKeyId: null },
        { id: start + 1004, apiKey: null, apiKeyId: KEY_A.id },
        { id: start + 1005, apiKey: hashedMcp, apiKeyId: null },
      ]);
      expect((await sql.query(`SELECT count(*)::int AS n FROM "usageHistory"
        WHERE id BETWEEN $1 AND $2 AND "apiKey" IS NULL AND "apiKeyId" = $3`,
        [start, start + 999, KEY_A.id])).rows[0].n).toBe(1000);
    } finally {
      await closeWorker(state);
    }
  }, 120_000);
});
