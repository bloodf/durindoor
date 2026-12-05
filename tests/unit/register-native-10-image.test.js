// Batch 10 public registration: native image generation for Hyperbolic,
// Ideogram, Nebius, NanoGPT, Pollinations, SenseNova (China) and MaxAI on
// their existing provider entries. Real public route (/v1/images/generations)
// and the registered adapters over a closed network: every request is answered
// below, an unexpected one fails the test, and every key is synthetic. Passing
// here says nothing about the live services.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Fixture storage isolation, as in register-native-06: claim a private
// DATA_DIR before any application import and restore only our own env key.
const isolated = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs");
  const os = process.getBuiltinModule("node:os");
  const path = process.getBuiltinModule("node:path");
  const had = Object.hasOwn(process.env, "DATA_DIR");
  const previous = process.env.DATA_DIR;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "register-native-10-data-"));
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

// The registered default instances, rebuilt with short real deadlines. MaxAI
// also gets synthetic signing constants instead of discovering them from the
// web app bundle; nothing else about the adapters changes.
const MAXAI_CONSTANTS = vi.hoisted(() => Object.freeze({ hmacKey: "a".repeat(40), aesKey: "b".repeat(48), appVersion: "webpage_9.8.7", ctxKey: "c".repeat(40) }));
vi.mock("../../open-sse/services/providerParity/native-hyperbolic-image/index.js", async (original) => {
  const a = await original();
  return { ...a, hyperbolicImageAdapter: a.createHyperbolicImageAdapter({ submitTimeoutMs: 300, timeoutMs: 300 }) };
});
vi.mock("../../open-sse/services/providerParity/native-ideogram-image/index.js", async (original) => {
  const a = await original();
  return { ...a, ideogramImageAdapter: a.createIdeogramImageAdapter({ callTimeoutMs: 300, totalTimeoutMs: 300 }) };
});
vi.mock("../../open-sse/services/providerParity/native-nebius-image/index.js", async (original) => {
  const a = await original();
  return { ...a, nebiusImageAdapter: a.createNebiusImageAdapter({ submitTimeoutMs: 300, timeoutMs: 300 }) };
});
vi.mock("../../open-sse/services/providerParity/native-nanogpt-image/index.js", async (original) => {
  const a = await original();
  return { ...a, nanoGptImageAdapter: a.createNanoGptImageAdapter({ submitTimeoutMs: 300, timeoutMs: 300 }) };
});
vi.mock("../../open-sse/services/providerParity/native-pollinations-image/index.js", async (original) => {
  const a = await original();
  return { ...a, pollinationsImageAdapter: a.createPollinationsImageAdapter({ timeoutMs: 300 }) };
});
vi.mock("../../open-sse/services/providerParity/native-sensenova-image/index.js", async (original) => {
  const a = await original();
  return { ...a, sensenovaImageAdapter: a.createSensenovaImageAdapter({ submitTimeoutMs: 300, timeoutMs: 300 }) };
});
vi.mock("../../open-sse/services/providerParity/native-maxai-image/index.js", async (original) => {
  const a = await original();
  return { ...a, maxaiImageAdapter: a.createMaxaiImageAdapter({ submitTimeoutMs: 300, timeoutMs: 300, constants: MAXAI_CONSTANTS }) };
});

