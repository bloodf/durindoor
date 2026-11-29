import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QUOTA_IDENTITY_DEFAULTS } from "../../src/shared/constants/quota.js";

// #1115: real auth, ownership, model/combo resolution, policy, account selection
// and handler routing. HTTP rewriting is covered by the separate HTTP runner.
const fixture = vi.hoisted(() => ({ keys: new Map(), scopes: new Map(), owners: new Map(), connections: [], settings: {}, combo: null, fetch: vi.fn(), core: vi.fn(), writes: [], trustedPeer: false, quotaSnapshots: [], customModels: [] }));
vi.hoisted(() => {
  globalThis.fetch = () => { throw new Error("Unexpected network access in authorization matrix imports"); };
});
vi.mock("@/lib/db/driver.js", () => ({
  getAdapter: () => { throw new Error("Unexpected database access in authorization matrix"); },
  getAdapterSync: () => { throw new Error("Unexpected database access in authorization matrix"); },
}));
// Dispatch stamps a billing epoch; every other usage repo access still hits the guard above.
vi.mock("@/lib/db/repos/usageRepo.js", async (importOriginal) => ({
  ...(await importOriginal()),
  getBillingEpoch: async () => "matrix-epoch",
}));
vi.mock("@/lib/apiKeyLimits.js", () => ({ enforceApiKeyLimits: async () => null }));
vi.mock("@/lib/disabledModelsDb", () => ({ getDisabledModels: async () => ({}) }));
// Visibility is another request input supplied by this in-memory fixture.
// Keep every other KV scope behind the unexpected-database-access guard.
vi.mock("@/lib/db/helpers/kvStore.js", async (importOriginal) => {
  const original = await importOriginal();
  return {
    ...original,
    makeKv: (scope) => scope === "modelVisibility"
      ? { getAll: async () => ({}) }
      : original.makeKv(scope),
  };
});
vi.mock("@/shared/utils/machineId", () => ({ getConsistentMachineId: async () => "matrix-cli" }));
vi.mock("@/lib/auth/dashboardSession", () => ({ verifyDashboardAuthToken: async (value) => value === "matrix-session" }));
vi.mock("@/lib/auth/trustedPeer", () => ({ hasTrustedPeerHeaders: () => fixture.trustedPeer }));
vi.mock("next/server", () => ({ NextResponse: class extends Response {
  static next() { return new Response(null, { headers: { "x-matrix-next": "1" } }); }
  static json(body, init) { return Response.json(body, init); }
} }));
vi.mock("@/lib/localDb", () => ({
  getSettings: async () => fixture.settings,
  getApiKeyByKey: async (secret) => fixture.keys.get(secret) ?? null,
  getApiKeyById: async (id) => [...fixture.keys.values()].find((key) => key.id === id) ?? null,
  validateApiKey: async (secret) => {
    const key = fixture.keys.get(secret);
    return !!key?.isActive && (!key.expiresAt || Date.parse(key.expiresAt) > Date.now());
  },
  validateGatewayKey: async () => false,
  getApiKeyUsageLimitStatus: async () => ({ exceeded: false }),
  getApiKeyUsageTotals: async () => ({ totalTokens: 0, totalCost: 0 }),
  saveRequestUsage: async () => true,
  getApiKeyProviderConnectionIds: async (id) => fixture.scopes.get(id) ?? [],
  getProviderConnections: async (query = {}) => fixture.connections.filter((row) => !query.provider || row.provider === query.provider),
  getProviderConnectionById: async (id) => fixture.connections.find((row) => row.id === id),
  updateProviderConnection: async (id, patch) => Object.assign(fixture.connections.find((row) => row.id === id), patch),
  getProxyPools: async () => [], getQuotaReservationPressure: async () => new Map(),
  getCombos: async () => fixture.combo ? [fixture.combo] : [],
  getComboForModel: async (name) => fixture.combo?.name.toLowerCase() === name.toLowerCase() ? fixture.combo : null,
  getComboByName: async (name) => fixture.combo?.name === name ? fixture.combo : null,
  getModelAliases: async () => ({ friendly: "openai/gpt-4o" }),
  getProviderNodes: async () => [], getCustomModels: async () => fixture.customModels,
  getSyncedModelCatalog: async () => null, getSyncedModelCatalogs: async () => [],
  // Management mutations record the write instead of touching storage.
  createApiKey: async (name) => { fixture.writes.push("createApiKey"); return { id: "new", key: "sk-new", name, policy: null }; },
  updateApiKey: async (id) => { fixture.writes.push("updateApiKey"); return { id, name: id, policy: null }; },
  deleteApiKey: async () => { fixture.writes.push("deleteApiKey"); return true; },
  getGroupIdsForApiKey: async () => [],
  getProviderNodeById: async (id) => ({ id, type: "openai-compatible", name: "Node", prefix: "node", baseUrl: "https://node.invalid/v1" }),
  createProviderNode: async (node) => { fixture.writes.push("createProviderNode"); return node; },
  updateProviderNode: async (id, patch) => { fixture.writes.push("updateProviderNode"); return { id, ...patch }; },
  deleteProviderNode: async () => { fixture.writes.push("deleteProviderNode"); return true; },
  deleteProviderNodeWithConnections: async () => { fixture.writes.push("deleteProviderNodeWithConnections"); return true; },
  deleteProviderConnectionsByProvider: async () => { fixture.writes.push("deleteProviderConnectionsByProvider"); },
}));
// Keep actual key authentication and account scope selection; exclude live quota
// discovery/reservations from this authorization-only suite.
vi.mock("@/sse/services/auth.js", async (original) => {
  const auth = await original();
  return { ...auth, getProviderCredentialsWithQuotaPreflight: (provider, excluded, model, options) =>
    auth.getProviderCredentials(provider, excluded, model, { ...options, quotaSnapshotsLoader: async () => fixture.quotaSnapshots, quotaFetchStateLoader: async () => [] }) };
});
vi.mock("@/sse/services/nativeResourceOwners.js", () => ({
  readNativeResourceOwner: async (provider, account, id) => fixture.owners.get(`${provider}:${account}:${id}`) ?? null,
  createNativeResourceOwner: async (owner) => { fixture.owners.set(`${owner.provider}:${owner.connectionId}:${owner.resourceId}`, owner); },
}));
vi.mock("open-sse/utils/proxyFetch.js", () => ({ proxyAwareFetch: fixture.fetch }));
vi.mock("open-sse/handlers/chatCore.js", () => ({ handleChatCore: fixture.core }));
vi.mock("open-sse/services/liveModelLimits.js", () => ({ warmLiveModelLimits: vi.fn() }));
vi.mock("@/lib/usageDb", () => ({ recordTokenSaverEvent: vi.fn() }));

