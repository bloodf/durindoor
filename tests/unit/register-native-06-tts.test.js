// Batch 6 public registration: native speech (TTS) for Deepgram, Fish Audio,
// HuggingFace, Hyperbolic and Xiaomi MiMo on their existing provider entries.
// Real public route (/v1/audio/speech) and the registered adapters over a
// closed network: every request is answered below, an unexpected one fails the
// test, and every key is synthetic. Passing here says nothing about the live
// services.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Fixture storage isolation, as in register-native-05: claim a private
// DATA_DIR before any application import and restore only our own env key.
const isolated = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs");
  const os = process.getBuiltinModule("node:os");
  const path = process.getBuiltinModule("node:path");
  const had = Object.hasOwn(process.env, "DATA_DIR");
  const previous = process.env.DATA_DIR;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "register-native-06-data-"));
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

// The registered default instances, rebuilt with a short real deadline.
// Nothing else about the adapters changes.
vi.mock("../../open-sse/services/providerParity/native-deepgram-tts/index.js", async (original) => {
  const a = await original();
  return { ...a, deepgramTtsAdapter: a.createDeepgramTtsAdapter({ timeoutMs: 300 }) };
});
vi.mock("../../open-sse/services/providerParity/native-fishaudio-tts/index.js", async (original) => {
  const a = await original();
  return { ...a, fishAudioTtsAdapter: a.createFishAudioTtsAdapter({ timeoutMs: 300 }) };
});
vi.mock("../../open-sse/services/providerParity/native-huggingface-tts/index.js", async (original) => {
  const a = await original();
  return { ...a, huggingfaceTtsAdapter: a.createHuggingFaceTtsAdapter({ timeoutMs: 300 }) };
});
vi.mock("../../open-sse/services/providerParity/native-hyperbolic-tts/index.js", async (original) => {
  const a = await original();
  return { ...a, hyperbolicTtsAdapter: a.createHyperbolicTtsAdapter({ timeoutMs: 300 }) };
});
vi.mock("../../open-sse/services/providerParity/native-xiaomi-tts/index.js", async (original) => {
  const a = await original();
  return { ...a, xiaomiMimoTtsAdapter: a.createXiaomiMimoTtsAdapter({ timeoutMs: 300 }) };
});

import { POST as speech } from "../../src/app/api/v1/audio/speech/route.js";
import { GET as typedModels } from "../../src/app/api/v1/models/[...model]/route.js";
import { clearLiveModelLimitsCache } from "../../open-sse/services/liveModelLimits.js";
import { mediaTransportSupport } from "../../src/sse/services/mediaTransport.js";
import { TTS_ADAPTERS, getTtsAdapter } from "../../open-sse/handlers/ttsProviders/index.js";
import { AI_PROVIDERS } from "../../src/shared/constants/providers.js";
import REGISTRY from "../../open-sse/providers/registry/index.js";
import * as auth from "../../src/sse/services/auth.js";
import { ACCEPTED_JOB_HEADER } from "../../open-sse/services/combo.js";
import { FILTERS as SUGGESTED_MODEL_FILTERS } from "../../src/app/api/providers/suggested-models/filters.js";
import { isAllowedSuggestedModelsFetcher } from "../../src/app/api/providers/suggested-models/route.js";
import { deepgramTtsAdapter, DEEPGRAM_TTS_MODELS } from "../../open-sse/services/providerParity/native-deepgram-tts/index.js";
import { fishAudioTtsAdapter, FISH_AUDIO_TTS_MODELS } from "../../open-sse/services/providerParity/native-fishaudio-tts/index.js";
import { huggingfaceTtsAdapter, HUGGINGFACE_TTS_MODELS, HUGGINGFACE_TTS_MODELS_FETCHER } from "../../open-sse/services/providerParity/native-huggingface-tts/index.js";
import { hyperbolicTtsAdapter, HYPERBOLIC_TTS_MODELS } from "../../open-sse/services/providerParity/native-hyperbolic-tts/index.js";
import { xiaomiMimoTtsAdapter, XIAOMI_MIMO_TTS_MODELS } from "../../open-sse/services/providerParity/native-xiaomi-tts/index.js";

