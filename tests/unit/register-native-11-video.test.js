// Batch 11 public registration: native synchronous video for MiniMax,
// OpenRouter, xAI and Grok CLI, and the source-disabled Google Flow provider
// registered fail-fast. Real public routes and the registered adapters over a
// closed network: every request is answered below, an unexpected one fails the
// test, and every credential is synthetic. Passing here says nothing about the
// live services.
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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "register-native-11-data-"));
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

// Google Flow is a NEW provider. The generated registry index is written by
// a later unit, so its entry is injected here exactly as that unit will add it.
vi.mock("../../open-sse/providers/registry/index.js", async (original) => {
  const actual = await original();
  const { default: googleflow } = await import("../../open-sse/providers/registry/googleflow.js");
  const list = actual.default.some((entry) => entry.id === "googleflow") ? actual.default : [...actual.default, googleflow];
  return { ...actual, default: list };
});

// The registered default instances, rebuilt with short real deadlines and no
// poll wait. Nothing else about the adapters changes.
const BOUNDS = vi.hoisted(() => ({ timeoutMs: 300, submitTimeoutMs: 300, requestTimeoutMs: 300, pollIntervalMs: 1, wait: async () => {} }));
vi.mock("../../open-sse/services/providerParity/native-minimax-video/index.js", async (original) => {
  const a = await original();
  return { ...a, minimaxVideoAdapter: a.createMinimaxVideoAdapter(BOUNDS) };
});
vi.mock("../../open-sse/services/providerParity/native-openrouter-video/index.js", async (original) => {
  const a = await original();
  return { ...a, openrouterVideoAdapter: a.createOpenrouterVideoAdapter({ ...BOUNDS, contentTimeoutMs: 300 }) };
});
vi.mock("../../open-sse/services/providerParity/native-xai-video/index.js", async (original) => {
  const a = await original();
  return { ...a, xaiVideoAdapter: a.createXaiVideoAdapter(BOUNDS) };
});
vi.mock("../../open-sse/services/providerParity/native-grok-cli-video/index.js", async (original) => {
  const a = await original();
  return { ...a, grokCliVideoAdapter: a.createGrokCliVideoAdapter(BOUNDS) };
});

import { POST as videos } from "../../src/app/api/v1/video/generations/route.js";
import { clearLiveModelLimitsCache } from "../../open-sse/services/liveModelLimits.js";
import { mediaEndpointSupport, mediaTransportSupport, supportsVideoJobs } from "../../src/sse/services/mediaTransport.js";
import { getVideoGenerationAdapter } from "../../open-sse/handlers/videoProviders/index.js";
import { handleVideoGenerationCore, supportsVideoGeneration } from "../../open-sse/handlers/videoGenerationCore.js";
import { getVideoConfig } from "../../open-sse/handlers/videoCore.js";
import { PROVIDERS } from "../../open-sse/providers/index.js";
import { AI_PROVIDERS } from "../../src/shared/constants/providers.js";
import REGISTRY from "../../open-sse/providers/registry/index.js";
import minimax from "../../open-sse/providers/registry/minimax.js";
import openrouter from "../../open-sse/providers/registry/openrouter.js";
import xai from "../../open-sse/providers/registry/xai.js";
import grokCli from "../../open-sse/providers/registry/grok-cli.js";
import googleflow from "../../open-sse/providers/registry/googleflow.js";
import { MINIMAX_VIDEO_MODELS } from "../../open-sse/services/providerParity/native-minimax-video/index.js";
import { OPENROUTER_VIDEO_MODELS } from "../../open-sse/services/providerParity/native-openrouter-video/index.js";
import { XAI_VIDEO_MODELS } from "../../open-sse/services/providerParity/native-xai-video/index.js";
import { GROK_CLI_VIDEO_MODELS } from "../../open-sse/services/providerParity/native-grok-cli-video/index.js";
import {
  GOOGLE_FLOW_UNSUPPORTED_REASON,
  GOOGLE_FLOW_VIDEO_MODELS,
  googleFlowVideoAdapter,
} from "../../open-sse/services/providerParity/native-googleflow-video/index.js";
import * as auth from "../../src/sse/services/auth.js";
import { checkAndRefreshToken } from "../../src/sse/services/tokenRefresh.js";

