/**
 * Providers with no chat transport (Laya, media-only providers) must never be
 * dispatched on the chat endpoints: the executor lookup would fall back to the
 * OpenAI default and send the prompt and the connection key there.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSettings: vi.fn(),
  getComboModels: vi.fn(),
  getModelInfo: vi.fn(),
  getProviderCredentials: vi.fn(),
  handleChatCore: vi.fn(),
  enforceApiKeyModelPolicy: vi.fn(),
  getCustomModels: vi.fn(),
  getSyncedModelCatalog: vi.fn(),
  markAccountUnavailable: vi.fn(),
  checkAndRefreshToken: vi.fn(async (_provider, credentials) => credentials),
  updateProviderCredentials: vi.fn(),
}));

vi.mock("@/lib/localDb", () => ({
  getSettings: mocks.getSettings,
  getApiKeyByKey: vi.fn(async () => null),
  getApiKeyUsageLimitStatus: vi.fn(async () => ({ exceeded: false, usedTokens: 0, limitTokens: 0 })),
  getCustomModels: mocks.getCustomModels,
  getSyncedModelCatalog: mocks.getSyncedModelCatalog,
  getProviderNodes: vi.fn(async () => []),
}));

vi.mock("../../src/sse/services/model.js", async (importOriginal) => ({
  ...(await importOriginal()),
  getComboModels: mocks.getComboModels,
  getModelInfo: mocks.getModelInfo,
  loadCustomCapabilities: async () => null,
}));

vi.mock("../../src/sse/services/auth.js", () => ({
  getProviderCredentials: mocks.getProviderCredentials,
  getProviderCredentialsWithQuotaPreflight: mocks.getProviderCredentials,
  markAccountUnavailable: mocks.markAccountUnavailable,
  clearAccountError: vi.fn(),
  extractApiKey: vi.fn(() => "test-key"),
  evaluateApiKeyAuth: vi.fn(async () => ({ ok: true })),
  resolveClientApiKey: vi.fn(async () => ({ apiKey: "test-key", auth: { ok: true } })),
}));

vi.mock("../../src/sse/services/apiKeyPolicy.js", () => ({
  enforceApiKeyModelPolicy: mocks.enforceApiKeyModelPolicy,
}));

// The app token-refresh adapter keeps its real public surface. The chat core
// runtime binding (src/sse/services/chatCoreRuntime.js) reads `refreshRuntime`
// at module scope, so the previous two-export stub broke collection with
// `No "refreshRuntime" export is defined on the ... mock` and this whole file
// never ran a case. The partial mock below preserves every real export
// (TOKEN_EXPIRY_BUFFER_MS, refreshRuntime, runtimeOptions, ...) and stubs only
// the two entrypoints this suite must not execute: the proactive refresh,
// which would reach the provider token endpoint, and the durable credential
// write, which would touch localDb. The real adapter is import-side-effect
// free — its app callbacks load lazily on first use — so loading it here
// performs no credential or network access, and the app-owned Codex claim,
// xAI exchange and Antigravity lease callbacks stay bound and offline.
vi.mock("../../src/sse/services/tokenRefresh.js", async (importOriginal) => ({
  ...(await importOriginal()),
  checkAndRefreshToken: mocks.checkAndRefreshToken,
  updateProviderCredentials: mocks.updateProviderCredentials,
}));

vi.mock("../../open-sse/handlers/chatCore.js", () => ({
  handleChatCore: mocks.handleChatCore,
}));

vi.mock("../../open-sse/services/projectId.js", () => ({
  getProjectIdForConnection: vi.fn(),
}));

const { handleChat, isNonChatModel } = await import("../../src/sse/handlers/chat.js");
const { modelKindError } = await import("../../src/sse/handlers/modelKind.js");
const { handleComboChat, getComboModelQuotaHealth, resetComboScoring } = await import("../../open-sse/services/combo.js");

function makeRequest(model) {
  return new Request("http://localhost/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model, messages: [{ role: "user", content: "hello" }] }),
  });
}

describe("chat endpoints reject non-chat models before credentials or dispatch", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getSettings.mockResolvedValue({ requireApiKey: false, comboStrategy: "fallback", comboStickyRoundRobinLimit: 1 });
    mocks.getComboModels.mockResolvedValue(null);
    mocks.enforceApiKeyModelPolicy.mockResolvedValue(null);
    mocks.getCustomModels.mockResolvedValue([]);
    mocks.getSyncedModelCatalog.mockResolvedValue(null);
    mocks.getProviderCredentials.mockResolvedValue(null);
  });

  it("refuses a Laya checkpoint, so the prompt and key never reach the OpenAI fallback", async () => {
    mocks.getModelInfo.mockResolvedValue({ provider: "laya", model: "english" });
    const res = await handleChat(makeRequest("laya/english"));
    expect(res.status).toBe(400);
    expect((await res.json()).error.message).toMatch(/not a chat model/);
    expect(mocks.getProviderCredentials).not.toHaveBeenCalled();
    expect(mocks.handleChatCore).not.toHaveBeenCalled();
  });

  it("refuses models of media-only providers without a chat transport", async () => {
    mocks.getModelInfo.mockResolvedValue({ provider: "local-whisper", model: "whisper-1" });
    const res = await handleChat(makeRequest("local-whisper/whisper-1"));
    expect(res.status).toBe(400);
    expect(mocks.getProviderCredentials).not.toHaveBeenCalled();
  });

  it.each(["text-embedding-3-small", "tts-1", "whisper-1"])("rejects mixed-provider %s before account selection", async (model) => {
    mocks.getModelInfo.mockResolvedValue({ provider: "openai", model });
    const response = await handleChat(makeRequest(`openai/${model}`));
    expect(response.status).toBe(400);
    expect((await response.json()).error.message).toContain("not a chat model");
    expect(mocks.getProviderCredentials).not.toHaveBeenCalled();
    expect(mocks.handleChatCore).not.toHaveBeenCalled();
    expect(mocks.markAccountUnavailable).not.toHaveBeenCalled();
  });

  it.each(["custom", "synced"])("rejects a %s catalog-only non-chat model", async (source) => {
    mocks.getModelInfo.mockResolvedValue({ provider: "openai", model: "catalog-only" });
    if (source === "custom") mocks.getCustomModels.mockResolvedValue([{ providerAlias: "openai", id: "catalog-only", kind: "embedding" }]);
    else mocks.getSyncedModelCatalog.mockResolvedValue({ syncedAt: "2026-01-01T00:00:00Z", models: [{ id: "catalog-only", kind: "embedding" }] });
    const response = await handleChat(makeRequest("openai/catalog-only"));
    expect(response.status).toBe(400);
    expect(mocks.getProviderCredentials).not.toHaveBeenCalled();
    expect(mocks.markAccountUnavailable).not.toHaveBeenCalled();
  });

  it.each(["MiniMaxAI/MiniMax-M3", "Qwen/Qwen3.5-9B"])("allows Together vision chat for %s through to account selection", async (model) => {
    mocks.getModelInfo.mockResolvedValue({ provider: "together", model });
    await handleChat(makeRequest(`together/${model}`));
    expect(mocks.getProviderCredentials).toHaveBeenCalled();
  });

  it.each(["gpt-audio", "gpt-audio-mini"])("allows OpenAI audio chat for %s through to account selection", async (model) => {
    mocks.getModelInfo.mockResolvedValue({ provider: "openai", model });
    await handleChat(makeRequest(`openai/${model}`));
    expect(mocks.getProviderCredentials).toHaveBeenCalled();
  });

  it.each([["custom", "imageToText"], ["synced", "imageToText"], ["custom", "audio"], ["synced", "audio"]])("allows a %s %s chat model through to account selection", async (source, kind) => {
    mocks.getModelInfo.mockResolvedValue({ provider: "openai", model: "catalog-only" });
    if (source === "custom") mocks.getCustomModels.mockResolvedValue([{ providerAlias: "openai", id: "catalog-only", kind }]);
    else mocks.getSyncedModelCatalog.mockResolvedValue({ syncedAt: "2026-01-01T00:00:00Z", models: [{ id: "catalog-only", kind }] });
    await handleChat(makeRequest("openai/catalog-only"));
    expect(mocks.getProviderCredentials).toHaveBeenCalled();
  });

  it.each(["image", "tts", "stt", "video", "music", "embedding", "rerank", "systemone", "realtime"])("rejects catalog-only %s before account selection", async (kind) => {
    mocks.getModelInfo.mockResolvedValue({ provider: "openai", model: "catalog-only" });
    mocks.getCustomModels.mockResolvedValue([{ providerAlias: "openai", id: "catalog-only", kind }]);
    const response = await handleChat(makeRequest("openai/catalog-only"));
    expect(response.status).toBe(400);
    expect(mocks.getProviderCredentials).not.toHaveBeenCalled();
    expect(mocks.handleChatCore).not.toHaveBeenCalled();
    expect(mocks.markAccountUnavailable).not.toHaveBeenCalled();
  });

  it.each(["tts", "stt", "embedding", "video", "music", "rerank"])("keeps imageToText rejected for %s", async (kind) => {
    const response = await modelKindError("together", "MiniMaxAI/MiniMax-M3", {}, kind);
    expect(response.status).toBe(400);
  });

  it.each(["tts", "stt", "embedding", "video", "music", "rerank"])("keeps audio chat models rejected for %s", async (kind) => {
    const response = await modelKindError("openai", "gpt-audio", {}, kind);
    expect(response.status).toBe(400);
  });

  it("marks unavailable local metadata without selecting or penalizing an account", async () => {
    mocks.getModelInfo.mockResolvedValue({ provider: "openai", model: "catalog-only" });
    mocks.getCustomModels.mockResolvedValue([{ providerAlias: "openai", id: "catalog-only", kind: "embedding" }]);
    mocks.getSyncedModelCatalog.mockRejectedValue(new Error("metadata unavailable"));
    const response = await handleChat(makeRequest("openai/catalog-only"));
    expect(response.status).toBe(503);
    expect((await response.json()).error.message).toContain("Model metadata is temporarily unavailable");
    expect(mocks.getProviderCredentials).not.toHaveBeenCalled();
    expect(mocks.markAccountUnavailable).not.toHaveBeenCalled();
  });

  it.each(["unknown", "multi-kind"])("continues to account selection for %s models", async (kind) => {
    mocks.getModelInfo.mockResolvedValue({ provider: "openai", model: "catalog-only" });
    if (kind === "multi-kind") mocks.getCustomModels.mockResolvedValue([{ providerAlias: "openai", id: "catalog-only", kind: "embedding" }, { providerAlias: "openai", id: "catalog-only", kind: "llm" }]);
    await handleChat(makeRequest("openai/catalog-only"));
    expect(mocks.getProviderCredentials).toHaveBeenCalled();
  });
});

describe("chat combo model-kind failure scoring", () => {
  it.each(["metadata", "upstream"])("treats a %s 503 according to its source before a healthy fallback", async (source) => {
    const comboName = `chat-kind-${source}`;
    const member = "openai/catalog-only";
    const sibling = "openai/gpt-4o";
    resetComboScoring(comboName);
    mocks.getCustomModels.mockResolvedValue([{ providerAlias: "openai", id: "catalog-only", kind: "embedding" }]);
    mocks.getSyncedModelCatalog.mockRejectedValue(new Error("metadata unavailable"));
    const attempted = [];
    const response = await handleComboChat({
      body: { messages: [{ role: "user", content: "hello" }] },
      models: [member, sibling], comboName, comboStrategy: "smart-scoring", autoSwitch: false,
      log: { info() {}, warn() {}, debug() {}, error() {} },
      handleSingleModel: async (_body, model) => {
        attempted.push(model);
        if (model === sibling) return Response.json({ choices: [{ message: { role: "assistant", content: "ok" } }] });
        if (source === "metadata") return modelKindError("openai", "catalog-only", {}, "llm");
        return Response.json({ error: { message: "upstream unavailable" } }, { status: 503 });
      },
    });
    expect(response.status).toBe(200);
    expect(attempted).toEqual([member, sibling]);
    expect(getComboModelQuotaHealth(comboName, member)).toBe(source === "metadata" ? "healthy" : "degraded");
  });
});

describe("isNonChatModel", () => {
  it("flags System One models and transport-less non-llm providers only", () => {
    expect(isNonChatModel("laya", "english")).toBe(true);
    expect(isNonChatModel("laya", "unknown-checkpoint")).toBe(true);
    expect(isNonChatModel("tavily", "search")).toBe(true);
    expect(isNonChatModel("openai", "gpt-4o")).toBe(false);
    expect(isNonChatModel("cloudflare-ai", "@cf/meta/llama-3.3-70b-instruct")).toBe(false);
    expect(isNonChatModel("openrouter", "typesafe/jev-1.13")).toBe(true);
    expect(isNonChatModel("openrouter", "openai/gpt-5")).toBe(false);
    expect(isNonChatModel("does-not-exist", "nope")).toBe(false);
  });
});

describe("token-refresh mock seam", () => {
  // Regression for the collection failure this file hit after the app/core
  // boundary extraction: the token-refresh mock replaced the whole module, so
  // `refreshRuntime` was undefined and src/sse/services/chatCoreRuntime.js —
  // which reads it at module scope — threw
  // `No "refreshRuntime" export is defined on the ... mock` while importing.
  // The suite then collected zero tests and every guard below went unproven.
  it("keeps the app adapter's real frozen refresh runtime bound to the chat core runtime", async () => {
    const { refreshRuntime, runtimeOptions, TOKEN_EXPIRY_BUFFER_MS } = await import("../../src/sse/services/tokenRefresh.js");
    const { chatCoreRuntime } = await import("../../src/sse/services/chatCoreRuntime.js");

    // Identity, not a copy, a noop or undefined: the chat core runtime holds
    // the adapter's own frozen runtime object.
    expect(Object.isFrozen(refreshRuntime)).toBe(true);
    expect(chatCoreRuntime.refreshRuntime).toBe(refreshRuntime);
    expect(Object.isFrozen(runtimeOptions)).toBe(true);
    expect(runtimeOptions.runtime).toBe(refreshRuntime);

    // The three app-owned callback ports survive the seam, so the dispatch
    // executor-refresh fallback still reaches the Codex claim, the xAI
    // exchange and the Antigravity lease instead of failing closed.
    for (const port of ["claimCodexRefreshAttempt", "exchangeAntigravityRefresh", "refreshXaiAccessToken"]) {
      expect(typeof refreshRuntime[port]).toBe("function");
    }

    // The real refresh-lead constant survives too, instead of collapsing to
    // undefined the way a two-export stub would.
    expect(TOKEN_EXPIRY_BUFFER_MS).toBe(5 * 60 * 1000);
  });
});
