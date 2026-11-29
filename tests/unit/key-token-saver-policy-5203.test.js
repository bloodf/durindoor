import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { normalizeApiKeyPolicy, validateApiKeyPolicy } from "../../src/lib/db/helpers/apiKeyPolicy.js";
import { resolveKeyTokenSaverFlags } from "../../src/lib/tokenSaver/keyPolicy.js";

const six = {
  overrideEnabled: true,
  enabled: true,
  rtkEnabled: false,
  headroomEnabled: true,
  cavemanEnabled: false,
  ponytailEnabled: true,
};
const other = {
  overrideEnabled: true,
  enabled: true,
  rtkEnabled: true,
  headroomEnabled: false,
  cavemanEnabled: true,
  ponytailEnabled: false,
};
const globalsOff = Object.freeze({
  rtkEnabled: false,
  headroomEnabled: false,
  cavemanEnabled: false,
  ponytailEnabled: false,
  headroomUrl: "http://127.0.0.1:8787",
  cavemanLevel: "ultra",
  ponytailLevel: "lite",
  customPromptEnabled: true,
  customPrompt: "keep",
  pxpipeEnabled: true,
});
const globalsOn = Object.freeze({
  rtkEnabled: true,
  headroomEnabled: true,
  cavemanEnabled: true,
  ponytailEnabled: true,
  headroomUrl: "http://127.0.0.1:8787",
  headroomTimeoutMs: 4567,
  cavemanLevel: "ultra",
  ponytailLevel: "lite",
  customPromptEnabled: true,
  pxpipeEnabled: true,
});
const modulesOff = {
  rtkEnabled: false,
  headroomEnabled: false,
  cavemanEnabled: false,
  ponytailEnabled: false,
};
const modulesOn = {
  rtkEnabled: true,
  headroomEnabled: true,
  cavemanEnabled: true,
  ponytailEnabled: true,
};

const originalDataDir = process.env.DATA_DIR;
const originalAdapter = global._dbAdapter;
let tempDir;

async function boot() {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "durindoor-5203-policy-"));
  process.env.DATA_DIR = tempDir;
  delete global._dbAdapter;
  vi.resetModules();
  const db = await import("../../src/lib/localDb.js");
  const { getAdapter } = await import("../../src/lib/db/driver.js");
  return { db, adapter: await getAdapter() };
}

afterEach(async () => {
  const adapter = global._dbAdapter?.instance;
  if (adapter && adapter !== originalAdapter?.instance && adapter.close) {
    try { await adapter.close(); } catch { /* the temp file is removed next */ }
  }
  if (originalAdapter === undefined) delete global._dbAdapter;
  else global._dbAdapter = originalAdapter;
  if (originalDataDir === undefined) delete process.env.DATA_DIR;
  else process.env.DATA_DIR = originalDataDir;
  if (tempDir) fs.rmSync(tempDir, { recursive: true, force: true });
  tempDir = undefined;
});

