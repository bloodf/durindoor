// OmniRoute PR 21280, parity row C093 (upstream 3a9330c381564ca07a163e34c40c25921c0fb250):
// a Gemini 4 id `gemini-4-<family>-<tier>` carries its own thinking tier, and a bare
// `gemini-4-<family>` uses that family's default level, on the direct Gemini, Vertex
// and Gemini CLI routes.
//
// Deliberate local difference: upstream defaults bare `gemini-4-carbon` to `medium`.
// DurinDoor keeps it on `high` (owner decision — the preserved difference in
// tests/unit/antigravity-current-source-parity.test.js and
// internal/docs/port-reports/review-omni-21280-gemini-tiers.md). The Antigravity
// catalog presets stay untouched.
import "../translator/registerAll.js";
import { describe, expect, it } from "vitest";
import { translateRequest } from "../../open-sse/translator/index.js";
import { applyThinking } from "../../open-sse/translator/concerns/thinkingUnified.js";
import { parseGemini4FixedTier } from "../../open-sse/translator/concerns/thinkingSuffix.js";
import { FORMATS } from "../../open-sse/translator/formats.js";
import { getDispatchUpstreamModelId, getModelUpstreamThinkingIntent } from "../../open-sse/config/providerModels.js";

const DIRECT_ROUTES = [
  ["gemini", "gemini"],
  ["vertex", "vertex"],
  ["gemini-cli", "gemini-cli"],
];

/** Translated Gemini thinking config, wherever the route puts its generationConfig. */
const thinkingConfig = (source, provider, target, model, extra = {}) => {
  const body = { model, messages: [{ role: "user", content: "ping" }], max_tokens: 65536, ...extra };
  const translated = translateRequest(source, target, model, body, false, null, provider);
  return translated?.generationConfig?.thinkingConfig ?? translated?.request?.generationConfig?.thinkingConfig;
};

const generationConfig = (source, provider, target, model, extra = {}) => {
  const body = { model, messages: [{ role: "user", content: "ping" }], max_tokens: 65536, ...extra };
  const translated = translateRequest(source, target, model, body, false, null, provider);
  return translated?.generationConfig ?? translated?.request?.generationConfig;
};

describe("impl-gemini4-fixed-tier-21280: the Gemini 4 fixed-tier parser", () => {
  it("reads the tier out of a `gemini-4-<family>-<tier>` id", () => {
    expect(parseGemini4FixedTier("gemini-4-hydrogen-medium")).toMatchObject({
      family: "hydrogen",
      tier: "medium",
      defaultLevel: "medium",
    });
    expect(parseGemini4FixedTier("gemini-4-neon-xhigh")).toMatchObject({
      family: "neon",
      tier: "xhigh",
      defaultLevel: "xhigh",
    });
    expect(parseGemini4FixedTier("gemini-4-carbon-low")).toMatchObject({
      family: "carbon",
      tier: "low",
      defaultLevel: "low",
    });
    expect(parseGemini4FixedTier("gemini-4-argon-high")).toMatchObject({
      family: "argon",
      tier: "high",
      defaultLevel: "high",
    });
  });

  it("gives a bare family id that family's default level", () => {
    expect(parseGemini4FixedTier("gemini-4-hydrogen")).toMatchObject({ family: "hydrogen", tier: null, defaultLevel: "high" });
    expect(parseGemini4FixedTier("gemini-4-neon")).toMatchObject({ family: "neon", tier: null, defaultLevel: "high" });
    // Owner decision: DurinDoor keeps bare Carbon on high, upstream uses medium.
    expect(parseGemini4FixedTier("gemini-4-carbon")).toMatchObject({ family: "carbon", tier: null, defaultLevel: "high" });
    // Argon keeps upstream's legacy fallback: no bare default.
    expect(parseGemini4FixedTier("gemini-4-argon")).toMatchObject({ family: "argon", tier: null, defaultLevel: null });
  });

  it("reads a bare `gemini-4` as Argon and a provider-prefixed id by its last segment", () => {
    expect(parseGemini4FixedTier("gemini-4")).toMatchObject({ family: "argon", defaultLevel: null });
    expect(parseGemini4FixedTier("vertex/gemini-4-neon-high")).toMatchObject({ family: "neon", tier: "high" });
  });

  it("keeps an unknown variant out of its family's default", () => {
    expect(parseGemini4FixedTier("gemini-4-hydrogen-sonar")).toBeNull();
    expect(parseGemini4FixedTier("gemini-4-hydrogen-xhigh")).not.toBeNull();
    expect(parseGemini4FixedTier("gemini-3.8-flash")).toBeNull();
    expect(parseGemini4FixedTier("gemma-4-31b-it")).toBeNull();
    expect(parseGemini4FixedTier(null)).toBeNull();
  });
});

