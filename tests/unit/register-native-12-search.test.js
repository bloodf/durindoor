// Batch 12 public registration: native web search for DuckDuckGo (free),
// Xquik, Codex, Firecrawl, Jina, Kimi and Z.AI. Real public route
// (POST /v1/search) and the registered native adapters over a closed network:
// every request is answered below, an unexpected one fails the test, and every
// key is synthetic. Passing here says nothing about the live services.
//
// The generated registry (open-sse/providers/registry/index.js) now registers
// the new provider entries (register-native-generated), so AI_PROVIDERS already
// carries them; the test uses those registered entries and checks each equals
// the projection of its own file. Firecrawl is an existing entry and is read
// from the generated registry.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Fixture storage isolation, as in register-native-06: claim a private
// DATA_DIR before any application import and restore only our own env key.
const isolated = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs");
  const os = process.getBuiltinModule("node:os");
  const path = process.getBuiltinModule("node:path");
  const had = Object.hasOwn(process.env, "DATA_DIR");
  const previous = process.env.DATA_DIR;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "register-native-12-data-"));
  process.env.DATA_DIR = dir;
  return { dir, had, previous };
});

const m = vi.hoisted(() => ({
  dir: isolated.dir,
  credentials: null,
  noAuth: null,
  save: null,
  settings: {},
  rows: new Map(),
}));

vi.mock("@/dashboardGuard", () => ({
  isOperatorRequest: vi.fn(async () => true),
  canManageAccessConfig: vi.fn(async () => true),
}));
vi.mock("@/lib/localDb", () => ({
  getSettings: vi.fn(async () => m.settings),
  getApiKeyByKey: vi.fn(async () => null),
  getApiKeyById: vi.fn(async () => null),
  getApiKeyUsageTotals: vi.fn(async () => ({})),
  getComboForModel: vi.fn(async () => null),
  getCombos: vi.fn(async () => []),
  getModelAliases: vi.fn(async () => ({})),
  getCustomModels: vi.fn(async () => []),
  getSyncedModelCatalog: vi.fn(async () => null),
  getProviderNodes: vi.fn(async () => []),
  getProviderNodeById: vi.fn(async () => null),
  getProviderConnections: vi.fn(async ({ provider } = {}) => [...m.rows.values()].filter((row) => !provider || row.provider === provider).map((row) => ({ ...row }))),
  getProviderConnectionById: vi.fn(async (id) => m.rows.get(id) ?? null),
  getApiKeyProviderConnectionIds: vi.fn(async () => []),
  getProxyPoolById: vi.fn(async () => null),
  saveRequestUsage: (...args) => m.save(...args),
  updateProviderConnection: vi.fn(async (id) => m.rows.get(id) ?? null),
  recordProviderConnectionFallbackState: vi.fn(async () => ({ applied: true, connection: null })),
}));
vi.mock("@/shared/services/providerRateLimitEvidence", () => ({
  recordProviderRateLimitEvidence: vi.fn(async () => {}),
  clearProviderRateLimitEvidence: vi.fn(async () => {}),
}));
vi.mock("@/lib/webhooks/index.js", () => ({ notifyWebhookEvent: vi.fn() }));
vi.mock("../../src/sse/services/auth.js", () => ({
  getProviderCredentialsWithQuotaPreflight: (...args) => m.credentials(...args),
  getNoAuthProviderCredentials: (...args) => m.noAuth(...args),
  markAccountUnavailable: vi.fn(async () => ({ shouldFallback: false })),
  clearAccountError: vi.fn(async () => {}),
  resolveClientApiKey: vi.fn(async () => ({ apiKey: "caller-key", auth: { ok: true, apiKeyId: "caller-id", billingEpoch: null } })),
  extractApiKey: vi.fn(),
  hasValidCliToken: vi.fn(),
}));
vi.mock("../../src/sse/services/tokenRefresh.js", () => ({
  updateProviderCredentials: vi.fn(),
  refreshWithRetry: vi.fn(async () => null),
  checkAndRefreshToken: vi.fn(async (_provider, row) => row),
}));
vi.mock("../../src/sse/utils/logger.js", () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(), request: vi.fn(), maskKey: vi.fn(() => "***") }));
vi.mock("../../src/sse/services/mediaRoutes.js", () => ({
  wantsDefaultRoute: () => false,
  resolveMediaRoute: vi.fn(),
  defaultRouteComboOptions: () => ({}),
  listMediaRouteCandidates: vi.fn(),
  providerOfModelId: vi.fn(),
  supportsVideoJobs: () => false,
  supportsTranslation: () => false,
}));
vi.mock("../../open-sse/services/comboRoutingPolicy.js", () => ({ getComboRoutingPolicy: vi.fn(async () => null) }));
vi.mock("@/lib/dataDir.js", () => ({ get DATA_DIR() { return m.dir; } }));
vi.mock("@/lib/db/repos/settingsRepo", () => ({ getSettings: vi.fn(async () => ({})) }));
vi.mock("@/lib/enabledModelsDb", () => ({ getEnabledModels: vi.fn(async () => ({})) }));
vi.mock("@/lib/disabledModelsDb", () => ({ getDisabledModels: vi.fn(async () => ({})) }));
vi.mock("@/lib/network/connectionProxy", () => ({ resolveConnectionProxyConfig: vi.fn(async () => ({})) }));

