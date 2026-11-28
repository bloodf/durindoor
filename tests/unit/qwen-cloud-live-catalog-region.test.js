import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getProviderConnections: vi.fn(),
  getCombos: vi.fn(),
  getCustomModels: vi.fn(),
  getModelAliases: vi.fn(),
  getDisabledModels: vi.fn(),
  getSettings: vi.fn(),
  getCodexModels: vi.fn(),
  getSyncedModelCatalogs: vi.fn(),
}));

vi.mock("@/lib/localDb", () => ({
  getProviderConnections: mocks.getProviderConnections,
  getCombos: mocks.getCombos,
  getCustomModels: mocks.getCustomModels,
  getModelAliases: mocks.getModelAliases,
  getSyncedModelCatalogs: mocks.getSyncedModelCatalogs,
}));
vi.mock("@/lib/enabledModelsDb", () => ({ getEnabledModels: vi.fn(async () => ({})) }));
vi.mock("@/lib/disabledModelsDb", () => ({ getDisabledModels: mocks.getDisabledModels }));
vi.mock("@/lib/db/repos/settingsRepo", () => ({ getSettings: mocks.getSettings }));
vi.mock("@/sse/services/tokenRefresh", () => ({ updateProviderCredentials: vi.fn() }));
vi.mock("../../open-sse/services/usage/codex.js", () => ({ getCodexModels: mocks.getCodexModels }));

import { clearLiveModelLimitsCache } from "../../open-sse/services/liveModelLimits.js";
import { buildModelsList, LLM_KIND } from "../../src/app/api/v1/models/buildModelsList.js";

