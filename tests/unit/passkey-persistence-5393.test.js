import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import { Worker } from "node:worker_threads";
import { afterEach, describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("../..", import.meta.url));
const repoUrl = pathToFileURL(path.join(root, "src/lib/db/repos/passkeysRepo.js")).href;
const originalDataDir = process.env.DATA_DIR;
let tempDir;

function credential(id, rpId = "router.example.com") {
  return {
    id,
    publicKey: `pkmaterial${id}`,
    counter: 0,
    transports: ["internal"],
    rpId,
    name: "Laptop",
    deviceType: "singleDevice",
    backedUp: false,
  };
}

async function closeAdapter() {
  const state = global._dbAdapter;
  if (!state) return;
  try { await state.instance?.close?.(); } catch { /* already closed */ }
  state.instance = null;
  state.initPromise = null;
  state.cacheKey = null;
  state.file = null;
}

function callWorker(dataDir, exportName, input) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(`
      import { parentPort, workerData } from "node:worker_threads";
      import { registerHooks } from "node:module";
      import path from "node:path";
      import { pathToFileURL } from "node:url";
      registerHooks({
        resolve(specifier, context, nextResolve) {
          const target = specifier.startsWith("@/")
            ? pathToFileURL(path.join(workerData.srcRoot, specifier.slice(2))).href
            : specifier;
          try {
            return nextResolve(target, context);
          } catch (error) {
            if (target.endsWith(".js") || target.endsWith(".cjs") || target.endsWith(".mjs") || target.endsWith(".json")) throw error;
            try {
              return nextResolve(target + ".js", context);
            } catch {
              throw error;
            }
          }
        },
      });
      process.env.DATA_DIR = workerData.dataDir;
      process.env.DURINDOOR_DATABASE_ENGINE = "sqlite";
      const repo = await import(workerData.repoUrl);
      parentPort.postMessage(await repo[workerData.exportName](workerData.input));
    `, {
      eval: true,
      type: "module",
      workerData: { dataDir, repoUrl, exportName, input, srcRoot: path.join(root, "src") },
    });
    const timer = setTimeout(() => {
      worker.terminate();
      reject(new Error(`worker ${exportName} timed out`));
    }, 20_000);
    worker.once("message", (message) => {
      clearTimeout(timer);
      resolve(message);
    });
    worker.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

afterEach(async () => {
  await closeAdapter();
  if (tempDir) fs.rmSync(tempDir, { recursive: true, force: true });
  tempDir = undefined;
  if (originalDataDir === undefined) delete process.env.DATA_DIR;
  else process.env.DATA_DIR = originalDataDir;
});

