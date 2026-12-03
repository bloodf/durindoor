import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { disposeLoadedRequestDetailsRepo } from "../utils/requestDetailsCleanup.js";

const previous = process.env.DATA_DIR;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "combo-1423-"));
process.env.DATA_DIR = dir;
delete global._dbAdapter;
const db = await import("../../src/lib/db/index.js");
const managed = await import("../../src/lib/combos/comboManagement.js");
const createRoute = await import("../../src/app/api/combos/route.js");
const updateRoute = await import("../../src/app/api/combos/[id]/route.js");
const request = (body) => new Request("http://localhost/api/combos", {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
});

beforeAll(async () => { await db.initDb(); });
afterAll(async () => {
  await disposeLoadedRequestDetailsRepo();
  global._dbAdapter?.instance?.close?.();
  delete global._dbAdapter;
  if (previous === undefined) delete process.env.DATA_DIR;
  else process.env.DATA_DIR = previous;
  fs.rmSync(dir, { recursive: true, force: true });
});

it("rejects cycles through REST and management while preserving valid chains", async () => {
  expect((await createRoute.POST(request({ name: "self", models: ["self"] }))).status).toBe(400);
  const a = await managed.createComboManaged({ name: "alpha", models: ["beta"] });
  const b = await managed.createComboManaged({ name: "beta", models: ["openai/model"] });
  const response = await updateRoute.PUT(request({ models: ["alpha"] }), { params: Promise.resolve({ id: b.id }) });
  expect(response.status).toBe(400);
  await expect(managed.updateComboManaged(b.id, { models: ["alpha"] })).rejects.toMatchObject({ status: 400 });
  expect((await db.getComboById(a.id)).models).toEqual(["beta"]);
  expect((await db.getComboById(b.id)).models).toEqual(["openai/model"]);
});

it("rejects a rename that redirects another graph into a cycle", async () => {
  const exact = await managed.createComboManaged({ name: "leaf", models: ["openai/model"] });
  await managed.createComboManaged({ name: "root", models: ["leaf"] });
  await managed.createComboManaged({ name: "Leaf", models: ["root"] });
  await expect(managed.updateComboManaged(exact.id, { name: "renamed" })).rejects.toMatchObject({ status: 400 });
  expect((await db.getComboById(exact.id)).name).toBe("leaf");
});

const put = (id, body) => updateRoute.PUT(request(body), { params: Promise.resolve({ id }) });
const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

it("ignores a forged id so a self-reference is still rejected without mutation (#2765)", async () => {
  const self = await managed.createComboManaged({ name: "selfish", models: ["openai/model"] });
  const before = await db.getComboById(self.id);
  await expect(db.updateCombo(self.id, { id: "zz", models: ["selfish"] })).rejects.toThrow("Combo cycle detected");
  await expect(managed.updateComboManaged(self.id, { id: "zz", models: ["selfish"] })).rejects.toMatchObject({ status: 400 });
  expect((await put(self.id, { id: "zz", models: ["selfish"] })).status).toBe(400);
  expect(await db.getComboById(self.id)).toEqual(before);
  expect(await db.getComboById("zz")).toBeNull();
});

it("ignores a forged createdAt so case resolution cannot hide a stored self-cycle (#2765)", async () => {
  const older = await managed.createComboManaged({ name: "Foo", models: ["openai/model"] });
  await tick();
  const newer = await managed.createComboManaged({ name: "foo", models: ["openai/model"] });
  expect(older.createdAt < newer.createdAt).toBe(true);
  const before = await db.getComboById(older.id);
  const forged = { createdAt: "9999-12-31T00:00:00.000Z", models: ["FOO"] };
  await expect(db.updateCombo(older.id, forged)).rejects.toThrow("Combo cycle detected");
  await expect(managed.updateComboManaged(older.id, forged)).rejects.toMatchObject({ status: 400 });
  expect((await put(older.id, forged)).status).toBe(400);
  expect(await db.getComboById(older.id)).toEqual(before);
  expect((await db.getComboById(newer.id)).models).toEqual(["openai/model"]);
});

it("keeps stored id and createdAt on valid updates and returned rows (#2765)", async () => {
  const combo = await managed.createComboManaged({ name: "steady", models: ["openai/model"] });
  await tick();
  const forged = { id: "forged-id", createdAt: "9999-12-31T00:00:00.000Z" };
  const direct = await db.updateCombo(combo.id, { ...forged, models: ["openai/other"] });
  expect(direct).toMatchObject({ id: combo.id, createdAt: combo.createdAt, models: ["openai/other"] });
  const viaManaged = await managed.updateComboManaged(combo.id, { ...forged, models: ["openai/third"] });
  expect(viaManaged).toMatchObject({ id: combo.id, createdAt: combo.createdAt, models: ["openai/third"] });
  const response = await put(combo.id, { ...forged, models: ["openai/fourth"] });
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ id: combo.id, createdAt: combo.createdAt, models: ["openai/fourth"] });
  expect(await db.getComboById(combo.id)).toMatchObject({ id: combo.id, createdAt: combo.createdAt, models: ["openai/fourth"] });
  expect(await db.getComboById("forged-id")).toBeNull();
});

it("rejects explicit invalid names on update while omitted names and valid renames still work (#2765)", async () => {
  const combo = await managed.createComboManaged({ name: "named", models: ["openai/model"] });
  const before = await db.getComboById(combo.id);
  for (const name of ["", null, 42, ["named"], { name: "named" }, "bad name"]) {
    const response = await put(combo.id, { name, models: ["openai/other"] });
    expect(response.status).toBe(400);
    expect((await response.json()).error).toBe("Name can only contain letters, numbers, -, _ and .");
    await expect(managed.updateComboManaged(combo.id, { name })).rejects.toMatchObject({ status: 400 });
  }
  expect(await db.getComboById(combo.id)).toEqual(before);
  // Create keeps its status and messages; a truthy nonstring no longer coerces.
  expect((await createRoute.POST(request({ models: [] }))).status).toBe(400);
  expect(await (await createRoute.POST(request({ name: "", models: [] }))).json()).toEqual({ error: "Name is required" });
  expect((await createRoute.POST(request({ name: 123, models: [] }))).status).toBe(400);
  expect(await db.getComboByName(123)).toBeNull();

  const omitted = await put(combo.id, { models: ["openai/other"] });
  expect(omitted.status).toBe(200);
  expect(await omitted.json()).toMatchObject({ name: "named", models: ["openai/other"] });
  const same = await put(combo.id, { name: "named", models: ["openai/again"] });
  expect(same.status).toBe(200);
  const renamed = await put(combo.id, { name: "re.named-2_x" });
  expect(renamed.status).toBe(200);
  expect(await renamed.json()).toMatchObject({ id: combo.id, name: "re.named-2_x", createdAt: combo.createdAt, models: ["openai/again"] });
  expect(await db.getComboByName("named")).toBeNull();
});