const { proxy } = await import("@/dashboardGuard.js");
const native = await import("@/app/api/v1/native/[provider]/[...operation]/route.js");
const { NATIVE_OPERATIONS } = await import("@/sse/handlers/nativeProviderConfig.js");
const { handleChat } = await import("@/sse/handlers/chat.js");
const { default: registry } = await import("open-sse/providers/registry/index.js");
const { resetComboRotation, resetComboScoring } = await import("open-sse/services/combo.js");
const keysRoute = await import("@/app/api/keys/route.js");
const keyRoute = await import("@/app/api/keys/[id]/route.js");
const nodesRoute = await import("@/app/api/provider-nodes/route.js");
const nodeRoute = await import("@/app/api/provider-nodes/[id]/route.js");
const principals = ["dashboard", "cli", "owner", "foreign", "inactive", "expired", "anonymous"];
const admitted = (principal) => ["cli", "owner", "foreign"].includes(principal);
const paths = ["canonical", "alias", "double-v1", "encoded"];
function spelling(path, variant) {
  if (variant === "canonical") return `/api${path}`;
  if (variant === "double-v1") return `/v1${path}`;
  if (variant === "encoded") return path.replace(/[a-z0-9]/gi, (char) => `%${char.charCodeAt(0).toString(16)}`);
  return path;
}
function request(path, principal, method = "GET", body, headers = {}) {
  const req = new Request(`http://matrix.invalid${path}`, { method, headers: {
    host: "matrix.invalid", "content-type": "application/json",
    ...(["owner", "foreign", "inactive", "expired"].includes(principal) ? { authorization: `Bearer matrix-${principal}` } : {}),
    ...(principal === "cli" ? { "x-9r-cli-token": "matrix-cli" } : {}),
    ...(principal === "dashboard" ? { cookie: "auth_token=matrix-session" } : {}), ...headers,
  }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  req.nextUrl = new URL(req.url);
  req.cookies = { get: () => principal === "dashboard" ? { value: "matrix-session" } : undefined };
  return req;
}
async function guarded(req, handler) {
  const gate = await proxy(req);
  return gate.headers.get("x-matrix-next") === "1" ? handler(req) : gate;
}
function own(provider, id, ownerId) { fixture.owners.set(`${provider}:${provider}-account:${id}`, { ownerId, billingEpoch: "matrix-epoch", usageEventId: `matrix:${provider}:${id}` }); }
function nativeRequest(op, principal, extra = {}) {
  const path = op.path.replace(/\{[^}]+\}/g, "resource");
  const model = registry.find((entry) => entry.id === op.provider)?.models[0]?.id;
  if (!model) throw new Error(`Missing registry fixture model: ${op.provider}`);
  const query = new URLSearchParams({ model: `${op.provider}/${model}`, ...(op.resourceQuery ? { [op.resourceQuery]: "resource" } : {}) });
  const body = op.method === "POST" ? (op.resourceBodyField ? { [op.resourceBodyField]: "resource" } : op.resourceRequestField ? { [op.resourceRequestField]: "created" } : {}) : undefined;
  const req = request(`/api/v1/native/${op.provider}${path}?${query}`, principal, op.method, body, { "x-connection-id": `${op.provider}-account`, ...extra });
  return native[op.method](req, { params: Promise.resolve({ provider: op.provider, operation: path.slice(1).split("/") }) });
}
const operations = Object.entries(NATIVE_OPERATIONS).flatMap(([provider, rows]) => rows
  .filter((op) => op.createsResource || op.listsResources || op.resourceParam || op.resourceQuery || op.resourceBodyField)
  .map((op) => ({ ...op, provider, label: `${provider} ${op.method} ${op.path}` })));
const tracked = operations.filter((op) => op.resourceParam || op.resourceQuery || op.resourceBodyField);
const completion = { id: "matrix", choices: [{ message: { role: "assistant", content: "fixture answer" }, finish_reason: "stop" }] };

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Unexpected network access in authorization matrix"); }));
  resetComboRotation(); resetComboScoring();
  fixture.keys.clear(); fixture.scopes.clear(); fixture.owners.clear(); fixture.combo = null; fixture.writes = []; fixture.trustedPeer = false;
  fixture.quotaSnapshots = []; fixture.customModels = [];
  fixture.settings = { requireApiKey: true, requireLogin: true, comboStrategy: "fallback", visionBridgeEnabled: false };
  for (const principal of ["owner", "foreign", "inactive", "expired"]) fixture.keys.set(`matrix-${principal}`, {
    id: principal, key: `matrix-${principal}`, name: principal, isActive: principal !== "inactive",
    expiresAt: principal === "expired" ? "2000-01-01T00:00:00Z" : null, policy: {},
  });
  fixture.connections = Object.keys(NATIVE_OPERATIONS).map((provider) => ({ id: `${provider}-account`, provider, authType: "apikey", apiKey: "matrix-upstream", isActive: true, priority: 1, providerSpecificData: {} }));
  fixture.fetch.mockImplementation(async () => Response.json({ id: "resource", task_id: "resource", request_id: "resource", voice_id: "resource", file: { file_id: "resource" } }));
  fixture.core.mockImplementation(async () => ({ success: true, response: Response.json(completion) }));
});
afterEach(() => vi.unstubAllGlobals());

