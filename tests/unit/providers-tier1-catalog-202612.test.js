import { describe, expect, it } from "vitest";
import openai from "../../open-sse/providers/registry/openai.js";
import codex, { CODEX_CLI_VERSION, meetsMinimalCodexClientVersion } from "../../open-sse/providers/registry/codex.js";
import bedrock from "../../open-sse/providers/registry/bedrock.js";
import claudeWeb from "../../open-sse/providers/registry/claude-web.js";
import gemini from "../../open-sse/providers/registry/gemini.js";
import geminiWeb from "../../open-sse/providers/registry/gemini-web.js";
import vertex from "../../open-sse/providers/registry/vertex.js";
import antigravity from "../../open-sse/providers/registry/antigravity.js";
import grokWeb from "../../open-sse/providers/registry/grok-web.js";
import { OPENAI_RESPONSES_FAMILY } from "../../open-sse/config/openaiResponsesFamily.js";
import { getModelTargetFormat, getModelUpstreamId } from "../../open-sse/config/providerModels.js";
import { getCapabilitiesForModel } from "../../open-sse/providers/capabilities.js";
import { calculateCostFromTokens, getPricingForModel } from "../../open-sse/providers/pricing.js";
import { getExecutor } from "../../open-sse/executors/index.js";

const ids = (provider) => provider.models.map((model) => model.id);
const row = (provider, id) => provider.models.find((model) => model.id === id);

describe("OpenAI and Codex GPT-6.3 Astra (OmniRoute #22705/#22758, 9router 07f4f3acf)", () => {
  it("lists gpt-6.3-astra on Responses without moving the default model", () => {
    expect(row(openai, "gpt-6.3-astra")?.targetFormat).toBe("openai-responses");
    expect(getModelTargetFormat("openai", "gpt-6.3-astra")).toBe("openai-responses");
    expect(ids(openai).indexOf("gpt-6.2-sol")).toBe(0);
    expect(ids(openai).indexOf("gpt-6.3-astra")).toBeGreaterThan(ids(openai).indexOf("gpt-6.2-astra"));
  });

  it("keeps later GPT-6.x families on the Responses family rule", () => {
    for (const id of ["gpt-6.3-astra", "gpt-6.4-astra", "gpt-6.9-sol", "gpt-7-sol"]) expect(OPENAI_RESPONSES_FAMILY.test(id), id).toBe(true);
    expect(getModelTargetFormat("openai", "gpt-6.4-astra")).toBe("openai-responses");
  });

  it("does not resurrect retired direct OpenAI ids", () => {
    for (const id of ["gpt-4.1-nano", "o3-mini", "o4-mini"]) expect(ids(openai)).not.toContain(id);
  });

  it("advertises a Codex client identity that serves GPT 6.3 Astra", () => {
    expect(CODEX_CLI_VERSION).toBe("0.177.1");
    expect(codex.transport.cliVersion).toBe("0.177.1");
    expect(codex.transport.headers["User-Agent"]).toBe("codex_cli_rs/0.177.1");
    expect(meetsMinimalCodexClientVersion("0.177.0")).toBe(true);
    expect(meetsMinimalCodexClientVersion("0.178.0")).toBe(false);
  });

  it("registers Codex gpt-6.3-astra and its [1m] spelling, dispatching as the base model", () => {
    expect(row(codex, "gpt-6.3-astra")?.responsesLite).toBe(true);
    expect(row(codex, "gpt-6.3-astra[1m]")).toMatchObject({ upstreamModelId: "gpt-6.3-astra", responsesLite: true });
    expect(getModelUpstreamId("cx", "gpt-6.3-astra[1m]")).toBe("gpt-6.3-astra");
    expect(getModelUpstreamId("cx", "gpt-6.3-astra")).toBe("gpt-6.3-astra");
    expect(ids(codex)[0]).toBe("gpt-6.2-sol");
  });

  it("prices 6.3 Astra and keeps the 272K long-context tier on 6.2 and 6.3 rows", () => {
    for (const [provider, model] of [["openai", "gpt-6.3-astra"], ["cx", "gpt-6.3-astra"], ["cx", "gpt-6.3-astra[1m]"], ["cx", "gpt-6.2-astra"]]) {
      expect(getPricingForModel(provider, model), `${provider}/${model}`).toMatchObject({ input: 8, output: 40, cached: 0.4, longContextThreshold: 272000, longContextInputMultiplier: 2, longContextOutputMultiplier: 1.5 });
    }
    expect(getPricingForModel("cx", "gpt-6.2-sol")).toMatchObject({ input: 2, output: 10, longContextThreshold: 272000 });
  });

  it("bills the whole request at long-context rates only above the threshold", () => {
    const pricing = getPricingForModel("openai", "gpt-6.3-astra");
    const at = calculateCostFromTokens({ prompt_tokens: 272000, completion_tokens: 1000 }, pricing);
    const over = calculateCostFromTokens({ prompt_tokens: 272001, completion_tokens: 1000 }, pricing);
    expect(at).toBeCloseTo(272000 * 8 / 1e6 + 1000 * 40 / 1e6, 6);
    expect(over).toBeCloseTo(272001 * 16 / 1e6 + 1000 * 60 / 1e6, 6);
  });

  it("resolves API capabilities for 6.3 Astra and a conservative Codex window", () => {
    expect(getCapabilitiesForModel("openai", "gpt-6.3-astra")).toMatchObject({ tools: true, reasoning: true, contextWindow: 1050000, maxOutput: 128000, thinkingEfforts: ["low", "medium", "high", "xhigh", "max"] });
    expect(getCapabilitiesForModel("cx", "gpt-6.3-astra").contextWindow).toBe(272000);
    expect(getCapabilitiesForModel("cx", "gpt-6.3-astra[1m]").contextWindow).toBe(1050000);
  });
});