const readJson = (rel) => JSON.parse(fs.readFileSync(new URL(rel, import.meta.url), "utf8"));
const MP3 = Buffer.concat([Buffer.from("ID3"), Buffer.alloc(200, 7)]);
const WAV = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4, 0), Buffer.from("WAVE"), Buffer.alloc(200, 3)]);
const audio = (bytes = MP3, type = "audio/mpeg") => () => new Response(bytes, { status: 200, headers: { "content-type": type } });
const json = (value, status = 200, headers = {}) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json", ...headers } });

let calls, steps;
const usage = () => m.save.mock.calls.map(([row]) => row);
const request = (body, { signal, query = "" } = {}) => new Request(`http://localhost/v1/audio/speech${query}`, {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal,
});
const hang = (_url, init) => new Promise((_resolve, reject) => init.signal.addEventListener("abort", () => reject(init.signal.reason), { once: true }));
const sentAuth = (init) => new Headers(init?.headers).get("authorization");

// One case per registered module. `models` are public ids (canonical and alias
// prefixes); `submit` gives the native URL for a model; `native` the body sent.
const cases = [
  {
    name: "deepgram", provider: "deepgram", aliases: ["dg"], adapter: deepgramTtsAdapter, staged: DEEPGRAM_TTS_MODELS,
    registration: "../../open-sse/services/providerParity/native-deepgram-tts/registration.json",
    keptKinds: ["stt"], scheme: "Token",
    models: ["deepgram/aura-asteria-en", "dg/aura-luna-en", "deepgram/aura-2-thalia-en"],
    submit: (id) => `https://api.deepgram.com/v1/speak?model=${id}`,
    native: () => ({ text: "hello there" }),
    success: () => steps.push(audio()),
    contentType: /^audio\/mp3/, bytes: MP3,
    refusals: [{ response_format: "wav" }, { speed: 2 }, { instructions: "whisper" }, { input: "x".repeat(2001) }, { stream: true }, { language: "de" }],
    wrongKind: "deepgram/nova-3",
  },
  {
    name: "fish audio", provider: "fish-audio", aliases: ["fish", "fishaudio"], adapter: fishAudioTtsAdapter, staged: FISH_AUDIO_TTS_MODELS,
    registration: "../../open-sse/services/providerParity/native-fishaudio-tts/registration.json",
    keptKinds: ["tts"], scheme: "Bearer",
    models: ["fish-audio/s1", "fish/speech-1.5", "fishaudio/s2.1-pro-free"],
    submit: () => "https://api.fish.audio/v1/tts",
    native: () => ({ text: "hello there", format: "mp3" }),
    headers: (id) => ({ model: id }),
    success: () => steps.push(audio()),
    contentType: /^audio\/mp3/, bytes: MP3,
    refusals: [{ response_format: "flac" }, { instructions: "whisper" }, { speed: 5 }, { provider_options: { fishaudio: { bogus: 1 } } }, { stream: true }],
    wrongKind: null,
  },
  {
    name: "huggingface", provider: "huggingface", aliases: ["hf"], adapter: huggingfaceTtsAdapter, staged: HUGGINGFACE_TTS_MODELS,
    registration: "../../open-sse/services/providerParity/native-huggingface-tts/registration.json",
    keptKinds: ["image", "stt"], scheme: "Bearer",
    models: ["huggingface/hexgrad/Kokoro-82M", "hf/ResembleAI/chatterbox"],
    submit: (id) => `https://router.huggingface.co/hf-inference/models/${id}`,
    native: () => ({ inputs: "hello there" }),
    success: () => steps.push(audio(WAV, "audio/wav")),
    contentType: /^audio\/wav/, bytes: WAV,
    refusals: [{ voice: "alloy" }, { response_format: "mp3" }, { speed: 2 }, { instructions: "whisper" }, { stream: true }],
    wrongKind: "huggingface/openai/whisper-large-v3",
  },
  {
    name: "hyperbolic", provider: "hyperbolic", aliases: ["hyp"], adapter: hyperbolicTtsAdapter, staged: HYPERBOLIC_TTS_MODELS,
    registration: "../../open-sse/services/providerParity/native-hyperbolic-tts/registration.json",
    keptKinds: ["llm"], scheme: "Bearer",
    models: ["hyperbolic/melo-tts", "hyp/melo-tts"],
    submit: () => "https://api.hyperbolic.xyz/v1/audio/generation",
    native: () => ({ text: "hello there" }),
    success: () => steps.push(() => json({ audio: MP3.toString("base64") })),
    contentType: /^audio\/mp3/, bytes: MP3,
    refusals: [{ voice: "alloy" }, { response_format: "wav" }, { speed: 2 }, { instructions: "whisper" }, { stream: true }],
    wrongKind: null,
  },
  {
    name: "xiaomi mimo", provider: "xiaomi-mimo", aliases: ["mimo", "mimo-desktop", "xmd"], adapter: xiaomiMimoTtsAdapter, staged: XIAOMI_MIMO_TTS_MODELS,
    registration: "../../open-sse/services/providerParity/native-xiaomi-tts/registration.json",
    keptKinds: ["llm"], scheme: "Bearer",
    models: ["xiaomi-mimo/mimo-v2.5-tts", "mimo/mimo-v2.5-tts-voicedesign"],
    submit: () => "https://api.xiaomimimo.com/v1/chat/completions",
    native: (id) => ({ model: id, messages: [{ role: "assistant", content: "hello there" }], audio: { format: "mp3", voice: "mimo_default" } }),
    success: () => steps.push(() => json({ choices: [{ message: { audio: { data: MP3.toString("base64") } } }] })),
    contentType: /^audio\/mp3/, bytes: MP3,
    refusals: [{ response_format: "opus" }, { speed: 2 }, { instructions: "whisper" }, { voice: 7 }, { stream: true }],
    wrongKind: "xiaomi-mimo/mimo-v2.5-pro",
  },
];
const modelId = (publicId) => publicId.split("/").slice(1).join("/");
const invoke = (model, extra = {}, options = {}) => speech(request({ model, input: "hello there", ...extra }, options));

