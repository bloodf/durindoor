import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createBetterSqliteAdapter } from "../../src/lib/db/adapters/betterSqliteAdapter.js";
import { applyVersionedMigrations } from "../../src/lib/db/migrate.js";
import migration from "../../src/lib/db/migrations/039-combo-custom-prompt.js";
import pgMigration from "../../src/lib/db/migrations/postgres/039-combo-custom-prompt.js";
import { MIGRATIONS } from "../../src/lib/db/migrations/index.js";
import { PG_MIGRATIONS } from "../../src/lib/db/migrations/postgres/index.js";
import { TABLES } from "../../src/lib/db/schema.js";
import { translateCreateTable } from "../../src/lib/db/dialects/postgres/translate.js";

const originalDataDir = process.env.DATA_DIR;
let directory;
let db;
let repo;
let collection;
let item;
const request = (body) => new Request("http://localhost/api/combos", {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
});
const context = (id) => ({ params: Promise.resolve({ id }) });

beforeEach(async () => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), "combo5433-"));
  process.env.DATA_DIR = directory;
  vi.resetModules();
  repo = await import("../../src/lib/db/index.js");
  db = await (await import("../../src/lib/db/driver.js")).getAdapter();
  collection = await import("../../src/app/api/combos/route.js");
  item = await import("../../src/app/api/combos/[id]/route.js");
});

afterEach(async () => {
  await db?.close();
  Object.assign(global._dbAdapter, { instance: null, initPromise: null, file: null, cacheKey: null });
  fs.rmSync(directory, { recursive: true, force: true });
  if (originalDataDir === undefined) delete process.env.DATA_DIR;
  else process.env.DATA_DIR = originalDataDir;
});

