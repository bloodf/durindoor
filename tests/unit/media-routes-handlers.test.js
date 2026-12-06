/**
 * Every media endpoint accepts a request without a model: the handler runs the
 * endpoint's default route (settings.mediaRoutes or the connected catalog),
 * falls through to the next model on a retryable failure, and answers
 * no_provider_for_kind when nothing connected can serve the endpoint. Async
 * music and video creation require a stored caller key; pending music jobs do
 * not bill usage. Video never retries submission, and polling routes through
 * durable ownership, not the current default route.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  buildModelsList: vi.fn(),
  getSettings: vi.fn(),
  handleTtsCore: vi.fn(),
  handleEmbeddingsCore: vi.fn(),
  handleRerankCore: vi.fn(),
  handleSttCore: vi.fn(),
  handleMusicGenerationCore: vi.fn(),
  handleImageGenerationCore: vi.fn(),
  handleVideoGenerationCore: vi.fn(),
  handleVideoProxyCore: vi.fn(),
  handleSearchCore: vi.fn(),
  getProviderCredentialsWithQuotaPreflight: vi.fn(),
  resolveClientApiKey: vi.fn(),
  getProviderConnectionById: vi.fn(),
  createMediaJob: vi.fn(async (job) => job),
  getMediaJob: vi.fn(),
  recordApiKeyUsage: vi.fn(),
  recordAcceptedJobUsage: vi.fn(async () => {}),
  recordApiKeyUsageForResponse: vi.fn(async (_key, response) => response),
  getNoAuthProviderCredentials: vi.fn()
}));

vi.mock("@/shared/models/buildModelsList.js", () => ({ buildModelsList: mocks.buildModelsList }));
// Keyless providers (veoaifree-web, edge-tts...) would otherwise be probed over
// the real network; a slow or blocked host drops them from the route and turns
// these tests into network-dependent flakes.
vi.mock("../../src/sse/services/keylessAvailability.js", () => ({ isKeylessProviderWorking: vi.fn(async () => true) }));
vi.mock("@/lib/localDb", () => ({
  getSettings: mocks.getSettings,
  getPricingForModel: vi.fn(async () => null),
  getApiKeyByKey: vi.fn(async () => null),
  getComboForModel: vi.fn(async () => null),
  getCombos: vi.fn(async () => []),
  getProviderConnectionById: mocks.getProviderConnectionById,
  getApiKeyProviderConnectionIds: vi.fn(async () => [])
}));
vi.mock("../../src/sse/services/model.js", async () => {
  const { resolveProviderId } = await import("../../src/shared/constants/providers.js");
  return {
    getModelInfo: vi.fn(async (modelStr) => {
      const [prefix, ...rest] = String(modelStr).split("/");
      return rest.length ? { provider: resolveProviderId(prefix), model: rest.join("/") } : { provider: null, model: modelStr };
    }),
    getComboModels: vi.fn(async () => null),
    getComboCanonicalName: vi.fn(async () => null),
    filterDisabledComboModels: async (models) => models,
  getAutoComboCatalog: vi.fn(async () => ({}))
  };
});
vi.mock("../../src/sse/services/auth.js", () => ({
  clearAccountError: vi.fn(),
  getNoAuthProviderCredentials: mocks.getNoAuthProviderCredentials,
  getProviderCredentialsWithQuotaPreflight: mocks.getProviderCredentialsWithQuotaPreflight,
  markAccountUnavailable: vi.fn(async () => ({ shouldFallback: false })),
  resolveClientApiKey: mocks.resolveClientApiKey
}));
vi.mock("@/lib/db/repos/mediaJobsRepo.js", () => ({
  createMediaJob: mocks.createMediaJob,
  getMediaJob: mocks.getMediaJob,
  finishMediaJob: vi.fn()
}));
vi.mock("../../src/sse/services/apiKeyPolicy.js", () => ({
  enforceApiKeyModelPolicy: vi.fn(async () => null),
  recordApiKeyUsage: mocks.recordApiKeyUsage,
  recordAcceptedJobUsage: mocks.recordAcceptedJobUsage,
  recordApiKeyUsageForResponse: mocks.recordApiKeyUsageForResponse
}));
// The app token-refresh adapter keeps its real public surface. The video
// handler (src/sse/handlers/video.js) binds `refreshRuntime` at the request
// seam and forwards it to the video proxy core, so a two-export stub broke
// async video creation with `No "refreshRuntime" export is defined on the ...
// mock` (HTTP 500). The partial mock below preserves every real export
// (refreshRuntime, runtimeOptions, TOKEN_EXPIRY_BUFFER_MS, ...) and stubs only
// the two entrypoints this suite must not execute: the proactive refresh,
// which would reach the network, and the durable credential write. The real
// adapter is import-side-effect free — its app callbacks load lazily on first
// use — and the core only reaches them on an upstream 401/403, which these
// cases never produce, so no credential or network access happens.
vi.mock("../../src/sse/services/tokenRefresh.js", async (importOriginal) => ({
  ...(await importOriginal()),
  checkAndRefreshToken: vi.fn(async (_provider, credentials) => credentials),
  updateProviderCredentials: vi.fn()
}));
vi.mock("../../open-sse/handlers/ttsCore.js", () => ({ handleTtsCore: mocks.handleTtsCore }));
vi.mock("../../open-sse/handlers/rerankCore.js", () => ({ handleRerankCore: mocks.handleRerankCore }));
vi.mock("../../open-sse/handlers/embeddingsCore.js", () => ({ handleEmbeddingsCore: mocks.handleEmbeddingsCore }));
vi.mock("../../open-sse/handlers/sttCore.js", async (importOriginal) => ({ ...(await importOriginal()), handleSttCore: mocks.handleSttCore }));
vi.mock("../../open-sse/handlers/musicGenerationCore.js", () => ({ handleMusicGenerationCore: mocks.handleMusicGenerationCore }));
vi.mock("../../open-sse/handlers/imageGenerationCore.js", () => ({ handleImageGenerationCore: mocks.handleImageGenerationCore }));
vi.mock("../../open-sse/handlers/videoGenerationCore.js", async (importOriginal) => ({ ...(await importOriginal()), handleVideoGenerationCore: mocks.handleVideoGenerationCore }));
vi.mock("../../open-sse/handlers/videoCore.js", async (importOriginal) => ({ ...(await importOriginal()), handleVideoProxyCore: mocks.handleVideoProxyCore }));
vi.mock("../../open-sse/handlers/search/index.js", () => ({ handleSearchCore: mocks.handleSearchCore }));

const { handleTts } = await import("../../src/sse/handlers/tts.js");
const { handleEmbeddings } = await import("../../src/sse/handlers/embeddings.js");
const { handleStt } = await import("../../src/sse/handlers/stt.js");
const { handleRerank } = await import("../../src/sse/handlers/rerank.js");
const { handleMusicGeneration } = await import("../../src/sse/handlers/music.js");
const { handleImageGeneration } = await import("../../src/sse/handlers/imageGeneration.js");
const { handleVideoGeneration, handleVideoCreate, handleVideoGet } = await import("../../src/sse/handlers/video.js");
const { handleSearch } = await import("../../src/sse/handlers/search.js");

const entry = (id, extra = {}) => ({ id, object: "model", owned_by: id.split("/")[0], ...extra });
const ok = (body = { ok: true }, modality) => ({
  success: true, response: Response.json(body),
  ...(modality ? { accounting: { state: "complete", modality, tokens: {}, nativeUnits: {},
    cost: null, costStatus: "unknown", costSource: "unavailable", meta: {} } } : {}),
});
const rateLimited = () => ({ success: false, status: 429, error: "rate limited", response: Response.json({ error: { message: "rate limited" } }, { status: 429 }) });
const searchOk = () => {
  const data = {
    provider: "tavily", query: "durin", results: [], answer: null,
    usage: { queries_used: 1, search_cost_usd: 0 },
    metrics: { response_time_ms: 1, upstream_latency_ms: 1, total_results_available: 0 },
    errors: []
  };
  const result = { ...ok(data, "search"), data };
  result.accounting.nativeUnits.operations = 1;
  return result;
};
const post = (path, body) => new Request(`http://localhost${path}`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body)
});
const catalog = (byKind) => mocks.buildModelsList.mockImplementation(async ([kind]) => byKind[kind] || []);
const calledModels = (core) => core.mock.calls.map(([args]) => `${args.provider ?? args.modelInfo?.provider}/${args.model ?? args.modelInfo?.model}`);

beforeEach(() => {
  vi.clearAllMocks();
  mocks.resolveClientApiKey.mockResolvedValue({ apiKey: null, auth: { ok: true } });
  mocks.getProviderConnectionById.mockResolvedValue(null);
  mocks.getMediaJob.mockResolvedValue(null);
  mocks.getSettings.mockResolvedValue({ requireApiKey: false });
  mocks.getProviderCredentialsWithQuotaPreflight.mockResolvedValue({ connectionId: "c1", connectionName: "c1", apiKey: "k" });
  mocks.getNoAuthProviderCredentials.mockResolvedValue({});
});

describe("model test connection pins", () => {
  const form = () => {
    const data = new FormData();
    data.set("model", "openai/whisper-1");
    data.set("file", new Blob(["audio"], { type: "audio/wav" }), "sample.wav");
    return data;
  };
  const probes = [
    ["embedding", handleEmbeddings, () => post("/v1/embeddings", { model: "openai/text-embedding-3-small", input: "hi" }), mocks.handleEmbeddingsCore],
    ["image", handleImageGeneration, () => post("/v1/images/generations", { model: "openai/dall-e-3", prompt: "a cat" }), mocks.handleImageGenerationCore],
    ["rerank", handleRerank, () => post("/v1/rerank", { model: "openai/rerank", query: "hi", documents: ["doc"] }), mocks.handleRerankCore],
    ["stt", handleStt, () => new Request("http://localhost/v1/audio/transcriptions", { method: "POST", body: form() }), mocks.handleSttCore],
  ];

  it.each(probes)("%s uses the requested account and never substitutes another", async (_kind, handler, makeRequest, core) => {
    mocks.getProviderCredentialsWithQuotaPreflight.mockImplementation(async (_provider, _excluded, _model, options) => {
      if (options.strictConnectionId === "missing") return null;
      const connectionId = options.strictConnectionId === "conn-2" ? "conn-2" : "conn-1";
      return { connectionId, connectionName: connectionId, apiKey: connectionId };
    });
    core.mockImplementation(async ({ credentials }) => ok({ account: credentials.connectionId }, _kind));
    const request = makeRequest();
    request.headers.set("x-connection-id", "conn-2");
    const response = await handler(request);
    expect(response.status).toBe(200);
    expect((await response.json()).account).toBe("conn-2");
    expect(core).toHaveBeenCalledTimes(1);

    core.mockClear();
    const missing = makeRequest();
    missing.headers.set("x-connection-id", "missing");
    const denied = await handler(missing);
    expect(denied.status).toBe(400);
    expect(core).not.toHaveBeenCalled();
  });
});

describe("media endpoints without a model", () => {
  it("TTS runs the saved route in order and falls through on a retryable failure", async () => {
    catalog({ tts: [entry("openai/tts-1"), entry("elevenlabs/eleven_v3")] });
    mocks.getSettings.mockResolvedValue({ mediaRoutes: { tts: ["elevenlabs/eleven_v3", "openai/tts-1"] } });
    mocks.handleTtsCore.mockResolvedValueOnce(rateLimited()).mockResolvedValueOnce(ok());

    const res = await handleTts(post("/v1/audio/speech", { input: "hello" }));

    expect(res.status).toBe(200);
    expect(calledModels(mocks.handleTtsCore)).toEqual(["elevenlabs/eleven_v3", "openai/tts-1"]);
  });

  it("an explicit model never touches the route", async () => {
    mocks.handleTtsCore.mockResolvedValue(rateLimited());
    const res = await handleTts(post("/v1/audio/speech", { model: "openai/tts-1", input: "hello" }));
    expect(res.status).toBe(429);
    expect(mocks.buildModelsList).not.toHaveBeenCalled();
    expect(mocks.handleTtsCore).toHaveBeenCalledTimes(1);
  });

  it("returns no_provider_for_kind when nothing connected serves the endpoint", async () => {
    catalog({});
    const res = await handleTts(post("/v1/audio/speech", { input: "hello" }));
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("no_provider_for_kind");
    expect(mocks.handleTtsCore).not.toHaveBeenCalled();
  });

  it("embeddings use only the route's first model", async () => {
    catalog({ embedding: [entry("openai/text-embedding-3-small"), entry("gemini/text-embedding-004")] });
    mocks.handleEmbeddingsCore.mockResolvedValue(rateLimited());

    const res = await handleEmbeddings(post("/v1/embeddings", { input: "hi", model: "auto" }));

    expect(res.status).toBe(429);
    expect(calledModels(mocks.handleEmbeddingsCore)).toEqual(["openai/text-embedding-3-small"]);
  });

  it("image generation falls through the route", async () => {
    catalog({ image: [entry("openai/dall-e-3"), entry("xai/grok-imagine-image")] });
    mocks.handleImageGenerationCore.mockResolvedValueOnce(rateLimited()).mockResolvedValueOnce(ok({ data: [] }, "image"));

    const res = await handleImageGeneration(post("/v1/images/generations", { prompt: "a cat" }));

    expect(res.status).toBe(200);
    expect(mocks.handleImageGenerationCore).toHaveBeenCalledTimes(2);
  });

  it("music falls through the route", async () => {
    mocks.resolveClientApiKey.mockResolvedValue({
      apiKey: "music-route-secret", auth: { ok: true, stored: true, apiKeyId: "music-route-owner" }
    });
    catalog({ music: [entry("suno/chirp-v4"), entry("udio/udio-default")] });
    const pending = ok({
      object: "music.generation", provider: "udio", model: "udio-default",
      status: "submitted", data: [], raw: { track_ids: ["music-job-1"] }, request_id: "music-job-1"
    }, "music");
    pending.accounting.state = "pending";
    pending.job = { resourceId: "music-job-1", terminal: null };
    mocks.handleMusicGenerationCore.mockResolvedValueOnce(rateLimited()).mockResolvedValueOnce(pending);

    const res = await handleMusicGeneration(post("/v1/music/generations", { prompt: "lofi" }));

    expect(res.status).toBe(200);
    expect(calledModels(mocks.handleMusicGenerationCore)).toEqual(["suno/chirp-v4", "udio/udio-default"]);
    expect(await res.json()).toMatchObject({ provider: "udio", status: "submitted", request_id: "music-job-1" });
    expect(res.headers.get("x-9router-connection-id")).toBe("c1");
    expect(mocks.createMediaJob).toHaveBeenCalledExactlyOnceWith({
      modality: "music", provider: "udio", model: "udio-default", connectionId: "c1",
      resourceId: "music-job-1", apiKeyId: "music-route-owner",
      usageEventId: `${res.headers.get("x-request-id")}:music`, endpoint: "/v1/music/generations"
    });
    expect(mocks.recordAcceptedJobUsage).toHaveBeenCalledExactlyOnceWith("music-route-secret", {
      billingEpoch: undefined, usageEventId: `${res.headers.get("x-request-id")}:music`, provider: "udio", model: "udio-default",
      connectionId: "c1", endpoint: "/v1/music/generations", modality: "music"
    });
    expect(mocks.recordApiKeyUsage).not.toHaveBeenCalled();
    expect(mocks.recordApiKeyUsageForResponse).not.toHaveBeenCalled();
  });

  it("STT translations skip providers without a translations endpoint", async () => {
    catalog({ stt: [entry("deepgram/nova-3"), entry("openai/whisper-1")] });
    mocks.handleSttCore.mockResolvedValue(ok({ text: "hi" }));
    const form = new FormData();
    form.append("file", new File(["x"], "a.wav", { type: "audio/wav" }));

    const res = await handleStt(new Request("http://localhost/v1/audio/translations", { method: "POST", body: form }), { kind: "translation" });

    expect(res.status).toBe(200);
    expect(calledModels(mocks.handleSttCore)).toEqual(["openai/whisper-1"]);
    expect(mocks.handleSttCore.mock.calls[0][0].kind).toBe("translation");
  });

  it("an empty transcript is a result, not a failure to retry", async () => {
    catalog({ stt: [entry("openai/whisper-1"), entry("groq/whisper-large-v3")] });
    mocks.handleSttCore.mockResolvedValue(ok({ text: "" }));
    const form = new FormData();
    form.append("file", new File(["x"], "silence.wav", { type: "audio/wav" }));

    const res = await handleStt(new Request("http://localhost/v1/audio/transcriptions", { method: "POST", body: form }));

    expect(res.status).toBe(200);
    expect((await res.json()).text).toBe("");
    expect(mocks.handleSttCore).toHaveBeenCalledTimes(1);
  });

  it("web search routes to provider search entries", async () => {
    catalog({ webSearch: [entry("tavily/search", { kind: "webSearch" })] });
    mocks.resolveClientApiKey.mockResolvedValue({
      apiKey: "search-route-secret", auth: { ok: true, stored: true, apiKeyId: "search-route-owner" }
    });
    mocks.handleSearchCore.mockResolvedValue(searchOk());

    const res = await handleSearch(post("/v1/search", { query: "durin" }));

    expect(res.status).toBe(200);
    expect(mocks.handleSearchCore.mock.calls[0][0].provider.name).toBe("Tavily");
    expect(mocks.recordApiKeyUsageForResponse).toHaveBeenCalledExactlyOnceWith(
      "search-route-secret", expect.any(Response), expect.objectContaining({
        provider: "tavily", model: "search", connectionId: "c1", modality: "webSearch",
        endpoint: "/v1/search", nativeUnits: { operations: 1 },
        cost: 0.008, costStatus: "estimated", costSource: "pricing"
      })
    );
  });
  it("scopes search failures and success to a search-only lock, not chat", async () => {
    const auth = await import("../../src/sse/services/auth.js");
    mocks.resolveClientApiKey.mockResolvedValue({
      apiKey: "search-route-secret", auth: { ok: true, stored: true, apiKeyId: "search-route-owner" }
    });
    mocks.handleSearchCore.mockResolvedValueOnce(rateLimited()).mockImplementationOnce(async ({ onRequestSuccess }) => {
      await onRequestSuccess();
      return searchOk();
    });

    const failed = await handleSearch(post("/v1/search", { provider: "tavily", query: "durin" }));
    expect(mocks.recordApiKeyUsageForResponse).not.toHaveBeenCalled();
    const succeeded = await handleSearch(post("/v1/search", { provider: "tavily", query: "durin" }));

    expect(failed.status).toBe(429);
    expect(succeeded.status).toBe(200);
    expect(mocks.getProviderCredentialsWithQuotaPreflight).toHaveBeenCalledWith("tavily", expect.any(Set), "websearch:tavily", expect.objectContaining({ apiKeyId: "search-route-owner", webSearch: true }));
    expect(auth.markAccountUnavailable).toHaveBeenCalledWith("c1", 429, "rate limited", "tavily", "websearch:tavily", null, expect.objectContaining({ webSearch: true }));
    expect(auth.clearAccountError).toHaveBeenCalledWith("c1", expect.objectContaining({ connectionId: "c1" }), "websearch:tavily", expect.objectContaining({ provider: "tavily", webSearch: true }));
    expect(mocks.recordApiKeyUsageForResponse).toHaveBeenCalledExactlyOnceWith(
      "search-route-secret", expect.any(Response), expect.objectContaining({
        provider: "tavily", model: "search", connectionId: "c1", modality: "webSearch"
      })
    );
  });


  it("video generation only tries providers the endpoint can run", async () => {
    // minimax-cn runs async jobs only; xAI now also has a synchronous adapter.
    catalog({ video: [entry("minimax-cn/MiniMax-Hailuo-02"), entry("veoaifree-web/veo")] });
    mocks.handleVideoGenerationCore.mockResolvedValue(ok());

    const res = await handleVideoGeneration(post("/v1/video/generations", { prompt: "waves" }));

    expect(res.status).toBe(200);
    expect(calledModels(mocks.handleVideoGenerationCore)).toEqual(["veoaifree-web/veo"]);
  });

  describe("async video routes for a stored caller key", () => {
    beforeEach(() => {
      mocks.resolveClientApiKey.mockResolvedValue({
        apiKey: "video-route-secret", auth: { ok: true, stored: true, apiKeyId: "video-route-owner" }
      });
    });
    const accepted = (resourceId) => ({ ...ok({ request_id: resourceId }), job: { resourceId } });

  it("async video jobs take the first async-capable route model and put it in the body", async () => {
    catalog({ video: [entry("veoaifree-web/veo"), entry("xai/grok-imagine-video")] });
    mocks.handleVideoProxyCore.mockResolvedValue(accepted("r1"));

    const res = await handleVideoCreate(post("/v1/videos/generations", { prompt: "waves" }), "generations");

    expect(res.status).toBe(200);
    const call = mocks.handleVideoProxyCore.mock.calls[0][0];
    expect(call.provider).toBe("xai");
    expect(JSON.parse(call.rawBody).model).toBe("grok-imagine-video");
  });

  const multipart = (fields) => {
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) form.append(k, v);
    return new Request("http://localhost/v1/videos/edits", { method: "POST", body: form });
  };

  it("a multipart job goes to the provider its model field names, prefix stripped", async () => {
    catalog({ video: [entry("minimax/MiniMax-H3"), entry("xai/grok-imagine-video")] });
    mocks.handleVideoProxyCore.mockResolvedValue(accepted("r2"));
    const res = await handleVideoCreate(multipart({ model: "xai/grok-imagine-video", prompt: "x", image: new File(["img"], "a.png") }), "edits");
    expect(res.status).toBe(200);
    const call = mocks.handleVideoProxyCore.mock.calls[0][0];
    expect(call.provider).toBe("xai");
    const form = await new Response(call.rawBody, { headers: { "content-type": call.contentType } }).formData();
    expect(form.get("model")).toBe("grok-imagine-video");
    expect(form.get("image")).toBeInstanceOf(File);
  });

  it("a multipart job without a model gets the route's model written in", async () => {
    catalog({ video: [entry("veoaifree-web/veo"), entry("xai/grok-imagine-video-1.5")] });
    mocks.handleVideoProxyCore.mockResolvedValue(accepted("r4"));
    const res = await handleVideoCreate(multipart({ prompt: "x", image: new File(["img"], "a.png") }), "edits");
    expect(res.status).toBe(200);
    const call = mocks.handleVideoProxyCore.mock.calls[0][0];
    expect(call.provider).toBe("xai");
    const form = await new Response(call.rawBody, { headers: { "content-type": call.contentType } }).formData();
    expect(form.get("model")).toBe("grok-imagine-video-1.5");
    expect(form.get("image")).toBeInstanceOf(File);
  });

  it("a multipart job with a bare model forwards the original bytes", async () => {
    catalog({ video: [entry("minimax/MiniMax-H3"), entry("xai/grok-imagine-video")] });
    mocks.handleVideoProxyCore.mockResolvedValue(accepted("r3"));
    const req = multipart({ model: "grok-imagine-video", prompt: "x" });
    const contentType = req.headers.get("content-type");
    const raw = await req.clone().arrayBuffer();
    const res = await handleVideoCreate(req, "edits");
    expect(res.status).toBe(200);
    const call = mocks.handleVideoProxyCore.mock.calls[0][0];
    expect(call.provider).toBe("xai");
    expect(call.contentType).toBe(contentType);
    expect(Buffer.from(call.rawBody)).toEqual(Buffer.from(raw));
  });

  it("binds the app-owned refresh runtime into the video proxy core", async () => {
    catalog({ video: [entry("xai/grok-imagine-video")] });
    mocks.handleVideoProxyCore.mockResolvedValue(accepted("r-runtime"));

    const res = await handleVideoCreate(post("/v1/videos/generations", { prompt: "waves" }), "generations");

    expect(res.status).toBe(200);
    const { refreshRuntime } = await import("../../src/sse/services/tokenRefresh.js");
    const call = mocks.handleVideoProxyCore.mock.calls[0][0];
    // The video core must receive the real, frozen app runtime. The refresh
    // mock seam stubs the refresh entrypoints; it must not strip the app-owned
    // Codex claim, xAI exchange and Antigravity lease callbacks that the
    // 401/403 retry path needs instead of failing closed.
    expect(call.runtime).toBe(refreshRuntime);
    expect(Object.isFrozen(call.runtime)).toBe(true);
    expect(Object.keys(call.runtime).sort()).toEqual([
      "claimCodexRefreshAttempt",
      "exchangeAntigravityRefresh",
      "refreshXaiAccessToken"
    ]);
  });

  it("a bare video id must match exactly and name one provider", async () => {
    catalog({ video: [entry("minimax/MiniMax-H3"), entry("minimax-cn/MiniMax-H3"), entry("xai/grok-imagine-video")] });
    const ambiguous = await handleVideoCreate(post("/v1/videos/generations", { model: "MiniMax-H3", prompt: "x" }), "generations");
    expect(ambiguous.status).toBe(400);
    expect((await ambiguous.json()).error.message).toContain("use a provider/model id");
    const partial = await handleVideoCreate(post("/v1/videos/generations", { model: "video", prompt: "x" }), "generations");
    expect(partial.status).toBe(400);
    expect(mocks.handleVideoProxyCore).not.toHaveBeenCalled();
  });

  it.each([
    ["xai", "grok-imagine-video"],
    ["minimax", "MiniMax-H3"]
  ])("an owned poll stays on its original %s provider and account regardless of current routes", async (provider, model) => {
    mocks.getSettings.mockResolvedValue({ mediaRoutes: { video: ["veoaifree-web/veo"] } });
    mocks.getProviderConnectionById.mockResolvedValue({ id: "c1", provider });
    mocks.getMediaJob.mockResolvedValue({
      provider, model, connectionId: "c1", resourceId: "r1", apiKeyId: "video-route-owner",
      usageEventId: "video:route-test", endpoint: "/v1/videos/generations"
    });
    mocks.handleVideoProxyCore.mockResolvedValue(ok({ status: "pending" }));
    const res = await handleVideoGet(new Request("http://localhost/v1/videos/r1", {
      headers: { "x-9router-connection-id": "c1" }
    }), "r1");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "pending" });
    expect(res.headers.get("x-9router-connection-id")).toBe("c1");
    expect(mocks.getMediaJob).toHaveBeenCalledWith({ provider, connectionId: "c1", resourceId: "r1" }, "video-route-owner");
    expect(mocks.getProviderCredentialsWithQuotaPreflight).toHaveBeenCalledWith(provider, null, null, {
      preferredConnectionId: "c1", strictConnectionId: "c1", apiKeyId: "video-route-owner", videoPoll: true
    });
    expect(mocks.handleVideoProxyCore).toHaveBeenCalledTimes(1);
    expect(mocks.handleVideoProxyCore.mock.calls[0][0]).toMatchObject({
      provider, requestId: "r1", credentials: { connectionId: "c1" }
    });
    expect(mocks.buildModelsList).not.toHaveBeenCalled();
  });

  it("async video jobs without a connected video provider fail with no_provider_for_kind", async () => {
    catalog({});
    const res = await handleVideoCreate(post("/v1/videos/generations", { prompt: "waves" }), "generations");
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("no_provider_for_kind");
    expect(mocks.handleVideoProxyCore).not.toHaveBeenCalled();
  });
  });
});

describe("OpenRouter image ZDR policy", () => {
  it("blocks generation before dispatch and permits an explicit exception", async () => {
    mocks.handleImageGenerationCore.mockResolvedValue(ok({ data: [] }, "image"));
    const imageRequest = () => post("/v1/images/generations", { model: "openrouter/openai/gpt-5-image", prompt: "a cat" });
    mocks.getSettings.mockResolvedValue({ openrouterRouting: { zdr: true } });
    const blocked = await handleImageGeneration(imageRequest());
    expect(blocked.status).toBe(400);
    expect(await blocked.text()).toMatch(/blocked by the ZDR requirement/);
    expect(mocks.handleImageGenerationCore).not.toHaveBeenCalled();
    mocks.getSettings.mockResolvedValue({ openrouterRouting: { zdr: true, allowImageWithoutZdr: true } });
    const allowed = await handleImageGeneration(imageRequest());
    expect(allowed.status).toBe(200);
    expect(mocks.handleImageGenerationCore).toHaveBeenCalledTimes(1);
  });
});
