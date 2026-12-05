// All-modality weighted combo dispatch test (#748) — proves the per-member
// weights persisted on the combo row reach every combo-enabled handler seam
// (chat, image, tts, fetch, search) through the shared handleComboChat
// pipeline, AND that the dispatch loop falls back to the next member when the
// weighted first choice returns a retryable error.
//
// Uses real modality-capable providers (no fake `p/heavy` ids). Mocks the
// persisted combo/auth snapshots and network boundary while the real handler,
// model resolver, executor, and shared handleComboChat dispatch loop run.
// Existing direct getWeightedModels tests cover the pure helper; this file
// proves weights reach real modality dispatch and retryable fallback.
//
// Persistence contract (checkpoint 33fedb): this HTTP fixture is
// database-free and must stay that way. The dispatch path reaches the
// application database through exactly two seams — the model-visibility kv
// read (hiddenModelLookup) and the billing-epoch stamp captured before
// dispatch (requestCorrelation) — and both are stubbed below with the values
// a freshly migrated database returns. On top of that the fixture runs
// against a disposable DATA_DIR of its own, so a seam that is added later
// cannot mutate or lock the database another worker shares. Both halves are
// asserted in "fixture database isolation" below: no adapter is opened, no
// database file is created, and any database path the fixture resolves stays
// inside its own directory.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { __setOriginalFetchForTesting } from "../../open-sse/utils/proxyFetch.js";

const mocks = vi.hoisted(() => {
  // The settings a freshly migrated database holds: no `enableProxyTimeline`,
  // no `enableSessionCapture`, so neither optional persistence path is on.
  const settings = { requireApiKey: false, comboStrategy: "weighted" };
  return {
    enforceApiKeyModelPolicy: vi.fn(async () => null),
    getApiKeyByKey: vi.fn(async () => null),
    getCombos: vi.fn(async () => []),
    getComboByName: vi.fn(async () => null),
    getComboForModel: vi.fn(async () => null),
    getCustomModels: vi.fn(async () => []),
    getDisabledModels: vi.fn(async () => ({})),
    getModelAliases: vi.fn(async () => ({})),
    getProviderNodes: vi.fn(async () => []),
    getProviderConnections: vi.fn(async () => []),
    getApiKeyUsageLimitStatus: vi.fn(async () => ({ allowed: true, remaining: null })),
    getQuotaReservationPressure: vi.fn(async () => 0),
    getSettings: vi.fn(async () => settings),
    // The synchronous twin of getSettings. The proxy-timeline repo reads it
    // on the dispatch path to decide whether it may persist a trace; without
    // it the read throws inside the repo and every request logs a spurious
    // "settings lookup failed" error.
    getSettingsSync: vi.fn(() => settings),
    filterDisabledComboModels: async (models) => models,
    getAutoComboCatalog: vi.fn(async () => ({})),
    recordApiKeyUsageForResponse: vi.fn(async (_apiKey, response) => response),
    // Mirrors unrestricted no-auth selection after the canonical helper strips
    // its synthetic `noauth` connection metadata.
    getNoAuthProviderCredentials: vi.fn(async () => ({})),
    getProviderCredentialsWithQuotaPreflight: vi.fn(async () => ({
      apiKey: "test-key",
      connectionId: "test-connection",
      connectionName: "test-connection",
      _connection: { id: "test-connection" },
    })),
  };
});