const MINIMAX = "https://api.minimax.io";
const OPENROUTER = "https://openrouter.ai/api/v1";
const XAI = "https://api.x.ai/v1/videos";
const GROK = "https://cli-chat-proxy.grok.com/v1/videos";
const OUT = "https://public-cdn-video.example.com/out-a.mp4?sig=1";
const XOUT = "https://vidgen.x.ai/out/a.mp4?sig=1";
const MP4 = Buffer.from([0, 0, 0, 32, 102, 116, 121, 112, 105, 115, 111, 109]);
const PROMPT = "a lantern drifting over a misty forest";
const UNIT = "register-native-11-video";
const MODULES = ["minimax", "openrouter", "xai", "grok-cli", "googleflow"];

const json = (value, status = 200, headers = {}) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json", ...headers } });
const leaky = (status, secret) => json({ error: { message: `upstream echo ${secret} ${PROMPT}` }, base_resp: { status_code: 1004, status_msg: `echo ${secret}` } }, status);
const minimaxOk = { status_code: 0, status_msg: "success" };
let calls, steps;
const usage = () => m.save.mock.calls.map(([row]) => row);
const request = (body, { signal } = {}) => new Request("http://localhost/v1/video/generations", {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal,
});
const header = (init, name) => new Headers(init?.headers).get(name);
const registration = (id) => JSON.parse(fs.readFileSync(new URL(`../../open-sse/services/providerParity/native-${id}-video/registration.json`, import.meta.url), "utf8"));

