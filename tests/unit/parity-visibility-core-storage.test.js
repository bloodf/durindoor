import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { resolveEffectiveVisibility, isBlockedFromDirectUse, isHiddenForModality, MODEL_VISIBILITY } from "../../src/shared/utils/modelVisibility.js";
import { normalizeCombosOnlyProviders, isProviderCombosOnly, normalizeVisibilityModelId } from "../../src/shared/utils/providerCombosOnly.js";
import { disposeLoadedRequestDetailsRepo } from "../utils/requestDetailsCleanup.js";

vi.mock("next/server", () => ({ NextResponse: { json: (body, init = {}) => ({ body, status: init.status || 200 }) } }));
vi.mock("@/lib/network/outboundProxy", () => ({ applyOutboundProxyEnv: vi.fn() }));
vi.mock("open-sse/services/combo.js", () => ({ resetComboRotation: vi.fn(), resetComboScoring: vi.fn() }));
vi.mock("@/shared/services/quotaAutoPing", () => ({ runQuotaAutoPingTick: vi.fn() }));

const settings = { combosOnlyProviders: ["cx"] };
const resolve = (flags, modality = "chat") => resolveEffectiveVisibility({ flags, modality, provider: "codex", settings });

describe("pinned OmniRoute #21433 visibility precedence", () => {
  it("exports the three literal states", () => {
    expect(MODEL_VISIBILITY).toEqual({ VISIBLE: "visible", COMBOS_ONLY: "combos_only", HIDDEN: "hidden" });
  });
  it.each([
    [{ visibilityModalities: { chat: "visible" }, visibilityMode: "hidden", hiddenModalities: { chat: true }, isHidden: true }, "visible"],
    [{ visibilityModalities: { chat: "invalid" }, visibilityMode: "combos_only", hiddenModalities: { chat: true } }, "combos_only"],
    [{ visibilityMode: "invalid", hiddenModalities: { chat: false }, isHidden: true }, "visible"],
    [{ hiddenModalities: { chat: true }, isHidden: false }, "hidden"],
    [{ isHidden: false }, "visible"],
    [{ isHidden: true }, "hidden"],
    [{ hiddenModalities: { chat: "false" }, isHidden: "false" }, "combos_only"],
    [{}, "combos_only"],
  ])("resolves %j to %s", (flags, mode) => expect(resolve(flags).mode).toBe(mode));
  it("reports inheritance without converting it to an explicit choice", () => {
    expect(resolve({})).toEqual({ mode: "combos_only", source: "provider" });
    expect(resolve({ isHidden: false })).toEqual({ mode: "visible", source: "model" });
    expect(resolveEffectiveVisibility()).toEqual({ mode: "visible", source: "default" });
  });
  it("keeps modality and direct-use predicates separate", () => {
    const flags = { visibilityModalities: { chat: "hidden", image: "combos_only" } };
    expect(isHiddenForModality({ flags, modality: "chat" })).toBe(true);
    expect(isHiddenForModality({ flags, modality: "image" })).toBe(false);
    expect(isBlockedFromDirectUse({ flags, modality: "image" })).toBe(true);
    expect(isBlockedFromDirectUse({ flags, modality: "audio" })).toBe(false);
  });
  it("normalizes aliases both ways and node prefixes to stable ids", () => {
    const nodes = [{ id: "openai-compatible-test", prefix: "private" }];
    expect(normalizeCombosOnlyProviders([" cx ", "codex", "", null, "private"], nodes)).toEqual(["codex", "openai-compatible-test"]);
    expect(isProviderCombosOnly("cx", { combosOnlyProviders: ["codex"] })).toBe(true);
    expect(isProviderCombosOnly("codex", settings)).toBe(true);
    expect(isProviderCombosOnly("private", { combosOnlyProviders: ["openai-compatible-test"] }, nodes)).toBe(true);
    expect(isProviderCombosOnly("openai-compatible-test", { combosOnlyProviders: ["private"] }, nodes)).toBe(true);
    expect(normalizeCombosOnlyProviders(new Set(["cx", "codex"]))).toEqual(["codex"]);
    expect(normalizeVisibilityModelId("unregistered", "unregistered/model")).toBe("unregistered/model");
  });
});

let repo, kv, route, db;
const originalDataDir = process.env.DATA_DIR;
let tempDir;
beforeAll(async () => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "visibility-core-"));
  process.env.DATA_DIR = tempDir;
  vi.resetModules();
  await (await import("@/lib/db/index.js")).initDb();
  repo = await import("../../src/lib/db/repos/modelVisibilityRepo.js");
  kv = (await import("../../src/lib/db/helpers/kvStore.js")).makeKv;
  db = await (await import("../../src/lib/db/driver.js")).getAdapter();
  route = await import("../../src/app/api/settings/route.js");
});
afterAll(async () => {
  await disposeLoadedRequestDetailsRepo();
  fs.rmSync(tempDir, { recursive: true, force: true });
  if (originalDataDir === undefined) delete process.env.DATA_DIR;
  else process.env.DATA_DIR = originalDataDir;
});

