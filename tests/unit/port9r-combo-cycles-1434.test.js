import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const previous = process.env.DATA_DIR;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "combo-1434-"));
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

describe("combo graph validation", () => {
  it("rejects structured references on create and update and preserves stored rows", async () => {
    const a = await createComboManaged({ name: "Alpha1434", models: ["Beta1434"] });
    await expect(createComboManaged({ name: "Beta1434", models: [{ kind: "combo-ref", model: "Alpha1434" }] })).rejects.toMatchObject({ status: 400 });
    const b = await createComboManaged({ name: "Beta1434", models: ["provider/model"] });
    await expect(updateComboManaged(b.id, { models: [{ kind: "combo-ref", comboId: a.id }] })).rejects.toMatchObject({ status: 400 });
    expect((await db.getComboById(b.id)).models).toEqual(["provider/model"]);
  });
  it("rejects one of two competing writes that would close a cycle", async () => {
    const a = await db.createCombo({ name: "ConcurrentA1434", models: ["provider/model"] });
    const b = await db.createCombo({ name: "ConcurrentB1434", models: ["provider/model"] });
    const outcomes = await Promise.allSettled([
      updateComboManaged(a.id, { models: [b.name] }),
      updateComboManaged(b.id, { models: [a.name] })
    ]);
    expect(outcomes.filter((outcome) => outcome.status === "fulfilled")).toHaveLength(1);
    expect(outcomes.filter((outcome) => outcome.status === "rejected")[0].reason).toMatchObject({ status: 400 });
  });
  it("rejects rename cycles and reachable existing cycles without blocking unrelated writes", async () => {
    await db.createCombo({ name: "RenameTarget1434", models: ["Future1434"] });
    const candidate = await db.createCombo({ name: "Old1434", models: ["RenameTarget1434"] });
    await expect(updateComboManaged(candidate.id, { name: "Future1434" })).rejects.toMatchObject({ status: 400 });
    const x = await db.createCombo({ name: "ExistingX1434", models: ["provider/model"] });
    const y = await db.createCombo({ name: "ExistingY1434", models: ["ExistingX1434"] });
    adapter.run("UPDATE combos SET models = ?, members = ? WHERE id = ?", [JSON.stringify(["ExistingY1434"]), JSON.stringify([{ id: "ExistingY1434", weight: 1 }]), x.id]);
    await expect(createComboManaged({ name: "Touches1434", models: [y.name] })).rejects.toMatchObject({ status: 400 });
    await expect(createComboManaged({ name: "Independent1434", models: ["provider/model"] })).resolves.toMatchObject({ name: "Independent1434" });
  });
  it("keeps the stored combo id when the update body carries another id", async () => {
    const a = await db.createCombo({ name: "SelfRefA1434", models: ["provider/model"] });
    expect(a.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);

    // The body forges the combo id. The graph check must still replace the
    // stored row, otherwise the self-reference hides behind a second row with
    // the same name and the combo is persisted pointing at itself.
    await expect(updateComboManaged(a.id, { id: "~", models: ["SelfRefA1434"] }))
      .rejects.toMatchObject({ status: 400 });

    const stored = await db.getComboById(a.id);
    expect(stored.models).toEqual(["provider/model"]);
    expect(stored.id).toBe(a.id);
  });
  it("rejects a self-reference whatever the forged id sorts like", async () => {
    const a = await db.createCombo({ name: "SelfRefOrder1434", models: ["provider/model"] });

    // "zz" sorts after the stored uuid, so the combo name resolves to the
    // stored row while the forged id is still in the graph. The self-reference
    // must still fail instead of being persisted.
    await expect(updateComboManaged(a.id, { id: "zz", models: ["SelfRefOrder1434"] }))
      .rejects.toMatchObject({ status: 400 });

    expect((await db.getComboById(a.id)).models).toEqual(["provider/model"]);
  });
  it("ignores a forged id in the body and returns the stored id", async () => {
    const a = await db.createCombo({ name: "ForgedId1434", models: ["provider/model"] });

    const updated = await updateComboManaged(a.id, { id: "~", models: ["provider/model-two"] });

    expect(updated.id).toBe(a.id);
    const stored = await db.getComboById(a.id);
    expect(stored.id).toBe(a.id);
    expect(stored.models).toEqual(["provider/model-two"]);
  });
  it("accepts an update that carries the stored id", async () => {
    const a = await db.createCombo({ name: "ValidId1434", models: ["provider/model"] });

    const updated = await updateComboManaged(a.id, { id: a.id, models: ["provider/model-two"] });

    expect(updated.id).toBe(a.id);
    expect((await db.getComboById(a.id)).models).toEqual(["provider/model-two"]);
  });
});