// Path/principal classification only: no fabricated rewrite or decoded route
// params. The companion HTTP runner proves actual framework routing separately.
describe.each(paths)("#1115 guard %s", (variant) => {
  it.each(principals)("classifies %s across native resources and chat aliases", async (principal) => {
    const leaves = [...new Set(operations.map((op) => `/v1/native/${op.provider}${op.path.replace(/\{[^}]+\}/g, "resource")}`)), "/v1/chat/completions", "/responses", "/codex/chat"];
    for (const path of leaves) {
      const actual = path.startsWith("/v1/") ? spelling(path, variant) : variant === "encoded" ? spelling(path, variant) : path;
      const response = await proxy(request(actual, principal));
      expect(response.headers.get("x-matrix-next"), actual).toBe(admitted(principal) ? "1" : null);
      if (!admitted(principal)) expect(response.status, actual).toBe(401);
    }
  });
});

describe.each(principals)("#1115 native principal %s", (principal) => {
  it.each(operations)("$label", async (op) => {
    own(op.provider, "resource", "owner"); own(op.provider, "foreign-resource", "foreign");
    if (op.listsResources) fixture.fetch.mockImplementation(async () => Response.json({ data: [{ id: "resource" }, { id: "foreign-resource" }, { id: "unknown" }], first_id: "resource", last_id: "unknown", has_more: false, total: 3 }));
    const response = await nativeRequest(op, principal);
    const foreignDenied = tracked.includes(op) && principal === "foreign";
    expect(response.status).toBe(!admitted(principal) ? 401 : foreignDenied ? 403 : 200);
    if (!admitted(principal) || foreignDenied) { expect(fixture.fetch).not.toHaveBeenCalled(); return; }
    const payload = await response.json();
    if (op.listsResources) {
      const ids = principal === "cli" ? ["resource", "foreign-resource"] : [principal === "owner" ? "resource" : "foreign-resource"];
      expect(payload).toEqual({ data: ids.map((id) => ({ id })), first_id: ids[0], last_id: ids.at(-1), has_more: false });
    }
    if (op.createsResource) expect(fixture.owners.get(`${op.provider}:${op.provider}-account:${op.resourceRequestField ? "created" : "resource"}`)?.ownerId).toBe(principal === "cli" ? "operator" : principal);
    for (const [, init] of fixture.fetch.mock.calls) {
      expect(init.headers.get("cookie")).toBeNull(); expect(init.headers.get("x-9r-cli-token")).toBeNull();
    }
  });
  it.each(tracked)("unknown owner fails closed: $label", async (op) => {
    expect((await nativeRequest(op, principal)).status).toBe(admitted(principal) ? 403 : 401);
    expect(fixture.fetch).not.toHaveBeenCalled();
  });
});