describe("visibility real KV storage and settings API", () => {
  it("does not store inherited defaults or migrate disabled state", async () => {
    await kv("disabledModels").set("cx", ["disabled"]);
    const before = db.get("SELECT data FROM settings WHERE id = 1");
    expect(await repo.getProviderModelVisibility("cx")).toEqual({});
    expect(await repo.getModelVisibility("codex", "missing")).toBeNull();
    expect(await kv("modelVisibility").getAll()).toEqual({});
    expect(db.get("SELECT data FROM settings WHERE id = 1")).toEqual(before);
    expect((await route.GET()).body.combosOnlyProviders).toEqual([]);
  });
  it("round-trips aliases, own qualifiers, vendor slashes, and legacy writes", async () => {
    await repo.setProviderModelVisibility("cx", ["codex/gpt", "cx/other"], { visibilityMode: "hidden" });
    expect(await repo.getModelVisibility("codex", "cx/gpt")).toEqual({ visibilityMode: "hidden", isHidden: true });
    await repo.setProviderModelVisibility("codex", ["gpt"], { visibilityMode: "visible", isHidden: true });
    expect(await repo.getModelVisibility("cx", "gpt")).toEqual({ visibilityMode: "visible" });
    await repo.setProviderModelVisibility("openrouter", ["google/gemma", "openrouter/meta/llama"], { isHidden: false });
    expect(await repo.getProviderModelVisibility("openrouter")).toEqual({
      "google/gemma": { visibilityMode: "visible" }, "meta/llama": { visibilityMode: "visible" },
    });
    expect(Object.keys(await kv("modelVisibility").getAll()).sort()).toEqual(["codex", "openrouter"]);
    expect(await kv("disabledModels").get("cx")).toEqual(["disabled"]);
  });
  it("serializes concurrent merges and preserves unrelated models and modalities", async () => {
    await Promise.all([
      repo.setProviderModelVisibility("cx", ["gpt"], { visibilityMode: "hidden" }, { modality: "chat" }),
      repo.setProviderModelVisibility("codex", ["gpt"], { visibilityMode: "combos_only" }, { modality: "image" }),
      repo.setProviderModelVisibility("cx", ["sibling"], { visibilityMode: "combos_only" }),
    ]);
    expect(await repo.getModelVisibility("cx", "gpt")).toEqual({ visibilityMode: "visible", visibilityModalities: { chat: "hidden", image: "combos_only" }, hiddenModalities: { chat: true } });
    await repo.setProviderModelVisibility("cx", ["gpt"], { visibilityMode: "visible" }, { modality: "chat" });
    await repo.setProviderModelVisibility("cx", ["gpt"], { visibilityMode: "hidden" });
    expect(await repo.getModelVisibility("cx", "gpt")).toEqual({ visibilityMode: "hidden", isHidden: true, visibilityModalities: { chat: "visible", image: "combos_only" } });
    expect(await repo.getModelVisibility("codex", "sibling")).toEqual({ visibilityMode: "combos_only" });
  });
  it("uses existing node prefixes and retains slash-bearing model IDs", async () => {
    db.run("INSERT INTO providerNodes(id, type, name, data, createdAt, updatedAt) VALUES(?, ?, ?, ?, ?, ?)", ["openai-compatible-test", "openai-compatible", "Test", JSON.stringify({ prefix: "private" }), "2026-11-27", "2026-11-27"]);
    await repo.setProviderModelVisibility("private", ["private/google/gemma"], { visibilityMode: "hidden" });
    expect(await repo.getModelVisibility("openai-compatible-test", "google/gemma")).toEqual({ visibilityMode: "hidden", isHidden: true });
  });
  it("rejects supplied invalid modes before any write", async () => {
    const before = await kv("modelVisibility").getAll();
    await expect(repo.setProviderModelVisibility("cx", ["gpt"], { visibilityMode: "bad", isHidden: false })).rejects.toThrow("Invalid visibilityMode");
    expect(await kv("modelVisibility").getAll()).toEqual(before);
  });
  it("returns settings API 400 for invalid defaults, persists only explicit settings", async () => {
    for (const value of [null, "cx", ["cx", false], {}]) {
      expect((await route.PATCH({ json: async () => ({ combosOnlyProviders: value }) })).status).toBe(400);
    }
    expect((await route.PATCH({ json: async () => ({ combosOnlyProviders: [" cx ", "cx", "", "codex"] }) })).status).toBe(200);
    expect((await route.GET()).body.combosOnlyProviders).toEqual(["cx", "codex"]);
    expect(await kv("disabledModels").get("cx")).toEqual(["disabled"]);
  });
});
