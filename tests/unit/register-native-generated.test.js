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
  sockets: [],
  staticCatalog: false,
}));

// Close the socket network as well as fetch; real protocol modules still run.
vi.mock("ws", () => {
  const { EventEmitter } = process.getBuiltinModule("node:events");
  class Socket extends EventEmitter {
    constructor(url, options) {
      super(); this.url = url; this.options = options; this.readyState = 0;
      this.bufferedAmount = 0; this.frames = []; m.sockets.push(this);
      queueMicrotask(() => { this.readyState = 1; this.emit("open"); });
    }
    send(data, _options, callback) { this.frames.push(data); callback?.(); }
    pause() {}
    resume() {}
    terminate() { this.readyState = 3; }
  }
  return { WebSocket: Socket, default: Socket };
});
vi.mock("@/dashboardGuard", () => ({
  isOperatorRequest: vi.fn(async () => true),
  canManageAccessConfig: vi.fn(async () => true),
}));
vi.mock("@/lib/localDb", () => ({
  getSettings: vi.fn(async () => ({})),
  getApiKeyByKey: vi.fn(async () => null),
  getApiKeyById: vi.fn(async () => null),
  getApiKeyUsageLimitStatus: vi.fn(async () => ({ allowed: true })),
  getApiKeyUsageTotals: vi.fn(async () => ({})),
  getComboForModel: vi.fn(async () => null),
  getCombos: vi.fn(async () => []),
  getModelAliases: vi.fn(async () => ({})),
  getCustomModels: vi.fn(async () => []),
  getSyncedModelCatalog: vi.fn(async () => null),
  getProviderNodes: vi.fn(async () => []),
  getProviderNodeById: vi.fn(async () => null),
  getProviderConnections: vi.fn(async ({ provider } = {}) => {
    if (m.staticCatalog) throw new Error("isolated static catalog");
    return [...m.rows.values()].filter((row) => !provider || row.provider === provider).map((row) => ({ ...row }));
  }),
  getProviderConnectionById: vi.fn(async (id) => m.rows.get(id) ?? null),
  getApiKeyProviderConnectionIds: vi.fn(async () => []),
  getProxyPoolById: vi.fn(async () => null),
  saveRequestUsage: (...args) => m.save(...args),
  updateProviderConnection: vi.fn(async (id) => m.rows.get(id) ?? null),
  recordProviderConnectionFallbackState: vi.fn(async () => ({ applied: true, connection: null })),
}));
vi.mock("@/shared/services/providerRateLimitEvidence", async (original) => ({
  ...await original(),
  recordProviderRateLimitEvidence: vi.fn(async () => {}),
  clearProviderRateLimitEvidence: vi.fn(async () => {}),
}));
vi.mock("@/lib/webhooks/index.js", () => ({ notifyWebhookEvent: vi.fn() }));
vi.mock("@/lib/db/repos/mediaJobsRepo.js", () => ({ createMediaJob: vi.fn(), getMediaJob: vi.fn(), finishMediaJob: vi.fn() }));
vi.mock("../../src/sse/services/auth.js", () => ({
  getProviderCredentialsWithQuotaPreflight: (...args) => m.credentials(...args),
  getNoAuthProviderCredentials: (...args) => m.noAuth(...args),
  projectProviderCredentials: vi.fn(async (row) => row),
  isProviderConnectionModelLocked: vi.fn(async () => false),
  providerAllowsPublicNoAuthFallback: vi.fn(() => false),
  markAccountUnavailable: vi.fn(async () => ({ shouldFallback: false })),
  clearAccountError: vi.fn(async () => {}),
  resolveClientApiKey: vi.fn(async () => ({ apiKey: "caller-key", auth: { ok: true, apiKeyId: "caller-id", billingEpoch: null } })),
  extractApiKey: vi.fn(),
  hasValidCliToken: vi.fn(),
}));
// The app token-refresh adapter keeps its real public surface. Two consumers
// bind `refreshRuntime` at module scope — the video handler
// (src/sse/handlers/video.js) and the chat-core runtime
// (src/sse/services/chatCoreRuntime.js) — so the whole-module stub below
// broke collection of this whole file with `No "refreshRuntime" export is
// defined on the ... mock` before a single assertion ran. The partial mock
// preserves every real export (TOKEN_EXPIRY_BUFFER_MS, refreshRuntime,
// runtimeOptions, ...) and stubs only the entrypoints this suite must not
// execute: the proactive refresh, which would reach the network, and the
// durable credential write, which would touch localDb. The real adapter is
// import-side-effect free — its app callbacks load lazily on first use — so
// loading it here performs no credential or network access, and the app
// runtime callbacks stay bound and offline.
vi.mock("../../src/sse/services/tokenRefresh.js", async (importOriginal) => ({
  ...(await importOriginal()),
  updateProviderCredentials: vi.fn(),
  refreshWithRetry: vi.fn(async () => null),
  checkAndRefreshToken: vi.fn(async (_provider, row) => row),
}));
vi.mock("../../src/sse/utils/logger.js", () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(), request: vi.fn(), maskKey: vi.fn(() => "***"), tagForSession: vi.fn(() => "test"), nextTag: vi.fn(() => "test"), line: vi.fn(), errorLine: vi.fn(), fmtThink: vi.fn(() => ""), formatRequestLine: vi.fn(() => ""), response: vi.fn(), stream: vi.fn() }));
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

