import { describe, expect, it } from "vitest";
import { getCapabilitiesForModel, getCapabilitiesWithSource } from "../../open-sse/providers/capabilities.js";
import { materializeSyncedModel } from "../../src/lib/modelAutoSync/catalog.js";

const model = "step-provenance-test";
describe("5124 resolver provenance", () => {
  it("uses the same resolver and independent literal pattern/default labels", () => {
    const result = getCapabilitiesWithSource("opencode", model);
    expect(result.caps).toEqual(getCapabilitiesForModel("opencode", model));
    expect(result.capsSource).toEqual({ contextWindow: "pattern:*step-*", maxOutput: "default" });
    expect(result.caps).not.toHaveProperty("capsSource");
  });
  it("keeps the native more-specific Step 5 pattern", () => {
    expect(getCapabilitiesWithSource("opencode", "step-5-provenance-test").capsSource).toEqual({ contextWindow: "pattern:*step-5*", maxOutput: "default" });
    expect(getCapabilitiesForModel("opencode", "step-5-provenance-test").contextWindow).toBe(1000000);
  });
  it.each([65536, 128000])("attributes an explicit catalog limit even when equal to inherited context: %s", (contextWindow) => {
    const row = materializeSyncedModel("opencode", { id: model, capabilities: { contextWindow, maxOutput: 1024 } });
    expect(getCapabilitiesWithSource("opencode", model, "llm", row).capsSource).toEqual({ contextWindow: `catalog:opencode/${model}`, maxOutput: `catalog:opencode/${model}` });
  });
  it("keeps mixed pattern and catalog provenance", () => {
    const row = materializeSyncedModel("opencode", { id: model, capabilities: { maxOutput: 1024 } });
    expect(getCapabilitiesWithSource("opencode", model, "llm", row).capsSource).toEqual({ contextWindow: "pattern:*step-*", maxOutput: `catalog:opencode/${model}` });
  });
  it.each([0, -1, NaN, Infinity, null])("rejects invalid catalog limit %s", (maxOutput) => {
    const row = materializeSyncedModel("opencode", { id: model, capabilities: { maxOutput } });
    expect(getCapabilitiesWithSource("opencode", model, "llm", row).capsSource.maxOutput).toBe("default");
  });
  it("resolves provider aliases before attribution and keeps Codex precedence", () => {
    const row = materializeSyncedModel("cx", { id: "gpt-6.1-sol", capabilities: { contextWindow: 1234, maxOutput: 123 } });
    const result = getCapabilitiesWithSource("cx", "gpt-6.1-sol", "llm", row);
    expect(result.capsSource).toEqual({ contextWindow: "override:codex", maxOutput: "override:codex" });
    expect(result.caps.contextWindow).toBe(getCapabilitiesForModel("codex", "gpt-6.1-sol").contextWindow);
  });
  it("preserves the four qualified Argon PDF rows and unrelated controls", () => {
    for (const suffix of ["", "-low", "-medium", "-high"]) {
      expect(getCapabilitiesForModel("gemini", `gemini-4-argon${suffix}`)).toMatchObject({ pdf: true, contextWindow: 1048576, maxOutput: 65536, thinkingEfforts: ["low", "medium", "high"] });
    }
    expect(getCapabilitiesForModel("unregistered", "gemini-4-unqualified").pdf).toBe(false);
    expect(getCapabilitiesWithSource("unknown", "unknown").capsSource).toEqual({ contextWindow: "default", maxOutput: "default" });
  });
});