describe("per-key token saver policy storage", () => {
  it("normalizes exactly six booleans and keeps unrelated policy fields", () => {
    expect(normalizeApiKeyPolicy({
      futureFlag: "keep",
      allowedModels: [" openai/gpt ", "openai/gpt"],
      maxTokens: "4",
      tokenSaver: six,
    })).toEqual({
      futureFlag: "keep",
      allowedModels: ["openai/gpt"],
      maxTokens: 4,
      tokenSaver: six,
    });
  });

  it("rejects incomplete, malformed and unknown nested savers without dropping outer errors", () => {
    expect(() => normalizeApiKeyPolicy({ tokenSaver: null })).not.toThrow();
    expect(normalizeApiKeyPolicy({ futureFlag: "keep", tokenSaver: null })).toEqual({ futureFlag: "keep" });
    expect(() => normalizeApiKeyPolicy({ futureFlag: "keep", rpmLimit: "no", tokenSaver: {} })).toThrow("API-key policy rpmLimit must be a non-negative integer");
    expect(() => normalizeApiKeyPolicy({ tokenSaver: {} })).toThrow("tokenSaver.overrideEnabled must be a boolean");
    expect(() => normalizeApiKeyPolicy({ tokenSaver: { ...six, enabled: "true" } })).toThrow("tokenSaver.enabled must be a boolean");
    expect(() => normalizeApiKeyPolicy({ tokenSaver: { ...six, pxpipeEnabled: true } })).toThrow("tokenSaver contains unsupported fields");
    expect(() => normalizeApiKeyPolicy({ tokenSaver: [] })).toThrow("tokenSaver must be null or a policy object");
    expect(() => normalizeApiKeyPolicy({ maxTokens: "no", tokenSaver: {} })).toThrow("API-key policy maxTokens must be a non-negative integer");
    expect(() => normalizeApiKeyPolicy("{broken")).toThrow("API-key policy must be an object or null");
  });

  it("stores one nested saver, isolates two keys, and leaves the secret unchanged", async () => {
    const { db, adapter } = await boot();
    const first = await db.createApiKey("one", "machine-5203", [], null, null, {
      policy: { futureFlag: "keep", allowedModels: ["openai/gpt"], tokenSaver: six },
    });
    const second = await db.createApiKey("two", "machine-5203", [], null, null, {
      policy: { allowedModels: ["openai/other"], maxTokens: 9, tokenSaver: other },
    });
    expect(adapter.all("PRAGMA table_info(apiKeys)").some((column) => column.name === "tokenSaver")).toBe(false);
    const stored = adapter.get("SELECT key, policy FROM apiKeys WHERE id = ?", [first.id]);
    expect(stored.key).toBe(first.key);
    expect(JSON.parse(stored.policy).tokenSaver).toEqual(six);

    const renamed = await db.updateApiKey(first.id, { name: "renamed" });
    expect(renamed.name).toBe("renamed");
    expect(renamed.key).toBe(first.key);
    expect(renamed.policy).toEqual({ futureFlag: "keep", allowedModels: ["openai/gpt"], tokenSaver: six });
    expect((await db.getApiKeyById(second.id)).policy).toEqual({
      allowedModels: ["openai/other"],
      maxTokens: 9,
      tokenSaver: other,
    });
    expect((await db.getApiKeyById(second.id)).key).toBe(second.key);

    await expect(db.updateApiKey(first.id, { policyPatch: { tokenSaver: { ...six, enabled: "no" } } })).rejects.toThrow("tokenSaver.enabled must be a boolean");
    await expect(db.updateApiKey(first.id, { policyPatch: { tokenSaver: { ...six, customPromptEnabled: true } } })).rejects.toThrow("tokenSaver contains unsupported fields");
    expect((await db.getApiKeyById(first.id)).policy.tokenSaver).toEqual(six);
    expect((await db.getApiKeyById(first.id)).key).toBe(first.key);

    const cleared = await db.updateApiKey(first.id, { policyPatch: { tokenSaver: null } });
    expect(cleared.policy).toEqual({ futureFlag: "keep", allowedModels: ["openai/gpt"] });
    expect(cleared.key).toBe(first.key);
    expect((await db.getApiKeyById(second.id)).policy.tokenSaver).toEqual(other);
  });

  it("reopens the same secret and nested saver from a fresh repository connection", async () => {
    const { db, adapter } = await boot();
    const created = await db.createApiKey("reopen", "machine-5203", [], null, null, {
      policy: { futureFlag: "keep", tokenSaver: six },
    });
    await db.updateApiKey(created.id, { policyPatch: { tokenSaver: { ...six, enabled: false } } });
    if (adapter.close) await adapter.close();
    delete global._dbAdapter;
    vi.resetModules();
    const reopened = await import("../../src/lib/localDb.js");
    const again = await reopened.getApiKeyById(created.id);
    expect(again.key).toBe(created.key);
    expect(again.policy).toEqual({
      futureFlag: "keep",
      tokenSaver: { ...six, enabled: false },
    });
  });

  it("keeps a corrupt stored policy invalid instead of clearing it to null", async () => {
    const { db, adapter } = await boot();
    const created = await db.createApiKey("corrupt", "machine-5203", [], null, null, {
      policy: { allowedModels: ["openai/gpt"], tokenSaver: six },
    });
    adapter.run("UPDATE apiKeys SET policy = ? WHERE id = ?", ["{broken", created.id]);
    const read = await db.getApiKeyById(created.id);
    expect(read.policy).toBe("{broken");
    expect(read.key).toBe(created.key);
    expect(validateApiKeyPolicy(read.policy)).toEqual({
      ok: false,
      value: null,
      error: "API-key policy must be an object or null",
    });
    expect(() => resolveKeyTokenSaverFlags(globalsOn, read)).toThrow("API-key policy must be an object or null");
    const renamed = await db.updateApiKey(created.id, { name: "still" });
    expect(renamed.policy).toBe("{broken");
    expect(renamed.key).toBe(created.key);

    adapter.run("UPDATE apiKeys SET policy = ? WHERE id = ?", [
      JSON.stringify({ allowedModels: ["openai/gpt"], tokenSaver: { enabled: true } }),
      created.id,
    ]);
    const nested = await db.getApiKeyById(created.id);
    expect(nested.policy).toEqual({ allowedModels: ["openai/gpt"], tokenSaver: { enabled: true } });
    expect(validateApiKeyPolicy(nested.policy).ok).toBe(false);
    expect(validateApiKeyPolicy(nested.policy).error).toBe("tokenSaver.overrideEnabled must be a boolean");
    expect(() => resolveKeyTokenSaverFlags(globalsOff, nested)).toThrow("tokenSaver.overrideEnabled must be a boolean");
    expect(nested.key).toBe(created.key);
  });
});