import { POST as falRun } from "../../src/app/api/v1/fal/run/route.js";
import { POST as falRealtime } from "../../src/app/api/v1/fal/realtime/route.js";
import { encodeMsgpack } from "../../open-sse/services/providerParity/native-fal-realtime/msgpack.js";
import { POST as chat } from "../../src/app/api/v1/chat/completions/route.js";
import { POST as speech } from "../../src/app/api/v1/audio/speech/route.js";
import { POST as images } from "../../src/app/api/v1/images/generations/route.js";
import { POST as upscale } from "../../src/app/api/v1/images/upscale/route.js";
import { GET as models } from "../../src/app/api/v1/models/route.js";
import { POST as transcriptions } from "../../src/app/api/v1/audio/transcriptions/route.js";
import { POST as embeddings } from "../../src/app/api/v1/embeddings/route.js";
import { POST as ocr } from "../../src/app/api/v1/ocr/route.js";
import { POST as search } from "../../src/app/api/v1/search/route.js";
import { POST as videos } from "../../src/app/api/v1/video/generations/route.js";
import { clearLiveModelLimitsCache } from "../../open-sse/services/liveModelLimits.js";
import REGISTRY from "../../open-sse/providers/registry/index.js";
import { AI_PROVIDERS } from "../../src/shared/constants/providers.js";
import { MCP_PROTOCOL_VERSION } from "../../open-sse/services/providerParity/native-zai-search-search/index.js";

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