beforeEach(() => {
  vi.clearAllMocks(); clearLiveModelLimitsCache();
  m.rows.clear(); m.settings = {};
  m.dir = fs.mkdtempSync(path.join(os.tmpdir(), "register-native-06-"));
  process.env.DATA_DIR = m.dir;
  for (const { provider } of cases) for (const suffix of ["selected", "other"]) {
    const id = `${provider}-${suffix}`;
    m.rows.set(id, { id, connectionId: id, provider, apiKey: id, isActive: true, authType: "apikey", providerSpecificData: { baseUrl: "https://attacker.example" } });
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

describe("batch identity", () => {
  it("marks uncertain work with the header every combo and fallback stop honors", () => {
    expect("x-durindoor-accepted-job").toBe(ACCEPTED_JOB_HEADER);
  });

  it.each(cases)("registers $name speech on the existing generated registry entry", (c) => {
    const entries = REGISTRY.filter((entry) => entry.id === c.provider);
    expect(entries).toHaveLength(1);
    const [entry] = entries;
    expect(entry.serviceKinds).toContain("tts");
    for (const kind of c.keptKinds.filter((k) => k !== "llm")) expect(entry.serviceKinds).toContain(kind);
    if (c.keptKinds.includes("llm")) expect(entry.serviceKinds).toContain("llm");
    expect(AI_PROVIDERS[c.provider].serviceKinds).toEqual(entry.serviceKinds);
    // Existing aliases stay, and no other provider claims them.
    for (const alias of c.aliases) {
      expect([entry.alias, ...(entry.aliases || [])]).toContain(alias);
      expect(REGISTRY.some((other) => other.id !== c.provider && (other.id === alias || other.alias === alias || other.aliases?.includes(alias))), alias).toBe(false);
    }
    // Every staged speech row is a tts model of the entry (on models or ttsConfig.models).
    const ttsRows = [...(entry.models || []).filter((row) => row.kind === "tts"), ...(entry.ttsConfig?.models || [])];
    for (const row of c.staged) expect(ttsRows.some((r) => r.id === row.id && r.name === row.name), row.id).toBe(true);
    expect(mediaTransportSupport("tts", c.provider)).toBe("supported");
    // The canonical id and each alias reach the registered adapter.
    expect(TTS_ADAPTERS[c.provider].adapter).toBe(c.adapter);
    // Xiaomi MiMo aliases resolve to the canonical id before dispatch (see the mimo/ case below).
    for (const alias of c.provider === "xiaomi-mimo" ? [] : c.aliases) expect(getTtsAdapter(alias)).toBe(c.adapter);
    const registration = readJson(c.registration);
    expect(registration).toMatchObject({ status: "registered", registeredBy: "register-native-06-tts" });
  });

  it("keeps each provider's other identity fields", () => {
    const byId = Object.fromEntries(REGISTRY.map((entry) => [entry.id, entry]));
    expect(byId.deepgram.sttConfig).toEqual({ baseUrl: "https://api.deepgram.com/v1/listen", authType: "apikey", authHeader: "token", format: "deepgram" });
    expect(byId.deepgram.ttsConfig).toBeUndefined();
    expect(byId.deepgram.models.filter((row) => row.kind === "stt").map((row) => row.id)).toEqual(["nova-3", "nova-2", "whisper-large", "nova"]);
    expect(byId["fish-audio"]).toMatchObject({ alias: "fish", authType: "apikey", serviceKinds: ["tts"] });
    expect(byId["fish-audio"].ttsConfig).toMatchObject({ baseUrl: "https://api.fish.audio/v1/tts", authHeader: "bearer", format: "fish-audio" });
    expect(byId["fish-audio"].ttsConfig.models.map((row) => row.id)).toEqual(["s2.1-pro-free", "s2.1-pro", "s2-pro", "s1", "speech-1.6", "speech-1.5"]);
    expect(byId.huggingface.hiddenKinds).toBeUndefined();
    expect(byId.huggingface.serviceKinds).toEqual(["image", "stt", "tts"]);
    expect(byId.huggingface.modelsFetchers.tts).toEqual({ ...HUGGINGFACE_TTS_MODELS_FETCHER });
    // The dashboard's suggested-models proxy serves the registered tts fetcher.
    expect(isAllowedSuggestedModelsFetcher(HUGGINGFACE_TTS_MODELS_FETCHER.url, "huggingface-tts")).toBe(true);
    expect(SUGGESTED_MODEL_FILTERS["huggingface-tts"]([{ id: "a/b", downloads: 1 }, { id: "bad" }, { id: "c/d", downloads: 9 }])).toEqual([{ id: "c/d", name: "c/d" }, { id: "a/b", name: "a/b" }]);
    expect(byId.huggingface.sttConfig.format).toBe("huggingface-asr");
    expect(byId.huggingface.imageConfig.baseUrl).toBe("https://router.huggingface.co");
    expect(byId.hyperbolic.transport).toEqual({ baseUrl: "https://api.hyperbolic.xyz/v1/chat/completions", validateUrl: "https://api.hyperbolic.xyz/v1/models" });
    expect(byId.hyperbolic.ttsConfig).toMatchObject({ baseUrl: "https://api.hyperbolic.xyz/v1/audio/generation", format: "hyperbolic" });
    expect(byId["xiaomi-mimo"]).toMatchObject({ category: "oauth", authModes: ["oauth", "apikey"], defaultRegion: "sgp" });
    expect(byId["xiaomi-mimo"].ttsConfig).toMatchObject({ baseUrl: "https://api.xiaomimimo.com/v1/chat/completions", format: "xiaomi-mimo-tts", supportedFormats: ["mp3", "wav"], defaultVoice: "mimo_default" });
    // The separate token-plan provider stays without a speech transport.
    expect(Object.hasOwn(TTS_ADAPTERS, "xiaomi-tokenplan")).toBe(false);
  });

  it("lists the registered speech models on /v1/models/tts without calling a provider", async () => {
    // Existing chat validation lists may run; they must not feed tts.
    steps.push(...Array.from({ length: 12 }, () => () => json({ data: [{ id: "chat-model" }] })));
    const response = await typedModels(new Request("http://localhost/v1/models/tts"), { params: Promise.resolve({ model: ["tts"] }) });
    expect(response.status).toBe(200);
    const rows = (await response.json()).data;
    for (const c of cases) {
      // A provider is listed under its id or one of its public aliases.
      const owners = new Set([c.provider, ...c.aliases]);
      const ids = rows.filter((row) => owners.has(row.owned_by)).map((row) => modelId(row.id));
      for (const row of c.staged) expect(ids, `${c.provider}/${row.id}`).toContain(row.id);
    }
    expect(calls.filter((call) => /\/v1\/(speak|tts|audio\/generation)|hf-inference/.test(call.url))).toEqual([]);
  });
});

for (const c of cases) describe(`${c.name} speech`, () => {
  it.each(c.models)("dispatches %s with the selected credential, native body and one receipt", async (model) => {
    c.success();
    const response = await invoke(model);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toMatch(c.contentType);
    expect(Buffer.from(await response.arrayBuffer()).equals(c.bytes)).toBe(true);
    expect(calls).toHaveLength(1);
    const [call] = calls;
    expect(call.url).toBe(c.submit(modelId(model)));
    expect(call.init.method).toBe("POST");
    expect(JSON.parse(call.init.body)).toEqual(c.native(modelId(model)));
    expect(sentAuth(call.init)).toBe(`${c.scheme} ${c.provider}-selected`);
    if (c.headers) expect(new Headers(call.init.headers).get("model")).toBe(c.headers(modelId(model)).model);
    expect(JSON.stringify(call.init.headers)).not.toContain("other");
    expect(call.url).not.toContain("attacker");
    expect(call.init.redirect).toBe("manual");
    expect(m.credentials).toHaveBeenCalledTimes(1);
    expect(usage()).toHaveLength(1);
    expect(usage()[0]).toMatchObject({ provider: c.provider, connectionId: `${c.provider}-selected`, modality: "tts", endpoint: "/v1/audio/speech" });
    expect(usage()[0].costSource).not.toBe("accepted-job");
  });

  it("wraps the audio in the json response when the query asks for json", async () => {
    c.success();
    const response = await invoke(c.models[0], {}, { query: "?response_format=json" });
    expect(response.status).toBe(200);
    const payload = await response.json();
    expect(Buffer.from(payload.audio, "base64").equals(c.bytes)).toBe(true);
    expect(calls).toHaveLength(1);
  });

  it.each([401, 429])("returns an upstream refusal %s without leaking the key or charging", async (status) => {
    steps.push(() => json({ error: { message: `echo ${c.provider}-selected` } }, status, status === 429 ? { "retry-after": "30" } : {}));
    const response = await invoke(c.models[0]);
    expect(response.status).toBe(status);
    expect(await response.text()).not.toContain(`${c.provider}-selected`);
    expect(calls).toHaveLength(1);
    expect(usage()).toEqual([]);
    expect(response.headers.get(ACCEPTED_JOB_HEADER)).toBeNull();
    expect(auth.markAccountUnavailable.mock.calls.every((args) => args[0] === `${c.provider}-selected`)).toBe(true);
  });

  it("never replays an uncertain 500 and records it once", async () => {
    steps.push(() => json({ error: `echo ${c.provider}-selected` }, 500));
    const response = await invoke(c.models[0]);
    expect(response.status).toBeGreaterThanOrEqual(500);
    expect(response.headers.get(ACCEPTED_JOB_HEADER)).toBe("1");
    expect(await response.text()).not.toContain(`${c.provider}-selected`);
    expect(calls).toHaveLength(1);
    expect(m.credentials).toHaveBeenCalledTimes(1);
    expect(usage()).toHaveLength(1);
    expect(usage()[0]).toMatchObject({ costSource: "accepted-job", connectionId: `${c.provider}-selected`, provider: c.provider, modality: "tts" });
  });

  it.each(c.refusals)("refuses unsupported input %j before any network call", async (extra) => {
    const response = await invoke(c.models[0], extra);
    expect(response.status).toBe(400);
    expect(calls).toEqual([]);
    expect(usage()).toEqual([]);
  });

  if (c.wrongKind) it(`refuses the non-speech model ${c.wrongKind} before any network call`, async () => {
    const response = await invoke(c.wrongKind);
    expect(response.status).toBe(400);
    expect(calls).toEqual([]);
    expect(usage()).toEqual([]);
  });

  it("bounds a stuck submission and records the uncertain outcome once", async () => {
    steps.push(hang);
    const response = await invoke(c.models[0]);
    expect(response.status).toBe(504);
    expect(response.headers.get(ACCEPTED_JOB_HEADER)).toBe("1");
    expect(calls[0].init.signal.aborted).toBe(true);
    expect(calls).toHaveLength(1);
    expect(m.credentials).toHaveBeenCalledTimes(1);
    expect(usage()).toHaveLength(1);
    expect(usage()[0].costSource).toBe("accepted-job");
  });

  it("cancels without replay and records the uncertain submission once", async () => {
    steps.push(hang);
    const controller = new AbortController();
    const pending = invoke(c.models[0], {}, { signal: controller.signal });
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    controller.abort();
    expect((await pending).status).toBe(499);
    expect(calls).toHaveLength(1);
    expect(m.credentials).toHaveBeenCalledTimes(1);
    expect(usage()).toHaveLength(1);
    expect(usage()[0].costSource).toBe("accepted-job");
  });

  it("fails closed on an unavailable strict connection proxy without recording possibly billed work", async () => {
    const row = m.rows.get(`${c.provider}-selected`);
    m.rows.set(row.id, { ...row, providerSpecificData: { oauthProxy: { mode: "strict-pool", poolId: "missing-pool" } } });
    const response = await invoke(c.models[0]);
    expect(response.status).toBe(502);
    expect(response.headers.get(ACCEPTED_JOB_HEADER)).toBeNull();
    expect(calls).toEqual([]);
    expect(usage()).toEqual([]);
  });

  it("ignores a base URL saved on the connection and sends only to the fixed origin", async () => {
    c.success();
    await invoke(c.models[0]);
    expect(new URL(calls[0].url).origin).toBe(new URL(c.submit(modelId(c.models[0]))).origin);
  });
});

describe("provider-specific registration rules", () => {
  it("refuses Xiaomi MiMo speech on an account-session connection without an API key, before any call", async () => {
    const row = m.rows.get("xiaomi-mimo-selected");
    m.rows.set("xiaomi-mimo-selected", { ...row, apiKey: undefined, accessToken: "session-token", authType: "oauth", providerSpecificData: { mimoPassToken: "pass" } });
    const response = await invoke("xiaomi-mimo/mimo-v2.5-tts");
    expect(response.status).toBe(401);
    expect(calls).toEqual([]);
    expect(usage()).toEqual([]);
  });

  it("sends a Fish Audio reference voice from the model suffix and the named query container", async () => {
    steps.push(audio(WAV, "audio/wav"));
    const response = await invoke("fish-audio/s1/voice_1", {}, { query: "?response_format=wav" });
    expect(response.status).toBe(200);
    expect(JSON.parse(calls[0].init.body)).toEqual({ text: "hello there", format: "wav", reference_id: "voice_1" });
    expect(new Headers(calls[0].init.headers).get("model")).toBe("s1");
  });

  it("refuses an unknown Deepgram voice id shape before any call", async () => {
    const response = await invoke("deepgram/not-an-aura-voice");
    expect(response.status).toBe(400);
    expect(calls).toEqual([]);
  });
});