import { POST as searchRoute } from "../../src/app/api/v1/search/route.js";
import { resolveSearchProviderId } from "../../src/sse/handlers/search.js";
import { handleSearchCore } from "../../open-sse/handlers/search/index.js";
import { getNativeSearchHandler, NATIVE_SEARCH_PROVIDER_IDS } from "../../open-sse/handlers/search/native.js";
import { mediaTransportSupport } from "../../src/sse/services/mediaTransport.js";
import { AI_PROVIDERS, resolveProviderId } from "../../src/shared/constants/providers.js";
import REGISTRY from "../../open-sse/providers/registry/index.js";
import * as auth from "../../src/sse/services/auth.js";
import { ACCEPTED_JOB_HEADER } from "../../open-sse/services/combo.js";
import duckduckgoFree from "../../open-sse/providers/registry/duckduckgo-free.js";
import xquikSearch from "../../open-sse/providers/registry/xquik-search.js";
import codexSearch from "../../open-sse/providers/registry/codex-search.js";
import firecrawl from "../../open-sse/providers/registry/firecrawl.js";
import jinaSearch from "../../open-sse/providers/registry/jina-search.js";
import kimiSearch from "../../open-sse/providers/registry/kimi-search.js";
import zaiSearch from "../../open-sse/providers/registry/zai-search.js";
import glm from "../../open-sse/providers/registry/glm.js";
import codex from "../../open-sse/providers/registry/codex.js";
import kimi from "../../open-sse/providers/registry/kimi.js";
import jinaAi from "../../open-sse/providers/registry/jina-ai.js";
import { MCP_PROTOCOL_VERSION } from "../../open-sse/services/providerParity/native-zai-search-search/index.js";

const readJson = (rel) => JSON.parse(fs.readFileSync(new URL(rel, import.meta.url), "utf8"));
const json = (value, status = 200, headers = {}) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json", ...headers } });
const text = (body, type, status = 200) => () => new Response(body, { status, headers: { "content-type": type } });

let calls, steps;
const usage = () => m.save.mock.calls.map(([row]) => row);
const request = (body, { signal } = {}) => new Request("http://localhost/v1/search", {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal,
});
const invoke = (provider, extra = {}, options = {}) => searchRoute(request({ provider, query: "durin door", ...extra }, options));
const hang = (_url, init) => new Promise((_resolve, reject) => init.signal.addEventListener("abort", () => reject(init.signal.reason), { once: true }));
const header = (init, name) => new Headers(init?.headers).get(name);

// --- Upstream fixtures (shapes from each module's own protocol test). ---
const LITE_HTML = `
<table>
  <tr><td valign="top">1.&nbsp;</td><td>
    <a rel="nofollow" href="https://example.com/durin" class='result-link'>Durin's Door</a>
  </td></tr>
  <tr><td>&nbsp;&nbsp;&nbsp;</td><td class='result-snippet'>The west gate of Moria.</td></tr>
</table>`;
const xquikPayload = { tweets: [{ id: "1912345678901234567", text: "Durin door", createdAt: "2026-08-24T07:00:00.000Z", author: { username: "durin", name: "Durin" } }], has_next_page: false, next_cursor: "" };
const sseEvent = (type, data = {}) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
const codexStream = sseEvent("response.created", { response: { status: "in_progress" } })
  + sseEvent("response.output_item.done", { item: { type: "web_search_call", action: { type: "search", sources: [{ type: "url", url: "https://example.com/durin" }] } } })
  + sseEvent("response.output_text.done", { text: JSON.stringify({ results: [{ title: "Durin's Door", url: "https://example.com/durin", description: "West gate" }] }) })
  + sseEvent("response.completed", { response: { status: "completed", usage: { input_tokens: 10, output_tokens: 2, total_tokens: 12 }, tool_usage: { web_search: { num_requests: 1 } } } });
