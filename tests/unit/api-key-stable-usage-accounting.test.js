import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createBetterSqliteAdapter } from "@/lib/db/adapters/betterSqliteAdapter.js";
import { usageKeyIdentity } from "@/lib/db/helpers/apiKeyAttribution.js";
import { MIGRATIONS } from "@/lib/db/migrations/index.js";
import { PG_MIGRATIONS } from "@/lib/db/migrations/postgres/index.js";
import { applyVersionedMigrations } from "@/lib/db/migrate.js";

const timestamp = "2026-01-01T00:00:00.000Z";
const attribution = MIGRATIONS.find(({ version }) => version === 30);

/**
 * Expected migration set for the legacy fixture below.
 *
 * The fixture seeds the registry through v28, so the runner owes it every
 * migration registered above that version. The expected set is read from the
 * registry's own declared versions instead of a hard-coded count, so accepting
 * a new migration keeps this contract intact instead of silently shifting
 * `applied`/`to`. The counters stay exact — the whole result object is
 * compared, never a widened matcher — and the recorded applied set is checked
 * version by version, so a skipped or doubled migration fails even when the
 * count still matches.
 */
const FIXTURE_BASE_VERSION = 28;
const EXPECTED_PENDING_VERSIONS = MIGRATIONS
  .map(({ version }) => version)
  .filter((version) => version > FIXTURE_BASE_VERSION);
const EXPECTED_LATEST_VERSION = Math.max(FIXTURE_BASE_VERSION, ...EXPECTED_PENDING_VERSIONS);

// Columns migration 041 creates with the Entra principal binding table.
const ENTRA_PRINCIPAL_COLUMNS = [
  "tid",
  "oid",
  "shadowApiKeyId",
  "templateApiKeyId",
  "fingerprint",
  "templateFingerprint",
  "templateExpiresAt",
  "shadowExpiresAtCeiling",
  "lastGroups",
  "createdAt",
  "updatedAt",
];

let dir;

// Versions the database records as applied, read back from the database
// itself rather than from the runner's return value.
function recordedAppliedVersions(db) {
  const row = db.get(`SELECT value FROM _meta WHERE key='appliedMigrations'`);
  return row?.value ? JSON.parse(row.value) : [];
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "usage-key-id-"));
  vi.stubEnv("DATA_DIR", dir);
});

afterEach(() => {
  global._dbAdapter?.instance?.close();
  delete global._dbAdapter;
  vi.unstubAllEnvs();
  fs.rmSync(dir, { recursive: true, force: true });
});

