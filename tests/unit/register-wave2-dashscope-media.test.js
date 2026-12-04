// Wave 2 public registration: native DashScope image generation for alibaba,
// qwen-cloud, qwen-cloud-token-plan and bailian-coding-plan, and native
// DashScope video generation for qwen-cloud, qwen-cloud-token-plan and
// bailian-coding-plan. Real public routes (/v1/images/generations and
// /v1/video/generations) and the registered adapters over a closed network:
// every request is answered below, an unexpected one fails the test, and every
// key is synthetic. Passing here says nothing about the live services.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Fixture storage isolation, as in register-native-10: claim a private
// DATA_DIR before any application import and restore only our own env key.
const isolated = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs");
  const os = process.getBuiltinModule("node:os");
  const path = process.getBuiltinModule("node:path");
  const had = Object.hasOwn(process.env, "DATA_DIR");
  const previous = process.env.DATA_DIR;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "register-wave2-dashscope-data-"));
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

// The registered region-parity instances, rebuilt with short real deadlines
// and no poll wait. Nothing else about the adapters changes.
vi.mock("../../open-sse/services/providerParity/native-dashscope-image/index.js", async (original) => {
  const a = await original();
  return {
    ...a,
    dashscopeRegionalImageAdapters: Object.freeze(Object.fromEntries(
      a.DASHSCOPE_IMAGE_PROVIDER_IDS.map((id) => [id, a.createDashscopeImageAdapter(id, { regional: true, submitTimeoutMs: 300, timeoutMs: 300 })]),
    )),
  };
});
vi.mock("../../open-sse/services/providerParity/native-dashscope-video/index.js", async (original) => {
  const a = await original();
  const bounds = { regional: true, timeoutMs: 300, submitTimeoutMs: 300, requestTimeoutMs: 300, pollIntervalMs: 0, wait: async () => {} };
  return {
    ...a,
    dashscopeRegionalVideoAdapters: Object.freeze(Object.fromEntries(
      a.DASHSCOPE_VIDEO_PROVIDER_IDS.map((id) => [id, a.createDashscopeVariantVideoAdapter(id, bounds)]),
    )),
  };
});

import { POST as images } from "../../src/app/api/v1/images/generations/route.js";
import { POST as videos } from "../../src/app/api/v1/video/generations/route.js";
import { POST as videoJobsRoute } from "../../src/app/api/v1/videos/[[...path]]/route.js";
import { GET as typedModels } from "../../src/app/api/v1/models/[...model]/route.js";
import { clearLiveModelLimitsCache } from "../../open-sse/services/liveModelLimits.js";
import { mediaEndpointSupport, mediaTransportSupport } from "../../src/sse/services/mediaTransport.js";
import { IMAGE_ADAPTERS, getImageAdapter } from "../../open-sse/handlers/imageProviders/index.js";
import { VIDEO_GENERATION_ADAPTERS, getVideoGenerationAdapter } from "../../open-sse/handlers/videoProviders/index.js";
import alibabaVideoAdapter from "../../open-sse/handlers/videoProviders/alibaba.js";
import { getImageEditConfig } from "../../open-sse/handlers/imageEditCore.js";
import { PROVIDER_MEDIA } from "../../open-sse/providers/index.js";
import { AI_PROVIDERS } from "../../src/shared/constants/providers.js";
import REGISTRY from "../../open-sse/providers/registry/index.js";
import alibabaRegistry from "../../open-sse/providers/registry/alibaba.js";
import qwenCloudRegistry from "../../open-sse/providers/registry/qwen-cloud.js";
import qwenCloudTokenPlanRegistry from "../../open-sse/providers/registry/qwen-cloud-token-plan.js";
import bailianRegistry from "../../open-sse/providers/registry/bailian-coding-plan.js";
import * as auth from "../../src/sse/services/auth.js";
import { ACCEPTED_JOB_HEADER } from "../../open-sse/services/combo.js";
import { DASHSCOPE_IMAGE_IDENTITIES, dashscopeRegionalImageAdapters } from "../../open-sse/services/providerParity/native-dashscope-image/index.js";
import { DASHSCOPE_VIDEO_IDENTITIES, dashscopeRegionalVideoAdapters } from "../../open-sse/services/providerParity/native-dashscope-video/index.js";

const readJson = (rel) => JSON.parse(fs.readFileSync(new URL(rel, import.meta.url), "utf8"));
const IMAGE_REGISTRATION = readJson("../../open-sse/services/providerParity/native-dashscope-image/registration.json");
const VIDEO_REGISTRATION = readJson("../../open-sse/services/providerParity/native-dashscope-video/registration.json");

