/**
 * Unit tests verifying MiniMax-M3 is registered as a first-class
 * built-in model for both the `minimax` (international) and
 * `minimax-cn` (China) providers. No registry `targetFormat` override:
 * the OpenAI-API routing lives in `getModelTargetFormat()`
 * (open-sse/config/providerModels.js, upstream decolua/9router#2533),
 * keeping the registry entry format-agnostic for non-LLM kinds.
 */

import { describe, it, expect } from "vitest";
import { getModelLifecycleDecision } from "../../open-sse/services/modelLifecycle.js";
import { PROVIDER_MODELS, getModelsByProviderId, getModelTargetFormat, getModelType, getModelUpstreamId } from "../../open-sse/config/providerModels.js";

describe("MiniMax-M3 model registration", () => {
  it("includes MiniMax-M3 in PROVIDER_MODELS.minimax", () => {
    const models = PROVIDER_MODELS.minimax || [];
    const m3 = models.find((m) => m.id === "MiniMax-M3");
    expect(m3).toBeDefined();
    expect(m3).toMatchObject({
      id: "MiniMax-M3",
      name: "MiniMax M3",
    });
    expect(m3.targetFormat).toBeUndefined();
  });

  it("includes MiniMax-M3 in PROVIDER_MODELS['minimax-cn']", () => {
    const models = PROVIDER_MODELS["minimax-cn"] || [];
    const m3 = models.find((m) => m.id === "MiniMax-M3");
    expect(m3).toBeDefined();
    expect(m3).toMatchObject({
      id: "MiniMax-M3",
      name: "MiniMax M3",
    });
    expect(m3.targetFormat).toBeUndefined();
  });

  it("routes MiniMax M3 family through OpenAI format via getModelTargetFormat (#2533)", () => {
    for (const provider of ["minimax", "minimax-cn"]) {
      expect(getModelTargetFormat(provider, "MiniMax-M3")).toBe("openai");
      expect(getModelTargetFormat(provider, "MiniMax-M3.1-Flash")).toBe("openai");
      expect(getModelTargetFormat(provider, "MiniMax-M3.1-Flash-Preview")).toBe("openai");
      expect(getModelTargetFormat(provider, "MiniMax-M2.7")).toBeNull();
    }
  });

  it("resolves xAI multi-agent aliases to canonical native Responses metadata", () => {
    const alias = "grok-4.20-multi-agent-latest";
    expect(getModelTargetFormat("xai", alias)).toBe("openai-responses");
    expect(getModelType("xai", alias)).toBeNull();
    expect(getModelUpstreamId("xai", alias)).toBe("grok-4.20-multi-agent-0309");
  });

  it("lists GA M3.1 Flash on both API-key providers and keeps deprecated entries flagged", () => {
    const intl = PROVIDER_MODELS.minimax;
    const cn = PROVIDER_MODELS["minimax-cn"];
    expect(intl.find((m) => m.id === "MiniMax-M3.1-Flash")).toMatchObject({ contextLength: 1000000 });
    // The China platform serves the GA id too (upstream c3c10f056); the
    // Preview row stays listed beside it for existing connections.
    expect(cn.find((m) => m.id === "MiniMax-M3.1-Flash")).toMatchObject({ contextLength: 1000000 });
    expect(intl.find((m) => m.id === "MiniMax-M3.1-Flash-Preview").deprecated).toBe(true);
    expect(cn.find((m) => m.id === "MiniMax-M3.1-Flash-Preview").deprecated).not.toBe(true);
    for (const models of [intl, cn]) {
            expect(models.find((m) => m.id === "MiniMax-M2.7").deprecated).toBe(true);
      expect(models.find((m) => m.id === "MiniMax-M2.1").deprecated).toBe(true);
      expect(models.find((m) => m.id === "MiniMax-M3.1-Flash")?.deprecated).not.toBe(true);
    }
  });

  it("schedules M2.5/M2.7 shutdown on 2026-11-18 with M3.1 Flash as replacement", () => {
    const d = getModelLifecycleDecision("minimax", "MiniMax-M2.7", new Date("2026-11-01T00:00:00.000Z"));
    expect(d).toMatchObject({ status: "deprecated", shutdownAt: "2026-11-18" });
    expect(d.replacement.model).toBe("MiniMax-M3.1-Flash");
    expect(getModelLifecycleDecision("minimax", "MiniMax-M2.5", new Date("2026-11-19T00:00:00.000Z")).status).toBe("shutdown");
    expect(getModelLifecycleDecision("minimax", "MiniMax-M3.1-Flash", new Date("2026-11-19T00:00:00.000Z")).status).toBe("untracked");
  });

  it("exposes MiniMax-M3 through getModelsByProviderId for both provider IDs", () => {
    const intlModels = getModelsByProviderId("minimax");
    const cnModels = getModelsByProviderId("minimax-cn");

    expect(intlModels.some((m) => m.id === "MiniMax-M3")).toBe(true);
    expect(cnModels.some((m) => m.id === "MiniMax-M3")).toBe(true);
  });

  it("does not regress the existing M2.7 / M2.5 / M2.1 entries", () => {
    const intlIds = (PROVIDER_MODELS.minimax || []).map((m) => m.id);
    const cnIds = (PROVIDER_MODELS["minimax-cn"] || []).map((m) => m.id);

    for (const id of ["MiniMax-M2.7", "MiniMax-M2.5", "MiniMax-M2.1"]) {
      expect(intlIds).toContain(id);
      expect(cnIds).toContain(id);
    }
  });
});