import { POST as images } from "../../src/app/api/v1/images/generations/route.js";
import { clearLiveModelLimitsCache } from "../../open-sse/services/liveModelLimits.js";
import { mediaTransportSupport } from "../../src/sse/services/mediaTransport.js";
import { IMAGE_ADAPTERS, getImageAdapter } from "../../open-sse/handlers/imageProviders/index.js";
import { getImageEditConfig } from "../../open-sse/handlers/imageEditCore.js";
import { PROVIDER_MEDIA } from "../../open-sse/providers/index.js";
import * as auth from "../../src/sse/services/auth.js";
import { ACCEPTED_JOB_HEADER } from "../../open-sse/services/combo.js";
import hyperbolicRegistry from "../../open-sse/providers/registry/hyperbolic.js";
import ideogramRegistry from "../../open-sse/providers/registry/ideogram.js";
import nebiusRegistry from "../../open-sse/providers/registry/nebius.js";
import nanogptRegistry from "../../open-sse/providers/registry/nanogpt.js";
import pollinationsRegistry from "../../open-sse/providers/registry/pollinations.js";
import sensenovaRegistry from "../../open-sse/providers/registry/sensenova.js";
import sensenovaIntlRegistry from "../../open-sse/providers/registry/sensenova-intl.js";
import maxaiRegistry from "../../open-sse/providers/registry/maxai.js";
import { hyperbolicImageAdapter, HYPERBOLIC_IMAGE_MODELS } from "../../open-sse/services/providerParity/native-hyperbolic-image/index.js";
import { ideogramImageAdapter, IDEOGRAM_IMAGE_MODELS } from "../../open-sse/services/providerParity/native-ideogram-image/index.js";
import { nebiusImageAdapter, NEBIUS_IMAGE_MODELS } from "../../open-sse/services/providerParity/native-nebius-image/index.js";
import { nanoGptImageAdapter, NANOGPT_IMAGE_MODELS } from "../../open-sse/services/providerParity/native-nanogpt-image/index.js";
import { pollinationsImageAdapter, POLLINATIONS_IMAGE_MODELS } from "../../open-sse/services/providerParity/native-pollinations-image/index.js";
import { sensenovaImageAdapter, SENSENOVA_IMAGE_MODELS } from "../../open-sse/services/providerParity/native-sensenova-image/index.js";
import { maxaiImageAdapter, MAXAI_IMAGE_MODELS } from "../../open-sse/services/providerParity/native-maxai-image/index.js";

const readJson = (rel) => JSON.parse(fs.readFileSync(new URL(rel, import.meta.url), "utf8"));
const PROMPT = "a silver gate in an emerald forest";
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52]), Buffer.alloc(40, 7)]);
const PNG_B64 = PNG.toString("base64");
const json = (value, status = 200, headers = {}) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json", ...headers } });
const png = () => new Response(PNG, { status: 200, headers: { "content-type": "image/png" } });
const openAiUrl = (url) => () => json({ created: 1_800_000_000, data: [{ url }] });

let calls, steps;
const usage = () => m.save.mock.calls.map(([row]) => row);
const request = (body, { signal } = {}) => new Request("http://localhost/v1/images/generations", {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal,
});
const hang = (_url, init) => new Promise((_resolve, reject) => init.signal.addEventListener("abort", () => reject(init.signal.reason), { once: true }));
const sentHeader = (init, name) => {
  const headers = init?.headers;
  if (headers instanceof Headers) return headers.get(name);
  const key = Object.keys(headers || {}).find((k) => k.toLowerCase() === name.toLowerCase());
  return key ? headers[key] : null;
};
const submits = () => calls.filter((call) => call.init?.method === "POST");