function response(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function connection(provider, overrides = {}) {
  return {
    id: `${provider}-connection`,
    provider,
    apiKey: `${provider}-key`,
    accessToken: `${provider}-token`,
    isActive: true,
    providerSpecificData: {},
    ...overrides,
  };
}

function model(models, id) {
  return models.find((entry) => entry.id === id);
}

beforeEach(() => {
  clearLiveModelLimitsCache();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  mocks.getCombos.mockResolvedValue([]);
  mocks.getCustomModels.mockResolvedValue([]);
  mocks.getModelAliases.mockResolvedValue({});
  mocks.getDisabledModels.mockResolvedValue({});
  mocks.getSettings.mockResolvedValue({});
  mocks.getCodexModels.mockResolvedValue([]);
  mocks.getSyncedModelCatalogs.mockResolvedValue({});
});


vi.mock("@/lib/network/connectionProxy", () => ({ resolveConnectionProxyConfig: vi.fn(async (psd) => ({ proxyUrl: psd.proxyUrl })) }));
const network = vi.hoisted(() => vi.fn());
vi.mock("open-sse/utils/proxyFetch.js", () => ({ proxyAwareFetch: network }));
vi.mock("@/sse/services/modelAccess.js", () => ({
  getRequestModelDiscoveryOptions: vi.fn(async () => ({})),
  filterModelsForRequest: vi.fn(async (_request, rows) => rows),
}));
import { GET } from "../../src/app/api/v1/models/route.js";
import { LIVE_MODEL_RESOLVERS } from "../../src/shared/models/modelCatalogSources.js";

beforeEach(() => network.mockReset());

it.each([
  ["global-sg", "dashscope-intl.aliyuncs.com"],
  ["china-beijing", "dashscope.aliyuncs.com"],
])("lists the selected %s account through the real gateway route", async (region, host) => {
  mocks.getProviderConnections.mockResolvedValue([connection("qwen-cloud", {
    apiKey: `key-${region}`, providerSpecificData: { region, proxyUrl: "http://selected-proxy" },
  })]);
  network.mockResolvedValue(response({ data: [{ id: "qwen-vl-max", name: "Vision chat", context_length: 12345, max_output_tokens: 100, capabilities: { maxOutput: 321 } }, { id: "uncertain-audio" }, { id: "text-embedding-v4" }] }));
  const result = await GET(new Request("http://localhost/v1/models"));
  const body = await result.json();
  expect(result.status).toBe(200);
  expect(body.data.map((m) => m.id)).toContain("qwc/qwen-vl-max");
  expect(body.data.find((m) => m.id === "qwc/qwen-vl-max").capabilities.contextWindow).toBe(12345);
  expect(body.data.find((m) => m.id === "qwc/qwen-vl-max").capabilities.maxOutput).toBe(321);
  expect(body.data.map((m) => m.id)).toContain("qwc/uncertain-audio");
  expect(body.data.map((m) => m.id)).not.toContain("qwc/text-embedding-v4");
  expect(network).toHaveBeenCalledWith(`https://${host}/compatible-mode/v1/models`, expect.objectContaining({
    headers: { Accept: "application/json", Authorization: `Bearer key-${region}` }, redirect: "manual",
  }), { proxyUrl: "http://selected-proxy" });
});

it("aborts caller A's slow body without cancelling caller B", async () => {
  mocks.getProviderConnections.mockResolvedValue([connection("qwen-cloud")]);
  const signals = [];
  const bodies = [];
  network.mockImplementation(async (url, init) => {
    if (!String(url).includes("dashscope")) return response({ data: [] });
    signals.push(init.signal);
    return { ok: true, json: () => new Promise((resolve) => bodies.push(resolve)) };
  });
  const a = new AbortController();
  const b = new AbortController();
  const first = GET(new Request("http://localhost/v1/models", { signal: a.signal }));
  const second = GET(new Request("http://localhost/v1/models", { signal: b.signal }));
  await vi.waitFor(() => expect(bodies).toHaveLength(2), { timeout: 5000 });
  a.abort();
  await first;
  expect(signals[0].aborted).toBe(true);
  expect(signals[1].aborted).toBe(false);
  bodies[1]({ data: [{ id: "qwen-private-b" }] });
  expect((await (await second).json()).data.map((m) => m.id)).toContain("qwc/qwen-private-b");
});

it.each([{ error: "bad", data: [] }, { data: [{}] }, {}, { data: "bad" }])("rejects malformed catalogs %j", async (body) => {
  network.mockResolvedValue(response(body));
  expect(await LIVE_MODEL_RESOLVERS["qwen-cloud"](connection("qwen-cloud"))).toBeNull();
});

it("rejects redirects without reading their body", async () => {
  const json = vi.fn();
  network.mockResolvedValue({ ok: false, status: 302, json });
  expect(await LIVE_MODEL_RESOLVERS["qwen-cloud"](connection("qwen-cloud"))).toBeNull();
  expect(json).not.toHaveBeenCalled();
});

it("retains the other resolver's two-argument call with a caller signal", async () => {
  mocks.getProviderConnections.mockResolvedValue([connection("openrouter")]);
  const original = LIVE_MODEL_RESOLVERS.openrouter;
  const resolver = vi.fn(async () => ({ models: [{ id: "control-chat" }] }));
  LIVE_MODEL_RESOLVERS.openrouter = resolver;
  try {
    await buildModelsList([LLM_KIND], "none", { signal: new AbortController().signal });
    expect(resolver).toHaveBeenCalledWith(expect.objectContaining({ provider: "openrouter" }), "none");
  } finally {
    LIVE_MODEL_RESOLVERS.openrouter = original;
  }
});

it("bounds an uncooperative Qwen body with the resolver deadline", async () => {
  const timeout = vi.spyOn(AbortSignal, "timeout");
  const deadline = new AbortController();
  timeout.mockReturnValue(deadline.signal);
  network.mockResolvedValue({ ok: true, json: () => new Promise(() => {}) });
  try {
    const pending = LIVE_MODEL_RESOLVERS["qwen-cloud"](connection("qwen-cloud"));
    await vi.waitFor(() => expect(network).toHaveBeenCalled());
    expect(timeout).toHaveBeenCalledWith(8000);
    deadline.abort(new DOMException("Deadline", "TimeoutError"));
    expect(await pending).toBeNull();
  } finally {
    timeout.mockRestore();
  }
});

it("keeps two scoped accounts' region, credentials and proxy separate", async () => {
  mocks.getProviderConnections.mockResolvedValue([
    connection("qwen-cloud", { id: "global", apiKey: "global-key", providerSpecificData: { region: "global-sg", proxyUrl: "http://global-proxy" } }),
    connection("qwen-cloud", { id: "beijing", apiKey: "beijing-key", providerSpecificData: { region: "china-beijing", proxyUrl: "http://beijing-proxy" } }),
  ]);
  network.mockImplementation(async (url, init) => response({ data: String(url).includes("dashscope") ? [{ id: init.headers.Authorization === "Bearer global-key" ? "global-private" : "beijing-private" }] : [] }));
  for (const account of ["global", "beijing"]) {
    const rows = await buildModelsList([LLM_KIND], "none", { allowedConnectionIds: [account], signal: new AbortController().signal });
    expect(rows.map((row) => row.id)).toContain(`qwc/${account}-private`);
    expect(rows.map((row) => row.id)).not.toContain(`qwc/${account === "global" ? "beijing" : "global"}-private`);
  }
  const calls = network.mock.calls.filter(([url]) => String(url).includes("dashscope"));
  expect(calls.map(([url, init, proxy]) => [url, init.headers.Authorization, proxy.proxyUrl])).toEqual([
    ["https://dashscope-intl.aliyuncs.com/compatible-mode/v1/models", "Bearer global-key", "http://global-proxy"],
    ["https://dashscope.aliyuncs.com/compatible-mode/v1/models", "Bearer beijing-key", "http://beijing-proxy"],
  ]);
});