// One case per module: the selected connection, the public model ids, the
// native wire sequence of one successful run, one upstream refusal on submit
// and one bound refusal answered before anything is sent.
const cases = [
  {
    name: "minimax", provider: "minimax", secret: "minimax-SYNTHETIC-key-a",
    row: { authType: "apikey", apiKey: "minimax-SYNTHETIC-key-a" },
    models: ["minimax/MiniMax-Hailuo-02", "minimax/T2V-01-Director"],
    // 6 s is the one duration both models take for text-to-video.
    extra: { duration: 6 },
    success: () => steps.push(
      (url, init) => {
        expect(url).toBe(`${MINIMAX}/v1/video_generation`);
        expect(JSON.parse(init.body)).toMatchObject({ prompt: PROMPT });
        return json({ task_id: "t-1", base_resp: minimaxOk });
      },
      (url) => {
        expect(url).toBe(`${MINIMAX}/v1/query/video_generation?task_id=t-1`);
        return json({ task_id: "t-1", status: "Success", file_id: "f-1", base_resp: minimaxOk });
      },
      (url) => {
        expect(url).toBe(`${MINIMAX}/v1/files/retrieve?file_id=f-1`);
        return json({ file: { file_id: "f-1", download_url: OUT }, base_resp: minimaxOk });
      },
    ),
    output: (payload) => expect(payload.data).toEqual([{ url: OUT, format: "mp4" }]),
    origin: MINIMAX,
    // T2V-01-Director is text-to-video at 6 s only.
    bound: { model: "minimax/T2V-01-Director", duration: 10 },
    boundMessage: /duration/,
  },
  {
    name: "openrouter", provider: "openrouter", secret: "sk-or-v1-SYNTHETIC-key-a",
    row: { authType: "apikey", apiKey: "sk-or-v1-SYNTHETIC-key-a" },
    models: ["openrouter/alibaba/wan-3.0", "openrouter/google/veo-3.1"],
    extra: { duration: 5, aspect_ratio: "16:9" },
    success: () => steps.push(
      (url, init) => {
        expect(url).toBe(`${OPENROUTER}/videos`);
        expect(header(init, "http-referer")).toBeNull();
        expect(header(init, "x-title")).toBeNull();
        return json({ id: "job-1", polling_url: `${OPENROUTER}/videos/job-1`, status: "pending" }, 202);
      },
      (url) => {
        expect(url).toBe(`${OPENROUTER}/videos/job-1`);
        return json({ id: "job-1", status: "completed", unsigned_urls: [`${OPENROUTER}/videos/job-1/content?index=0`] });
      },
      (url) => {
        expect(url).toBe(`${OPENROUTER}/videos/job-1/content?index=0`);
        return new Response(MP4, { status: 200, headers: { "content-type": "video/mp4" } });
      },
    ),
    output: (payload) => expect(payload.data).toEqual([expect.objectContaining({ b64_json: MP4.toString("base64"), format: "mp4" })]),
    origin: "https://openrouter.ai",
    bound: { model: "openrouter/alibaba/wan-3.0", response_format: "url" },
    boundMessage: /b64_json/,
  },
  {
    name: "xai", provider: "xai", secret: "xai-SYNTHETIC-key-a-00000001",
    row: { authType: "apikey", apiKey: "xai-SYNTHETIC-key-a-00000001" },
    models: ["xai/grok-imagine-video", "xai/grok-imagine-video-1.5"],
    extra: { duration: 8, aspect_ratio: "16:9" },
    success: () => steps.push(
      (url) => {
        expect(url).toBe(`${XAI}/generations`);
        return json({ request_id: "req_1" });
      },
      (url) => {
        expect(url).toBe(`${XAI}/req_1`);
        return json({ status: "done", video: { url: XOUT, duration: 8 }, model: "grok-imagine-video" });
      },
    ),
    output: (payload) => expect(payload.data).toEqual([{ url: XOUT, format: "mp4" }]),
    origin: "https://api.x.ai",
    bound: { model: "xai/grok-imagine-video", duration: 16 },
    boundMessage: /1 to 15/,
  },
  {
    name: "grok-cli", provider: "grok-cli", secret: "grok-SYNTHETIC-oauth-token-a-0001",
    row: { authType: "oauth", accessToken: "grok-SYNTHETIC-oauth-token-a-0001", refreshToken: "grok-SYNTHETIC-refresh-a" },
    models: ["grok-cli/grok-imagine-video", "gb/grok-imagine-video"],
    extra: { duration: 6, aspect_ratio: "16:9" },
    success: () => steps.push(
      (url, init) => {
        expect(url).toBe(`${GROK}/generations`);
        expect(header(init, "x-xai-token-auth")).toBe("xai-grok-cli");
        expect(header(init, "x-grok-client-identifier")).toBe("grok-shell");
        return json({ request_id: "req_g" });
      },
      (url) => {
        expect(url).toBe(`${GROK}/req_g`);
        return json({ status: "done", video: { url: XOUT, duration: 6 } });
      },
    ),
    output: (payload) => expect(payload.data).toEqual([{ url: XOUT, format: "mp4" }]),
    origin: "https://cli-chat-proxy.grok.com",
    bound: { model: "grok-cli/grok-imagine-video", n: 2 },
    boundMessage: /n=1|one video/i,
  },
];

