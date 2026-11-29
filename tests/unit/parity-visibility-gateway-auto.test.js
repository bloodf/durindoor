import { beforeEach, describe, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({
  settings: {}, records: {}, aliases: {}, combos: {}, nodes: [], disabled: false,
  policyDenied: false, reads: vi.fn(), dispatch: vi.fn(), health: vi.fn(),
}));
vi.mock("@/lib/localDb", async (original) => ({
  ...(await original()),
  getSettings: async () => fixture.settings,
  getProviderNodes: async () => fixture.nodes,
  getModelAliases: async () => fixture.aliases,
  getCustomModels: async () => [],
  getProviderConnections: async () => [{ id: "fixture", provider: "zai", isActive: true }],
  getComboForModel: async (name) => fixture.combos[name] || null,
  getCombos: async () => Object.values(fixture.combos),
  getApiKeyByKey: async () => null,
}));
vi.mock("@/lib/db/helpers/kvStore.js", async (original) => {
  const real = await original();
  return { ...real, makeKv: (scope) => scope === "modelVisibility" ? {
    getAll: async () => { fixture.reads(); return structuredClone(fixture.records); },
  } : real.makeKv(scope) };
});
vi.mock("@/lib/disabledModelsDb", () => ({ getDisabledModels: async () => ({}) }));
vi.mock("@/sse/services/disabledModelGate.js", () => ({ isProviderModelDisabled: async () => fixture.disabled }));
vi.mock("@/sse/services/apiKeyPolicy.js", () => ({
  enforceApiKeyModelPolicy: async () => fixture.policyDenied ? Response.json({ error: { message: "Access denied" } }, { status: 403 }) : null,
}));
vi.mock("@/sse/services/auth.js", async (original) => ({
  ...(await original()),
  resolveClientApiKey: async () => ({ apiKey: null, auth: { ok: true } }),
  getProviderCredentials: async () => ({ apiKey: "fixture", connectionId: "fixture" }),
  getProviderCredentialsWithQuotaPreflight: async () => ({ apiKey: "fixture", connectionId: "fixture" }),
  markAccountUnavailable: fixture.health,
  clearAccountError: vi.fn(),
}));
vi.mock("open-sse/handlers/chatCore.js", () => ({ handleChatCore: fixture.dispatch }));
vi.mock("open-sse/services/liveModelLimits.js", () => ({ warmLiveModelLimits: vi.fn() }));
vi.mock("@/lib/network/outboundProxy", () => ({ applyOutboundProxyEnv: vi.fn() }));
vi.mock("@/shared/services/quotaAutoPing", () => ({ runQuotaAutoPingTick: vi.fn() }));

const { handleChat } = await import("../../src/sse/handlers/chat.js");
const { POST: messages } = await import("../../src/app/api/v1/messages/route.js");
const { POST: responses } = await import("../../src/app/api/v1/responses/route.js");
const { createModelVisibilityLookup } = await import("../../src/sse/services/hiddenModelLookup.js");
const { filterCombosOnlyCandidates } = await import("../../open-sse/services/autoCombo/combosOnlyFilter.js");
const { getComboModels, getModelInfo } = await import("../../src/sse/services/model.js");

function request(model, extra = {}, endpoint = "chat/completions") {
  return new Request(`http://localhost/v1/${endpoint}`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ model, messages: [{ role: "user", content: "hello" }], stream: false, ...extra }),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  fixture.settings = { requireApiKey: false, comboStrategy: "fallback", comboStickyRoundRobinLimit: 0 };
  fixture.records = {};
  fixture.aliases = {};
  fixture.combos = {};
  fixture.nodes = [];
  fixture.disabled = false;
  fixture.policyDenied = false;
  fixture.dispatch.mockImplementation(async () => ({ success: true, response: Response.json({ id: "fixture", choices: [{ message: { role: "assistant", content: "ok" }, finish_reason: "stop" }] }) }));
});

