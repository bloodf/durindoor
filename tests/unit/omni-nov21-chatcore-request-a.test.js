// OmniRoute chat core request fixes, part A (#20372, #19890, #20547), offline fixtures only.
// #20372 is not applicable: DurinDoor has no plugin onRequest hook path (pinned below).
import "../translator/registerAll.js";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ execute: vi.fn(), refreshWithRetry: vi.fn() }));

vi.mock("../../open-sse/executors/index.js", async (importOriginal) => ({
  ...(await importOriginal()),
  getExecutor: vi.fn(() => ({
    noAuth: true,
    execute: mocks.execute,
    refreshCredentials: vi.fn().mockResolvedValue(null),
    parseRetryFromErrorMessage: vi.fn(),
  })),
}));

// The request logger is mocked partially. The chat-core upstream-failure stage
// calls the real `maskSensitiveUrl` sanitizer, so the whole-module factory
// mock left that binding undefined and the file failed during collection.
// Keep the real export shape and stub only `createRequestLogger`, the factory
// that writes diagnostic files to disk, so this suite stays offline.
vi.mock("../../open-sse/utils/requestLogger.js", async (importOriginal) => ({
  ...(await importOriginal()),
  createRequestLogger: vi.fn(async () => ({
    logClientRawRequest: vi.fn(),
    logRawRequest: vi.fn(),
    logTargetRequest: vi.fn(),
    logProviderResponse: vi.fn(),
    logConvertedResponse: vi.fn(),
    logError: vi.fn(),
  })),
}));

vi.mock("../../open-sse/utils/clientDetector.js", () => ({
  detectClientTool: vi.fn(() => null),
  isNativePassthrough: vi.fn(() => false),
  isCodexOriginatedHeaders: vi.fn(() => false),
}));

vi.mock("../../open-sse/utils/bypassHandler.js", () => ({ handleBypassRequest: vi.fn(() => null) }));

// The core refresh module is mocked partially. The app adapter
// (src/sse/services/tokenRefresh.js) binds the core export shape at import
// time — TOKEN_EXPIRY_BUFFER_MS, getRefreshLeadMs and the provider refresh
// functions — so the whole-module factory mock left those bindings undefined
// and this file failed during collection before any assertion ran. Keep the
// real export shape, so the constants, the lead-time helper and the error
// classifiers stay the real ones, and stub only the retry wrapper, the one
// binding that could reach a provider, so this suite stays offline.
vi.mock("../../open-sse/services/tokenRefresh.js", async (importOriginal) => ({
  ...(await importOriginal()),
  refreshWithRetry: mocks.refreshWithRetry,
}));

vi.mock("../../open-sse/providers/capabilities.js", async (importOriginal) => ({
  ...(await importOriginal()),
  getCapabilitiesForModel: vi.fn(() => ({})),
  resolveModelLimits: vi.fn(() => ({ contextWindow: 0, maxOutput: 0, known: false, source: "default" })),
}));

vi.mock("@/lib/usageDb.js", async (importOriginal) => ({
  ...(await importOriginal()),
  finishActiveSession: vi.fn(),
  trackPendingRequest: vi.fn(),
  appendRequestLog: vi.fn(() => Promise.resolve()),
  saveRequestDetail: vi.fn(() => Promise.resolve()),
}));

const { handleAppChatCore: handleChatCore } = await import("../../src/sse/services/chatCoreRuntime.js");
const { AntigravityExecutor } = await import("../../open-sse/executors/antigravity.js");
const { DefaultExecutor } = await import("../../open-sse/executors/default.js");

const ROOT = resolve(import.meta.dirname, "../..");

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(js|mjs)$/.test(name)) out.push(full);
  }
  return out;
}

