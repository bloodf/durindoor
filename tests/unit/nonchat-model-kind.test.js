import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ combo: null, policy: null, settings: {}, customModels: [], syncedCatalogs: {}, credentials: vi.fn(), noAuth: vi.fn(), mark: vi.fn(), ttsCore: vi.fn(), apiKeyId: null, nodes: [] }));
// The app combo boundary (src/sse/services/combo.js) injects the app DB lookup
// `getComboByName` into the core routing policy, so the fixture must expose it.
// No combo row matches here: the policy lookup resolves to "unrestricted".
vi.mock("@/lib/localDb", () => ({ getSettings: vi.fn(async () => state.settings), getCombos: vi.fn(async () => []), getComboByName: vi.fn(async () => null), getProviderNodes: vi.fn(async ({ type }) => state.nodes.filter((node) => node.type === type)), getApiKeyByKey: vi.fn(), getComboForModel: vi.fn(async () => null), getCustomModels: vi.fn(async () => state.customModels), getSyncedModelCatalog: vi.fn(async (provider) => state.syncedCatalogs[provider]) }));
vi.mock("@/sse/services/auth.js", () => ({
  resolveClientApiKey: vi.fn(async () => ({ apiKey: null, auth: { ok: true, apiKeyId: state.apiKeyId, billingEpoch: null } })),
  getProviderCredentialsWithQuotaPreflight: state.credentials, getNoAuthProviderCredentials: state.noAuth,
  markAccountUnavailable: state.mark, clearAccountError: vi.fn(),
}));
vi.mock("@/sse/services/model.js", () => ({
  filterDisabledComboModels: vi.fn(async (models) => models),
  getModelInfo: vi.fn(async (id) => {
    const resolved = id === "custom-prefix/catalog-only" ? "node-id/catalog-only" : id === "my-image" ? "openai/gpt-image-1" : id === "my-custom" ? "openai/gpt-4o" : id;
    const [provider, ...model] = resolved.split("/");
    return { provider, model: model.join("/") };
  }),
  getComboModels: vi.fn(async () => state.combo), getComboCanonicalName: vi.fn(async () => null),
  filterDisabledComboModels: vi.fn((models) => models),
}));
vi.mock("@/sse/services/apiKeyPolicy.js", () => ({
  enforceApiKeyModelPolicy: vi.fn(async () => state.policy),
  recordApiKeyUsage: vi.fn(), recordApiKeyUsageForResponse: vi.fn(async (_key, response) => response),
}));
vi.mock("@/sse/services/tokenRefresh.js", () => ({ checkAndRefreshToken: vi.fn(async (_p, c) => c), updateProviderCredentials: vi.fn() }));
vi.mock("open-sse/utils/proxyFetch.js", () => ({ proxyAwareFetch: (...args) => fetch(...args) }));
vi.mock("open-sse/services/comboRoutingPolicy.js", () => ({ getComboRoutingPolicy: vi.fn(async () => null) }));
vi.mock("@/sse/services/mediaRoutes.js", () => ({ wantsDefaultRoute: () => false, resolveMediaRoute: vi.fn(), defaultRouteComboOptions: () => ({}) }));
vi.mock("@/sse/utils/requestCorrelation.js", () => ({ captureRequestBillingEpoch: vi.fn(), getRequestId: () => "test", withRequestCorrelation: (fn) => fn }));