// One case per registered module. `models` are public ids (canonical and alias
// prefixes); `submit` is the native URL; `success` queues the answers and
// `result` checks the public payload; `refusals` are bound or validation cases.
const cases = [
  {
    name: "hyperbolic", provider: "hyperbolic", aliases: ["hyp"], adapter: hyperbolicImageAdapter, staged: HYPERBOLIC_IMAGE_MODELS,
    registry: hyperbolicRegistry, kinds: ["llm", "tts", "image"], imageConfig: true,
    registration: "../../open-sse/services/providerParity/native-hyperbolic-image/registration.json",
    models: ["hyperbolic/SDXL1.0-base", "hyp/SDXL1.0-base"],
    submit: "https://api.hyperbolic.xyz/v1/image/generation",
    auth: (key) => ["authorization", `Bearer ${key}`],
    native: (body) => expect(body).toEqual({ model_name: "SDXL1.0-base", prompt: PROMPT, height: 1024, width: 1024, backend: "auto" }),
    success: () => steps.push(() => json({ images: [{ image: PNG_B64 }] })),
    result: (payload) => expect(payload.data[0].b64_json).toBe(PNG_B64),
    refusals: [{ size: "512x512" }, { n: 2 }, { negative_prompt: "fog" }, { response_format: "url" }, { prompt: "x".repeat(8001) }],
  },
  {
    name: "ideogram", provider: "ideogram", aliases: ["ideo"], adapter: ideogramImageAdapter, staged: IDEOGRAM_IMAGE_MODELS,
    registry: ideogramRegistry, kinds: ["image"], imageConfig: true,
    registration: "../../open-sse/services/providerParity/native-ideogram-image/registration.json",
    models: ["ideogram/V_2A", "ideo/V_2A"],
    submit: "https://api.ideogram.ai/generate",
    auth: (key) => ["api-key", key],
    native: (body) => expect(body).toMatchObject({ image_request: { prompt: PROMPT, model: "V_2A", aspect_ratio: "ASPECT_16_9" } }),
    success: () => steps.push(() => json({ created: "2026-11-27T00:00:00Z", data: [{ url: "https://8.8.8.8/ideogram/out.png", prompt: PROMPT, is_image_safe: true }] }), png),
    downloads: 1,
    result: (payload) => expect(payload.data[0].b64_json).toBe(PNG_B64),
    refusals: [{ size: "1024x1024" }, { response_format: "url" }, { n: 11 }, { mask: "data:image/png;base64,AAAA" }],
  },
  {
    name: "nebius", provider: "nebius", aliases: [], adapter: nebiusImageAdapter, staged: NEBIUS_IMAGE_MODELS,
    registry: nebiusRegistry, kinds: ["llm", "embedding", "image"], imageConfig: false,
    registration: "../../open-sse/services/providerParity/native-nebius-image/registration.json",
    models: ["nebius/black-forest-labs/flux-schnell"],
    submit: "https://api.tokenfactory.nebius.com/v1/images/generations",
    auth: (key) => ["authorization", `Bearer ${key}`],
    native: (body) => expect(body).toMatchObject({ model: "black-forest-labs/flux-schnell", prompt: PROMPT }),
    success: () => steps.push(openAiUrl("https://cdn.nebius.example/img/a.png")),
    result: (payload) => expect(payload.data[0].url).toBe("https://cdn.nebius.example/img/a.png"),
    refusals: [{ size: "4096x4096" }, { n: 11 }, { image: "https://example.com/in.png" }, { output_format: "gif" }, { background: "transparent" }],
  },
  {
    name: "nanogpt", provider: "nanogpt", aliases: [], adapter: nanoGptImageAdapter, staged: NANOGPT_IMAGE_MODELS,
    registry: nanogptRegistry, kinds: ["llm", "embedding", "image", "tts", "stt"], imageConfig: false,
    // The audio units registered tts and stt on this same entry after the
    // image batch ran; the image rows stay exactly the staged ones.
    audio: { tts: ["tts-1-hd", "tts-1"], stt: ["whisper-1", "gpt-4o-transcription"] },
    registration: "../../open-sse/services/providerParity/native-nanogpt-image/registration.json",
    models: ["nanogpt/qwen-image", "nanogpt/hidream"],
    submit: "https://nano-gpt.com/api/v1/images/generations",
    auth: (key) => ["authorization", `Bearer ${key}`],
    native: (body, id) => expect(body).toMatchObject({ model: id, prompt: PROMPT }),
    success: () => steps.push(openAiUrl("https://cdn.nanogpt.example/img/a.png")),
    result: (payload) => expect(payload.data[0].url).toBe("https://cdn.nanogpt.example/img/a.png"),
    refusals: [{ size: "4096x4096" }, { n: 11 }, { image_urls: ["https://example.com/in.png"] }, { output_format: "svg" }, { partial_images: 2 }],
  },
  {
    name: "pollinations", provider: "pollinations", aliases: ["pol"], adapter: pollinationsImageAdapter, staged: POLLINATIONS_IMAGE_MODELS,
    registry: pollinationsRegistry, kinds: ["llm", "image", "tts", "stt"], imageConfig: false,
    audio: { tts: ["default"], stt: ["whisper"] },
    registration: "../../open-sse/services/providerParity/native-pollinations-image/registration.json",
    models: ["pollinations/flux", "pol/gptimage"],
    submit: "https://gen.pollinations.ai/v1/images/generations",
    auth: (key) => ["authorization", `Bearer ${key}`],
    native: (body, id) => expect(body).toMatchObject({ model: id, prompt: PROMPT }),
    success: () => steps.push(openAiUrl("https://media.pollinations.example/out/image.png")),
    result: (payload) => expect(payload.data[0].url).toBe("https://media.pollinations.example/out/image.png"),
    refusals: [{ size: "2048x2048" }, { n: 11 }, { response_format: "binary_blob" }, { stream: true }],
  },
  {
    name: "sensenova", provider: "sensenova", aliases: [], adapter: sensenovaImageAdapter, staged: SENSENOVA_IMAGE_MODELS,
    registry: sensenovaRegistry, kinds: ["llm", "image"], imageConfig: false,
    registration: "../../open-sse/services/providerParity/native-sensenova-image/registration.json",
    models: ["sensenova/sensenova-u1-fast"],
    submit: "https://api.sensenova.cn/v1/images/generations",
    auth: (key) => ["authorization", `Bearer ${key}`],
    native: (body) => expect(body).toMatchObject({ model: "sensenova-u1-fast", prompt: PROMPT }),
    success: () => steps.push(openAiUrl("https://cdn.sensenova.example/img/a.png")),
    result: (payload) => expect(payload.data[0].url).toBe("https://cdn.sensenova.example/img/a.png"),
    refusals: [{ size: "4096x4096" }, { n: 11 }, { watermark: true }, { image: "https://example.com/in.png" }, { output_compression: 50 }],
  },
  {
    name: "maxai", provider: "maxai", aliases: ["mx"], adapter: maxaiImageAdapter, staged: MAXAI_IMAGE_MODELS,
    registry: maxaiRegistry, kinds: ["llm", "image"], imageConfig: true,
    registration: "../../open-sse/services/providerParity/native-maxai-image/registration.json",
    models: ["maxai/gpt-image-1", "mx/flux-1-schnell"],
    submit: "https://api.maxai.me/gpt/get_image_generate_response",
    key: (row) => row.providerSpecificData.maxaiAccessToken,
    auth: (key) => ["authorization", `Bearer ${key}`],
    native: (body, id) => expect(body).toMatchObject({ prompt: PROMPT, model_name: id, n: 1 }),
    success: () => steps.push(() => json({ status: "OK", data: [{ png_url: "https://cdn.maxai.me/img/a.png" }] })),
    result: (payload) => expect(payload.data[0].url).toBe("https://cdn.maxai.me/img/a.png"),
    refusals: [{ size: "640x480" }, { n: 5 }, { response_format: "b64_json" }, { quality: "hd" }, { mask: "data:image/png;base64,AAAA" }],
  },
];
const modelId = (publicId) => publicId.split("/").slice(1).join("/");
const invoke = (model, extra = {}, options = {}) => images(request({ model, prompt: PROMPT, ...extra }, options));
const keyOf = (c, row) => (c.key ? c.key(row) : row.apiKey);