const IMAGE_PATH = "/api/v1/services/aigc/multimodal-generation/generation";
const SUBMIT_PATH = "/api/v1/services/aigc/video-generation/video-synthesis";
const PROMPT = "a silver gate in an emerald forest";
const PICTURE = "https://dashscope-result-intl.oss-accelerate.aliyuncs.com/img/a.png";
const CLIP = "https://dashscope-result.example.com/out-a.mp4?sig=1";
const FRAME = "https://cdn.example.com/first-frame.png";
// Source media roots per identity and region (regions.js DASHSCOPE_MEDIA_ORIGINS).
const ORIGINS = {
  alibaba: "https://dashscope-intl.aliyuncs.com",
  "qwen-cloud": "https://dashscope-intl.aliyuncs.com",
  "qwen-cloud-token-plan": "https://token-plan.ap-southeast-1.maas.aliyuncs.com",
  "bailian-coding-plan": "https://coding-intl.dashscope.aliyuncs.com",
};
const CN_ORIGINS = {
  alibaba: "https://dashscope.aliyuncs.com",
  "qwen-cloud": "https://dashscope.aliyuncs.com",
  "qwen-cloud-token-plan": "https://token-plan.cn-beijing.maas.aliyuncs.com",
  "bailian-coding-plan": "https://coding.dashscope.aliyuncs.com",
};
const REGISTRIES = {
  alibaba: alibabaRegistry,
  "qwen-cloud": qwenCloudRegistry,
  "qwen-cloud-token-plan": qwenCloudTokenPlanRegistry,
  "bailian-coding-plan": bailianRegistry,
};

// One case per identity and kind. `models` are public ids (canonical and alias
// prefixes); `kinds` is the entry's serviceKinds after registration.
const imageCases = [
  { provider: "alibaba", alias: "ali", registry: alibabaRegistry, kinds: ["llm", "video", "image"], models: ["alibaba/qwen-image-3.0-pro", "ali/qwen-image-2.0"] },
  { provider: "qwen-cloud", alias: "qwc", registry: qwenCloudRegistry, kinds: ["llm", "image", "video"], models: ["qwen-cloud/wan2.7-image-pro", "qwc/z-image-turbo"] },
  { provider: "qwen-cloud-token-plan", alias: "qct", registry: qwenCloudTokenPlanRegistry, kinds: ["llm", "image", "video", "tts"], models: ["qwen-cloud-token-plan/wan2.7-image", "qct/wan2.7-image-pro"] },
  { provider: "bailian-coding-plan", alias: "bcp", registry: bailianRegistry, kinds: ["llm", "image", "video"], models: ["bailian-coding-plan/qwen-image-2.0", "bcp/qwen-image-2.0-pro"] },
];
const videoCases = [
  { provider: "qwen-cloud", alias: "qwc", registry: qwenCloudRegistry, kinds: ["llm", "image", "video"], models: ["qwen-cloud/happyhorse-1.1-t2v", "qwc/wan2.7-t2v"] },
  { provider: "qwen-cloud-token-plan", alias: "qct", registry: qwenCloudTokenPlanRegistry, kinds: ["llm", "image", "video", "tts"], models: ["qwen-cloud-token-plan/happyhorse-1.1-t2v", "qct/happyhorse-1.1-t2v"] },
  { provider: "bailian-coding-plan", alias: "bcp", registry: bailianRegistry, kinds: ["llm", "image", "video"], models: ["bailian-coding-plan/happyhorse-1.1-t2v", "bcp/happyhorse-1.1-t2v"] },
];
const IMAGE_IDS = imageCases.map((c) => c.provider);
// Image ids several identities list: the identity comes from the request's own
// prefix, never from a bare id.
const SHARED_IMAGE_IDS = [
  ["qwen-image-3.0-pro", ["alibaba", "qwen-cloud"]],
  ["qwen-image-2.0-pro-2026-06-22", ["alibaba", "qwen-cloud"]],
  ["qwen-image-2.0", ["alibaba", "bailian-coding-plan"]],
  ["z-image-turbo", ["alibaba", "qwen-cloud"]],
  ["wan2.7-image", ["qwen-cloud", "qwen-cloud-token-plan", "bailian-coding-plan"]],
  ["wan2.7-image-pro", ["qwen-cloud", "qwen-cloud-token-plan", "bailian-coding-plan"]],
];

const json = (value, status = 200, headers = {}) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json", ...headers } });
const imageAnswer = () => json({
  request_id: "4b9e2c1a-0000-4000-8000-000000000001",
  output: { choices: [{ finish_reason: "stop", message: { role: "assistant", content: [{ image: PICTURE }] } }] },
  usage: { image_count: 1, width: 1024, height: 1024 },
});
const taskAccepted = (id) => json({ request_id: "req-v1", output: { task_id: id, task_status: "PENDING" } });
const taskState = (id, status, extra = {}) => json({ request_id: "req-v2", output: { task_id: id, task_status: status, ...extra } });

