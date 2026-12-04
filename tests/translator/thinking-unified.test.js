// Unit tests for unified thinking normalization (thinkingUnified.js).
// Covers extract, suffix parse, and per-provider apply per MATRIX (.docs/thinking/plan.md).
import { beforeEach, describe, it, expect, vi } from "vitest";
import { DefaultExecutor } from "../../open-sse/executors/default.js";
import "./registerAll.js";
import {
  parseSuffix,
  extractThinking,
  applyThinking,
  stripThinkingSuffix,
} from "../../open-sse/translator/concerns/thinkingUnified.js";
import { extractReasoningText } from "../../open-sse/translator/concerns/reasoning.js";
import { FORMATS } from "../../open-sse/translator/formats.js";
import { translateRequest } from "../../open-sse/translator/index.js";
import { PROVIDERS } from "../../open-sse/providers/index.js";

const fetchMock = vi.fn();
vi.mock("../../open-sse/utils/proxyFetch.js", () => ({
  proxyAwareFetch: (...args) => fetchMock(...args),
}));

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockResolvedValue(new Response(null, {
    status: 200,
    headers: { "Content-Type": "text/event-stream" },
  }));
});

const apply = (targetFormat, model, body, provider) => {
  const b = JSON.parse(JSON.stringify(body));
  applyThinking(targetFormat, model, b, provider);
  return b;
};

describe("parseSuffix", () => {
  it("parses level suffix", () => {
    expect(parseSuffix("gpt-5(high)")).toEqual({ cleanModel: "gpt-5", override: { mode: "level", level: "high" } });
  });
  it("parses numeric budget suffix", () => {
    expect(parseSuffix("model(8192)")).toEqual({ cleanModel: "model", override: { mode: "budget", budget: 8192 } });
    expect(parseSuffix("model(0)")).toEqual({ cleanModel: "model", override: { mode: "none" } });
  });
  it("parses auto / none", () => {
    expect(parseSuffix("m(auto)").override).toEqual({ mode: "auto" });
    expect(parseSuffix("m(none)").override).toEqual({ mode: "none" });
  });
  it("maps the UI's binary thinking choice to automatic thinking", () => {
    expect(parseSuffix("glm-5(thinking)")).toEqual({
      cleanModel: "glm-5",
      override: { mode: "auto" },
    });
  });
  it("keeps unknown parentheses as an opaque model ID", () => {
    expect(parseSuffix("gpt-5.5(custom)")).toEqual({
      cleanModel: "gpt-5.5(custom)",
      override: null,
    });
  });
  it("no suffix → passthrough", () => {
    expect(parseSuffix("claude-opus-4.7")).toEqual({ cleanModel: "claude-opus-4.7", override: null });
  });
});

describe("extractThinking", () => {
  it("claude enabled+budget", () => {
    expect(extractThinking({ thinking: { type: "enabled", budget_tokens: 4096 } })).toEqual({ mode: "budget", budget: 4096 });
  });
  it("claude disabled", () => {
    expect(extractThinking({ thinking: { type: "disabled" } })).toEqual({ mode: "none" });
  });
  it("openai reasoning_effort", () => {
    expect(extractThinking({ reasoning_effort: "high" })).toEqual({ mode: "level", level: "high" });
  });
  it("responses reasoning.effort none", () => {
    expect(extractThinking({ reasoning: { effort: "none" } })).toEqual({ mode: "none" });
  });
  it("explicit reasoning effort wins over a generic enabled thinking block", () => {
    expect(extractThinking({
      thinking: { type: "enabled" },
      reasoning: { effort: "medium" },
    })).toEqual({ mode: "level", level: "medium" });
  });
  it("explicit Claude budget beats an injected reasoning effort", () => {
    const out = apply("gemini-cli", "gemini-2.5-pro", {
      request: { generationConfig: { maxOutputTokens: 1024 } },
      thinking: { type: "enabled", budget_tokens: 32000 },
      reasoning_effort: "low",
    }, "gemini-cli");
    expect(out.request.generationConfig.thinkingConfig).toEqual({ thinkingBudget: 24576, includeThoughts: true });
    expect(out.request.generationConfig.maxOutputTokens).toBe(32768);
  });
  it("explicit Claude disable beats an injected reasoning effort", () => {
    const out = apply("claude", "claude-opus-4.8", {
      thinking: { type: "disabled" },
      reasoning_effort: "low",
    }, "claude");
    expect(out.thinking).toEqual({ type: "disabled" });
    expect(out.output_config).toBeUndefined();
  });
  it("gemini thinkingBudget 0 → none", () => {
    expect(extractThinking({ thinkingConfig: { thinkingBudget: 0 } })).toEqual({ mode: "none" });
  });
  it("qwen enable_thinking false", () => {
    expect(extractThinking({ enable_thinking: false })).toEqual({ mode: "none" });
  });
  it("no intent → null", () => {
    expect(extractThinking({ messages: [] })).toBeNull();
  });
});

