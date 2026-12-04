// UC Direct native image and video, registered on the existing uc-direct
// provider (register-wave3-uc-video-image, #2034). Public routes over a closed
// mock network: every request is answered below, any other request fails the
// test, and every key is synthetic. Passing here says nothing about the live service.
import fs from "node:fs";
import { readFileSync } from "node:fs";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Fixture storage isolation: claim a private DATA_DIR before any application
// import and restore only our own env key.
const isolated = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs");
  const os = process.getBuiltinModule("node:os");
  const path = process.getBuiltinModule("node:path");
  const had = Object.hasOwn(process.env, "DATA_DIR");
  const previous = process.env.DATA_DIR;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "register-wave3-uc-media-data-"));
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
// The registered video instance, rebuilt with short real deadlines and no poll
// wait. Nothing else about the adapter changes.
vi.mock("../../open-sse/services/providerParity/native-uc-video-image/index.js", async (original) => {
  const a = await original();
  return {
    ...a,
    ucVideoAdapter: a.createUcVideoAdapter({ timeoutMs: 2_000, submitTimeoutMs: 2_000, requestTimeoutMs: 2_000, pollIntervalMs: 0, wait: async () => {} }),
  };
});

import { POST as images } from "../../src/app/api/v1/images/generations/route.js";
import { POST as videos } from "../../src/app/api/v1/video/generations/route.js";
import { getImageAdapter } from "../../open-sse/handlers/imageProviders/index.js";
import { getVideoGenerationAdapter } from "../../open-sse/handlers/videoProviders/index.js";
import { PROVIDERS, PROVIDER_MEDIA, PROVIDER_MODELS } from "../../open-sse/providers/index.js";
import {
  UC_IMAGE_MODELS,
  UC_VIDEO_MODELS,
  ucImageAdapter,
  ucVideoAdapter,
} from "../../open-sse/services/providerParity/native-uc-video-image/index.js";

const API = "https://api.uncensored.com/api/v1";
const IMAGE_URL = `${API}/images/generations`;
const VIDEO_URL = `${API}/videos/generations`;
const STATUS_URL = `${API}/videos/status/job-1`;
const KEY = "uai_sk_live_SYNTHETIC_selected";
const PROMPT = "a lantern floating over a lake";
const IMG = "https://cdn.uncensored.com/out/img-1.png";
const MP4_URL = "https://videogen.moveinwater.com/vid-1.mp4";
const REGISTRATION = JSON.parse(readFileSync(new URL(
  "../../open-sse/services/providerParity/native-uc-video-image/registration.json", import.meta.url), "utf8"));

const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });
const request = (path, body) => new Request(`http://localhost${path}`, {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
});
const invokeImage = (extra = {}) => images(request("/v1/images/generations", { model: "uc-direct/seedream-v5", prompt: PROMPT, ...extra }));
const invokeVideo = (extra = {}) => videos(request("/v1/video/generations", { model: "ucd/t2v-standard", prompt: PROMPT, ...extra }));
const header = (init, name) => new Headers(init?.headers).get(name);

let fetchMock;
let steps;