vi.mock("@/lib/localDb", () => ({
  getApiKeyByKey: mocks.getApiKeyByKey,
  getCombos: mocks.getCombos,
  getComboByName: mocks.getComboByName,
  getComboForModel: mocks.getComboForModel,
  getCustomModels: mocks.getCustomModels,
  getDisabledModels: mocks.getDisabledModels,
  getModelAliases: mocks.getModelAliases,
  getProviderNodes: mocks.getProviderNodes,
  getProviderConnections: mocks.getProviderConnections,
  getApiKeyUsageLimitStatus: mocks.getApiKeyUsageLimitStatus,
  getQuotaReservationPressure: mocks.getQuotaReservationPressure,
  getSettings: mocks.getSettings,
}));
vi.mock("@/lib/usageDb", () => ({
  appendRequestLog: vi.fn(async () => {}),
  finishActiveSession: vi.fn(),
  recordTokenSaverEvent: vi.fn(async () => {}),
  saveRequestDetail: vi.fn(async () => {}),
  saveRequestUsage: vi.fn(async () => {}),
  trackPendingRequest: vi.fn(),
}));
vi.mock("@/lib/db/repos/settingsRepo", () => ({
  getSettings: mocks.getSettings,
  getSettingsSync: mocks.getSettingsSync,
}));
vi.mock("@/lib/disabledModelsDb", () => ({ getDisabledModels: mocks.getDisabledModels }));
vi.mock("@/shared/services/providerRateLimitEvidence", async (importOriginal) => ({
  ...(await importOriginal()),
  recordProviderRateLimitEvidence: vi.fn(),
  clearProviderRateLimitEvidence: vi.fn(),
}));
vi.mock("../../src/sse/services/auth.js", () => ({
  clearAccountError: vi.fn(),
  getNoAuthProviderCredentials: mocks.getNoAuthProviderCredentials,
  getProviderCredentialsWithQuotaPreflight: mocks.getProviderCredentialsWithQuotaPreflight,
  markAccountUnavailable: vi.fn(async () => ({ shouldFallback: false })),
  projectProviderCredentials: vi.fn((connection) => connection),
  resolveClientApiKey: vi.fn(async () => ({ apiKey: null, auth: { ok: true } })),
  providerAllowsPublicNoAuthFallback: vi.fn(() => true),
  isProviderConnectionModelLocked: vi.fn(() => false),
}));
vi.mock("../../src/sse/services/apiKeyPolicy.js", () => ({
  enforceApiKeyModelPolicy: mocks.enforceApiKeyModelPolicy,
  recordApiKeyUsageForResponse: mocks.recordApiKeyUsageForResponse,
}));
// The app token-refresh adapter keeps its real public surface. The chat
// runtime binding (src/sse/services/chatCoreRuntime.js) reads `refreshRuntime`
// at module scope, so a two-export stub broke collection with
// `No "refreshRuntime" export is defined on the ... mock` and this whole file
// never ran a case. The partial mock below preserves every real export
// (TOKEN_EXPIRY_BUFFER_MS, refreshRuntime, runtimeOptions, ...) and stubs only
// the two entrypoints this suite must not execute: the proactive refresh,
// which would reach the provider token endpoint, and the durable credential
// write, which would touch localDb. The real adapter is import-side-effect
// free — its app callbacks load lazily on first use — so loading it here
// performs no credential or network access, and the app-owned Codex claim,
// xAI exchange and Antigravity lease callbacks stay bound and offline.
vi.mock("../../src/sse/services/tokenRefresh.js", async (importOriginal) => ({
  ...(await importOriginal()),
  checkAndRefreshToken: vi.fn(async (_provider, credentials) => credentials),
  updateProviderCredentials: vi.fn(),
}));
vi.mock("../../src/sse/utils/logger.js", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    debug: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    request: vi.fn(),
    warn: vi.fn(),
  };
});
vi.mock("../../src/sse/utils/requestCorrelation.js", async (importOriginal) => ({
  ...(await importOriginal()),
  withRequestCorrelation: (fn) => async (request) => fn(request),
  getRequestId: () => "test-req",
  // The billing epoch is stamped from the application database before every
  // dispatch. A freshly migrated database has no epoch row yet, so the stamp
  // resolves to null. Stubbing it here keeps this HTTP fixture from opening a
  // database file while preserving the real stamp contract.
  captureRequestBillingEpoch: vi.fn(async () => null),
}));
// The key/value store is the one persistence boundary the dispatch path still
// reads directly: the model-visibility snapshot asks it for the
// "modelVisibility" scope, and the thought-signature store asks it for the
// signature scope. Both scopes are empty in a freshly migrated database, so
// the store is replaced with an empty in-memory one — every reader keeps its
// real code path and observes exactly what a fresh database would return.
vi.mock("../../src/lib/db/helpers/kvStore.js", async (importOriginal) => ({
  ...(await importOriginal()),
  makeKv: vi.fn(() => {
    const rows = new Map();
    return {
      async get(key, fallback = null) {
        return rows.has(key) ? rows.get(key) : fallback;
      },
      async getAll() {
        return Object.fromEntries(rows);
      },
      async set(key, value) {
        rows.set(key, value);
      },
      async update(key, mergeFn) {
        const out = mergeFn(rows.has(key) ? rows.get(key) : null);
        if (out !== undefined) rows.set(key, out);
        return out;
      },
      async setMany(values) {
        for (const [key, value] of Object.entries(values)) rows.set(key, value);
      },
      async remove(key) {
        rows.delete(key);
      },
      async clear() {
        rows.clear();
      },
    };
  }),
}));