const chatBody = (mode) => ({ model: mode === "reroute" ? "minimax/MiniMax-M2.1" : mode === "combo" ? "MATRIX-COMBO" : "friendly", messages: [{ role: "user", content: mode === "reroute" ? [{ type: "image_url", image_url: { url: "data:image/png;base64,AA==" } }] : "hello" }] });
function combo() {
  fixture.combo = { id: "matrix-combo-id", name: "matrix-combo", models: ["openai/gpt-4o"], members: [{ id: "openai/gpt-4o", weight: 1 }], allowedConnectionIds: ["openai-account"] };
}
describe.each(["direct", "reroute", "combo"])("#1115 %s dispatch", (mode) => {
  describe.each(principals)("principal %s", (principal) => {
    it.each(["allowed", "model-denied", "account-denied", "combo-denied"])("enforces %s", async (scope) => {
      combo(); fixture.settings.visionBridgeEnabled = mode === "reroute"; fixture.settings.visionBridgeModel = "openai/gpt-4o";
      for (const key of fixture.keys.values()) {
        key.policy = scope === "model-denied" ? { allowedModels: ["minimax/MiniMax-M2.1"] } : {};
        key.allowedCombos = [scope === "combo-denied" ? "other" : "matrix-combo"];
        if (scope === "account-denied") fixture.scopes.set(key.id, ["minimax-account"]);
      }
      const response = await guarded(request("/api/v1/chat/completions", principal, "POST", chatBody(mode)), handleChat);
      const denied = !admitted(principal) || principal !== "cli" && (scope === "account-denied" || scope === "model-denied" && mode !== "reroute" || scope === "combo-denied" && mode === "combo");
      if (denied) {
        expect(response.status).toBeGreaterThanOrEqual(400);
        if (!admitted(principal)) expect(response.status).toBe(401);
        expect(fixture.core).not.toHaveBeenCalled();
      } else {
        expect(response.status).toBe(200); expect(await response.json()).toEqual(completion);
        expect(fixture.core).toHaveBeenCalledOnce();
        expect(fixture.core.mock.calls[0][0].modelInfo.provider).toBe(scope === "model-denied" && mode === "reroute" && principal !== "cli" ? "minimax" : "openai");
      }
    });
  });
});

