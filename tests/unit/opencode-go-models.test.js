import "../translator/registerAll.js";
import { describe, expect, it } from "vitest";
import { PROVIDER_MODELS, getModelSupportedFormats, getModelTargetFormat, getModelUpstreamId } from "../../open-sse/config/providerModels.js";
import { getCapabilitiesForModel } from "../../open-sse/providers/capabilities.js";
import { getPricingForModel } from "../../open-sse/providers/pricing.js";
import { PROVIDERS } from "../../open-sse/config/providers.js";
import { DefaultExecutor } from "../../open-sse/executors/default.js";
import { resolveTransport } from "../../open-sse/services/provider.js";
import { resolveRequestTransport } from "../../open-sse/handlers/chatCore.js";
import { translateRequest } from "../../open-sse/translator/index.js";
import { FORMATS } from "../../open-sse/translator/formats.js";

const API_KEY = { apiKey: "test-key" };
const OPENAI_URL = "https://opencode.ai/inference/go/openai/v1/chat/completions";
const CLAUDE_URL = "https://opencode.ai/inference/go/anthropic/v1/messages";
const RESPONSES_URL = "https://opencode.ai/inference/go/openai/v1/responses";

const CHAT_ONLY = ["glm-5.1", "kimi-k2.7-code", "kimi-k2.6", "mimo-v2.5", "mimo-v2.5-pro", "kimi-k3.1-pro"];
// Served from /messages only (upstream c8644368).
const CLAUDE_ONLY = "claude-haiku-5-5";
const MODEL_WITHOUT_FORMATS = "glm-5.2";
const RESPONSES_CAPABLE = ["deepseek-v4-pro", "deepseek-v4-flash"];
const CLAUDE_CAPABLE = ["minimax-m3", "minimax-m2.7", "minimax-m2.5", "qwen3.7-max", "qwen3.7-plus", "qwen3.6-plus"];
const MUSE_SPARK_CONTRIBUTORS = ["muse-spark-1.2-contributor", "muse-spark-1.3-contributor"];
const VISION_CAPABLE = "deepseek-v4-flash-vision-exp";
const OX_ALPHA = "ox-alpha-free";

describe("OpenCode Go model catalog", () => {
  it("matches documented model IDs", () => {
    const ids = (PROVIDER_MODELS["opencode-go"] || []).map((model) => model.id);

    expect(ids).toEqual([
      MODEL_WITHOUT_FORMATS,
      "glm-5.3",
      "glm-5.3-flash",
      ...CHAT_ONLY.slice(0, 3),
      ...RESPONSES_CAPABLE,
      VISION_CAPABLE,
      ...CHAT_ONLY.slice(3),
      ...MUSE_SPARK_CONTRIBUTORS,
      ...CLAUDE_CAPABLE,
      CLAUDE_ONLY,
      OX_ALPHA,
      "gemini-4-argon-contributor",
      "longcat-2.5-preview-free",
      "step-5-preview",
      "beam-free",
      // Catalog refresh (PR #2971): the 28 ids added to
      // open-sse/providers/registry/opencode-go.js, in registry order.
      "deepseek-flash",
      "glm-5",
      "kimi-k2.5",
      "kimi-k3",
      "deepseek-v4.1-flash",
      "longcat-2.0",
      "mimo-v2.6-flash",
      "mimo-v2.6-pro",
      "mimo-v2-pro",
      "mimo-v2-omni",
      "space-bunny-free",
      "qwen3.8-max",
      "qwen3.8-flash",
      "qwen3.5-plus",
      "hy4-preview",
      "hy3",
      "hy3-preview",
      "omen-alpha",
      "grok-4.7",
      "grok-4.6",
      "grok-4.5",
      "gpt-5.6-luna",
      "gpt-6-luna",
      "jev-1.14",
      "mimo-v2.6-flash-free",
      "minimax-m4",
      "gemini-4-argon",
      "space-bunny",
    ]);
  });
});