describe("impl-gemini4-fixed-tier-21280: the direct Gemini routes carry the tier", () => {
  const tiered = [
    ["gemini-4-argon-low", "low"],
    ["gemini-4-argon-medium", "medium"],
    ["gemini-4-argon-high", "high"],
    ["gemini-4-carbon-low", "low"],
    ["gemini-4-carbon-medium", "medium"],
    ["gemini-4-carbon-high", "high"],
    ["gemini-4-hydrogen-low", "low"],
    ["gemini-4-hydrogen-medium", "medium"],
    ["gemini-4-hydrogen-high", "high"],
    ["gemini-4-neon-low", "low"],
    ["gemini-4-neon-medium", "medium"],
    ["gemini-4-neon-high", "high"],
  ];

  it.each(DIRECT_ROUTES)("%s sends the tier a fixed-tier id carries", (provider, target) => {
    for (const [model, level] of tiered) {
      expect(thinkingConfig("openai", provider, target, model), `${provider}/${model}`)
        .toEqual({ thinkingLevel: level, includeThoughts: true });
    }
  });

  it.each(DIRECT_ROUTES)("%s sends the family's default level for a bare family id", (provider, target) => {
    expect(thinkingConfig("openai", provider, target, "gemini-4-hydrogen"), `${provider}/hydrogen`)
      .toEqual({ thinkingLevel: "high", includeThoughts: true });
    expect(thinkingConfig("openai", provider, target, "gemini-4-neon"), `${provider}/neon`)
      .toEqual({ thinkingLevel: "high", includeThoughts: true });
    // Owner decision: DurinDoor keeps bare Carbon on high, upstream uses medium.
    expect(thinkingConfig("openai", provider, target, "gemini-4-carbon"), `${provider}/carbon`)
      .toEqual({ thinkingLevel: "high", includeThoughts: true });
    // Argon keeps upstream's legacy fallback: a bare Argon id carries no tier.
    expect(thinkingConfig("openai", provider, target, "gemini-4-argon"), `${provider}/argon`).toBeUndefined();
  });

  it("reaches the Claude source lane too", () => {
    expect(thinkingConfig("claude", "gemini", "gemini", "gemini-4-hydrogen-medium"))
      .toEqual({ thinkingLevel: "medium", includeThoughts: true });
  });

  it("keeps the Gemini output floor that the tier requires", () => {
    expect(generationConfig("openai", "gemini", "gemini", "gemini-4-hydrogen-medium", { max_tokens: 100 }).maxOutputTokens)
      .toBe(16384);
    expect(generationConfig("openai", "gemini", "gemini", "gemini-4-carbon-low", { max_tokens: 100 }).maxOutputTokens)
      .toBe(8192);
  });

  it("renders xhigh as high on the direct routes", () => {
    // The Gemini thinkingLevel enum has no xhigh rung, and the native renderer
    // keeps xhigh for the Antigravity routes only. Recorded as an open item in
    // internal/docs/port-reports/1073-nov26-noon.md ("native xhigh ... Not changed").
    expect(thinkingConfig("openai", "gemini", "gemini", "gemini-4-hydrogen-xhigh"))
      .toEqual({ thinkingLevel: "high", includeThoughts: true });
  });
});

