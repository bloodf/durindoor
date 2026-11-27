import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { disposeLoadedRequestDetailsRepo } from "../utils/requestDetailsCleanup.js";

const state = vi.hoisted(() => ({ authorized: true, settings: {}, nodes: [], combos: [], disabled: {}, enabled: {}, aliases: {}, prefix: null, key: null }));
vi.mock("@/dashboardGuard", () => ({ canAccessManagementApi: async () => state.authorized }));
vi.mock("@/lib/db/repos/nodesRepo.js", () => ({ getProviderNodes: async () => state.nodes }));
vi.mock("@/lib/db/repos/settingsRepo", () => ({ getSettings: async () => state.settings }));
vi.mock("@/lib/localDb", async (original) => ({
  ...(await original()),
  getSettings: async () => state.settings,
  getApiKeyByKey: async () => state.key,
  getApiKeyProviderConnectionIds: async () => [],
  getProviderNodes: async () => state.nodes,
  getProviderConnections: async () => [{ id: "fixture", provider: "openai", isActive: true, apiKey: "fixture", providerSpecificData: { prefix: state.prefix } }],
  getCombos: async () => state.combos,
  getComboForModel: async (name) => state.combos.find((combo) => combo.name === name) || null,
  getCustomModels: async () => [{ providerAlias: "openai", id: "vendor/slash/model", capabilities: { contextWindow: 12345, maxOutput: 123 } }],
  getModelAliases: async () => state.aliases,
}));
vi.mock("@/lib/disabledModelsDb", () => ({ getDisabledModels: async () => state.disabled }));
vi.mock("@/lib/enabledModelsDb", () => ({ getEnabledModels: async () => state.enabled }));
vi.mock("@/sse/services/auth.js", () => ({ resolveClientApiKey: async () => ({ apiKey: state.key ? "fixture-key" : null, auth: { ok: true } }) }));
vi.mock("@/lib/network/outboundProxy", () => ({ applyOutboundProxyEnv: vi.fn() }));

// This file exercises real KV writes. Keep its visibility and disabled fixtures
// out of the runner database shared by other selected test files.
const originalDataDir = process.env.DATA_DIR;
const fixtureDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "visibility-catalog-"));
process.env.DATA_DIR = fixtureDataDir;

afterAll(async () => {
  await disposeLoadedRequestDetailsRepo();
  const { getAdapter } = await import("../../src/lib/db/driver.js");
  await (await getAdapter()).close();
  if (originalDataDir === undefined) delete process.env.DATA_DIR;
  else process.env.DATA_DIR = originalDataDir;
  fs.rmSync(fixtureDataDir, { recursive: true, force: true });
});

const { makeKv } = await import("../../src/lib/db/helpers/kvStore.js");
const { GET, PATCH } = await import("../../src/app/api/provider-models/route.js");
const { GET: listing } = await import("../../src/app/api/v1/models/route.js");
const { GET: detail } = await import("../../src/app/api/v1/models/[...model]/route.js");
const { buildModelsList } = await import("../../src/shared/models/modelListCore.js");
const kv = makeKv("modelVisibility");
const request = (query = "", body) => new Request(`http://localhost/api/provider-models${query}`, body === undefined ? {} : {
  method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
});
const patch = (body, query = "?provider=openai&model=gpt-4o") => PATCH(request(query, body));
const catalog = () => listing(new Request("http://localhost/v1/models"));
const lookup = (id) => detail(new Request(`http://localhost/v1/models/${id}`), { params: Promise.resolve({ model: id.split("/") }) });

beforeEach(async () => {
  state.authorized = true;
  state.settings = {};
  state.nodes = [];
  state.combos = [];
  state.disabled = {};
  state.enabled = {};
  state.aliases = {};
  state.prefix = null;
  state.key = null;
  vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("Offline catalog fixture"); }));
  await kv.clear();
});

afterEach(() => vi.unstubAllGlobals());