// Disposable data directory for this fixture, installed before the handler
// graph is imported so every module resolves its database paths against it.
// The worker data directory the other test files share stays untouched: the
// fixture reads no persisted state (see the persistence contract above), and
// anything it would open lands here instead.
const originalDataDir = process.env.DATA_DIR;
const fixtureDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "durindoor-combo-weighted-"));
process.env.DATA_DIR = fixtureDataDir;
// Drop any adapter state so the re-imported driver opens nothing that an
// earlier module already resolved against another data directory.
delete global._dbAdapter;
delete global._proxyTimelineAdapter;
vi.resetModules();
const { handleChat } = await import("../../src/sse/handlers/chat.js");

let fixtureCleaned = false;
/** Remove the disposable directory and restore the shared data directory. */
function cleanupFixture() {
  if (fixtureCleaned) return;
  fixtureCleaned = true;
  // Nothing was opened, so nothing has to be closed — but a seam that opened an
  // adapter must not hold a file handle on the disposable directory.
  try { global._dbAdapter?.instance?.close?.(); } catch {}
  try { global._proxyTimelineAdapter?.instance?.close?.(); } catch {}
  delete global._dbAdapter;
  delete global._proxyTimelineAdapter;
  if (originalDataDir === undefined) delete process.env.DATA_DIR;
  else process.env.DATA_DIR = originalDataDir;
  fs.rmSync(fixtureDataDir, { recursive: true, force: true });
}
// The directory is created while the module is collected, so a run that only
// collects the file (`vitest list`) never reaches afterAll. The exit hook
// removes it there as well.
process.once("exit", cleanupFixture);


const originalFetch = globalThis.fetch;
let restoreProxyFetch = () => {};

// Each modality-specific combo has a real `provider/model` shape so the
// production getModelInfo/getComboModels resolves genuine model strings and
// the dispatch loop forwards them through handleComboChat. Members differ in
// weight; tests assert (a) the heavy-weight member dispatches first, and
// (b) the loop falls back to the second member on a retryable first-pass
// failure.