vi.mock("open-sse/handlers/ttsCore.js", () => ({ handleTtsCore: state.ttsCore }));
vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("Unexpected network request"); }));
const { handleSearch } = await import("@/sse/handlers/search.js");
const { handleTts } = await import("@/sse/handlers/tts.js");
const { handleStt } = await import("@/sse/handlers/stt.js");
const { handleEmbeddings } = await import("@/sse/handlers/embeddings.js");
const { handleRerank } = await import("@/sse/handlers/rerank.js");
const { handleMusicGeneration } = await import("@/sse/handlers/music.js");
const { handleVideoCreate } = await import("@/sse/handlers/video.js");
const { handleVideoGeneration } = await import("@/sse/handlers/video.js");
const jsonRequest = (path, body) => new Request(`http://localhost${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
beforeEach(() => {
  vi.clearAllMocks(); state.combo = null; state.policy = null; state.settings = {}; state.customModels = []; state.syncedCatalogs = {}; state.apiKeyId = null; state.nodes = [];
  state.mark.mockResolvedValue({ shouldFallback: false });
  state.noAuth.mockResolvedValue({ connectionId: "test", apiKey: "test" });
  state.ttsCore.mockResolvedValue({ success: false, status: 503, error: "upstream failure", response: Response.json({ error: { message: "upstream failure" } }, { status: 503 }) });
  state.credentials.mockResolvedValue({ connectionId: "test", apiKey: "test" });
});
describe("non-chat model kinds", () => {
  it.each([
    ["rerank", () => handleRerank(jsonRequest("/v1/rerank", { model: "openai/gpt-4o", query: "hello", documents: ["hello"] }))],
    ["music", () => handleMusicGeneration(jsonRequest("/v1/music/generations", { model: "openai/gpt-4o", prompt: "hello" }))],
    ["speech", () => handleTts(jsonRequest("/v1/audio/speech", { model: "openai/gpt-4o", input: "hello" }))],
    ["embeddings", () => handleEmbeddings(jsonRequest("/v1/embeddings", { model: "openai/gpt-4o", input: "hello" }))],
    ["video", () => handleVideoGeneration(jsonRequest("/v1/video/generations", { model: "openai/gpt-4o", prompt: "hello" }))],
    ["translation", () => { const form = new FormData(); form.set("model", "openai/gpt-4o"); form.set("file", new Blob(["audio"]), "audio.wav"); return handleStt(new Request("http://localhost/v1/audio/translations", { method: "POST", body: form }), { kind: "translation" }); }],
    ["transcription", () => { const form = new FormData(); form.set("model", "openai/gpt-4o"); form.set("file", new Blob(["audio"]), "audio.wav"); return handleStt(new Request("http://localhost/v1/audio/transcriptions", { method: "POST", body: form })); }],
  ])("rejects chat models for %s before credentials", async (_name, call) => {
    const response = await call();
    expect(response.status).toBe(400);
    expect((await response.json()).error.message).toContain("cannot be used for");
    expect(state.credentials).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });
  it("rejects a model ID as a search provider before credentials", async () => {
    const response = await handleSearch(jsonRequest("/v1/search", { model: "openai/gpt-4o", query: "hello" }));
    expect(response.status).toBe(400);
    expect((await response.json()).error.message).toContain("Unknown provider");
    expect(state.credentials).not.toHaveBeenCalled();
  });
  it("rejects a chat model on asynchronous video creation", async () => {
    state.apiKeyId = "key";
    const response = await handleVideoCreate(jsonRequest("/v1/videos", { model: "xai/grok-4.7", prompt: "hello" }), "generations");
    expect(response.status).toBe(400);
    expect((await response.json()).error.message).toMatch(/cannot be used for video/);
    expect(state.credentials).not.toHaveBeenCalled();
  });
  it.each(["custom", "synced"])("rejects a catalog-only %s model of the wrong kind", async (source) => {
    const row = { id: "catalog-only", kind: "embedding" };
    if (source === "custom") state.customModels = [{ ...row, providerAlias: "openai" }];
    else state.syncedCatalogs = { openai: { syncedAt: "2026-01-01T00:00:00Z", models: [row] } };
    const response = await handleTts(jsonRequest("/v1/audio/speech", { model: "openai/catalog-only", input: "hello" }));
    expect(response.status).toBe(400);
    expect((await response.json()).error.message).toContain("cannot be used for tts");
    expect(state.credentials).not.toHaveBeenCalled();
    expect(state.ttsCore).not.toHaveBeenCalled();
  });
  it("rejects a custom node model registered under its prefix", async () => {
    state.nodes = [{ id: "node-id", prefix: "custom-prefix", type: "openai-compatible" }];
    state.customModels = [{ providerAlias: "custom-prefix", id: "catalog-only", kind: "embedding" }];
    const response = await handleTts(jsonRequest("/v1/audio/speech", { model: "custom-prefix/catalog-only", input: "hello" }));
    expect(response.status).toBe(400);
    expect((await response.json()).error.message).toContain("cannot be used for tts");
    expect(state.credentials).not.toHaveBeenCalled();
  });
  it("does not borrow a built-in provider's rows for a custom node", async () => {
    state.nodes = [{ id: "node-id", prefix: "openai", type: "openai-compatible" }];
    state.customModels = [{ providerAlias: "openai", id: "catalog-only", kind: "embedding" }];
    expect((await handleTts(jsonRequest("/v1/audio/speech", { model: "node-id/catalog-only", input: "hello" }))).status).toBe(503);
    expect(state.ttsCore).toHaveBeenCalledOnce();
  });
  it.each(["custom", "synced"])("dispatches a matching catalog-only %s model", async (source) => {
    const row = { id: "catalog-only", kind: "tts" };
    if (source === "custom") state.customModels = [{ ...row, providerAlias: "openai" }];
    else state.syncedCatalogs = { openai: { syncedAt: "2026-01-01T00:00:00Z", models: [row] } };
    expect((await handleTts(jsonRequest("/v1/audio/speech", { model: "openai/catalog-only", input: "hello" }))).status).toBe(503);
    expect(state.ttsCore).toHaveBeenCalledOnce();
  });
  it("dispatches a model with both matching and different catalog kinds", async () => {
    state.customModels = [{ providerAlias: "openai", id: "catalog-only", kind: "embedding" }, { providerAlias: "openai", id: "catalog-only", kind: "tts" }];
    expect((await handleTts(jsonRequest("/v1/audio/speech", { model: "openai/catalog-only", input: "hello" }))).status).toBe(503);
    expect(state.ttsCore).toHaveBeenCalledOnce();
  });
  it("dispatches a truly unknown model", async () => {
    expect((await handleTts(jsonRequest("/v1/audio/speech", { model: "openai/unknown-voice", input: "hello" }))).status).toBe(503);
    expect(state.ttsCore).toHaveBeenCalledOnce();
  });
  it("ignores disabled synced catalogs and other providers' custom rows", async () => {
    state.settings = { modelAutoSyncProviders: { openai: false } };
    state.customModels = [{ providerAlias: "xai", id: "unknown-voice", kind: "embedding" }];
    state.syncedCatalogs = { openai: { syncedAt: "2026-01-01T00:00:00Z", models: [{ id: "unknown-voice", kind: "embedding" }] } };
    expect((await handleTts(jsonRequest("/v1/audio/speech", { model: "openai/unknown-voice", input: "hello" }))).status).toBe(503);
    expect(state.ttsCore).toHaveBeenCalledOnce();
  });
  it("keeps untyped catalog IDs dispatchable", async () => {
    state.customModels = [{ providerAlias: "openai", id: "unknown-voice" }];
    expect((await handleTts(jsonRequest("/v1/audio/speech", { model: "openai/unknown-voice", input: "hello" }))).status).toBe(503);
    expect(state.ttsCore).toHaveBeenCalledOnce();
  });
  it("preserves unknown-model dispatch when metadata is unavailable", async () => {
    const db = await import("@/lib/localDb");
    vi.mocked(db.getCustomModels).mockRejectedValueOnce(new Error("unavailable"));
    expect((await handleTts(jsonRequest("/v1/audio/speech", { model: "openai/unknown-voice", input: "hello" }))).status).toBe(503);
    expect(state.ttsCore).toHaveBeenCalledOnce();
  });
  it("accepts a matching synced kind alongside a different custom kind", async () => {
    state.customModels = [{ providerAlias: "openai", id: "catalog-only", kind: "embedding" }];
    state.syncedCatalogs = { openai: { syncedAt: "2026-01-01T00:00:00Z", models: [{ id: "catalog-only", kind: "tts" }] } };
    expect((await handleTts(jsonRequest("/v1/audio/speech", { model: "openai/catalog-only", input: "hello" }))).status).toBe(503);
    expect(state.ttsCore).toHaveBeenCalledOnce();
  });
  it("does not penalize smart scoring for a catalog-only wrong-kind model", async () => {
    const { getComboModelQuotaHealth, resetComboScoring } = await import("open-sse/services/combo.js");
    resetComboScoring("combo"); state.combo = ["openai/catalog-only"];
    state.settings = { comboStrategies: { combo: { fallbackStrategy: "smart-scoring" } } };
    state.customModels = [{ providerAlias: "openai", id: "catalog-only", kind: "embedding" }];
    expect((await handleTts(jsonRequest("/v1/audio/speech", { model: "combo", input: "hello" }))).status).toBe(400);
    expect(getComboModelQuotaHealth("combo", "openai/catalog-only")).toBe("healthy");
    expect(state.credentials).not.toHaveBeenCalled();
  });
  it("does not penalize smart scoring for metadata failures", async () => {
    const db = await import("@/lib/localDb");
    const { getComboModelQuotaHealth, resetComboScoring } = await import("open-sse/services/combo.js");
    resetComboScoring("combo"); state.combo = ["openai/gpt-4o"];
    state.settings = { comboStrategies: { combo: { fallbackStrategy: "smart-scoring" } } };
    vi.mocked(db.getCustomModels).mockRejectedValueOnce(new Error("unavailable"));
    const response = await handleTts(jsonRequest("/v1/audio/speech", { model: "combo", input: "hello" }));
    expect(response.status).toBe(503);
    expect(getComboModelQuotaHealth("combo", "openai/gpt-4o")).toBe("healthy");
    expect(state.credentials).not.toHaveBeenCalled();
  });
  it("penalizes smart scoring for an upstream 503", async () => {
    const { getComboModelQuotaHealth, resetComboScoring } = await import("open-sse/services/combo.js");
    resetComboScoring("combo"); state.combo = ["openai/unknown-voice"];
    state.settings = { comboStrategies: { combo: { fallbackStrategy: "smart-scoring" } } };
    const response = await handleTts(jsonRequest("/v1/audio/speech", { model: "combo", input: "hello" }));
    expect(response.status).toBe(503);
    expect(state.ttsCore).toHaveBeenCalledOnce();
    expect(getComboModelQuotaHealth("combo", "openai/unknown-voice")).toBe("degraded");
  });
  it.each([
    ["llm", "xai", "grok-4.7"], ["image", "xai", "grok-imagine-image"],
    ["video", "xai", "grok-imagine-video"], ["tts", "xai", "tts"],
    ["stt", "xai", "stt"], ["embedding", "openai", "text-embedding-3-small"],
  ])("rejects %s models for every other validated kind", async (source, provider, model) => {
    const { modelKindError } = await import("@/sse/handlers/modelKind.js");
    for (const target of ["tts", "stt", "embedding", "video", "music", "rerank"]) {
      const response = await modelKindError(provider, model, {}, target);
      if (source === target) expect(response).toBeNull();
      else expect(response?.status, `${source} to ${target}`).toBe(400);
    }
  });
  it("honors an enabled synced kind override", async () => {
    const { modelKindError } = await import("@/sse/handlers/modelKind.js");
    state.syncedCatalogs = { openai: { syncedAt: "2026-01-01T00:00:00Z", models: [{ id: "gpt-4o", kind: "tts" }] } };
    expect(await modelKindError("openai", "gpt-4o", {}, "tts")).toBeNull();
  });
  it("accepts an explicitly overridden model kind", async () => {
    const { modelKindError } = await import("@/sse/handlers/modelKind.js");
    state.customModels = [{ providerAlias: "openai", id: "gpt-4o", kind: "tts" }];
    expect(await modelKindError("openai", "gpt-4o", {}, "tts")).toBeNull();
    expect(await modelKindError("openai", "unknown", {}, "tts")).toBeNull();
  });
  it.each(["gemini-2.5-pro", "gemini-2.5-flash", "gemini-2.5-flash-lite"])("allows explicitly configured Gemini transcription model %s through to credential selection", async (model) => {
    const form = new FormData();
    form.set("model", `gemini/${model}`);
    form.set("file", new Blob(["audio"]), "audio.wav");
    const response = await handleStt(new Request("http://localhost/v1/audio/transcriptions", { method: "POST", body: form }));
    expect(response.status).not.toBe(400);
    expect(state.credentials).toHaveBeenCalled();
  });
  it("keeps unconfigured Gemini models rejected for stt before credentials", async () => {
    const form = new FormData();
    form.set("model", "gemini/gemini-4-argon");
    form.set("file", new Blob(["audio"]), "audio.wav");
    const response = await handleStt(new Request("http://localhost/v1/audio/transcriptions", { method: "POST", body: form }));
    expect(response.status).toBe(400);
    expect((await response.json()).error.message).toContain("cannot be used for stt");
    expect(state.credentials).not.toHaveBeenCalled();
  });
  it.each(["gemini-2.5-pro", "gemini-2.5-flash", "gemini-2.5-flash-lite"])("preserves endpoint-configured transcription model %s for stt but rejects for other endpoints", async (model) => {
    const { modelKindError } = await import("@/sse/handlers/modelKind.js");
    expect(await modelKindError("gemini", model, {}, "stt")).toBeNull();
    for (const target of ["tts", "embedding", "video", "music", "rerank"]) {
      const response = await modelKindError("gemini", model, {}, target);
      expect(response?.status, `${model} on ${target}`).toBe(400);
    }
  });

});