describe("passkey migration 40", () => {
  it("upgrades a version 39 database once, repeats, and leaves an API key secret unchanged", async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "passkey-mig-"));
    const { createBetterSqliteAdapter } = await import("../../src/lib/db/adapters/betterSqliteAdapter.js");
    const { applyVersionedMigrations } = await import("../../src/lib/db/migrate.js");
    const { MIGRATIONS, latestVersion } = await import("../../src/lib/db/migrations/index.js");
    const { PG_MIGRATIONS, pgLatestVersion } = await import("../../src/lib/db/migrations/postgres/index.js");
    const file = path.join(tempDir, "data.sqlite");
    const db = createBetterSqliteAdapter(file);
    db.exec(`CREATE TABLE _meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`);
    db.exec(`CREATE TABLE apiKeys (
      id TEXT PRIMARY KEY, key TEXT UNIQUE NOT NULL, name TEXT, machineId TEXT,
      isActive INTEGER DEFAULT 1, allowedCombos TEXT, dailyLimitTokens INTEGER,
      policy TEXT, expiresAt TEXT, isAdmin INTEGER NOT NULL DEFAULT 0, createdAt TEXT NOT NULL
    )`);
    db.run(`INSERT INTO apiKeys(id, key, createdAt) VALUES(?, ?, ?)`, ["k1", "opaque-key-secret", "2020-01-01T00:00:00.000Z"]);
    // A version 39 SQLite database never ran 019 (the PG-only cutover log)
    // and 029 is registered in neither engine, so neither version appears in
    // the recorded applied set written below.
    const applied = MIGRATIONS.filter((migration) => migration.version < 40).map((migration) => migration.version);
    expect(applied).not.toContain(19);
    expect(applied).not.toContain(29);
    expect(MIGRATIONS.map((migration) => migration.version)).not.toContain(19);
    expect(PG_MIGRATIONS.map((migration) => migration.version)).toContain(19);
    db.run(`INSERT INTO _meta(key, value) VALUES('schemaVersion', '39')`);
    db.run(`INSERT INTO _meta(key, value) VALUES('appliedMigrations', ?)`, [JSON.stringify(applied)]);

    expect(MIGRATIONS.map((migration) => migration.version).filter((version) => version === 40)).toEqual([40]);
    expect(PG_MIGRATIONS.map((migration) => migration.version).filter((version) => version === 40)).toEqual([40]);
    expect(MIGRATIONS.find((migration) => migration.version === 39)?.name).toBe("combo-custom-prompt");
    expect(PG_MIGRATIONS.find((migration) => migration.version === 39)?.name).toBe("combo-custom-prompt");
    // The Entra binding migration 041 follows the passkey migration 040.
    expect(MIGRATIONS.map((migration) => migration.version).filter((version) => version === 41)).toEqual([41]);
    expect(PG_MIGRATIONS.map((migration) => migration.version).filter((version) => version === 41)).toEqual([41]);
    expect(MIGRATIONS.find((migration) => migration.version === 41)?.name).toBe("entra-principals");
    expect(PG_MIGRATIONS.find((migration) => migration.version === 41)?.name).toBe("entra-principals");
    // The usage cache-read completeness migration 042 (#2913) is the latest in
    // both engines. It only adds a nullable column to an existing usageHistory
    // table, so it must leave this passkey-only database unchanged.
    expect(MIGRATIONS.map((migration) => migration.version).filter((version) => version === 42)).toEqual([42]);
    expect(PG_MIGRATIONS.map((migration) => migration.version).filter((version) => version === 42)).toEqual([42]);
    expect(MIGRATIONS.find((migration) => migration.version === 42)?.name).toBe("usage-cache-read-completeness");
    expect(PG_MIGRATIONS.find((migration) => migration.version === 42)?.name).toBe("usage-cache-read-completeness");
    expect(latestVersion()).toBe(42);
    expect(pgLatestVersion()).toBe(42);

    // A version 39 database is three migrations behind: 040 (passkeys), 041
    // (Entra principal bindings) and 042 (usage cache-read completeness) all
    // run, and the chain is then idempotent.
    const first = applyVersionedMigrations(db, MIGRATIONS);
    expect(first).toMatchObject({ applied: 3, from: 39, to: 42 });
    expect(db.all(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'usageHistory'`)).toEqual([]);
    const second = applyVersionedMigrations(db, MIGRATIONS);
    expect(second.applied).toBe(0);
    expect(db.get(`SELECT key FROM apiKeys WHERE id = ?`, ["k1"]).key).toBe("opaque-key-secret");
    const tables = db.all(`SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('passkeys', 'passkeySessionRevocations')`).map((row) => row.name).sort();
    expect(tables).toEqual(["passkeySessionRevocations", "passkeys"]);
    // Migration 041 adds the Entra binding table alongside the passkey tables.
    expect(db.all(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'entraPrincipals'`).map((row) => row.name)).toEqual(["entraPrincipals"]);
    db.close();
  });

  it("registers a real PostgreSQL re-export and creates quoted passkey tables offline", async () => {
    const source = fs.readFileSync(path.join(root, "src/lib/db/migrations/040-passkeys.js"), "utf8");
    const wrapper = fs.readFileSync(path.join(root, "src/lib/db/migrations/postgres/040-passkeys.js"), "utf8");
    expect(source).not.toMatch(/apiKeys|providerConnections|DROP|password/);
    expect(wrapper).toContain('export { default } from "../040-passkeys.js"');
    expect(wrapper).not.toMatch(/No-op on PG/);
    const migration = (await import("../../src/lib/db/migrations/postgres/040-passkeys.js")).default;
    const sql = [];
    migration.up({
      driver: "pg",
      exec(text) { sql.push(text); },
    });
    const joined = sql.join("\n");
    expect(joined).toContain('CREATE TABLE IF NOT EXISTS "passkeys"');
    expect(joined).toContain('CREATE TABLE IF NOT EXISTS "passkeySessionRevocations"');
    expect(joined).toContain('"publicKey" TEXT NOT NULL');
    expect(joined).toContain('"counter" BIGINT NOT NULL DEFAULT 0 CHECK (counter >= 0)');
    expect(joined).not.toMatch(/DROP|apiKeys|providerConnections/);
    const check = spawnSync(process.execPath, ["scripts/check-postgres-migrations.mjs"], {
      cwd: root,
      encoding: "utf8",
      timeout: 30_000,
    });
    expect(check.status, check.stderr || check.stdout).toBe(0);
  });
});