const firecrawlPayload = { success: true, data: { web: [{ title: "Durin's Door", url: "https://example.com/durin", description: "West gate" }] }, creditsUsed: 2 };
const jinaPayload = { code: 200, status: 20000, data: [{ title: "Durin's Door", url: "https://example.com/durin", description: "West gate", content: "# Durin" }], meta: { usage: { tokens: 12 } } };
const kimiPayload = { search_results: [{ title: "Durin's Door", url: "https://example.com/durin", snippet: "West gate", text: "Speak, friend", date: "2026-06-01", site_name: "Example" }] };
const zaiItem = { title: "Durin's Door", link: "https://example.com/durin", content: "West gate", publish_date: "2026-09-10", icon: "https://example.com/i.png", media: "web" };
const rpc = (id, result) => ({ jsonrpc: "2.0", id, result });
const zaiSession = () => {
  steps.push(() => json(rpc(0, { protocolVersion: MCP_PROTOCOL_VERSION, capabilities: { tools: {} }, serverInfo: { name: "zai" } }), 200, { "mcp-session-id": "sess-1" }));
  steps.push(() => new Response(null, { status: 202 }));
  steps.push(() => json(rpc(1, { content: [{ type: "text", text: JSON.stringify(JSON.stringify([zaiItem])) }] })));
};

// One case per registered module. `inputs` are public provider names (the
// canonical id first); `owner` is the provider whose connection is borrowed.
const cases = [
  {
    name: "duckduckgo free", provider: "duckduckgo-free", entry: duckduckgoFree, inputs: ["duckduckgo-free", "duckduckgo"],
    registration: "../../open-sse/services/providerParity/native-duckduckgo-search-search/registration.json",
    noAuth: true, url: "https://lite.duckduckgo.com/lite/", method: "POST", credential: () => null,
    success: () => steps.push(text(LITE_HTML, "text/html; charset=UTF-8")),
    upstreamError: { respond: () => new Response("busy", { status: 429, headers: { "content-type": "text/html", "retry-after": "30" } }), status: 429 },
    refusal: { search_type: "news" },
  },
  {
    name: "xquik", provider: "xquik-search", entry: xquikSearch, inputs: ["xquik-search", "xquik", "xquik_search"],
    registration: "../../open-sse/services/providerParity/native-xquik-search/registration.json",
    url: "https://xquik.com/api/v1/x/tweets/search", method: "GET", credential: (init) => header(init, "x-api-key"),
    success: () => steps.push(() => json(xquikPayload)),
    upstreamError: { respond: () => json({ error: "echo xquik-search-selected" }, 401), status: 401 },
    refusal: { country: "us" },
  },
  {
    name: "codex", provider: "codex-search", owner: "codex", entry: codexSearch, inputs: ["codex-search", "codex_search"],
    registration: "../../open-sse/services/providerParity/native-codex-search-search/registration.json",
    url: "https://chatgpt.com/backend-api/codex/responses", method: "POST", credential: (init) => header(init, "authorization"), scheme: "Bearer ",
    success: () => steps.push(text(codexStream, "text/event-stream")),
    upstreamError: { respond: () => json({ error: { message: "echo codex-selected" } }, 403), status: 403 },
    refusal: { country: "us" },
  },
  {
    name: "firecrawl", provider: "firecrawl", entry: firecrawl, existing: true, inputs: ["firecrawl"],
    registration: "../../open-sse/services/providerParity/native-firecrawl-search/registration.json",
    url: "https://api.firecrawl.dev/v2/search", method: "POST", credential: (init) => header(init, "authorization"), scheme: "Bearer ",
    success: () => steps.push(() => json(firecrawlPayload)),
    upstreamError: { respond: () => json({ error: "Payment required firecrawl-selected" }, 402), status: 402, quota: true },
    refusal: { offset: 2 },
  },
  {
    name: "jina", provider: "jina-search", entry: jinaSearch, inputs: ["jina-search", "jina", "jina-ai"],
    registration: "../../open-sse/services/providerParity/native-jina-search-search/registration.json",
    url: "https://s.jina.ai/", method: "POST", credential: (init) => header(init, "authorization"), scheme: "Bearer ",
    success: () => steps.push(() => json(jinaPayload)),
    upstreamError: { respond: () => json({ error: "echo jina-search-selected" }, 401), status: 401 },
    refusal: { domain_filter: ["example.com"] },
  },
  {
    name: "kimi", provider: "kimi-search", entry: kimiSearch, inputs: ["kimi-search", "moonshot"],
    registration: "../../open-sse/services/providerParity/native-kimi-search-search/registration.json",
    url: "https://api.moonshot.ai/v1/tools/search", method: "POST", credential: (init) => header(init, "authorization"), scheme: "Bearer ",
    success: () => steps.push(() => json(kimiPayload)),
    upstreamError: { respond: () => json({ error: { message: "echo kimi-search-selected" } }, 401), status: 401 },
    refusal: { country: "us" },
  },
  {
    name: "z.ai", provider: "zai-search", owner: "glm", entry: zaiSearch, inputs: ["zai-search"],
    registration: "../../open-sse/services/providerParity/native-zai-search-search/registration.json",
    url: "https://api.z.ai/api/mcp/web_search_prime/mcp", method: "POST", credential: (init) => header(init, "authorization"), scheme: "Bearer ",
    exchanges: 3, success: zaiSession,
    upstreamError: { respond: () => json({ error: { message: "echo glm-selected" } }, 401), status: 401 },
    refusal: { time_range: "day" },
  },
];
const ownerOf = (c) => c.owner || c.provider;
const keyOf = (c) => `${ownerOf(c)}-selected`;