describe("applyThinking per provider format", () => {
  it("claude 4.6+ → adaptive output_config (no budget_tokens) + summarized display", () => {
    const out = apply("claude", "claude-opus-4.7", { reasoning_effort: "high" }, "claude");
    expect(out.output_config).toEqual({ effort: "high" });
    // Opus 4.7/4.8 default thinking.display to "omitted"; we explicitly request
    // summarized so reasoning summary flows back to clients.
    expect(out.thinking).toEqual({ type: "adaptive", display: "summarized" });
  });
  it("claude adaptive none → disabled WITHOUT display (Anthropic rejects display on disabled)", () => {
    const out = apply("claude", "claude-opus-4.8", { reasoning_effort: "none" }, "claude");
    expect(out.thinking).toEqual({ type: "disabled" });
    expect(out.output_config).toBeUndefined();
  });
  // Ported from upstream decolua/9router#3792: adaptive `thinking` (auto effort) must
  // never leak the literal "auto" upstream — Anthropic rejects it with HTTP 400.
  it("claude adaptive thinking maps auto effort to a supported level", () => {
    const out = apply("claude", "claude-opus-4.7", { thinking: { type: "adaptive" } }, "claude");
    expect(out.output_config).toEqual({ effort: "high" });
    expect(out.thinking).toEqual({ type: "adaptive", display: "summarized" });
  });
  it("permanently adaptive Claude (Fable 5.1) maps auto effort to high", () => {
    const out = apply("claude", "claude-fable-5-1", { thinking: { type: "adaptive" } }, "claude");
    expect(out.output_config).toEqual({ effort: "high" });
    // DurinDoor always sends the explicit adaptive switch (harmless on Fable 5.1).
    expect(out.thinking).toEqual({ type: "adaptive", display: "summarized" });
  });
  // Ported from upstream decolua/9router (fix(translator): preserve thinking
  // display across translations): a client that explicitly asks for a display
  // mode (e.g. "omitted" to suppress the reasoning summary) must win over the
  // "summarized" default.
  it("claude adaptive keeps an explicit client display request over the default", () => {
    const out = apply("claude", "claude-opus-4.8", { thinking: { type: "adaptive", display: "omitted" } }, "claude");
    expect(out.thinking).toEqual({ type: "adaptive", display: "omitted" });
  });
  it("claude budget thinking keeps an explicit client display request", () => {
    const out = apply("claude", "claude-sonnet-4-5-20250929", { thinking: { type: "enabled", budget_tokens: 4096, display: "omitted" } }, "claude");
    expect(out.thinking.display).toBe("omitted");
  });
  it("claude budget thinking omits display when the client did not request one", () => {
    const out = apply("claude", "claude-sonnet-4-5-20250929", { thinking: { type: "enabled", budget_tokens: 4096 } }, "claude");
    expect(out.thinking.display).toBeUndefined();
  });
  it("claude opus-4.8 adaptive → summarized display", () => {
    const out = apply("claude", "claude-opus-4.8", { reasoning_effort: "high" }, "claude");
    expect(out.output_config).toEqual({ effort: "high" });
    expect(out.thinking).toEqual({ type: "adaptive", display: "summarized" });
  });
  it("claude adaptive maps auto/minimal/xhigh into its accepted effort enum", () => {
    for (const [requested, expected] of [
      ["auto", "high"],
      ["minimal", "low"],
      ["xhigh", "xhigh"],
    ]) {
      const out = apply("claude", "claude-opus-4.8", { reasoning_effort: requested }, "claude");
      expect(out.output_config.effort, requested).toBe(expected);
    }
  });

  it("keeps M3.1 always-on OpenAI reasoning valid", () => {
    const caps = {
      reasoning: true,
      thinkingFormat: "openai",
      thinkingCanDisable: false,
      thinkingEfforts: ["low", "medium", "high", "xhigh", "max"],
      thinkingType: "adaptive",
    };
    const out = structuredClone({ reasoning_effort: "max" });
    applyThinking("openai", "MiniMax-M3.1-Flash-Preview", out, "minimax", undefined, caps);
    expect(out.reasoning_effort).toBe("max");
    expect(out.thinking).toEqual({ type: "adaptive" });

    const disabled = structuredClone({ reasoning_effort: "none" });
    applyThinking("openai", "MiniMax-M3.1-Flash-Preview", disabled, "minimax", undefined, caps);
    expect(disabled.reasoning_effort).toBe("low");
    expect(disabled.reasoning_effort).not.toBe("none");
    expect(disabled.thinking).toEqual({ type: "adaptive" });
  });

  it("preserves Sonnet 5.5 between_tools at supported effort", () => {
    const caps = {
      reasoning: true,
      thinkingFormat: "claude-adaptive",
      thinkingCanDisable: false,
      thinkingModes: ["adaptive", "between_tools"],
    };
    const out = structuredClone({ thinking: { type: "between_tools" }, output_config: { effort: "high" } });
    applyThinking("claude", "claude-sonnet-5-5", out, "anthropic", undefined, caps);
    expect(out.thinking).toEqual({ type: "between_tools" });
    expect(out.output_config).toEqual({ effort: "high" });
  });

  it("falls back from Sonnet 5.5 between_tools at xhigh", () => {
    const caps = {
      reasoning: true,
      thinkingFormat: "claude-adaptive",
      thinkingCanDisable: false,
      thinkingModes: ["adaptive", "between_tools"],
    };
    const out = structuredClone({ thinking: { type: "between_tools" }, output_config: { effort: "xhigh" } });
    applyThinking("claude", "claude-sonnet-5-5", out, "anthropic", undefined, caps);
    expect(out.thinking).toEqual({ type: "adaptive", display: "summarized" });
    expect(out.output_config).toEqual({ effort: "xhigh" });
  });
  it("claude haiku → enabled+budget", () => {
    const out = apply("claude", "claude-haiku-4.5", { reasoning_effort: "high" }, "claude");
    expect(out.thinking).toEqual({ type: "enabled", budget_tokens: 24576 });
  });
  it("gemini-3 → thinkingLevel", () => {
    const out = apply("gemini", "gemini-3-pro", { reasoning_effort: "medium" }, "gemini");
    expect(out.generationConfig.thinkingConfig.thinkingLevel).toBe("medium");
  });
  it("gemini-3 clamps unsupported max/xhigh thinking levels to high", () => {
    const outMax = apply("gemini", "gemini-3-pro", { reasoning_effort: "max" }, "gemini");
    const outXhigh = apply("gemini", "gemini-3-pro", { reasoning_effort: "xhigh" }, "gemini");
    expect(outMax.generationConfig.thinkingConfig.thinkingLevel).toBe("high");
    expect(outXhigh.generationConfig.thinkingConfig.thinkingLevel).toBe("high");
  });
  it("gemini-3 maps auto thinking level to high instead of sending unsupported auto", () => {
    const out = apply("gemini", "gemini-3-pro", { reasoning_effort: "auto" }, "gemini");
    expect(out.generationConfig.thinkingConfig.thinkingLevel).toBe("high");
  });
  it("gemini-3 high thinking raises too-small maxOutputTokens", () => {
    const out = apply("gemini-cli", "gemini-3.1-pro-preview", {
      request: { generationConfig: { maxOutputTokens: 128 } },
      reasoning_effort: "high",
    }, "gemini-cli");
    expect(out.request.generationConfig.thinkingConfig).toEqual({ thinkingLevel: "high", includeThoughts: true });
    expect(out.request.generationConfig.maxOutputTokens).toBe(65535);
  });
  it("gemini-2.5 → thinkingBudget", () => {
    const out = apply("gemini", "gemini-2.5-flash", { reasoning_effort: "high" }, "gemini");
    expect(out.generationConfig.thinkingConfig.thinkingBudget).toBe(24576);
    expect(out.generationConfig.thinkingConfig.thinkingLevel).toBeUndefined();
  });
  it("gemini-2.5 budget thinking keeps enough room for answer tokens", () => {
    const out = apply("gemini-cli", "gemini-2.5-pro", {
      request: { generationConfig: { maxOutputTokens: 1024 } },
      reasoning_effort: "high",
    }, "gemini-cli");
    expect(out.request.generationConfig.thinkingConfig).toEqual({ thinkingBudget: 24576, includeThoughts: true });
    expect(out.request.generationConfig.maxOutputTokens).toBe(32768);
  });
  it("GLM off → enable_thinking:false (not thinking.disabled)", () => {
    const out = apply("openai", "glm-4.6", { reasoning_effort: "none" }, "glm");
    expect(out.enable_thinking).toBe(false);
    expect(out.thinking).toBeUndefined();
  });
  it("Z.ai GLM preserves high reasoning_effort when thinking is enabled", () => {
    const out = apply("openai", "glm-5.2", { reasoning_effort: "high" }, "glm");
    expect(out.thinking).toEqual({ type: "enabled" });
    expect(out.reasoning_effort).toBe("high");
  });
  it("Z.ai GLM China preserves reasoning_effort when thinking is enabled", () => {
    const out = apply("openai", "glm-5.2", { reasoning_effort: "max" }, "glm-cn");
    expect(out.thinking).toEqual({ type: "enabled" });
    expect(out.reasoning_effort).toBe("max");
  });
  it("Z.ai GLM maps max/xhigh reasoning_effort to max", () => {
    const outMax = apply("openai", "glm-5.2", { reasoning_effort: "max" }, "glm");
    const outXhigh = apply("openai", "glm-5.2", { reasoning_effort: "xhigh" }, "glm");
    expect(outMax.thinking).toEqual({ type: "enabled" });
    expect(outMax.reasoning_effort).toBe("max");
    expect(outXhigh.thinking).toEqual({ type: "enabled" });
    expect(outXhigh.reasoning_effort).toBe("max");
  });
  it("Z.ai preserves scalar effort and adds matching reasoning.effort", () => {
    const outLow = apply("openai", "glm-5.2", { reasoning_effort: "low" }, "glm");
    const outMedium = apply("openai", "glm-5.2", { reasoning_effort: "medium" }, "glm");
    expect(outLow).toMatchObject({
      thinking: { type: "enabled" },
      reasoning_effort: "high",
      reasoning: { effort: "low" },
    });
    expect(outMedium).toMatchObject({
      thinking: { type: "enabled" },
      reasoning_effort: "high",
      reasoning: { effort: "medium" },
    });
  });
  it.each([
    ["low", "high", "low"],
    ["minimal", "high", "minimal"],
  ])("older Z.ai models retain %s scalar %s and object %s", (input, scalar, object) => {
    for (const model of ["glm-4.6", "glm-5.2", "glm-5.3-future"]) {
      const out = apply("openai", model, { reasoning_effort: input }, "glm-cn");
      expect(out.thinking).toEqual({ type: "enabled" });
      expect(out.reasoning_effort).toBe(scalar);
      expect(out.reasoning).toEqual({ effort: object });
    }
  });
  // Source-owner Decision38 primary thinking guide (2026-11-28), SHA256
  // a012b9845687fd3e72944b60cf2390149df588997db87a0e2cfc80ff1c6171a9:
  // exact GLM-5.3/Flash scalar low/minimal/none → low. The object effort
  // remains independent; older GLM models retain the high scalar floor.
  it.each([
    ["high", "high", "high"],
    ["max", "max", "high"],
    ["xhigh", "max", "high"],
    ["low", "low", "low"],
    ["medium", "high", "medium"],
    ["minimal", "low", "minimal"],
    ["none", "low", "minimal"],
  ])("Z.ai maps %s to scalar %s and object effort %s", (input, scalar, object) => {
    const out = apply("openai", "glm-5.3", { reasoning_effort: input }, "glm-cn");
    expect(out.thinking).toEqual({ type: "enabled" });
    expect(out.reasoning_effort).toBe(scalar);
    expect(out.reasoning).toEqual({ effort: object });
  });
  it.each([
    ["mistral", "zai-glm-5-2"],
    ["mistral", "glm-5.3"],
    ["mistral", "deepseek-v4-pro"],
    ["mistral", "minimax-m3"],
    ["baidu", "glm-5.2"],
    ["alicode", "qwen3.5-plus"],
  ])("OpenAI-compatible reseller %s hosting %s → reasoning_effort, never a vendor-native thinking field (regression: Mistral 422 extra_forbidden body.thinking)", (provider, model) => {
    const out = apply("openai", model, { reasoning_effort: "high" }, provider);
    expect(out.reasoning_effort).toBe("high");
    expect(out.thinking).toBeUndefined();
    expect(out.enable_thinking).toBeUndefined();
    expect(out.thinking_budget).toBeUndefined();
  });
  it("native Z.ai endpoint (glm-cn) keeps its native thinking shape on the openai wire", () => {
    const out = apply("openai", "glm-5.3", { reasoning_effort: "high" }, "glm-cn");
    expect(out.thinking).toEqual({ type: "enabled" });
    expect(out.reasoning_effort).toBe("high");
  });
  it.each([
    ["none", false],
    ["auto", true],
    ["low", "low"],
    ["medium", "medium"],
    ["high", "high"],
  ])("Ollama maps %s intent to think=%s", (input, expected) => {
    const out = apply(FORMATS.OLLAMA, "qwen3.5", { reasoning_effort: input }, "ollama");
    expect(out.think).toBe(expected);
    expect(out.reasoning_effort).toBeUndefined();
  });
  it("Ollama clamps unsupported GPT-OSS max thinking to high", () => {
    const out = apply(FORMATS.OLLAMA, "gpt-oss:120b", { reasoning_effort: "max" }, "ollama");
    expect(out.think).toBe("high");
  });
  it("Ollama local declares the Ollama thinking wire format", () => {
    expect(PROVIDERS["ollama-local"].thinkingFormat).toBe("ollama");
  });
  it("OpenAI to Ollama translation emits top-level think", () => {
    const out = translateRequest(
      FORMATS.OPENAI,
      FORMATS.OLLAMA,
      "qwen3.5",
      { messages: [{ role: "user", content: "hi" }], reasoning_effort: "high" },
      false,
      null,
      "ollama",
    );
    expect(out.think).toBe("high");
    expect(out.reasoning_effort).toBeUndefined();
  });
  it("Qwen on → enable_thinking + thinking_budget", () => {
    const out = apply("openai", "qwen3-max", { reasoning_effort: "medium" }, "qwen");
    expect(out.enable_thinking).toBe(true);
    expect(out.thinking_budget).toBe(8192);
  });
  it("QwQ cannot disable → clamp minimal", () => {
    const out = apply("openai", "qwq-32b", { reasoning_effort: "none" }, "qwen");
    expect(out.enable_thinking).toBe(true);
  });
  it("DeepSeek → enabled + reasoning_effort high (low→high)", () => {
    const out = apply("openai", "deepseek-v4-pro", { reasoning_effort: "low" }, "deepseek");
    expect(out.thinking).toEqual({ type: "enabled" });
    expect(out.reasoning_effort).toBe("high");
  });
  it("Kimi on → reasoning_effort", () => {
    const out = apply("openai", "kimi-for-coding", { reasoning_effort: "high" }, "kimi");
    expect(out.reasoning_effort).toBe("high");
  });
  it("Kimi auto → supported reasoning_effort", () => {
    const out = apply("openai", "kimi-for-coding", { reasoning_effort: "auto" }, "kimi");
    expect(out.reasoning_effort).toBe("high");
  });
  it("Kimi aliases fold to supported reasoning_effort", () => {
    const minimal = apply("openai", "kimi-for-coding", { reasoning_effort: "minimal" }, "kimi");
    const xhigh = apply("openai", "kimi-for-coding", { reasoning_effort: "xhigh" }, "kimi");
    expect(minimal.reasoning_effort).toBe("low");
    expect(xhigh.reasoning_effort).toBe("max");
  });
  it("Token Market nests its boolean thinking switch under extra_body", () => {
    const enabled = apply("openai", "gpt-5.6-sol", { reasoning_effort: "high" }, "tokenmarket");
    const disabled = apply("openai", "gpt-5.6-sol", { reasoning_effort: "none" }, "tokenmarket");
    expect(enabled.extra_body).toEqual({ enable_thinking: true });
    expect(enabled.reasoning_effort).toBeUndefined();
    expect(disabled.extra_body).toEqual({ enable_thinking: false });
  });
  it("Token Market preserves other extra_body routing controls", () => {
    const out = apply("openai", "gpt-5.6-sol", {
      reasoning_effort: "high",
      extra_body: { provider: { sort: ["latency"] } },
    }, "tokenmarket");
    expect(out.extra_body).toEqual({
      provider: { sort: ["latency"] },
      enable_thinking: true,
    });
  });
  // `isObject` accepts arrays and null, so a malformed extra_body must be
  // replaced rather than written through (an array would gain a stray property).
  it("Token Market replaces a malformed extra_body instead of writing through it", () => {
    const fromArray = apply("openai", "gpt-5.6-sol", { reasoning_effort: "high", extra_body: [] }, "tokenmarket");
    const fromNull = apply("openai", "gpt-5.6-sol", { reasoning_effort: "high", extra_body: null }, "tokenmarket");
    expect(Array.isArray(fromArray.extra_body)).toBe(false);
    expect(fromArray.extra_body).toEqual({ enable_thinking: true });
    expect(fromNull.extra_body).toEqual({ enable_thinking: true });
  });
  it("MiniMax M3 → adaptive", () => {
    const out = apply("claude", "MiniMax-M3", { reasoning_effort: "high" }, "minimax");
    expect(out.thinking).toEqual({ type: "adaptive" });
  });
  it("non-reasoning model → strips thinking", () => {
    const out = apply("openai", "gpt-4o", { reasoning_effort: "high" }, "openai");
    expect(out.reasoning_effort).toBeUndefined();
  });
  it("aggregator (siliconflow) GLM model → forced openai reasoning_effort", () => {
    const out = apply("openai", "zai-org/GLM-5", { reasoning_effort: "high" }, "siliconflow");
    expect(out.reasoning_effort).toBe("high");
    expect(out.enable_thinking).toBeUndefined();
  });
  it("DIT.ai marketplace router: claude-sonnet-4-6 → forced openai reasoning_effort, not Anthropic thinking", () => {
    expect(PROVIDERS.dit.thinkingFormat).toBe("openai");
    const out = apply("openai", "claude-sonnet-4-6", { reasoning_effort: "high" }, "dit");
    expect(out.reasoning_effort).toBe("high");
    expect(out.thinking).toBeUndefined();
    expect(out.output_config).toBeUndefined();
  });
  it("FreeAIAPIKey marketplace router: anthropic/claude model → forced openai reasoning_effort", () => {
    expect(PROVIDERS.freeaiapikey.thinkingFormat).toBe("openai");
    const out = apply("openai", "anthropic/claude-sonnet-4.6", { reasoning_effort: "high" }, "freeaiapikey");
    expect(out.reasoning_effort).toBe("high");
    expect(out.thinking).toBeUndefined();
  });
  it("Featherless QwQ → forced openai reasoning_effort, not Qwen enable_thinking", () => {
    expect(PROVIDERS["featherless-ai"].thinkingFormat).toBe("openai");
    const out = apply("openai", "featherless-ai/Qwerky-QwQ-32B", { reasoning_effort: "high" }, "featherless-ai");
    expect(out.reasoning_effort).toBe("high");
    expect(out.enable_thinking).toBeUndefined();
  });
  it("suffix overrides body", () => {
    const out = apply("openai", "gpt-5(low)", { reasoning_effort: "high" }, "openai");
    expect(out.reasoning_effort).toBe("low");
  });
  it("openai keeps xhigh for reasoning models", () => {
    const out = apply("openai", "gpt-5.3-codex", { reasoning_effort: "xhigh" }, "codex");
    expect(out.reasoning_effort).toBe("xhigh");
  });
});

