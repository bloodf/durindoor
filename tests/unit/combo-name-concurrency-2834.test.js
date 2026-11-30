import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// A disposable data directory keeps this file off any host database, service
// or provider account.
const previous = process.env.DATA_DIR;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "combo-2834-"));
process.env.DATA_DIR = dir;
delete global._dbAdapter;
const db = await import("../../src/lib/db/index.js");
const { createComboManaged, updateComboManaged } = await import("../../src/lib/combos/comboManagement.js");
let adapter;
beforeAll(async () => {
  await db.initDb();
  adapter = await import("../../src/lib/db/driver.js").then((m) => m.getAdapter());
});
afterAll(() => {
  global._dbAdapter?.instance?.close?.();
  delete global._dbAdapter;
  if (previous === undefined) delete process.env.DATA_DIR;
  else process.env.DATA_DIR = previous;
  fs.rmSync(dir, { recursive: true, force: true });
});

// The combo graph is ordered by `createdAt ASC, id ASC` and a case-insensitive
// name resolves to the first matching row in that order, so the fixtures below
// pin distinct stored dates instead of relying on the wall clock.
const OLDER_DATE = "2020-01-01T00:00:00.000Z";
const MIDDLE_DATE = "2021-01-01T00:00:00.000Z";
const NEWER_DATE = "2022-01-01T00:00:00.000Z";
const FORGED_DATE = "9999-12-31T23:59:59.999Z";

/**
 * Freeze the exact-name lookup a writer performs outside the combo graph write
 * transaction.
 *
 * The exact name must be claimed inside the graph lock. A lookup that runs
 * before the lock is a time-of-check/time-of-use read: two writers can both
 * read "free" and only then race for the write, and the loser reaches the
 * statement instead of being reported as a conflict. This gate answers every
 * availability lookup outside the transaction with the state the name had
 * before the race started, so a race fails unless the claim happens inside
 * the transaction. Inside the transaction the lookup sees live committed rows,
 * which is the state the invariant has to be checked against.
 *
 * The gate only changes what an outside-transaction lookup observes. Every
 * write, every read inside a transaction and the stored rows themselves stay
 * real SQLite work.
 */
function freezeExactNameLookupOutsideTransaction() {
  const originalGet = adapter.get.bind(adapter);
  const originalTransaction = adapter.transaction.bind(adapter);
  const NAME_LOOKUP = /^SELECT \* FROM combos WHERE name = \?$/;
  let depth = 0;
  let frozen = null;
  adapter.transaction = (fn) => originalTransaction((...args) => {
    depth += 1;
    try { return fn(...args); } finally { depth -= 1; }
  });
  adapter.get = (sql, params = []) => {
    if (depth === 0 && NAME_LOOKUP.test(String(sql).trim())) return frozen;
    return originalGet(sql, params);
  };
  return {
    /** Answer every outside-transaction lookup with this row. */
    freeze(row = null) { frozen = row; },
    restore() {
      adapter.get = originalGet;
      adapter.transaction = originalTransaction;
    },
  };
}

/**
 * Reshape the disposable `combos` table, keeping every row.
 *
 * A legacy install can hold two rows with the same exact name, because the
 * UNIQUE constraint on `combos.name` only exists for tables created with it.
 * The disposable database is reshaped to that legacy layout so the write
 * invariant can be checked against a table that does not back it up.
 */
function rebuildCombosTable({ uniqueName }) {
  const info = adapter.all(`PRAGMA table_info(combos)`);
  const defs = info.map((column) => {
    if (column.name === "name") return `name ${uniqueName ? "TEXT UNIQUE NOT NULL" : "TEXT NOT NULL"}`;
    const parts = [column.name, column.type];
    if (column.notnull) parts.push("NOT NULL");
    if (column.pk) parts.push("PRIMARY KEY");
    if (column.dflt_value !== null && column.dflt_value !== undefined) parts.push(`DEFAULT ${column.dflt_value}`);
    return parts.join(" ");
  });
  const columnList = info.map((column) => column.name).join(", ");
  adapter.exec(`CREATE TABLE combos_rebuild (${defs.join(", ")})`);
  adapter.exec(`INSERT INTO combos_rebuild (${columnList}) SELECT ${columnList} FROM combos`);
  adapter.exec(`DROP TABLE combos`);
  adapter.exec(`ALTER TABLE combos_rebuild RENAME TO combos`);
  adapter.exec(`CREATE INDEX IF NOT EXISTS idx_combo_name_nocase ON combos(name COLLATE NOCASE)`);
}

