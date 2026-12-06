// Verify schema migration chain runs correctly across versions.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import Database from "better-sqlite3";
import { SCHEMA_VERSION, TABLES, buildCreateTableSql } from "../../src/lib/db/schema.js";

import { disposeLoadedRequestDetailsRepo } from "../utils/requestDetailsCleanup.js";

// ─── Accepted migration-chain contract ──────────────────────────────────
// The SQLite registry (`src/lib/db/migrations/index.js`) must hold exactly
// these versions, in this order:
//   001..018 — baseline schema chain.
//   020..028 — usage/quota chain; 028 is the unknown-cost repair.
//   030..041 — post-028 chain; 041 (entra-principals) preceded the head.
//   042 — usage cache-read completeness flag; the current latest.
// Two versions are absent by design and must stay absent:
//   019 — PostgreSQL-only cutover log
//         (`migrations/postgres/019-pg-cutover-log.js`); SQLite declares that
//         same table in the declarative schema, so no SQLite migration runs it.
//   029 — never allocated in either registry.
// The chain is compared element-by-element, never by length alone, so a
// dropped, duplicated, or unexpectedly registered version fails loudly and a
// bare count can never mask a swapped version.
const EXPECTED_SQLITE_MIGRATION_VERSIONS = [
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18,
  20, 21, 22, 23, 24, 25, 26, 27, 28,
  30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42,
];

// The seeded fixture is a real v27 database, so the chain that must still
// run on reopen is exactly the registered versions above 27.
const EXPECTED_MIGRATIONS_AFTER_V27 = EXPECTED_SQLITE_MIGRATION_VERSIONS.filter((version) => version > 27);

// `_meta.appliedMigrations` is the exact set of registered versions that ran;
// `_meta.schemaVersion` only records the highest of them.
function appliedVersions(db) {
  return JSON.parse(db.get(`SELECT value FROM _meta WHERE key='appliedMigrations'`).value);
}

let tempDir;
const originalDataDir = process.env.DATA_DIR;

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "9router-mig-"));
  process.env.DATA_DIR = tempDir;
  // Reset global singleton so each test gets fresh adapter pointed at tempDir
  delete global._dbAdapter;
  vi.resetModules();
});

afterEach(async () => {
  // Close adapter to release file handles before rm
  try { global._dbAdapter?.instance?.close?.(); } catch {}
  delete global._dbAdapter;
  await disposeLoadedRequestDetailsRepo();
  if (tempDir) fs.rmSync(tempDir, { recursive: true, force: true });
  if (originalDataDir === undefined) delete process.env.DATA_DIR;
  else process.env.DATA_DIR = originalDataDir;
});