beforeEach(() => {
  vi.clearAllMocks(); clearLiveModelLimitsCache();
  m.rows.clear(); m.settings = {};
  m.dir = fs.mkdtempSync(path.join(os.tmpdir(), "register-native-11-"));
  process.env.DATA_DIR = m.dir;
  for (const c of cases) {
    const id = `${c.provider}-selected`;
    // A saved base URL must never redirect the credential.
    m.rows.set(id, { id, connectionId: id, provider: c.provider, isActive: true, ...c.row, providerSpecificData: { baseUrl: "https://attacker.example" } });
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

describe("batch identity and registry", () => {
  it("records every module as registered by this unit", () => {
    for (const id of MODULES) {
      const record = registration(id);
      expect(record.status, id).toBe("registered");
      expect(record.registeredBy, id).toBe(UNIT);
    }
  });

  it("adds only T2V-01-Director to MiniMax and keeps its async job proxy", () => {
    expect(getVideoGenerationAdapter("minimax")).toBeTruthy();
    expect(minimax).toMatchObject({ id: "minimax", alias: "minimax", category: "apikey" });
    expect(minimax.serviceKinds).toEqual(["llm", "image", "tts", "stt", "video", "music"]);
    expect(minimax.models.find((row) => row.id === "T2V-01-Director")).toEqual({ id: "T2V-01-Director", name: "MiniMax T2V 01 Director", params: ["duration", "resolution"], kind: "video" });
    for (const { id } of MINIMAX_VIDEO_MODELS) expect(minimax.models.find((row) => row.id === id)?.kind, id).toBe("video");
    for (const id of ["MiniMax-H3", "MiniMax-H3-Max", "MiniMax-Hailuo-2.3-Fast"]) expect(minimax.models.find((row) => row.id === id)?.kind, id).toBe("video");
    expect(minimax.videoConfig.format).toBe("minimax-multi");
    expect(getVideoConfig("minimax")).toBeTruthy();
  });

  it("adds the video kind and the 14 source rows to OpenRouter without a videoConfig", () => {
    expect(getVideoGenerationAdapter("openrouter")).toBeTruthy();
    expect(REGISTRY.filter((entry) => entry.id === "openrouter")).toHaveLength(1);
    expect(openrouter.serviceKinds).toEqual(["llm", "embedding", "tts", "imageToText", "rerank", "systemone", "stt", "video"]);
    expect(openrouter.models.filter((row) => row.kind === "video")).toEqual(OPENROUTER_VIDEO_MODELS.map(({ id, name }) => ({ id, name, kind: "video" })));
    expect(openrouter.videoConfig).toBeUndefined();
    expect(openrouter.passthroughModels).toBe(true);
    expect(openrouter.modelsFetcher).toEqual({ url: "https://openrouter.ai/api/v1/models", type: "openrouter-free" });
    expect(AI_PROVIDERS.openrouter.serviceKinds).toContain("video");
  });

  it("registers xAI's existing video rows for the sync route and keeps its /v1/videos proxy", () => {
    expect(getVideoGenerationAdapter("xai")).toBeTruthy();
    expect(xai.authModes).toEqual(["oauth", "apikey"]);
    expect(xai.models.filter((row) => row.kind === "video").map((row) => row.id).sort()).toEqual(XAI_VIDEO_MODELS.map((row) => row.id).sort());
    expect(xai.videoConfig).toEqual({ baseUrl: XAI });
  });

  it("gives Grok CLI the [llm, video] kinds and one OAuth video row, without a videoConfig", () => {
    expect(getVideoGenerationAdapter("grok-cli")).toBeTruthy();
    expect(grokCli).toMatchObject({ id: "grok-cli", alias: "gb", aliases: ["gcli", "grok-build"], authModes: ["oauth"] });
    expect(grokCli.serviceKinds).toEqual(["llm", "video"]);
    expect(grokCli.models.filter((row) => row.kind === "video")).toEqual(GROK_CLI_VIDEO_MODELS.map(({ id, name }) => ({ id, name, kind: "video" })));
    expect(grokCli.models.find((row) => row.id === "grok-build")).toBeTruthy();
    expect(getVideoConfig("grok-cli")).toBeNull();
  });

  it("registers Google Flow hidden and fail-fast, never as a working generator", () => {
    expect(getVideoGenerationAdapter("googleflow")).toBe(googleFlowVideoAdapter);
    expect(getVideoGenerationAdapter("flow")).toBe(googleFlowVideoAdapter);
    expect(googleflow).toMatchObject({ id: "googleflow", alias: "flow", category: "oauth", transport: null, hidden: true, unsupported: true, serviceKinds: ["video"] });
    expect(googleflow.models).toEqual(GOOGLE_FLOW_VIDEO_MODELS.map(({ id, name }) => ({ id, name, kind: "video", routingUnavailableReason: GOOGLE_FLOW_UNSUPPORTED_REASON })));
    // The catalog states why the rows cannot be routed (1136 media discovery contract).
    expect(googleflow.videoConfig).toBeUndefined();
    expect(PROVIDERS.googleflow).toBeUndefined();
    expect(supportsVideoGeneration("googleflow")).toBe(false);
    expect(mediaTransportSupport("video", "googleflow")).toBe("unsupported");
  });

  it("serves each working provider on the endpoints it can run", () => {
    for (const provider of ["minimax", "openrouter", "xai", "grok-cli"]) {
      expect(mediaTransportSupport("video", provider), provider).toBe("supported");
      expect(mediaEndpointSupport("video", "/v1/video/generations", provider).supported, provider).toBe(true);
    }
    // MiniMax and xAI keep their async job proxy; the others have none.
    for (const provider of ["minimax", "xai"]) expect(supportsVideoJobs(provider), provider).toBe(true);
    for (const provider of ["openrouter", "grok-cli", "googleflow", "veoaifree-web"]) expect(supportsVideoJobs(provider), provider).toBe(false);
  });
});

describe.each(cases)("$name on POST /v1/video/generations", (c) => {
  it.each(c.models)("generates %s on the selected connection and records one usage row", async (model) => {
    c.success();
    const response = await videos(request({ model, prompt: PROMPT, ...c.extra }));
    expect(response.status).toBe(200);
    c.output(await response.json());
    expect(steps).toHaveLength(0);
    expect(m.credentials).toHaveBeenCalledWith(c.provider, null, model.split("/").slice(1).join("/"), expect.anything());
    for (const call of calls) {
      expect(new URL(call.url).origin).toBe(c.origin);
      expect(call.init.redirect).toBe("manual");
      expect(header(call.init, "authorization")).toBe(`Bearer ${c.secret}`);
      // Every leg carries a deadline and the caller's cancellation.
      expect(call.init.signal).toBeInstanceOf(AbortSignal);
    }
    expect(usage()).toHaveLength(1);
    expect(usage()[0]).toMatchObject({ provider: c.provider, connectionId: `${c.provider}-selected`, endpoint: "/v1/video/generations" });
    expect(auth.markAccountUnavailable).not.toHaveBeenCalled();
  });

  it("passes an upstream refusal on submit through without leaking or billing", async () => {
    steps.push(() => leaky(401, c.secret));
    const response = await videos(request({ model: c.models[0], prompt: PROMPT, ...c.extra }));
    expect(response.status).toBe(401);
    const text = await response.text();
    expect(text).not.toContain(c.secret);
    expect(text).not.toContain("upstream echo");
    expect(calls).toHaveLength(1);
    expect(response.headers.get("x-durindoor-accepted-job")).toBeNull();
    expect(usage()).toHaveLength(0);
    // Account health is marked on the selected connection only.
    expect(auth.markAccountUnavailable).toHaveBeenCalledTimes(1);
    expect(auth.markAccountUnavailable.mock.calls[0][0]).toBe(`${c.provider}-selected`);
  });

  it("refuses an out-of-bound request with 400 before anything is sent", async () => {
    const { model, ...bound } = c.bound;
    const response = await videos(request({ model, prompt: PROMPT, ...bound }));
    expect(response.status).toBe(400);
    expect((await response.json()).error.message).toMatch(c.boundMessage);
    expect(calls).toHaveLength(0);
    expect(usage()).toHaveLength(0);
    expect(auth.markAccountUnavailable).not.toHaveBeenCalled();
  });
});

describe("credential refresh before dispatch", () => {
  it("refreshes Grok CLI and an OAuth xAI row, never an xAI API key", async () => {
    const grok = cases.find((c) => c.provider === "grok-cli");
    grok.success();
    expect((await videos(request({ model: "grok-cli/grok-imagine-video", prompt: PROMPT }))).status).toBe(200);
    expect(checkAndRefreshToken).toHaveBeenCalledWith("grok-cli", expect.objectContaining({ connectionId: "grok-cli-selected" }));

    vi.mocked(checkAndRefreshToken).mockClear();
    cases.find((c) => c.provider === "xai").success();
    expect((await videos(request({ model: "xai/grok-imagine-video", prompt: PROMPT }))).status).toBe(200);
    expect(checkAndRefreshToken).not.toHaveBeenCalled();

    m.rows.set("xai-selected", { ...m.rows.get("xai-selected"), authType: "oauth", apiKey: undefined, accessToken: "xai-SYNTHETIC-oauth-a" });
    steps.push(() => json({ request_id: "req_o" }), () => json({ status: "done", video: { url: XOUT } }));
    expect((await videos(request({ model: "xai/grok-imagine-video", prompt: PROMPT }))).status).toBe(200);
    expect(checkAndRefreshToken).toHaveBeenCalledWith("xai", expect.objectContaining({ connectionId: "xai-selected" }));
    expect(header(calls.at(-1).init, "authorization")).toBe("Bearer xai-SYNTHETIC-oauth-a");
  });
});

describe("cancellation", () => {
  it.each(cases)("$name: an aborted caller stops the run and never resubmits", async (c) => {
    const controller = new AbortController();
    steps.push((_url, init) => new Promise((_resolve, reject) => {
      init.signal.addEventListener("abort", () => reject(init.signal.reason), { once: true });
      controller.abort();
    }));
    const response = await videos(request({ model: c.models[0], prompt: PROMPT, ...c.extra }, { signal: controller.signal }));
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(calls).toHaveLength(1);
    expect(auth.markAccountUnavailable).not.toHaveBeenCalled();
  });
});

describe("Google Flow fail-fast", () => {
  it.each(["googleflow/veo-3.1-generate", "flow/veo-3.1-fast-generate"])("answers %s with 501 and the documented reason before any credential lookup", async (model) => {
    const response = await videos(request({ model, prompt: PROMPT, aspect_ratio: "16:9" }));
    expect(response.status).toBe(501);
    expect((await response.json()).error.message).toBe(GOOGLE_FLOW_UNSUPPORTED_REASON);
    expect(m.credentials).not.toHaveBeenCalled();
    expect(calls).toHaveLength(0);
    expect(usage()).toHaveLength(0);
    expect(auth.markAccountUnavailable).not.toHaveBeenCalled();
  });

  it("answers every request the same way, as the source handler did, even an unlisted model", async () => {
    const response = await videos(request({ model: "googleflow/veo-9", prompt: PROMPT, response_format: "b64_json" }));
    expect(response.status).toBe(501);
    expect((await response.json()).error.message).toBe(GOOGLE_FLOW_UNSUPPORTED_REASON);
    expect(m.credentials).not.toHaveBeenCalled();
    expect(calls).toHaveLength(0);
  });

  it("keeps the core's own body checks ahead of the diagnostic", async () => {
    const missing = await handleVideoGenerationCore({ provider: "googleflow", model: "veo-3.1-generate", body: {} });
    expect(missing.status).toBe(400);
    const accepted = await handleVideoGenerationCore({ provider: "flow", model: "veo-3.1-generate", body: { prompt: PROMPT } });
    expect(accepted.status).toBe(501);
    expect(accepted.acceptedJob).toBeUndefined();
    expect(calls).toHaveLength(0);
  });
});