describe("#5433 relational combo prompts", () => {
  it("normalizes creation and distinguishes omitted updates from explicit clears", async () => {
    const combo = await repo.createCombo({ name: "prompt", models: ["openai/gpt-4"], customPrompt: "  Be concise.\n ", noLog: true });
    expect(combo.customPrompt).toBe("Be concise.");
    expect(await repo.updateCombo(combo.id, {})).toMatchObject({ customPrompt: "Be concise.", noLog: true, models: combo.models, members: combo.members });
    for (const value of [null, 42, false, {}, [], " \n ", undefined]) {
      await repo.updateCombo(combo.id, { customPrompt: "reset" });
      expect((await repo.updateCombo(combo.id, { customPrompt: value })).customPrompt).toBeNull();
      expect(db.get("SELECT customPrompt FROM combos WHERE id = ?", [combo.id])).toEqual({ customPrompt: null });
    }
    expect((await repo.createCombo({ name: "legacy", models: [] })).customPrompt).toBeNull();
    for (const [index, customPrompt] of [null, 42, false, {}, [], " "].entries()) {
      expect((await repo.createCombo({ name: `empty-${index}`, models: [], customPrompt })).customPrompt).toBeNull();
    }
    expect((await repo.getCombos()).find((row) => row.id === combo.id).noLog).toBe(true);
  });

  it("round-trips real API creation, reads, updates and deletion while retaining validation", async () => {
    const response = await collection.POST(request({ name: "api", models: ["openai/gpt-4"], customPrompt: "  API prompt  ", noLog: true }));
    expect(response.status).toBe(201);
    const combo = await response.json();
    expect(combo).toMatchObject({ customPrompt: "API prompt", noLog: true });
    expect(await (await item.GET(null, context(combo.id))).json()).toMatchObject({ customPrompt: "API prompt" });
    expect((await (await collection.GET()).json()).combos).toEqual([expect.objectContaining({ id: combo.id, customPrompt: "API prompt" })]);
    expect(await (await item.PUT(request({ kind: "fallback" }), context(combo.id))).json()).toMatchObject({ customPrompt: "API prompt", kind: "fallback", noLog: true });
    expect(await (await item.PUT(request({ customPrompt: "  " }), context(combo.id))).json()).toMatchObject({ customPrompt: null });
    expect((await collection.POST(request({ name: "bad name", customPrompt: "x" }))).status).toBe(400);
    expect((await item.PUT(request({ models: null, customPrompt: "invalid" }), context(combo.id))).status).toBe(400);
    expect((await repo.getComboById(combo.id)).customPrompt).toBeNull();
    expect((await item.DELETE(null, context(combo.id))).status).toBe(200);
    expect((await item.GET(null, context(combo.id))).status).toBe(404);
  });

  it("inserts the API prompt atomically and rolls back a later transaction failure", async () => {
    // Reject the old two-write path at its first INSERT, before any patch can run.
    db.exec(`CREATE TRIGGER require_prompt BEFORE INSERT ON combos
      WHEN NEW.customPrompt IS NOT 'atomic prompt'
      BEGIN SELECT RAISE(ABORT, 'prompt missing from insert'); END;`);
    const created = await collection.POST(request({ name: "atomic", models: ["openai/gpt-4"], customPrompt: " atomic prompt ", noLog: true }));
    expect(created.status).toBe(201);
    const combo = await created.json();
    expect(db.get("SELECT customPrompt FROM combos WHERE id = ?", [combo.id])).toEqual({ customPrompt: "atomic prompt" });
    expect((await repo.getComboById(combo.id)).noLog).toBe(true);

    // noLog is persisted after the combo INSERT, inside the same transaction.
    db.exec(`CREATE TRIGGER fail_no_log BEFORE INSERT ON kv
      WHEN NEW.scope = 'comboNoLog'
      BEGIN SELECT RAISE(ABORT, 'injected noLog failure'); END;`);
    const failed = await collection.POST(request({ name: "retry", models: ["openai/gpt-4"], customPrompt: "atomic prompt", noLog: true }));
    expect(failed.status).toBe(500);
    expect(db.get("SELECT id FROM combos WHERE name = ?", ["retry"])).toBeUndefined();
    expect(db.all("SELECT key FROM kv WHERE scope = ?", ["comboNoLog"])).toEqual([{ key: combo.id }]);
    db.exec("DROP TRIGGER fail_no_log");
    expect((await collection.POST(request({ name: "retry", models: ["openai/gpt-4"], customPrompt: "atomic prompt", noLog: true }))).status).toBe(201);
    expect((await repo.getComboByName("retry")).customPrompt).toBe("atomic prompt");
  });

  it("preserves full and legacy import/export metadata and independent ordered settings", async () => {
    const combo = await repo.createCombo({ name: "backup", models: ["openai/gpt-4"], members: [{ id: "openai/gpt-4", weight: 3 }], invariant: { allowedProviders: ["openai"] }, customPrompt: "stored", noLog: true });
    await repo.updateSettings({ comboPrompts: ["first", "second"] });
    const snapshot = await repo.exportDb();
    expect(snapshot.combos[0]).toMatchObject({ customPrompt: "stored", members: combo.members, invariant: combo.invariant, noLog: true });
    await repo.importDb(snapshot);
    await repo.importDb(snapshot);
    expect(await repo.getComboById(combo.id)).toMatchObject({ customPrompt: "stored", members: combo.members, invariant: combo.invariant, noLog: true });
    expect((await repo.getSettings()).comboPrompts).toEqual(["first", "second"]);
    delete snapshot.combos[0].customPrompt;
    await repo.importDb(snapshot);
    expect((await repo.getComboById(combo.id)).customPrompt).toBeNull();
    snapshot.combos[0].customPrompt = "  restored  ";
    await repo.importDb(snapshot);
    expect((await repo.exportDb()).combos[0].customPrompt).toBe("restored");
  });

  it("selectively transfers prompts without touching opaque provider or key secrets", async () => {
    db.run("INSERT INTO providerConnections(id, provider, authType, data, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?)", ["opaque-provider", "openai", "apikey", '{"apiKey":"opaque-provider-secret"}', "before", "before"]);
    db.run("INSERT INTO apiKeys(id, key, createdAt) VALUES (?, ?, ?)", ["opaque-key", "opaque-key-secret", "before"]);
    const secrets = () => ({ providers: db.all("SELECT * FROM providerConnections"), keys: db.all("SELECT * FROM apiKeys") });
    const before = secrets();
    const combo = await repo.createCombo({ name: "portable", models: ["openai/gpt-4"], customPrompt: "portable prompt", noLog: true });
    const selection = { providers: [], combos: [combo.id] };
    const bundle = await repo.exportSelectiveDb(selection);
    expect(bundle.combos[0].customPrompt).toBe("portable prompt");
    expect(JSON.stringify(bundle)).not.toContain("opaque-provider-secret");
    expect(JSON.stringify(bundle)).not.toContain("opaque-key-secret");
    await repo.updateCombo(combo.id, { customPrompt: "changed" });
    await repo.importSelectiveDb(bundle, selection);
    await repo.importSelectiveDb(bundle, selection);
    expect(await repo.getComboById(combo.id)).toMatchObject({ customPrompt: "portable prompt", noLog: true });
    delete bundle.combos[0].customPrompt;
    await repo.importSelectiveDb(bundle, selection);
    expect((await repo.getComboById(combo.id)).customPrompt).toBeNull();
    expect(secrets()).toEqual(before);
  });
});