describe("Schema migrations", () => {
  it("registers exactly the expected SQLite migration versions (019 PG-only, 029 absent, 042 latest)", async () => {
    const { MIGRATIONS, latestVersion } = await import("@/lib/db/migrations/index.js");
    const versions = MIGRATIONS.map((migration) => migration.version);

    // Exact chain, not a count: a swapped or dropped version fails here.
    expect(versions).toEqual(EXPECTED_SQLITE_MIGRATION_VERSIONS);
    expect(versions).not.toContain(19);
    expect(versions).not.toContain(29);
    expect(latestVersion()).toBe(42);
    expect(SCHEMA_VERSION).toBe(42);

    // 019 is PostgreSQL-only: it lives in the PG registry and nowhere else.
    const { PG_MIGRATIONS, pgLatestVersion } = await import("@/lib/db/migrations/postgres/index.js");
    const pgVersions = PG_MIGRATIONS.map((migration) => migration.version);
    expect(pgVersions).toContain(19);
    expect(pgVersions).not.toContain(29);
    expect(pgVersions).toEqual([...EXPECTED_SQLITE_MIGRATION_VERSIONS, 19].sort((a, b) => a - b));
    expect(pgLatestVersion()).toBe(42);
  });

  async function seedVersion27() {
    const { createBetterSqliteAdapter } = await import("@/lib/db/adapters/betterSqliteAdapter.js");
    const { applyVersionedMigrations } = await import("@/lib/db/migrate.js");
    const { MIGRATIONS } = await import("@/lib/db/migrations/index.js");
    const dbDir = path.join(tempDir, "db");
    fs.mkdirSync(dbDir, { recursive: true });
    const db = createBetterSqliteAdapter(path.join(dbDir, "data.sqlite"));
    try {
      db.exec(buildCreateTableSql("_meta", TABLES._meta));
      // Apply the real registry through 027. Migration 028 has never run on
      // this fixture; 026 has already created/seeded its durable column.
      applyVersionedMigrations(db, MIGRATIONS.filter((migration) => migration.version <= 27));
      expect(db.get(`SELECT value FROM _meta WHERE key='schemaVersion'`).value).toBe("27");
      const applied = appliedVersions(db);
      // The seeded prefix is the exact registry chain up to 27: 019 (PG-only)
      // and 029 (never allocated) stay absent, and 028 has not run yet.
      expect(applied).toEqual(EXPECTED_SQLITE_MIGRATION_VERSIONS.filter((version) => version <= 27));
      expect(applied).toContain(26);
      expect(applied).toContain(27);
      expect(applied).not.toContain(28);
      for (const id of ["repair-a", "repair-b"]) {
        db.run(`INSERT INTO apiKeys(id, key, name, createdAt) VALUES(?, ?, ?, ?)`,
          [id, `secret-${id}`, id, "2026-01-01T00:00:00.000Z"]);
        db.run(`INSERT INTO apiKeyUsageTotals(apiKeyId, totalTokens, totalCost, totalRequests, unknownCostRequests, updatedAt)
          VALUES(?, 40, 1.5, 12, 0, '2026-01-03T00:00:00.000Z')`, [id]);
      }
      return db;
    } catch (error) {
      db.close();
      throw error;
    }
  }

  async function reopen() {
    global._dbAdapter?.instance?.close();
    delete global._dbAdapter;
    vi.resetModules();
    return (await import("@/lib/db/driver.js")).getAdapter();
  }

  it("upgrades v27 with absent history, preserving durable totals before additive recovery", async () => {
    const seeded = await seedVersion27();
    let before, appliedBefore;
    try {
      seeded.run(`UPDATE apiKeyUsageTotals SET unknownCostRequests = 5`);
      before = seeded.all(`SELECT * FROM apiKeyUsageTotals ORDER BY apiKeyId`);
      appliedBefore = JSON.parse(seeded.get(`SELECT value FROM _meta WHERE key='appliedMigrations'`).value);
      seeded.exec(`DROP TABLE usageHistory`);
      expect(seeded.all(`PRAGMA table_info(usageHistory)`)).toHaveLength(0);
    } finally {
      seeded.close();
    }

    const db = await reopen();
    expect(db.get(`SELECT COUNT(*) AS count FROM usageHistory`).count).toBe(0);
    expect(db.all(`SELECT * FROM apiKeyUsageTotals ORDER BY apiKeyId`)).toEqual(before);
    expect(db.get(`SELECT value FROM _meta WHERE key='schemaVersion'`).value).toBe(String(SCHEMA_VERSION));
    // The upgrade runs every registered version above 27 and records the
    // exact set; 041 (entra-principals) is the tail of that chain.
    expect(appliedVersions(db)).toEqual([...appliedBefore, ...EXPECTED_MIGRATIONS_AFTER_V27]);
    expect(appliedVersions(db)).toContain(41);
    // A version stamp alone proves nothing: 041 must have created its table
    // with the published column layout.
    expect(db.all(`PRAGMA table_info(entraPrincipals)`).map((column) => column.name)).toEqual([
      "tid", "oid", "shadowApiKeyId", "templateApiKeyId", "fingerprint",
      "templateFingerprint", "templateExpiresAt", "shadowExpiresAtCeiling",
      "lastGroups", "createdAt", "updatedAt",
    ]);

    const again = await reopen();
    expect(again.all(`SELECT * FROM apiKeyUsageTotals ORDER BY apiKeyId`)).toEqual(before);
    expect(again.get(`SELECT COUNT(*) AS count FROM usageHistory`).count).toBe(0);
    expect(appliedVersions(again)).toEqual([...appliedBefore, ...EXPECTED_MIGRATIONS_AFTER_V27]);
    expect(again.all(`PRAGMA table_info(entraPrincipals)`).map((column) => column.name)).toContain("shadowApiKeyId");
  });

  it("rolls back real 028 after its first repair write, then retries and reopens", async () => {
    const seeded = await seedVersion27();
    let before, markersBefore;
    try {
      for (const id of ["repair-a", "repair-b"]) {
        seeded.run(`INSERT INTO usageHistory(timestamp, apiKey, provider, status, cost)
          VALUES('2026-01-02T00:00:00.000Z', ?, 'openai', 'ok', NULL)`, [`secret-${id}`]);
      }
      before = seeded.all(`SELECT * FROM apiKeyUsageTotals ORDER BY apiKeyId`);
      markersBefore = seeded.all(`SELECT * FROM _meta WHERE key IN ('schemaVersion', 'appliedMigrations') ORDER BY key`);
      // No row-order assumption: this trigger can fail only after a previous
      // repair write became visible inside the real migration transaction.
      seeded.exec(`CREATE TRIGGER fail_second_repair BEFORE UPDATE OF unknownCostRequests ON apiKeyUsageTotals
        WHEN EXISTS (SELECT 1 FROM apiKeyUsageTotals WHERE unknownCostRequests > 0)
        BEGIN SELECT RAISE(ABORT, '028 failure after first repair'); END`);
    } finally {
      seeded.close();
    }

    await expect(reopen()).rejects.toThrow("028 failure after first repair");
    const physical = new Database(path.join(tempDir, "db", "data.sqlite"));
    try {
      expect(physical.prepare(`SELECT * FROM apiKeyUsageTotals ORDER BY apiKeyId`).all()).toEqual(before);
      expect(physical.prepare(`SELECT * FROM _meta WHERE key IN ('schemaVersion', 'appliedMigrations') ORDER BY key`).all())
        .toEqual(markersBefore);
      physical.exec(`DROP TRIGGER fail_second_repair`);
    } finally {
      physical.close();
    }

    const repaired = await reopen();
    const expected = before.map((row) => ({ ...row, unknownCostRequests: 1 }));
    expect(repaired.all(`SELECT * FROM apiKeyUsageTotals ORDER BY apiKeyId`)).toEqual(expected);
    expect(repaired.get(`SELECT value FROM _meta WHERE key='schemaVersion'`).value).toBe(String(SCHEMA_VERSION));
    const appliedBefore = JSON.parse(markersBefore.find((row) => row.key === "appliedMigrations").value);
    // The failed attempt rolled back to the seeded prefix, so the retry must
    // re-run the same chain tail, 041 included.
    expect(appliedBefore).toEqual(EXPECTED_SQLITE_MIGRATION_VERSIONS.filter((version) => version <= 27));
    expect(appliedVersions(repaired)).toEqual([...appliedBefore, ...EXPECTED_MIGRATIONS_AFTER_V27]);
    expect(repaired.all(`PRAGMA table_info(entraPrincipals)`).map((column) => column.name)).toContain("shadowApiKeyId");
    repaired.exec(`CREATE TRIGGER forbid_repair_repeat BEFORE UPDATE OF unknownCostRequests ON apiKeyUsageTotals
      BEGIN SELECT RAISE(ABORT, 'recorded 028 must not run again'); END`);

    const again = await reopen();
    expect(again.all(`SELECT * FROM apiKeyUsageTotals ORDER BY apiKeyId`)).toEqual(expected);
    expect(appliedVersions(again)).toEqual([...appliedBefore, ...EXPECTED_MIGRATIONS_AFTER_V27]);
  });

  it("fresh DB → applies migrations & stamps schemaVersion", async () => {
    const { getAdapter } = await import("@/lib/db/driver.js");
    const { latestVersion } = await import("@/lib/db/migrations/index.js");
    const db = await getAdapter();
    const row = db.get(`SELECT value FROM _meta WHERE key='schemaVersion'`);
    expect(parseInt(row.value, 10)).toBe(latestVersion());
    expect(row.value).toBe("42");
    // A fresh database runs the whole registered chain, 019 and 029 excluded.
    expect(appliedVersions(db)).toEqual(EXPECTED_SQLITE_MIGRATION_VERSIONS);

    const tables = db.all(`SELECT name FROM sqlite_master WHERE type='table'`).map(t => t.name);
    expect(tables).toEqual(expect.arrayContaining([
      "_meta", "settings", "providerConnections", "providerNodes",
      "providerQuotaSnapshots", "quotaFetchStates", "quotaReservations",
      "quotaReservationItems", "proxyPools", "apiKeys",
      "apiKeyUsageTotals", "combos", "kv", "usageHistory", "usageDaily", "usageDailyRollups", "requestDetails",
      "entraPrincipals",
    ]));
    expect(db.all(`PRAGMA table_info(usageHistory)`).map((column) => column.name)).toContain("usageEventId");
    expect(db.all(`PRAGMA index_list(usageHistory)`).some((index) => index.name === "idx_uh_usage_event" && index.unique === 1)).toBe(true);
  });

  it.each([3, 4, 5])(
    "upgrades schema v%i without reinterpreting v4 or rewriting API-key secrets",
    async (schemaVersion) => {
      const dbDir = path.join(tempDir, "db");
      fs.mkdirSync(dbDir, { recursive: true });
      const seeded = new Database(path.join(dbDir, "data.sqlite"));
      const apiKeyColumns = [
        "id TEXT PRIMARY KEY",
        "key TEXT UNIQUE NOT NULL",
        "name TEXT",
        "machineId TEXT",
        "isActive INTEGER DEFAULT 1",
        "allowedCombos TEXT",
        ...(schemaVersion >= 4 ? ["dailyLimitTokens INTEGER"] : []),
        ...(schemaVersion >= 5 ? ["expiresAt TEXT"] : []),
        "createdAt TEXT NOT NULL",
      ];
      seeded.exec(`
        CREATE TABLE _meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
        CREATE TABLE apiKeys (${apiKeyColumns.join(", ")});
        CREATE TABLE usageHistory (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          timestamp TEXT NOT NULL,
          provider TEXT,
          model TEXT,
          connectionId TEXT,
          apiKey TEXT,
          endpoint TEXT,
          promptTokens INTEGER DEFAULT 0,
          completionTokens INTEGER DEFAULT 0,
          cost REAL DEFAULT 0,
          status TEXT,
          tokens TEXT,
          meta TEXT
        );
      `);
      seeded.prepare(`INSERT INTO _meta(key, value) VALUES('schemaVersion', ?)`).run(String(schemaVersion));
      const secret = "sk-deadbeef";
      const insertColumns = ["id", "key", "name", "isActive", "allowedCombos", ...(schemaVersion >= 4 ? ["dailyLimitTokens"] : []), ...(schemaVersion >= 5 ? ["expiresAt"] : []), "createdAt"];
      const insertValues = ["key-1", secret, "Existing", 1, "[]", ...(schemaVersion >= 4 ? [9000] : []), ...(schemaVersion >= 5 ? ["2030-01-01T00:00:00.000Z"] : []), "2026-01-01T00:00:00.000Z"];
      seeded.prepare(`INSERT INTO apiKeys(${insertColumns.join(", ")}) VALUES(${insertColumns.map(() => "?").join(", ")})`).run(...insertValues);
      const insertUsage = seeded.prepare(`
        INSERT INTO usageHistory(timestamp, provider, model, apiKey, promptTokens, completionTokens, cost, status, tokens, meta)
        VALUES(?, ?, ?, ?, ?, ?, ?, 'ok', ?, '{}')
      `);
      insertUsage.run(
        "2026-01-02T00:00:00.000Z", "openai", "gpt-test", secret, 11, 7, 0.25,
        JSON.stringify({ prompt_tokens: 11, completion_tokens: 7, total_tokens: 18, reasoning_tokens: 3 }),
      );
      insertUsage.run(
        "2026-01-02T00:00:01.000Z", "gemini", "gemini-test", secret, 0, 0, 0.1,
        JSON.stringify({ promptTokenCount: 5, candidatesTokenCount: 4, thoughtsTokenCount: 3 }),
      );
      insertUsage.run(
        "2026-01-02T00:00:02.000Z", "anthropic", "claude-test", secret, 0, 0, 0.2,
        JSON.stringify({ input_tokens: 2, output_tokens: 1, cache_read_input_tokens: 4, cache_creation_input_tokens: 1 }),
      );
      // Seed a large observability row to prove the lite backup EXCLUDES
      // requestDetails while preserving critical tables.
      seeded.exec(`
        CREATE TABLE requestDetails (
          id TEXT PRIMARY KEY, timestamp TEXT, provider TEXT, model TEXT,
          connectionId TEXT, status TEXT, data TEXT
        );
      `);
      seeded.prepare(
        `INSERT INTO requestDetails(id, timestamp, provider, model, status, data) VALUES(?,?,?,?,?,?)`
      ).run("rd-1", "2026-01-02T00:00:00.000Z", "openai", "gpt-test", "ok", "x".repeat(2048));
      seeded.close();

      delete global._dbAdapter;
      vi.resetModules();
      const { getAdapter } = await import("@/lib/db/driver.js");
      const db = await getAdapter();

      expect(db.get(`SELECT value FROM _meta WHERE key='schemaVersion'`).value).toBe(String(SCHEMA_VERSION));
      expect(db.get(`SELECT value FROM _meta WHERE key='appVersion'`)?.value).toBeTruthy();
      const key = db.get(`SELECT * FROM apiKeys WHERE id = 'key-1'`);
      expect(key.key).toBe(secret);
      expect(key.dailyLimitTokens).toBe(schemaVersion >= 4 ? 9000 : null);
      expect(key.expiresAt).toBe(schemaVersion >= 5 ? "2030-01-01T00:00:00.000Z" : null);
      expect(db.all(`PRAGMA table_info(apiKeys)`).map((row) => row.name)).toContain("policy");
      expect(db.get(`SELECT * FROM apiKeyUsageTotals WHERE apiKeyId = 'key-1'`)).toMatchObject({
        totalTokens: 38,
        totalCost: 0.55,
        totalRequests: 3,
        unknownCostRequests: 0,
      });

      const backupDirs = fs.readdirSync(path.join(tempDir, "db", "backups"));
      expect(backupDirs).toHaveLength(1);
      const backupPath = path.join(tempDir, "db", "backups", backupDirs[0], "data.sqlite");
      const backup = new Database(backupPath, { readonly: true });
      expect(backup.prepare(`SELECT value FROM _meta WHERE key='schemaVersion'`).get().value).toBe(String(schemaVersion));
      expect(backup.prepare(`SELECT key FROM apiKeys WHERE id='key-1'`).get().key).toBe(secret);
      expect(backup.prepare(`PRAGMA table_info(apiKeys)`).all().map((row) => row.name)).not.toContain("policy");
      // Lite backup excludes the requestDetails observability log.
      const backupTables = backup.prepare(
        `SELECT name FROM sqlite_master WHERE type='table'`
      ).all().map((row) => row.name);
      expect(backupTables).not.toContain("requestDetails");
      // Critical table still backed up with its row.
      expect(backupTables).toContain("apiKeys");
      backup.close();
    },
  );

  it("existing DB at older schemaVersion → re-applies pending migrations on restart", async () => {
    // 1st boot
    const { getAdapter } = await import("@/lib/db/driver.js");
    const db = await getAdapter();
    db.run(`INSERT INTO settings(id, data) VALUES(1, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data`, ['{"foo":"bar"}']);
    db.run(`UPDATE _meta SET value = '0' WHERE key = 'schemaVersion'`);
    db.close?.();

    // 2nd boot: full reset to simulate process restart
    delete global._dbAdapter;
    vi.resetModules();
    const { getAdapter: getAdapter2 } = await import("@/lib/db/driver.js");
    const { latestVersion } = await import("@/lib/db/migrations/index.js");
    const db2 = await getAdapter2();
    const row = db2.get(`SELECT value FROM _meta WHERE key='schemaVersion'`);
    expect(parseInt(row.value, 10)).toBe(latestVersion());

    const settings = db2.get(`SELECT data FROM settings WHERE id=1`);
    expect(JSON.parse(settings.data)).toEqual({ foo: "bar" });
  });

  it("repairs a stamped v6 database whose old migration omitted lifetime totals", async () => {
    const dbDir = path.join(tempDir, "db");
    fs.mkdirSync(dbDir, { recursive: true });
    const seeded = new Database(path.join(dbDir, "data.sqlite"));
    seeded.exec(`
      CREATE TABLE _meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE apiKeys (
        id TEXT PRIMARY KEY, key TEXT UNIQUE NOT NULL, name TEXT, machineId TEXT,
        isActive INTEGER DEFAULT 1, allowedCombos TEXT, dailyLimitTokens INTEGER,
        expiresAt TEXT, policy TEXT, createdAt TEXT NOT NULL
      );
      CREATE TABLE usageHistory (
        id INTEGER PRIMARY KEY AUTOINCREMENT, timestamp TEXT NOT NULL, provider TEXT,
        model TEXT, connectionId TEXT, apiKey TEXT, endpoint TEXT,
        promptTokens INTEGER DEFAULT 0, completionTokens INTEGER DEFAULT 0,
        cost REAL DEFAULT 0, status TEXT, tokens TEXT, meta TEXT
      );
      INSERT INTO _meta(key, value) VALUES('schemaVersion', '6');
    `);
    const secret = "sk-deadbeef";
    seeded.prepare(`INSERT INTO apiKeys(id, key, name, isActive, allowedCombos, createdAt) VALUES('key-1', ?, 'Existing', 1, '[]', '2026-01-01T00:00:00.000Z')`).run(secret);
    seeded.prepare(`INSERT INTO usageHistory(timestamp, apiKey, promptTokens, completionTokens, cost, tokens, meta) VALUES('2026-01-02T00:00:00.000Z', ?, 10, 6, 0.4, '{}', '{}')`).run(secret);
    seeded.prepare(`INSERT INTO usageHistory(timestamp, apiKey, promptTokens, completionTokens, cost, tokens, meta) VALUES('2026-01-02T00:00:01.000Z', ?, 0, 0, -9, '{}', '{}')`).run(secret);
    seeded.close();

    delete global._dbAdapter;
    vi.resetModules();
    const { getAdapter } = await import("@/lib/db/driver.js");
    const db = await getAdapter();

    expect(db.get(`SELECT * FROM apiKeyUsageTotals WHERE apiKeyId='key-1'`)).toMatchObject({
      totalTokens: 16,
      totalCost: 0.4,
      totalRequests: 2,
    });
    expect(db.all(`PRAGMA table_info(usageHistory)`).map((column) => column.name)).toContain("usageEventId");
    expect(db.all(`PRAGMA index_list(usageHistory)`).some((index) => index.name === "idx_uh_usage_event" && index.unique === 1)).toBe(true);
    expect(db.get(`SELECT key FROM apiKeys WHERE id='key-1'`).key).toBe(secret);
    const [backupDir] = fs.readdirSync(path.join(tempDir, "db", "backups"));
    const backup = new Database(path.join(tempDir, "db", "backups", backupDir, "data.sqlite"), { readonly: true });
    expect(backup.prepare(`PRAGMA table_info(apiKeyUsageTotals)`).all()).toHaveLength(0);
    expect(backup.prepare(`SELECT key FROM apiKeys WHERE id='key-1'`).get().key).toBe(secret);
    backup.close();
  });

  it("fresh DB + legacy db.json → imports data automatically", async () => {
    // Simulate user upgrading: place legacy JSON in DATA_DIR before first boot
    const legacy = {
      settings: { foo: "legacy-value" },
      apiKeys: [{
        id: "k1",
        key: "sk-deadbeef",
        name: "test",
        policy: { allowedModels: ["openai/gpt-test"] },
        expiresAt: "2030-01-01T03:30:00+03:30",
        createdAt: new Date().toISOString(),
      }],
      modelAliases: { "gpt-4": "gpt-4-turbo" },
    };
    fs.writeFileSync(path.join(tempDir, "db.json"), JSON.stringify(legacy));
    fs.writeFileSync(path.join(tempDir, "usage.json"), JSON.stringify({
      history: [{
        timestamp: "2026-01-02T00:00:00.000Z",
        provider: "openai",
        model: "gpt-test",
        apiKey: "sk-deadbeef",
        cost: 0.5,
        tokens: { prompt_tokens: 9, completion_tokens: 4 },
      }],
    }));

    const { getAdapter } = await import("@/lib/db/driver.js");
    const db = await getAdapter();

    const settings = db.get(`SELECT data FROM settings WHERE id=1`);
    expect(JSON.parse(settings.data)).toEqual({ foo: "legacy-value" });

    const keys = db.all(`SELECT * FROM apiKeys`);
    expect(keys).toHaveLength(1);
    expect(keys[0].key).toBe("sk-deadbeef");
    expect(JSON.parse(keys[0].policy)).toEqual({ allowedModels: ["openai/gpt-test"] });
    expect(keys[0].expiresAt).toBe("2030-01-01T00:00:00.000Z");
    expect(db.get(`SELECT * FROM apiKeyUsageTotals WHERE apiKeyId = 'k1'`)).toMatchObject({
      totalTokens: 13,
      totalCost: 0.5,
      totalRequests: 1,
    });

    expect(db.get(`SELECT apiKey, apiKeyId FROM usageHistory`)).toEqual({ apiKey: null, apiKeyId: "k1" });

    const aliases = db.all(`SELECT * FROM kv WHERE scope='modelAliases'`);
    expect(aliases).toHaveLength(1);
  });

  it("rejects malformed legacy expiry before schema mutation and retries after correction", async () => {
    const legacyPath = path.join(tempDir, "db.json");
    const legacy = {
      apiKeys: [{
        id: "legacy-key",
        key: "sk-deadbeef",
        name: "Legacy",
        expiresAt: "2030-01-01T00:00:00",
        createdAt: "2026-01-01T00:00:00.000Z",
      }],
    };
    fs.writeFileSync(legacyPath, JSON.stringify(legacy));

    const { getAdapter } = await import("@/lib/db/driver.js");
    await expect(getAdapter()).rejects.toMatchObject({ code: "INVALID_API_KEY_EXPIRY" });

    const physical = new Database(path.join(tempDir, "db", "data.sqlite"));
    expect(physical.prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name='_meta'`).get()).toBeUndefined();
    physical.close();
    expect(fs.existsSync(legacyPath)).toBe(true);
    expect(fs.existsSync(path.join(tempDir, "db", ".migrated-from-json"))).toBe(false);

    legacy.apiKeys[0].expiresAt = "2030-01-01T03:30:00+03:30";
    fs.writeFileSync(legacyPath, JSON.stringify(legacy));
    const db = await getAdapter();
    expect(db.get(`SELECT key, expiresAt FROM apiKeys WHERE id='legacy-key'`)).toEqual({
      key: "sk-deadbeef",
      expiresAt: "2030-01-01T00:00:00.000Z",
    });
  });

  it.each([
    ["expiresAt INTEGER", "incompatible type"],
    ["expiresAt TEXT NOT NULL", "incompatible nullability"],
  ])("rejects a stamped partial v5 schema before backup or mutation: %s", async (column, _label) => {
    const dbDir = path.join(tempDir, "db");
    fs.mkdirSync(dbDir, { recursive: true });
    const seeded = new Database(path.join(dbDir, "data.sqlite"));
    seeded.exec(`
      CREATE TABLE _meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE apiKeys (
        id TEXT PRIMARY KEY, key TEXT UNIQUE NOT NULL, name TEXT, machineId TEXT,
        isActive INTEGER DEFAULT 1, allowedCombos TEXT, dailyLimitTokens INTEGER,
        ${column}, createdAt TEXT NOT NULL
      );
      INSERT INTO _meta(key, value) VALUES('schemaVersion', '5');
    `);
    seeded.close();

    const { getAdapter } = await import("@/lib/db/driver.js");
    await expect(getAdapter()).rejects.toThrow("Published schema mismatch");

    const unchanged = new Database(path.join(dbDir, "data.sqlite"), { readonly: true });
    expect(unchanged.prepare(`SELECT value FROM _meta WHERE key='schemaVersion'`).get().value).toBe("5");
    expect(unchanged.prepare(`PRAGMA table_info(apiKeys)`).all().map((row) => row.name)).not.toContain("policy");
    unchanged.close();
    const backupDir = path.join(dbDir, "backups");
    expect(fs.existsSync(backupDir) ? fs.readdirSync(backupDir) : []).toHaveLength(0);
  });

  it("recovers a stamped v5 database whose expiry column is missing", async () => {
    const dbDir = path.join(tempDir, "db");
    fs.mkdirSync(dbDir, { recursive: true });
    const seeded = new Database(path.join(dbDir, "data.sqlite"));
    seeded.exec(`
      CREATE TABLE _meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE apiKeys (
        id TEXT PRIMARY KEY, key TEXT UNIQUE NOT NULL, name TEXT, machineId TEXT,
        isActive INTEGER DEFAULT 1, allowedCombos TEXT, dailyLimitTokens INTEGER,
        createdAt TEXT NOT NULL
      );
      CREATE TABLE usageHistory (
        id INTEGER PRIMARY KEY AUTOINCREMENT, timestamp TEXT NOT NULL, provider TEXT,
        model TEXT, connectionId TEXT, apiKey TEXT, endpoint TEXT,
        promptTokens INTEGER DEFAULT 0, completionTokens INTEGER DEFAULT 0,
        cost REAL DEFAULT 0, status TEXT, tokens TEXT, meta TEXT
      );
      INSERT INTO _meta(key, value) VALUES('schemaVersion', '5');
      INSERT INTO apiKeys(id, key, name, isActive, allowedCombos, createdAt)
      VALUES('key-1', 'sk-deadbeef', 'Existing', 1, '[]', '2026-01-01T00:00:00.000Z');
    `);
    seeded.close();

    const { getAdapter } = await import("@/lib/db/driver.js");
    const db = await getAdapter();
    expect(db.get(`SELECT value FROM _meta WHERE key='schemaVersion'`).value).toBe(String(SCHEMA_VERSION));
    expect(db.all(`PRAGMA table_info(apiKeys)`).map((row) => row.name)).toContain("expiresAt");
    expect(db.get(`SELECT key, expiresAt FROM apiKeys WHERE id='key-1'`)).toEqual({
      key: "sk-deadbeef",
      expiresAt: null,
    });
  });

  it("accepts and preserves a compatible expiry column left by a partial v4 migration", async () => {
    const dbDir = path.join(tempDir, "db");
    fs.mkdirSync(dbDir, { recursive: true });
    const seeded = new Database(path.join(dbDir, "data.sqlite"));
    seeded.exec(`
      CREATE TABLE _meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE apiKeys (
        id TEXT PRIMARY KEY, key TEXT UNIQUE NOT NULL, name TEXT, machineId TEXT,
        isActive INTEGER DEFAULT 1, allowedCombos TEXT, dailyLimitTokens INTEGER,
        expiresAt TEXT, createdAt TEXT NOT NULL
      );
      CREATE TABLE usageHistory (
        id INTEGER PRIMARY KEY AUTOINCREMENT, timestamp TEXT NOT NULL, provider TEXT,
        model TEXT, connectionId TEXT, apiKey TEXT, endpoint TEXT,
        promptTokens INTEGER DEFAULT 0, completionTokens INTEGER DEFAULT 0,
        cost REAL DEFAULT 0, status TEXT, tokens TEXT, meta TEXT
      );
      INSERT INTO _meta(key, value) VALUES('schemaVersion', '4');
      INSERT INTO apiKeys(id, key, name, isActive, allowedCombos, expiresAt, createdAt)
      VALUES('key-1', 'sk-deadbeef', 'Existing', 1, '[]', '2030-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');
    `);
    seeded.close();

    const { getAdapter } = await import("@/lib/db/driver.js");
    const db = await getAdapter();
    expect(db.get(`SELECT value FROM _meta WHERE key='schemaVersion'`).value).toBe(String(SCHEMA_VERSION));
    expect(db.get(`SELECT key, expiresAt FROM apiKeys WHERE id='key-1'`)).toEqual({
      key: "sk-deadbeef",
      expiresAt: "2030-01-01T00:00:00.000Z",
    });
    expect(db.all(`PRAGMA table_info(apiKeys)`).filter((row) => row.name === "expiresAt")).toHaveLength(1);
  });

  it("auto-sync re-creates missing index when DB lacks it", async () => {
    const { getAdapter } = await import("@/lib/db/driver.js");
    const db = await getAdapter();
    db.exec(`DROP INDEX IF EXISTS idx_pn_type`);
    expect(db.all(`PRAGMA index_list(providerNodes)`).map(i => i.name)).not.toContain("idx_pn_type");
    db.close?.();

    delete global._dbAdapter;
    vi.resetModules();
    const { getAdapter: getAdapter2 } = await import("@/lib/db/driver.js");
    const db2 = await getAdapter2();
    const idx = db2.all(`PRAGMA index_list(providerNodes)`).map(i => i.name);
    expect(idx).toContain("idx_pn_type");
  });
});
