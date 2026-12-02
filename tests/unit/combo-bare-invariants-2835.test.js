// Issue #2835: bare (slash-less) string targets skipped every combo invariant.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ComboInvariantError, validateComboInvariant } from "../../src/lib/combos/invariants.js";
import { disposeLoadedRequestDetailsRepo } from "../utils/requestDetailsCleanup.js";

const previous = process.env.DATA_DIR;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "combo-2835-"));
process.env.DATA_DIR = dir;
delete global._dbAdapter;
const db = await import("../../src/lib/db/index.js");
const { getAdapter } = await import("../../src/lib/db/driver.js");
const { ComboManagementError, updateComboManaged } = await import("../../src/lib/combos/comboManagement.js");

beforeAll(async () => { await db.initDb(); });
afterAll(async () => {
  await disposeLoadedRequestDetailsRepo();
  global._dbAdapter?.instance?.close?.();
  delete global._dbAdapter;
  if (previous === undefined) delete process.env.DATA_DIR;
  else process.env.DATA_DIR = previous;
  fs.rmSync(dir, { recursive: true, force: true });
});

const gptOnly = { allowedModelFamilies: ["gpt"] };
const openaiOnly = { allowedProviders: ["openai"] };

describe("bare model ids in the pure helper", () => {
  const check = (invariant, models, options) => () => validateComboInvariant({ name: "c", invariant, models }, options);

  it("applies family rules to bare ids", () => {
    expect(check(gptOnly, ["gpt-5"])).not.toThrow();
    expect(check(gptOnly, ["claude-sonnet-4.6"])).toThrow(ComboInvariantError);
    expect(check(gptOnly, ["mystery-model"])).toThrow(ComboInvariantError);
  });

  it("rejects a bare id under a provider restriction because its provider is unknown", () => {
    expect(check(openaiOnly, ["gpt-5"])).toThrow(ComboInvariantError);
  });

  it("leaves unconstrained bare ids, qualified and object targets and combo refs alone", () => {
    expect(check({}, ["mystery-model"])).not.toThrow();
    expect(check({ ...openaiOnly, ...gptOnly }, [
      "openai/gpt-5",
      { provider: "openai", model: "gpt-5" },
      { kind: "combo-ref", model: "anything" },
    ])).not.toThrow();
  });

  it("defers only the bare names the caller identifies as combos", () => {
    const isComboName = (name) => name === "nested";
    expect(check(openaiOnly, ["nested"], { isComboName })).not.toThrow();
    expect(check(openaiOnly, ["nested", "gpt-5"], { isComboName })).toThrow(/target 2/);
  });
});

describe("bare model ids through the repository", () => {
  it("rejects a violating create without persisting it", async () => {
    await expect(db.createCombo({ name: "bare-create", models: ["gpt-5"], invariant: openaiOnly }))
      .rejects.toThrow(ComboInvariantError);
    await expect(db.createCombo({ name: "bare-family", models: ["claude-sonnet-4.6"], invariant: gptOnly }))
      .rejects.toThrow(ComboInvariantError);
    expect(await db.getComboByName("bare-create")).toBeNull();
    expect(await db.getComboByName("bare-family")).toBeNull();
  });

  it("rejects violating model and invariant patches and keeps the prior row", async () => {
    const constrained = await db.createCombo({ name: "bare-models-patch", models: ["openai/gpt-5"], invariant: openaiOnly });
    const open = await db.createCombo({ name: "bare-invariant-patch", models: ["claude-sonnet-4.6"] });
    const before = [await db.getComboById(constrained.id), await db.getComboById(open.id)];

    await expect(db.updateCombo(constrained.id, { models: ["gpt-5"] })).rejects.toThrow(ComboInvariantError);
    await expect(db.updateCombo(open.id, { invariant: gptOnly })).rejects.toThrow(ComboInvariantError);

    expect([await db.getComboById(constrained.id), await db.getComboById(open.id)]).toEqual(before);
  });

  it("accepts a bare name of a stored combo, resolved case-insensitively like routing", async () => {
    await db.createCombo({ name: "Leaf-2835", models: ["openai/gpt-5"] });
    await expect(db.createCombo({ name: "parent-2835", models: ["leaf-2835"], invariant: openaiOnly }))
      .resolves.toMatchObject({ models: ["leaf-2835"] });
    await expect(db.createCombo({ name: "forward-2835", models: ["not-yet-created"], invariant: openaiOnly }))
      .rejects.toThrow(ComboInvariantError);
  });
});

describe("invariant violations through managed writes", () => {
  const rejects400 = async (id, patch) => {
    const before = await db.getComboById(id);
    const error = await updateComboManaged(id, patch).then(() => null, (reason) => reason);
    expect(error).toBeInstanceOf(ComboManagementError);
    expect(error).toMatchObject({ status: 400, message: expect.stringMatching(/violates its invariant/) });
    expect(await db.getComboById(id)).toEqual(before);
  };

  it("returns 400 for violating model and invariant patches and stores nothing", async () => {
    const constrained = await db.createCombo({ name: "managed-models", models: ["openai/gpt-5"], invariant: openaiOnly });
    const open = await db.createCombo({ name: "managed-invariant", models: ["claude-sonnet-4.6"] });

    await rejects400(constrained.id, { models: ["gpt-5"] });
    await rejects400(open.id, { invariant: gptOnly });
  });

  it("keeps enforcing on a stored violating row without rewriting it", async () => {
    const legacy = await db.createCombo({ name: "managed-legacy", models: ["gpt-5"] });
    (await getAdapter()).run(`UPDATE combos SET invariant = ? WHERE id = ?`, [JSON.stringify(openaiOnly), legacy.id]);

    await rejects400(legacy.id, { kind: "llm" });
    expect(await db.getComboById(legacy.id)).toMatchObject({ models: ["gpt-5"], invariant: openaiOnly });
  });
});