let calls, steps;
const usage = () => m.save.mock.calls.map(([row]) => row);
const modelId = (publicId) => publicId.split("/").slice(1).join("/");
const request = (path, body, { signal } = {}) => new Request(`http://localhost${path}`, {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal,
});
const invokeImage = (model, extra = {}, signal) => images(request("/v1/images/generations", { model, prompt: PROMPT, ...extra }, { signal }));
const invokeVideo = (model, extra = {}, signal) => videos(request("/v1/video/generations", { model, prompt: PROMPT, ...extra }, { signal }));
const invokeVideoJob = (model) => videoJobsRoute(request("/v1/videos", { model, prompt: PROMPT }), { params: Promise.resolve({ path: [] }) });
const hang = (_url, init) => new Promise((_resolve, reject) => init.signal.addEventListener("abort", () => reject(init.signal.reason), { once: true }));
const sentAuth = (init) => new Headers(init?.headers).get("authorization");
const sentHeader = (init, name) => new Headers(init?.headers).get(name);
const posts = () => calls.filter((call) => call.init?.method === "POST");
const rowFor = (provider, suffix) => {
  const id = `${provider}-${suffix}`;
  return { id, connectionId: id, provider, apiKey: id, isActive: true, authType: "apikey", providerSpecificData: {} };
};
const setSelected = (provider, providerSpecificData) => {
  const row = m.rows.get(`${provider}-selected`);
  m.rows.set(row.id, { ...row, providerSpecificData });
};

