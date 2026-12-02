// Issue #2835: selective import must tell the invariant check which bare strings
// name a combo after the import, and still reject bare model ids atomically.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ComboInvariantError } from "../../src/lib/combos/invariants.js";
import { disposeLoadedRequestDetailsRepo } from "../utils/requestDetailsCleanup.js";

const previous = process.env.DATA_DIR;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "combo-import-2835-"));
process.env.DATA_DIR = dir;
delete global._dbAdapter;
const db = await import("../../src/lib/db/index.js");

beforeAll(async () => { await db.initDb(); });
afterAll(async () => {
  await disposeLoadedRequestDetailsRepo();
  global._dbAdapter?.instance?.close?.();
  delete global._dbAdapter;
  if (previous === undefined) delete process.env.DATA_DIR;
  else process.env.DATA_DIR = previous;
  fs.rmSync(dir, { recursive: true, force: true });
});

const openaiOnly = { allowedProviders: ["openai"] };
const gptOnly = { allowedModelFamilies: ["gpt"] };

const row = (id, name, models, extra = {}) => ({ id, name, models, ...extra });
const bundle = (combos, providerConnections = []) => (
  { format: "durindoor-selective-transfer", version: 1, providerConnections, combos }
);
const snapshot = async () => ({
  combos: await db.getCombos(),
  providers: await db.getProviderConnections(),
});

describe("selective import keeps legitimate bare combo references", () => {
  it("accepts a child arriving later in the same bundle, resolved case-insensitively", async () => {
    await db.importSelectiveDb(bundle([
      row("in-parent", "in-parent", ["In-Leaf", "in-leaf"], { invariant: openaiOnly }),
      row("in-leaf", "In-Leaf", ["openai/gpt-5"]),
    ]));
    expect((await db.getComboById("in-parent")).models).toEqual(["In-Leaf", "in-leaf"]);
  });

  it("accepts a retained local child that the bundle does not carry", async () => {
    await db.createCombo({ name: "Kept-Leaf", models: ["openai/gpt-5"] });
    await db.importSelectiveDb(bundle([
      row("kept-parent", "kept-parent", ["kept-leaf"], { invariant: gptOnly }),
    ]));
    expect((await db.getComboById("kept-parent")).models).toEqual(["kept-leaf"]);
  });

  it("accepts a reference remapped to a renamed incoming child", async () => {
    const local = await db.createCombo({ name: "clash", models: ["openai/gpt-5"] });
    await db.importSelectiveDb(bundle([
      row("renamed-parent", "renamed-parent", ["clash"], { invariant: openaiOnly }),
      row("renamed-child", "clash", ["openai/gpt-5-mini"]),
    ]));
    const child = await db.getComboById("renamed-child");
    expect(child.name).toBe("clash.imported-renamed-");
    expect((await db.getComboById("renamed-parent")).models).toEqual([child.name]);
    expect(await db.getComboById(local.id)).toMatchObject({ name: "clash", models: ["openai/gpt-5"] });
  });

  it("accepts a same-instance re-import of the parent alone", async () => {
    const child = await db.createCombo({ name: "again-leaf", models: ["openai/gpt-5"] });
    const parent = await db.createCombo({ name: "again-parent", models: [child.name], invariant: openaiOnly });
    const exported = await db.exportSelectiveDb({ providers: [], combos: [parent.id] });
    await expect(db.importSelectiveDb(exported)).resolves.toMatchObject({ imported: { combos: [parent.id] } });
  });
});

describe("selective import rejects invalid bare targets atomically", () => {
  // Each bundle also carries rows that are valid on their own; none may land.
  async function expectRejected(invalid, extraCombos = [], selected) {
    const before = await snapshot();
    const payload = bundle(
      [row("atomic-ok", "atomic-ok", ["openai/gpt-5"]), ...extraCombos, invalid],
      [{ id: "atomic-conn", provider: "openai", authType: "apikey", name: "synthetic" }],
    );
    await expect(db.importSelectiveDb(payload, selected)).rejects.toThrow(ComboInvariantError);
    expect(await snapshot()).toEqual(before);
  }

  it("rejects a bare model under a provider restriction", async () => {
    await expectRejected(row("bad-provider", "bad-provider", ["gpt-5"], { invariant: openaiOnly }));
  });

  it("rejects a bare model under a family restriction", async () => {
    await expectRejected(row("bad-family", "bad-family", ["claude-sonnet-4.6"], { invariant: gptOnly }));
  });

  it("leaves an existing row unchanged when its replacement is invalid", async () => {
    const existing = await db.createCombo({ name: "bad-replace", models: ["openai/gpt-5"], invariant: openaiOnly });
    await expectRejected(row(existing.id, existing.name, ["gpt-5"], { invariant: openaiOnly }));
  });

  it("does not count a bundled child that was not selected", async () => {
    await expectRejected(
      row("unselected-parent", "unselected-parent", ["unselected-leaf"], { invariant: openaiOnly }),
      [row("unselected-leaf", "unselected-leaf", ["openai/gpt-5"])],
      { providers: ["atomic-conn"], combos: ["atomic-ok", "unselected-parent"] },
    );
  });

  it("does not count a local name that this import renames away", async () => {
    const old = await db.createCombo({ name: "old-name", models: ["openai/gpt-5"] });
    await expectRejected(
      row("stale-parent", "stale-parent", ["old-name"], { invariant: openaiOnly }),
      [row(old.id, "new-name", ["openai/gpt-5"])],
    );
  });
});