describe("OpenCode Go claude-haiku-5-5 and kimi-k3.1-pro", () => {
  it("pins claude-haiku-5-5 to the claude /messages transport", () => {
    expect(getModelSupportedFormats("opencode-go", CLAUDE_ONLY)).toEqual(["claude"]);
    expect(getModelTargetFormat("opencode-go", CLAUDE_ONLY)).toBe("claude");
  });

  it("states claude-haiku-5-5 limits", () => {
    const caps = getCapabilitiesForModel("opencode-go", CLAUDE_ONLY);
    expect(caps.contextWindow).toBe(1000000);
    expect(caps.maxOutput).toBe(128000);
    expect(caps.pdf).toBe(true);
  });

  it("prices kimi-k3.1-pro below the kimi-k3 row", () => {
    expect(getPricingForModel("opencode-go", "kimi-k3.1-pro")).toMatchObject({ input: 2, output: 10, cached: 0.2 });
  });
});

describe("OpenCode Go per-model supportedFormats", () => {
  it("declares OpenAI and Claude support for MiniMax and Qwen models", () => {
    for (const model of CLAUDE_CAPABLE) {
      expect(getModelSupportedFormats("opencode-go", model)).toEqual(["openai", "claude"]);
    }
  });

  it("declares OpenAI-only support for DeepSeek, Kimi, and MiMo models", () => {
    for (const model of [...RESPONSES_CAPABLE, ...CHAT_ONLY]) {
      expect(getModelSupportedFormats("opencode-go", model)).toEqual(["openai"]);
    }
  });

  it("declares every OpenCode Go transport for DeepSeek V4 Flash Vision", () => {
    expect(getModelSupportedFormats("opencode-go", VISION_CAPABLE))
      .toEqual(["openai", "claude", "openai-responses"]);
  });

  it("declares Chat Completions only for Ox Alpha", () => {
    expect(getModelSupportedFormats("opencode-go", OX_ALPHA)).toEqual(["openai"]);
  });

  it("uses default OpenAI transport for known models without endpoint metadata", () => {
    expect(getModelSupportedFormats("opencode-go", MODEL_WITHOUT_FORMATS)).toBeNull();
  });

  it("resolves recognized thinking suffixes without rewriting opaque model IDs", () => {
    expect(getModelSupportedFormats("opencode-go", "deepseek-v4-flash(max)")).toEqual(["openai"]);
    expect(getModelSupportedFormats("opencode-go", "minimax-m3(max)")).toEqual(["openai", "claude"]);
    expect(getModelSupportedFormats("opencode-go", "minimax-m3(custom)")).toBeNull();
  });

  it("strips at most one recognized thinking suffix per lookup", () => {
    expect(getModelUpstreamId("opencode-go", "minimax-m3(max)(max)")).toBe("minimax-m3(max)");
  });

  it("resolves Muse Spark contributor thinking suffixes to their Responses rows", () => {
    for (const model of MUSE_SPARK_CONTRIBUTORS) {
      expect(getModelTargetFormat("opencode-go", `${model}(high)`)).toBe("openai-responses");
    }
  });
});

describe("CommandCode DeepSeek V4 Flash Vision aliases", () => {
  it("maps the short selectable ID to CommandCode's vendor-prefixed upstream ID", () => {
    expect(getModelUpstreamId("commandcode", "deepseek-v4-flash-vision-exp"))
      .toBe("deepseek/deepseek-v4-flash-vision-exp");
    expect(getModelUpstreamId("commandcode", "deepseek/deepseek-v4-flash-vision-exp"))
      .toBe("deepseek/deepseek-v4-flash-vision-exp");
  });
});

describe("OpenCode Go multi-endpoint transports", () => {
  it("declares OpenAI, Claude, and Responses transports", () => {
    const legacyFormats = PROVIDERS["opencode-go"].transports
      .filter((transport) => transport.format !== FORMATS.GEMINI)
      .map((transport) => transport.format);
    expect(legacyFormats).toEqual(["openai", "claude", "openai-responses"]);
  });

  it("adds Gemini to the exact existing transport inventory", () => {
    expect(PROVIDERS["opencode-go"].transports.map((transport) => transport.format))
      .toEqual(["openai", "claude", "openai-responses", "gemini"]);
  });

  it("resolves endpoints matching client format", () => {
    expect(resolveTransport("opencode-go", "openai")?.baseUrl).toBe(OPENAI_URL);
    expect(resolveTransport("opencode-go", "claude")?.baseUrl).toBe(CLAUDE_URL);
    expect(resolveTransport("opencode-go", "openai-responses")?.baseUrl).toBe(RESPONSES_URL);
  });

  it("uses Anthropic API-key authentication for Claude", () => {
    const transport = resolveTransport("opencode-go", "claude");
    expect(transport?.auth).toMatchObject({ header: "x-api-key", anthropicVersion: true });
  });
  it("resolves the Muse Spark contributor target endpoint", () => {
    for (const model of MUSE_SPARK_CONTRIBUTORS) {
      const { runtimeTransport, targetFormat } = resolveRequestTransport({
        provider: "opencode-go",
        alias: "opencode-go",
        model,
        sourceFormat: "openai",
        credentials: API_KEY,
      });
      expect(targetFormat).toBe("openai-responses");
      expect(runtimeTransport?.baseUrl).toBe(RESPONSES_URL);
    }
  });
});


