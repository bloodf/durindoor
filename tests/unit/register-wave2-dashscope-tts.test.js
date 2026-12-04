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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "register-wave2-dashscope-tts-data-"));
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

import { POST as speech } from "../../src/app/api/v1/audio/speech/route.js";
import registry from "../../open-sse/providers/registry/qwen-cloud-token-plan.js";
import { TTS_ADAPTERS } from "../../open-sse/handlers/ttsProviders/index.js";
import { dashscopeRegionalTtsAdapter, DASHSCOPE_TTS_CONFIG, DASHSCOPE_TTS_MODELS, DASHSCOPE_TTS_URL } from "../../open-sse/services/providerParity/native-dashscope-tts/index.js";

const MP3 = Buffer.concat([Buffer.from("ID3"), Buffer.alloc(200, 7)]);
const KEY = "synthetic-qct-selected";
let fetchMock;
const invoke = (extra = {}, query = "") => speech(new Request(`http://localhost/v1/audio/speech${query}`, {
  method: "POST", headers: { "content-type": "application/json" },
  body: JSON.stringify({ model: "qct/qwen-audio-3.0-tts-plus", input: "Hello", ...extra }),
}));
beforeEach(() => {
  vi.clearAllMocks();
  const row = { id: "qct-selected", connectionId: "qct-selected", provider: registry.id, apiKey: KEY, authType: "apikey", isActive: true, providerSpecificData: {} };
  m.rows.clear(); m.rows.set(row.id, row);
  m.credentials = vi.fn(async () => ({ ...row, _connection: row }));
  m.save = vi.fn(async () => true);
  fetchMock = vi.fn(async () => { throw new Error("Unexpected network call"); });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());
afterAll(async () => {
  const db = globalThis._dbAdapter;
  if (db?.file?.startsWith(isolated.dir + path.sep)) {
    await db.instance?.close?.();
    Object.assign(db, { instance: null, initPromise: null, file: null, cacheKey: null });
  }
  if (isolated.had) process.env.DATA_DIR = isolated.previous;
  else delete process.env.DATA_DIR;
  fs.rmSync(isolated.dir, { recursive: true, force: true });
});

describe("registered DashScope speech public route (closed mocks only)", () => {
  it("appends speech while preserving existing kinds, alias and chat transport", () => {
    expect(registry).toMatchObject({ id: "qwen-cloud-token-plan", alias: "qct", authType: "apikey", serviceKinds: ["llm", "image", "video", "tts"] });
    expect(registry.transport.baseUrl).toBe("https://token-plan.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1/chat/completions");
    expect(registry.models.slice(-1)).toEqual(DASHSCOPE_TTS_MODELS);
    expect(registry.ttsConfig).toEqual(DASHSCOPE_TTS_CONFIG);
    expect(TTS_ADAPTERS[registry.id].adapter).toBe(dashscopeRegionalTtsAdapter);
  });
  it.each(["", "?response_format=json"])("serves MP3 with one native submit and usage receipt %s", async (query) => {
    fetchMock.mockResolvedValueOnce(Response.json({ output: { audio: { data: MP3.toString("base64") } }, usage: { characters: 5 } }));
    const response = await invoke({}, query);
    expect(response.status).toBe(200);
    const bytes = query ? Buffer.from((await response.json()).audio, "base64") : Buffer.from(await response.arrayBuffer());
    expect(bytes).toEqual(MP3);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe(DASHSCOPE_TTS_URL);
    expect(init.redirect).toBe("manual");
    expect(new Headers(init.headers).get("authorization")).toBe(`Bearer ${KEY}`);
    expect(JSON.parse(init.body)).toEqual({ model: DASHSCOPE_TTS_MODELS[0].id, input: { text: "Hello", voice: "longanlingxin" }, parameters: { format: "mp3", sample_rate: 24000 } });
    expect(m.save).toHaveBeenCalledTimes(1);
    expect(m.save.mock.calls[0][0]).toMatchObject({ provider: registry.id, connectionId: "qct-selected", modality: "tts", endpoint: "/v1/audio/speech" });
  });
  it("forwards an upstream refusal without leaking credentials or charging", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ code: "InvalidApiKey", message: `echo ${KEY}` }, { status: 401 }));
    const response = await invoke();
    expect(response.status).toBe(401);
    expect(await response.text()).not.toContain(KEY);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(m.save).not.toHaveBeenCalled();
  });
  it.each(["wav", "opus"])("refuses %s before submit, including named query formats", async (format) => {
    const response = await invoke({}, `?response_format=${format}`);
    expect(response.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(m.save).not.toHaveBeenCalled();
  });
});
