// App -> core Firefly web adapter wiring. The real /v1/images/generations and
// /v1/video/generations handlers dispatch adobe-firefly-web through the real
// image/video cores with the app adapter (lazy DATA_DIR callback) passed as a
// trusted in-process `adapterOverride`; every other provider still resolves
// through the shared registry.
//
// The browser flow is inert (runFireflyWebUiGeneration is mocked): no browser
// launches, no profile is created, no network is used. Account storage, usage
// rows, caller admission and logging are substituted; credentials are synthetic.
import fs from "node:fs";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { closeAdapterWithin } from "./helpers/closeAdapterWithin.js";

const isolated = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs");
  const os = process.getBuiltinModule("node:os");
  const path = process.getBuiltinModule("node:path");
  const had = Object.hasOwn(process.env, "DATA_DIR");
  const previous = process.env.DATA_DIR;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "app-firefly-wiring-data-"));
  process.env.DATA_DIR = dir;
  return { dir, had, previous };
});

const m = vi.hoisted(() => ({ credentials: vi.fn(), save: vi.fn(), dataDirLoads: 0, flowCalls: [], flowResult: null }));

vi.mock("../../src/lib/dataDir.js", () => ({
  getDataDir: () => process.env.DATA_DIR,
  get DATA_DIR() {
    m.dataDirLoads++;
    return process.env.DATA_DIR;
  },
}));

// Inert browser flow: records what the adapter handed it, resolves the
// storage callback exactly as the real flow would (after validation, right
// before the profile), and returns the configured synthetic outcome.
vi.mock("../../open-sse/services/fireflyWebUi/flow.js", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    runFireflyWebUiGeneration: vi.fn(async (options) => {
      const loadsBefore = m.dataDirLoads;
      const resolved = typeof options.deps?.dataDir === "function" ? await options.deps.dataDir() : options.deps?.dataDir;
      m.flowCalls.push({ options, loadsBefore, loadsAfter: m.dataDirLoads, resolved });
      return m.flowResult(options);
    }),
  };
});

vi.mock("../../open-sse/handlers/imageProviders/index.js", async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, getImageAdapter: vi.fn(actual.getImageAdapter) };
});
vi.mock("../../open-sse/handlers/videoProviders/index.js", async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, getVideoGenerationAdapter: vi.fn(actual.getVideoGenerationAdapter) };
});

vi.mock("@/lib/localDb", () => ({
  getSettings: vi.fn(async () => ({})),
  getApiKeyByKey: vi.fn(async () => null),
  getApiKeyById: vi.fn(async () => null),
  getApiKeyUsageTotals: vi.fn(async () => ({})),
  getComboForModel: vi.fn(async () => null),
  getCustomModels: vi.fn(async () => []),
  getSyncedModelCatalog: vi.fn(async () => null),
  getProviderNodes: vi.fn(async () => []),
  getProviderConnections: vi.fn(async () => []),
  getProviderConnectionById: vi.fn(async () => null),
  getApiKeyProviderConnectionIds: vi.fn(async () => []),
  getProxyPoolById: vi.fn(async () => null),
  saveRequestUsage: m.save,
  updateProviderConnection: vi.fn(async () => null),
  recordProviderConnectionFallbackState: vi.fn(async () => ({ applied: false })),
}));
vi.mock("@/shared/services/providerRateLimitEvidence", () => ({
  recordProviderRateLimitEvidence: vi.fn(async () => {}),
  clearProviderRateLimitEvidence: vi.fn(async () => {}),
}));
vi.mock("@/lib/webhooks/index.js", () => ({ notifyWebhookEvent: vi.fn() }));
vi.mock("@/lib/db/repos/mediaJobsRepo.js", () => ({ createMediaJob: vi.fn(), getMediaJob: vi.fn(), finishMediaJob: vi.fn() }));
vi.mock("../../src/sse/services/auth.js", () => ({
  getProviderCredentialsWithQuotaPreflight: m.credentials,
  getNoAuthProviderCredentials: vi.fn(),
  // A terminal account answer: these tests never fall back to another account.
  markAccountUnavailable: vi.fn(async () => ({ shouldFallback: false })),
  clearAccountError: vi.fn(async () => {}),
  resolveClientApiKey: vi.fn(async () => ({ apiKey: "caller-key", auth: { ok: true, apiKeyId: "caller-id", billingEpoch: null } })),
  extractApiKey: vi.fn(),
  hasValidCliToken: vi.fn(),
}));
vi.mock("../../src/sse/services/model.js", () => ({
  getModelInfo: vi.fn(async (model) => {
    const [provider, ...rest] = String(model).split("/");
    return { provider, model: rest.join("/") };
  }),
  getComboModels: vi.fn(async () => null),
  getComboCanonicalName: vi.fn(async () => null),
}));
vi.mock("../../src/sse/services/tokenRefresh.js", () => ({
  updateProviderCredentials: vi.fn(),
  refreshWithRetry: vi.fn(async () => null),
  checkAndRefreshToken: vi.fn(async (_provider, credentials) => credentials),
}));
vi.mock("../../src/sse/utils/logger.js", () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(), request: vi.fn() }));
vi.mock("../../src/sse/services/mediaRoutes.js", () => ({
  wantsDefaultRoute: () => false,
  resolveMediaRoute: vi.fn(),
  defaultRouteComboOptions: () => ({}),
  listMediaRouteCandidates: vi.fn(),
  providerOfModelId: vi.fn(),
  supportsVideoJobs: () => false,
}));
vi.mock("../../open-sse/services/comboRoutingPolicy.js", () => ({ getComboRoutingPolicy: vi.fn(async () => null) }));