describe("combo exact-name write invariant (#2834)", () => {
  it("lets only one of two simultaneous creates of the same exact name persist", async () => {
    const gate = freezeExactNameLookupOutsideTransaction();
    gate.freeze(null);
    try {
      const outcomes = await Promise.allSettled([
        createComboManaged({ name: "RaceCreate2834", models: ["provider/model"] }),
        createComboManaged({ name: "RaceCreate2834", models: ["provider/model"] }),
      ]);
      const fulfilled = outcomes.filter((outcome) => outcome.status === "fulfilled");
      const rejected = outcomes.filter((outcome) => outcome.status === "rejected");

      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      // The loser is a client conflict, not a raw driver failure that the REST
      // route would answer with a generic 500.
      expect(rejected[0].reason).toMatchObject({ message: "Combo name already exists", status: 400 });
      expect(rejected[0].reason.name).toBe("ComboManagementError");

      const rows = (await db.getCombos()).filter((combo) => combo.name === "RaceCreate2834");
      expect(rows).toHaveLength(1);
      expect(rows[0].id).toBe(fulfilled[0].value.id);
    } finally {
      gate.restore();
    }
  });

  it("lets only one of two simultaneous renames onto the same exact name persist", async () => {
    const first = await db.createCombo({ name: "RenameA2834", models: ["provider/model"] });
    const second = await db.createCombo({ name: "RenameB2834", models: ["provider/model"] });
    const key = await db.createApiKey("rename-race-2834", "machine-2834", ["RenameA2834", "RenameB2834"]);

    const gate = freezeExactNameLookupOutsideTransaction();
    gate.freeze(null);
    try {
      const outcomes = await Promise.allSettled([
        updateComboManaged(first.id, { name: "RenameTarget2834" }),
        updateComboManaged(second.id, { name: "RenameTarget2834" }),
      ]);
      const fulfilled = outcomes.filter((outcome) => outcome.status === "fulfilled");
      const rejected = outcomes.filter((outcome) => outcome.status === "rejected");

      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      expect(rejected[0].reason).toMatchObject({ message: "Combo name already exists", status: 400 });
      expect(rejected[0].reason.name).toBe("ComboManagementError");

      // One row carries the target name, the other keeps the name it had.
      const renamed = (await db.getCombos()).filter((combo) => combo.name === "RenameTarget2834");
      expect(renamed).toHaveLength(1);
      expect(renamed[0].id).toBe(fulfilled[0].value.id);
      const loserId = renamed[0].id === first.id ? second.id : first.id;
      const loser = await db.getComboById(loserId);
      expect(loser.name).not.toBe("RenameTarget2834");
      expect(loser.models).toEqual(["provider/model"]);

      // The grants follow the winner's rename and stay attached to the loser.
      const allowed = (await db.getApiKeys()).find((entry) => entry.id === key.id).allowedCombos;
      expect(allowed).toContain("RenameTarget2834");
      expect(allowed.filter((name) => name === "RenameA2834" || name === "RenameB2834")).toHaveLength(1);
    } finally {
      gate.restore();
    }
  });

  it("keeps differently cased names as two separate combos", async () => {
    const exact = await createComboManaged({ name: "Case2834", models: ["provider/model"] });
    const lower = await createComboManaged({ name: "case2834", models: ["provider/model"] });
    const upper = await createComboManaged({ name: "CASE2834", models: ["provider/model"] });

    expect(new Set([exact.id, lower.id, upper.id]).size).toBe(3);
    expect((await db.getCombos()).filter((combo) => combo.name.toLowerCase() === "case2834")).toHaveLength(3);

    // Exact-first routing: an exact name always wins over its case variants.
    expect((await db.getComboForModel("Case2834")).id).toBe(exact.id);
    expect((await db.getComboForModel("case2834")).id).toBe(lower.id);
    expect((await db.getComboForModel("CASE2834")).id).toBe(upper.id);

    // The fallback is stable: the oldest stored row answers a name that has no
    // exact match.
    adapter.run("UPDATE combos SET createdAt = ? WHERE id = ?", [OLDER_DATE, exact.id]);
    adapter.run("UPDATE combos SET createdAt = ? WHERE id = ?", [MIDDLE_DATE, lower.id]);
    adapter.run("UPDATE combos SET createdAt = ? WHERE id = ?", [NEWER_DATE, upper.id]);
    expect((await db.getComboForModel("cAsE2834")).id).toBe(exact.id);
  });

  it("keeps a case-variant sibling untouched when one of the pair is edited", async () => {
    const upper = await createComboManaged({ name: "Sibling2834", models: ["provider/model"] });
    const lower = await createComboManaged({ name: "sibling2834", models: ["provider/model"] });

    const updated = await updateComboManaged(upper.id, { models: ["provider/model-two"] });

    expect(updated.name).toBe("Sibling2834");
    expect(updated.models).toEqual(["provider/model-two"]);
    const sibling = await db.getComboById(lower.id);
    expect(sibling.name).toBe("sibling2834");
    expect(sibling.models).toEqual(["provider/model"]);
  });

  it("keeps the stored id and creation date when the update body carries another one", async () => {
    const combo = await createComboManaged({ name: "Stored2834", models: ["provider/model"] });
    adapter.run("UPDATE combos SET createdAt = ? WHERE id = ?", [OLDER_DATE, combo.id]);

    const updated = await updateComboManaged(combo.id, { id: "~", createdAt: FORGED_DATE, models: ["provider/model-two"] });

    expect(updated.id).toBe(combo.id);
    expect(updated.createdAt).toBe(OLDER_DATE);
    const stored = await db.getComboById(combo.id);
    expect(stored.id).toBe(combo.id);
    expect(stored.createdAt).toBe(OLDER_DATE);
    expect(stored.models).toEqual(["provider/model-two"]);
  });

  it("rejects an unusable name before anything is persisted", async () => {
    await expect(createComboManaged({ name: "" })).rejects.toMatchObject({ message: "Name is required", status: 400 });
    await expect(createComboManaged({ name: null })).rejects.toMatchObject({ message: "Name is required", status: 400 });
    await expect(createComboManaged({ name: 123 })).rejects.toMatchObject({ message: "Name must be a string", status: 400 });
    await expect(updateComboManaged("missing-2834", { name: null })).rejects.toMatchObject({ message: "Name is required", status: 400 });
    await expect(updateComboManaged("missing-2834", { name: 42 })).rejects.toMatchObject({ message: "Name must be a string", status: 400 });
  });

  it("claims the exact name on a table that does not back it up with a constraint", async () => {
    // A legacy install can hold two rows with the same exact name, because the
    // UNIQUE constraint on `combos.name` only exists for tables created with
    // it. The disposable database is reshaped to that legacy layout so the
    // invariant is checked against the application and not against the schema.
    rebuildCombosTable({ uniqueName: false });
    const duplicateId = "duplicate-2834-row";
    const legacyId = "legacy-2834-row";
    try {
      const first = await db.createCombo({ name: "Duplicate2834", models: ["provider/model"] });
      const now = new Date().toISOString();
      adapter.run(
        `INSERT INTO combos(id, name, kind, models, members, invariant, capabilities, allowedConnectionIds, customPrompt, createdAt, updatedAt) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [duplicateId, "Duplicate2834", null, JSON.stringify(["provider/model-two"]), JSON.stringify([{ id: "provider/model-two", weight: 1 }]), null, null, JSON.stringify([]), null, now, now]
      );
      adapter.run(
        `INSERT INTO combos(id, name, kind, models, members, invariant, capabilities, allowedConnectionIds, customPrompt, createdAt, updatedAt) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [legacyId, "Legacy2834", null, JSON.stringify(["provider/model"]), JSON.stringify([{ id: "provider/model", weight: 1 }]), null, null, JSON.stringify([]), null, now, now]
      );

      // The exact name is claimed even though the table accepts the duplicate.
      await expect(createComboManaged({ name: "Duplicate2834", models: ["provider/model"] }))
        .rejects.toMatchObject({ message: "Combo name already exists", status: 400 });
      await expect(createComboManaged({ name: "Legacy2834", models: ["provider/model"] }))
        .rejects.toMatchObject({ message: "Combo name already exists", status: 400 });

      // An unrelated edit of one duplicate is not blocked and leaves the other
      // row alone.
      const updated = await updateComboManaged(first.id, { models: ["provider/model-three"] });
      expect(updated.id).toBe(first.id);
      expect(updated.name).toBe("Duplicate2834");
      expect(updated.models).toEqual(["provider/model-three"]);
      const other = await db.getComboById(duplicateId);
      expect(other.name).toBe("Duplicate2834");
      expect(other.models).toEqual(["provider/model-two"]);

      // The same holds for the legacy row itself.
      const editedLegacy = await updateComboManaged(legacyId, { models: ["provider/model-four"] });
      expect(editedLegacy.name).toBe("Legacy2834");
      expect(editedLegacy.models).toEqual(["provider/model-four"]);
      expect((await db.getComboById(first.id)).models).toEqual(["provider/model-three"]);

      // A rename onto another row's exact name is a conflict.
      await expect(updateComboManaged(first.id, { name: "Legacy2834" }))
        .rejects.toMatchObject({ message: "Combo name already exists", status: 400 });
      expect((await db.getComboById(first.id)).name).toBe("Duplicate2834");
    } finally {
      // The legacy rows break the restored constraint, so they go first.
      adapter.run(`DELETE FROM combos WHERE id IN (?, ?)`, [duplicateId, legacyId]);
      rebuildCombosTable({ uniqueName: true });
    }
  });
});
