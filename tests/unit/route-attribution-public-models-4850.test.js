import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Real dispatch and the real resolver. Storage and provider edges are fixtures.
const NODE = "openai-compatible-4850-private-node";
const PREFIX = "mirai4850";
const DISCOVERED = "durindoor-discovered-4850";
const CUSTOM = "durindoor-public-4850-custom";
const COMPACT = "durindoor-compact-4850";
const HIDDEN = "hidden-model-4850";
const UNRESOLVED = "durindoor-unresolved-4850";
const fixtures = vi.hoisted(() => ({
  settings: {},
  combos: new Map(),
  nodes: [],
  customModels: [],
  aliases: {},
  core: vi.fn(),
  credentials: vi.fn(),
  unavailable: vi.fn(),
  events: vi.fn(),
}));
vi.mock("@/lib/localDb", async (original) => ({
  ...(await original()),
  getSettings: async () => fixtures.settings,
  getProviderNodes: async (query) => fixtures.nodes.filter((node) => !query?.type || node.type === query.type),
  getProviderConnections: async () => [{ id: "connection-private-4850", provider: "openai", isActive: true }],
  getApiKeyProviderConnectionIds: async () => [],
  getQuotaReservationPressure: async () => new Map(),
  getComboForModel: async (name) => fixtures.combos.has(name) ? { name, models: fixtures.combos.get(name) } : null,
  getCombos: async () => [...fixtures.combos].map(([name, models]) => ({ name, models })),
  getModelAliases: async () => ({ ...fixtures.aliases }),
  getCustomModels: async () => fixtures.customModels.map((row) => ({ ...row })),
  getApiKeyByKey: async () => null,
  getApiKeyById: async () => null,
}));
vi.mock("@/lib/usageDb", async (original) => ({ ...(await original()), recordTokenSaverEvent: fixtures.events }));
vi.mock("../../src/sse/services/auth.js", async (original) => ({
  ...(await original()),
  getProviderCredentialsWithQuotaPreflight: fixtures.credentials,
  markAccountUnavailable: fixtures.unavailable,
  clearAccountError: vi.fn(),
  resolveClientApiKey: async () => ({ apiKey: null, auth: { ok: true, stored: false, apiKeyId: null } }),
}));
vi.mock("../../src/sse/services/model.js", async (original) => ({
  ...(await original()),
  loadCustomCapabilities: async (provider, model) => (
    provider === NODE && model === HIDDEN ? { vision: true } : null
  ),
}));
vi.mock("../../open-sse/handlers/chatCore.js", () => ({
  handleChatCore: async (options) => {
    const result = await fixtures.core(options);
    if (result.success && !result.response.headers.get("content-type")?.includes("text/event-stream")) {
      await options.onRequestSuccess?.();
    }
    return result;
  },
}));

import { dispatchChat } from "../../src/sse/handlers/chat/combo.js";
import { getModelInfo } from "../../src/sse/services/model.js";
import { POST as compact } from "../../src/app/api/v1/responses/compact/route.js";
import { resolvedModelHeaders } from "../../open-sse/utils/routeResponseHeaders.js";

const bytes = "unchanged provider bytes\n";
const forged = {
  "x-9router-requested-model": "credential-private-4850",
  "x-9router-route-path": "forged-combo,evil/private",
  "x-9router-resolved-provider": "evil",
  "x-9router-resolved-model": "fingerprint-private-4850",
  "x-9router-fallback-count": "900",
  "x-9router-attempted-models": "connection-private-4850",
  "x-model": "evil/private",
  "x-9router-model": "evil/private",
  "x-9router-combo": "true",
};
const PRIVATE = /credential-private-4850|connection-private-4850|fingerprint-private-4850|forged-combo|evil\/private|openai-compatible-4850-private-node/;