describe("OmniRoute #21433 catalog and management API", () => {
  it("denies both management methods before reading or writing", async () => {
    state.authorized = false;
    expect((await GET(request("?provider=openai"))).status).toBe(401);
    expect((await patch({ visibilityMode: "hidden" })).status).toBe(401);
    expect(await kv.getAll()).toEqual({});
  });

  it.each(["unknown", null, false, ""])("rejects supplied invalid mode %j even with legacy false", async (visibilityMode) => {
    const response = await patch({ visibilityMode, isHidden: false });
    expect(response.status).toBe(400);
    expect(await kv.getAll()).toEqual({});
  });

  it("valid mode wins and GET returns explicit buckets without inherited records", async () => {
    state.settings = { combosOnlyProviders: ["openai"] };
    expect((await patch({ visibilityMode: "visible", isHidden: true })).status).toBe(200);
    await patch({ visibilityMode: "combos_only" }, "?provider=openai&model=combo-target");
    await patch({ isHidden: true }, "?provider=openai&model=hidden-target");
    const response = await GET(request("?provider=openai"));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      records: { openai: { "gpt-4o": { visibilityMode: "visible" }, "combo-target": { visibilityMode: "combos_only" }, "hidden-target": { visibilityMode: "hidden", isHidden: true } } },
      hiddenModelsByProvider: { openai: ["hidden-target"] }, combosOnlyModelsByProvider: { openai: ["combo-target"] },
      explicitVisibleModelsByProvider: { openai: ["gpt-4o"] }, providerCombosOnly: true,
    });
    expect(state.settings).toEqual({ combosOnlyProviders: ["openai"] });
  });

  it("normalizes node qualifiers and preserves vendor slashes in atomic scoped batches", async () => {
    state.nodes = [{ id: "openai-compatible-test", prefix: "team" }];
    await kv.set("openai-compatible-test", { untouched: { isHidden: false }, "vendor/a/b": { visibilityMode: "hidden", visibilityModalities: { image: "visible" } } });
    const response = await patch({ modelIds: ["team/vendor/a/b", "vendor/c/d"], visibilityMode: "combos_only", modality: "chat" }, "?provider=team");
    expect(response.status).toBe(200);
    expect(await kv.get("openai-compatible-test")).toEqual({
      untouched: { isHidden: false }, "vendor/a/b": { visibilityMode: "hidden", visibilityModalities: { image: "visible", chat: "combos_only" } },
      "vendor/c/d": { visibilityModalities: { chat: "combos_only" } },
    });
    expect((await (await GET(request("?provider=team"))).json()).combosOnlyModelsByProvider).toEqual({ "openai-compatible-test": ["vendor/a/b", "vendor/c/d"] });
  });

  it("canonicalizes registered aliases without stripping unrelated vendor qualifiers", async () => {
    expect((await patch({ visibilityMode: "hidden" }, "?provider=cx&modelId=cx/vendor/a/b")).status).toBe(200);
    expect(await kv.get("codex")).toEqual({ "vendor/a/b": { visibilityMode: "hidden", isHidden: true } });
    expect((await patch({ visibilityMode: "visible" }, "?provider=cx&model=openai/vendor/a/b")).status).toBe(200);
    expect((await kv.get("codex"))["openai/vendor/a/b"]).toEqual({ visibilityMode: "visible" });
  });

  it("matches custom output prefixes and resolves aliases in combo metadata", async () => {
    state.prefix = "team";
    state.aliases = { friendly: "openai/vendor/slash/model" };
    state.combos = [{ name: "saved", models: ["friendly"] }];
    await patch({ visibilityMode: "hidden" }, "?provider=openai&model=vendor/slash/model");
    expect((await lookup("team/vendor/slash/model")).status).toBe(404);
    const models = await buildModelsList(["llm"]);
    expect(models.find((row) => row.id === "saved").context_length).toBeUndefined();
  });

  it("merges concurrent modalities and models without changing disabled state", async () => {
    await makeKv("disabledModels").set("openai", ["gpt-4o"]);
    await Promise.all([
      patch({ visibilityMode: "hidden", modality: "image" }),
      patch({ visibilityMode: "visible", modality: "chat" }),
      patch({ modelIds: ["other"], isHidden: false }, "?provider=openai"),
    ]);
    expect(await kv.get("openai")).toEqual({ "gpt-4o": { visibilityModalities: { image: "hidden", chat: "visible" }, hiddenModalities: { image: true } }, other: { visibilityMode: "visible" } });
    expect(await makeKv("disabledModels").get("openai")).toEqual(["gpt-4o"]);
  });

  it.each(["combos_only", "hidden"])("omits %s from public listing and slash detail", async (mode) => {
    await patch({ visibilityMode: mode }, "?provider=openai&model=vendor/slash/model");
    expect((await (await catalog()).json()).data.map((row) => row.id)).not.toContain("openai/vendor/slash/model");
    const response = await lookup("openai/vendor/slash/model");
    expect(response.status).toBe(404);
    expect((await response.json()).error.code).toBe("model_not_found");
  });

  it("preserves visible slash detail and modality/global/legacy precedence", async () => {
    state.settings = { combosOnlyProviders: ["openai"] };
    await kv.set("openai", {
      "vendor/slash/model": { visibilityMode: "hidden", visibilityModalities: { chat: "visible" } },
      "gpt-4o": { isHidden: false },
    });
    const response = await lookup("openai/vendor/slash/model");
    expect(response.status).toBe(200);
    expect((await response.json()).id).toBe("openai/vendor/slash/model");
    expect((await (await catalog()).json()).data.map((row) => row.id)).toContain("openai/gpt-4o");
  });

  it("keeps exposure and disabled restrictions on explicitly visible models", async () => {
    await patch({ visibilityMode: "visible" });
    state.disabled = { openai: ["gpt-4o"] };
    expect((await lookup("openai/gpt-4o")).status).toBe(404);
    state.disabled = {};
    state.settings = { modelVisibilityDenylist: ["openai/gpt-4o"] };
    expect((await lookup("openai/gpt-4o")).status).toBe(404);
  });

  it("keeps API-key catalog policy on explicitly visible models", async () => {
    await patch({ visibilityMode: "visible" });
    state.key = { id: "fixture-key", isActive: true, policy: { modelAccess: { mode: "deny", patterns: ["openai/gpt-4o"] } } };
    const response = await catalog();
    expect(response.status).toBe(200);
    expect((await response.json()).data.map((row) => row.id)).not.toContain("openai/gpt-4o");
    const denied = await lookup("openai/gpt-4o");
    expect(denied.status).toBe(404);
    expect((await denied.json()).error.code).toBe("model_not_found");
  });

  it.each([false, true])("combo metadata retains combos_only and omits hidden targets, combo-only exposure %j", async (exposeComboOnly) => {
    state.settings = { exposeComboOnly };
    state.combos = [{ name: "saved", models: ["openai/vendor/slash/model"] }, { name: "nested", models: ["saved"] }];
    await patch({ visibilityMode: "combos_only" }, "?provider=openai&model=vendor/slash/model");
    let models = await buildModelsList(["llm"]);
    expect(models.find((row) => row.id === "nested").context_length).toBe(12345);
    await patch({ visibilityMode: "hidden" }, "?provider=openai&model=vendor/slash/model");
    models = await buildModelsList(["llm"]);
    expect(models.find((row) => row.id === "nested").context_length).toBeUndefined();
    expect(models.find((row) => row.id === "saved").context_length).toBeUndefined();
  });
});