beforeEach(() => {
  vi.clearAllMocks(); clearLiveModelLimitsCache();
  m.rows.clear(); m.settings = {};
  m.dir = fs.mkdtempSync(path.join(os.tmpdir(), "register-wave2-dashscope-"));
  process.env.DATA_DIR = m.dir;
  for (const provider of IMAGE_IDS) for (const suffix of ["selected", "other"]) {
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
  it("marks accepted work with the header every combo and fallback stop honors", () => {
    expect("x-durindoor-accepted-job").toBe(ACCEPTED_JOB_HEADER);
  });

  it("records the registration of both modules", () => {
    for (const registration of [IMAGE_REGISTRATION, VIDEO_REGISTRATION]) {
      expect(registration).toMatchObject({ status: "registered", registeredBy: "register-wave2-dashscope-media" });
    }
    expect(IMAGE_REGISTRATION.providers.map((entry) => entry.canonicalId)).toEqual(IMAGE_IDS);
    expect(VIDEO_REGISTRATION.providers.map((entry) => entry.canonicalId)).toEqual(videoCases.map((c) => c.provider));
  });

  it.each(imageCases)("registers $provider image on its existing registry entry", (c) => {
    const entries = REGISTRY.filter((entry) => entry.id === c.provider);
    expect(entries).toHaveLength(1);
    const [entry] = entries;
    expect(entry.serviceKinds).toEqual(c.kinds);
    expect(AI_PROVIDERS[c.provider].serviceKinds).toEqual(entry.serviceKinds);
    // Existing aliases stay, and no other provider claims them.
    for (const alias of [c.alias]) {
      expect([entry.alias, ...(entry.aliases || [])]).toContain(alias);
      expect(REGISTRY.some((other) => other.id !== c.provider && (other.id === alias || other.alias === alias || other.aliases?.includes(alias))), alias).toBe(false);
    }
    // Every source image model is an image row of this identity only.
    const rows = entry.models.filter((row) => row.kind === "image");
    expect(rows.map((row) => row.id)).toEqual(DASHSCOPE_IMAGE_IDENTITIES[c.provider].models.map((model) => model.id));
    expect(rows.map((row) => row.name)).toEqual(DASHSCOPE_IMAGE_IDENTITIES[c.provider].models.map((model) => model.name));
    // New rows append behind the entry's existing rows and repeat no id of it.
    const kinds = entry.models.map((row) => row.kind);
    expect(kinds.indexOf("image")).toBeGreaterThan(kinds.lastIndexOf(undefined));
    if (c.provider === "alibaba") expect(kinds.indexOf("image")).toBeGreaterThan(kinds.lastIndexOf("video"));
    expect(new Set(entry.models.map((row) => row.id)).size).toBe(entry.models.length);
    // The canonical id reaches the registered region-parity instance.
    expect(IMAGE_ADAPTERS[c.provider].adapter).toBe(dashscopeRegionalImageAdapters[c.provider]);
    expect(getImageAdapter(c.provider)).toBe(dashscopeRegionalImageAdapters[c.provider]);
    expect(dashscopeRegionalImageAdapters[c.provider].regions).toEqual(["global-sg", "china-beijing"]);
    expect(mediaTransportSupport("image", c.provider)).toBe("supported");
    // No registry URL opens the OpenAI passthrough or the multipart edits route.
    expect(entry.imageConfig).toBeUndefined();
    expect(getImageEditConfig(PROVIDER_MEDIA[c.provider])).toBeNull();
  });

  it.each(videoCases)("registers $provider video on its existing registry entry", (c) => {
    const entries = REGISTRY.filter((entry) => entry.id === c.provider);
    expect(entries).toHaveLength(1);
    const [entry] = entries;
    expect(entry.serviceKinds).toEqual(c.kinds);
    expect(AI_PROVIDERS[c.provider].serviceKinds).toEqual(entry.serviceKinds);
    for (const alias of [c.alias]) {
      expect([entry.alias, ...(entry.aliases || [])]).toContain(alias);
      expect(REGISTRY.some((other) => other.id !== c.provider && (other.id === alias || other.alias === alias || other.aliases?.includes(alias))), alias).toBe(false);
    }
    const rows = entry.models.filter((row) => row.kind === "video");
    expect(rows.map((row) => row.id)).toEqual(DASHSCOPE_VIDEO_IDENTITIES[c.provider].models.map((model) => model.id));
    expect(rows.map((row) => row.name)).toEqual(DASHSCOPE_VIDEO_IDENTITIES[c.provider].models.map((model) => model.name));
    const kinds = entry.models.map((row) => row.kind);
    expect(kinds.indexOf("video")).toBeGreaterThan(kinds.lastIndexOf(undefined));
    expect(kinds.indexOf("video")).toBeGreaterThan(kinds.indexOf("image"));
    expect(new Set(entry.models.map((row) => row.id)).size).toBe(entry.models.length);
    // The canonical id and the alias reach the registered region-parity instance.
    expect(VIDEO_GENERATION_ADAPTERS[c.provider].adapter).toBe(dashscopeRegionalVideoAdapters[c.provider]);
    expect(getVideoGenerationAdapter(c.provider)).toBe(dashscopeRegionalVideoAdapters[c.provider]);
    expect(getVideoGenerationAdapter(c.alias)).toBe(dashscopeRegionalVideoAdapters[c.provider]);
    expect(mediaTransportSupport("video", c.provider)).toBe("supported");
    // /v1/video/generations only: no async job API and no videoConfig.
    expect(entry.videoConfig).toBeUndefined();
    expect(mediaEndpointSupport("video", "/v1/video/generations", c.provider).supported).toBe(true);
    expect(mediaEndpointSupport("video", "/v1/videos", c.provider).supported).toBe(false);
  });

  it("keeps the other identities, transports and the integrated alibaba client unchanged", () => {
    // alibaba/ali keep the integrated client, its two origins and its own rows.
    expect(getVideoGenerationAdapter("alibaba")).toBe(alibabaVideoAdapter);
    expect(getVideoGenerationAdapter("ali")).toBe(alibabaVideoAdapter);
    expect(alibabaRegistry.models.filter((row) => row.kind === "video").map((row) => row.id)).toEqual([
      "happyhorse-1.1-i2v", "happyhorse-1.1-t2v", "happyhorse-1.1-r2v", "happyhorse-1.0-video-edit",
      "wan2.7-i2v-2026-04-25", "wan2.6-i2v-flash", "wan2.7-t2v-2026-06-12", "wan2.7-r2v-2026-06-12", "wan2.7-videoedit",
    ]);
    expect(alibabaRegistry.models.some((row) => row.id === "wan2.7-t2v")).toBe(false);
    expect(alibabaRegistry.transport).toEqual({
      quirks: { preserveCacheControl: true },
      baseUrl: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions",
      modelsUrl: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1/models",
    });
    // The DashScope variants are not wired for alibaba or any other identity.
    expect(Object.keys(dashscopeRegionalVideoAdapters)).toEqual(videoCases.map((c) => c.provider));
    expect(getVideoGenerationAdapter("alibaba-cn")).toBeNull();
    expect(getImageAdapter("alibaba-cn")).toBeNull();
    expect(getImageAdapter("qwen")).toBeNull();
    // Chat transports, aliases and discovery stay as they were.
    expect(qwenCloudRegistry).toMatchObject({
      alias: "qwc", authType: "apikey", category: "apikey", passthroughModels: true,
      transport: {
        baseUrl: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions",
        validateUrl: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1/models",
        format: "openai",
      },
      modelsFetcher: { url: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1/models", type: "openai" },
    });
    expect(qwenCloudTokenPlanRegistry).toMatchObject({
      alias: "qct", authType: "apikey",
      transport: { baseUrl: "https://token-plan.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1/chat/completions", format: "openai" },
    });
    expect(bailianRegistry.transport).toMatchObject({
      baseUrl: "https://coding-intl.dashscope.aliyuncs.com/apps/anthropic/v1/messages",
      format: "claude",
      auth: { combined: true, header: "Authorization", scheme: "bearer" },
    });
    for (const id of IMAGE_IDS) {
      expect(REGISTRIES[id].models.some((row) => !row.kind), id).toBe(true);
      expect(REGISTRIES[id].alias, id).toBe(imageCases.find((c) => c.provider === id).alias);
    }
  });

  it.each(SHARED_IMAGE_IDS)("resolves the shared image id %s only through the request's own identity", async (id, owners) => {
    // Every owner lists it as its own image row.
    for (const owner of owners) {
      expect(REGISTRIES[owner].models.some((row) => row.kind === "image" && row.id === id), `${owner}/${id}`).toBe(true);
    }
    // An identity that does not list it refuses the id before any network call.
    for (const other of IMAGE_IDS.filter((candidate) => !owners.includes(candidate))) {
      const response = await invokeImage(`${other}/${id}`);
      expect(response.status, `${other}/${id}`).toBe(400);
      expect(await response.text(), `${other}/${id}`).toContain(`Unsupported ${other} image model`);
      expect(calls, `${other}/${id}`).toEqual([]);
      expect(usage()).toEqual([]);
    }
  });

  it("never routes a bare image or video id to a DashScope identity", async () => {
    for (const [invoke, id] of [[invokeImage, "z-image-turbo"], [invokeVideo, "happyhorse-1.1-t2v"]]) {
      const response = await invoke(id);
      expect(response.status).toBeGreaterThanOrEqual(400);
      expect(response.status).toBeLessThan(500);
      expect(calls).toEqual([]);
      expect(usage()).toEqual([]);
    }
  });

  it.each([["image", imageCases], ["video", videoCases]])("lists the registered %s models on the public route without calling a provider", async (kind, list) => {
    // Listing may read unrelated chat catalogs; none of them may reach DashScope media.
    vi.stubGlobal("fetch", vi.fn(async (url) => {
      calls.push({ url: String(url), init: {} });
      return json({ data: [] });
    }));
    const response = await typedModels(new Request(`http://localhost/v1/models/${kind}`), { params: Promise.resolve({ model: [kind] }) });
    expect(response.status).toBe(200);
    const rows = (await response.json()).data;
    for (const c of list) {
      const owners = new Set([c.provider, c.alias]);
      const ids = rows.filter((row) => owners.has(row.owned_by)).map((row) => modelId(row.id));
      const staged = kind === "image" ? DASHSCOPE_IMAGE_IDENTITIES[c.provider].models : DASHSCOPE_VIDEO_IDENTITIES[c.provider].models;
      for (const model of staged) expect(ids, `${c.provider}/${model.id}`).toContain(model.id);
    }
    expect(calls.filter((call) => /\/api\/v1\/(services\/aigc|tasks)/.test(call.url))).toEqual([]);
  });
});

for (const c of imageCases) describe(`${c.provider} image`, () => {
  it.each(c.models)("dispatches %s with the selected credential, native body and one receipt", async (model) => {
    steps.push(imageAnswer);
    const response = await invokeImage(model);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ data: [{ url: PICTURE }] });
    // The result URL is returned, never downloaded.
    expect(calls).toHaveLength(1);
    const [call] = calls;
    expect(call.url).toBe(`${ORIGINS[c.provider]}${IMAGE_PATH}`);
    expect(call.init.method).toBe("POST");
    expect(call.init.redirect).toBe("manual");
    expect(JSON.parse(call.init.body)).toEqual({
      model: modelId(model),
      input: { messages: [{ role: "user", content: [{ text: PROMPT }] }] },
    });
    expect(sentAuth(call.init)).toBe(`Bearer ${c.provider}-selected`);
    expect(JSON.stringify(call.init.headers)).not.toContain(`${c.provider}-other`);
    expect(m.credentials).toHaveBeenCalledTimes(1);
    expect(usage()).toHaveLength(1);
    expect(usage()[0]).toMatchObject({
      provider: c.provider, connectionId: `${c.provider}-selected`,
      modality: "image", endpoint: "/v1/images/generations", nativeUnits: { images: 1 },
      meta: { region: "global-sg", providerImageCount: 1 },
    });
    expect(usage()[0].costSource).not.toBe("accepted-job");
  });

  it.each([401, 429])("returns an upstream refusal %s without leaking the key or charging", async (status) => {
    steps.push(() => json({ code: "InvalidApiKey", message: `echo ${c.provider}-selected` }, status, status === 429 ? { "retry-after": "30" } : {}));
    const response = await invokeImage(c.models[0]);
    expect(response.status).toBe(status);
    expect(await response.text()).not.toContain(`${c.provider}-selected`);
    expect(calls).toHaveLength(1);
    expect(usage()).toEqual([]);
    expect(response.headers.get(ACCEPTED_JOB_HEADER)).toBeNull();
    expect(auth.markAccountUnavailable.mock.calls.every((args) => args[0] === `${c.provider}-selected`)).toBe(true);
  });

  it("never replays an uncertain 500 and records it once", async () => {
    steps.push(() => json({ message: `echo ${c.provider}-selected` }, 500));
    const response = await invokeImage(c.models[0]);
    expect(response.status).toBeGreaterThanOrEqual(500);
    expect(response.headers.get(ACCEPTED_JOB_HEADER)).toBe("1");
    expect(await response.text()).not.toContain(`${c.provider}-selected`);
    expect(calls).toHaveLength(1);
    expect(m.credentials).toHaveBeenCalledTimes(1);
    expect(usage()).toHaveLength(1);
    expect(usage()[0]).toMatchObject({ costSource: "accepted-job", connectionId: `${c.provider}-selected`, provider: c.provider, modality: "image" });
  });

  it.each([
    ["an unknown region", { region: "mars-1" }],
    ["a non-string region", { region: 7 }],
    ["a custom base URL", { baseUrl: "https://attacker.example" }],
  ])("refuses %s before any network call", async (_name, providerSpecificData) => {
    setSelected(c.provider, providerSpecificData);
    const response = await invokeImage(c.models[0]);
    expect(response.status).toBe(400);
    expect(calls).toEqual([]);
    expect(usage()).toEqual([]);
  });

  it.each([{ parameters: { size: "1024x1024" } }, { stream: true }, { response_format: "b64_json" }, { n: 11 }, { quality: "hd" }, { size: "32x32" }])("refuses unsupported input %j before any network call", async (extra) => {
    const response = await invokeImage(c.models[0], extra);
    expect(response.status).toBe(400);
    expect(calls).toEqual([]);
    expect(usage()).toEqual([]);
  });

  it("refuses a redirect without following it and never sends the key to the location", async () => {
    steps.push(() => new Response(null, { status: 302, headers: { location: "https://evil.example.com/steal" } }));
    const response = await invokeImage(c.models[0]);
    expect(response.status).toBe(502);
    expect(calls).toHaveLength(1);
    expect(calls.every((call) => !call.url.includes("evil.example.com"))).toBe(true);
    expect(response.headers.get(ACCEPTED_JOB_HEADER)).toBeNull();
    expect(usage()).toEqual([]);
  });

  it("bounds a stuck submission and records the uncertain outcome once", async () => {
    steps.push(hang);
    const response = await invokeImage(c.models[0]);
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
    const pending = invokeImage(c.models[0], {}, controller.signal);
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    controller.abort();
    expect((await pending).status).toBe(499);
    expect(calls).toHaveLength(1);
    expect(m.credentials).toHaveBeenCalledTimes(1);
    expect(usage()).toHaveLength(1);
    expect(usage()[0].costSource).toBe("accepted-job");
  });
});