it.each(["model-denied", "account-disjoint"])("intersects combo member %s with key scope", async (scope) => {
  combo(); fixture.scopes.set("owner", ["openai-account"]);
  if (scope === "account-disjoint") fixture.combo.allowedConnectionIds = ["minimax-account"];
  else fixture.keys.get("matrix-owner").policy = { allowedModels: ["minimax/MiniMax-M2.1"] };
  const response = await handleChat(request("/api/v1/chat/completions", "owner", "POST", chatBody("combo")));
  expect(response.status).toBeGreaterThanOrEqual(400); expect(fixture.core).not.toHaveBeenCalled();
});

describe("#1090 fusion tool media authorization", () => {
  const mediaBody = () => ({ model: "matrix-combo", messages: [
    { role: "user", content: "take a screenshot" },
    { role: "assistant", content: null, tool_calls: [{ id: "shot", type: "function", function: { name: "shot", arguments: "{}" } }] },
    { role: "tool", tool_call_id: "shot", content: [{ type: "image_url", image_url: { url: "data:image/png;base64,AA==" } }] },
  ] });
  const admittedMessages = () => [
    ...mediaBody().messages.slice(0, 2),
    { role: "tool", tool_call_id: "shot", content: [{ type: "text", text: "[tool returned an image; see attached]" }] },
    { role: "user", content: [{ type: "image_url", image_url: { url: "data:image/png;base64,AA==" } }] },
  ];
  beforeEach(() => {
    combo();
    fixture.combo.models = ["minimax/MiniMax-M2.1", "openai/gpt-4o", "openai/gpt-4.1"];
    fixture.combo.members = fixture.combo.models.map((id) => ({ id, weight: 1 }));
    fixture.connections = fixture.connections.filter((connection) => connection.provider !== "openai");
    fixture.connections.push({ id: "openai-account", provider: "openai", authType: "apikey", apiKey: "fixture", isActive: true, priority: 1, providerSpecificData: {} });
    fixture.settings.comboStrategy = "fusion";
    fixture.keys.get("matrix-owner").allowedCombos = ["matrix-combo"];
    fixture.keys.get("matrix-owner").policy = { allowedModels: ["openai/gpt-4o", "openai/gpt-4.1"] };
    fixture.scopes.set("owner", ["openai-account"]);
  });

  it("intersects key model, key account and combo account ACLs without dropping media", async () => {
    const response = await handleChat(request("/api/v1/chat/completions", "owner", "POST", mediaBody()));
    expect(response.status).toBe(200);
    expect(fixture.core).toHaveBeenCalledTimes(3);
    for (const [call] of fixture.core.mock.calls) {
      expect(call.modelInfo.provider).toBe("openai");
      expect(call.credentials.connectionId).toBe("openai-account");
      expect(call.body.messages.slice(0, 4)).toEqual(admittedMessages());
    }
  });

  it.each(["model", "account", "combo-account"])("returns generic 403 for all-capable %s rejection", async (boundary) => {
    if (boundary === "model") fixture.keys.get("matrix-owner").policy = { allowedModels: ["minimax/MiniMax-M2.1"] };
    if (boundary === "account") fixture.scopes.set("owner", ["minimax-account"]);
    if (boundary === "combo-account") fixture.combo.allowedConnectionIds = ["minimax-account"];
    const response = await handleChat(request("/api/v1/chat/completions", "owner", "POST", mediaBody()));
    expect(response.status).toBe(403);
    expect(await response.text()).not.toMatch(/gpt-4|MiniMax|openai|account/);
    expect(fixture.core).not.toHaveBeenCalled();
  });

  it.each(["model", "account", "combo-account", "combo"])("honors the %s ACL on fallback Responses output", async (boundary) => {
    fixture.settings.comboStrategy = "fallback";
    if (boundary === "model") fixture.keys.get("matrix-owner").policy = { allowedModels: ["minimax/MiniMax-M2.1"] };
    if (boundary === "account") fixture.scopes.set("owner", ["minimax-account"]);
    if (boundary === "combo-account") fixture.combo.allowedConnectionIds = ["minimax-account"];
    if (boundary === "combo") fixture.keys.get("matrix-owner").allowedCombos = ["another-combo"];
    const body = {
      model: fixture.combo.name,
      input: [
        { type: "function_call", call_id: "shot", name: "capture", arguments: "{}" },
        { type: "function_call_output", call_id: "shot", output: [
          { type: "input_image", image_url: "data:image/png;base64,AA==" },
        ] },
      ],
    };

    const response = await handleChat(request("/api/v1/responses", "owner", "POST", body));
    expect(response.status).toBe(403);
    if (boundary !== "combo") {
      const { error } = await response.json();
      expect(error.code).toBe("capability_unavailable");
      expect(error.message).toBe("Access denied");
    }
    expect(fixture.core).not.toHaveBeenCalled();
  });

  it("does not dispatch a forbidden explicit judge", async () => {
    fixture.settings.comboStrategies = { "matrix-combo": { judgeModel: "openai/gpt-4.1" } };
    fixture.keys.get("matrix-owner").policy = { allowedModels: ["openai/gpt-4o"] };
    const response = await handleChat(request("/api/v1/chat/completions", "owner", "POST", mediaBody()));
    expect(response.status).toBe(403);
    expect(await response.text()).not.toContain("gpt-4.1");
    expect(fixture.core.mock.calls.every(([call]) => call.modelInfo.model === "gpt-4o")).toBe(true);
  });

  it("resolves custom capabilities for an explicit judge outside the panel", async () => {
    fixture.combo.models = ["openai/gpt-4o"];
    fixture.settings.comboStrategies = { "matrix-combo": { judgeModel: "openai/custom-judge" } };
    fixture.customModels = [{ id: "custom-judge", providerAlias: "openai", capabilities: { vision: true } }];
    fixture.keys.get("matrix-owner").policy.allowedModels.push("openai/custom-judge");
    const response = await handleChat(request("/api/v1/chat/completions", "owner", "POST", mediaBody()));
    expect(response.status).toBe(200);
    expect(fixture.core.mock.calls.map(([call]) => call.modelInfo.model)).toEqual(["gpt-4o", "custom-judge"]);
    expect(fixture.core.mock.calls.at(-1)[0].body.messages.slice(0, 4)).toEqual(admittedMessages());
  });

  it("rejects a custom text-only judge before panel dispatch", async () => {
    fixture.settings.comboStrategies = { "matrix-combo": { judgeModel: "openai/gpt-4.1" } };
    fixture.customModels = [{ id: "gpt-4.1", providerAlias: "openai", capabilities: { vision: false } }];
    const response = await handleChat(request("/api/v1/chat/completions", "owner", "POST", mediaBody()));
    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe("capability_unavailable");
    expect(fixture.core).not.toHaveBeenCalled();
  });

  it.each([false, true])("does not report missing accounts as ACL denial (single member=%s)", async (single) => {
    fixture.connections = fixture.connections.filter((connection) => connection.provider !== "openai");
    if (single) fixture.combo.models = ["openai/gpt-4o"];
    const response = await handleChat(request("/api/v1/chat/completions", "owner", "POST", mediaBody()));
    expect(response.status).toBe(single ? 404 : 503);
    expect(fixture.core).not.toHaveBeenCalled();
  });

  it.each([429, 403])("does not report an account cooldown with status %s as ACL denial", async (status) => {
    const account = fixture.connections.find((connection) => connection.id === "openai-account");
    for (const model of ["gpt-4o", "gpt-4.1"]) account[`modelLock_${model}`] = new Date(Date.now() + 60_000).toISOString();
    account.errorCode = status;
    const response = await handleChat(request("/api/v1/chat/completions", "owner", "POST", mediaBody()));
    expect(response.status).toBe(503);
    expect(fixture.core).not.toHaveBeenCalled();
  });

  it("does not report exhausted quota as ACL denial", async () => {
    const now = Date.now();
    fixture.quotaSnapshots = [{
      identity: { connectionId: "openai-account", provider: "openai", ...QUOTA_IDENTITY_DEFAULTS, dimensionKey: "requests:runtime" },
      state: "exhausted",
      amounts: { limitKind: "unknown", limit: null, used: null, remaining: null, remainingRatio: null, unit: null },
      timing: { observedAt: new Date(now - 1000).toISOString(), staleAt: new Date(now + 60_000).toISOString(), resetAt: null, cooldownUntil: null },
      provenance: { sourceType: "response_headers", sourceId: "openai:fixture:v1", reasonCode: "rate_limited", metadata: {} },
    }];
    const response = await handleChat(request("/api/v1/chat/completions", "owner", "POST", mediaBody()));
    expect(response.status).toBe(503);
    expect(fixture.core).not.toHaveBeenCalled();
  });
});