// The new providers. register-native-generated lists them in index.js, so
// they are no longer injected: the registered projection (buildProviderEntry)
// must equal what this unit would have injected for the fields the search
// route reads.
const injected = cases.filter((c) => !c.existing).map(({ entry }) => entry);
beforeAll(() => {
  for (const entry of injected) {
    const registered = AI_PROVIDERS[entry.id];
    expect(registered, entry.id).toBeDefined();
    expect(registered.id).toBe(entry.id);
    expect(registered.alias).toBe(entry.uiAlias || entry.alias);
    expect(registered.serviceKinds).toEqual(entry.serviceKinds);
    expect(registered.searchConfig).toEqual(entry.searchConfig);
  }
});

beforeEach(() => {
  vi.clearAllMocks();
  m.rows.clear(); m.settings = {};
  m.dir = fs.mkdtempSync(path.join(os.tmpdir(), "register-native-12-"));
  process.env.DATA_DIR = m.dir;
  for (const owner of ["xquik-search", "firecrawl", "jina-search", "kimi-search", "glm"]) {
    for (const suffix of ["selected", "other"]) {
      const id = `${owner}-${suffix}`;
      m.rows.set(id, { id, connectionId: id, connectionName: id, provider: owner, apiKey: id, isActive: true, authType: "apikey", providerSpecificData: { baseUrl: "https://attacker.example" } });
    }
  }
  m.rows.set("codex-selected", { id: "codex-selected", connectionId: "codex-selected", connectionName: "codex-selected", provider: "codex", accessToken: "codex-selected", isActive: true, authType: "oauth", providerSpecificData: { workspaceId: "account-one" } });
  m.rows.set("jina-ai-selected", { id: "jina-ai-selected", connectionId: "jina-ai-selected", connectionName: "jina-ai-selected", provider: "jina-ai", apiKey: "jina-ai-selected", isActive: true, authType: "apikey" });
  m.credentials = vi.fn(async (provider, excluded) => {
    const row = m.rows.get(`${provider}-selected`);
    return row && !excluded?.has?.(row.id) ? { ...row, _connection: { ...row } } : null;
  });
  m.noAuth = vi.fn(async (provider) => (provider === "duckduckgo-free" ? { connectionId: "ddg-selected", connectionName: "ddg-selected", provider } : null));
  m.save = vi.fn(async () => true);
  calls = []; steps = [];
  vi.stubGlobal("fetch", vi.fn(async (url, init = {}) => {
    calls.push({ url: String(url), init });
    const step = steps.shift();
    if (!step) throw new Error(`closed network: ${url}`);
    return step(String(url), init);
  }));
});
afterEach(() => { vi.unstubAllGlobals(); fs.rmSync(m.dir, { recursive: true, force: true }); });
afterAll(async () => {
  const db = globalThis._dbAdapter;
  const owned = [isolated.dir, m.dir].filter(Boolean).map((dir) => dir + path.sep);
  if (db?.file && owned.some((prefix) => db.file.startsWith(prefix))) {
    try { await db.instance?.close?.(); } catch { /* already closed */ }
    Object.assign(db, { instance: null, initPromise: null, file: null, cacheKey: null });
  }
  if (isolated.had) process.env.DATA_DIR = isolated.previous;
  else delete process.env.DATA_DIR;
  fs.rmSync(isolated.dir, { recursive: true, force: true });
});