describe("#20372 plugin onRequest once per client request", () => {
  it("is not applicable: no plugin onRequest hook path exists to memoize", () => {
    const files = [...walk(join(ROOT, "open-sse")), ...walk(join(ROOT, "src"))];
    const hits = files.filter((file) => /runPluginOnRequestHook|runPluginRequestGate|registerHook\(\s*["']onRequest/.test(readFileSync(file, "utf8")));
    expect(hits).toEqual([]);
    expect(statSync(join(ROOT, "src/lib")).isDirectory()).toBe(true);
    expect(() => statSync(join(ROOT, "src/lib/plugins"))).toThrow();
  });
});

describe("#19890 agy alias pre-response timeout", () => {
  const contents = { request: { contents: [{ role: "user", parts: [{ text: "hello" }] }] } };

  function executorFor(provider) {
    const instance = new AntigravityExecutor(provider);
    instance.getFallbackCount = () => 2;
    instance.buildUrl = () => "https://example.test/v1";
    instance.buildHeaders = () => ({});
    instance.transformRequest = () => ({});
    return instance;
  }

  async function headerTimeout(provider) {
    const directFetch = (_url, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    });
    return executorFor(provider).execute({
      model: "test",
      body: contents,
      credentials: {},
      requestPolicy: { headerTimeoutMs: 5, maxTransportAttempts: 3 },
      directFetch,
    }).catch((error) => error);
  }

  it("marks the header deadline for antigravity and for the agy alias", async () => {
    for (const provider of ["antigravity", "agy"]) {
      const error = await headerTimeout(provider);
      expect(error.errorKind).toBe("connect_timeout");
      expect(error.antigravityPreResponseTimeout).toBe(true);
    }
  });

  it("leaves a caller abort and an unmarked agy 504 response as ordinary outcomes", async () => {
    const controller = new AbortController();
    const reason = new DOMException("caller left", "AbortError");
    const abortFetch = (_url, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      controller.abort(reason);
    });
    const aborted = await executorFor("agy").execute({ model: "test", body: contents, credentials: {}, signal: controller.signal, directFetch: abortFetch }).catch((e) => e);
    expect(aborted).toBe(reason);
    expect(aborted.antigravityPreResponseTimeout).toBeUndefined();

    const response = new Response("upstream timeout", { status: 504 });
    const result = await executorFor("agy").execute({ model: "test", body: contents, credentials: {}, requestPolicy: { maxTransportAttempts: 3 }, directFetch: async () => response });
    expect(result.response).toBe(response);
    expect(result.response.status).toBe(504);
  });

  function options(provider, stream) {
    const body = { model: `${provider}/gemini-2.5-pro`, stream, messages: [{ role: "user", content: "hi" }] };
    return {
      body,
      modelInfo: { provider, model: "gemini-2.5-pro" },
      credentials: { accessToken: "tok", connectionId: `${provider}-conn`, providerSpecificData: {} },
      clientRawRequest: { endpoint: "/v1/chat/completions", body, headers: {} },
      connectionId: `${provider}-conn`,
      log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), errorLine: vi.fn() },
    };
  }

  function timeoutError(marked) {
    const error = new Error("response start timeout");
    error.name = "TimeoutError";
    error.errorKind = "connect_timeout";
    if (marked) error.antigravityPreResponseTimeout = true;
    return error;
  }

  beforeEach(() => {
    mocks.execute.mockReset();
  });

  for (const stream of [true, false]) {
    const path = stream ? "streaming" : "non-streaming";

    it(`chat core keeps a marked agy timeout as a 504 pre-response failure (${path})`, async () => {
      mocks.execute.mockRejectedValue(timeoutError(true));
      const result = await handleChatCore(options("agy", stream));
      expect(result.status).toBe(504);
      expect(result.antigravityPreResponseTimeout).toBe(true);
    });

    it(`chat core still handles a marked antigravity timeout the same way (${path})`, async () => {
      mocks.execute.mockRejectedValue(timeoutError(true));
      const result = await handleChatCore(options("antigravity", stream));
      expect(result.status).toBe(504);
      expect(result.antigravityPreResponseTimeout).toBe(true);
    });

    it(`chat core keeps an unmarked agy timeout and a non-Antigravity marker ordinary (${path})`, async () => {
      mocks.execute.mockRejectedValue(timeoutError(false));
      const unmarked = await handleChatCore(options("agy", stream));
      expect(unmarked.status).toBe(502);
      expect(unmarked.antigravityPreResponseTimeout).toBe(false);

      mocks.execute.mockRejectedValue(timeoutError(true));
      const other = await handleChatCore(options("openai", stream));
      expect(other.status).toBe(502);
      expect(other.antigravityPreResponseTimeout).toBe(false);
    });
  }
});

