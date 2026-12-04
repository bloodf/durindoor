// register-wave2-tts-stt: native speech and transcription for Grok CLI
// (OAuth), NanoGPT, Pollinations and Soniox, driven through the real public
// /v1/audio/speech and /v1/audio/transcriptions routes over a closed network.
// Every request is answered below, an unexpected one fails the test, and every
// credential is synthetic. Passing here says nothing about the live services.
//
// The generated registry index is written by a later unit, so the one NEW
// provider (soniox) is appended to it here from its own registry file exactly
// as the generator will add it; the three existing providers come from the
// real index.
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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "register-wave2-tts-stt-data-"));
  process.env.DATA_DIR = dir;
  return { dir, had, previous };
});

const m = vi.hoisted(() => ({
  dir: isolated.dir,
  credentials: null,
  noAuth: null,
  refresh: null,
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
  checkAndRefreshToken: vi.fn(async (...args) => m.refresh(...args)),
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

// Soniox is a NEW provider: appended behind every existing entry, as the
// generated index will order it, seen by this test only.
vi.mock("../../open-sse/providers/registry/index.js", async (original) => {
  const actual = await original();
  const { default: soniox } = await import("../../open-sse/providers/registry/soniox.js");
  return { ...actual, default: [...actual.default.filter((entry) => entry.id !== soniox.id), soniox] };
});

// The registered default instances, rebuilt with short real deadlines and no
// poll wait. Nothing else about the adapters changes.
vi.mock("../../open-sse/services/providerParity/native-grok-cli-tts-stt/index.js", async (original) => {
  const a = await original();
  return { ...a, grokCliTtsAdapter: a.createGrokCliTtsAdapter({ timeoutMs: 300 }), grokCliSttAdapter: a.createGrokCliSttAdapter({ timeoutMs: 300 }) };
});
vi.mock("../../open-sse/services/providerParity/native-nanogpt-tts-stt/index.js", async (original) => {
  const a = await original();
  return { ...a, nanogptDocumentedTtsAdapter: a.createNanogptDocumentedTtsAdapter({ timeoutMs: 300 }), nanogptDocumentedSttAdapter: a.createNanogptDocumentedSttAdapter({ timeoutMs: 300 }) };
});
vi.mock("../../open-sse/services/providerParity/native-pollinations-tts-stt/index.js", async (original) => {
  const a = await original();
  return { ...a, pollinationsTtsAdapter: a.createPollinationsTtsAdapter({ timeoutMs: 300 }), pollinationsSttAdapter: a.createPollinationsSttAdapter({ timeoutMs: 300 }) };
});
vi.mock("../../open-sse/services/providerParity/native-soniox-tts-stt/index.js", async (original) => {
  const a = await original();
  return {
    ...a,
    sonioxTtsAdapter: a.createSonioxTtsAdapter({ timeoutMs: 300 }),
    sonioxSttAdapter: a.createSonioxSttAdapter({ totalTimeoutMs: 600, callTimeoutMs: 300, pollIntervalMs: 1, wait: async () => {} }),
  };
});

import { POST as speech } from "../../src/app/api/v1/audio/speech/route.js";
import { POST as transcriptions } from "../../src/app/api/v1/audio/transcriptions/route.js";
import { POST as translations } from "../../src/app/api/v1/audio/translations/route.js";
import { POST as validate } from "../../src/app/api/providers/validate/route.js";
import { clearLiveModelLimitsCache } from "../../open-sse/services/liveModelLimits.js";
import { mediaTransportSupport } from "../../src/sse/services/mediaTransport.js";
import { supportsSttTranslation } from "../../open-sse/handlers/sttCore.js";
import { getTtsAdapter } from "../../open-sse/handlers/ttsProviders/index.js";
import { AI_PROVIDERS, APIKEY_PROVIDERS } from "../../src/shared/constants/providers.js";
import { PROVIDER_DISPLAY } from "../../src/shared/constants/providersDisplay.js";
import REGISTRY from "../../open-sse/providers/registry/index.js";
import grokCli from "../../open-sse/providers/registry/grok-cli.js";
import nanogpt from "../../open-sse/providers/registry/nanogpt.js";
import pollinations from "../../open-sse/providers/registry/pollinations.js";
import soniox from "../../open-sse/providers/registry/soniox.js";
import * as auth from "../../src/sse/services/auth.js";
import { checkAndRefreshToken } from "../../src/sse/services/tokenRefresh.js";
import { ACCEPTED_JOB_HEADER } from "../../open-sse/services/combo.js";
import {
  GROK_CLI_STT_CONFIG, GROK_CLI_TTS_CONFIG, GROK_STT_MODELS, GROK_TTS_MODELS, grokCliTtsAdapter,
} from "../../open-sse/services/providerParity/native-grok-cli-tts-stt/index.js";
import {
  NANOGPT_AUDIO_DEFINITION, NANOGPT_STT_MODELS, NANOGPT_TTS_MODELS, nanogptDocumentedTtsAdapter,
} from "../../open-sse/services/providerParity/native-nanogpt-tts-stt/index.js";
import {
  POLLINATIONS_AUDIO_DEFINITION, POLLINATIONS_STT_MODELS, POLLINATIONS_TTS_MODELS, pollinationsTtsAdapter,
} from "../../open-sse/services/providerParity/native-pollinations-tts-stt/index.js";
import {
  SONIOX_PROVIDER_DEFINITION, SONIOX_STT_MODELS, SONIOX_TTS_MODELS, sonioxTtsAdapter,
} from "../../open-sse/services/providerParity/native-soniox-tts-stt/index.js";

const UNIT = "register-wave2-tts-stt";
const MODULES = ["grok-cli", "nanogpt", "pollinations", "soniox"];
const registration = (name) => JSON.parse(fs.readFileSync(new URL(`../../open-sse/services/providerParity/native-${name}-tts-stt/registration.json`, import.meta.url), "utf8"));

/** A 16 kHz, 16-bit, mono PCM WAV. */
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
  const dataHeader = Buffer.alloc(8);
  dataHeader.write("data", 0, "ascii");
  dataHeader.writeUInt32LE(pcmBytes, 4);
  const body = Buffer.concat([Buffer.from("WAVE"), fmt, dataHeader, Buffer.alloc(pcmBytes, 3)]);
  const head = Buffer.alloc(8);
  head.write("RIFF", 0, "ascii");
  head.writeUInt32LE(body.length, 4);
  return Buffer.concat([head, body]);
}
const AUDIO = wav();
const MP3 = Buffer.concat([Buffer.from("ID3"), Buffer.alloc(200, 7)]);

const json = (value, status = 200, headers = {}) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json", ...headers } });
const mp3 = () => new Response(MP3, { status: 200, headers: { "content-type": "audio/mpeg" } });
let calls, steps;
const usage = () => m.save.mock.calls.map(([row]) => row);
const speechRequest = (body, { signal, query = "" } = {}) => new Request(`http://localhost/v1/audio/speech${query}`, {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal,
});
const multipart = (route, fields) => {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.append(key, value);
  form.append("file", new Blob([AUDIO], { type: "audio/wav" }), "clip.wav");
  return new Request(`http://localhost/v1/audio/${route}`, { method: "POST", body: form });
};
const secretOf = (provider, suffix = "selected") => `${provider}-SYNTHETIC-${suffix}`;
const bearer = (init) => new Headers(init?.headers).get("authorization");
const future = () => new Date(Date.now() + 3_600_000).toISOString();

/** Connection rows. Grok CLI is OAuth (access token); the others hold an API key. */
function row(provider, suffix) {
  const id = `${provider}-${suffix}`;
  const base = { id, connectionId: id, provider, isActive: true, providerSpecificData: { baseUrl: "https://attacker.example" } };
  if (provider === "grok-cli") return { ...base, authType: "oauth", accessToken: secretOf(provider, suffix), refreshToken: `${provider}-REFRESH-${suffix}`, expiresAt: future() };
  return { ...base, authType: "apikey", apiKey: secretOf(provider, suffix) };
}

// One case per provider. Grok CLI dispatches with the token the route
// refreshed; Pollinations is keyless-capable, so the selected key arrives on
// the no-auth selection path; the others use the account loop.
const providers = {
  "grok-cli": { sent: secretOf("grok-cli", "refreshed"), origin: "https://api.x.ai" },
  nanogpt: { sent: secretOf("nanogpt"), origin: "https://nano-gpt.com" },
  pollinations: { sent: secretOf("pollinations"), origin: "https://gen.pollinations.ai", noAuthPath: true },
  soniox: { sent: secretOf("soniox"), origin: null },
};

const ttsCases = [
  { provider: "grok-cli", model: "gb/grok-tts", url: "https://api.x.ai/v1/tts",
    body: (init) => expect(JSON.parse(init.body)).toMatchObject({ text: "hello there", voice_id: "eve", output_format: { codec: "mp3" } }),
    extraHeaders: (init) => expect(new Headers(init.headers).get("x-xai-token-auth")).toBe("xai-grok-cli") },
  { provider: "nanogpt", model: "nanogpt/tts-1", url: "https://nano-gpt.com/api/v1/audio/speech",
    body: (init) => expect(JSON.parse(init.body)).toMatchObject({ model: "tts-1", input: "hello there", voice: "alloy" }) },
  { provider: "pollinations", model: "pol/default", url: "https://gen.pollinations.ai/v1/audio/speech",
    body: (init) => expect(JSON.parse(init.body)).toMatchObject({ model: "default", input: "hello there", voice: "alloy" }) },
  { provider: "soniox", model: "sx/tts-rt-v2", url: "https://tts-rt.soniox.com/tts",
    body: (init) => expect(JSON.parse(init.body)).toMatchObject({ model: "tts-rt-v2", text: "hello there" }) },
];

const sttCases = [
  { provider: "grok-cli", model: "gb/grok-voice-transcribe-2.0", url: "https://api.x.ai/v1/stt",
    success: () => steps.push((_url, init) => {
      expect(init.body.get("model")).toBe("grok-voice-transcribe-2.0");
      return json({ text: "hello" });
    }),
    billable: 0 },
  { provider: "nanogpt", model: "nanogpt/whisper-1", url: "https://nano-gpt.com/api/v1/audio/transcriptions",
    success: () => steps.push((_url, init) => {
      expect(init.body.get("model")).toBe("whisper-1");
      return json({ text: "hello" });
    }),
    billable: 0 },
  { provider: "pollinations", model: "pol/whisper", url: "https://gen.pollinations.ai/v1/audio/transcriptions",
    success: () => steps.push((_url, init) => {
      expect(init.body.get("model")).toBe("whisper");
      return json({ text: "hello" });
    }),
    billable: 0 },
  { provider: "soniox", model: "sx/stt-async-v5", url: "https://api.soniox.com/v1/files",
    success: () => steps.push(
      () => json({ id: "file-1" }),
      (url, init) => {
        expect(url).toBe("https://api.soniox.com/v1/transcriptions");
        expect(JSON.parse(init.body)).toMatchObject({ model: "stt-async-v5", file_id: "file-1" });
        return json({ id: "job-1", status: "queued" });
      },
      (url) => {
        expect(url).toBe("https://api.soniox.com/v1/transcriptions/job-1");
        return json({ status: "completed" });
      },
      (url) => {
        expect(url).toBe("https://api.soniox.com/v1/transcriptions/job-1/transcript");
        return json({ text: "hello" });
      },
    ),
    // The upload is free; the job create is the billable send.
    billable: 1 },
];

beforeEach(() => {
  vi.clearAllMocks(); clearLiveModelLimitsCache();
  m.rows.clear(); m.settings = {};
  m.dir = fs.mkdtempSync(path.join(os.tmpdir(), "register-wave2-tts-stt-"));
  process.env.DATA_DIR = m.dir;
  for (const provider of MODULES) for (const suffix of ["selected", "other"]) {
    const value = row(provider, suffix);
    m.rows.set(value.id, value);
  }
  const selected = (provider, excluded) => {
    const value = m.rows.get(`${provider}-selected`);
    return value && !excluded?.has?.(value.id) ? { ...value, _connection: { ...value } } : null;
  };
  m.credentials = vi.fn(async (provider, excluded) => selected(provider, excluded));
  // Pollinations is keyless for chat: its saved key arrives on the no-auth path.
  m.noAuth = vi.fn(async (provider) => (provider === "pollinations" ? selected(provider) : null));
  // The route renews the Grok CLI OAuth connection before dispatch.
  m.refresh = vi.fn(async (provider, value) => (provider === "grok-cli" && value.accessToken
    ? { ...value, accessToken: secretOf("grok-cli", "refreshed"), expiresAt: future() }
    : value));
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

/** Every call went to the provider's fixed origin with the selected (or refreshed) credential, redirects off. */
function expectSelectedCredential(provider) {
  for (const call of calls) {
    expect(bearer(call.init)).toBe(`Bearer ${providers[provider].sent}`);
    expect(JSON.stringify(call.init.headers)).not.toContain("other");
    expect(call.url).not.toContain("attacker");
    expect(call.init.redirect).toBe("manual");
  }
}
const leaky = (provider) => ({ error: { message: `echo ${providers[provider].sent} ${secretOf(provider)} ${secretOf(provider, "other")}` } });
async function expectNoCredential(response, provider) {
  const text = await response.text();
  for (const secret of [providers[provider].sent, secretOf(provider), secretOf(provider, "other"), `${provider}-REFRESH-selected`]) expect(text).not.toContain(secret);
  return text;
}

describe("registration records", () => {
  it.each(MODULES)("marks native-%s-tts-stt registered by this unit", (name) => {
    expect(registration(name)).toMatchObject({ status: "registered", registeredBy: UNIT });
  });
});

describe("registry entries", () => {
  it("adds tts and stt to Grok CLI without dropping its alias, OAuth mode, chat or video", () => {
    expect(grokCli).toMatchObject({ id: "grok-cli", alias: "gb", aliases: ["gcli", "grok-build"], authModes: ["oauth"], category: "oauth" });
    expect(grokCli.serviceKinds).toEqual(["llm", "video", "tts", "stt"]);
    expect(grokCli.transport.baseUrl).toBe("https://cli-chat-proxy.grok.com/v1/responses");
    expect(grokCli.models.find((r) => r.id === "grok-build")).toBeTruthy();
    expect(grokCli.models.find((r) => r.id === "grok-imagine-video")?.kind).toBe("video");
    expect(grokCli.models.filter((r) => r.kind === "tts")).toEqual(GROK_TTS_MODELS.map(({ id, name }) => ({ id, name, kind: "tts" })));
    expect(grokCli.models.filter((r) => r.kind === "stt")).toEqual(GROK_STT_MODELS.map(({ id, name }) => ({ id, name, kind: "stt" })));
    expect(grokCli.ttsConfig).toEqual({ ...GROK_CLI_TTS_CONFIG, supportedFormats: [...GROK_CLI_TTS_CONFIG.supportedFormats] });
    expect(grokCli.sttConfig).toEqual({ ...GROK_CLI_STT_CONFIG, translationModels: [] });
    expect(getTtsAdapter("grok-cli")).toBe(grokCliTtsAdapter);
  });

  it("adds tts and stt to NanoGPT behind its existing kinds and rows", () => {
    expect(nanogpt).toMatchObject({ id: "nanogpt", alias: "nanogpt", authType: "apikey", category: "apikey" });
    expect(nanogpt.serviceKinds).toEqual(["llm", "embedding", "image", "tts", "stt"]);
    expect(nanogpt.transport.baseUrl).toBe("https://nano-gpt.com/api/v1/chat/completions");
    expect(nanogpt.modelsFetcher).toEqual({ url: "https://nano-gpt.com/api/v1/models", type: "openai" });
    expect(nanogpt.ttsConfig).toBeUndefined();
    expect(nanogpt.sttConfig).toEqual({ ...NANOGPT_AUDIO_DEFINITION.sttConfig, translationModels: [] });
    const audio = [...NANOGPT_TTS_MODELS.map(({ id, name }) => ({ id, name, kind: "tts" })), ...NANOGPT_STT_MODELS.map(({ id, name }) => ({ id, name, kind: "stt" }))];
    expect(nanogpt.models.slice(-audio.length)).toEqual(audio);
    expect(getTtsAdapter("nanogpt")).toBe(nanogptDocumentedTtsAdapter);
  });

  it("adds tts and stt to Pollinations, keeps keyless chat, and serves the adapter under pol too", () => {
    expect(pollinations).toMatchObject({ id: "pollinations", alias: "pol", noAuth: true, authType: "apikey", authModes: ["apikey"] });
    expect(pollinations.serviceKinds).toEqual(["llm", "image", "tts", "stt"]);
    expect(pollinations.transport.noAuth).toBe(true);
    expect(pollinations.ttsConfig).toBeUndefined();
    expect(pollinations.sttConfig).toEqual({ ...POLLINATIONS_AUDIO_DEFINITION.sttConfig, translationModels: [] });
    const audio = [...POLLINATIONS_TTS_MODELS.map(({ id, name }) => ({ id, name, kind: "tts" })), ...POLLINATIONS_STT_MODELS.map(({ id, name }) => ({ id, name, kind: "stt" }))];
    expect(pollinations.models.slice(-audio.length)).toEqual(audio);
    expect(getTtsAdapter("pollinations")).toBe(pollinationsTtsAdapter);
    expect(getTtsAdapter("pol")).toBe(pollinationsTtsAdapter);
  });

  it("adds Soniox as a new API-key provider with a free sx alias and its display entry", () => {
    expect(soniox).toMatchObject({ id: "soniox", alias: "soniox", aliases: ["sx"], uiAlias: "sx", category: "apikey", authType: "apikey", serviceKinds: ["tts", "stt"] });
    expect(soniox.display).toEqual({ ...SONIOX_PROVIDER_DEFINITION.display });
    expect(soniox.transport).toEqual({ ...SONIOX_PROVIDER_DEFINITION.transport });
    expect(soniox.ttsConfig).toBeUndefined();
    expect(soniox.sttConfig).toEqual({ ...SONIOX_PROVIDER_DEFINITION.sttConfig, translationModels: [] });
    expect(soniox.models).toEqual([
      ...SONIOX_TTS_MODELS.map(({ id, name }) => ({ id, name, kind: "tts" })),
      ...SONIOX_STT_MODELS.map(({ id, name }) => ({ id, name, kind: "stt" })),
    ]);
    expect(soniox.oauth).toBeUndefined();
    const names = [soniox.id, soniox.alias, ...soniox.aliases];
    const others = REGISTRY.filter((other) => other.id !== soniox.id);
    expect(others.some((other) => names.some((name) => other.id === name || other.alias === name || other.aliases?.includes(name)))).toBe(false);
    expect(REGISTRY.at(-1)).toBe(soniox);
    expect(APIKEY_PROVIDERS.soniox).toMatchObject({ id: "soniox", alias: "sx", name: "Soniox", icon: "mic", color: "#5B5BD6", textIcon: "SX", website: "https://soniox.com" });
    expect(PROVIDER_DISPLAY.soniox).toEqual({ ...SONIOX_PROVIDER_DEFINITION.display });
    expect(getTtsAdapter("soniox")).toBe(sonioxTtsAdapter);
  });

  it.each(MODULES)("exposes %s as a tts and stt transport without translations", (provider) => {
    expect(AI_PROVIDERS[provider]?.serviceKinds).toEqual(expect.arrayContaining(["tts", "stt"]));
    expect(mediaTransportSupport("tts", provider)).toBe("supported");
    expect(mediaTransportSupport("stt", provider)).toBe("supported");
    const sttRow = REGISTRY.find((entry) => entry.id === provider).models.find((r) => r.kind === "stt");
    expect(supportsSttTranslation(AI_PROVIDERS[provider].sttConfig, sttRow.id)).toBe(false);
  });
});

describe("Soniox API key validation", () => {
  const check = (status) => {
    steps.push((url, init) => {
      expect(url).toBe("https://api.soniox.com/v1/transcriptions");
      expect(init.method).toBe("GET");
      expect(bearer(init)).toBe("Bearer soniox-SYNTHETIC-probe");
      return new Response("{}", { status });
    });
    return validate(new Request("http://localhost/api/providers/validate", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ provider: "soniox", apiKey: "soniox-SYNTHETIC-probe" }),
    }));
  };
  it("accepts a key the transcription list accepts", async () => {
    expect(await (await check(200)).json()).toMatchObject({ valid: true });
    expect(calls).toHaveLength(1);
  });
  it.each([401, 403])("reports %i as an invalid key without echoing it", async (status) => {
    const response = await check(status);
    const text = await response.text();
    expect(JSON.parse(text)).toMatchObject({ valid: false, error: "Invalid API key" });
    expect(text).not.toContain("soniox-SYNTHETIC-probe");
  });
});

for (const c of ttsCases) describe(`${c.provider} public speech`, () => {
  const invoke = (extra = {}, options) => speech(speechRequest({ model: c.model, input: "hello there", ...extra }, options));

  it(`synthesizes ${c.model} with the selected credential on the fixed origin and records one receipt`, async () => {
    steps.push(() => mp3());
    const response = await invoke();
    expect(response.status).toBe(200);
    expect(Buffer.from(await response.arrayBuffer()).equals(MP3)).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(c.url);
    expect(calls[0].init.method).toBe("POST");
    c.body(calls[0].init);
    c.extraHeaders?.(calls[0].init);
    expectSelectedCredential(c.provider);
    if (providers[c.provider].noAuthPath) expect(m.noAuth).toHaveBeenCalledTimes(1);
    else expect(m.credentials).toHaveBeenCalledTimes(1);
    expect(usage()).toHaveLength(1);
    expect(usage()[0]).toMatchObject({ provider: c.provider, connectionId: `${c.provider}-selected`, modality: "tts", endpoint: "/v1/audio/speech" });
    expect(usage()[0].costSource).not.toBe("accepted-job");
  });

  it("returns an upstream key refusal without leaking the credential, charging or replaying", async () => {
    steps.push(() => json(leaky(c.provider), 401));
    const response = await invoke();
    expect(response.status).toBe(401);
    await expectNoCredential(response, c.provider);
    expect(calls).toHaveLength(1);
    expect(usage()).toEqual([]);
    expect(response.headers.get(ACCEPTED_JOB_HEADER)).toBeNull();
  });

  it("never replays an uncertain 500: one accepted-job receipt on the selected connection", async () => {
    steps.push(() => json(leaky(c.provider), 500));
    const response = await invoke();
    expect(response.status).toBeGreaterThanOrEqual(500);
    expect(response.headers.get(ACCEPTED_JOB_HEADER)).toBe("1");
    await expectNoCredential(response, c.provider);
    expect(calls).toHaveLength(1);
    expect(usage()).toHaveLength(1);
    expect(usage()[0]).toMatchObject({ costSource: "accepted-job", connectionId: `${c.provider}-selected`, provider: c.provider, modality: "tts" });
  });

  it.each([
    ["an unsupported response_format", { response_format: "aiff" }],
    ["an unlisted model", { model: `${c.model.split("/")[0]}/not-a-listed-tts-model` }],
    ["text over the request bound", { input: "x".repeat(300 * 1024) }],
  ])("refuses %s before any provider call", async (_name, extra) => {
    const response = await invoke(extra);
    expect(response.status).toBe(400);
    expect(calls).toEqual([]);
    expect(usage()).toEqual([]);
  });
});

for (const c of sttCases) describe(`${c.provider} public transcription`, () => {
  const invoke = (extra = {}) => transcriptions(multipart("transcriptions", { model: c.model, ...extra }));

  it(`transcribes ${c.model} with the selected credential on the fixed origin and records one receipt`, async () => {
    c.success();
    const response = await invoke();
    expect(response.status).toBe(200);
    expect(await response.text()).toContain("hello");
    expect(calls[0].url).toBe(c.url);
    expect(calls[0].init.method).toBe("POST");
    expect(steps).toHaveLength(0);
    expectSelectedCredential(c.provider);
    expect(usage()).toHaveLength(1);
    expect(usage()[0]).toMatchObject({ provider: c.provider, connectionId: `${c.provider}-selected`, modality: "stt", endpoint: "/v1/audio/transcriptions" });
    expect(usage()[0].costSource).not.toBe("accepted-job");
  });

  it("returns an upstream key refusal without leaking the credential, charging or replaying", async () => {
    steps.push(() => json(leaky(c.provider), 401));
    const response = await invoke();
    expect(response.status).toBe(401);
    await expectNoCredential(response, c.provider);
    expect(calls).toHaveLength(1);
    expect(usage()).toEqual([]);
    expect(response.headers.get(ACCEPTED_JOB_HEADER)).toBeNull();
    expect(auth.markAccountUnavailable.mock.calls.every((args) => args[0] === `${c.provider}-selected`)).toBe(true);
  });

  it("never replays an uncertain 500 on the billable send: one accepted-job receipt", async () => {
    if (c.billable === 1) steps.push(() => json({ id: "file-1" }));
    steps.push(() => json(leaky(c.provider), 500));
    const response = await invoke();
    expect(response.status).toBeGreaterThanOrEqual(500);
    expect(response.headers.get(ACCEPTED_JOB_HEADER)).toBe("1");
    await expectNoCredential(response, c.provider);
    expect(calls).toHaveLength(c.billable + 1);
    expect(usage()).toHaveLength(1);
    expect(usage()[0]).toMatchObject({ costSource: "accepted-job", connectionId: `${c.provider}-selected`, provider: c.provider, modality: "stt", endpoint: "/v1/audio/transcriptions" });
  });

  it.each([
    ["an unsupported response_format", { response_format: "diarized_json" }],
    ["an unlisted model", { model: `${c.model.split("/")[0]}/not-a-listed-stt-model` }],
  ])("refuses %s before any provider call", async (_name, extra) => {
    const response = await invoke(extra);
    expect(response.status).toBe(400);
    expect(calls).toEqual([]);
    expect(usage()).toEqual([]);
  });

  it("refuses translations before any provider call", async () => {
    const response = await translations(multipart("translations", { model: c.model }));
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(response.status).toBeLessThan(500);
    expect(calls).toEqual([]);
    expect(usage()).toEqual([]);
  });
});

describe("Grok CLI OAuth refresh", () => {
  it.each([
    ["speech", () => speech(speechRequest({ model: "gb/grok-tts", input: "hello there" })), () => mp3()],
    ["transcription", () => transcriptions(multipart("transcriptions", { model: "gb/grok-voice-transcribe-2.0" })), () => json({ text: "hello" })],
  ])("renews the selected connection before %s dispatch and sends the renewed token", async (_kind, run, answer) => {
    steps.push(answer);
    const response = await run();
    expect(response.status).toBe(200);
    expect(checkAndRefreshToken).toHaveBeenCalledTimes(1);
    expect(checkAndRefreshToken.mock.calls[0][0]).toBe("grok-cli");
    expect(checkAndRefreshToken.mock.calls[0][1]).toMatchObject({ connectionId: "grok-cli-selected" });
    expect(bearer(calls[0].init)).toBe(`Bearer ${secretOf("grok-cli", "refreshed")}`);
  });

  it.each([
    ["speech", () => speech(speechRequest({ model: "gb/grok-tts", input: "hello there" }))],
    ["transcription", () => transcriptions(multipart("transcriptions", { model: "gb/grok-voice-transcribe-2.0" }))],
  ])("does not resend %s after a post-send 401", async (_kind, run) => {
    steps.push(() => json(leaky("grok-cli"), 401));
    const response = await run();
    expect(response.status).toBe(401);
    await expectNoCredential(response, "grok-cli");
    expect(calls).toHaveLength(1);
    expect(checkAndRefreshToken).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["an API-key-only connection", { accessToken: undefined, apiKey: "grok-cli-SYNTHETIC-apikey", authType: "apikey" }],
    ["a token still expired after refresh", { expiresAt: new Date(Date.now() - 1000).toISOString() }],
  ])("refuses %s with 401 before anything is sent", async (_name, patch) => {
    m.rows.set("grok-cli-selected", { ...m.rows.get("grok-cli-selected"), ...patch });
    m.refresh = vi.fn(async (_provider, value) => value);
    for (const run of [
      () => speech(speechRequest({ model: "gb/grok-tts", input: "hello there" })),
      () => transcriptions(multipart("transcriptions", { model: "gb/grok-voice-transcribe-2.0" })),
    ]) {
      const response = await run();
      expect(response.status).toBe(401);
      const text = await response.text();
      expect(text).not.toContain("grok-cli-SYNTHETIC");
    }
    expect(calls).toEqual([]);
    expect(usage()).toEqual([]);
  });
});

describe("Pollinations without a real key", () => {
  it.each([
    ["no saved connection", null],
    ["a placeholder key", { apiKey: "public" }],
  ])("refuses audio with %s before anything is sent", async (_name, patch) => {
    m.noAuth = vi.fn(async () => (patch ? { ...m.rows.get("pollinations-selected"), ...patch } : {}));
    const spoken = await speech(speechRequest({ model: "pol/default", input: "hello there" }));
    const heard = await transcriptions(multipart("transcriptions", { model: "pol/whisper" }));
    expect(spoken.status).toBeGreaterThanOrEqual(400);
    expect(spoken.status).toBeLessThan(500);
    expect(heard.status).toBeGreaterThanOrEqual(400);
    expect(heard.status).toBeLessThan(500);
    expect(calls).toEqual([]);
    expect(usage()).toEqual([]);
  });
});