describe("OpenCode Go per-model transport selection", () => {
  it("uses Claude messages endpoint for Claude-source MiniMax and Qwen requests", () => {
    for (const model of CLAUDE_CAPABLE) {
      const { runtimeTransport, targetFormat } = resolveRequestTransport({
        provider: "opencode-go",
        alias: "opencode-go",
        model,
        sourceFormat: "claude",
        credentials: API_KEY,
      });
      expect(runtimeTransport?.format).toBe("claude");
      expect(runtimeTransport?.baseUrl).toBe(CLAUDE_URL);
      expect(targetFormat).toBe("claude");
    }
  });

  it("sends translated Claude bodies through the Claude endpoint and auth", () => {
    const executor = new DefaultExecutor("opencode-go");

    for (const model of CLAUDE_CAPABLE) {
      const { runtimeTransport, targetFormat } = resolveRequestTransport({
        provider: "opencode-go",
        alias: "opencode-go",
        model,
        sourceFormat: "openai",
        credentials: API_KEY,
      });

      expect(targetFormat).toBe("claude");
      expect(runtimeTransport?.format).toBe("claude");
      expect(executor.buildUrl(model, true, 0, { ...API_KEY, runtimeTransport })).toBe(CLAUDE_URL);
      const headers = executor.buildHeaders({ ...API_KEY, runtimeTransport }, true);
      expect(headers).toMatchObject({
        "x-api-key": "test-key",
        "anthropic-version": expect.any(String),
      });
      expect(headers).not.toHaveProperty("Authorization");
    }

    const translated = translateRequest(FORMATS.OPENAI, FORMATS.CLAUDE, "minimax-m3", {
      messages: [{ role: "user", content: [{ type: "image_url", image_url: { url: "data:image/png;base64,AA==" } }] }],
      tools: [{ type: "function", function: { name: "inspect", parameters: { type: "object" } } }],
    }, true, API_KEY, "opencode-go");
    expect(translated.messages[0].content[0]).toMatchObject({
      type: "image",
      source: { type: "base64", media_type: "image/png", data: "AA==" },
    });
    expect(translated.tools[0]).toMatchObject({ name: "inspect", input_schema: { type: "object" } });
  });

  it("routes a suffixed Claude-capable model to the Claude endpoint", () => {
    const { runtimeTransport, targetFormat } = resolveRequestTransport({
      provider: "opencode-go",
      alias: "opencode-go",
      model: "minimax-m3(max)",
      sourceFormat: "claude",
      credentials: API_KEY,
    });
    expect(runtimeTransport?.format).toBe("claude");
    expect(runtimeTransport?.baseUrl).toBe(CLAUDE_URL);
    expect(targetFormat).toBe("claude");
  });

  it("keeps a suffixed DeepSeek model on the OpenAI endpoint", () => {
    for (const sourceFormat of ["claude", "openai-responses"]) {
      const { runtimeTransport, targetFormat } = resolveRequestTransport({
        provider: "opencode-go",
        alias: "opencode-go",
        model: "deepseek-v4-flash(max)",
        sourceFormat,
        credentials: API_KEY,
      });
      expect(runtimeTransport?.format).toBe("openai");
      expect(runtimeTransport?.baseUrl).toBe(OPENAI_URL);
      expect(targetFormat).toBe("openai");
    }
  });

  it("falls back to OpenAI transport for chat-only models under Claude source", () => {
    for (const model of [MODEL_WITHOUT_FORMATS, ...CHAT_ONLY]) {
      const { runtimeTransport, targetFormat } = resolveRequestTransport({
        provider: "opencode-go",
        alias: "opencode-go",
        model,
        sourceFormat: "claude",
        credentials: API_KEY,
      });
      expect(runtimeTransport?.format).toBe("openai");
      expect(runtimeTransport?.baseUrl).toBe(OPENAI_URL);
      expect(targetFormat).toBe("openai");
    }
  });

  it("translates Responses-source DeepSeek requests to the default OpenAI endpoint", () => {
    for (const model of RESPONSES_CAPABLE) {
      const { runtimeTransport, targetFormat } = resolveRequestTransport({
        provider: "opencode-go",
        alias: "opencode-go",
        model,
        sourceFormat: "openai-responses",
        credentials: API_KEY,
      });
      expect(runtimeTransport?.format).toBe("openai");
      expect(runtimeTransport?.baseUrl).toBe(OPENAI_URL);
      expect(targetFormat).toBe("openai");
    }
  });

  it("uses required Claude transport for MiniMax and Qwen under Responses source", () => {
    for (const model of CLAUDE_CAPABLE) {
      const { runtimeTransport, targetFormat } = resolveRequestTransport({
        provider: "opencode-go",
        alias: "opencode-go",
        model,
        sourceFormat: "openai-responses",
        credentials: API_KEY,
      });
      expect(runtimeTransport?.format).toBe("claude");
      expect(runtimeTransport?.baseUrl).toBe(CLAUDE_URL);
      expect(targetFormat).toBe("claude");
    }
  });

  it("falls back to OpenAI transport for unknown model under Claude source", () => {
    const { runtimeTransport, targetFormat } = resolveRequestTransport({
      provider: "opencode-go",
      alias: "opencode-go",
      model: "mystery-future-model",
      sourceFormat: "claude",
      credentials: API_KEY,
    });
    expect(runtimeTransport?.format).toBe("openai");
    expect(runtimeTransport?.baseUrl).toBe(OPENAI_URL);
    expect(targetFormat).toBe("openai");
  });

  it("uses default endpoint and format without credentials", () => {
    const { runtimeTransport, targetFormat } = resolveRequestTransport({
      provider: "opencode-go",
      alias: "opencode-go",
      model: "minimax-m3",
      sourceFormat: "claude",
    });
    expect(runtimeTransport).toBeNull();
    expect(targetFormat).toBe("openai");
  });

  it("keeps shared executor URL and authentication behavior for each transport", () => {
    const executor = new DefaultExecutor("opencode-go");
    const openaiCredentials = { ...API_KEY, runtimeTransport: resolveTransport("opencode-go", "openai") };
    const claudeCredentials = { ...API_KEY, runtimeTransport: resolveTransport("opencode-go", "claude") };

    expect(executor.buildUrl("minimax-m3", true, 0, openaiCredentials)).toBe(OPENAI_URL);
    expect(executor.buildHeaders(openaiCredentials, true)).toMatchObject({ Authorization: "Bearer test-key" });
    expect(executor.buildUrl("minimax-m3", true, 0, claudeCredentials)).toBe(CLAUDE_URL);
    expect(executor.buildHeaders(claudeCredentials, true)).toMatchObject({
      "x-api-key": "test-key",
      "anthropic-version": expect.any(String),
    });
  });
});

describe("OpenCode Go target format preservation", () => {
  it("preserves targetFormat: claude for MiniMax and Qwen models", () => {
    for (const model of CLAUDE_CAPABLE) {
      expect(getModelTargetFormat("opencode-go", model)).toBe("claude");
    }
  });

  it("does not declare Responses for DeepSeek models in this port", () => {
    for (const model of RESPONSES_CAPABLE) {
      expect(getModelSupportedFormats("opencode-go", model)).toEqual(["openai"]);
    }
  });

  it("declares Responses targets for Muse Spark contributor models", () => {
    for (const model of MUSE_SPARK_CONTRIBUTORS) {
      expect(getModelTargetFormat("opencode-go", model)).toBe("openai-responses");
      // Upstream #3819/#3820: responses-only entries so chatCore translates
      // instead of matching a sourceFormat transport (never /messages).
      expect(getModelSupportedFormats("opencode-go", model)).toEqual(["openai-responses"]);
    }
  });
});