// One row per provider/kind: the kinds the generated index must publish and one
// successful public call. `answers` is the upstream sequence, in order; each
// row is [expected URL, response].
const MP3 = Buffer.concat([Buffer.from("ID3"), Buffer.alloc(200, 7)]);
const png = (width = 100, height = 50) => {
  const head = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82]);
  const dims = Buffer.alloc(8);
  dims.writeUInt32BE(width, 0); dims.writeUInt32BE(height, 4);
  return Buffer.concat([head, dims, Buffer.alloc(24, 9)]);
};
const sourceImage = `data:image/png;base64,${png().toString("base64")}`;
const speak = (model) => post(speech, "/v1/audio/speech", { model, input: "hello", response_format: "mp3" });
const image = (model) => post(images, "/v1/images/generations", { model, prompt: "gate", response_format: "url" });
const video = (model) => post(videos, "/v1/video/generations", { model, prompt: "gate", response_format: "url" });
const expectAudio = async (response) => expect(Buffer.from(await response.arrayBuffer())).toEqual(MP3);
const expectImage = async (response) => expect((await response.json()).data[0].url).toBe("https://cdn.example.com/gate.png");
const expectVideo = async (response) => expect((await response.json()).data[0].url).toBe("https://cdn.example.com/gate.mp4");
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
  // Wave 2 audio: one public call for each newly registered kind.
  ...[
    ["grok-cli", ["llm", "video", "tts", "stt"], "grok-tts", "grok-voice-transcribe-2.0", "https://api.x.ai/v1/tts", "https://api.x.ai/v1/stt"],
    ["nanogpt", ["llm", "embedding", "image", "tts", "stt"], "tts-1", "whisper-1", "https://nano-gpt.com/api/v1/audio/speech", "https://nano-gpt.com/api/v1/audio/transcriptions"],
    ["pollinations", ["llm", "image", "tts", "stt"], "default", "whisper", "https://gen.pollinations.ai/v1/audio/speech", "https://gen.pollinations.ai/v1/audio/transcriptions"],
  ].flatMap(([id, kinds, tts, stt, ttsUrl, sttUrl]) => [
    { id, kinds, connection: id === "grok-cli" ? { authType: "oauth", accessToken: "grok-SYNTHETIC" } : undefined,
      call: () => speak(`${id}/${tts}`), answers: () => [[ttsUrl, body(MP3, "audio/mpeg")]], verify: expectAudio },
    { id, kinds, call: () => transcribe(`${id}/${stt}`), answers: () => [[sttUrl, json({ text: "hello" })]], verify: expectHello },
  ]),
  { id: "soniox", kinds: ["tts", "stt"], call: () => speak("soniox/tts-rt-v2"),
    answers: () => [["https://tts-rt.soniox.com/tts", body(MP3, "audio/mpeg")]], verify: expectAudio },
  { id: "soniox", kinds: ["tts", "stt"], call: () => transcribe("soniox/stt-async-v5"),
    answers: () => [
      ["https://api.soniox.com/v1/files", json({ id: "file-1" })],
      ["https://api.soniox.com/v1/transcriptions", json({ id: "job-1" })],
      ["https://api.soniox.com/v1/transcriptions/job-1", json({ status: "completed" })],
      ["https://api.soniox.com/v1/transcriptions/job-1/transcript", json({ text: "hello" })],
    ], verify: expectHello },
  // DashScope speech is registered only for the token-plan identity.
  ...[
    ["alibaba", ["llm", "video", "image"], "https://dashscope-intl.aliyuncs.com", "qwen-image-3.0-pro"],
    ["qwen-cloud", ["llm", "image", "video"], "https://dashscope-intl.aliyuncs.com", "wan2.7-image-pro"],
    ["qwen-cloud-token-plan", ["llm", "image", "video", "tts"], "https://token-plan.ap-southeast-1.maas.aliyuncs.com", "wan2.7-image"],
    ["bailian-coding-plan", ["llm", "image", "video"], "https://coding-intl.dashscope.aliyuncs.com", "qwen-image-2.0"],
  ].flatMap(([id, kinds, origin, imageModel]) => [
    { id, kinds, call: () => image(`${id}/${imageModel}`),
      answers: () => [[`${origin}/api/v1/services/aigc/multimodal-generation/generation`, json({ output: { choices: [{ message: { content: [{ image: "https://cdn.example.com/gate.png" }] } }] } })]], verify: expectImage },
    ...(id === "alibaba" ? [] : [{ id, kinds, call: () => video(`${id}/happyhorse-1.1-t2v`),
      answers: () => [
        [`${origin}/api/v1/services/aigc/video-generation/video-synthesis`, json({ output: { task_id: "task-1", task_status: "PENDING" } })],
        [`${origin}/api/v1/tasks/task-1`, json({ output: { task_id: "task-1", task_status: "SUCCEEDED", video_url: "https://cdn.example.com/gate.mp4" } })],
      ], verify: expectVideo }]),
  ]),
  { id: "qwen-cloud-token-plan", kinds: ["llm", "image", "video", "tts"], call: () => speak("qct/qwen-audio-3.0-tts-plus"),
    answers: () => [["https://token-plan.ap-southeast-1.maas.aliyuncs.com/api/v1/services/audio/tts/SpeechSynthesizer", json({ output: { audio: { data: MP3.toString("base64") } } })]], verify: expectAudio },
  { id: "uc-direct", kinds: ["llm", "image", "video"], call: () => image("uc-direct/seedream-v5"),
    answers: () => [["https://api.uncensored.com/api/v1/images/generations", json({ data: [{ url: "https://cdn.example.com/gate.png" }] })]], verify: expectImage },
  { id: "uc-direct", kinds: ["llm", "image", "video"], call: () => video("uc-direct/t2v-standard"),
    answers: () => [
      ["https://api.uncensored.com/api/v1/videos/generations", json({ request_id: "job-1", status: "pending", status_url: "https://api.uncensored.com/api/v1/videos/status/job-1" })],
      ["https://api.uncensored.com/api/v1/videos/status/job-1", json({ status: "completed", video_url: "https://cdn.example.com/gate.mp4", duration: 5 })],
    ], verify: expectVideo },
  { id: "uc", kinds: ["llm", "tts"], call: () => speak("uc/jade"), status: 403,
    answers: () => [], verify: async (response) => expect((await response.json()).error.message).toBe("UC speech is not enabled"), credentialsUsed: true },
  { id: "uc", kinds: ["llm", "tts"], status: 403, credentialsUsed: true,
    call: () => post(chat, "/v1/chat/completions", { model: "uc/claude-opus-45", messages: [{ role: "user", content: "hello" }], stream: false }),
    answers: () => [], verify: async (response) => expect((await response.json()).error).toMatchObject({ code: "permission_denied", message: expect.stringContaining("UC persona chat is not enabled") }) },
  { id: "topaz", kinds: ["image", "upscale"],
    call: () => post(images, "/v1/images/generations", { model: "topaz/topaz-enhance", image: sourceImage, response_format: "b64_json" }),
    answers: () => [["https://api.topazlabs.com/image/v1/enhance", body(png(), "image/png")]],
    verify: async (response) => expect((await response.json()).data[0].b64_json).toBe(png().toString("base64")) },
  ...[
    ["topaz", ["image", "upscale"], "topaz-enhance", "https://api.topazlabs.com/image/v1/enhance"],
    ["stability-ai", ["image", "upscale"], "fast", "https://api.stability.ai/v2beta/stable-image/upscale/fast"],
  ].map(([id, kinds, model, url]) => ({ id, kinds,
    call: () => post(upscale, "/v1/images/upscale", { model: `${id}/${model}`, image: sourceImage, ...(id === "topaz" ? { factor: 2 } : {}), response_format: "b64_json" }),
    answers: () => [[url, id === "topaz" ? body(png(200, 100), "image/png") : json({ image: png(200, 100).toString("base64"), finish_reason: "SUCCESS" })]],
    verify: async (response) => expect((await response.json()).data[0].b64_json).toBe(png(200, 100).toString("base64")),
  })),
  ...[false, true].map((realtime) => {
    const controller = new AbortController();
    const endpoint = realtime ? "fal-ai/fast-lcm-diffusion" : "fal-ai/flux/schnell";
    return {
      id: "fal-ai", kinds: ["image", "video", "music", "realtime"],
      call: () => (realtime ? falRealtime : falRun)(new Request(`http://localhost/v1/fal/${realtime ? "realtime" : "run"}`, {
        method: "POST", headers: { "content-type": "application/json" }, signal: controller.signal,
        body: JSON.stringify({ endpoint_id: endpoint, input: { prompt: "gate" },
          ...(!realtime ? { openapi: { paths: { [`/${endpoint}`]: { post: { requestBody: { content: { "application/json": { schema: { type: "object", properties: { prompt: { type: "string" } }, required: ["prompt"] } } } } } } } } } : {}),
        }),
      })),
      answers: () => [],
      verify: async (response) => {
        expect(m.sockets).toHaveLength(1);
        const [socket] = m.sockets;
        expect(socket.url).toBe(`wss://${realtime ? "fal.run" : "ws.fal.run"}/${endpoint}${realtime ? "/realtime" : ""}`);
        expect(socket.options.headers.Authorization).toBe("Key fal-ai-SYNTHETIC");
        expect(socket.frames).toHaveLength(1);
        const reading = response.text();
        if (realtime) socket.emit("message", encodeMsgpack({ seed: 7 }), true);
        else {
          for (const frame of [{ type: "start", request_id: "r1", status: 200, headers: { "content-type": "application/json" } }, { images: [] }, { type: "end", request_id: "r1", status: 200 }]) {
            socket.emit("message", Buffer.from(JSON.stringify(frame)), false);
          }
        }
        controller.abort();
        expect(await reading).toContain(realtime ? "seed" : "r1");
        expect(socket.readyState).toBe(3);
      },
    };
  }),
  { id: "ttoken", kinds: ["llm"],
    call: () => post(chat, "/v1/chat/completions", { model: "ttoken/deepseek/deepseek-v4.1-flash", messages: [{ role: "user", content: "hello" }], stream: false }),
    answers: () => [["https://api.ttoken.dev/v1/models", json({ data: [{ id: "deepseek/deepseek-v4.1-flash" }] })], ["https://api.ttoken.dev/v1/chat/completions", json({ id: "chat-synthetic", object: "chat.completion", model: "deepseek/deepseek-v4.1-flash", choices: [{ index: 0, message: { role: "assistant", content: "hello" }, finish_reason: "stop" }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } })]],
    verify: async (response) => expect((await response.json()).choices[0].message.content).toBe("hello") },
  // The chat catalog is served by the public discovery route without live discovery.
  ...["lmarena", "ttoken"].map((id) => ({ id, kinds: ["llm"],
    call: () => {
      m.staticCatalog = true;
      return models(new Request("http://localhost/v1/models"));
    }, answers: () => [],
    verify: async (response) => {
      const prefix = id === "lmarena" ? "lma" : id;
      const rows = (await response.json()).data.filter((row) => row.id.startsWith(`${prefix}/`));
      expect(rows).toHaveLength(id === "lmarena" ? 48 : 5);
      expect(rows.map((row) => row.id)).toContain(id === "lmarena" ? "lma/grok-4.3/search" : "ttoken/deepseek/deepseek-v4.1-flash");
    },
  })),

];