const CHAT_HEAVY = "duckduckgo-web/gpt-5-mini";
const CHAT_LIGHT = "duckduckgo-web/llama-4-scout";
const CHAT_COMBO = {
  id: "chat-combo",
  name: "weighted-chat",
  kind: null,
  models: [CHAT_HEAVY, CHAT_LIGHT],
  members: [{ id: CHAT_HEAVY, weight: 1000 }, { id: CHAT_LIGHT, weight: 1 }],
  invariant: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

// sdwebui (heavy) and comfyui (light) are two DISTINCT noAuth image providers
// with different base URLs (localhost:7860 vs localhost:8188), so dispatch
// order and fallback are both distinguishable at the network layer.
const IMAGE_HEAVY = "sdwebui/stable-diffusion-v1-5";
const IMAGE_LIGHT = "comfyui/sdxl";
const IMAGE_COMBO = {
  id: "image-combo",
  name: "weighted-image",
  kind: null,
  models: [IMAGE_HEAVY, IMAGE_LIGHT],
  members: [{ id: IMAGE_HEAVY, weight: 1000 }, { id: IMAGE_LIGHT, weight: 1 }],
  invariant: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

const TTS_HEAVY = "edge-tts/en-US-AriaNeural";
const TTS_LIGHT = "edge-tts/en-US-GuyNeural";
const TTS_COMBO = {
  id: "tts-combo",
  name: "weighted-tts",
  kind: null,
  models: [TTS_HEAVY, TTS_LIGHT],
  members: [{ id: TTS_HEAVY, weight: 1000 }, { id: TTS_LIGHT, weight: 1 }],
  invariant: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

const FETCH_HEAVY = "firecrawl_custom";
const FETCH_LIGHT = "jina-reader";
const FETCH_COMBO = {
  id: "fetch-combo",
  name: "weighted-fetch",
  kind: null,
  models: [FETCH_HEAVY, FETCH_LIGHT],
  members: [{ id: FETCH_HEAVY, weight: 1000 }, { id: FETCH_LIGHT, weight: 1 }],
  invariant: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

const SEARCH_HEAVY = "searxng";
const SEARCH_LIGHT = "linkup";
const SEARCH_COMBO = {
  id: "search-combo",
  name: "weighted-search",
  kind: null,
  models: [SEARCH_HEAVY, SEARCH_LIGHT],
  members: [{ id: SEARCH_HEAVY, weight: 1000 }, { id: SEARCH_LIGHT, weight: 1 }],
  invariant: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

function safeJson(s) { try { return JSON.parse(s); } catch { return null; } }

/** Every SQLite database file (main, WAL, timeline) below a directory. */
function sqliteFilesUnder(root) {
  const found = [];
  const walk = (dir) => {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.sqlite($|-)/.test(entry.name)) found.push(full);
    }
  };
  walk(root);
  return found;
}

// Builds a fetch mock that recognizes every upstream URL used by the five
// modality combos above, and can be told to fail the heavy or light member's
// first attempt with a retryable status so combo fallback is exercised.
function makeFetch({ failureOnHeavy = false, failureOnLight = false } = {}) {
  let sdCalls = 0;
  return vi.fn(async (url, init) => {
    const u = String(url);

    // Edge TTS: token bootstrap (Bing translator HTML) then speech synth.
    if (u.startsWith("https://www.bing.com/translator")) {
      return new Response(
        `var params_AbusePreventionHelper = [ "K1", "T1", 63840000000 ];`,
        { status: 200, headers: { "content-type": "text/html" } }
      );
    }
    if (u.startsWith("https://www.bing.com/tfettts")) {
      const body = init?.body && typeof init.body === "string" ? init.body : "";
      const isAria = body.includes("AriaNeural");
      if (isAria && failureOnHeavy) return new Response("err", { status: 503 });
      if (!isAria && failureOnLight) return new Response("err", { status: 503 });
      const audio = Buffer.alloc(2048, 0x42); // >=1024 bytes, passes edge adapter's empty-audio guard
      return new Response(audio, { status: 200, headers: { "content-type": "audio/mpeg" } });
    }

    // DuckDuckGo chat executor: status probe then chat completion.
    if (u.startsWith("https://duckduckgo.com/duckchat/v1/status")) {
      return new Response("", { status: 200, headers: { "x-vqd-4": "test-vqd" } });
    }
    if (u.startsWith("https://duckduckgo.com/duckchat/v1/chat")) {
      const body = init?.body && typeof init.body === "string" ? safeJson(init.body) : null;
      const model = body?.model;
      const isHeavy = model === "gpt-5-mini";
      if (isHeavy && failureOnHeavy) return new Response("err", { status: 502 });
      if (!isHeavy && failureOnLight) return new Response("err", { status: 502 });
      return new Response(
        `data: ${JSON.stringify({ message: "ok from " + model, model })}\n\ndata: [DONE]\n\n`,
        { status: 200, headers: { "content-type": "text/event-stream" } }
      );
    }

    // SD WebUI (heavy image member) — always localhost:7860 regardless of model.
    if (u.includes("localhost:7860")) {
      sdCalls += 1;
      if (failureOnHeavy) return new Response("err", { status: 502 });
      return new Response(JSON.stringify({ images: ["/9j/AAAA"] }), { status: 200, headers: { "content-type": "application/json" } });
    }
    // ComfyUI (light image fallback member) — localhost:8188.
    if (u.includes("localhost:8188")) {
      if (failureOnLight) return new Response("err", { status: 502 });
      return new Response(JSON.stringify({ created: 1, data: [{ b64_json: "/9j/AAAA" }] }), { status: 200, headers: { "content-type": "application/json" } });
    }

    // Firecrawl (heavy fetch member) — POSTs to /v2/scrape for firecrawl_custom.
    if (u.includes("/v2/scrape")) {
      if (failureOnHeavy) return new Response("err", { status: 502 });
      return new Response(
        JSON.stringify({ success: true, data: { markdown: "ok", metadata: { title: "ok" } } }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }
    // Jina Reader (light fetch fallback member) — GETs https://r.jina.ai/<url>.
    if (u.includes("r.jina.ai")) {
      if (failureOnLight) return new Response("err", { status: 502 });
      return new Response("# ok\n\nok", {
        status: 200,
        headers: { "content-type": "text/markdown" },
      });
    }

    // SearXNG (heavy search member) — GET <base>/search?q=...&format=json.
    if (u.includes("/search?") && !u.includes("api.linkup")) {
      if (failureOnHeavy) return new Response("err", { status: 502 });
      return new Response(
        JSON.stringify({ results: [{ title: "ok", url: "https://example.com", content: "ok" }] }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }
    // Linkup (light search fallback member) — POSTs to api.linkup.so.
    if (u.includes("api.linkup")) {
      if (failureOnLight) return new Response("err", { status: 502 });
      return new Response(
        JSON.stringify({ results: [{ title: "ok", url: "https://example.com", content: "ok" }] }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }

    return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "content-type": "application/json" } });
  });
}

function setCombo(combo) {
  mocks.getComboByName.mockImplementation(async (name) => (name === combo.name ? combo : null));
  mocks.getComboForModel.mockImplementation(async (name) => (name === combo.name ? combo : null));
  mocks.getCombos.mockResolvedValue([combo]);
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getProviderCredentialsWithQuotaPreflight.mockResolvedValue({
    apiKey: "test-key",
    connectionId: "test-connection",
    connectionName: "test-connection",
    _connection: { id: "test-connection" },
  });
  // Force the highest weight to win: Math.pow(0.999, 1/1000) > Math.pow(0.001, 1).
  vi.spyOn(Math, "random").mockReturnValue(0.999);
});

afterEach(() => {
  restoreProxyFetch();
  restoreProxyFetch = () => {};
  globalThis.fetch = originalFetch;
  vi.restoreAllMocks();
});

afterAll(() => {
  cleanupFixture();
});

describe("weighted combo dispatch: heavy member chosen first", () => {
  it("chat route dispatches the heavy-weight model first", async () => {
    setCombo(CHAT_COMBO);
    const upstreamFetch = makeFetch();
    globalThis.fetch = upstreamFetch;
    restoreProxyFetch = __setOriginalFetchForTesting(upstreamFetch);
    const req = new Request("http://localhost/v1/chat/completions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model: "weighted-chat", messages: [{ role: "user", content: "hi" }] }),
    });
    const res = await handleChat(req);
    expect(res.status, await res.clone().text()).toBe(200);
    const chatCall = upstreamFetch.mock.calls.find(([url]) => String(url).startsWith("https://duckduckgo.com/duckchat/v1/chat"));
    expect(chatCall).toBeDefined();
    expect(safeJson(chatCall[1].body)?.model).toBe("gpt-5-mini");
  });

  it("image generation route dispatches the heavy-weight provider (sdwebui) first", async () => {
    setCombo(IMAGE_COMBO);
    globalThis.fetch = makeFetch();
    const { handleImageGeneration } = await import("../../src/sse/handlers/imageGeneration.js");
    const req = new Request("http://localhost/v1/images/generations", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model: "weighted-image", prompt: "a cat" }),
    });
    const res = await handleImageGeneration(req);
    expect(res.status, await res.clone().text()).toBe(200);
    const sdwebui = globalThis.fetch.mock.calls.find(([url]) => String(url).includes("localhost:7860"));
    const comfyui = globalThis.fetch.mock.calls.find(([url]) => String(url).includes("localhost:8188"));
    expect(sdwebui).toBeDefined();
    expect(comfyui).toBeUndefined(); // heavy succeeded — no fallback needed
  });

  it("tts route dispatches the heavy-weight voice first", async () => {
    setCombo(TTS_COMBO);
    globalThis.fetch = makeFetch();
    const { handleTts } = await import("../../src/sse/handlers/tts.js");
    const req = new Request("http://localhost/v1/audio/speech?response_format=mp3", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model: "weighted-tts", input: "hi" }),
    });
    const res = await handleTts(req);
    expect(res.status, await res.clone().text()).toBe(200);
    const synth = globalThis.fetch.mock.calls.find(([url]) => String(url).includes("tfettts"));
    expect(synth).toBeDefined();
    expect(String(synth[1].body)).toContain("AriaNeural");
  });

  it("web fetch route dispatches the heavy-weight provider (firecrawl_custom) first", async () => {
    setCombo(FETCH_COMBO);
    const upstreamFetch = makeFetch();
    globalThis.fetch = upstreamFetch;
    restoreProxyFetch = __setOriginalFetchForTesting(upstreamFetch);
    const { handleFetch } = await import("../../src/sse/handlers/fetch.js");
    const req = new Request("http://localhost/v1/web/fetch", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ provider: "weighted-fetch", url: "https://example.com" }),
    });
    const res = await handleFetch(req);
    expect(res.status, await res.clone().text()).toBe(200);
    await expect(res.clone().json()).resolves.toMatchObject({
      provider: "firecrawl_custom",
      content: { format: "markdown", text: "ok", length: 2 },
    });
    const firecrawl = upstreamFetch.mock.calls.find(([url]) => String(url).includes("/v2/scrape"));
    expect(firecrawl).toBeDefined();
  });

  it("web search route dispatches the heavy-weight provider (searxng) first", async () => {
    setCombo(SEARCH_COMBO);
    globalThis.fetch = makeFetch();
    const { handleSearch } = await import("../../src/sse/handlers/search.js");
    const req = new Request("http://localhost/v1/web/search", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ provider: "weighted-search", query: "durindoor" }),
    });
    const res = await handleSearch(req);
    expect(res.status, await res.clone().text()).toBe(200);
    const searxng = globalThis.fetch.mock.calls.find(([url]) => /\/search\?/.test(String(url)) && !String(url).includes("api.linkup"));
    expect(searxng).toBeDefined();
  });
});