for (const c of videoCases) describe(`${c.provider} video`, () => {
  it.each(c.models)("dispatches %s with the selected credential, native body and one receipt", async (model) => {
    steps.push(() => taskAccepted("task-1"), () => taskState("task-1", "SUCCEEDED", { video_url: CLIP }));
    const response = await invokeVideo(model);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ data: [{ url: CLIP, format: "mp4" }] });
    expect(calls.map((call) => [call.init.method, call.url])).toEqual([
      ["POST", `${ORIGINS[c.provider]}${SUBMIT_PATH}`],
      ["GET", `${ORIGINS[c.provider]}/api/v1/tasks/task-1`],
    ]);
    const [submit] = calls;
    expect(sentHeader(submit.init, "x-dashscope-async")).toBe("enable");
    expect(submit.init.redirect).toBe("manual");
    const body = JSON.parse(submit.init.body);
    expect(body.model).toBe(modelId(model));
    expect(body.input).toMatchObject({ prompt: PROMPT });
    // The undated qwen-cloud ids keep their own id on the wire.
    expect(JSON.stringify(body)).not.toMatch(/2026-0[46]-/);
    for (const call of calls) {
      expect(sentAuth(call.init)).toBe(`Bearer ${c.provider}-selected`);
      expect(JSON.stringify(call.init.headers)).not.toContain(`${c.provider}-other`);
    }
    expect(posts()).toHaveLength(1);
    expect(m.credentials).toHaveBeenCalledTimes(1);
    expect(usage()).toHaveLength(1);
    expect(usage()[0]).toMatchObject({
      provider: c.provider, connectionId: `${c.provider}-selected`,
      modality: "video", endpoint: "/v1/video/generations",
      costStatus: "unknown", nativeUnits: { videos: 1 }, meta: { region: "global-sg" },
    });
    expect(usage()[0].costSource).not.toBe("accepted-job");
  });

  it.each([401, 429])("returns an upstream refusal %s without leaking the key or charging", async (status) => {
    steps.push(() => json({ code: "InvalidApiKey", message: `echo ${c.provider}-selected` }, status, status === 429 ? { "retry-after": "30" } : {}));
    const response = await invokeVideo(c.models[0]);
    expect(response.status).toBe(status);
    expect(await response.text()).not.toContain(`${c.provider}-selected`);
    expect(calls).toHaveLength(1);
    expect(usage()).toEqual([]);
    expect(response.headers.get(ACCEPTED_JOB_HEADER)).toBeNull();
    expect(auth.markAccountUnavailable.mock.calls.every((args) => args[0] === `${c.provider}-selected`)).toBe(true);
  });

  it("never replays an uncertain 500 submit and records it once", async () => {
    steps.push(() => json({ message: `echo ${c.provider}-selected` }, 500));
    const response = await invokeVideo(c.models[0]);
    expect(response.status).toBeGreaterThanOrEqual(500);
    expect(response.headers.get(ACCEPTED_JOB_HEADER)).toBe("1");
    expect(await response.text()).not.toContain(`${c.provider}-selected`);
    expect(calls).toHaveLength(1);
    expect(m.credentials).toHaveBeenCalledTimes(1);
    expect(usage()).toHaveLength(1);
    expect(usage()[0]).toMatchObject({ costSource: "accepted-job", connectionId: `${c.provider}-selected`, provider: c.provider, modality: "video" });
  });

  it("records an unknown task outcome once, with no second submit", async () => {
    steps.push(() => taskAccepted("task-9"), () => taskState("task-9", "UNKNOWN_ERROR"));
    const response = await invokeVideo(c.models[0]);
    expect(response.status).toBeGreaterThanOrEqual(500);
    expect(response.headers.get(ACCEPTED_JOB_HEADER)).toBe("1");
    expect(posts()).toHaveLength(1);
    expect(usage()).toHaveLength(1);
    expect(usage()[0]).toMatchObject({ costSource: "accepted-job", connectionId: `${c.provider}-selected` });
  });

  it("returns a failed task without recording possibly billed work", async () => {
    steps.push(() => taskAccepted("task-8"), () => taskState("task-8", "FAILED", { code: "DataInspectionFailed", message: `echo ${c.provider}-selected` }));
    const response = await invokeVideo(c.models[0]);
    expect(response.status).toBe(502);
    expect(await response.text()).not.toContain(`${c.provider}-selected`);
    expect(response.headers.get(ACCEPTED_JOB_HEADER)).toBeNull();
    expect(posts()).toHaveLength(1);
    expect(usage()).toEqual([]);
  });

  it.each([
    ["an unknown region", { region: "mars-1" }],
    ["a non-string region", { region: 7 }],
    ["a custom base URL", { baseUrl: "https://attacker.example" }],
  ])("refuses %s before any network call", async (_name, providerSpecificData) => {
    setSelected(c.provider, providerSpecificData);
    const response = await invokeVideo(c.models[0]);
    expect(response.status).toBe(400);
    expect(calls).toEqual([]);
    expect(usage()).toEqual([]);
  });

  it.each([
    ["poll_timeout_ms", { poll_timeout_ms: 1000 }],
    ["an interval not shorter than the timeout", { timeout_ms: 1000, poll_interval_ms: 2000 }],
    ["a non-numeric timeout", { timeout_ms: "soon" }],
    ["a non-positive interval", { poll_interval_ms: 0 }],
    ["b64_json", { response_format: "b64_json" }],
    ["an unsupported field", { n: 2 }],
  ])("refuses %s before any network call", async (_name, extra) => {
    const response = await invokeVideo(c.models[0], extra);
    expect(response.status).toBe(400);
    expect(calls).toEqual([]);
    expect(usage()).toEqual([]);
  });

  it("refuses a model of another identity before any network call", async () => {
    // wan2.6-i2v-flash is an `alibaba` row; wan2.7-t2v is a `qwen-cloud` row.
    const foreign = c.provider === "qwen-cloud" ? "wan2.6-i2v-flash" : "wan2.7-t2v";
    const response = await invokeVideo(`${c.provider}/${foreign}`);
    expect(response.status).toBe(400);
    expect(await response.text()).toContain(`Unsupported ${c.provider} video model`);
    expect(calls).toEqual([]);
    expect(usage()).toEqual([]);
  });

  it("refuses a submit redirect without following it", async () => {
    steps.push(() => new Response(null, { status: 307, headers: { location: "https://evil.example.com/steal" } }));
    const response = await invokeVideo(c.models[0]);
    expect(response.status).toBe(502);
    expect(calls).toHaveLength(1);
    expect(calls.every((call) => !call.url.includes("evil.example.com"))).toBe(true);
    expect(response.headers.get(ACCEPTED_JOB_HEADER)).toBeNull();
    expect(usage()).toEqual([]);
  });

  it("bounds a stuck submission and records the uncertain outcome once", async () => {
    steps.push(hang);
    const response = await invokeVideo(c.models[0]);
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
    const pending = invokeVideo(c.models[0], {}, controller.signal);
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    controller.abort();
    expect((await pending).status).toBe(499);
    expect(calls).toHaveLength(1);
    expect(m.credentials).toHaveBeenCalledTimes(1);
    expect(usage()).toHaveLength(1);
    expect(usage()[0].costSource).toBe("accepted-job");
  });

  it("does not expose native task ids through the /v1/videos job proxy", async () => {
    const response = await invokeVideoJob(c.models[0]);
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(response.status).toBeLessThan(500);
    expect(calls).toEqual([]);
    expect(usage()).toEqual([]);
  });
});

