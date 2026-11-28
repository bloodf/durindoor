import "../translator/registerAll.js";
import { describe, expect, it } from "vitest";
import antigravity from "../../open-sse/providers/registry/antigravity.js";
import { getDispatchUpstreamModelId, getModelUpstreamThinkingIntent, resolveRequestedModelTier } from "../../open-sse/config/providerModels.js";

const model = "gemini-4-argon";

describe("decision34 Argon requested-model dispatch", () => {
  it.each(["ag", "agy", "antigravity"])("dispatches the bare %s alias with its medium intent", (provider) => {
    expect(antigravity.models.find((row) => row.id === model).upstreamModelId).toBe(`${model}-medium(medium)`);
    expect(getDispatchUpstreamModelId(provider, model, {})).toBe(`${model}-medium`);
    expect(getModelUpstreamThinkingIntent(provider, model)).toEqual({ mode: "level", level: "medium" });
  });

  it.each(["low", "medium", "high"])("preserves explicit %s requests and body-selected tiers", (level) => {
    expect(getDispatchUpstreamModelId("ag", `${model}-${level}`, {})).toBe(`${model}-${level}`);
    for (const body of [
      { reasoning_effort: level }, { output_config: { effort: level } },
      { thinking: { budget_tokens: { low: 2048, medium: 8192, high: 24576 }[level] } },
    ]) {
      expect(getDispatchUpstreamModelId("ag", model, body)).toBe(`${model}-${level}`);
      expect(getModelUpstreamThinkingIntent("ag", model, resolveRequestedModelTier(null, body, "ag"))).toEqual({ mode: "level", level });
    }
  });

  it("retains other bare model defaults", () => {
    expect(getDispatchUpstreamModelId("ag", "gemini-3.8-flash", {})).toBe("gemini-3.8-flash-medium");
    expect(getDispatchUpstreamModelId("ag", "gemini-4-carbon", {})).toBe("gemini-4-carbon-high");
  });
});