const imageProviders = await import("../../open-sse/handlers/imageProviders/index.js");
const videoProviders = await import("../../open-sse/handlers/videoProviders/index.js");
const { mediaAccounting } = await import("../../open-sse/handlers/mediaAccounting.js");
const { createErrorResult } = await import("../../open-sse/utils/error.js");
const { ACCEPTED_JOB_HEADER } = await import("../../open-sse/services/combo.js");
const { appFireflyDataDir } = await import("../../src/sse/services/fireflyWebAdapters.js");
const { handleImageGeneration } = await import("../../src/sse/handlers/imageGeneration.js");
const { handleVideoGeneration } = await import("../../src/sse/handlers/video.js");

const FIREFLY = "adobe-firefly-web";
const SECRET = "synthetic-firefly-wiring-secret";
const selected = (provider) => ({ connectionId: `${provider}-conn`, provider, authType: "apikey", apiKey: SECRET, providerSpecificData: {} });
const post = (url, body) => new Request(`http://localhost${url}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const image = (body) => handleImageGeneration(post("/v1/images/generations", body));
const video = (body) => handleVideoGeneration(post("/v1/video/generations", body));
const b64 = (kind) => new Response(JSON.stringify({ created: 1, data: [{ b64_json: "AAAA", mime_type: kind === "image" ? "image/png" : "video/mp4", output_format: kind === "image" ? "png" : "mp4" }] }), { status: 200, headers: { "content-type": "application/json" } });

beforeEach(() => {
  vi.clearAllMocks();
  m.flowCalls.length = 0;
  m.dataDirLoads = 0;
  m.save.mockResolvedValue(true);
  m.flowResult = (options) => ({ success: true, response: b64(options.kind), accounting: mediaAccounting(null, FIREFLY, options.kind) });
  m.credentials.mockReset().mockImplementation(async (provider) => selected(provider));
});

afterAll(async () => {
  try {
    await closeAdapterWithin(globalThis._dbAdapter, isolated.dir);
    fs.rmSync(isolated.dir, { recursive: true, force: true });
  } finally {
    if (isolated.had) process.env.DATA_DIR = isolated.previous;
    else delete process.env.DATA_DIR;
  }
});

describe("app handlers bind the app Firefly adapters", () => {
  it.each([
    ["image", () => image({ prompt: "a fox in the snow", model: `${FIREFLY}/synthetic-image`, response_format: "b64_json" })],
    ["video", () => video({ prompt: "waves at dusk", model: `${FIREFLY}/synthetic-video` })],
  ])("%s dispatches through the app adapter with the lazy DATA_DIR callback", async (kind, send) => {
    const response = await send();
    expect(response.status).toBe(200);
    expect(m.flowCalls).toHaveLength(1);
    const [{ options, loadsBefore, loadsAfter, resolved }] = m.flowCalls;
    expect(options.kind).toBe(kind);
    // The app callback, not the registry default (which has no dataDir).
    expect(options.deps.dataDir).toBe(appFireflyDataDir);
    // DATA_DIR is read only when the flow asks for profile storage.
    expect(loadsBefore).toBe(0);
    expect(loadsAfter).toBe(1);
    expect(resolved).toBe(isolated.dir);
    // The image core never consulted the registry for the bound provider. (The
    // video route's support check may still look it up; the dispatched adapter
    // is proven app-bound by the dataDir callback above, which the registry
    // default adapter does not carry.)
    if (kind === "image") expect(imageProviders.getImageAdapter).not.toHaveBeenCalledWith(FIREFLY);
    // No adapter or callback leaks into the serialized body or credentials.
    expect(JSON.stringify(options.body)).not.toMatch(/adapter|dataDir/i);
    expect(Object.values(options.credentials).some((value) => typeof value === "function")).toBe(false);
    expect(options.credentials).not.toHaveProperty("adapterOverride");
  });

  it.each([
    ["image", () => image({ prompt: "p", model: `${FIREFLY}/synthetic-image`, response_format: "b64_json" })],
    ["video", () => video({ prompt: "p", model: `${FIREFLY}/synthetic-video` })],
  ])("%s propagates an accepted job and its outcome from the app adapter", async (kind, send) => {
    let acceptedJob;
    m.flowResult = (options) => {
      acceptedJob = { ...mediaAccounting(null, FIREFLY, options.kind), costSource: "accepted-job", meta: { jobState: "outcome_unknown", reason: "result timeout", correlationId: "corr-1" } };
      return { ...createErrorResult(504, "Adobe Firefly web UI outcome unknown"), outcome: "outcome_unknown", acceptedJob };
    };
    const response = await send();
    expect(m.flowCalls).toHaveLength(1);
    expect(m.flowCalls[0].options.kind).toBe(kind);
    expect(m.flowCalls[0].options.deps.dataDir).toBe(appFireflyDataDir);
    expect(response.status).toBe(504);
    // The route marks the accepted job so no combo resubmits it, and records it once.
    expect(response.headers.get(ACCEPTED_JOB_HEADER)).toBe("1");
    expect(await response.text()).not.toContain(SECRET);
    const recorded = m.save.mock.calls.map(([event]) => event).filter((event) => event?.costSource === "accepted-job");
    expect(recorded).toHaveLength(1);
    expect(recorded[0]).toMatchObject({ provider: FIREFLY, connectionId: `${FIREFLY}-conn`, modality: kind });
  });

  it("keeps the response-format guard ahead of the app adapter", async () => {
    const response = await image({ prompt: "p", model: `${FIREFLY}/synthetic-image`, response_format: "url" });
    expect(response.status).toBe(400);
    expect(m.flowCalls).toEqual([]);
    const videoResponse = await video({ prompt: "p", model: `${FIREFLY}/synthetic-video`, response_format: "url" });
    expect(videoResponse.status).toBe(400);
    expect(m.flowCalls).toEqual([]);
  });

  it("refuses a missing prompt before any adapter work", async () => {
    expect((await video({ model: `${FIREFLY}/synthetic-video` })).status).toBe(400);
    expect(m.flowCalls).toEqual([]);
  });
});

describe("other providers still resolve through the shared registry", () => {
  it("image: a non-Firefly provider uses the registry adapter", async () => {
    const generate = vi.fn(async () => ({ success: true, response: b64("image"), accounting: mediaAccounting(null, "synthetic-registry", "image") }));
    imageProviders.getImageAdapter.mockImplementation((provider) => (provider === "synthetic-registry" ? { generate } : null));
    const response = await image({ prompt: "p", model: "synthetic-registry/m" });
    expect(imageProviders.getImageAdapter).toHaveBeenCalledWith("synthetic-registry");
    expect(generate).toHaveBeenCalledTimes(1);
    expect(response.status).toBe(200);
    expect(m.flowCalls).toEqual([]);
  });

  it("video: a non-Firefly provider uses the registry adapter", async () => {
    const generate = vi.fn(async () => ({ success: true, response: b64("video"), accounting: mediaAccounting(null, "synthetic-registry", "video") }));
    videoProviders.getVideoGenerationAdapter.mockImplementation((provider) => (provider === "synthetic-registry" ? { generate, responseFormats: ["b64_json"], defaultResponseFormat: "b64_json" } : null));
    const response = await video({ prompt: "p", model: "synthetic-registry/m" });
    expect(videoProviders.getVideoGenerationAdapter).toHaveBeenCalledWith("synthetic-registry");
    expect(generate).toHaveBeenCalledTimes(1);
    expect(response.status).toBe(200);
    expect(m.flowCalls).toEqual([]);
  });
});
