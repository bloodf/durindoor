// Track P3 catalog refresh: gateway, cloud and secondary provider model lists.
import { describe, expect, it } from "vitest";
import {
  getProviderModels,
  getModelTargetFormat,
} from "../../open-sse/config/providerModels.js";
import { getCapabilitiesForModel } from "../../open-sse/providers/capabilities.js";
import { TTS_MODELS_CONFIG } from "../../open-sse/config/ttsModels.js";

const ids = (provider) => getProviderModels(provider).map((model) => model.id);
const row = (provider, id) => getProviderModels(provider).find((model) => model.id === id);

const REFRESHED = [
  "cursor", "github", "kiro", "command-code", "commandcode", "mistral", "nvidia",
  "fireworks", "together", "cerebras", "perplexity", "groq", "openrouter",
  "opencode-go", "opencode-zen", "ollama",
];

describe("gateway and cloud catalog refresh", () => {
  it("keeps every refreshed provider free of duplicate ids", () => {
    for (const provider of REFRESHED) {
      const list = ids(provider);
      expect(list.length, provider).toBeGreaterThan(0);
      expect(new Set(list).size, provider).toBe(list.length);
    }
  });

  it("keeps the legacy cursor ids and adds the refreshed account catalog", () => {
    const list = ids("cursor");
    for (const id of [
      "default", "claude-4.5-opus-high-thinking", "claude-4.6-opus-max",
      "gpt-5.2-codex", "gpt-5.3-codex", "kimi-k2.5", "gemini-3-flash-preview",
    ]) {
      expect(list, id).toContain(id);
    }
    for (const id of [
      "auto", "composer-2.5", "composer-2.5-fast", "grok-4.7", "grok-4.6",
      "grok-4.5", "grok-composer-2.5", "claude-opus-5-5", "claude-opus-5-5-max",
      "claude-sonnet-5-5", "claude-haiku-5-5", "gpt-5.6-sol", "gpt-5.6-sol-high",
    ]) {
      expect(list, id).toContain(id);
    }
  });

  it("pins the Copilot additions and the retired id", () => {
    const list = ids("github");
    expect(list).toContain("mai-code-2-flash");
    expect(list).toContain("grok-4.6");
    expect(list).toContain("auto");
    expect(list).not.toContain("mai-code-1.1-flash");
    expect(getModelTargetFormat("gh", "mai-code-2-flash")).toBe("openai-responses");
    expect(getModelTargetFormat("gh", "grok-4.6")).toBe("openai-responses");
    // Claude rows stay on the executor name-pattern route.
    expect(getModelTargetFormat("gh", "claude-sonnet-5.5")).toBeNull();
  });

  it("adds the Opus 5.5 variant family to Kiro", () => {
    const list = ids("kiro");
    for (const id of [
      "claude-opus-5.5", "claude-opus-5.5-thinking",
      "claude-opus-5.5-agentic", "claude-opus-5.5-thinking-agentic",
    ]) {
      expect(list, id).toContain(id);
    }
    // The declared wire id for the small model is unchanged.
    expect(list).toContain("MiniMax-M2.5");
    expect(list).not.toContain("minimax-m2.5");
  });

  it("refreshes the Command Code gateway catalogs", () => {
    const list = ids("command-code");
    for (const id of [
      "zai-org/GLM-5.4", "minimax/minimax-m4", "gpt-6.2-sol",
      "claude-opus-5-5", "google/gemini-4-neon",
    ]) {
      expect(list, id).toContain(id);
    }
    expect(ids("commandcode")).toContain("zai-org/GLM-5.4");
  });

  it("adds the refreshed Mistral chat ids", () => {
    const list = ids("mistral");
    for (const id of [
      "mistral-large-4", "mistral-medium-3-5", "mistral-small-latest",
      "ministral-14b-latest", "ministral-8b-latest", "ministral-3b-latest",
      "voxtral-small-latest", "labs-leanstral-1-5-1",
    ]) {
      expect(list, id).toContain(id);
    }
  });

  it("adds the refreshed NIM ids and the thinking override", () => {
    const list = ids("nvidia");
    for (const id of [
      "meta/muse-glimmer-30b", "google/gemma-4-31b-it", "openai/gpt-oss-20b",
    ]) {
      expect(list, id).toContain(id);
    }
    // A provider row replaces the family pattern instead of merging with it, so
    // it must restate every audited field this route still supports.
    expect(getCapabilitiesForModel("nvidia", "minimaxai/minimax-m3.1-flash")).toMatchObject({
      tools: true,
      vision: true,
      videoInput: true,
      reasoning: true,
      thinkingFormat: "openai",
      thinkingCanDisable: false,
      thinkingEfforts: ["low", "medium", "high", "xhigh", "max"],
      thinkingType: "adaptive",
      contextWindow: 262144,
      maxOutput: 131072,
    });
  });

  it("adds the verified rows on the remaining cloud catalogs", () => {
    for (const id of [
      "accounts/fireworks/models/kimi-k2p5",
      "accounts/fireworks/models/minimax-m2p5",
      "accounts/fireworks/models/qwen3p6-plus",
    ]) {
      expect(ids("fireworks"), id).toContain(id);
    }
    for (const id of [
      "meta-llama/Llama-3.3-70B-Instruct-Turbo-Free",
      "meta-llama/Llama-Vision-Free",
      "deepseek-ai/DeepSeek-R1-Distill-Llama-70B-Free",
    ]) {
      expect(ids("together"), id).toContain(id);
    }
    expect(ids("cerebras")).toContain("gemma-4-31b");
    for (const id of ["sonar-deep-research", "sonar-reasoning-pro"]) {
      expect(ids("perplexity"), id).toContain(id);
    }
    for (const id of ["meta-llama/llama-4-maverick-17b-128e-instruct", "qwen/qwen3-32b"]) {
      expect(ids("groq"), id).toContain(id);
    }
  });

  it("adds the routed speech rows", () => {
    const list = ids("openrouter");
    const speech = TTS_MODELS_CONFIG.openrouter.models.map((model) => model.id);
    for (const id of ["elevenlabs/eleven-v4-turbo", "fish-audio/drama-3"]) {
      expect(list, id).toContain(id);
      expect(row("openrouter", id).kind, id).toBe("tts");
      expect(speech, id).toContain(id);
    }
  });

  it("refreshes the OpenCode gateways and their media flags", () => {
    const go = ids("opencode-go");
    for (const id of ["jev-1.14", "grok-4.6", "gpt-5.6-luna", "minimax-m4", "deepseek-v4.1-flash"]) {
      expect(go, id).toContain(id);
    }
    expect(row("opencode-go", "jev-1.14").kind).toBe("systemone");
    expect(getModelTargetFormat("opencode-go", "grok-4.6")).toBe("openai-responses");
    const zen = ids("opencode-zen");
    for (const id of [
      "claude-opus-4-8", "union-alpha", "deepseek-v4.1-flash-free",
      "hy3-free", "laguna-s-2.1-free",
    ]) {
      expect(zen, id).toContain(id);
    }
    // Each gateway row replaces the family pattern instead of merging with it,
    // so it must restate every audited field this route still supports.
    const m4 = {
      tools: true,
      vision: true,
      videoInput: true,
      reasoning: true,
      thinkingFormat: "claude-adaptive",
      thinkingCanDisable: false,
      contextWindow: 1000000,
      maxOutput: 262144,
    };
    expect(getCapabilitiesForModel("opencode-go", "minimax-m4")).toMatchObject(m4);
    expect(getCapabilitiesForModel("command-code", "minimax/minimax-m4")).toMatchObject(m4);
  });

  it("refreshes the cloud chat ids", () => {
    const list = ids("ollama");
    for (const id of [
      "deepseek-v4.1-flash:cloud", "gpt-oss:20b", "deepseek-v4-pro", "kimi-k2.6",
      "glm-5.2", "minimax-m2.7", "gemma4:31b", "nemotron-3-super", "qwen3.5:397b",
    ]) {
      expect(list, id).toContain(id);
    }
  });
});
