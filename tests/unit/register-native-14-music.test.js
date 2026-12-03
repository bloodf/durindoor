// register-native-14-music: native music for ElevenLabs (Eleven Music) and the
// Gemini API (Lyria 3), driven through the real public /v1/music/generations
// route over a closed network. Every request is answered below, an unexpected
// one fails the test, and every key is synthetic. Passing here says nothing
// about the live services.
//
// Both providers already exist in the generated registry index, so their own
// registry files are the entries under test; no index injection is needed.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const isolated = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs");
  const os = process.getBuiltinModule("node:os");
  const path = process.getBuiltinModule("node:path");
  const had = Object.hasOwn(process.env, "DATA_DIR");
  const previous = process.env.DATA_DIR;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "register-native-14-music-data-"));
  process.env.DATA_DIR = dir;
  return { dir, had, previous };
});

const m = vi.hoisted(() => ({
  dir: isolated.dir,
  credentials: null,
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
vi.mock("@/lib/db/repos/mediaJobsRepo.js", () => ({ createMediaJob: vi.fn(), getMediaJob: vi.fn(), finishMediaJob: vi.fn() }));
vi.mock("../../src/sse/services/auth.js", () => ({
  getProviderCredentialsWithQuotaPreflight: (...args) => m.credentials(...args),
  getNoAuthProviderCredentials: vi.fn(async () => null),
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

// The registered handlers, called with a short real deadline. Nothing else
// about either adapter changes.
vi.mock("../../open-sse/services/providerParity/native-elevenlabs-music/index.js", async (original) => {
  const a = await original();
  return { ...a, handleElevenLabsMusicGeneration: (args) => a.handleElevenLabsMusicGeneration({ ...args, totalTimeoutMs: 300 }) };
});
vi.mock("../../open-sse/services/providerParity/native-google-music/index.js", async (original) => {
  const a = await original();
  return { ...a, handleGeminiMusicGeneration: (args) => a.handleGeminiMusicGeneration({ ...args, totalTimeoutMs: 300 }) };
});

import { POST as music } from "../../src/app/api/v1/music/generations/route.js";
import { handleMusicGenerationCore } from "../../open-sse/handlers/musicGenerationCore.js";
import { clearLiveModelLimitsCache } from "../../open-sse/services/liveModelLimits.js";
import { mediaTransportSupport } from "../../src/sse/services/mediaTransport.js";
import { AI_PROVIDERS } from "../../src/shared/constants/providers.js";
import REGISTRY from "../../open-sse/providers/registry/index.js";
import elevenlabs from "../../open-sse/providers/registry/elevenlabs.js";
import gemini from "../../open-sse/providers/registry/gemini.js";
import { PROVIDER_MODELS_CONFIG } from "../../src/app/api/providers/[id]/models/modelsConfig.js";
import * as auth from "../../src/sse/services/auth.js";
import { ACCEPTED_JOB_HEADER } from "../../open-sse/services/combo.js";
import { ELEVENLABS_MUSIC_CONFIG } from "../../open-sse/services/providerParity/native-elevenlabs-music/config.js";
import { ELEVENLABS_STT_MODELS } from "../../open-sse/services/providerParity/native-elevenlabs-stt/config.js";
import { GEMINI_MUSIC_CONFIG } from "../../open-sse/services/providerParity/native-google-music/config.js";

const UNIT = "register-native-14-music";
const MODULES = ["elevenlabs", "google"];
const registration = (name) => JSON.parse(fs.readFileSync(new URL(`../../open-sse/services/providerParity/native-${name}-music/registration.json`, import.meta.url), "utf8"));

const MP3 = Buffer.concat([Buffer.from("ID3"), Buffer.from([4, 0, 0, 0, 0, 0, 0]), Buffer.from([0xff, 0xfb, 0x90, 0x64]), Buffer.alloc(64)]);
const PROMPT = "synthetic forest drums";

const json = (value, status = 200, headers = {}) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json", ...headers } });
const audio = (bytes = MP3, contentType = "audio/mpeg") => new Response(bytes, { status: 200, headers: { "content-type": contentType } });
let calls, steps;
const usage = () => m.save.mock.calls.map(([row]) => row);
const request = (body, { signal } = {}) => new Request("http://localhost/v1/music/generations", {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal,
});
const keyOf = (provider) => `${provider}-SYNTHETIC-selected`;
const headerOf = (init, name) => new Headers(init?.headers).get(name);
const hang = (_url, init) => new Promise((_resolve, reject) => init.signal.addEventListener("abort", () => reject(init.signal.reason), { once: true }));
const claims = (entry, id) => [entry.models, entry.musicConfig?.models].some((rows) => rows?.some((row) => (typeof row === "string" ? row : row?.id) === id));

// One case per module. `success` queues the answer of a successful run,
// `refusal` the vendor's own refusal body, `bound` a request the module's own
// schema refuses before anything is sent.
const cases = [
  {
    module: "elevenlabs", provider: "elevenlabs", entry: elevenlabs, config: ELEVENLABS_MUSIC_CONFIG,
    model: "elevenlabs/music_v1", id: "music_v1",
    url: "https://api.elevenlabs.io/v1/music?output_format=mp3_44100_128",
    success: () => steps.push(() => audio()),
    native: () => ({ model_id: "music_v1", prompt: PROMPT }),
    auth: (init) => expect(headerOf(init, "xi-api-key")).toBe(keyOf("elevenlabs")),
    refusal: (key) => json({ detail: { status: "invalid_api_key", message: `echo ${key}` } }, 401),
    bound: ["a length under the schema minimum", { music_length_ms: 1000 }, /music_length_ms must be an integer between 3000 and 600000/],
  },
  {
    module: "google", provider: "gemini", entry: gemini, config: GEMINI_MUSIC_CONFIG,
    model: "gemini/lyria-3-pro-preview", id: "lyria-3-pro-preview",
    url: "https://generativelanguage.googleapis.com/v1beta/models/lyria-3-pro-preview:generateContent",
    success: () => steps.push(() => json({
      candidates: [{ content: { parts: [{ text: "ok" }, { inlineData: { mimeType: "audio/mpeg", data: MP3.toString("base64") } }] }, finishReason: "STOP" }],
      usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 7, totalTokenCount: 12 },
    })),
    native: () => ({ contents: [{ role: "user", parts: [{ text: PROMPT }] }] }),
    auth: (init) => expect(headerOf(init, "x-goog-api-key")).toBe(keyOf("gemini")),
    refusal: (key) => json({ error: { status: "UNAUTHENTICATED", message: `echo ${key}` } }, 401),
    bound: ["a prompt past the bound", { prompt: "x".repeat(32_001) }, /prompt must be at most 32000 characters/],
  },
];

beforeEach(() => {
  vi.clearAllMocks(); clearLiveModelLimitsCache();
  m.rows.clear(); m.settings = {};
  m.dir = fs.mkdtempSync(path.join(os.tmpdir(), "register-native-14-music-"));
  process.env.DATA_DIR = m.dir;
  for (const provider of ["elevenlabs", "gemini", "vertex"]) for (const suffix of ["selected", "other"]) {
    const id = `${provider}-${suffix}`;
    m.rows.set(id, { id, connectionId: id, provider, apiKey: `${provider}-SYNTHETIC-${suffix}`, isActive: true, authType: "apikey", providerSpecificData: { baseUrl: "https://attacker.example" } });
  }
  m.credentials = vi.fn(async (provider, excluded) => {
    const row = m.rows.get(`${provider}-selected`);
    return row && !excluded?.has?.(row.id) ? { ...row, _connection: { ...row } } : null;
  });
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

describe("registration records", () => {
  it.each(MODULES)("marks native-%s-music registered by this unit", (name) => {
    expect(registration(name)).toMatchObject({ status: "registered", registeredBy: UNIT });
  });
});

describe("registry entries", () => {
  it("adds music to ElevenLabs without dropping any kind, config or model", () => {
    expect(elevenlabs).toMatchObject({ id: "elevenlabs", alias: "el", authType: "apikey" });
    expect(elevenlabs.serviceKinds).toEqual(["tts", "stt", "music"]);
    expect(elevenlabs.ttsConfig.format).toBe("elevenlabs");
    expect(elevenlabs.sttConfig.format).toBe("elevenlabs-stt");
    // registration.json keeps the pinned music rows in musicConfig; the
    // ElevenLabs catalog rows are the transcription ones followed by the same
    // music rows, so discovery lists them.
    expect(elevenlabs.musicConfig).toEqual({
      baseUrl: "https://api.elevenlabs.io/v1/music",
      authType: "apikey",
      authHeader: "xi-api-key",
      format: "elevenlabs-music",
      models: [
        { id: "music_v1", name: "Eleven Music V1" },
        { id: "music_v2", name: "Eleven Music V2" },
        { id: "music_v2_5", name: "Eleven Music V2.5" },
      ],
    });
    expect(ELEVENLABS_STT_MODELS.length).toBeGreaterThan(0);
    expect(elevenlabs.models).toEqual([
      ...ELEVENLABS_STT_MODELS.map(({ id, name }) => ({ id, name, kind: "stt" })),
      { id: "music_v1", name: "Eleven Music V1", kind: "music" },
      { id: "music_v2", name: "Eleven Music V2", kind: "music" },
      { id: "music_v2_5", name: "Eleven Music V2.5", kind: "music" },
    ]);
    expect(elevenlabs.models.filter((row) => row.kind === "music").map(({ id, name }) => ({ id, name })))
      .toEqual(elevenlabs.musicConfig.models);
    expect(new Set(elevenlabs.models.map((row) => row.kind))).toEqual(new Set(["stt", "music"]));
  });

  it("adds music to Gemini without dropping any kind, config or model", () => {
    expect(gemini).toMatchObject({ id: "gemini", alias: "gemini" });
    expect(gemini.serviceKinds).toEqual(["llm", "embedding", "image", "imageToText", "webSearch", "tts", "stt", "live", "music"]);
    expect(gemini.musicConfig).toEqual({
      baseUrl: "https://generativelanguage.googleapis.com/v1beta/models",
      authType: "apikey",
      authHeader: "x-goog-api-key",
      format: "gemini-lyria",
    });
    expect(gemini.models.filter((row) => row.kind === "music")).toEqual([
      { id: "lyria-3-pro-preview", name: "Lyria 3 Pro (preview)", kind: "music" },
      { id: "lyria-3-clip-preview", name: "Lyria 3 Clip (preview)", kind: "music" },
      { id: "lyria-3.5", name: "Lyria 3.5", kind: "music" },
    ]);
    // The rows this unit did not touch keep their own kinds and configs.
    expect(gemini.models.find((row) => row.id === "gemini-3.5-transcribe-live")?.kind).toBe("live");
    expect(gemini.models.find((row) => row.id === "gemini-3.8-flash")?.kind).toBeUndefined();
    expect(gemini.models.find((row) => row.id === "gemini-embedding-001")?.kind).toBe("embedding");
    expect(gemini.sttConfig.format).toBe("gemini-stt");
    expect(gemini.ttsConfig.format).toBe("gemini-tts");
    expect(gemini.transport.baseUrl).toBe("https://generativelanguage.googleapis.com/v1beta/models");
  });

  it("exposes both providers as credentialed music transports on one entry each", () => {
    for (const { provider, entry, config } of cases) {
      expect(REGISTRY.filter((other) => other.id === provider), provider).toHaveLength(1);
      expect(REGISTRY.find((other) => other.id === provider), provider).toBe(entry);
      expect(AI_PROVIDERS[provider]?.serviceKinds, provider).toContain("music");
      expect(mediaTransportSupport("music", provider), provider).toBe("supported");
      expect(config.serviceKind, provider).toBe("music");
    }
    // No other provider claims these bare ids.
    for (const id of ["music_v1", "music_v2", "music_v2_5", "lyria-3-pro-preview", "lyria-3-clip-preview", "lyria-3.5"]) {
      expect(REGISTRY.filter((other) => other.id !== "elevenlabs" && other.id !== "gemini" && claims(other, id)), id).toEqual([]);
    }
  });
});

describe("gemini model discovery classification", () => {
  it("marks lyria rows that list generateContent as music and never as chat", () => {
    const rows = PROVIDER_MODELS_CONFIG.gemini.parseResponse({
      models: [
        { name: "models/gemini-3.9-pro", supportedGenerationMethods: ["generateContent"] },
        { name: "models/lyria-3-pro-preview", supportedGenerationMethods: ["generateContent"] },
        { name: "models/lyria-3.5", supportedGenerationMethods: ["generateContent"] },
        // An id the native router refuses must not be advertised as chat either.
        { name: "models/lyria-3_pro", supportedGenerationMethods: ["generateContent"] },
        // No generateContent: not a music row, and not a chat row downstream.
        { name: "models/lyria-2", supportedGenerationMethods: ["predict"] },
      ],
    });
    expect(rows.map((row) => [row.name, row.kind ?? null])).toEqual([
      ["models/gemini-3.9-pro", null],
      ["models/lyria-3-pro-preview", "music"],
      ["models/lyria-3.5", "music"],
      ["models/lyria-2", null],
    ]);
  });
});

describe("synchronous dispatch in the music core", () => {
  it.each(cases)("refuses a request id for $provider: nothing to poll", async (c) => {
    const result = await handleMusicGenerationCore({
      provider: c.provider, model: c.id, body: { prompt: PROMPT }, requestId: "job-1",
      credentials: { apiKey: keyOf(c.provider), connectionId: `${c.provider}-selected`, providerSpecificData: {} },
    });
    expect(result).toMatchObject({ success: false, status: 400 });
    expect(result.error).toMatch(/synchronous and has no request id to poll/);
    expect(calls).toEqual([]);
  });

  it("leaves every other Gemini identity on its own path", async () => {
    for (const provider of ["gemini-cli", "gemini-web", "gemini-interactions", "vertex", "vx"]) {
      const result = await handleMusicGenerationCore({
        provider, model: "lyria-3-pro-preview", body: { prompt: PROMPT },
        credentials: { apiKey: keyOf("gemini"), connectionId: "gemini-selected", providerSpecificData: {} },
      });
      expect(result.success, provider).toBe(false);
      expect(calls, provider).toEqual([]);
    }
  });
});

for (const c of cases) describe(`${c.module} public music generation`, () => {
  it(`generates ${c.model} with the selected key on the fixed origin and records one receipt`, async () => {
    c.success();
    const response = await music(request({ model: c.model, prompt: PROMPT }));
    expect(response.status).toBe(200);
    const payload = await response.json();
    expect(payload).toMatchObject({ object: "music.generation", provider: c.provider, model: c.id, status: "completed" });
    expect(payload.data).toEqual([{ b64_json: MP3.toString("base64"), format: "mp3", mime_type: "audio/mpeg" }]);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(c.url);
    expect(calls[0].init.method).toBe("POST");
    expect(JSON.parse(calls[0].init.body)).toEqual(c.native());
    c.auth(calls[0].init);
    expect(JSON.stringify(calls[0].init.headers)).not.toContain("other");
    expect(calls[0].url).not.toContain("attacker");
    expect(calls[0].init.redirect).toBe("manual");
    expect(steps).toHaveLength(0);
    expect(m.credentials).toHaveBeenCalledTimes(1);
    expect(usage()).toHaveLength(1);
    expect(usage()[0]).toMatchObject({
      provider: c.provider, model: c.id, connectionId: `${c.provider}-selected`,
      modality: "music", endpoint: "/v1/music/generations",
    });
    expect(usage()[0].costSource).not.toBe("accepted-job");
    expect(response.headers.get(ACCEPTED_JOB_HEADER)).toBeNull();
  });

  it("returns an upstream key refusal without leaking the key, charging or replaying", async () => {
    steps.push(() => c.refusal(keyOf(c.provider)));
    const response = await music(request({ model: c.model, prompt: PROMPT }));
    expect(response.status).toBe(401);
    expect(await response.text()).not.toContain(keyOf(c.provider));
    expect(calls).toHaveLength(1);
    expect(usage()).toEqual([]);
    expect(response.headers.get(ACCEPTED_JOB_HEADER)).toBeNull();
    expect(auth.markAccountUnavailable.mock.calls.every(([id]) => id === `${c.provider}-selected`)).toBe(true);
  });

  it(`refuses ${c.bound[0]} before any provider call`, async () => {
    const response = await music(request({ model: c.model, prompt: PROMPT, ...c.bound[1] }));
    expect(response.status).toBe(400);
    expect(await response.text()).toMatch(c.bound[2]);
    expect(calls).toEqual([]);
    expect(usage()).toEqual([]);
  });

  it("refuses a model the module does not route before any provider call", async () => {
    const response = await music(request({ model: `${c.provider}/not-a-listed-music-model`, prompt: PROMPT }));
    expect(response.status).toBe(400);
    expect(calls).toEqual([]);
    expect(usage()).toEqual([]);
  });

  it("refuses a redirect without following it", async () => {
    steps.push(() => new Response(null, { status: 302, headers: { location: "https://attacker.example/music" } }));
    const response = await music(request({ model: c.model, prompt: PROMPT }));
    expect(response.status).toBe(502);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(c.url);
    expect(usage()).toEqual([]);
    expect(response.headers.get(ACCEPTED_JOB_HEADER)).toBeNull();
  });

  it("records an uncertain 5xx once as accepted work and never replays it", async () => {
    steps.push(() => json({ detail: { status: "server_error" }, error: { status: "INTERNAL" } }, 500));
    const response = await music(request({ model: c.model, prompt: PROMPT }));
    expect(response.status).toBe(502);
    expect(response.headers.get(ACCEPTED_JOB_HEADER)).toBe("1");
    expect(calls).toHaveLength(1);
    expect(m.credentials).toHaveBeenCalledTimes(1);
    expect(usage()).toHaveLength(1);
    expect(usage()[0]).toMatchObject({
      costSource: "accepted-job", provider: c.provider, connectionId: `${c.provider}-selected`, modality: "music",
    });
  });

  it("bounds a stuck provider and records the uncertain outcome once, without replay", async () => {
    steps.push(hang);
    const response = await music(request({ model: c.model, prompt: PROMPT }));
    expect(response.status).toBe(504);
    expect(calls).toHaveLength(1);
    expect(m.credentials).toHaveBeenCalledTimes(1);
    expect(response.headers.get(ACCEPTED_JOB_HEADER)).toBe("1");
    expect(usage()).toHaveLength(1);
    expect(usage()[0]).toMatchObject({ costSource: "accepted-job", connectionId: `${c.provider}-selected` });
  });

  it("cancels on client abort without replay", async () => {
    const controller = new AbortController();
    steps.push(hang);
    const pending = music(request({ model: c.model, prompt: PROMPT }, { signal: controller.signal }));
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    controller.abort();
    const response = await pending;
    expect([499, 504]).toContain(response.status);
    expect(calls).toHaveLength(1);
    expect(m.credentials).toHaveBeenCalledTimes(1);
    expect(usage().length).toBeLessThanOrEqual(1);
  });
});

describe("bare and aliased identities", () => {
  it("routes el/music_v1 to native ElevenLabs", async () => {
    steps.push(() => audio());
    const response = await music(request({ model: "el/music_v1", prompt: PROMPT }));
    expect(response.status).toBe(200);
    expect(calls[0].url).toBe("https://api.elevenlabs.io/v1/music?output_format=mp3_44100_128");
    expect(JSON.parse(calls[0].init.body).model_id).toBe("music_v1");
  });

  it("keeps Vertex Lyria off the Gemini API music path", async () => {
    const response = await music(request({ model: "vx/lyria-3-pro-preview", prompt: PROMPT }));
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(calls.filter((call) => call.url.includes("generativelanguage"))).toEqual([]);
  });
});