it.each([false, true])("preserves local anonymous ownership (requireApiKey=%s)", async (required) => {
  fixture.settings.requireApiKey = required;
  const op = tracked.find((row) => row.provider === "anthropic" && row.path === "/v1/files/{id}");
  for (const owner of ["local", "owner"]) {
    fixture.fetch.mockClear(); own("anthropic", "resource", owner);
    const response = await nativeRequest(op, "anonymous");
    expect(response.status).toBe(required ? 401 : owner === "local" ? 200 : 403);
    if (required || owner !== "local") expect(fixture.fetch).not.toHaveBeenCalled();
  }
  expect((await proxy(request("/v1/native/anthropic/v1/files/resource", "anonymous"))).status).toBe(401);
});

it.each(["/v1/native/%", "/api/v1/%GG", "/v1/%E0%A4%A"])("rejects malformed encoding %s", async (path) => {
  expect((await proxy(request(path, "cli"))).status).toBe(401);
});

// Needs independent reproduction; do not change source from inspection alone.
it("uses the authenticated x-api-key owner when Bearer is stale", async () => {
  own("anthropic", "resource", "owner");
  const op = tracked.find((row) => row.provider === "anthropic" && row.path === "/v1/files/{id}");
  const response = await nativeRequest(op, "owner", { authorization: "Bearer stale-placeholder", "x-api-key": "matrix-owner" });
  expect(response.status).toBe(200);
  expect((await response.json()).id).toBe("resource");
});