describe("weighted combo dispatch: falls back to the next member on a retryable first-pass failure", () => {
  it("chat route falls back to the light model when the heavy choice 502s", async () => {
    setCombo(CHAT_COMBO);
    const upstreamFetch = makeFetch({ failureOnHeavy: true });
    globalThis.fetch = upstreamFetch;
    restoreProxyFetch = __setOriginalFetchForTesting(upstreamFetch);
    const req = new Request("http://localhost/v1/chat/completions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model: "weighted-chat", messages: [{ role: "user", content: "hi" }] }),
    });
    const res = await handleChat(req);
    expect(res.status, await res.clone().text()).toBe(200);
    const chatCalls = upstreamFetch.mock.calls.filter(([url]) => String(url).startsWith("https://duckduckgo.com/duckchat/v1/chat"));
    expect(chatCalls.length).toBe(2);
    expect(safeJson(chatCalls[0][1].body)?.model).toBe("gpt-5-mini"); // heavy first
    expect(safeJson(chatCalls[1][1].body)?.model).toBe("meta-llama/Llama-4-Scout-17B-16E-Instruct"); // light fallback
  });

  it("image generation route falls back to comfyui when sdwebui 502s", async () => {
    setCombo(IMAGE_COMBO);
    globalThis.fetch = makeFetch({ failureOnHeavy: true });
    const { handleImageGeneration } = await import("../../src/sse/handlers/imageGeneration.js");
    const req = new Request("http://localhost/v1/images/generations", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model: "weighted-image", prompt: "a cat" }),
    });
    const res = await handleImageGeneration(req);
    expect(res.status, await res.clone().text()).toBe(200);
    const sdwebui = globalThis.fetch.mock.calls.find(([url]) => String(url).includes("localhost:7860"));
    const comfyui = globalThis.fetch.mock.calls.find(([url]) => String(url).includes("localhost:8188"));
    expect(sdwebui).toBeDefined(); // heavy attempted first
    expect(comfyui).toBeDefined(); // light attempted as fallback
  });

  it("tts route falls back to the light voice when the heavy choice 503s", async () => {
    setCombo(TTS_COMBO);
    globalThis.fetch = makeFetch({ failureOnHeavy: true });
    const { handleTts } = await import("../../src/sse/handlers/tts.js");
    const req = new Request("http://localhost/v1/audio/speech?response_format=mp3", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model: "weighted-tts", input: "hi" }),
    });
    const res = await handleTts(req);
    expect(res.status, await res.clone().text()).toBe(200);
    const synths = globalThis.fetch.mock.calls.filter(([url]) => String(url).includes("tfettts"));
    expect(synths.length).toBeGreaterThanOrEqual(2);
    expect(String(synths[0][1].body)).toContain("AriaNeural"); // heavy first
    expect(String(synths[1][1].body)).toContain("GuyNeural"); // light fallback
  });

  it("web fetch route falls back to jina-reader when firecrawl_custom 502s", async () => {
    setCombo(FETCH_COMBO);
    const upstreamFetch = makeFetch({ failureOnHeavy: true });
    globalThis.fetch = upstreamFetch;
    restoreProxyFetch = __setOriginalFetchForTesting(upstreamFetch);
    const { handleFetch } = await import("../../src/sse/handlers/fetch.js");
    const req = new Request("http://localhost/v1/web/fetch", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ provider: "weighted-fetch", url: "https://example.com" }),
    });
    const res = await handleFetch(req);
    expect(res.status, await res.clone().text()).toBe(200);
    await expect(res.clone().json()).resolves.toMatchObject({
      provider: "jina-reader",
      content: { format: "markdown", text: "# ok\n\nok", length: 8 },
    });
    const firecrawl = upstreamFetch.mock.calls.find(([url]) => String(url).includes("/v2/scrape"));
    const jina = upstreamFetch.mock.calls.find(([url]) => String(url).includes("r.jina.ai"));
    expect(firecrawl).toBeDefined();
    expect(jina).toBeDefined();
  });

  it("web search route falls back to linkup when searxng 502s", async () => {
    setCombo(SEARCH_COMBO);
    globalThis.fetch = makeFetch({ failureOnHeavy: true });
    const { handleSearch } = await import("../../src/sse/handlers/search.js");
    const req = new Request("http://localhost/v1/web/search", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ provider: "weighted-search", query: "durindoor" }),
    });
    const res = await handleSearch(req);
    expect(res.status, await res.clone().text()).toBe(200);
    const searxng = globalThis.fetch.mock.calls.find(([url]) => /\/search\?/.test(String(url)) && !String(url).includes("api.linkup"));
    const linkup = globalThis.fetch.mock.calls.find(([url]) => String(url).includes("api.linkup"));
    expect(searxng).toBeDefined();
    expect(linkup).toBeDefined();
  });
});

