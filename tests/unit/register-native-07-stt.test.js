// register-native-07-stt: native transcription for ElevenLabs, Gladia, Gemini
// Live, Mistral, OpenRouter, Rev AI and Speechmatics, driven through the real
// public /v1/audio/transcriptions route over a closed network. Every request is
// answered below, an unexpected one fails the test, and every key is
// synthetic. Passing here says nothing about the live services.
//
// The generated registry index is written by register-native-generated after
// every registration unit, so the three new providers (gladia, rev-ai,
// speechmatics) are injected into it here from their own registry files; the
// four existing providers come from the real index.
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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "register-native-07-stt-data-"));
  process.env.DATA_DIR = dir;
  return { dir, had, previous };
});

const m = vi.hoisted(() => ({
  dir: isolated.dir,
  credentials: null,
  save: null,
  settings: {},
  rows: new Map(),
  live: { sockets: [], connect: null, script: null },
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

// The three new provider files, appended behind every existing entry (as the
// generated index will order them), seen by this test only.
vi.mock("../../open-sse/providers/registry/index.js", async (original) => {
  const actual = await original();
  const added = await Promise.all(["gladia", "rev-ai", "speechmatics"].map(async (id) => (await import(`../../open-sse/providers/registry/${id}.js`)).default));
  return { ...actual, default: [...actual.default.filter((entry) => !added.some((a) => a.id === entry.id)), ...added] };
});

// The registered default instances, rebuilt with short real deadlines and no
// poll wait. Nothing else about the adapters changes.
vi.mock("../../open-sse/services/providerParity/native-elevenlabs-stt/index.js", async (original) => {
  const a = await original();
  return { ...a, elevenLabsSttAdapter: a.createElevenLabsSttAdapter({ timeoutMs: 300 }) };
});
vi.mock("../../open-sse/services/providerParity/native-gladia-stt/index.js", async (original) => {
  const a = await original();
  return { ...a, gladiaSttAdapter: a.createGladiaSttAdapter({ totalTimeoutMs: 300, callTimeoutMs: 300, pollCallTimeoutMs: 300, pollWindowMs: 300, pollIntervalMs: 0, wait: async () => {} }) };
});
vi.mock("../../open-sse/services/providerParity/native-mistral-stt/index.js", async (original) => {
  const a = await original();
  return { ...a, mistralSttAdapter: a.createMistralSttAdapter({ timeoutMs: 300 }) };
});
vi.mock("../../open-sse/services/providerParity/native-openrouter-stt/index.js", async (original) => {
  const a = await original();
  return { ...a, openrouterSttAdapter: a.createOpenRouterSttAdapter({ timeoutMs: 300 }) };
});
vi.mock("../../open-sse/services/providerParity/native-revai-stt/index.js", async (original) => {
  const a = await original();
  return { ...a, revaiSttAdapter: a.createRevaiSttAdapter({ totalTimeoutMs: 300, callTimeoutMs: 300, pollIntervalMs: 0, wait: async () => {} }) };
});
vi.mock("../../open-sse/services/providerParity/native-speechmatics-stt/index.js", async (original) => {
  const a = await original();
  return { ...a, speechmaticsSttAdapter: a.createSpeechmaticsSttAdapter({ totalTimeoutMs: 300, callTimeoutMs: 300, pollIntervalMs: 0, wait: async () => {} }) };
});
// Gemini Live speaks WebSocket: an in-process fake server stands in for the
// socket; the HTTP fetch stub below still refuses every other request.
vi.mock("../../open-sse/services/providerParity/native-google-stt/index.js", async (original) => {
  const a = await original();
  class FakeSocket {
    constructor(url, options) {
      Object.assign(this, { url, options, readyState: 0, OPEN: 1, bufferedAmount: 0, sent: [], listeners: {} });
      m.live.sockets.push(this);
      queueMicrotask(() => (m.live.connect ?? ((s) => s.accept()))(this));
    }
    on(name, fn) { this.listeners[name] = fn; }
    accept() { this.readyState = 1; this.onopen?.(); }
    reject(statusCode, headers = {}) { this.listeners["unexpected-response"]?.({}, { statusCode, headers, resume() {} }); }
    push(value) { if (this.readyState === 1) this.onmessage?.({ data: Buffer.from(JSON.stringify(value)) }); }
    send(text) {
      if (this.readyState !== 1) throw new Error("not open");
      const frame = JSON.parse(text);
      this.sent.push(frame);
      queueMicrotask(() => m.live.script?.(this, frame));
    }
    close() { this.readyState = 3; }
    terminate() { this.readyState = 3; }
  }
  return { ...a, geminiLiveConvertingSttAdapter: a.createGeminiLiveConvertingSttAdapter({ WebSocketImpl: FakeSocket, timeoutMs: 300, socketOptions: { settleMs: 0, graceMs: 10_000 } }) };
});

import { POST as transcriptions } from "../../src/app/api/v1/audio/transcriptions/route.js";
import { POST as translations } from "../../src/app/api/v1/audio/translations/route.js";
import { clearLiveModelLimitsCache } from "../../open-sse/services/liveModelLimits.js";
import { mediaTransportSupport } from "../../src/sse/services/mediaTransport.js";
import { supportsSttTranslation } from "../../open-sse/handlers/sttCore.js";
import { AI_PROVIDERS } from "../../src/shared/constants/providers.js";
import REGISTRY from "../../open-sse/providers/registry/index.js";
import elevenlabs from "../../open-sse/providers/registry/elevenlabs.js";
import gladia from "../../open-sse/providers/registry/gladia.js";
import gemini from "../../open-sse/providers/registry/gemini.js";
import mistral from "../../open-sse/providers/registry/mistral.js";
import openrouter from "../../open-sse/providers/registry/openrouter.js";
import revai from "../../open-sse/providers/registry/rev-ai.js";
import speechmatics from "../../open-sse/providers/registry/speechmatics.js";
import * as auth from "../../src/sse/services/auth.js";
import { ACCEPTED_JOB_HEADER } from "../../open-sse/services/combo.js";
import { ELEVENLABS_STT_CONFIG, ELEVENLABS_STT_MODELS } from "../../open-sse/services/providerParity/native-elevenlabs-stt/index.js";
import { GLADIA_PROVIDER_DEFINITION, GLADIA_STT_MODELS } from "../../open-sse/services/providerParity/native-gladia-stt/index.js";
import { GEMINI_LIVE_STT_MODELS } from "../../open-sse/services/providerParity/native-google-stt/index.js";
import { MISTRAL_STT_CONFIG, MISTRAL_STT_MODELS } from "../../open-sse/services/providerParity/native-mistral-stt/index.js";
import { OPENROUTER_STT_CONFIG, OPENROUTER_STT_MODELS } from "../../open-sse/services/providerParity/native-openrouter-stt/index.js";
import { REVAI_PROVIDER_DEFINITION, REVAI_STT_MODELS } from "../../open-sse/services/providerParity/native-revai-stt/index.js";
import { SPEECHMATICS_PROVIDER_DEFINITION, SPEECHMATICS_STT_MODELS } from "../../open-sse/services/providerParity/native-speechmatics-stt/index.js";

const UNIT = "register-native-07-stt";
const MODULES = ["elevenlabs", "gladia", "google", "mistral", "openrouter", "revai", "speechmatics"];
const registration = (name) => JSON.parse(fs.readFileSync(new URL(`../../open-sse/services/providerParity/native-${name}-stt/registration.json`, import.meta.url), "utf8"));

/** A 16 kHz, 16-bit, mono PCM WAV: every adapter (Gemini Live included) accepts it as is. */
function wav(pcmBytes = 6400) {
  const fmt = Buffer.alloc(24);
  fmt.write("fmt ", 0, "ascii");
  fmt.writeUInt32LE(16, 4);
  fmt.writeUInt16LE(1, 8);
  fmt.writeUInt16LE(1, 10);
  fmt.writeUInt32LE(16000, 12);
  fmt.writeUInt32LE(32000, 16);
  fmt.writeUInt16LE(2, 20);
  fmt.writeUInt16LE(16, 22);
  const pcm = Buffer.alloc(pcmBytes, 3);
  const dataHeader = Buffer.alloc(8);
  dataHeader.write("data", 0, "ascii");
  dataHeader.writeUInt32LE(pcmBytes, 4);
  const body = Buffer.concat([Buffer.from("WAVE"), fmt, dataHeader, pcm]);
  const head = Buffer.alloc(8);
  head.write("RIFF", 0, "ascii");
  head.writeUInt32LE(body.length, 4);
  return Buffer.concat([head, body]);
}
const AUDIO = wav();

const json = (value, status = 200, headers = {}) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json", ...headers } });
const text = (value) => new Response(value, { status: 200, headers: { "content-type": "text/plain" } });
let calls, steps;
const usage = () => m.save.mock.calls.map(([row]) => row);
const multipart = (fields, { signal } = {}) => {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.append(key, value);
  form.append("file", new Blob([AUDIO], { type: "audio/wav" }), "clip.wav");
  return new Request("http://localhost/v1/audio/transcriptions", { method: "POST", body: form, signal });
};
const keyOf = (provider) => `${provider}-SYNTHETIC-selected`;
const headerOf = (init, name) => new Headers(init?.headers).get(name);

/** Gemini Live documented happy path: setupComplete, transcription, turnComplete. */
const liveHappy = (socket, frame) => {
  if (frame.setup) return socket.push({ setupComplete: {} });
  if (frame.realtimeInput?.audioStreamEnd) {
    socket.push({ serverContent: { inputTranscription: { text: "hello" } } });
    socket.push({ serverContent: { turnComplete: true } });
  }
};

// One case per module. `success` queues every answer of a successful run;
// `refuse` queues the vendor's first-call refusal; `auth` checks the sent key.
const cases = [
  {
    module: "elevenlabs", provider: "elevenlabs", entry: elevenlabs, rows: ELEVENLABS_STT_MODELS, model: "el/scribe_v2",
    success: () => steps.push(() => json({ text: "hello", language_code: "en", words: [] })),
    first: { url: "https://api.elevenlabs.io/v1/speech-to-text", method: "POST" },
    auth: (init) => expect(headerOf(init, "xi-api-key")).toBe(keyOf("elevenlabs")),
  },
  {
    module: "gladia", provider: "gladia", entry: gladia, rows: GLADIA_STT_MODELS, model: "gladia/solaria-1",
    success: () => steps.push(
      () => json({ audio_url: "https://api.gladia.io/file/audio-1" }),
      (_url, init) => {
        expect(JSON.parse(init.body)).toEqual({ audio_url: "https://api.gladia.io/file/audio-1", model: "solaria-1" });
        return json({ id: "g-1", result_url: "https://api.gladia.io/v2/pre-recorded/g-1" });
      },
      (url) => {
        expect(url).toBe("https://api.gladia.io/v2/pre-recorded/g-1");
        return json({ status: "done", result: { transcription: { full_transcript: "hello" } } });
      },
    ),
    first: { url: "https://api.gladia.io/v2/upload", method: "POST" },
    auth: (init) => expect(headerOf(init, "x-gladia-key")).toBe(keyOf("gladia")),
  },
  {
    module: "google", provider: "gemini", entry: gemini, rows: GEMINI_LIVE_STT_MODELS, model: "gemini/gemini-3.5-transcribe-live", live: true,
    success: () => { m.live.script = liveHappy; },
  },
  {
    module: "mistral", provider: "mistral", entry: mistral, rows: MISTRAL_STT_MODELS, model: "mistral/voxtral-mini-latest",
    success: () => steps.push(() => json({ text: "hello", usage: { prompt_audio_seconds: 1 } })),
    first: { url: "https://api.mistral.ai/v1/audio/transcriptions", method: "POST" },
    auth: (init) => expect(headerOf(init, "authorization")).toBe(`Bearer ${keyOf("mistral")}`),
  },
  {
    module: "openrouter", provider: "openrouter", entry: openrouter, rows: OPENROUTER_STT_MODELS, model: "openrouter/openai/whisper-1",
    success: () => steps.push((_url, init) => {
      expect(JSON.parse(init.body)).toMatchObject({ model: "openai/whisper-1", input_audio: { data: AUDIO.toString("base64"), format: "wav" } });
      return json({ text: "hello" });
    }),
    first: { url: "https://openrouter.ai/api/v1/audio/transcriptions", method: "POST" },
    auth: (init) => expect(headerOf(init, "authorization")).toBe(`Bearer ${keyOf("openrouter")}`),
  },
  {
    module: "revai", provider: "rev-ai", entry: revai, rows: REVAI_STT_MODELS, model: "revai/machine",
    success: () => steps.push(
      (_url, init) => {
        expect(init.body.get("options")).toBe(JSON.stringify({ transcriber: "machine" }));
        return json({ id: "r-1", status: "in_progress" });
      },
      (url) => {
        expect(url).toBe("https://api.rev.ai/speechtotext/v1/jobs/r-1");
        return json({ id: "r-1", status: "transcribed", duration_seconds: 1 });
      },
      (url) => {
        expect(url).toBe("https://api.rev.ai/speechtotext/v1/jobs/r-1/transcript");
        return text("hello");
      },
    ),
    first: { url: "https://api.rev.ai/speechtotext/v1/jobs", method: "POST" },
    auth: (init) => expect(headerOf(init, "authorization")).toBe(`Bearer ${keyOf("rev-ai")}`),
  },
  {
    module: "speechmatics", provider: "speechmatics", entry: speechmatics, rows: SPEECHMATICS_STT_MODELS, model: "sm/enhanced",
    success: () => steps.push(
      (_url, init) => {
        expect(JSON.parse(init.body.get("config"))).toEqual({ type: "transcription", transcription_config: { language: "auto", operating_point: "enhanced" } });
        return json({ id: "s-1" });
      },
      (url) => {
        expect(url).toBe("https://asr.api.speechmatics.com/v2/jobs/s-1");
        return json({ job: { status: "done", duration: 1 } });
      },
      (url) => {
        expect(url).toBe("https://asr.api.speechmatics.com/v2/jobs/s-1/transcript?format=txt");
        return text("hello");
      },
    ),
    first: { url: "https://asr.api.speechmatics.com/v2/jobs", method: "POST" },
    auth: (init) => expect(headerOf(init, "authorization")).toBe(`Bearer ${keyOf("speechmatics")}`),
  },
];

beforeEach(() => {
  vi.clearAllMocks(); clearLiveModelLimitsCache();
  m.rows.clear(); m.settings = {};
  m.live.sockets = []; m.live.connect = null; m.live.script = null;
  m.dir = fs.mkdtempSync(path.join(os.tmpdir(), "register-native-07-stt-"));
  process.env.DATA_DIR = m.dir;
  for (const { provider } of cases) for (const suffix of ["selected", "other"]) {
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
  it.each(MODULES)("marks native-%s-stt registered by this unit", (name) => {
    expect(registration(name)).toMatchObject({ status: "registered", registeredBy: UNIT });
  });
});

describe("registry entries", () => {
  it("adds stt to the existing providers without dropping any kind, config or model", () => {
    expect(elevenlabs).toMatchObject({ id: "elevenlabs", alias: "el", authType: "apikey" });
    // register-native-14-music appended "music" behind the kinds this unit registered.
    expect(elevenlabs.serviceKinds).toEqual(["tts", "stt", "music"]);
    expect(elevenlabs.ttsConfig.format).toBe("elevenlabs");
    expect(elevenlabs.sttConfig).toEqual({ ...ELEVENLABS_STT_CONFIG, translationModels: [] });
    expect(elevenlabs.sttConfig.yieldToBareIds).toBe(true);

    expect(mistral.serviceKinds).toEqual(["llm", "imageToText", "embedding", "stt", "ocr"]);
    expect(mistral.embeddingConfig).toBeTruthy();
    expect(mistral.transport.baseUrl).toBe("https://api.mistral.ai/v1/chat/completions");
    expect(mistral.sttConfig).toEqual({ ...MISTRAL_STT_CONFIG, translationModels: [] });

    // register-native-11-video appends "video" behind the kinds above.
    expect(openrouter.serviceKinds).toEqual(["llm", "embedding", "tts", "imageToText", "rerank", "systemone", "stt", "video"]);
    expect(openrouter.ttsConfig).toBeTruthy();
    expect(openrouter.sttConfig).toEqual({ ...OPENROUTER_STT_CONFIG, supportedFormats: [...OPENROUTER_STT_CONFIG.supportedFormats], translationModels: [] });

    // Gemini keeps its stt kind and gemini-stt transport; the Live row stays kind live.
    // register-native-14-music appended "music" behind the kinds this unit registered.
    expect(gemini.serviceKinds).toEqual(["llm", "embedding", "image", "imageToText", "webSearch", "tts", "stt", "live", "music"]);
    expect(gemini.sttConfig.format).toBe("gemini-stt");
    expect(gemini.models.find((row) => row.id === "gemini-3.5-transcribe-live")?.kind).toBe("live");
    expect(gemini.sttConfig.models.map((row) => row.id)).toEqual(["gemini-3.5-transcribe", "gemini-3.5-transcribe-live", "gemini-2.5-pro", "gemini-2.5-flash", "gemini-2.5-flash-lite"]);
  });

  it.each([
    [elevenlabs, ELEVENLABS_STT_MODELS], [mistral, MISTRAL_STT_MODELS], [openrouter, OPENROUTER_STT_MODELS],
    [gladia, GLADIA_STT_MODELS], [revai, REVAI_STT_MODELS], [speechmatics, SPEECHMATICS_STT_MODELS],
  ])("lists every staged stt model row on %#", (entry, rows) => {
    expect(entry.models).toEqual(expect.arrayContaining(rows.map(({ id, name }) => ({ id, name, kind: "stt" }))));
    expect(supportsSttTranslation(entry.sttConfig, rows[0].id)).toBe(false);
  });

  it.each([
    [gladia, GLADIA_PROVIDER_DEFINITION, GLADIA_STT_MODELS],
    [revai, REVAI_PROVIDER_DEFINITION, REVAI_STT_MODELS],
    [speechmatics, SPEECHMATICS_PROVIDER_DEFINITION, SPEECHMATICS_STT_MODELS],
  ])("adds the new provider %# from its staged definition", (entry, def, rows) => {
    expect(entry).toMatchObject({ id: def.id, alias: def.alias, category: "apikey", authType: "apikey", serviceKinds: ["stt"] });
    expect(entry.aliases ?? []).toEqual([...(def.aliases ?? [])]);
    expect(entry.sttConfig).toEqual({ ...def.sttConfig, translationModels: [] });
    expect(entry.models).toEqual(rows.map(({ id, name }) => ({ id, name, kind: "stt" })));
    expect(entry.oauth).toBeUndefined();
    // No id or alias collision with an existing provider.
    const names = [entry.id, entry.alias, ...(entry.aliases ?? [])];
    const others = REGISTRY.filter((other) => other.id !== entry.id);
    expect(others.some((other) => names.some((name) => other.id === name || other.alias === name || other.aliases?.includes(name)))).toBe(false);
  });

  it("exposes every module's provider as a credentialed stt transport", () => {
    for (const { provider } of cases) {
      expect(AI_PROVIDERS[provider]?.serviceKinds, provider).toContain("stt");
      expect(mediaTransportSupport("stt", provider), provider).toBe("supported");
    }
  });
});

for (const c of cases) describe(`${c.module} public transcription`, () => {
  it(`transcribes ${c.model} with the selected key on the fixed origin and records one receipt`, async () => {
    c.success();
    const response = await transcriptions(multipart({ model: c.model }));
    expect(response.status).toBe(200);
    expect(await response.text()).toContain("hello");
    if (c.live) {
      expect(m.live.sockets).toHaveLength(1);
      expect(m.live.sockets[0].url).toBe("wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent");
      expect(m.live.sockets[0].options.headers).toEqual({ "x-goog-api-key": keyOf("gemini") });
      expect(calls).toEqual([]);
    } else {
      expect(calls[0].url).toBe(c.first.url);
      expect(calls[0].init.method).toBe(c.first.method);
      for (const call of calls) {
        c.auth(call.init);
        expect(JSON.stringify(call.init.headers)).not.toContain("other");
        expect(call.url).not.toContain("attacker");
        expect(call.init.redirect).toBe("manual");
      }
      expect(steps).toHaveLength(0);
    }
    expect(m.credentials).toHaveBeenCalledTimes(1);
    expect(usage()).toHaveLength(1);
    expect(usage()[0]).toMatchObject({ provider: c.provider, connectionId: `${c.provider}-selected`, modality: "stt", endpoint: "/v1/audio/transcriptions" });
    expect(usage()[0].costSource).not.toBe("accepted-job");
  });

  it("returns an upstream key refusal without leaking the key, charging or replaying", async () => {
    if (c.live) m.live.connect = (socket) => socket.reject(401);
    else steps.push(() => json({ error: { message: `echo ${keyOf(c.provider)}` } }, 401));
    const response = await transcriptions(multipart({ model: c.model }));
    expect(response.status).toBe(401);
    expect(await response.text()).not.toContain(keyOf(c.provider));
    expect(c.live ? m.live.sockets.length : calls.length).toBe(1);
    expect(usage()).toEqual([]);
    expect(response.headers.get(ACCEPTED_JOB_HEADER)).toBeNull();
    expect(auth.markAccountUnavailable.mock.calls.every((args) => args[0] === `${c.provider}-selected`)).toBe(true);
  });

  it.each([
    ["an unsupported response_format", { response_format: "srt" }],
    // Gemini keeps its other ids on the existing gemini-stt transport, so the
    // Live adapter's own refusal is proved with a field it refuses instead.
    c.live
      ? ["a field the Live adapter refuses", { timestamp_granularities: "word" }]
      : ["an unlisted model", { model: `${c.model.split("/")[0]}/not-a-listed-stt-model` }],
  ])("refuses %s before any provider call", async (_name, extra) => {
    const response = await transcriptions(multipart({ model: c.model, ...extra }));
    expect(response.status).toBe(400);
    expect(calls).toEqual([]);
    expect(m.live.sockets).toEqual([]);
    expect(usage()).toEqual([]);
  });

  it("refuses translations before any provider call", async () => {
    const response = await translations(multipart({ model: c.model }));
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(response.status).toBeLessThan(500);
    expect(calls).toEqual([]);
    expect(m.live.sockets).toEqual([]);
    expect(usage()).toEqual([]);
  });

  it("bounds a stuck provider and records the uncertain outcome once, without replay", async () => {
    if (c.live) {
      m.live.script = (socket, frame) => { if (frame.setup) socket.push({ setupComplete: {} }); };
    } else {
      steps.push((_url, init) => new Promise((_resolve, reject) => init.signal.addEventListener("abort", () => reject(init.signal.reason), { once: true })));
    }
    const response = await transcriptions(multipart({ model: c.model }));
    expect(response.status).toBeGreaterThanOrEqual(500);
    expect(c.live ? m.live.sockets.length : calls.length).toBe(1);
    expect(m.credentials).toHaveBeenCalledTimes(1);
    // Upload-only work (Gladia) is not billable; every other stall left audio with the vendor.
    if (c.module === "gladia") {
      expect(usage()).toEqual([]);
    } else {
      expect(response.headers.get(ACCEPTED_JOB_HEADER)).toBe("1");
      expect(usage()).toHaveLength(1);
      expect(usage()[0]).toMatchObject({ costSource: "accepted-job", connectionId: `${c.provider}-selected` });
    }
  });

  it("cancels on client abort without replay", async () => {
    const controller = new AbortController();
    if (c.live) {
      m.live.script = (socket, frame) => { if (frame.setup) socket.push({ setupComplete: {} }); };
    } else {
      steps.push((_url, init) => new Promise((_resolve, reject) => init.signal.addEventListener("abort", () => reject(init.signal.reason), { once: true })));
    }
    const pending = transcriptions(multipart({ model: c.model }, { signal: controller.signal }));
    await vi.waitFor(() => expect(c.live ? m.live.sockets.length : calls.length).toBe(1));
    controller.abort();
    const response = await pending;
    expect([499, 504]).toContain(response.status);
    expect(c.live ? m.live.sockets.length : calls.length).toBe(1);
    expect(m.credentials).toHaveBeenCalledTimes(1);
    expect(usage().length).toBeLessThanOrEqual(1);
  });
});

describe("bare and aliased identities", () => {
  it("routes el/scribe_v1 to native ElevenLabs", async () => {
    steps.push(() => json({ text: "hello", words: [] }));
    const response = await transcriptions(multipart({ model: "el/scribe_v1" }));
    expect(response.status).toBe(200);
    expect(calls[0].url).toBe("https://api.elevenlabs.io/v1/speech-to-text");
    expect(calls[0].init.body.get("model_id")).toBe("scribe_v1");
  });

  it("keeps the exact bare KIE id elevenlabs/speech-to-text on KIE, not native ElevenLabs", async () => {
    for (const suffix of ["selected", "other"]) {
      const id = `kie-${suffix}`;
      m.rows.set(id, { id, connectionId: id, provider: "kie", apiKey: `kie-SYNTHETIC-${suffix}`, isActive: true, authType: "apikey" });
    }
    steps.push(() => json({ code: 401, msg: "denied" }, 401));
    const response = await transcriptions(multipart({ model: "elevenlabs/speech-to-text" }));
    expect(response.status).toBe(401);
    expect(calls).toHaveLength(1);
    expect(new URL(calls[0].url).origin).toBe("https://api.kie.ai");
    expect(headerOf(calls[0].init, "authorization")).toBe("Bearer kie-SYNTHETIC-selected");
    expect(m.credentials.mock.calls[0][0]).toBe("kie");
    expect(usage()).toEqual([]);
  });

  it.each([["elevenlabs/scribe_v1"], ["el/scribe_v2"]])("keeps ElevenLabs' own row %s native", async (model) => {
    steps.push(() => json({ text: "hello", words: [] }));
    const response = await transcriptions(multipart({ model }));
    expect(response.status).toBe(200);
    expect(calls[0].url).toBe("https://api.elevenlabs.io/v1/speech-to-text");
  });

  it.each([["rev-ai/fusion", "fusion"], ["speechmatics/enhanced", "enhanced"]])("routes the canonical id %s like its alias", async (model, id) => {
    const response = await transcriptions(multipart({ model, response_format: "srt" }));
    // The refusal comes from the native adapter: it names the response format, not a missing provider.
    expect(response.status).toBe(400);
    expect(await response.text()).not.toMatch(/does not support STT|No credentials/);
    expect(id).toBeTruthy();
  });
});