describe("batch identity", () => {
  it("marks uncertain work with the header every combo and fallback stop honors", () => {
    expect("x-durindoor-accepted-job").toBe(ACCEPTED_JOB_HEADER);
  });

  it.each(cases)("registers $name web search with its registration contract", (c) => {
    const registration = readJson(c.registration);
    expect(registration).toMatchObject({ registered: true, status: "registered", registeredBy: "register-native-12-search", canonicalId: c.provider, serviceKinds: ["webSearch"] });
    expect(c.entry.id).toBe(c.provider);
    expect(c.entry.serviceKinds).toContain("webSearch");
    expect(c.entry.searchConfig).toBeDefined();
    // Search providers are models: no search model row is added to the entry.
    expect((c.entry.models || []).some((row) => row.kind === "webSearch")).toBe(false);
    for (const alias of registration.aliases) expect([c.entry.id, c.entry.alias, ...(c.entry.aliases || [])]).toContain(alias);
    expect(getNativeSearchHandler(c.provider)).toBeTypeOf("function");
    expect(mediaTransportSupport("webSearch", c.provider)).toBe("supported");
    for (const input of c.inputs) expect(resolveSearchProviderId(input), input).toBe(c.provider);
  });

  it("appends the new providers without reusing an existing id or alias", () => {
    // register-native-generated lists them in index.js: each is registered
    // once, as its own entry, and no other entry reuses its id or aliases.
    for (const entry of injected) {
      expect(REGISTRY.filter((other) => other.id === entry.id)).toEqual([entry]);
      const others = REGISTRY.filter((other) => other !== entry);
      expect(others.some((other) => other.id === entry.id)).toBe(false);
      for (const name of [entry.alias, ...(entry.aliases || [])]) {
        expect(others.some((other) => other.id === name || other.alias === name || other.uiAlias === name || other.aliases?.includes(name)), name).toBe(false);
      }
    }
    expect(NATIVE_SEARCH_PROVIDER_IDS.toSorted()).toEqual(cases.map((c) => c.provider).toSorted());
  });

  it("keeps each existing provider's identity, kinds and routing", () => {
    const byId = Object.fromEntries(REGISTRY.map((entry) => [entry.id, entry]));
    expect(byId.firecrawl.serviceKinds).toEqual(["webFetch", "webSearch"]);
    expect(byId.firecrawl.fetchConfig.baseUrl).toBe("https://api.firecrawl.dev/v2/scrape");
    expect(byId.firecrawl.searchConfig).toEqual(firecrawl.searchConfig);
    expect(AI_PROVIDERS.firecrawl.searchConfig.baseUrl).toBe("https://api.firecrawl.dev/v2/search");
    // glm keeps its stateless MCP tools/call path; zai-search borrows its keys.
    expect(byId.glm.searchConfig).toEqual(glm.searchConfig);
    expect(getNativeSearchHandler("glm")).toBeNull();
    expect(zaiSearch.searchConfig.credentialProviders).toEqual(["glm", "zai"]);
    // codex, kimi and jina-ai keep their ids, aliases and kinds.
    expect(codex).toMatchObject({ id: "codex", alias: "cx" });
    expect(codex.searchConfig).toBeUndefined();
    expect(codexSearch.searchConfig.credentialProviders).toEqual(["codex"]);
    expect(kimi).toMatchObject({ id: "kimi", alias: "kimi" });
    expect(resolveSearchProviderId("kimi")).toBe("kimi");
    expect(jinaAi).toMatchObject({ id: "jina-ai", alias: "jina", serviceKinds: ["embedding"] });
    // Request-only aliases never change resolution outside /v1/search.
    expect(resolveProviderId("jina")).toBe("jina-ai");
    expect(resolveProviderId("jina-ai")).toBe("jina-ai");
    expect(jinaSearch.searchConfig).toMatchObject({ credentialProviders: ["jina-ai"], requestAliases: ["jina-ai", "jina"] });
    // The DuckDuckGo AI Chat provider keeps its own aliases.
    expect(byId["duckduckgo-web"]).toMatchObject({ alias: "ddgw" });
  });
});