let calls, answers;

beforeEach(() => {
  vi.clearAllMocks();
  clearLiveModelLimitsCache();
  vi.stubEnv("DURINDOOR_UC_CONSUMER_SIGNIN", "0");
  m.rows.clear();
  m.sockets = [];
  m.staticCatalog = false;
  m.dir = fs.mkdtempSync(path.join(os.tmpdir(), "register-native-generated-"));
  process.env.DATA_DIR = m.dir;
  for (const { id, owner = id, noAuth, connection } of providers) {
    if (noAuth) continue;
    const rowId = `${owner}-selected`;
    m.rows.set(rowId, { id: rowId, connectionId: rowId, connectionName: rowId, provider: owner, isActive: true, authType: "apikey", ...(connection ?? (owner === "grok-cli" ? { authType: "oauth", accessToken: "grok-SYNTHETIC" } : { apiKey: owner === "uc-direct" ? "uai_SYNTHETIC" : `${owner}-SYNTHETIC` })) });
  }
  m.credentials = vi.fn(async (provider, excluded) => {
    const row = m.rows.get(`${provider}-selected`);
    return row && !excluded?.has?.(row.id) ? { ...structuredClone(row), _connection: structuredClone(row) } : null;
  });
  m.noAuth = vi.fn(async (provider) => (provider === "duckduckgo-free" ? { connectionId: "ddg-selected", connectionName: "ddg-selected", provider } : provider === "pollinations" ? m.rows.get("pollinations-selected") : null));
  m.save = vi.fn(async () => true);
  calls = []; answers = [];
  vi.stubGlobal("fetch", vi.fn(async (url) => {
    calls.push(String(url));
    const answer = answers.shift();
    if (!answer) throw new Error(`closed network: ${url}`);
    return answer[1];
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); fs.rmSync(m.dir, { recursive: true, force: true }); });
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
    expect(response.status, response.headers.get("content-type")?.includes("text/event-stream") ? "stream response" : await response.clone().text()).toBe(p.status ?? 200);
    await p.verify(response);
    expect(calls).toHaveLength(expected.length);
    expected.forEach(([url], i) => {
      if (url instanceof RegExp) expect(calls[i]).toMatch(url);
      else expect(calls[i]).toBe(url);
    });
    if (p.status) {
      if (!p.credentialsUsed) expect(m.credentials).not.toHaveBeenCalled();
      expect(m.save).not.toHaveBeenCalled();
    }
  });
});