describe("passkey credential persistence", () => {
  async function openDb() {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "passkey-db-"));
    process.env.DATA_DIR = tempDir;
    process.env.DURINDOOR_DATABASE_ENGINE = "sqlite";
    await closeAdapter();
    return import("../../src/lib/db/index.js");
  }

  it("stores a public seven-field passkey, advances counters atomically, and revokes the deleted credential", async () => {
    const db = await openDb();
    const created = await db.createPasskey(credential("cred-1"));
    expect(created.ok).toBe(true);
    expect(Object.keys(created.passkey).sort()).toEqual(
      ["backedUp", "createdAt", "deviceType", "id", "lastUsedAt", "name", "rpId"]
    );
    expect(created.passkey).toMatchObject({ id: "cred-1", backedUp: false, lastUsedAt: null, rpId: "router.example.com" });
    expect(created.passkey.publicKey).toBeUndefined();
    expect(created.passkey.counter).toBeUndefined();
    expect(created.passkey.transports).toBeUndefined();
    expect(created.record.publicKey).toBe("pkmaterialcred-1");
    expect(await db.countPasskeys()).toBe(1);
    expect(await db.countRemotePasskeys()).toBe(1);
    expect((await db.passkeySessionAllows({ passkeyId: "cred-1", sessionEpoch: "initial" })).allowed).toBe(true);

    const zero = await db.commitVerifiedPasskeyCounter({ id: "cred-1", expectedCounter: 0, newCounter: 0, now: "2026-01-01T00:00:00.000Z" });
    expect(zero).toMatchObject({ ok: true, counter: 0, reason: "zero-counter" });
    expect((await db.getPasskeyById("cred-1")).counter).toBe(0);
    expect((await db.getPasskeyById("cred-1")).lastUsedAt).toBe("2026-01-01T00:00:00.000Z");

    const advanced = await db.commitVerifiedPasskeyCounter({ id: "cred-1", expectedCounter: 0, newCounter: 2, now: "2026-01-01T00:00:01.000Z" });
    expect(advanced).toMatchObject({ ok: true, counter: 2, reason: "advanced" });
    expect(await db.commitVerifiedPasskeyCounter({ id: "cred-1", expectedCounter: 2, newCounter: 2 })).toMatchObject({ ok: false, reason: "replay" });
    expect(await db.commitVerifiedPasskeyCounter({ id: "cred-1", expectedCounter: 2, newCounter: 1 })).toMatchObject({ ok: false, reason: "rollback" });
    expect(await db.commitVerifiedPasskeyCounter({ id: "cred-1", expectedCounter: 0, newCounter: 3 })).toMatchObject({ ok: false, reason: "conflict" });
    expect((await db.getPasskeyById("cred-1")).counter).toBe(2);

    const raced = await Promise.all([
      callWorker(tempDir, "commitVerifiedPasskeyCounter", { id: "cred-1", expectedCounter: 2, newCounter: 4, now: "2026-01-01T00:00:02.000Z" }),
      callWorker(tempDir, "commitVerifiedPasskeyCounter", { id: "cred-1", expectedCounter: 2, newCounter: 4, now: "2026-01-01T00:00:02.000Z" }),
    ]);
    expect(raced.filter((result) => result.ok).length).toBe(1);
    expect(raced.filter((result) => result.reason === "conflict").length).toBe(1);
    expect((await db.getPasskeyById("cred-1")).counter).toBe(4);

    expect((await db.renamePasskey("cred-1", "Work laptop")).passkey.name).toBe("Work laptop");
    expect(await db.renamePasskey("missing-id", "x")).toMatchObject({ ok: false, status: 404 });

    const removed = await db.deletePasskey("cred-1", { now: "2026-01-01T00:00:03.000Z" });
    expect(removed).toMatchObject({
      ok: true,
      revoked: { passkeyId: "cred-1", sessionEpoch: "initial", revokedAt: "2026-01-01T00:00:03.000Z" },
    });
    expect(await db.getPasskeyById("cred-1")).toBeNull();
    expect(await db.passkeySessionAllows({ passkeyId: "cred-1", sessionEpoch: "initial" })).toMatchObject({ allowed: false, reason: "missing" });
    expect(await db.deletePasskey("cred-1")).toMatchObject({ ok: false, status: 404 });

    const again = await db.createPasskey({ ...credential("cred-1"), counter: 0 }, { now: "2026-01-01T00:00:04.000Z" });
    expect(again.ok).toBe(true);
    expect(await db.passkeySessionAllows({ passkeyId: "cred-1", sessionEpoch: "initial" })).toMatchObject({ allowed: false, reason: "revoked" });
    expect(await db.passkeySessionAllows({
      passkeyId: "cred-1",
      sessionEpoch: "initial",
      issuedAt: "2026-01-01T00:00:05.000Z",
    })).toMatchObject({ allowed: true, reason: "reenrolled" });
  });

  it("caps enrollment at 20 and blocks removal of the last remote credential in only mode", async () => {
    const db = await openDb();
    const { getAdapter } = await import("../../src/lib/db/driver.js");
    const adapter = await getAdapter();
    adapter.run(
      `INSERT INTO settings(id, data) VALUES(1, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data`,
      [JSON.stringify({ passkeyMode: "only", passwordSessionEpoch: "epoch-9", password: "stored-secret-hash" })]
    );
    for (let index = 0; index < 19; index += 1) {
      const saved = await db.createPasskey(credential(`cred-${index}`), { now: `2026-02-01T00:00:${String(index).padStart(2, "0")}.000Z` });
      expect(saved.ok, saved.reason).toBe(true);
    }
    const raced = await Promise.all([
      callWorker(tempDir, "createPasskey", credential("cred-race-a")),
      callWorker(tempDir, "createPasskey", credential("cred-race-b")),
    ]);
    expect(raced.filter((result) => result.ok).length).toBe(1);
    expect(raced.filter((result) => result.reason === "capacity").length).toBe(1);
    expect(await db.countPasskeys()).toBe(20);
    expect(await db.createPasskey(credential("cred-overflow"))).toMatchObject({ ok: false, status: 409, reason: "capacity" });

    const local = await db.createPasskey(credential("local-1", "localhost"));
    expect(local).toMatchObject({ ok: false, reason: "capacity" });
    const removed = await db.deletePasskey("cred-0", { now: "2026-02-02T00:00:00.000Z" });
    expect(removed.ok).toBe(true);
    expect(removed.revoked.sessionEpoch).toBe("epoch-9");
    expect(await db.passkeySessionAllows({ passkeyId: "cred-0", sessionEpoch: "epoch-9" })).toMatchObject({ allowed: false, reason: "missing" });
    const survivor = "cred-1";
    while ((await db.countPasskeys()) > 1) {
      const next = (await db.getPasskeys()).find((row) => row.id !== survivor && row.rpId !== "localhost");
      expect(await db.deletePasskey(next.id)).toMatchObject({ ok: true });
    }
    expect(await db.deletePasskey(survivor)).toMatchObject({ ok: false, status: 409, reason: "last-remote" });
    expect(await db.getPasskeyById(survivor)).toMatchObject({ id: survivor });
    const addedLocal = await db.createPasskey(credential("local-2", "app.localhost"));
    expect(addedLocal.ok).toBe(true);
    expect(await db.countRemotePasskeys()).toBe(1);
    expect(await db.deletePasskey("local-2")).toMatchObject({ ok: true });
    expect(await db.getPasskeyById(survivor)).toBeTruthy();
  });

  it("keeps passkeys out of portable export and import while preserving an unrelated secret", async () => {
    const db = await openDb();
    const { getAdapter } = await import("../../src/lib/db/driver.js");
    const adapter = await getAdapter();
    adapter.run(
      `INSERT INTO settings(id, data) VALUES(1, ?)`,
      [JSON.stringify({ password: "stored-secret-hash", passwordSessionEpoch: "epoch-1", passkeyMode: "on", theme: "kept-theme" })]
    );
    adapter.run(
      `INSERT INTO apiKeys(id, key, isActive, isAdmin, createdAt) VALUES(?, ?, 1, 0, ?)`,
      ["key-1", "opaque-key-secret", "2026-03-01T00:00:00.000Z"]
    );
    expect((await db.createPasskey(credential("cred-export"))).ok).toBe(true);

    const scrubbed = await db.exportDb({ includeSecrets: false });
    const full = await db.exportDb({ includeSecrets: true });
    for (const bundle of [scrubbed, full]) {
      expect(bundle.passkeys).toBeUndefined();
      expect(bundle.passkeySessionRevocations).toBeUndefined();
      expect(JSON.stringify(bundle)).not.toContain("cred-export");
      expect(JSON.stringify(bundle)).not.toContain("pkmaterialcred-export");
    }
    expect(JSON.stringify(scrubbed)).not.toContain("opaque-key-secret");
    expect(JSON.stringify(scrubbed)).not.toContain("stored-secret-hash");
    expect(JSON.stringify(full)).toContain("opaque-key-secret");
    expect(full.settings.theme).toBe("kept-theme");
    expect(full.settings.passkeyMode).toBe("on");

    const poisoned = {
      ...full,
      passkeys: [{ id: "evil-passkey", publicKey: "evil-material" }],
      passkeySessionRevocations: [{ passkeyId: "evil-passkey", sessionEpoch: "epoch-1", revokedAt: "2026-03-02T00:00:00.000Z" }],
    };
    await db.importDb(poisoned);
    expect(await db.getPasskeyById("cred-export")).toMatchObject({ publicKey: "pkmaterialcred-export" });
    expect(await db.getPasskeyById("evil-passkey")).toBeNull();
    const settings = JSON.parse(adapter.get(`SELECT data FROM settings WHERE id = 1`).data);
    expect(settings.password).toBe("stored-secret-hash");
    expect(settings.theme).toBe("kept-theme");
    expect(adapter.get(`SELECT key FROM apiKeys WHERE id = ?`, ["key-1"]).key).toBe("opaque-key-secret");
  });
});