describe("resolved gateway visibility (OmniRoute #21433)", () => {
  it.each(["hidden", "combos_only"])("direct %s is a literal 404 without dispatch", async (mode) => {
    fixture.records = { openai: { "gpt-4o": { visibilityMode: mode } } };
    const result = await handleChat(request("openai/gpt-4o", { isCombo: true }));
    expect(result.status).toBe(404);
    expect((await result.json()).error.code).toBe("model_not_found");
    expect(fixture.dispatch).not.toHaveBeenCalled();
  });

  it.each([[messages, "messages", { messages: [{ role: "user", content: "hello" }], max_tokens: 8 }], [responses, "responses", { input: "hello" }]])("gates the real alternate handler %#", async (handler, endpoint, extra) => {
    fixture.records = { openai: { "gpt-4o": { visibilityMode: "hidden" } } };
    const result = await handler(request("openai/gpt-4o", extra, endpoint));
    expect(result.status).toBe(404);
    expect(fixture.dispatch).not.toHaveBeenCalled();
  });

  it("resolves aliases before blocking", async () => {
    fixture.aliases = { friendly: "openai/gpt-4o" };
    fixture.records = { openai: { "gpt-4o": { visibilityMode: "hidden" } } };
    expect((await handleChat(request("friendly"))).status).toBe(404);
    expect(fixture.dispatch).not.toHaveBeenCalled();
  });

  it.each([{ visibilityMode: "visible" }, { isHidden: false }, { visibilityModalities: { chat: "visible" }, visibilityMode: "hidden" }])("explicit visibility overrides provider inheritance %#", async (flags) => {
    fixture.settings.combosOnlyProviders = ["openai"];
    fixture.records = { openai: { "gpt-4o": flags } };
    expect((await handleChat(request("openai/gpt-4o"))).status).toBe(200);
    expect(fixture.dispatch).toHaveBeenCalledTimes(1);
  });

  it("keeps image overrides independent of chat", async () => {
    fixture.records = { openai: { "gpt-4o": { visibilityModalities: { image: "hidden" } } } };
    expect((await handleChat(request("openai/gpt-4o"))).status).toBe(200);
  });

  it("keeps defaults and catalog exposure lists from blocking direct dispatch", async () => {
    fixture.settings.modelVisibilityDenylist = ["openai/*"];
    expect((await handleChat(request("openai/gpt-4o"))).status).toBe(200);
  });

  it.each(["disabled", "policyDenied"])("preserves %s 403 before hidden 404", async (field) => {
    fixture[field] = true;
    fixture.records = { openai: { "gpt-4o": { visibilityMode: "hidden" } } };
    expect((await handleChat(request("openai/gpt-4o"))).status).toBe(403);
    expect(fixture.dispatch).not.toHaveBeenCalled();
  });

  it("allows combos-only inside nested stored combos with one snapshot", async () => {
    fixture.combos = { outer: { name: "outer", models: ["inner"] }, inner: { name: "inner", models: ["openai/gpt-4o"] } };
    fixture.records = { openai: { "gpt-4o": { visibilityMode: "combos_only" } } };
    expect((await handleChat(request("outer"))).status).toBe(200);
    expect(fixture.dispatch).toHaveBeenCalledTimes(1);
    expect(fixture.reads).toHaveBeenCalledTimes(1);
  });

  it("skips hidden stored members without dispatch or health strikes", async () => {
    fixture.combos = { stored: { name: "stored", models: ["openai/gpt-4o", "openai/gpt-4o-mini"] } };
    fixture.records = { openai: { "gpt-4o": { visibilityMode: "hidden" } } };
    expect((await handleChat(request("stored"))).status).toBe(200);
    expect(fixture.dispatch).toHaveBeenCalledTimes(1);
    expect(fixture.health).not.toHaveBeenCalled();
    expect(fixture.reads).toHaveBeenCalledTimes(1);
  });

  it("returns 404 when every stored member is hidden", async () => {
    fixture.combos = { stored: { name: "stored", models: ["openai/gpt-4o"] } };
    fixture.records = { openai: { "gpt-4o": { visibilityMode: "hidden" } } };
    expect((await handleChat(request("stored"))).status).toBe(404);
    expect(fixture.dispatch).not.toHaveBeenCalled();
    expect(fixture.health).not.toHaveBeenCalled();
  });
});

describe("virtual auto pool equivalence", () => {
  it("filters aliases, node prefixes and vendor slash IDs and retains explicit visible", async () => {
    fixture.nodes = [{ id: "node-id", prefix: "local" }];
    fixture.aliases = { friendly: "local/vendor/model" };
    const lookup = createModelVisibilityLookup({ settings: { combosOnlyProviders: ["local", "cx"] }, nodes: fixture.nodes,
      records: { "node-id": { "vendor/model": { visibilityMode: "hidden" } }, codex: { allowed: { isHidden: false } } } });
    const candidates = ["friendly", "local/vendor/model", "node-id/vendor/model", "cx/blocked", "codex/allowed", "openai/gpt-4o"];
    expect(await filterCombosOnlyCandidates(candidates, lookup, getModelInfo)).toEqual(["codex/allowed", "openai/gpt-4o"]);
    const unchanged = ["codex/allowed", "openai/gpt-4o"];
    expect(await filterCombosOnlyCandidates(unchanged, lookup, getModelInfo)).toBe(unchanged);
  });

  it("applies three-state filtering at the real auto factory", async () => {
    fixture.settings.combosOnlyProviders = ["opencode", "mimocode", "nvidia", "openrouter", "cloudflare-ai"];
    // Every actual connected/no-auth provider receives the inherited gate.
    const original = await getComboModels("auto/glm");
    expect(original.length).toBeGreaterThan(0);
    for (const member of original) {
      const { provider } = await getModelInfo(member);
      fixture.settings.combosOnlyProviders.push(provider);
    }
    expect(await getComboModels("auto/glm", false, fixture.settings)).toEqual([]);
    expect(fixture.dispatch).not.toHaveBeenCalled();
  });
});

it("routes virtual auto using direct visibility despite client combo spoofing", async () => {
  const pool = await getComboModels("auto/glm", false, fixture.settings);
  expect(pool).toContain("zai/glm-5.2");
  fixture.settings.combosOnlyProviders = [...new Set(await Promise.all(pool.map(async (id) => (await getModelInfo(id)).provider)))];
  fixture.records = { zai: { "glm-5.2": { visibilityMode: "visible" } } };
  const candidates = await getComboModels("auto/glm", false, fixture.settings);
  expect(candidates).toEqual(["zai/glm-5.2"]);
  const result = await handleChat(request("auto/glm", { isCombo: true }));
  expect(result.status).toBe(200);
  expect(fixture.dispatch).toHaveBeenCalledTimes(1);
});