describe("impl-gemini4-fixed-tier-21280: an explicit control still wins", () => {
  it.each(DIRECT_ROUTES)("%s keeps the client's effort over the fixed tier", (provider, target) => {
    expect(thinkingConfig("openai", provider, target, "gemini-4-hydrogen-medium", { reasoning_effort: "low" }), provider)
      .toEqual({ thinkingLevel: "low", includeThoughts: true });
    expect(thinkingConfig("openai", provider, target, "gemini-4-hydrogen-medium", { reasoning_effort: "high" }), provider)
      .toEqual({ thinkingLevel: "high", includeThoughts: true });
  });

  it.each(DIRECT_ROUTES)("%s keeps an opt-out over the fixed tier", (provider, target) => {
    expect(thinkingConfig("openai", provider, target, "gemini-4-hydrogen-medium", { reasoning_effort: "none" }), provider)
      .toEqual({ thinkingLevel: "low", includeThoughts: false });
    expect(thinkingConfig("claude", provider, target, "gemini-4-hydrogen-medium", { thinking: { type: "disabled" } }), provider)
      .toEqual({ thinkingLevel: "low", includeThoughts: false });
  });

  it.each(DIRECT_ROUTES)("%s keeps the client's budget over the fixed tier", (provider, target) => {
    expect(thinkingConfig("claude", provider, target, "gemini-4-hydrogen-medium", { thinking: { type: "enabled", budget_tokens: 8192 } }), provider)
      .toEqual({ thinkingLevel: "medium", includeThoughts: true });
  });

  it("keeps the request-only model(level) suffix over the fixed tier", () => {
    const body = { model: "gemini-4-hydrogen-medium(low)", messages: [{ role: "user", content: "ping" }], max_tokens: 65536 };
    const translated = translateRequest("openai", "gemini", "gemini-4-hydrogen-medium(low)", body, false, null, "gemini");
    expect(translated?.generationConfig?.thinkingConfig).toEqual({ thinkingLevel: "low", includeThoughts: true });
  });

  it("yields the fixed-tier level with the thoughts off for a boolean `thinking: false` opt-out", () => {
    // A boolean `thinking: false` is a disable control, not an absent one: the
    // fixed tier still supplies its level while the thoughts stay off. That is
    // the disabled-thinking contract of parity row C094, and it reads the same
    // way as the object-shaped opt-out above.
    const body = { model: "gemini-4-hydrogen-medium", generationConfig: { maxOutputTokens: 65536 }, thinking: false };
    applyThinking(FORMATS.GEMINI, "gemini-4-hydrogen-medium", body, "gemini");
    expect(body.generationConfig.thinkingConfig).toEqual({ thinkingLevel: "low", includeThoughts: false });
  });
});

describe("impl-gemini4-fixed-tier-21280: everything else is untouched", () => {
  it.each(DIRECT_ROUTES)("%s sends no tier for a model that is not a Gemini 4 family", (provider, target) => {
    expect(thinkingConfig("openai", provider, target, "gemini-3.8-flash"), provider).toBeUndefined();
    expect(thinkingConfig("openai", provider, target, "gemini-2.5-flash"), provider).toBeUndefined();
    // A distinct Gemini 4 variant never inherits its base family's default.
    expect(thinkingConfig("openai", provider, target, "gemini-4-hydrogen-sonar"), provider).toBeUndefined();
  });

  it("does not reach a provider outside the direct Gemini routes", () => {
    const body = { model: "gemini-4-hydrogen-medium", messages: [{ role: "user", content: "ping" }], max_tokens: 65536 };
    const translated = translateRequest("openai", "openai", "gemini-4-hydrogen-medium", body, false, null, "openai");
    expect(translated?.reasoning_effort).toBeUndefined();
    expect(translated?.generationConfig).toBeUndefined();
  });

  it("leaves the Antigravity catalog presets alone", () => {
    // The Antigravity route keeps its own catalog defaults: Carbon and Argon on
    // high, Hydrogen and Neon on high, Argon on medium.
    expect(getDispatchUpstreamModelId("ag", "gemini-4-carbon", {})).toBe("gemini-4-carbon-high");
    expect(getModelUpstreamThinkingIntent("ag", "gemini-4-carbon")).toEqual({ mode: "level", level: "high" });
    expect(getDispatchUpstreamModelId("ag", "gemini-4-hydrogen", {})).toBe("gemini-4-hydrogen-high");
    expect(getDispatchUpstreamModelId("ag", "gemini-4-neon", {})).toBe("gemini-4-neon-high");
    expect(getDispatchUpstreamModelId("ag", "gemini-4-argon", {})).toBe("gemini-4-argon-medium");
    // The Antigravity translator route keeps no translator-level fixed tier.
    expect(thinkingConfig("openai", "antigravity", "antigravity", "gemini-4-hydrogen-medium")).toBeUndefined();
  });
});