describe("Gemini Helium (Gemini API and Vertex docs, GA 2026-12-18)", () => {
  it("lists gemini-helium on the Gemini API and prices it at the paid tier", () => {
    expect(row(gemini, "gemini-helium")).toMatchObject({ contextLength: 1048576, maxOutputTokens: 65536, supportsReasoning: true });
    expect(getPricingForModel("gemini", "gemini-helium")).toMatchObject({ input: 1.5, output: 7.5, cached: 0.075 });
    expect(getPricingForModel("vertex", "gemini-helium")).toMatchObject({ input: 1.5, output: 7.5, cached: 0.075 });
    expect(getPricingForModel("vx", "gemini-helium")).toMatchObject({ input: 1.5, output: 7.5, cached: 0.075 });
    expect(getCapabilitiesForModel("gemini", "gemini-helium")).toMatchObject({ contextWindow: 1048576, maxOutput: 65536, thinkingEfforts: ["minimal", "low", "medium", "high", "xhigh"] });
  });

  it("lists Helium, Hydrogen and the 3.x Flash line on Vertex with a global default location", () => {
    for (const id of ["gemini-helium", "gemini-4-hydrogen", "gemini-3.7-flash", "gemini-3.6-flash", "gemini-3.5-flash", "gemini-3.5-flash-lite", "gemini-3.1-flash-lite"]) {
      expect(row(vertex, id)?.defaultLocation, id).toBe("global");
    }
    expect(ids(vertex)).toEqual(expect.arrayContaining(["gemini-2.5-pro", "gemini-2.5-flash-lite", "gemini-4-argon"]));
  });

  it("keeps an unsupported regional setting off the new global-only Vertex models", () => {
    const build = (model) => getExecutor("vertex").buildUrl(model, true, 0, { accessToken: "synthetic", providerSpecificData: { projectId: "p1", location: "us-central1" } });
    for (const model of ["gemini-helium", "gemini-4-hydrogen", "gemini-3.7-flash"]) expect(build(model)).toContain("/locations/global/");
    expect(build("gemini-2.5-pro")).toContain("/locations/us-central1/");
  });

  it("leaves Claude and xAI partner rows off vertex, which only dispatches Gemini publisher URLs", () => {
    expect(ids(vertex).filter((id) => id.startsWith("claude-") || id.startsWith("grok-"))).toEqual([]);
  });
});

describe("Bedrock and Claude Web additions (OmniRoute release/v3.8.56)", () => {
  it("lists Fable 5.1, Opus 5.5 and Haiku 5.5 under Bedrock ids", () => {
    for (const id of ["anthropic.claude-fable-5-1", "anthropic.claude-opus-5-5", "anthropic.claude-haiku-5-5"]) {
      expect(row(bedrock, id), id).toMatchObject({ toolCalling: true, supportsVision: true, contextLength: 1000000 });
    }
    expect(ids(bedrock)).toContain("anthropic.claude-fable-5-2");
  });

  it("lists Haiku 5.5 on Claude Web without dropping existing rows", () => {
    expect(row(claudeWeb, "claude-haiku-5-5")).toMatchObject({ supportsReasoning: true, supportsVision: true, contextLength: 1000000 });
    expect(ids(claudeWeb)).toEqual(expect.arrayContaining(["claude-sonnet-5-5", "claude-sonnet-5", "claude-opus-5"]));
  });
});

describe("Unverified upstream routing ids stay out of the catalog", () => {
  it("does not invent Antigravity gemini-helium tiers", () => {
    expect(ids(antigravity).filter((id) => id.includes("helium"))).toEqual([]);
  });

  it("does not list Gemini 4 modes on Gemini Web or Omni mode ids on Grok Web without executor support", () => {
    expect(ids(geminiWeb).filter((id) => id.startsWith("gemini-4"))).toEqual([]);
    for (const id of ["fast", "expert", "heavy", "grok-420-computer-use-sa"]) expect(ids(grokWeb)).not.toContain(id);
  });
});