describe.each(["owner", "foreign", "cli"])("#1115 native scope %s", (principal) => {
  it.each(tracked)("enforces account and model scope: $label", async (op) => {
    own(op.provider, "resource", principal === "cli" ? "owner" : principal);
    for (const boundary of ["model", "account"]) {
      fixture.fetch.mockClear(); fixture.scopes.clear();
      const key = fixture.keys.get(`matrix-${principal}`);
      if (key) key.policy = boundary === "model" ? { allowedModels: ["not-allowed/model"] } : {};
      if (boundary === "account") fixture.scopes.set(principal, ["outside-account"]);
      const response = await nativeRequest(op, principal);
      expect(response.status).toBe(principal === "cli" ? 200 : boundary === "model" ? 403 : 503);
      if (principal !== "cli") expect(fixture.fetch).not.toHaveBeenCalled();
      else await response.text();
    }
  });
});

it.each(tracked)("rejects cross-provider substitution: $label", async (op) => {
  const path = op.path.replace(/\{[^}]+\}/g, "resource");
  const other = op.provider === "openai" ? "anthropic/claude-haiku-4-5" : "openai/gpt-4o";
  const req = request(`/api/v1/native/${op.provider}${path}?model=${other}`, "owner", op.method,
    op.method === "POST" ? {} : undefined, { "x-connection-id": `${op.provider}-account` });
  const response = await native[op.method](req, { params: Promise.resolve({ provider: op.provider, operation: path.slice(1).split("/") }) });
  expect(response.status).toBe(400); expect(fixture.fetch).not.toHaveBeenCalled();
});