describe("Responses reasoning effort wire shape", () => {
  it("nests effort only in the body dispatched to a Responses transport", async () => {
    const translated = translateRequest(
      FORMATS.OPENAI,
      FORMATS.OPENAI_RESPONSES,
      "gpt-5.6-sol",
      {
        messages: [{ role: "user", content: "hello" }],
        reasoning_effort: "high",
      },
      true,
      null,
      "openai",
    );
    expect(translated.reasoning_effort).toBe("high");

    await new DefaultExecutor("openai").execute({
      model: "gpt-5.6-sol",
      body: translated,
      stream: true,
      credentials: {
        apiKey: "sk-test",
        runtimeTransport: {
          format: FORMATS.OPENAI_RESPONSES,
          baseUrl: "https://api.openai.com/v1/responses",
        },
      },
    });

    const dispatched = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(dispatched.reasoning).toEqual({ effort: "high", summary: "auto" });
    expect(dispatched.reasoning_effort).toBeUndefined();
  });

  it("preserves an explicit Responses reasoning summary while nesting effort", async () => {
    await new DefaultExecutor("openai").execute({
      model: "gpt-5.6-sol",
      body: {
        input: [{ role: "user", content: "hello" }],
        reasoning: { summary: "detailed" },
        reasoning_effort: "high",
      },
      stream: true,
      credentials: {
        apiKey: "sk-test",
        runtimeTransport: {
          format: FORMATS.OPENAI_RESPONSES,
          baseUrl: "https://api.openai.com/v1/responses",
        },
      },
    });

    const dispatched = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(dispatched.reasoning).toEqual({ effort: "high", summary: "detailed" });
    expect(dispatched.reasoning_effort).toBeUndefined();
  });

  it("keeps ordinary Responses reasoning properties while normalizing effort", async () => {
    const translated = translateRequest(
      FORMATS.OPENAI,
      FORMATS.OPENAI_RESPONSES,
      "gpt-5.6-sol",
      {
        messages: [{ role: "user", content: "hello" }],
        reasoning: { summary: "detailed", mode: "concise" },
        reasoning_effort: "high",
      },
      true,
      null,
      "openai",
    );
    expect(translated.reasoning).toEqual({ summary: "detailed", mode: "concise" });

    await new DefaultExecutor("openai").execute({
      model: "gpt-5.6-sol", body: translated, stream: true,
      credentials: { apiKey: "sk-test", runtimeTransport: { format: FORMATS.OPENAI_RESPONSES, baseUrl: "https://api.openai.com/v1/responses" } },
    });

    expect(JSON.parse(fetchMock.mock.calls[0][1].body).reasoning).toEqual({ effort: "high", summary: "detailed", mode: "concise" });
  });

  it("keeps Chat Completions reasoning effort flat on dispatch", async () => {
    await new DefaultExecutor("openai").execute({
      model: "gpt-5.4",
      body: {
        messages: [{ role: "user", content: "hello" }],
        reasoning_effort: "high",
      },
      stream: true,
      credentials: {
        apiKey: "sk-test",
        runtimeTransport: {
          format: FORMATS.OPENAI,
          baseUrl: "https://api.openai.com/v1/chat/completions",
        },
      },
    });

    const dispatched = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(dispatched.reasoning_effort).toBe("high");
    expect(dispatched.reasoning).toBeUndefined();
  });
});

