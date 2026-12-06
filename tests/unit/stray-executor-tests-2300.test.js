import { describe, expect, it } from "vitest";
import { DefaultExecutor, injectPromptCacheKey, normalizePromptCacheKey } from "../../open-sse/executors/default.js";

describe("DefaultExecutor openai store", () => {
  const request = () => ({ model: "model-a", messages: [{ role: "user", content: "hi" }] });

  it("emits store for opted-in Responses transport", () => {
    const output = new DefaultExecutor("openai").transformRequest("model-a", request(), true, {
      providerSpecificData: { openaiStoreEnabled: true },
      runtimeTransport: { format: "openai-responses" },
    });

    expect(output.store).toBe(true);
  });

  it("does not emit store for Chat transport", () => {
    const output = new DefaultExecutor("openai-compatible-responses-node").transformRequest("model-a", request(), true, {
      providerSpecificData: { openaiStoreEnabled: true },
      runtimeTransport: { format: "openai" },
    });

    expect(output.store).toBeUndefined();
  });

  it("does not emit store without explicit opt-in", () => {
    const output = new DefaultExecutor("openai-compatible-responses-node").transformRequest("model-a", request(), true, {
      runtimeTransport: { format: "openai-responses" },
    });

    expect(output.store).toBeUndefined();
  });

  it("does not emit store for Codex", () => {
    const output = new DefaultExecutor("codex").transformRequest("model-a", request(), true, {
      providerSpecificData: { openaiStoreEnabled: true },
      runtimeTransport: { format: "openai-responses" },
    });

    expect(output.store).toBeUndefined();
  });
});

describe("DefaultExecutor prompt_cache_key", () => {
  const PROVIDER = "openai-compatible-responses-custom";

  describe("injectPromptCacheKey", () => {
    it("no-op when flag is absent", () => {
      const body = { model: "model-a", messages: [] };
      injectPromptCacheKey(PROVIDER, body, { connectionId: "conn-1" });
      expect(body.prompt_cache_key).toBeUndefined();
    });

    it("no-op when flag is false", () => {
      const body = { model: "model-a", messages: [] };
      injectPromptCacheKey(PROVIDER, body, {
        connectionId: "conn-1",
        providerSpecificData: { enablePromptCacheKey: false },
      });
      expect(body.prompt_cache_key).toBeUndefined();
    });

    it("injects a provider-safe hash from _clientSessionId when flag enabled", () => {
      const body = { model: "model-a", messages: [] };
      injectPromptCacheKey(PROVIDER, body, {
        _clientSessionId: "claude:abc-123",
        providerSpecificData: { enablePromptCacheKey: true },
      });
      expect(body.prompt_cache_key).toBe(normalizePromptCacheKey(PROVIDER, "claude:abc-123", { model: "model-a" }));
      expect(body.prompt_cache_key).toMatch(/^cc_[a-f0-9]{32}$/);
    });

    it("does not overwrite an existing prompt_cache_key", () => {
      const body = { model: "model-a", messages: [], prompt_cache_key: "explicit-key" };
      injectPromptCacheKey(PROVIDER, body, {
        _clientSessionId: "claude:abc-123",
        providerSpecificData: { enablePromptCacheKey: true },
      });
      expect(body.prompt_cache_key).toBe("explicit-key");
    });

    it("falls back to resolveSessionId (connectionId) when no captured session", () => {
      const body = { model: "model-a", messages: [] };
      injectPromptCacheKey(PROVIDER, body, {
        connectionId: "conn-xyz",
        providerSpecificData: { enablePromptCacheKey: true },
      });
      // The raw id is intentionally hidden; assert only the provider-safe key shape.
      expect(body.prompt_cache_key).toMatch(/^cc_[a-f0-9]{32}$/);
    });

    it("stable across two calls with the same connection (cache stability)", () => {
      const creds = {
        connectionId: "conn-stable",
        providerSpecificData: { enablePromptCacheKey: true },
      };
      const a = { model: "model-a", messages: [] };
      const b = { model: "model-a", messages: [] };
      injectPromptCacheKey(PROVIDER, a, creds);
      injectPromptCacheKey(PROVIDER, b, creds);
      expect(a.prompt_cache_key).toBe(b.prompt_cache_key);
    });

    it("prefers client session id over connection fallback", () => {
      const body = { model: "model-a", messages: [] };
      injectPromptCacheKey(PROVIDER, body, {
        _clientSessionId: "claude:session-1",
        connectionId: "conn-zzz",
        providerSpecificData: { enablePromptCacheKey: true },
      });
      expect(body.prompt_cache_key).toBe(
        normalizePromptCacheKey(PROVIDER, "claude:session-1", { connectionId: "conn-zzz", model: "model-a" }),
      );
    });

    it("guards non-object body", () => {
      const creds = { providerSpecificData: { enablePromptCacheKey: true } };
      expect(() => injectPromptCacheKey(PROVIDER, null, creds)).not.toThrow();
      expect(() => injectPromptCacheKey(PROVIDER, undefined, creds)).not.toThrow();
    });
  });

  describe("transformRequest", () => {
    it("injects provider-safe prompt_cache_key for opted-in provider", () => {
      const ex = new DefaultExecutor(PROVIDER);
      const body = { model: "model-a", messages: [{ role: "user", content: "hi" }] };
      // The wire guard strips prompt_cache_key unless the transport declares
      // quirks.preservePromptCacheKey (#3733), so the opted-in path needs that quirk.
      const out = ex.transformRequest("model-a", body, true, {
        _clientSessionId: "claude:conv-9",
        providerSpecificData: { enablePromptCacheKey: true },
        runtimeTransport: { format: "openai", quirks: { preservePromptCacheKey: true } },
      });
      expect(out.prompt_cache_key).toBe(normalizePromptCacheKey(PROVIDER, "claude:conv-9", { model: "model-a" }));
    });

    it("strips the injected key on a transport without preservePromptCacheKey", () => {
      const ex = new DefaultExecutor(PROVIDER);
      const body = { model: "model-a", messages: [{ role: "user", content: "hi" }] };
      const out = ex.transformRequest("model-a", body, true, {
        _clientSessionId: "claude:conv-9",
        providerSpecificData: { enablePromptCacheKey: true },
      });
      expect(out.prompt_cache_key).toBeUndefined();
    });

    it("does NOT inject when flag missing", () => {
      const ex = new DefaultExecutor(PROVIDER);
      const body = { model: "model-a", messages: [{ role: "user", content: "hi" }] };
      const out = ex.transformRequest("model-a", body, true, {
        _clientSessionId: "claude:conv-9",
      });
      expect(out.prompt_cache_key).toBeUndefined();
    });
  });

  describe("buildUrl apiType override", () => {
    it("uses /responses when providerSpecificData.apiType overrides chat id", () => {
      const ex = new DefaultExecutor("openai-compatible-chat-legacy");
      const url = ex.buildUrl("model-a", true, 0, {
        providerSpecificData: {
          baseUrl: "https://api.example.test/v1",
          apiType: "responses",
        },
      });
      expect(url).toBe("https://api.example.test/v1/responses");
    });

    it("uses /chat/completions when providerSpecificData.apiType=chat", () => {
      const ex = new DefaultExecutor("openai-compatible-responses-node");
      const url = ex.buildUrl("model-a", true, 0, {
        providerSpecificData: {
          baseUrl: "https://api.example.test/v1/",
          apiType: "chat",
        },
      });
      expect(url).toBe("https://api.example.test/v1/chat/completions");
    });
  });
});