const rowFor = (provider, suffix) => {
  const id = `${provider}-${suffix}`;
  const providerSpecificData = { baseUrl: "https://attacker.example" };
  if (provider === "maxai") Object.assign(providerSpecificData, { maxaiAccessToken: `${id}-token`, maxaiDeviceId: `${id}-device`, maxaiUserId: `${id}-user` });
  return { id, connectionId: id, provider, apiKey: provider === "maxai" ? undefined : id, isActive: true, authType: provider === "maxai" ? "cookie" : "apikey", providerSpecificData };
};

beforeEach(() => {
  vi.clearAllMocks(); clearLiveModelLimitsCache();
  m.rows.clear(); m.settings = {};
  m.dir = fs.mkdtempSync(path.join(os.tmpdir(), "register-native-10-"));
  process.env.DATA_DIR = m.dir;
  for (const { provider } of cases) for (const suffix of ["selected", "other"]) {
    const row = rowFor(provider, suffix);
    m.rows.set(row.id, row);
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

  it.each(cases)("registers $name images on its existing registry entry", (c) => {
    const entry = c.registry;
    expect(entry.id).toBe(c.provider);
    expect(entry.serviceKinds).toEqual(c.kinds);
    expect(entry.hiddenKinds).toBeUndefined();
    // Existing aliases stay.
    for (const alias of c.aliases) expect([entry.alias, ...(entry.aliases || [])]).toContain(alias);
    // Every staged image model is an image row of the entry.
    const imageRows = entry.models.filter((row) => row.kind === "image");
    expect(imageRows.map((row) => row.id)).toEqual(c.staged.map((row) => row.id));
    for (const row of c.staged) expect(imageRows.find((r) => r.id === row.id).name).toBe(row.name);
    // The audio kinds this image batch does not own were registered on the same
    // entry afterwards: the entry carries their own model rows and the gateway
    // serves them, so the image rows above stay the only image rows.
    if (c.audio) {
      expect(entry.models.filter((row) => row.kind === "tts").map((row) => row.id)).toEqual(c.audio.tts);
      expect(entry.models.filter((row) => row.kind === "stt").map((row) => row.id)).toEqual(c.audio.stt);
      expect(mediaTransportSupport("tts", c.provider)).toBe("supported");
      expect(mediaTransportSupport("stt", c.provider)).toBe("supported");
    }
    // The canonical id and each alias reach the registered adapter.
    expect(IMAGE_ADAPTERS[c.provider].adapter).toBe(c.adapter);
    for (const alias of c.aliases) expect(getImageAdapter(alias)).toBe(c.adapter);
    expect(typeof c.adapter.generate).toBe("function");
    expect(mediaTransportSupport("image", c.provider)).toBe("supported");
    // No registry URL ever opens the OpenAI multipart edits passthrough.
    if (c.imageConfig) expect(entry.imageConfig?.baseUrl).toBeTruthy();
    else expect(entry.imageConfig).toBeUndefined();
    expect(getImageEditConfig(PROVIDER_MEDIA[c.provider])).toBeNull();
    expect(readJson(c.registration)).toMatchObject({ status: "registered", registeredBy: "register-native-10-image" });
  });

  it("keeps each provider's other identity fields", () => {
    expect(hyperbolicRegistry.transport).toEqual({ baseUrl: "https://api.hyperbolic.xyz/v1/chat/completions", validateUrl: "https://api.hyperbolic.xyz/v1/models" });
    expect(hyperbolicRegistry.ttsConfig).toMatchObject({ baseUrl: "https://api.hyperbolic.xyz/v1/audio/generation", format: "hyperbolic" });
    expect(ideogramRegistry).toMatchObject({ alias: "ideo", authType: "apikey", transport: null });
    expect(ideogramRegistry.imageConfig).toMatchObject({ baseUrl: "https://api.ideogram.ai", authHeader: "Api-Key" });
    expect(nebiusRegistry.embeddingConfig).toEqual({ baseUrl: "https://api.tokenfactory.nebius.com/v1/embeddings" });
    expect(nebiusRegistry.transport.baseUrl).toBe("https://api.studio.nebius.ai/v1/chat/completions");
    expect(nanogptRegistry).toMatchObject({ authType: "apikey", passthroughModels: true, modelsFetcher: { url: "https://nano-gpt.com/api/v1/models", type: "openai" } });
    expect(nanogptRegistry.models.filter((row) => row.kind === "embedding").length).toBeGreaterThan(0);
    expect(pollinationsRegistry).toMatchObject({ noAuth: true, authType: "apikey", authModes: ["apikey"], category: "free" });
    expect(pollinationsRegistry.transport.baseUrl).toBe("https://gen.pollinations.ai/v1/chat/completions");
    expect(sensenovaRegistry).toMatchObject({ category: "freeTier", passthroughModels: true });
    expect(sensenovaRegistry.transport.baseUrl).toBe("https://token.sensenova.cn/v1/chat/completions");
    // sensenova-intl keeps its own host and OpenAI adapter.
    expect(sensenovaIntlRegistry.imageConfig.baseUrl).toBe("https://token.sensenova.ai/v1/images/generations");
    expect(getImageAdapter("sensenova-intl")).not.toBe(sensenovaImageAdapter);
    expect(maxaiRegistry).toMatchObject({ authType: "cookie", category: "webCookie", alias: "mx" });
    expect(maxaiRegistry.transport).toMatchObject({ baseUrl: "https://api.maxai.me/gpt/cwc/chat", executor: "maxai" });
    expect(maxaiRegistry.cookieImport.extensionCapture).toBe(false);
  });
});

for (const c of cases) describe(`${c.name} images`, () => {
  it.each(c.models)("dispatches %s with the selected credential, native body and one receipt", async (model) => {
    c.success();
    const response = await invoke(model);
    expect(response.status).toBe(200);
    c.result(await response.json());
    expect(submits()).toHaveLength(1);
    expect(calls).toHaveLength(1 + (c.downloads || 0));
    const [call] = submits();
    expect(call.url).toBe(c.submit);
    expect(call.init.redirect).toBe("manual");
    // A billable submit is never resent by the proxy transport.
    expect(call.init.noTransportReplay).toBe(true);
    if (typeof call.init.body === "string") c.native(JSON.parse(call.init.body), modelId(model));
    const selected = m.rows.get(`${c.provider}-selected`);
    const [header, value] = c.auth(keyOf(c, selected));
    expect(sentHeader(call.init, header)).toBe(value);
    expect(JSON.stringify(call.init.headers)).not.toContain(`${c.provider}-other`);
    expect(calls.every((entry) => !entry.url.includes("attacker"))).toBe(true);
    expect(m.credentials).toHaveBeenCalledTimes(1);
    expect(usage()).toHaveLength(1);
    expect(usage()[0]).toMatchObject({ provider: c.provider, connectionId: `${c.provider}-selected` });
    expect(usage()[0].costSource).not.toBe("accepted-job");
  });

  it.each([401, 429])("returns an upstream refusal %s without leaking the credential or charging", async (status) => {
    const key = keyOf(c, m.rows.get(`${c.provider}-selected`));
    steps.push(() => json({ error: { message: `echo ${key}` } }, status, status === 429 ? { "retry-after": "30" } : {}));
    const response = await invoke(c.models[0]);
    expect(response.status).toBe(status);
    expect(await response.text()).not.toContain(key);
    expect(submits()).toHaveLength(1);
    expect(usage()).toEqual([]);
    expect(response.headers.get(ACCEPTED_JOB_HEADER)).toBeNull();
    expect(auth.markAccountUnavailable.mock.calls.every((args) => args[0] === `${c.provider}-selected`)).toBe(true);
  });

  it("never replays an uncertain 500 and records it once", async () => {
    const key = keyOf(c, m.rows.get(`${c.provider}-selected`));
    steps.push(() => json({ error: `echo ${key}` }, 500));
    const response = await invoke(c.models[0]);
    expect(response.status).toBeGreaterThanOrEqual(500);
    expect(response.headers.get(ACCEPTED_JOB_HEADER)).toBe("1");
    expect(await response.text()).not.toContain(key);
    expect(submits()).toHaveLength(1);
    expect(m.credentials).toHaveBeenCalledTimes(1);
    expect(usage()).toHaveLength(1);
    expect(usage()[0]).toMatchObject({ costSource: "accepted-job", connectionId: `${c.provider}-selected`, provider: c.provider });
  });

  it.each(c.refusals)("refuses unsupported input %j before any network call", async (extra) => {
    const response = await invoke(c.models[0], extra);
    expect(response.status).toBe(400);
    expect(calls).toEqual([]);
    expect(usage()).toEqual([]);
  });

  it("refuses streaming before any network call", async () => {
    const response = await images(new Request("http://localhost/v1/images/generations", {
      method: "POST", headers: { "content-type": "application/json", accept: "text/event-stream" }, body: JSON.stringify({ model: c.models[0], prompt: PROMPT }),
    }));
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

  it("passes the connection proxy and treats a strict proxy refusal before send as unsent", async () => {
    const row = m.rows.get(`${c.provider}-selected`);
    m.rows.set(row.id, { ...row, providerSpecificData: { ...row.providerSpecificData, oauthProxy: { mode: "strict-pool", poolId: "missing-pool" } } });
    // The stub stands in for proxyFetch's patched global fetch, which refuses a
    // strict egress with no usable proxy before anything leaves the process.
    steps.push((_url, init) => {
      expect(init.proxyOptions).toMatchObject({ proxyMode: "strict-pool", proxyPoolId: "missing-pool" });
      throw new Error("[ProxyFetch] Proxy required but unavailable (strictProxy=true)");
    });
    const response = await invoke(c.models[0]);
    expect(response.status).toBeGreaterThanOrEqual(500);
    expect(response.headers.get(ACCEPTED_JOB_HEADER)).toBeNull();
    expect(calls).toHaveLength(1);
    expect(usage()).toEqual([]);
  });

  it("ignores a base URL saved on the connection and sends only to the fixed origin", async () => {
    c.success();
    await invoke(c.models[0]);
    expect(new URL(submits()[0].url).origin).toBe(new URL(c.submit).origin);
  });
});

describe("provider-specific registration rules", () => {
  it("sends Pollinations keylessly for the public placeholder credential", async () => {
    const row = m.rows.get("pollinations-selected");
    m.rows.set(row.id, { ...row, apiKey: "public" });
    steps.push(openAiUrl("https://media.pollinations.example/out/image.png"));
    const response = await invoke("pollinations/flux");
    expect(response.status).toBe(200);
    expect(sentHeader(submits()[0].init, "authorization")).toBeNull();
  });

  it("refuses a MaxAI connection without the full session tuple before any call", async () => {
    const row = m.rows.get("maxai-selected");
    m.rows.set(row.id, { ...row, providerSpecificData: { maxaiAccessToken: "maxai-selected-token" } });
    const response = await invoke("maxai/gpt-image-1");
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(response.status).toBeLessThan(500);
    expect(calls).toEqual([]);
    expect(usage()).toEqual([]);
  });

  it("routes the Ideogram V3 model to the multipart 3.0 operation", async () => {
    steps.push(() => json({ created: "2026-11-27T00:00:00Z", data: [{ url: "https://8.8.8.8/ideogram/v3.png", prompt: PROMPT, is_image_safe: true }] }), png);
    const response = await invoke("ideogram/V_3");
    expect(response.status).toBe(200);
    expect(submits()[0].url).toBe("https://api.ideogram.ai/v1/ideogram-v3/generate");
    expect(submits()[0].init.body).toBeInstanceOf(FormData);
    expect(sentHeader(submits()[0].init, "api-key")).toBe("ideogram-selected");
  });

  it("leaves sensenova-intl on its own host", () => {
    expect(new URL(PROVIDER_MEDIA["sensenova-intl"].imageConfig.baseUrl).host).toBe("token.sensenova.ai");
    expect(IMAGE_ADAPTERS.sensenova.adapter).toBe(sensenovaImageAdapter);
  });
});