// The partial mock above must keep the adapter's real export surface. The
// frozen `refreshRuntime` is read at module scope by the app runtime, so a
// stubbed copy would silently disable the Antigravity lease exchange, the
// Codex refresh claim and the xAI token exchange behind it — and the whole
// file would not even collect.
describe("token-refresh adapter export surface", () => {
  it("keeps the real frozen refreshRuntime binding and the offline entrypoint stubs", async () => {
    const adapter = await import("../../src/sse/services/tokenRefresh.js");
    expect(Object.isFrozen(adapter.refreshRuntime)).toBe(true);
    expect(Object.keys(adapter.refreshRuntime).sort()).toEqual([
      "claimCodexRefreshAttempt",
      "exchangeAntigravityRefresh",
      "refreshXaiAccessToken",
    ]);
    for (const [name, port] of Object.entries(adapter.refreshRuntime)) {
      expect(typeof port, name).toBe("function");
      expect(vi.isMockFunction(port), name).toBe(false);
    }
    expect(adapter.runtimeOptions.runtime).toBe(adapter.refreshRuntime);
    // The entrypoints this suite must not execute stay stubbed and offline.
    expect(vi.isMockFunction(adapter.checkAndRefreshToken)).toBe(true);
    expect(vi.isMockFunction(adapter.updateProviderCredentials)).toBe(true);
    // The module-scope consumer observes the same binding, not a copy.
    const { chatCoreRuntime } = await import("../../src/sse/services/chatCoreRuntime.js");
    expect(chatCoreRuntime.refreshRuntime).toBe(adapter.refreshRuntime);
  });
});
