import { describe, expect, it } from "vitest";
import { normalizeModel, normalizeProviderModels } from "@/lib/modelsDev/index.js";

describe("models.dev normalizeModel", () => {
  it("maps a full entry to caps + pricing", () => {
    const normalized = normalizeModel({
      id: "claude-sonnet-4-5",
      name: "Claude Sonnet 4.5",
      family: "claude-sonnet",
      release_date: "2025-09-29",
      last_updated: "2025-10-01",
      modalities: { input: ["text", "image", "pdf"], output: ["text"] },
      reasoning: true,
      tool_call: true,
      limit: { context: 200000, output: 64000 },
      cost: { input: 3, output: 15, cache_read: 0.3, cache_write: 3.75 },
    });

    expect(normalized).toEqual({
      id: "claude-sonnet-4-5",
      name: "Claude Sonnet 4.5",
      family: "claude-sonnet",
      releaseDate: "2025-09-29",
      lastUpdated: "2025-10-01",
      caps: {
        vision: true,
        pdf: true,
        audioInput: false,
        videoInput: false,
        imageOutput: false,
        audioOutput: false,
        reasoning: true,
        tools: true,
        contextWindow: 200000,
        maxOutput: 64000,
      },
      pricing: { input: 3, output: 15, cached: 0.3, cache_creation: 3.75 },
    });
  });

  it("maps output modalities to imageOutput/audioOutput", () => {
    const normalized = normalizeModel({
      id: "image-gen",
      modalities: { input: ["text"], output: ["text", "image", "audio"] },
    });
    expect(normalized.caps.imageOutput).toBe(true);
    expect(normalized.caps.audioOutput).toBe(true);
    expect(normalized.caps.vision).toBe(false);
  });

  it("only sets tools when tool_call is explicitly present", () => {
    expect(normalizeModel({ id: "a" }).caps).not.toHaveProperty("tools");
    expect(normalizeModel({ id: "b", tool_call: false }).caps.tools).toBe(false);
    expect(normalizeModel({ id: "c", tool_call: true }).caps.tools).toBe(true);
  });

  it("omits contextWindow/maxOutput when limits are missing", () => {
    const normalized = normalizeModel({ id: "a" });
    expect(normalized.caps).not.toHaveProperty("contextWindow");
    expect(normalized.caps).not.toHaveProperty("maxOutput");
  });

  it("returns null pricing when cost is missing or empty", () => {
    expect(normalizeModel({ id: "a" }).pricing).toBeNull();
    expect(normalizeModel({ id: "a", cost: {} }).pricing).toBeNull();
  });

  it("keeps partial cost fields only", () => {
    const normalized = normalizeModel({ id: "a", cost: { input: 1.25 } });
    expect(normalized.pricing).toEqual({ input: 1.25 });
  });

  it("returns null for invalid entries", () => {
    expect(normalizeModel(null)).toBeNull();
    expect(normalizeModel({})).toBeNull();
    expect(normalizeModel("model")).toBeNull();
  });

  it("falls back to id for missing optional strings", () => {
    const normalized = normalizeModel({ id: "a" });
    expect(normalized.name).toBe("a");
    expect(normalized.family).toBeNull();
    expect(normalized.releaseDate).toBeNull();
    expect(normalized.lastUpdated).toBeNull();
  });
});

import { resolveModelsDevProviderId } from "@/lib/modelsDev/providerMap.js";

describe("resolveModelsDevProviderId", () => {
  it("maps known 9router ids via the candidates table", () => {
    expect(resolveModelsDevProviderId("claude", ["anthropic", "openai"])).toBe("anthropic");
    expect(resolveModelsDevProviderId("gemini", ["google"])).toBe("google");
    expect(resolveModelsDevProviderId("kimi", ["moonshotai"])).toBe("moonshotai");
  });

  it("picks the first candidate that exists in the catalog", () => {
    expect(resolveModelsDevProviderId("vertex", ["google"])).toBe("google");
    expect(resolveModelsDevProviderId("vertex", ["google-vertex", "google"])).toBe("google-vertex");
    expect(resolveModelsDevProviderId("siliconflow", ["siliconflow-cn"])).toBe("siliconflow-cn");
  });

  it("falls back to an exact id match", () => {
    expect(resolveModelsDevProviderId("deepseek", ["deepseek"])).toBe("deepseek");
  });

  it("falls back to a normalized id match (dashes/case stripped)", () => {
    expect(resolveModelsDevProviderId("some-provider", ["someprovider"])).toBe("someprovider");
    expect(resolveModelsDevProviderId("SomeProvider", ["someprovider"])).toBe("someprovider");
  });

  it("returns null when nothing maps", () => {
    expect(resolveModelsDevProviderId("unknown-xyz", ["openai"])).toBeNull();
    expect(resolveModelsDevProviderId("unknown-xyz", [])).toBeNull();
    expect(resolveModelsDevProviderId(null, ["openai"])).toBeNull();
    expect(resolveModelsDevProviderId("", ["openai"])).toBeNull();
  });

  it("accepts a Set of catalog ids", () => {
    expect(resolveModelsDevProviderId("claude", new Set(["anthropic"]))).toBe("anthropic");
    expect(resolveModelsDevProviderId("claude", new Set(["openai"]))).toBeNull();
  });
});