describe("combo response validation", () => {
  it("accepts normalized fetch content only when content.text is non-empty", async () => {
    const { handleComboChat } = await import("../../open-sse/services/combo.js");
    const response = (content) => new Response(
      JSON.stringify({ provider: "fixture", content }),
      { status: 200, headers: { "content-type": "application/json" } }
    );
    const dispatch = async (firstContent) => {
      const handleSingleModel = vi.fn(async (_body, model) => response(
        model === "p/first"
          ? firstContent
          : { format: "markdown", text: "fallback", length: 8 }
      ));
      const result = await handleComboChat({
        body: { url: "https://example.com" },
        models: ["p/first", "p/second"],
        handleSingleModel,
        log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn() },
        comboName: "fetch-content",
        comboStrategy: "fallback",
      });
      return {
        body: await result.json(),
        calls: handleSingleModel.mock.calls.map(([, model]) => model),
      };
    };

    await expect(dispatch({ format: "markdown", text: "content", length: 7 })).resolves.toEqual({
      body: { provider: "fixture", content: { format: "markdown", text: "content", length: 7 } },
      calls: ["p/first"],
    });
    await expect(dispatch({ format: "markdown", text: "", length: 0 })).resolves.toEqual({
      body: { provider: "fixture", content: { format: "markdown", text: "fallback", length: 8 } },
      calls: ["p/first", "p/first", "p/second"],
    });
    await expect(dispatch({ format: "markdown", length: 7 })).resolves.toEqual({
      body: { provider: "fixture", content: { format: "markdown", text: "fallback", length: 8 } },
      calls: ["p/first", "p/first", "p/second"],
    });
  });
});

