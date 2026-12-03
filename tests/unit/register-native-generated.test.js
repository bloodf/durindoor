// register-native-generated: every provider added by the #2034 registration
// units is listed by the GENERATED registry index (nothing is injected here)
// and is reachable through its public route handler. The network is closed:
// every request is answered below, an unexpected one fails the test, and every
// key is synthetic. Passing here says nothing about the live services.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Claim a private DATA_DIR before any application import.
const isolated = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs");
  const os = process.getBuiltinModule("node:os");
  const path = process.getBuiltinModule("node:path");
  const had = Object.hasOwn(process.env, "DATA_DIR");
  const previous = process.env.DATA_DIR;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "register-native-generated-data-"));
  process.env.DATA_DIR = dir;
  return { dir, had, previous };
});

const m = vi.hoisted(() => ({
  dir: isolated.dir,
  credentials: null,
  noAuth: null,
  save: null,
  rows: new Map(),
}));

vi.mock("@/dashboardGuard", () => ({
  isOperatorRequest: vi.fn(async () => true),
  canManageAccessConfig: vi.fn(async () => true),
}));
vi.mock("@/lib/localDb", () => ({
  getSettings: vi.fn(async () => ({})),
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
vi.mock("@/lib/db/repos/mediaJobsRepo.js", () => ({ createMediaJob: vi.fn(), getMediaJob: vi.fn(), finishMediaJob: vi.fn() }));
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

// The registered job adapters, rebuilt with no poll wait. Nothing else changes.
vi.mock("../../open-sse/services/providerParity/native-gladia-stt/index.js", async (original) => {
  const a = await original();
  return { ...a, gladiaSttAdapter: a.createGladiaSttAdapter({ pollIntervalMs: 0, wait: async () => {} }) };
});
vi.mock("../../open-sse/services/providerParity/native-revai-stt/index.js", async (original) => {
  const a = await original();
  return { ...a, revaiSttAdapter: a.createRevaiSttAdapter({ pollIntervalMs: 0, wait: async () => {} }) };
});
vi.mock("../../open-sse/services/providerParity/native-speechmatics-stt/index.js", async (original) => {
  const a = await original();
  return { ...a, speechmaticsSttAdapter: a.createSpeechmaticsSttAdapter({ pollIntervalMs: 0, wait: async () => {} }) };
});
vi.mock("../../open-sse/services/providerParity/native-ocr-foundation/index.js", async (original) => {
  const a = await original();
  return { ...a, createOcrDispatcher: (options) => a.createOcrDispatcher({ ...options, sleepImpl: async () => {} }) };
});

import { POST as transcriptions } from "../../src/app/api/v1/audio/transcriptions/route.js";
import { POST as embeddings } from "../../src/app/api/v1/embeddings/route.js";
import { POST as ocr } from "../../src/app/api/v1/ocr/route.js";
import { POST as search } from "../../src/app/api/v1/search/route.js";
import { POST as videos } from "../../src/app/api/v1/video/generations/route.js";
import REGISTRY from "../../open-sse/providers/registry/index.js";
import { AI_PROVIDERS } from "../../src/shared/constants/providers.js";
import { MCP_PROTOCOL_VERSION } from "../../open-sse/services/providerParity/native-zai-search-search/index.js";
import { GOOGLE_FLOW_UNSUPPORTED_REASON } from "../../open-sse/services/providerParity/native-googleflow-video/index.js";

const json = (value, status = 200, headers = {}) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json", ...headers } });
const body = (value, type, status = 200) => new Response(value, { status, headers: { "content-type": type } });
const post = (route, url, payload) => route(new Request(`http://localhost${url}`, {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload),
}));

/** 16 kHz, 16-bit, mono PCM WAV. */
function wav(pcmBytes = 6400) {
  const head = Buffer.alloc(44);
  head.write("RIFF", 0, "ascii");
  head.writeUInt32LE(36 + pcmBytes, 4);
  head.write("WAVEfmt ", 8, "ascii");
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(16000, 24);
  head.writeUInt32LE(32000, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write("data", 36, "ascii");
  head.writeUInt32LE(pcmBytes, 40);
  return Buffer.concat([head, Buffer.alloc(pcmBytes, 3)]);
}

const transcribe = (model) => {
  const form = new FormData();
  form.append("model", model);
  form.append("file", new Blob([wav()], { type: "audio/wav" }), "clip.wav");
  return transcriptions(new Request("http://localhost/v1/audio/transcriptions", { method: "POST", body: form }));
};
const find = (provider) => post(search, "/v1/search", { provider, query: "durin door" });
const read = (model) => post(ocr, "/v1/ocr", { model, document: { type: "document_url", document_url: "https://docs.example.com/scroll.pdf" } });

const AZURE_ORIGIN = "https://forest-di.cognitiveservices.azure.com";
const AZURE_MODEL = `${AZURE_ORIGIN}/documentintelligence/documentModels/prebuilt-read`;
const hit = { title: "Durin's Door", url: "https://example.com/durin" };
const sseEvent = (type, data) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
const rpc = (id, result) => ({ jsonrpc: "2.0", id, result });
const expectHit = async (response) => expect(JSON.stringify(await response.json())).toContain(hit.url);
const expectHello = async (response) => expect(await response.text()).toContain("hello");
const expectPage = async (response) => expect((await response.json()).pages[0]).toMatchObject({ index: 0, markdown: "# Gate" });

// One row per NEW provider: the kinds the generated index must publish and one
// successful public call. `answers` is the upstream sequence, in order; each
// row is [expected URL, response].
const providers = [
  {
    id: "azure-document-intelligence", kinds: ["ocr"],
    connection: { apiKey: "azure-SYNTHETIC", providerSpecificData: { baseUrl: AZURE_ORIGIN } },
    call: () => read("azure-document-intelligence/prebuilt-read"),
    answers: () => [
      [`${AZURE_MODEL}:analyze?api-version=2024-11-30&outputContentFormat=markdown`, new Response(null, { status: 202, headers: { "operation-location": `${AZURE_MODEL}/analyzeResults/op-1` } })],
      [`${AZURE_MODEL}/analyzeResults/op-1`, json({ status: "succeeded", analyzeResult: { content: "# Gate", pages: [{ pageNumber: 1, spans: [{ offset: 0, length: 6 }] }] } })],
    ],
    verify: expectPage,
  },
  {
    id: "codex-search", kinds: ["webSearch"], owner: "codex",
    connection: { accessToken: "codex-SYNTHETIC", authType: "oauth", providerSpecificData: { workspaceId: "account-one" } },
    call: () => find("codex-search"),
    answers: () => [["https://chatgpt.com/backend-api/codex/responses", body(
      sseEvent("response.created", { response: { status: "in_progress" } })
        + sseEvent("response.output_item.done", { item: { type: "web_search_call", action: { type: "search", sources: [{ type: "url", url: hit.url }] } } })
        + sseEvent("response.output_text.done", { text: JSON.stringify({ results: [{ ...hit, description: "West gate" }] }) })
        + sseEvent("response.completed", { response: { status: "completed", usage: { input_tokens: 10, output_tokens: 2, total_tokens: 12 }, tool_usage: { web_search: { num_requests: 1 } } } }),
      "text/event-stream",
    )]],
    verify: expectHit,
  },
  {
    id: "duckduckgo-free", kinds: ["webSearch"], noAuth: true,
    call: () => find("duckduckgo-free"),
    answers: () => [["https://lite.duckduckgo.com/lite/", body(
      `<table><tr><td valign="top">1.&nbsp;</td><td><a rel="nofollow" href="${hit.url}" class='result-link'>Durin</a></td></tr><tr><td>&nbsp;</td><td class='result-snippet'>West gate.</td></tr></table>`,
      "text/html; charset=UTF-8",
    )]],
    verify: expectHit,
  },
  {
    id: "gladia", kinds: ["stt"],
    call: () => transcribe("gladia/solaria-1"),
    answers: () => [
      ["https://api.gladia.io/v2/upload", json({ audio_url: "https://api.gladia.io/file/audio-1" })],
      ["https://api.gladia.io/v2/pre-recorded", json({ id: "g-1", result_url: "https://api.gladia.io/v2/pre-recorded/g-1" })],
      ["https://api.gladia.io/v2/pre-recorded/g-1", json({ status: "done", result: { transcription: { full_transcript: "hello" } } })],
    ],
    verify: expectHello,
  },
  {
    // Registered fail-fast: the public route has no success path, so the one
    // call proves it is reached and refuses with the documented reason before
    // any credential lookup or network use.
    id: "googleflow", kinds: ["video"], status: 501,
    call: () => post(videos, "/v1/video/generations", { model: "googleflow/veo-3.1-generate", prompt: "a lantern" }),
    answers: () => [],
    verify: async (response) => expect((await response.json()).error.message).toContain(GOOGLE_FLOW_UNSUPPORTED_REASON),
  },
  {
    id: "jina-search", kinds: ["webSearch"],
    call: () => find("jina-search"),
    answers: () => [["https://s.jina.ai/", json({ code: 200, status: 20000, data: [{ ...hit, description: "West gate", content: "# Durin" }], meta: { usage: { tokens: 12 } } })]],
    verify: expectHit,
  },
  {
    id: "kimi-search", kinds: ["webSearch"],
    call: () => find("kimi-search"),
    answers: () => [["https://api.moonshot.ai/v1/tools/search", json({ search_results: [{ ...hit, snippet: "West gate", text: "Speak, friend", date: "2026-06-01", site_name: "Example" }] })]],
    verify: expectHit,
  },
  {
    id: "mixedbread", kinds: ["embedding"],
    call: () => post(embeddings, "/v1/embeddings", { model: "mixedbread/mixedbread-ai/mxbai-embed-large-v1", input: "hello" }),
    answers: () => [["https://api.mixedbread.com/v1/embeddings", json({ object: "list", data: [{ object: "embedding", index: 0, embedding: Array(1024).fill(0.5) }], usage: { prompt_tokens: 3, total_tokens: 3 } })]],
    verify: async (response) => expect((await response.json()).data[0].embedding).toHaveLength(1024),
  },
  {
    id: "rev-ai", kinds: ["stt"],
    call: () => transcribe("rev-ai/machine"),
    answers: () => [
      ["https://api.rev.ai/speechtotext/v1/jobs", json({ id: "r-1", status: "in_progress" })],
      ["https://api.rev.ai/speechtotext/v1/jobs/r-1", json({ id: "r-1", status: "transcribed", duration_seconds: 1 })],
      ["https://api.rev.ai/speechtotext/v1/jobs/r-1/transcript", body("hello", "text/plain")],
    ],
    verify: expectHello,
  },
  {
    id: "speechmatics", kinds: ["stt"],
    call: () => transcribe("speechmatics/enhanced"),
    answers: () => [
      ["https://asr.api.speechmatics.com/v2/jobs", json({ id: "s-1" })],
      ["https://asr.api.speechmatics.com/v2/jobs/s-1", json({ job: { status: "done", duration: 1 } })],
      ["https://asr.api.speechmatics.com/v2/jobs/s-1/transcript?format=txt", body("hello", "text/plain")],
    ],
    verify: expectHello,
  },
  {
    id: "vertex-deepseek-ocr", kinds: ["ocr"],
    connection: { apiKey: "vertex-SYNTHETIC-token", providerSpecificData: { project: "forest-gate-1" } },
    call: () => read("vertex-deepseek-ocr/deepseek-ai/deepseek-ocr-deployed"),
    answers: () => [["https://aiplatform.googleapis.com/v1/projects/forest-gate-1/locations/us-central1/endpoints/openapi/chat/completions", json({ model: "deepseek-ocr", choices: [{ message: { content: "# Gate" } }], usage: { prompt_tokens: 5 } })]],
    verify: expectPage,
  },
  {
    id: "xquik-search", kinds: ["webSearch"],
    call: () => find("xquik-search"),
    answers: () => [[/^https:\/\/xquik\.com\/api\/v1\/x\/tweets\/search\?/, json({ tweets: [{ id: "1912345678901234567", text: "Durin door", createdAt: "2026-08-24T07:00:00.000Z", author: { username: "durin", name: "Durin" } }], has_next_page: false, next_cursor: "" })]],
    verify: async (response) => expect(JSON.stringify(await response.json())).toContain("1912345678901234567"),
  },
  {
    id: "zai-search", kinds: ["webSearch"],
    call: () => find("zai-search"),
    answers: () => {
      const url = "https://api.z.ai/api/mcp/web_search_prime/mcp";
      const item = { title: hit.title, link: hit.url, content: "West gate", publish_date: "2026-09-10", media: "web" };
      return [
        [url, json(rpc(0, { protocolVersion: MCP_PROTOCOL_VERSION, capabilities: { tools: {} }, serverInfo: { name: "zai" } }), 200, { "mcp-session-id": "sess-1" })],
        [url, new Response(null, { status: 202 })],
        [url, json(rpc(1, { content: [{ type: "text", text: JSON.stringify(JSON.stringify([item])) }] }))],
      ];
    },
    verify: expectHit,
  },
];

let calls, answers;

beforeEach(() => {
  vi.clearAllMocks();
  m.rows.clear();
  m.dir = fs.mkdtempSync(path.join(os.tmpdir(), "register-native-generated-"));
  process.env.DATA_DIR = m.dir;
  for (const { id, owner = id, noAuth, connection } of providers) {
    if (noAuth) continue;
    const rowId = `${owner}-selected`;
    m.rows.set(rowId, { id: rowId, connectionId: rowId, connectionName: rowId, provider: owner, isActive: true, authType: "apikey", ...(connection ?? { apiKey: `${owner}-SYNTHETIC` }) });
  }
  m.credentials = vi.fn(async (provider, excluded) => {
    const row = m.rows.get(`${provider}-selected`);
    return row && !excluded?.has?.(row.id) ? { ...structuredClone(row), _connection: structuredClone(row) } : null;
  });
  m.noAuth = vi.fn(async (provider) => (provider === "duckduckgo-free" ? { connectionId: "ddg-selected", connectionName: "ddg-selected", provider } : null));
  m.save = vi.fn(async () => true);
  calls = []; answers = [];
  vi.stubGlobal("fetch", vi.fn(async (url) => {
    calls.push(String(url));
    const answer = answers.shift();
    if (!answer) throw new Error(`closed network: ${url}`);
    return answer[1];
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

describe.each(providers)("$id", (p) => {
  it("is listed once by the generated registry with its service kinds", () => {
    const entries = REGISTRY.filter((entry) => entry.id === p.id);
    expect(entries).toHaveLength(1);
    expect(entries[0].serviceKinds).toEqual(p.kinds);
    expect(AI_PROVIDERS[p.id]?.serviceKinds).toEqual(p.kinds);
  });

  it("answers one call through its public route over the closed network", async () => {
    const expected = p.answers();
    answers.push(...expected);
    const response = await p.call();
    expect(response.status).toBe(p.status ?? 200);
    await p.verify(response);
    expect(calls).toHaveLength(expected.length);
    expected.forEach(([url], i) => {
      if (url instanceof RegExp) expect(calls[i]).toMatch(url);
      else expect(calls[i]).toBe(url);
    });
    if (p.status) {
      expect(m.credentials).not.toHaveBeenCalled();
      expect(m.save).not.toHaveBeenCalled();
    }
  });
});