// Key and provider-node management needs an operator principal or an
// admin-scoped key. Other application keys are refused (403), whether or not
// they carry a policy cap or provider-account scope.
const nodeBody = { name: "Node", prefix: "node", apiType: "chat", baseUrl: "https://node.invalid/v1" };
const managementMutations = [
  ["POST /api/keys", () => ["/api/keys", "POST", { name: "minted" }], (req) => keysRoute.POST(req)],
  ["PUT /api/keys/:id", () => ["/api/keys/owner", "PUT", { dailyLimitTokens: null, policy: null }], (req) => keyRoute.PUT(req, { params: Promise.resolve({ id: "owner" }) })],
  ["DELETE /api/keys/:id", () => ["/api/keys/owner", "DELETE"], (req) => keyRoute.DELETE(req, { params: Promise.resolve({ id: "owner" }) })],
  ["POST /api/provider-nodes", () => ["/api/provider-nodes", "POST", { ...nodeBody, type: "openai-compatible" }], (req) => nodesRoute.POST(req)],
  ["PUT /api/provider-nodes/:id", () => ["/api/provider-nodes/node-1", "PUT", nodeBody], (req) => nodeRoute.PUT(req, { params: Promise.resolve({ id: "node-1" }) })],
  ["DELETE /api/provider-nodes/:id", () => ["/api/provider-nodes/node-1", "DELETE"], (req) => nodeRoute.DELETE(req, { params: Promise.resolve({ id: "node-1" }) })],
];
describe.each([...principals, "scoped", "admin"])("management mutations as %s", (principal) => {
  it.each(managementMutations)("%s", async (_label, spec, handler) => {
    fixture.keys.set("matrix-scoped", { id: "scoped", key: "matrix-scoped", name: "scoped", isActive: true, expiresAt: null, policy: { allowedModels: ["openai/gpt-4o"], dailyLimitTokens: 10 } });
    fixture.scopes.set("scoped", ["openai-account"]);
    fixture.keys.set("matrix-admin", { id: "admin", key: "matrix-admin", name: "admin", isActive: true, expiresAt: null, policy: {}, isAdmin: true });
    const [path, method, body] = spec();
    const extra = ["scoped", "admin"].includes(principal) ? { authorization: `Bearer matrix-${principal}` } : {};
    const response = await guarded(request(path, principal, method, body, extra), handler);
    if (["dashboard", "cli", "admin"].includes(principal)) {
      expect(response.status).toBeLessThan(300);
      expect(fixture.writes.length).toBeGreaterThan(0);
      return;
    }
    expect(response.status).toBe(["owner", "foreign", "scoped"].includes(principal) ? 403 : 401);
    expect(fixture.writes).toEqual([]);
  });
});

// Loopback peer with requireLogin off is the open local dashboard: an operator
// without credentials. A presented application key still is not.
describe.each(["anonymous", "owner"])("management mutations on loopback, login off, as %s", (principal) => {
  it.each(managementMutations)("%s", async (_label, spec, handler) => {
    fixture.trustedPeer = true;
    fixture.settings.requireLogin = false;
    const [path, method, body] = spec();
    const response = await guarded(request(path, principal, method, body, { "x-9r-real-ip": "127.0.0.1", host: "localhost:20128" }), handler);
    if (principal === "anonymous") {
      expect(response.status).toBeLessThan(300);
      expect(fixture.writes.length).toBeGreaterThan(0);
    } else {
      expect(response.status).toBe(403);
      expect(fixture.writes).toEqual([]);
    }
  });
});