describe("#20547 required max_tokens for Claude targets", () => {
  const claudeBody = (extra) => ({ model: "claude-sonnet-4-5", messages: [{ role: "user", content: "hi" }], ...extra });

  function transform(provider, model, body, credentials = null) {
    return new DefaultExecutor(provider).transformRequest(model, body, false, credentials, {});
  }

  it("already covered: a Claude target keeps max_tokens without capability metadata", () => {
    const out = transform("anthropic", "claude-sonnet-4-5", claudeBody({ max_tokens: 64 }));
    expect(out.max_tokens).toBe(64);
    expect(out.max_completion_tokens).toBeUndefined();
    // A model id the OpenAI-style rename rules would otherwise rename.
    const odd = transform("anthropic", "o3-proxy", claudeBody({ model: "o3-proxy", max_tokens: 64 }));
    expect(odd.max_tokens).toBe(64);
    expect(odd.max_completion_tokens).toBeUndefined();
  });

  it("already covered: a Claude target maps max_completion_tokens back to max_tokens", () => {
    const out = transform("anthropic", "o3-proxy", claudeBody({ model: "o3-proxy", max_completion_tokens: 64 }));
    expect(out.max_tokens).toBe(64);
    expect(out.max_completion_tokens).toBeUndefined();
  });

  it("already covered: an explicit max_tokens wins when both fields are supplied", () => {
    const out = transform("anthropic", "claude-sonnet-4-5", claudeBody({ max_tokens: 32, max_completion_tokens: 64 }));
    expect(out.max_tokens).toBe(32);
    expect(out.max_completion_tokens).toBeUndefined();
  });

  it("control: a non-Claude target still renames max_tokens for reasoning families", () => {
    const out = transform("openai", "o3", { model: "o3", messages: [], max_tokens: 64 });
    expect(out.max_completion_tokens).toBe(64);
    expect(out.max_tokens).toBeUndefined();
  });
});

// Regression for the app/core boundary extraction: this file now drives the app
// binding (handleAppChatCore), which loads the app adapter
// (src/sse/services/tokenRefresh.js), which binds the core refresh export
// shape at import time. A whole-module mock of the core refresh module left
// those bindings undefined and the file failed during collection before a
// single assertion ran. The seam below must stay faithful: the real core
// export shape, the real app adapter identity, and only the provider-reaching
// retry wrapper stubbed.
describe("faithful core/app refresh boundary", () => {
  it("keeps the real core export shape, the real adapter identity and one stubbed entrypoint", async () => {
    const coreRefresh = await import("../../open-sse/services/tokenRefresh.js");
    const appRefresh = await import("../../src/sse/services/tokenRefresh.js");
    const requestLogger = await import("../../open-sse/utils/requestLogger.js");
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    try {
      // The app adapter re-exports the core buffer constant and binds the core
      // lead helper at import time, so the mocked seam must not sever those
      // bindings and the core values must be the real ones — not the undefined
      // placeholders a bare factory mock leaves behind.
      expect(coreRefresh.TOKEN_EXPIRY_BUFFER_MS).toBe(5 * 60 * 1000);
      expect(appRefresh.TOKEN_EXPIRY_BUFFER_MS).toBe(coreRefresh.TOKEN_EXPIRY_BUFFER_MS);
      expect(coreRefresh.getRefreshLeadMs("unknown-provider")).toBe(coreRefresh.TOKEN_EXPIRY_BUFFER_MS);
      expect(vi.isMockFunction(coreRefresh.TOKEN_EXPIRY_BUFFER_MS)).toBe(false);
      expect(vi.isMockFunction(coreRefresh.getRefreshLeadMs)).toBe(false);
      expect(vi.isMockFunction(coreRefresh.isUnrecoverableRefreshError)).toBe(false);

      // The adapter identity stays: the app module is not mocked, so its frozen
      // runtime contract and its real provider callbacks are the real ones.
      expect(Object.isFrozen(appRefresh.refreshRuntime)).toBe(true);
      expect(vi.isMockFunction(appRefresh.refreshRuntime.exchangeAntigravityRefresh)).toBe(false);
      expect(vi.isMockFunction(appRefresh.refreshAccessToken)).toBe(false);

      // Only the provider-reaching retry wrapper is stubbed, and the real URL
      // sanitizer the upstream-failure stage uses stays real.
      expect(vi.isMockFunction(coreRefresh.refreshWithRetry)).toBe(true);
      expect(vi.isMockFunction(requestLogger.maskSensitiveUrl)).toBe(false);

      // Nothing in this suite may reach the network.
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