it("backfills exact matches atomically and preserves all legacy fields", () => {
  const db = createBetterSqliteAdapter(path.join(dir, "legacy.sqlite"));
  try {
    db.exec(`CREATE TABLE _meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`);
    applyVersionedMigrations(db, MIGRATIONS.filter(({ version }) => version <= FIXTURE_BASE_VERSION));
    // Migration 001 reads the current schema. Remove the new column to model a
    // database created before 030 shipped.
    db.exec(`DROP INDEX idx_uh_key_session; DROP INDEX idx_uh_key_project`);
    db.exec(`ALTER TABLE usageHistory DROP COLUMN apiKeyId`);
    // Migration 001 creates every table the current schema declares, so its
    // own run leaves the Entra binding table in place. Drop it to model a
    // database whose recorded migration 001 predates that table: only
    // migration 041 can bring it back, which is what proves 041 ran.
    db.exec(`DROP TABLE IF EXISTS entraPrincipals`);
    db.run(`INSERT INTO apiKeys(id, key, createdAt) VALUES ('stable-id', 'fixture-match', ?), ('deleted-id', 'fixture-deleted', ?)`,
      [timestamp, timestamp]);
    for (const key of ["fixture-match", "fixture-deleted", "fixture-unknown", null]) {
      db.run(`INSERT INTO usageHistory(timestamp, apiKey, cost, tokens, meta)
        VALUES (?, ?, NULL, ' { "x": 1 } ', ' { "flag": true } ')`, [timestamp, key]);
    }
    db.run(`DELETE FROM apiKeys WHERE id = 'deleted-id'`);
    const before = db.all(`SELECT * FROM usageHistory ORDER BY id`);
    const keys = db.all(`SELECT * FROM apiKeys`);
    const markers = () => db.all(`SELECT * FROM _meta ORDER BY key`);
    const markersBefore = markers();
    const appliedBefore = recordedAppliedVersions(db);
    db.exec(`CREATE TRIGGER fail_stamp BEFORE UPDATE ON _meta
      WHEN NEW.key = 'schemaVersion' AND NEW.value = '30'
      BEGIN SELECT RAISE(ABORT, 'fixture stamp failure'); END`);

    expect(() => applyVersionedMigrations(db, MIGRATIONS)).toThrow("fixture stamp failure");
    expect(db.all(`PRAGMA table_info(usageHistory)`).map(({ name }) => name)).not.toContain("apiKeyId");
    expect(db.all(`SELECT * FROM usageHistory ORDER BY id`)).toEqual(before);
    expect(markers()).toEqual(markersBefore);
    // The aborted attempt stopped at 030, so migration 041 never ran and the
    // dropped binding table stays absent: no partial schema survives a failed
    // run.
    expect(db.all(`SELECT name FROM sqlite_master WHERE type='table' AND name='entraPrincipals'`)).toEqual([]);

    db.exec(`DROP TRIGGER fail_stamp`);
    const result = applyVersionedMigrations(db, MIGRATIONS);
    expect(result).toEqual({
      applied: EXPECTED_PENDING_VERSIONS.length,
      from: FIXTURE_BASE_VERSION,
      to: EXPECTED_LATEST_VERSION,
    });
    // Exactly the expected versions ran on top of the recorded set, so a
    // skipped or doubled migration fails even when the count still matches.
    expect(recordedAppliedVersions(db)).toEqual(
      [...new Set([...appliedBefore, ...EXPECTED_PENDING_VERSIONS])].sort((a, b) => a - b),
    );
    // Migration 041 recreates the Entra principal binding table the fixture
    // dropped. Its presence proves the newest accepted migration did real
    // work instead of only being counted.
    expect(db.all(`SELECT name FROM sqlite_master WHERE type='table' AND name='entraPrincipals'`))
      .toEqual([{ name: "entraPrincipals" }]);
    expect(db.all(`PRAGMA table_info(entraPrincipals)`).map(({ name }) => name).sort())
      .toEqual([...ENTRA_PRINCIPAL_COLUMNS].sort());
    const after = before.map((row, index) => ({ ...row, apiKey: index === 0 ? null : (usageKeyIdentity(null, row.apiKey) || null), apiKeyId: index === 0 ? "stable-id" : null }));
    expect(db.all(`SELECT * FROM usageHistory ORDER BY id`)).toEqual(after);
    expect(db.all(`SELECT * FROM apiKeys`)).toEqual(keys);

    db.run(`INSERT INTO usageHistory(timestamp, apiKey) VALUES (?, 'fixture-match')`, [timestamp]);
    expect(applyVersionedMigrations(db, MIGRATIONS)).toEqual({ applied: 0, from: EXPECTED_LATEST_VERSION, to: EXPECTED_LATEST_VERSION });
    expect(db.all(`SELECT * FROM usageHistory ORDER BY id LIMIT 4`)).toEqual(after);
    expect(db.get(`SELECT apiKeyId FROM usageHistory ORDER BY id DESC LIMIT 1`).apiKeyId).toBeNull();
  } finally {
    db.close();
  }
});

it("generates nullable PostgreSQL DDL and registers the shared migration", () => {
  const exec = vi.fn();
  PG_MIGRATIONS[0].up({ exec });
  const ddl = exec.mock.calls.map(([sql]) => sql)
    .find((sql) => sql.startsWith('CREATE TABLE IF NOT EXISTS "usageHistory"'));
  expect(ddl).toMatch(/"apiKeyId" TEXT,/);
  expect(PG_MIGRATIONS.find(({ version }) => version === 30)).toBe(attribution);
});

it("excludes usage history from portable export and detaches both associations on restore", async () => {
  const { getAdapter } = await import("@/lib/db/driver.js");
  const { exportDb, importDb } = await import("@/lib/db/index.js");
  const db = await getAdapter();
  db.run(`INSERT INTO usageHistory(timestamp, apiKey, apiKeyId) VALUES
    (?, 'fixture-match', 'stable-id'), (?, NULL, 'id-only')`, [timestamp, timestamp]);
  const backup = await exportDb({ includeSecrets: true });
  expect(backup).not.toHaveProperty("usageHistory");
  await importDb(backup);
  expect(db.all(`SELECT timestamp, apiKey, apiKeyId FROM usageHistory ORDER BY id`)).toEqual([
    { timestamp, apiKey: null, apiKeyId: null },
    { timestamp, apiKey: null, apiKeyId: null },
  ]);
});