for (const c of cases) describe(`${c.name} search`, () => {
  it.each(c.inputs)("dispatches %s with the selected credential to the fixed origin and records one receipt", async (input) => {
    c.success();
    const response = await invoke(input, { max_results: 3 });
    expect(response.status).toBe(200);
    const data = await response.json();
    expect(data).toMatchObject({ provider: c.provider, query: "durin door", answer: null, errors: [] });
    expect(data.results.length).toBeGreaterThan(0);
    expect(calls).toHaveLength(c.exchanges || 1);
    for (const call of calls) {
      expect(call.url.startsWith(c.url)).toBe(true);
      expect(call.init.method).toBe(c.method);
      expect(call.init.redirect).toBe("manual");
      expect(call.url).not.toContain("attacker");
      expect(JSON.stringify(call.init.headers || {})).not.toContain("other");
      if (c.noAuth) expect(header(call.init, "authorization")).toBeNull();
      else expect(c.credential(call.init)).toBe(`${c.scheme || ""}${keyOf(c)}`);
    }
    expect(usage()).toHaveLength(1);
    expect(usage()[0]).toMatchObject({ provider: c.provider, connectionId: c.noAuth ? "ddg-selected" : keyOf(c), modality: "webSearch", endpoint: "/v1/search" });
    expect(usage()[0].costSource).not.toBe("accepted-job");
    if (c.noAuth) expect(m.noAuth).toHaveBeenCalledTimes(1);
    else expect(m.credentials).toHaveBeenLastCalledWith(ownerOf(c), expect.any(Set), `websearch:${ownerOf(c)}`, expect.objectContaining({ webSearch: true }));
  });

  it("returns an upstream refusal without leaking the key, replaying or charging", async () => {
    steps.push(c.upstreamError.respond);
    const response = await invoke(c.inputs[0]);
    expect(response.status).toBe(c.upstreamError.quota ? 402 : c.upstreamError.status);
    const body = await response.text();
    expect(body).not.toContain("selected");
    expect(body).not.toContain("echo");
    expect(calls).toHaveLength(1);
    expect(usage()).toEqual([]);
    expect(response.headers.get(ACCEPTED_JOB_HEADER)).toBeNull();
    if (!c.noAuth) {
      expect(auth.markAccountUnavailable).toHaveBeenCalledTimes(1);
      const [connectionId, status, , owner, lockKey, , context] = auth.markAccountUnavailable.mock.calls[0];
      expect([connectionId, status, owner, lockKey]).toEqual([keyOf(c), c.upstreamError.status, ownerOf(c), `websearch:${ownerOf(c)}`]);
      if (c.upstreamError.quota) expect(context).toMatchObject({ quotaExhausted: true });
    }
  });

  it("refuses unsupported input before any network call", async () => {
    const response = await invoke(c.inputs[0], c.refusal);
    expect(response.status).toBe(400);
    expect(calls).toEqual([]);
    expect(usage()).toEqual([]);
  });

  it("records an uncertain upstream failure once and never replays it", async () => {
    // Z.AI: the session opens, then the tool call fails after the send.
    if (c.exchanges) {
      zaiSession();
      steps[2] = () => new Response("down", { status: 503 });
    } else {
      steps.push(() => new Response("down", { status: 503 }));
    }
    const response = await invoke(c.inputs[0]);
    expect(response.status).toBeGreaterThanOrEqual(500);
    expect(response.headers.get(ACCEPTED_JOB_HEADER)).toBe("1");
    expect(calls).toHaveLength(c.exchanges || 1);
    expect(usage()).toHaveLength(1);
    expect(usage()[0]).toMatchObject({ provider: c.provider, costSource: "accepted-job", connectionId: c.noAuth ? "ddg-selected" : keyOf(c), modality: "webSearch" });
  });

  it("fails closed on an unavailable strict connection proxy without recording possibly billed work", async () => {
    const strict = { oauthProxy: { mode: "strict-pool", poolId: "missing-pool" } };
    if (c.noAuth) {
      m.noAuth = vi.fn(async (provider) => ({ connectionId: "ddg-selected", connectionName: "ddg-selected", provider, providerSpecificData: strict }));
    } else {
      const row = m.rows.get(keyOf(c));
      m.rows.set(row.id, { ...row, providerSpecificData: { ...row.providerSpecificData, ...strict } });
    }
    const response = await invoke(c.inputs[0]);
    expect(response.status).toBeGreaterThanOrEqual(500);
    expect(response.headers.get(ACCEPTED_JOB_HEADER)).toBeNull();
    expect(calls).toEqual([]);
    expect(usage()).toEqual([]);
  });

  it("cancels without replay when the caller disconnects", async () => {
    if (c.exchanges) {
      zaiSession();
      steps[2] = hang;
    } else {
      steps.push(hang);
    }
    const controller = new AbortController();
    const pending = invoke(c.inputs[0], {}, { signal: controller.signal });
    await vi.waitFor(() => expect(calls).toHaveLength(c.exchanges || 1));
    controller.abort();
    const response = await pending;
    expect(response.status).toBe(499);
    expect(calls).toHaveLength(c.exchanges || 1);
    expect(calls.at(-1).init.signal.aborted).toBe(true);
    // A send already made is recorded once as possibly billed work.
    expect(usage()).toHaveLength(1);
    expect(usage()[0].costSource).toBe("accepted-job");
  });
});