function providerResponse(text = bytes, status = 200, extra = {}, route = null) {
  // Success handlers spread resolvedModelHeaders(provider, model). Failures do not.
  const served = status === 200 && route?.provider && route?.model ? resolvedModelHeaders(route.provider, route.model) : {};
  return new Response(text, {
    status,
    statusText: status === 200 ? "Provider OK" : "Provider failure",
    headers: {
      ...forged,
      "content-type": "text/plain",
      "x-unrelated": "retained",
      "access-control-expose-headers": "X-Unrelated",
      ...served,
      ...extra,
    },
  });
}
function request(model, path = "/v1/chat/completions", stream = false, body) {
  return new Request(`https://router.test${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ model, messages: [{ role: "user", content: "hello" }], stream, ...body }),
  });
}
async function dispatch(model, options = {}) {
  const req = request(model, options.path, options.stream, options.body);
  return dispatchChat({
    body: { ...(await req.clone().json()), ...options.body },
    modelStr: model,
    settings: fixtures.settings,
    request: req,
    apiKeyAuth: { apiKeyId: null },
    apiKey: null,
    clientRawRequest: { endpoint: new URL(req.url).pathname, headers: {} },
    finishChat: async (pending) => pending,
    ...options,
  });
}
function expectAttribution(response, { requested, path, resolved, attempts = resolved, fallbacks = "0", combo = null, model = resolved }) {
  const slash = resolved.indexOf("/");
  expect(response.headers.get("x-durindoor-requested-model")).toBe(requested);
  expect(response.headers.get("x-durindoor-route-path")).toBe(path);
  expect(response.headers.get("x-durindoor-resolved-provider")).toBe(slash > 0 ? resolved.slice(0, slash) : "unknown");
  expect(response.headers.get("x-durindoor-resolved-model")).toBe(slash > 0 ? resolved.slice(slash + 1) : resolved);
  expect(response.headers.get("x-durindoor-fallback-count")).toBe(fallbacks);
  expect(response.headers.get("x-durindoor-attempted-models")).toBe(attempts);
  expect(response.headers.get("x-durindoor-model")).toBe(model);
  expect(response.headers.get("x-durindoor-combo")).toBe(combo);
  expect(response.headers.get("x-model")).toBeNull();
  expect(response.headers.get("x-9router-model")).toBeNull();
  expect(response.headers.get("x-9router-combo")).toBeNull();
  const exposed = response.headers.get("access-control-expose-headers").toLowerCase().split(",").map((value) => value.trim());
  for (const name of [
    "x-durindoor-requested-model", "x-durindoor-route-path", "x-durindoor-resolved-provider",
    "x-durindoor-resolved-model", "x-durindoor-fallback-count", "x-durindoor-attempted-models",
    "x-durindoor-model", "x-durindoor-combo",
  ]) expect(exposed).toContain(name);
  expect([...response.headers].flat().join(" ")).not.toMatch(PRIVATE);
}
function expectResolved(modelInfo, provider, model) {
  expect(modelInfo).toMatchObject({ provider, model });
}

beforeEach(() => {
  vi.clearAllMocks();
  fixtures.combos.clear();
  fixtures.nodes = [{ id: NODE, type: "openai-compatible", prefix: PREFIX }];
  fixtures.customModels = [{ id: DISCOVERED, providerAlias: "cx" }];
  fixtures.aliases = {};
  fixtures.settings = {
    requireApiKey: false,
    comboStrategy: "fallback",
    comboStickyRoundRobinLimit: 1,
    quotaSelection: {},
    providerThinking: {},
    visionBridgeEnabled: false,
  };
  fixtures.credentials.mockResolvedValue({
    connectionId: "connection-private-4850",
    apiKey: "credential-private-4850",
    providerSpecificData: {},
  });
  fixtures.unavailable.mockResolvedValue({ shouldFallback: false });
  fixtures.core.mockImplementation(async (options) => {
    options.onProviderAttempt();
    return { success: true, response: providerResponse(bytes, 200, {}, options.modelInfo) };
  });
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Unexpected network in attribution proof"); }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("#4850 public custom and discovered identities", () => {
  it("keeps a non-seeded discovered model and a prefixed custom model on success", async () => {
    const discovered = await dispatch(DISCOVERED);
    expectResolved(fixtures.core.mock.calls[0][0].modelInfo, "codex", DISCOVERED);
    expectAttribution(discovered, {
      requested: DISCOVERED,
      path: `codex/${DISCOVERED}`,
      resolved: `codex/${DISCOVERED}`,
    });
    expect(discovered.status).toBe(200);
    expect(discovered.statusText).toBe("Provider OK");
    expect(discovered.headers.get("x-unrelated")).toBe("retained");
    expect(discovered.headers.get("x-durindoor-provider")).toBe("codex");
    expect(await discovered.text()).toBe(bytes);

    fixtures.core.mockClear();
    const custom = `openai/${CUSTOM}`;
    const response = await dispatch(custom);
    expectResolved(fixtures.core.mock.calls[0][0].modelInfo, "openai", CUSTOM);
    expectAttribution(response, { requested: custom, path: custom, resolved: custom });
    expect(response.headers.get("x-durindoor-model")).toBe(resolvedModelHeaders("openai", CUSTOM)["x-durindoor-model"]);
    expect(response.headers.get("x-unrelated")).toBe("retained");
    expect(await response.text()).toBe(bytes);
  });

  it("keeps the core model header when new route fields are off", async () => {
    vi.stubEnv("DURINDOOR_ROUTE_HEADERS", "false");
    const custom = `openai/${CUSTOM}`;
    const response = await dispatch(custom);
    const core = resolvedModelHeaders("openai", CUSTOM);
    expect(response.headers.get("x-durindoor-model")).toBe(core["x-durindoor-model"]);
    expect(response.headers.get("x-durindoor-context-window")).toBe(core["x-durindoor-context-window"] ?? null);
    expect(response.headers.get("x-durindoor-requested-model")).toBeNull();
    expect(response.headers.get("x-durindoor-resolved-provider")).toBeNull();
    expect(response.headers.get("x-durindoor-route-path")).toBeNull();
    expect(response.headers.get("x-durindoor-combo")).toBeNull();
    expect(response.headers.get("x-durindoor-provider")).toBeNull();
    expect(response.headers.get("x-9router-model")).toBeNull();
    expect(response.headers.get("x-model")).toBeNull();
    expect([...response.headers].flat().join(" ")).not.toMatch(PRIVATE);
    expect(await response.text()).toBe(bytes);
  });

  it("keeps the same public identities on a terminal provider error", async () => {
    fixtures.core.mockImplementation(async () => ({
      success: false,
      status: 400,
      error: "terminal",
      localSchemaError: true,
      response: providerResponse("terminal bytes", 400),
    }));
    const discovered = await dispatch(DISCOVERED);
    expectAttribution(discovered, {
      requested: DISCOVERED,
      path: `codex/${DISCOVERED}`,
      resolved: `codex/${DISCOVERED}`,
    });
    expect(discovered.status).toBe(400);
    expect(discovered.statusText).toBe("Provider failure");
    expect(await discovered.text()).toBe("terminal bytes");
    expect(fixtures.core).toHaveBeenCalledOnce();

    fixtures.core.mockClear();
    const custom = `openai/${CUSTOM}`;
    const response = await dispatch(custom);
    expectAttribution(response, { requested: custom, path: custom, resolved: custom });
    expect(response.status).toBe(400);
    expect(response.headers.get("retry-after")).toBeNull();
    expect(await response.text()).toBe("terminal bytes");
    expect(fixtures.core).toHaveBeenCalledOnce();
  });

  it("canonicalizes a provider alias and publishes a proved configured prefix", async () => {
    const alias = `cx/${CUSTOM}`;
    const aliased = await dispatch(alias);
    expectResolved(fixtures.core.mock.calls[0][0].modelInfo, "codex", CUSTOM);
    expectAttribution(aliased, {
      requested: alias,
      path: `codex/${CUSTOM}`,
      resolved: `codex/${CUSTOM}`,
    });
    expect(aliased.headers.get("x-durindoor-model")).toBe(resolvedModelHeaders("codex", CUSTOM)["x-durindoor-model"]);
    expect(await aliased.text()).toBe(bytes);

    fixtures.core.mockClear();
    const dynamic = "dynamic-model-4850";
    const prefixed = `${PREFIX}/${dynamic}`;
    const mapped = await dispatch(prefixed);
    expect(fixtures.core.mock.calls[0][0].modelInfo).toEqual({ provider: NODE, model: dynamic });
    expect(fixtures.core.mock.calls[0][0].body.model).toBe(`${NODE}/${dynamic}`);
    expect(fixtures.core).toHaveBeenCalledOnce();
    expect(mapped.status).toBe(200);
    expectAttribution(mapped, {
      requested: prefixed,
      path: prefixed,
      resolved: prefixed,
    });
    expect(mapped.headers.get("x-durindoor-provider")).toBe(PREFIX);
    expect(mapped.headers.get("x-durindoor-attempts")).toBe("1");
    expect([...mapped.headers].flat().join(" ")).not.toContain(NODE);
    expect(await mapped.text()).toBe(bytes);

    fixtures.core.mockClear();
    const forgedModel = "unlisted-model-4850";
    const forgedName = `forged-prefix/${forgedModel}`;
    const forgedResponse = await dispatch(forgedName);
    expectResolved(fixtures.core.mock.calls[0][0].modelInfo, "forged-prefix", forgedModel);
    expect(fixtures.core).toHaveBeenCalledOnce();
    expect(forgedResponse.status).toBe(200);
    expectAttribution(forgedResponse, {
      requested: "unknown",
      path: "unknown",
      resolved: "unknown",
      attempts: "unknown",
      model: "unknown",
    });
    expect(forgedResponse.headers.get("x-durindoor-provider")).toBeNull();
    expect([...forgedResponse.headers].flat().join(" ")).not.toContain("forged-prefix");
    expect([...forgedResponse.headers].flat().join(" ")).not.toContain(NODE);
    expect(await forgedResponse.text()).toBe(bytes);
  });

  it("composes a nested fallback from an unproven node onto a non-seeded public leaf", async () => {
    fixtures.combos.set("outer-public", ["inner-public"]);
    fixtures.combos.set("inner-public", [`${NODE}/secret-model-4850`, `cx/${CUSTOM}`]);
    fixtures.core.mockImplementation(async ({ modelInfo }) => (
      modelInfo.provider === NODE
        ? { success: false, status: 429, error: "rate limit", response: providerResponse("rate limit", 429) }
        : { success: true, response: providerResponse(bytes, 200, {}, modelInfo) }
    ));
    const response = await dispatch("outer-public");
    const leaf = `codex/${CUSTOM}`;
    expectAttribution(response, {
      requested: "outer-public",
      path: `outer-public,inner-public,${leaf}`,
      resolved: leaf,
      attempts: `inner-public,unknown-1,${leaf}`,
      fallbacks: "1",
      combo: "outer-public",
    });
    expect(fixtures.core.mock.calls.map(([call]) => call.modelInfo)).toEqual([
      { provider: NODE, model: "secret-model-4850" },
      { provider: "codex", model: CUSTOM },
    ]);
    expect([...response.headers].flat().join(" ")).not.toMatch(/secret-model-4850/);
    expect(await response.text()).toBe(bytes);
  });

  it("delegates compact to the same resolver and keeps the non-seeded alias", async () => {
    const req = new Request("https://router.test/v1/responses/compact", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model: `cx/${COMPACT}`, input: "compact this" }),
    });
    const response = await compact(req);
    expectResolved(fixtures.core.mock.calls[0][0].modelInfo, "codex", COMPACT);
    expectAttribution(response, {
      requested: `cx/${COMPACT}`,
      path: `codex/${COMPACT}`,
      resolved: `codex/${COMPACT}`,
    });
    expect(fixtures.core.mock.calls[0][0].clientRawRequest.endpoint).toBe("/v1/responses/compact");
    expect(await response.text()).toBe(bytes);
  });

  it("keeps a proven public request when the vision leaf is an unmapped private node", async () => {
    fixtures.settings.visionBridgeEnabled = true;
    fixtures.settings.visionBridgeModel = `${NODE}/${HIDDEN}`;
    const requested = `openai/${CUSTOM}`;
    const response = await dispatch(requested, {
      body: {
        model: requested,
        messages: [{ role: "user", content: [
          { type: "text", text: "describe" },
          { type: "image_url", image_url: { url: "https://fixture.invalid/image.png" } },
        ] }],
      },
    });
    expectResolved(fixtures.core.mock.calls[0][0].modelInfo, NODE, HIDDEN);
    expectAttribution(response, {
      requested,
      path: "unknown",
      resolved: "unknown",
      attempts: "unknown",
      model: "unknown",
    });
    expect([...response.headers].flat().join(" ")).not.toContain(HIDDEN);
    expect(response.headers.get("x-durindoor-provider")).toBeNull();
    expect(response.headers.get("x-durindoor-attempts")).toBe("1");
    expect(await response.text()).toBe(bytes);
  });

  it("suppresses private nodes, pins, unresolved names and forged headers", async () => {
    fixtures.core.mockImplementation(async (options) => {
      options.onProviderAttempt();
      return {
        success: true,
        response: providerResponse(bytes, 200, { "x-durindoor-context-window": "128000" }, options.modelInfo),
      };
    });
    const served = await dispatch(`${NODE}/gpt-6.2-sol`);
    expectResolved(fixtures.core.mock.calls[0][0].modelInfo, NODE, "gpt-6.2-sol");
    expect(fixtures.core).toHaveBeenCalledOnce();
    expectAttribution(served, {
      requested: "unknown",
      path: "unknown",
      resolved: "unknown",
      attempts: "unknown",
      model: "unknown",
    });
    expect(served.headers.get("x-durindoor-attempts")).toBe("1");
    expect(served.headers.get("x-durindoor-context-window")).toBe("128000");
    expect(served.headers.get("x-durindoor-provider")).toBeNull();
    expect([...served.headers].flat().join(" ")).not.toContain("gpt-6.2-sol");
    expect(served.status).toBe(200);
    expect(await served.text()).toBe(bytes);

    fixtures.core.mockClear();
    const byId = await dispatch(`${NODE}/secret-model-4850`);
    expectResolved(fixtures.core.mock.calls[0][0].modelInfo, NODE, "secret-model-4850");
    expectAttribution(byId, {
      requested: "unknown",
      path: "unknown",
      resolved: "unknown",
      attempts: "unknown",
      model: "unknown",
    });
    expect([...byId.headers].flat().join(" ")).not.toContain("secret-model-4850");
    expect(byId.headers.get("x-durindoor-provider")).toBeNull();
    expect(byId.status).toBe(200);
    expect(await byId.text()).toBe(bytes);

    fixtures.core.mockClear();
    fixtures.core.mockImplementation(async (options) => {
      options.onProviderAttempt();
      return { success: true, response: providerResponse(bytes, 200, {}, options.modelInfo) };
    });
    const pinned = await dispatch("openai/public|fp|fingerprint-private-4850");
    expectResolved(fixtures.core.mock.calls[0][0].modelInfo, "openai", "public|fp|fingerprint-private-4850");
    expectAttribution(pinned, {
      requested: "unknown",
      path: "unknown",
      resolved: "unknown",
      attempts: "unknown",
      model: "unknown",
    });
    expect(pinned.headers.get("x-durindoor-provider")).toBe("openai");
    expect(await pinned.text()).toBe(bytes);

    fixtures.core.mockClear();
    const missing = await dispatch(UNRESOLVED);
    expect(missing.status).toBe(404);
    expect(missing.headers.get("x-durindoor-requested-model")).toBeNull();
    expect(missing.headers.get("x-durindoor-resolved-provider")).toBeNull();
    expect(missing.headers.get("x-9router-model")).toBeNull();
    expect(fixtures.core).not.toHaveBeenCalled();
    expect(await missing.text()).toContain(UNRESOLVED);

    fixtures.combos.set("paired-fallback", [UNRESOLVED, `openai/${CUSTOM}`]);
    const fallback = await dispatch("paired-fallback");
    const leaf = `openai/${CUSTOM}`;
    expectAttribution(fallback, {
      requested: "paired-fallback",
      path: `paired-fallback,${leaf}`,
      resolved: leaf,
      attempts: `unknown-1,${leaf}`,
      fallbacks: "1",
      combo: "paired-fallback",
    });
    expect([...fallback.headers].flat().join(" ")).not.toMatch(new RegExp(UNRESOLVED));
    expect(await fallback.text()).toBe(bytes);
  });

  it("does not pull a non-seeded stream while writing public metadata", async () => {
    let pulls = 0;
    const cancel = vi.fn();
    const body = new ReadableStream({ pull() { pulls += 1; }, cancel }, { highWaterMark: 0 });
    fixtures.core.mockImplementation(async (options) => {
      options.onProviderAttempt();
      return { success: true, response: providerResponse(body, 200, {}, options.modelInfo), claudeFast: true };
    });
    const custom = `openai/${CUSTOM}`;
    const response = await dispatch(custom, { stream: true });
    await Promise.resolve();
    expect(pulls).toBe(0);
    expect(response.body).toBe(body);
    expect(response.claudeFast).toBe(true);
    expectAttribution(response, { requested: custom, path: custom, resolved: custom });
    expect(response.headers.get("x-durindoor-model")).toBe(resolvedModelHeaders("openai", CUSTOM)["x-durindoor-model"]);
    await response.body.cancel("client cancelled");
    expect(cancel).toHaveBeenCalledWith("client cancelled");
  });

  it("proves a configured prefix with the real resolver and withholds private ids", async () => {
    const dynamic = "dynamic-model-4850";
    await expect(getModelInfo(`${PREFIX}/${dynamic}`)).resolves.toEqual({
      provider: NODE, model: dynamic, publicProvider: PREFIX,
    });
    await expect(getModelInfo(`${NODE}/${dynamic}`)).resolves.toEqual({ provider: NODE, model: dynamic });
    await expect(getModelInfo(`${NODE}/${PREFIX}/${dynamic}`)).resolves.toEqual({ provider: NODE, model: dynamic });
    const forged = await getModelInfo("forged-prefix/dynamic-model-4850");
    expect(forged.publicProvider).toBeUndefined();
    expect(forged).toMatchObject({ provider: "forged-prefix", model: "dynamic-model-4850" });
    const pinned = await getModelInfo(`${PREFIX}/name|fp|fingerprint-private-4850`);
    expect(pinned).toEqual({ provider: NODE, model: "name|fp|fingerprint-private-4850", publicProvider: PREFIX });

    fixtures.nodes = [{ id: NODE, type: "openai-compatible", prefix: NODE }];
    await expect(getModelInfo(`${NODE}/same-as-id`)).resolves.toEqual({ provider: NODE, model: "same-as-id" });

    fixtures.nodes = [{ id: "anthropic-compatible-4850", type: "anthropic-compatible", prefix: "anth4850" }];
    await expect(getModelInfo("anth4850/dyn")).resolves.toEqual({
      provider: "anthropic-compatible-4850", model: "dyn", publicProvider: "anth4850",
    });
    await expect(getModelInfo("anthropic-compatible-4850/dyn")).resolves.toEqual({
      provider: "anthropic-compatible-4850", model: "dyn",
    });

    fixtures.nodes = [{ id: "custom-embedding-4850", type: "custom-embedding", prefix: "emb4850" }];
    await expect(getModelInfo("emb4850/vec")).resolves.toEqual({
      provider: "custom-embedding-4850", model: "vec", publicProvider: "emb4850",
    });

    fixtures.nodes = [{ id: "systemone-compatible-4850", type: "systemone-compatible", prefix: "sys4850" }];
    fixtures.customModels = [{ id: "dyn", providerAlias: "sys4850", kind: "systemone" }];
    await expect(getModelInfo("sys4850/dyn")).resolves.toEqual({
      provider: "systemone-compatible-4850", model: "dyn", publicProvider: "sys4850",
    });
    await expect(getModelInfo("systemone-compatible-4850/dyn")).resolves.toEqual({
      provider: "systemone-compatible-4850", model: "dyn",
    });
    await expect(getModelInfo("sys4850/missing")).resolves.toEqual({ provider: null, model: null });

    fixtures.nodes = [{ id: NODE, type: "openai-compatible", prefix: PREFIX }];
    fixtures.customModels = [{ id: "bare-prefix-4850", providerAlias: PREFIX }];
    await expect(getModelInfo("bare-prefix-4850")).resolves.toEqual({
      provider: NODE, model: "bare-prefix-4850", publicProvider: PREFIX,
    });
    fixtures.customModels = [{ id: "bare-node-4850", providerAlias: NODE }];
    const byNodeRow = await getModelInfo("bare-node-4850");
    expect(byNodeRow).toEqual({ provider: NODE, model: "bare-node-4850" });
    expect(byNodeRow.publicProvider).toBeUndefined();
  });

  it("publishes the proved prefix on failure and withholds a pinned model", async () => {
    fixtures.core.mockImplementation(async () => ({
      success: false,
      status: 400,
      error: "terminal",
      localSchemaError: true,
      response: providerResponse("terminal bytes", 400),
    }));
    const dynamic = "dynamic-model-4850";
    const prefixed = `${PREFIX}/${dynamic}`;
    const failed = await dispatch(prefixed);
    expect(fixtures.core.mock.calls[0][0].modelInfo).toEqual({ provider: NODE, model: dynamic });
    expectAttribution(failed, { requested: prefixed, path: prefixed, resolved: prefixed });
    expect(failed.status).toBe(400);
    expect([...failed.headers].flat().join(" ")).not.toContain(NODE);
    expect(await failed.text()).toBe("terminal bytes");

    fixtures.core.mockClear();
    fixtures.core.mockImplementation(async (options) => {
      options.onProviderAttempt();
      return { success: true, response: providerResponse(bytes, 200, {}, options.modelInfo) };
    });
    const pinned = await dispatch(`${PREFIX}/name|fp|fingerprint-private-4850`);
    expect(fixtures.core.mock.calls[0][0].modelInfo).toEqual({
      provider: NODE, model: "name|fp|fingerprint-private-4850",
    });
    expectAttribution(pinned, {
      requested: "unknown", path: "unknown", resolved: "unknown", attempts: "unknown", model: "unknown",
    });
    const pinnedHeaders = [...pinned.headers].flat().join(" ");
    expect(pinnedHeaders).not.toContain(PREFIX);
    expect(pinnedHeaders).not.toContain(NODE);
    expect(pinnedHeaders).not.toContain("fingerprint-private-4850");
    expect(await pinned.text()).toBe(bytes);
  });

  it("keeps a proved prefix request when the vision leaf is an unproved node", async () => {
    fixtures.settings.visionBridgeEnabled = true;
    fixtures.settings.visionBridgeModel = `${NODE}/${HIDDEN}`;
    const dynamic = "dynamic-model-4850";
    const requested = `${PREFIX}/${dynamic}`;
    const response = await dispatch(requested, {
      body: {
        model: requested,
        messages: [{ role: "user", content: [
          { type: "text", text: "describe" },
          { type: "image_url", image_url: { url: "https://fixture.invalid/image.png" } },
        ] }],
      },
    });
    expect(fixtures.core.mock.calls[0][0].modelInfo).toEqual({ provider: NODE, model: HIDDEN });
    expect(fixtures.core.mock.calls[0][0].body.model).toBe(`${NODE}/${HIDDEN}`);
    expectAttribution(response, {
      requested,
      path: "unknown",
      resolved: "unknown",
      attempts: "unknown",
      model: "unknown",
    });
    const headers = [...response.headers].flat().join(" ");
    expect(headers).not.toContain(NODE);
    expect(headers).not.toContain(HIDDEN);
    expect(response.headers.get("x-durindoor-resolved-provider")).toBe("unknown");
    expect(response.headers.get("x-durindoor-resolved-model")).toBe("unknown");
    expect(await response.text()).toBe(bytes);
  });

  it("binds a vision leaf proved by its own prefix and leaves the outer provider", async () => {
    fixtures.settings.visionBridgeEnabled = true;
    fixtures.settings.visionBridgeModel = `${PREFIX}/${HIDDEN}`;
    const requested = `openai/${CUSTOM}`;
    const response = await dispatch(requested, {
      body: {
        model: requested,
        messages: [{ role: "user", content: [
          { type: "text", text: "describe" },
          { type: "image_url", image_url: { url: "https://fixture.invalid/image.png" } },
        ] }],
      },
    });
    const leaf = `${PREFIX}/${HIDDEN}`;
    expect(fixtures.core.mock.calls[0][0].modelInfo).toEqual({ provider: NODE, model: HIDDEN });
    expect(fixtures.core.mock.calls[0][0].body.model).toBe(`${NODE}/${HIDDEN}`);
    expectAttribution(response, {
      requested,
      path: leaf,
      resolved: leaf,
    });
    expect([...response.headers].flat().join(" ")).not.toContain(NODE);
    expect(await response.text()).toBe(bytes);
  });

  it("counts a proved prefix leaf in combo attempts and keeps failed on exhaustion", async () => {
    fixtures.combos.set("outer-prefix", ["inner-prefix"]);
    fixtures.combos.set("inner-prefix", [`${PREFIX}/dyn-4850`, `cx/${CUSTOM}`]);
    fixtures.core.mockImplementation(async ({ modelInfo }) => (
      modelInfo.provider === NODE
        ? { success: false, status: 429, error: "rate limit", response: providerResponse("rate limit", 429) }
        : { success: true, response: providerResponse(bytes, 200, {}, modelInfo) }
    ));
    const response = await dispatch("outer-prefix");
    const leaf = `codex/${CUSTOM}`;
    const prefixLeaf = `${PREFIX}/dyn-4850`;
    expectAttribution(response, {
      requested: "outer-prefix",
      path: `outer-prefix,inner-prefix,${leaf}`,
      resolved: leaf,
      attempts: `inner-prefix,${prefixLeaf},${leaf}`,
      fallbacks: "1",
      combo: "outer-prefix",
    });
    expect(fixtures.core.mock.calls.map(([call]) => call.modelInfo)).toEqual([
      { provider: NODE, model: "dyn-4850" },
      { provider: "codex", model: CUSTOM },
    ]);
    expect(fixtures.core.mock.calls.map(([call]) => call.body.model)).toEqual([
      `${NODE}/dyn-4850`,
      `codex/${CUSTOM}`,
    ]);
    expect([...response.headers].flat().join(" ")).not.toContain(NODE);

    fixtures.core.mockClear();
    fixtures.combos.set("prefix-exhausted", [`${PREFIX}/dyn-a`, `${PREFIX}/dyn-b`]);
    fixtures.core.mockImplementation(async () => ({
      success: false,
      status: 429,
      error: "rate limit",
      response: providerResponse("rate limit", 429),
    }));
    const exhausted = await dispatch("prefix-exhausted");
    expectAttribution(exhausted, {
      requested: "prefix-exhausted",
      path: "prefix-exhausted,failed",
      resolved: "failed",
      attempts: `${PREFIX}/dyn-a,${PREFIX}/dyn-b`,
      fallbacks: "1",
      combo: "prefix-exhausted",
      model: "failed",
    });
    expect([...exhausted.headers].flat().join(" ")).not.toContain(NODE);
  });

  it("does not publish a configured prefix when route headers are off", async () => {
    vi.stubEnv("DURINDOOR_ROUTE_HEADERS", "false");
    const dynamic = "dynamic-model-4850";
    const response = await dispatch(`${PREFIX}/${dynamic}`);
    expect(response.headers.get("x-durindoor-requested-model")).toBeNull();
    expect(response.headers.get("x-durindoor-resolved-provider")).toBeNull();
    expect(response.headers.get("x-durindoor-model")).toBeNull();
    expect(response.headers.get("x-durindoor-provider")).toBeNull();
    const headers = [...response.headers].flat().join(" ");
    expect(headers).not.toContain(PREFIX);
    expect(headers).not.toContain(NODE);
    expect(await response.text()).toBe(bytes);
  });
});