describe("migration 039 offline engine parity", () => {
  it("registers the shared migration and fresh SQLite/PG nullable column", () => {
    expect(MIGRATIONS.find((row) => row.version === 39)).toBe(migration);
    expect(PG_MIGRATIONS.find((row) => row.version === 39)).toBe(pgMigration);
    expect(pgMigration).toBe(migration);
    expect(TABLES.combos.columns.customPrompt).toBe("TEXT");
    expect(translateCreateTable("combos", TABLES.combos).createSql).toMatch(/"customPrompt" TEXT/);
    expect(db.all("PRAGMA table_info(combos)").find((column) => column.name === "customPrompt").notnull).toBe(0);
  });

  it.each(["sqlite", "pg"])("upgrades a legacy row, rolls back failures, retries and reopens with %s", (engine) => {
    const file = path.join(directory, `legacy-${engine}.sqlite`);
    let fixture = createBetterSqliteAdapter(file);
    fixture.exec(`CREATE TABLE _meta(key TEXT PRIMARY KEY, value TEXT NOT NULL);
      INSERT INTO _meta VALUES ('schemaVersion', '38'), ('appliedMigrations', '[38]');
      CREATE TABLE combos(id TEXT PRIMARY KEY, name TEXT, models TEXT, updatedAt TEXT);
      INSERT INTO combos VALUES ('legacy', 'unchanged', '[]', 'old');
      CREATE TABLE providerConnections(id TEXT PRIMARY KEY, data TEXT);
      INSERT INTO providerConnections VALUES ('provider', 'opaque encrypted provider bytes');
      CREATE TABLE apiKeys(id TEXT PRIMARY KEY, key TEXT);
      INSERT INTO apiKeys VALUES ('key', 'opaque encrypted key bytes');`);
    const statements = [];
    const adapter = engine === "sqlite" ? fixture : {
      ...fixture, driver: "pg", capabilities: { isPostgres: true },
      all(sql, params) {
        if (sql.includes("information_schema.columns")) {
          expect(sql).toContain("table_schema = current_schema()");
          expect(params).toEqual(["combos"]);
          return fixture.all("PRAGMA table_info(combos)");
        }
        return fixture.all(sql, params);
      },
      get(sql, params) { return fixture.get(sql.replace(/\$\d+/g, "?"), params); },
      run(sql, params) { return fixture.run(sql.replace(/\$\d+/g, "?"), params); },
      exec(sql) { statements.push(sql); return fixture.exec(sql); },
    };
    try {
      const before = fixture.all("SELECT * FROM combos");
      expect(() => applyVersionedMigrations(adapter, [{ ...migration, up(target) { migration.up(target); throw new Error("injected failure"); } }])).toThrow("injected failure");
      expect(fixture.all("SELECT * FROM combos")).toEqual(before);
      expect(fixture.get("SELECT value FROM _meta WHERE key = 'schemaVersion'").value).toBe("38");
      expect(applyVersionedMigrations(adapter, [pgMigration]).applied).toBe(1);
      expect(fixture.all("SELECT id, name, models, updatedAt FROM combos")).toEqual(before);
      expect(fixture.get("SELECT customPrompt FROM combos")).toEqual({ customPrompt: null });
      fixture.run("UPDATE combos SET customPrompt = ?", ["retained"]);
      // An older writer omits the new column. It can still read/update old
      // fields, and newly inserted legacy rows receive the harmless NULL.
      fixture.run("UPDATE combos SET name = ? WHERE id = ?", ["old-writer", "legacy"]);
      fixture.run("INSERT INTO combos(id, name, models, updatedAt) VALUES (?, ?, ?, ?)", ["old-insert", "old", "[]", "old"]);
      expect(fixture.get("SELECT customPrompt FROM combos WHERE id = ?", ["old-insert"])).toEqual({ customPrompt: null });
      migration.up(adapter);
      expect(applyVersionedMigrations(adapter, [migration]).applied).toBe(0);
      expect(fixture.all("SELECT * FROM providerConnections")).toEqual([{ id: "provider", data: "opaque encrypted provider bytes" }]);
      expect(fixture.all("SELECT * FROM apiKeys")).toEqual([{ id: "key", key: "opaque encrypted key bytes" }]);
      if (engine === "pg") expect(statements).toContain('ALTER TABLE "combos" ADD COLUMN "customPrompt" TEXT');
      fixture.close();
      fixture = createBetterSqliteAdapter(file);
      expect(applyVersionedMigrations(fixture, [{ ...migration, up() { throw new Error("unexpected replay"); } }]).applied).toBe(0);
      expect(fixture.get("SELECT customPrompt FROM combos").customPrompt).toBe("retained");
    } finally { fixture.close(); }
  });
});