beforeEach(() => {
  vi.clearAllMocks();
  m.settings = {};
  m.rows.clear();
  const row = { id: "uc-selected", connectionId: "uc-selected", provider: "uc-direct", apiKey: KEY, isActive: true, authType: "apikey", providerSpecificData: {} };
  m.rows.set(row.id, row);
  m.credentials = vi.fn(async (_provider, excluded) => excluded?.has?.(row.id) ? null : { ...row, _connection: { ...row } });
  m.save = vi.fn(async () => true);
  steps = [];
  fetchMock = vi.fn(async (url) => {
    const step = steps.shift();
    if (!step) throw new Error(`unexpected network request: ${url}`);
    return step;
  });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());
afterAll(() => {
  if (isolated.had) process.env.DATA_DIR = isolated.previous;
  else delete process.env.DATA_DIR;
  fs.rmSync(isolated.dir, { recursive: true, force: true });
});

describe("registration identity", () => {
  it("adds image and video to uc-direct and keeps its chat transport", () => {
    for (const id of ["uc-direct", "ucd"]) {
      expect(getImageAdapter(id)).toBe(ucImageAdapter);
      expect(getVideoGenerationAdapter(id)).toBe(ucVideoAdapter);
    }
    expect(getImageAdapter("uc")).toBeNull();
    expect(getVideoGenerationAdapter("uc")).toBeNull();
    expect(PROVIDER_MEDIA["uc-direct"].serviceKinds).toEqual(["llm", "image", "video"]);
    expect(PROVIDER_MEDIA["uc-direct"].imageConfig).toEqual({ baseUrl: IMAGE_URL, authType: "apikey", authHeader: "x-api-key" });
    expect(PROVIDER_MEDIA["uc-direct"].videoConfig).toBeUndefined();
    expect(PROVIDER_MEDIA["uc-direct"].modelsFetcher).toEqual({ url: `${API}/models`, type: "openai" });
    expect(PROVIDERS["uc-direct"]).toMatchObject({ baseUrl: `${API}/chat/completions`, validateUrl: `${API}/models` });
    expect(PROVIDERS["uc-direct"].auth).toMatchObject({ header: "x-api-key", scheme: "raw" });
    expect(PROVIDER_MODELS.ucd.map((model) => [model.id, model.kind])).toEqual([
      ...UC_IMAGE_MODELS.map((model) => [model.id, "image"]),
      ...UC_VIDEO_MODELS.map((model) => [model.id, "video"]),
    ]);
    expect(REGISTRATION.status).toBe("registered");
    expect(REGISTRATION.registeredBy).toBe("register-wave3-uc-video-image");
  });
});

describe("registered UC Direct image route (closed mock network)", () => {
  it("posts once with the selected key and records accounting once", async () => {
    steps.push(json({ created: 1_700_000_000, data: [{ url: IMG }] }));
    const response = await invokeImage({ size: "1024x1024" });
    expect(response.status).toBe(200);
    expect((await response.json()).data).toEqual([{ url: IMG }]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe(IMAGE_URL);
    expect(header(init, "x-api-key")).toBe(KEY);
    expect(header(init, "authorization")).toBeNull();
    expect(init.redirect).toBe("manual");
    expect(JSON.parse(init.body)).toEqual({ model: "seedream-v5", prompt: PROMPT, n: 1, size: "1024x1024" });
    expect(m.save).toHaveBeenCalledTimes(1);
    expect(m.save.mock.calls[0][0]).toMatchObject({ provider: "uc-direct", connectionId: "uc-selected", nativeUnits: { images: 1 } });
  });

  it("redacts an upstream 5xx and records uncertain work once without replay", async () => {
    steps.push(json({ error: { code: "server_error", message: `echo ${KEY}` } }, 503));
    const response = await invokeImage();
    expect(response.status).toBe(502);
    expect(await response.text()).not.toContain(KEY);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(m.save).toHaveBeenCalledTimes(1);
    expect(m.save.mock.calls[0][0]).toMatchObject({ costSource: "accepted-job", connectionId: "uc-selected" });
  });

  it("refuses n above 4 without network or accounting", async () => {
    const response = await invokeImage({ n: 5 });
    expect(response.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(m.save).not.toHaveBeenCalled();
  });
});

describe("registered UC Direct video route (closed mock network)", () => {
  it("submits once, polls the UC status_url and returns the result URL", async () => {
    steps.push(
      json({ request_id: "job-1", status: "pending", status_url: STATUS_URL }),
      json({ request_id: "job-1", status: "completed", video_url: MP4_URL, duration: 5 }),
    );
    const response = await invokeVideo({ duration: 5 });
    expect(response.status).toBe(200);
    expect((await response.json()).data).toEqual([{ url: MP4_URL, format: "mp4", request_id: "job-1" }]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [[submitUrl, submit], [pollUrl, poll]] = fetchMock.mock.calls;
    expect(String(submitUrl)).toBe(VIDEO_URL);
    expect(submit.method).toBe("POST");
    expect(header(submit, "x-api-key")).toBe(KEY);
    expect(JSON.parse(submit.body)).toMatchObject({ model: "t2v-standard", prompt: PROMPT });
    expect(String(pollUrl)).toBe(STATUS_URL);
    expect(header(poll, "x-api-key")).toBe(KEY);
    expect(m.save).toHaveBeenCalledTimes(1);
    expect(m.save.mock.calls[0][0]).toMatchObject({ provider: "uc-direct", connectionId: "uc-selected", nativeUnits: { videos: 1 } });
  });

  it("redacts an upstream 5xx submit and records uncertain work once without replay", async () => {
    steps.push(json({ error: { code: "server_error", message: `echo ${KEY}` } }, 503));
    const response = await invokeVideo();
    expect(response.status).toBe(502);
    expect(await response.text()).not.toContain(KEY);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(m.save).toHaveBeenCalledTimes(1);
    expect(m.save.mock.calls[0][0]).toMatchObject({ costSource: "accepted-job", connectionId: "uc-selected" });
  });

  it("refuses an image-to-video model without an input image, without network or accounting", async () => {
    const response = await invokeVideo({ model: "uc-direct/i2v-pro" });
    expect(response.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(m.save).not.toHaveBeenCalled();
  });
});