describe("token-refresh runtime seam", () => {
  it("binds the real app refresh runtime into the chat core runtime without going online", async () => {
    setCombo(CHAT_COMBO);
    const upstreamFetch = makeFetch();
    globalThis.fetch = upstreamFetch;
    restoreProxyFetch = __setOriginalFetchForTesting(upstreamFetch);

    const {
      checkAndRefreshToken,
      refreshRuntime,
      runtimeOptions,
      TOKEN_EXPIRY_BUFFER_MS,
      updateProviderCredentials,
    } = await import("../../src/sse/services/tokenRefresh.js");
    const { chatCoreRuntime } = await import("../../src/sse/services/chatCoreRuntime.js");

    const req = new Request("http://localhost/v1/chat/completions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model: "weighted-chat", messages: [{ role: "user", content: "hi" }] }),
    });
    const res = await handleChat(req);
    expect(res.status, await res.clone().text()).toBe(200);

    // Identity: the chat core runtime must hold the adapter's own frozen
    // runtime object — not a copy, a noop or undefined. A mock that satisfied
    // "refreshRuntime is defined" with an empty object would fail here.
    expect(chatCoreRuntime.refreshRuntime).toBe(refreshRuntime);
    expect(Object.isFrozen(chatCoreRuntime.refreshRuntime)).toBe(true);

    // The three app-owned callback ports survive the mock seam, so the
    // dispatch executor-refresh fallback still reaches the Codex claim, the
    // xAI exchange and the Antigravity lease instead of failing closed.
    expect(Object.keys(chatCoreRuntime.refreshRuntime).sort()).toEqual([
      "claimCodexRefreshAttempt",
      "exchangeAntigravityRefresh",
      "refreshXaiAccessToken",
    ]);
    for (const callback of Object.values(chatCoreRuntime.refreshRuntime)) {
      expect(typeof callback).toBe("function");
    }

    // The rest of the adapter's public surface stays real as well, so the
    // refresh-lead buffer and the shared runtime options keep their real
    // values instead of collapsing to undefined.
    expect(runtimeOptions.runtime).toBe(refreshRuntime);
    expect(Object.isFrozen(runtimeOptions)).toBe(true);
    expect(TOKEN_EXPIRY_BUFFER_MS).toBe(5 * 60 * 1000);

    // Only the two entrypoints this suite must not execute are stubbed — the
    // proactive refresh (provider token endpoint) and the durable credential
    // write (localDb). Everything else, including the app callbacks above,
    // stays bound and offline: this dispatch contacted no token endpoint.
    expect(vi.isMockFunction(checkAndRefreshToken)).toBe(true);
    expect(vi.isMockFunction(updateProviderCredentials)).toBe(true);
    for (const [url] of upstreamFetch.mock.calls) {
      expect(String(url)).not.toMatch(/oauth|token|authorize/i);
    }
  });
});

