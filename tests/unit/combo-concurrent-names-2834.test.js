// Issue #2834: the exact-name preflight ran outside the write transaction, so
// interleaved writers could all pass it. The declared schema then rejected the
// loser with a raw constraint error (500); a combos table without that
// constraint stored the duplicate.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { disposeLoadedRequestDetailsRepo } from "../utils/requestDetailsCleanup.js";

const previous = process.env.DATA_DIR;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "combo-2834-"));
process.env.DATA_DIR = dir;
delete global._dbAdapter;
const db = await import("../../src/lib/db/index.js");
const { createComboManaged, updateComboManaged } = await import("../../src/lib/combos/comboManagement.js");
const createRoute = await import("../../src/app/api/combos/route.js");
const { TABLES, buildCreateTableSql } = await import("../../src/lib/db/schema.js");
let adapter;

beforeAll(async () => {
  await db.initDb();
  adapter = await import("../../src/lib/db/driver.js").then((m) => m.getAdapter());
});
afterAll(async () => {
  await disposeLoadedRequestDetailsRepo();
  global._dbAdapter?.instance?.close?.();
  delete global._dbAdapter;
  if (previous === undefined) delete process.env.DATA_DIR;
  else process.env.DATA_DIR = previous;
  fs.rmSync(dir, { recursive: true, force: true });
});

const models = ["provider/model"];
const named = async (name) => (await db.getCombos()).filter((combo) => combo.name === name);
const collision = { message: "Combo name already exists" };

async function expectOneWinner(writes, name) {
  const outcomes = await Promise.allSettled(writes);
  expect(outcomes.filter((o) => o.status === "fulfilled")).toHaveLength(1);
  for (const o of outcomes.filter((o) => o.status === "rejected")) {
    expect(o.reason).toMatchObject({ ...collision, status: 400 });
  }
  expect(await named(name)).toHaveLength(1);
}

// Rebuild the disposable table without UNIQUE(name), the only shape that can hold duplicates.
function dropNameConstraint() {
  adapter.transaction(() => {
    adapter.exec(`ALTER TABLE combos RENAME TO combos_unique`);
    adapter.exec(buildCreateTableSql("combos", { columns: { ...TABLES.combos.columns, name: "TEXT NOT NULL" } }));
    const columns = adapter.all(`PRAGMA table_info(combos_unique)`).map((column) => column.name).join(", ");
    adapter.exec(`INSERT INTO combos(${columns}) SELECT ${columns} FROM combos_unique`);
    adapter.exec(`DROP TABLE combos_unique`);
  });
}

// Order matters: the second shape rebuilds the table and the file never restores it.
describe.each([
  ["declared UNIQUE schema", "u", false],
  ["table without UNIQUE(name)", "n", true],
])("atomic exact combo names on the %s", (_label, tag, unconstrained) => {
  beforeAll(() => { if (unconstrained) dropNameConstraint(); });

  it("lets one of two interleaved creates win", async () => {
    const name = `${tag}-create-create`;
    await expectOneWinner([createComboManaged({ name, models }), createComboManaged({ name, models })], name);
  });

  it("lets only one of an interleaved rename and create take a name", async () => {
    const name = `${tag}-rename-create`;
    const source = await db.createCombo({ name: `${tag}-rename-source`, models });
    await expectOneWinner([updateComboManaged(source.id, { name }), createComboManaged({ name, models })], name);
  });

  it("lets one of two interleaved renames win and leaves the loser unchanged", async () => {
    const name = `${tag}-rename-rename`;
    const originals = [`${tag}-rename-a`, `${tag}-rename-b`];
    const a = await db.createCombo({ name: originals[0], models });
    const b = await db.createCombo({ name: originals[1], models });
    await expectOneWinner([updateComboManaged(a.id, { name }), updateComboManaged(b.id, { name })], name);
    const names = [(await db.getComboById(a.id)).name, (await db.getComboById(b.id)).name];
    expect(names.filter((value) => value === name)).toHaveLength(1);
    expect(names.filter((value) => originals.includes(value))).toHaveLength(1);
  });

  it("answers the losing REST create with 400, not 500", async () => {
    const post = () => createRoute.POST(new Request("http://localhost/api/combos", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: `${tag}-rest`, models }),
    }));
    const responses = await Promise.all([post(), post()]);
    expect(responses.map((r) => r.status).sort()).toEqual([201, 400]);
    expect((await responses.find((r) => r.status === 400).json()).error).toBe(collision.message);
  });

  it("rejects repository collisions without changing the row, its grants or noLog", async () => {
    await db.createCombo({ name: `${tag}-taken`, models });
    const other = await db.createCombo({ name: `${tag}-other`, models, noLog: true });
    const key = await db.createApiKey(`${tag}-restricted`, "machine", [`${tag}-other`]);
    const before = await db.getComboById(other.id);

    await expect(db.createCombo({ name: `${tag}-taken`, models })).rejects.toMatchObject(collision);
    await expect(db.updateCombo(other.id, { name: `${tag}-taken`, models: ["provider/changed"], noLog: false }))
      .rejects.toMatchObject(collision);

    expect(await named(`${tag}-taken`)).toHaveLength(1);
    expect(await db.getComboById(other.id)).toEqual(before);
    expect((await db.getApiKeys()).find((entry) => entry.id === key.id).allowedCombos).toEqual([`${tag}-other`]);
  });

  it("keeps case variants distinct and rejects each exact repeat", async () => {
    await createComboManaged({ name: `${tag}-Cased`, models });
    const lower = await createComboManaged({ name: `${tag}-cased`, models });
    await expect(createComboManaged({ name: `${tag}-Cased`, models })).rejects.toMatchObject(collision);
    await expect(updateComboManaged(lower.id, { name: `${tag}-Cased` })).rejects.toMatchObject(collision);
    await expect(updateComboManaged(lower.id, { name: `${tag}-CASED` })).resolves.toMatchObject({ name: `${tag}-CASED` });
  });
});

describe("rows already sharing a name", () => {
  beforeAll(() => dropNameConstraint());

  it("preserves legacy duplicates and still allows unrelated edits and renaming away", async () => {
    const first = await db.createCombo({ name: "legacy", models });
    const second = await db.createCombo({ name: "legacy-seed", models });
    adapter.run(`UPDATE combos SET name = ? WHERE id = ?`, ["legacy", second.id]);

    for (const combo of [first, second]) {
      // Dashboard saves resend the unchanged name.
      await expect(updateComboManaged(combo.id, { name: "legacy", models: ["provider/edited"] }))
        .resolves.toMatchObject({ id: combo.id, models: ["provider/edited"] });
      await expect(db.updateCombo(combo.id, { noLog: true })).resolves.toMatchObject({ name: "legacy" });
    }
    expect(await named("legacy")).toHaveLength(2);

    const outsider = await db.createCombo({ name: "legacy-outsider", models });
    await expect(updateComboManaged(outsider.id, { name: "legacy" })).rejects.toMatchObject(collision);
    await expect(updateComboManaged(second.id, { name: "legacy-resolved" })).resolves.toMatchObject({ name: "legacy-resolved" });
    expect(await named("legacy")).toHaveLength(1);
  });
});