describe("stripThinkingSuffix", () => {
  it("removes known level suffix from model name", () => {
    expect(stripThinkingSuffix("gpt-5(high)")).toBe("gpt-5");
    expect(stripThinkingSuffix("claude-opus-4.7(medium)")).toBe("claude-opus-4.7");
  });
  it("removes numeric budget suffix", () => {
    expect(stripThinkingSuffix("model(8192)")).toBe("model");
  });
  it("leaves model names without suffix unchanged", () => {
    expect(stripThinkingSuffix("gpt-4o")).toBe("gpt-4o");
    expect(stripThinkingSuffix("provider:model")).toBe("provider:model");
  });
  it("preserves unknown parenthesized suffixes", () => {
    expect(stripThinkingSuffix("foo(bar)")).toBe("foo(bar)");
    expect(stripThinkingSuffix("custom(id-1)")).toBe("custom(id-1)");
  });
});

describe("extractReasoningText (response shapes)", () => {
  it("reasoning_content (GLM/Qwen/DeepSeek)", () => {
    expect(extractReasoningText({ reasoning_content: "abc" })).toBe("abc");
  });
  it("reasoning fallback", () => {
    expect(extractReasoningText({ reasoning: "xyz" })).toBe("xyz");
  });
  it("reasoning_details[] (MiniMax split)", () => {
    expect(extractReasoningText({ reasoning_details: [{ text: "a" }, { content: "b" }, "c"] })).toBe("abc");
  });
  it("no reasoning → empty", () => {
    expect(extractReasoningText({ content: "hello" })).toBe("");
  });
});