// Regression for the checkpoint 33fedb failure ("database is locked" → 500 on
// the weighted chat route): this HTTP fixture used to open the application
// database in the data directory the other workers share, so a concurrent
// writer could lock it and fail the request. The fixture must not touch a
// database another worker owns — not by reading it, writing it, or creating it.
describe("fixture database isolation", () => {
  it("opens no database and creates no database file", async () => {
    // The driver module is loaded by the handler graph, but no adapter was
    // ever opened: `instance`, `initPromise` and `file` stay empty.
    expect(global._dbAdapter?.instance ?? null).toBeNull();
    expect(global._dbAdapter?.initPromise ?? null).toBeNull();
    expect(global._dbAdapter?.file ?? null).toBeNull();
    expect(global._proxyTimelineAdapter?.instance ?? null).toBeNull();
    expect(global._proxyTimelineAdapter?.file ?? null).toBeNull();

    // Nothing was created inside the fixture's own disposable data directory
    // either — the fixture is database-free, not merely relocated.
    expect(sqliteFilesUnder(fixtureDataDir)).toEqual([]);
  });

  it("resolves any database path inside its own disposable data directory", async () => {
    const { currentDataFile, currentProxyTimelineFile } = await import("../../src/lib/db/paths.js");
    const ownRoot = path.resolve(fixtureDataDir) + path.sep;
    expect(path.resolve(currentDataFile()).startsWith(ownRoot)).toBe(true);
    expect(path.resolve(currentProxyTimelineFile()).startsWith(ownRoot)).toBe(true);

    // The worker data directory the other test files share is a different
    // tree, and it is never the database this fixture resolves.
    expect(process.env.DATA_DIR).toBe(fixtureDataDir);
    if (originalDataDir) {
      const sharedDbFile = path.resolve(path.join(originalDataDir, "db", "data.sqlite"));
      expect(path.resolve(fixtureDataDir)).not.toBe(path.resolve(originalDataDir));
      expect(path.resolve(currentDataFile())).not.toBe(sharedDbFile);
    }
  });
});