describe("frozen #4960 catalog boundary", () => {
  // Synthetic fixture prices only; none of these values are verified live prices.
  const mixed = {
    anthropic: { name: "Anthropic", models: {
      "catalog-key": { id: "Manual/Exact-ID", name: "Manual identity", tool_call: false,
        modalities: { input: ["text", "image", "pdf", "audio", "video"], output: ["image", "audio"] },
        limit: { context: 200000, output: 64000 },
        cost: { input: 3, output: 15, cache_read: 0.3, cache_write: 3.75 } },
      "key-only": { tool_call: true, cost: { input: 0 } },
      bad: null,
      array: [],
      invalid: { id: "bad|id" },
    } },
    google: { models: { "Gemini/Manual": { reasoning: true, limit: { context: 1048576, output: 8192 } } } },
    "manual-provider": { models: { "Private.Model": {} } },
    broken: [],
  };

  it("normalizes mixed providers, preserves explicit identities and leaves input untouched", () => {
    const before = structuredClone(mixed);
    expect(normalizeProviderModels(mixed, ["unknown", "claude"])).toEqual({
      modelsDevId: "anthropic", providerName: "Anthropic", models: {
        "Manual/Exact-ID": {
          id: "Manual/Exact-ID", name: "Manual identity", family: null, releaseDate: null, lastUpdated: null,
          caps: { vision: true, pdf: true, audioInput: true, videoInput: true,
            imageOutput: true, audioOutput: true, reasoning: false, tools: false,
            contextWindow: 200000, maxOutput: 64000 },
          pricing: { input: 3, output: 15, cached: 0.3, cache_creation: 3.75 },
        },
        "key-only": { id: "key-only", name: "key-only", family: null, releaseDate: null, lastUpdated: null,
          caps: { vision: false, pdf: false, audioInput: false, videoInput: false,
            imageOutput: false, audioOutput: false, reasoning: false, tools: true }, pricing: { input: 0 } },
      },
    });
    expect(normalizeProviderModels(mixed, "gemini").models["Gemini/Manual"]).toEqual({
      id: "Gemini/Manual", name: "Gemini/Manual", family: null, releaseDate: null, lastUpdated: null,
      caps: { vision: false, pdf: false, audioInput: false, videoInput: false,
        imageOutput: false, audioOutput: false, reasoning: true, contextWindow: 1048576, maxOutput: 8192 },
      pricing: null,
    });
    expect(mixed).toEqual(before);
  });

  it("preserves exact and normalized manual providers without guessing unrelated providers", () => {
    expect(normalizeProviderModels(mixed, "ManualProvider").modelsDevId).toBe("manual-provider");
    expect(normalizeProviderModels(mixed, "manual-provider").models["Private.Model"].id).toBe("Private.Model");
    expect(normalizeProviderModels(mixed, "unknown")).toEqual({ modelsDevId: null, providerName: null, models: null });
    expect(normalizeProviderModels(mixed, "broken").models).toBeNull();
    expect(normalizeProviderModels({ openai: {} }, "openai")).toEqual({ modelsDevId: "openai", providerName: "openai", models: {} });
  });

  it.each([null, [], "catalog", 42])("rejects a malformed catalog %j", (value) => {
    expect(normalizeProviderModels(value, "openai")).toEqual({ modelsDevId: null, providerName: null, models: null });
  });

  it.each([0, -1, 1.5, "8192", NaN, Infinity, 16777217, Number.MAX_SAFE_INTEGER])(
    "omits invalid or unbounded limits %s without losing an independent valid limit", (value) => {
      expect(normalizeModel({ id: "bad-limit", limit: { context: value, output: 2048 } }).caps).toEqual({
        vision: false, pdf: false, audioInput: false, videoInput: false, imageOutput: false,
        audioOutput: false, reasoning: false, maxOutput: 2048,
      });
      expect(normalizeModel({ id: "bad-output", limit: { context: 32768, output: value } }).caps).toEqual({
        vision: false, pdf: false, audioInput: false, videoInput: false, imageOutput: false,
        audioOutput: false, reasoning: false, contextWindow: 32768,
      });
    });

  it("accepts the shared limit ceiling and never rescales pricing units", () => {
    expect(normalizeModel({ id: "ceiling", limit: { context: 16777216, output: 1 },
      cost: { input: 0.125, output: 1.25, cache_read: 0, cache_write: 2.5 } })).toMatchObject({
      caps: { contextWindow: 16777216, maxOutput: 1 },
      pricing: { input: 0.125, output: 1.25, cached: 0, cache_creation: 2.5 },
    });
  });

  it.each([-1, "3", NaN, Infinity, null, true])("rejects invalid prices %s", (value) => {
    expect(normalizeModel({ id: "cost", cost: { input: value, output: value,
      cache_read: value, cache_write: value } }).pricing).toBeNull();
    expect(normalizeModel({ id: "partial", cost: { input: value, output: 2 } }).pricing).toEqual({ output: 2 });
  });

  it("rejects schema-shaped impostors and keeps unknown tools separate from false", () => {
    const array = [];
    array.id = "not-a-record";
    for (const value of [array, { id: " " }, { id: "a|b" }, { id: "x".repeat(513) }, { id: 4 }]) {
      expect(normalizeModel(value)).toBeNull();
    }
    expect(normalizeModel({ id: "schema", name: {}, family: [], release_date: 1,
      last_updated: true, limit: [], cost: [], modalities: { input: "image", output: {} },
      tool_call: "false", tools: true, contextWindow: 5000 })).toEqual({
      id: "schema", name: "schema", family: null, releaseDate: null, lastUpdated: null,
      caps: { vision: false, pdf: false, audioInput: false, videoInput: false,
        imageOutput: false, audioOutput: false, reasoning: false }, pricing: null,
    });
    expect(normalizeModel({ id: "explicit", tool_call: false }).caps.tools).toBe(false);
  });

  it("uses shared modality normalization and ignores unsupported labels", () => {
    expect(normalizeModel({ id: "modalities", modalities: {
      input: [" IMAGE ", "Audio", null, 2, "unknown"], output: [" AUDIO ", "Image"],
    } }).caps).toEqual({ vision: true, pdf: false, audioInput: true, videoInput: false,
      imageOutput: true, audioOutput: true, reasoning: false });
  });

  it.each([
    ["codex", ["openai-codex", "openai"], "openai"],
    ["kimi-coding", ["kimi-for-coding", "moonshotai"], "kimi-for-coding"],
    ["kimi-coding-apikey", ["kimi-for-coding"], "kimi-for-coding"],
    ["alicode", ["alibaba", "alibaba-coding-plan"], "alibaba-coding-plan"],
    ["vertex-partner", ["google", "google-vertex-anthropic"], "google-vertex-anthropic"],
    ["minimax-cn", ["minimax"], "minimax"],
    ["ollama", ["ollama-cloud"], "ollama-cloud"],
    ["github", ["github-copilot"], "github-copilot"],
    ["constructor", ["openai"], null],
    ["__proto__", ["openai"], null],
    [42, ["openai"], null],
    ["---", ["???"], null],
  ])("resolves bounded alias %s", (key, ids, expected) => {
    expect(resolveModelsDevProviderId(key, ids)).toBe(expected);
  });

  it("handles catalog-controlled property names as data", () => {
    const result = normalizeProviderModels(JSON.parse('{"openai":{"models":{"__proto__":{"tool_call":false}}}}'), "openai");
    expect(Object.keys(result.models)).toEqual(["__proto__"]);
    expect(Object.getPrototypeOf(result.models)).toBe(Object.prototype);
    expect(result.models.__proto__.caps.tools).toBe(false);
  });
});
