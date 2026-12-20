import { describe, expect, it } from "vitest";
import { getCapabilitiesForModel, resolveModelLimits } from "../../open-sse/providers/capabilities.js";
import { getPricingForModel } from "../../open-sse/providers/pricing.js";
import { getThinkingLevels } from "../../open-sse/providers/thinkingLevels.js";
import { getModelMeta, getModelUpstreamId, getProviderModels, isValidModel } from "../../open-sse/config/providerModels.js";
import { prepareClaudeRequest } from "../../open-sse/translator/formats/claude.js";

/**
 * Asian provider catalog refresh (2026-12): the rows added to the MiniMax,
 * GLM, Z.AI, DeepSeek and StepFun registries, with the capability, pricing and
 * routing contract each row must resolve to.
 */

const MINIMAX_API_PROVIDERS = ["minimax", "minimax-cn"];
const modelIds = (provider) => getProviderModels(provider).map(({ id }) => id);

describe("MiniMax M4 on the direct API-key providers", () => {
  it.each(MINIMAX_API_PROVIDERS)("lists MiniMax-M4 on %s", (provider) => {
    expect(getProviderModels(provider)).toContainEqual(
      expect.objectContaining({ id: "MiniMax-M4", name: "MiniMax M4" }),
    );
  });

  it.each(MINIMAX_API_PROVIDERS)("declares the M4 capability contract on %s", (provider) => {
    expect(getCapabilitiesForModel(provider, "MiniMax-M4")).toMatchObject({
      tools: true,
      vision: true,
      videoInput: true,
      reasoning: true,
      thinkingFormat: "claude-adaptive",
      thinkingCanDisable: false,
      contextWindow: 1000000,
      maxOutput: 262144,
    });
    expect(resolveModelLimits(provider, "MiniMax-M4")).toMatchObject({
      contextWindow: 1000000,
      maxOutput: 262144,
      known: true,
    });
  });

  it.each(MINIMAX_API_PROVIDERS)("offers the adaptive effort ladder on %s", (provider) => {
    expect(getThinkingLevels(provider, "MiniMax-M4")).toEqual(["low", "medium", "high", "xhigh", "max"]);
  });

  it.each(MINIMAX_API_PROVIDERS)("prices M4 at its published API rates on %s", (provider) => {
    expect(getPricingForModel(provider, "MiniMax-M4")).toMatchObject({
      input: 0.80,
      output: 3.10,
      cached: 0.05,
      reasoning: 3.10,
    });
  });

  it.each(MINIMAX_API_PROVIDERS)("keeps output_config.effort for M4 and drops it for M3 on %s", (provider) => {
    const body = (model) => ({
      model,
      messages: [{ role: "user", content: "Hi" }],
      max_tokens: 262144,
      output_config: { effort: "high" },
    });
    expect(prepareClaudeRequest(body("MiniMax-M4"), provider).output_config).toEqual({ effort: "high" });
    expect(prepareClaudeRequest(body("MiniMax-M3"), provider).output_config).toBeUndefined();
  });
});

describe("MiniMax (China) GA Flash", () => {
  it("lists MiniMax-M3.1-Flash alongside the Preview row", () => {
    const models = getProviderModels("minimax-cn");
    expect(models.find((m) => m.id === "MiniMax-M3.1-Flash")).toMatchObject({ contextLength: 1000000 });
    expect(models.find((m) => m.id === "MiniMax-M3.1-Flash-Preview")).toBeDefined();
  });
});

describe("GLM 5.4 and the GLM 5.3 Flash row", () => {
  it.each(["glm", "glm-cn", "zai"])("lists glm-5.4 on %s", (provider) => {
    expect(modelIds(provider)).toContain("glm-5.4");
  });

  it.each(["glm", "glm-cn", "zai"])("accepts image, video and document input for glm-5.4 on %s", (provider) => {
    expect(getCapabilitiesForModel(provider, "glm-5.4")).toMatchObject({
      vision: true,
      videoInput: true,
      pdf: true,
      reasoning: true,
      thinkingFormat: "zai",
      thinkingCanDisable: false,
      contextWindow: 1000000,
      maxOutput: 128000,
    });
  });

  it("keeps the GLM-5 catch-all window untouched", () => {
    expect(getCapabilitiesForModel("glm", "glm-5").contextWindow).toBe(200000);
  });

  it.each(["glm", "glm-cn"])("lists glm-5.3-flash on %s", (provider) => {
    expect(getProviderModels(provider)).toContainEqual(
      expect.objectContaining({ id: "glm-5.3-flash", name: "GLM 5.3 Flash (Vision)" }),
    );
  });

  it("lists the Z.AI GLM-5.3 family without a per-model targetFormat", () => {
    const models = getProviderModels("zai");
    for (const id of ["glm-5.3", "glm-5.3-flash"]) {
      expect(models.find((m) => m.id === id)?.targetFormat).toBeUndefined();
    }
  });

  it("adds the vision row to the China catalog", () => {
    expect(getProviderModels("glm-cn")).toContainEqual(
      expect.objectContaining({ id: "glm-4.6v", name: "GLM 4.6V (Vision)" }),
    );
  });
});

describe("DeepSeek V4.1 Flash request aliases", () => {
  it.each(["deepseek-v4.1-flash", "deepseek-4.1-flash", "deepseek-v4-1-flash"])("routes %s to the served id", (alias) => {
    expect(isValidModel("deepseek", alias)).toBe(true);
    expect(getModelMeta("deepseek", alias)?.id).toBe("deepseek-flash");
    expect(getModelUpstreamId("deepseek", alias)).toBe("deepseek-flash");
  });
});

describe("StepFun Step 5 Preview", () => {
  it("lists step-5-preview with vision and the Step thinking shape", () => {
    expect(modelIds("stepfun")).toContain("step-5-preview");
    expect(getCapabilitiesForModel("stepfun", "step-5-preview")).toMatchObject({
      vision: true,
      reasoning: true,
      thinkingFormat: "step",
      contextWindow: 1000000,
    });
  });
});