describe("thinking helper boundaries", () => {
  it("keeps facade exports identical to their owning helpers", async () => {
    const facade = await import("../../open-sse/translator/concerns/thinkingUnified.js");
    const intent = await import("../../open-sse/translator/concerns/thinkingUnified/intent.js");
    const tiers = await import("../../open-sse/translator/concerns/thinkingUnified/effortTiers.js");
    for (const owner of [intent, tiers]) {
      for (const [name, value] of Object.entries(owner)) expect(facade[name]).toBe(value);
    }
  });

  it("captures without mutation, then lets suffix override captured and current intent", async () => {
    const { captureThinking } = await import("../../open-sse/translator/concerns/thinkingUnified.js");
    const body = { reasoning_effort: "low", reasoning: { summary: "detailed", mode: "trace" } };
    const originalReasoning = body.reasoning;
    const captured = captureThinking(body);
    expect(body).toEqual({ reasoning_effort: "low", reasoning: { summary: "detailed", mode: "trace" } });
    body.reasoning_effort = "medium";
    const caps = { reasoning: true, thinkingFormat: "openai-responses", thinkingEfforts: ["low", "medium", "high"] };
    expect(applyThinking(FORMATS.OPENAI_RESPONSES, "custom(high)", body, null, captured, caps)).toBe(body);
    expect(body.reasoning).toEqual({ summary: "detailed", mode: "trace", effort: "high" });
    expect(body.reasoning).not.toBe(originalReasoning);
    expect(originalReasoning).toEqual({ summary: "detailed", mode: "trace" });
    expect(captured).toEqual({ mode: "level", level: "low" });
  });

  it("refuses declared none-only intent before stripping body state", async () => {
    const { captureThinking } = await import("../../open-sse/translator/concerns/thinkingUnified.js");
    const caps = { reasoning: true, thinkingFormat: "gemini-level", thinkingEfforts: ["none"] };
    const body = { thinkingConfig: { thinkingLevel: "future-tier" }, reasoning: { summary: "detailed" } };
    const captured = captureThinking(body, "custom", null, caps);
    expect(captured).toEqual({ mode: "level", level: "future-tier" });
    const before = structuredClone(body);
    let error;
    try { applyThinking(FORMATS.GEMINI, "custom", body, null, captured, caps); } catch (caught) { error = caught; }
    expect(error).toBeInstanceOf(Error);
    expect(error.statusCode).toBe(400);
    expect(error.unsupportedReasoningEffort).toBe(true);
    expect(body).toEqual(before);
  });
});