describe("region rules and accepted bounds", () => {
  it("serves the china-beijing image origin of the selected connection", async () => {
    setSelected("alibaba", { region: "china-beijing" });
    steps.push(imageAnswer);
    const response = await invokeImage("alibaba/qwen-image-3.0-pro");
    expect(response.status).toBe(200);
    expect(calls[0].url).toBe(`${CN_ORIGINS.alibaba}${IMAGE_PATH}`);
    expect(usage()[0].meta.region).toBe("china-beijing");
  });

  it.each(videoCases)("serves the china-beijing video origins of the selected $provider connection", async (c) => {
    setSelected(c.provider, { region: "cn" });
    steps.push(() => taskAccepted("task-cn"), () => taskState("task-cn", "SUCCEEDED", { video_url: CLIP }));
    const response = await invokeVideo(c.models[0]);
    expect(response.status).toBe(200);
    expect(calls[0].url).toBe(`${CN_ORIGINS[c.provider]}${SUBMIT_PATH}`);
    expect(calls[1].url).toBe(`${CN_ORIGINS[c.provider]}/api/v1/tasks/task-cn`);
    expect(usage()[0].meta.region).toBe("china-beijing");
  });

  it("treats a saved source chat preset as no base URL and keeps the region deciding", async () => {
    setSelected("qwen-cloud", { baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1" });
    steps.push(imageAnswer);
    const image = await invokeImage("qwen-cloud/wan2.7-image-pro");
    expect(image.status).toBe(200);
    expect(calls[0].url).toBe(`${ORIGINS["qwen-cloud"]}${IMAGE_PATH}`);
    calls = []; steps = [];
    steps.push(() => taskAccepted("task-preset"), () => taskState("task-preset", "SUCCEEDED", { video_url: CLIP }));
    const video = await invokeVideo("qwen-cloud/happyhorse-1.1-t2v");
    expect(video.status).toBe(200);
    expect(calls[0].url).toBe(`${ORIGINS["qwen-cloud"]}${SUBMIT_PATH}`);
  });

  it("refuses an input image for a text-only model before any network call", async () => {
    for (const [provider, model] of [["alibaba", "wan2.6-t2i"], ["alibaba", "z-image-turbo"], ["qwen-cloud", "z-image-turbo"]]) {
      const response = await invokeImage(`${provider}/${model}`, { image: FRAME });
      expect(response.status, `${provider}/${model}`).toBe(400);
      expect(calls, `${provider}/${model}`).toEqual([]);
      expect(usage()).toEqual([]);
    }
  });

  it("sends an image-to-video first frame as media and keeps the model on the wire", async () => {
    steps.push(() => taskAccepted("task-i2v"), () => taskState("task-i2v", "SUCCEEDED", { video_url: CLIP }));
    const response = await invokeVideo("bailian-coding-plan/happyhorse-1.1-i2v", { image: FRAME });
    expect(response.status).toBe(200);
    const body = JSON.parse(calls[0].init.body);
    expect(body.model).toBe("happyhorse-1.1-i2v");
    expect(body.input.media).toEqual([{ type: "first_frame", url: FRAME }]);
  });
});