describe("per-key token saver resolver", () => {
  it("inherits globals when the saver is missing, null, or override is off", () => {
    const disabled = { ...six, overrideEnabled: false, enabled: false };
    for (const record of [null, undefined, { policy: null }, { policy: { futureFlag: "keep" } }, { policy: { tokenSaver: null, futureFlag: "keep" } }, { policy: { tokenSaver: disabled } }]) {
      expect(resolveKeyTokenSaverFlags(globalsOn, record)).toEqual(modulesOn);
      expect(resolveKeyTokenSaverFlags(globalsOff, record)).toEqual(modulesOff);
    }
    expect(globalsOn.pxpipeEnabled).toBe(true);
    expect(globalsOff.customPrompt).toBe("keep");
  });

  it("uses enabled && moduleFlag when override is on, including global-off/key-on and key-off", () => {
    expect(resolveKeyTokenSaverFlags(globalsOff, { policy: { tokenSaver: six } })).toEqual({
      rtkEnabled: false,
      headroomEnabled: true,
      cavemanEnabled: false,
      ponytailEnabled: true,
    });
    expect(resolveKeyTokenSaverFlags(globalsOff, {
      policy: { tokenSaver: { ...modulesOn, overrideEnabled: true, enabled: true }, futureFlag: "keep" },
    })).toEqual(modulesOn);
    expect(resolveKeyTokenSaverFlags(globalsOn, {
      policy: { tokenSaver: { ...six, enabled: false } },
    })).toEqual(modulesOff);
    expect(resolveKeyTokenSaverFlags(globalsOn, { policy: { tokenSaver: other } })).toEqual({
      rtkEnabled: true,
      headroomEnabled: false,
      cavemanEnabled: true,
      ponytailEnabled: false,
    });
    expect(Object.keys(resolveKeyTokenSaverFlags(globalsOn, { policy: { tokenSaver: six } }))).toEqual([
      "rtkEnabled",
      "headroomEnabled",
      "cavemanEnabled",
      "ponytailEnabled",
    ]);
    expect(globalsOn.headroomUrl).toBe("http://127.0.0.1:8787");
    expect(globalsOn.cavemanLevel).toBe("ultra");
  });
});