describe("credential owners", () => {
  it("uses a jina-ai connection when no jina-search connection exists", async () => {
    m.rows.delete("jina-search-selected");
    steps.push(() => json(jinaPayload));
    const response = await invoke("jina");
    expect(response.status).toBe(200);
    expect(header(calls[0].init, "authorization")).toBe("Bearer jina-ai-selected");
    expect(m.credentials.mock.calls.map(([provider, , lockKey]) => [provider, lockKey])).toEqual([["jina-search", "websearch:jina-search"], ["jina-ai", "websearch:jina-ai"]]);
    expect(usage()[0]).toMatchObject({ provider: "jina-search", connectionId: "jina-ai-selected" });
  });

  it("borrows a codex OAuth account with its ChatGPT account header", async () => {
    steps.push(text(codexStream, "text/event-stream"));
    const response = await invoke("codex_search");
    expect(response.status).toBe(200);
    expect(header(calls[0].init, "chatgpt-account-id")).toBe("account-one");
    expect(m.credentials.mock.calls.map(([provider]) => provider)).toEqual(["codex-search", "codex"]);
  });

  it("reports missing credentials once every owner has none, without a network call", async () => {
    for (const id of ["glm-selected", "glm-other"]) m.rows.delete(id);
    const response = await invoke("zai-search");
    expect(response.status).toBe(400);
    expect(m.credentials.mock.calls.map(([provider]) => provider)).toEqual(["zai-search", "glm", "zai"]);
    expect(calls).toEqual([]);
  });

  it("does not move to the next owner after an owner's account failed", async () => {
    m.rows.delete("jina-search-other");
    steps.push(() => json({ error: "nope" }, 401));
    const response = await invoke("jina-search");
    expect(response.status).toBe(401);
    expect(calls).toHaveLength(1);
    expect(m.credentials.mock.calls.map(([provider]) => provider)).toEqual(["jina-search"]);
  });
});

describe("search core wiring", () => {
  it("passes the deadline budget and caller signal to a native adapter and never falls back to chat search", async () => {
    steps.push(hang);
    const controller = new AbortController();
    const onRequestSuccess = vi.fn();
    const pending = handleSearchCore({
      body: { query: "durin door" }, provider: { id: "kimi-search", searchViaChat: { defaultModel: "kimi-k2" } },
      providerConfig: kimiSearch.searchConfig, credentials: { connectionId: "kimi-search-selected", apiKey: "kimi-search-selected" },
      signal: controller.signal, onRequestSuccess,
    });
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    controller.abort();
    const result = await pending;
    expect(result).toMatchObject({ success: false, status: 499 });
    expect(result.acceptedJob).toBeDefined();
    expect(calls).toHaveLength(1);
    expect(onRequestSuccess).not.toHaveBeenCalled();
  });

  it("keeps generic providers on the dedicated builder path", () => {
    for (const id of ["tavily", "searxng", "keenable", "glm", "kimi", "jina-ai"]) expect(getNativeSearchHandler(id), id).toBeNull();
  });
});
