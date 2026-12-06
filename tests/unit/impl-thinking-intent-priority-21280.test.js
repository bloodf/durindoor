// OmniRoute PR 21280, rows C094 (`7c118e65`) and C099 (`cb4e3742`):
// thinking intent priority and the Gemini 4+ gate for the OpenAI-shaped
// `output_config.effort` control.
//
// Frozen upstream contract:
// - a disabled Claude thinking control (`thinking: false`) is honoured on a
//   Gemini tier, and an explicit level or budget outranks `output_config.effort`;
// - the OpenAI-shaped `output_config.effort` reaches a Gemini model from
//   Gemini 4 onwards, while an earlier Gemini stays on `reasoning_effort`.
import { describe, expect, it } from "vitest";
import "../translator/registerAll.js";
import { translateRequest } from "../../open-sse/translator/index.js";
import { extractThinking } from "../../open-sse/translator/concerns/thinkingUnified.js";
import { isGemini4Model, isGemini4PlusModel } from "../../open-sse/providers/capabilities.js";
import { FORMATS } from "../../open-sse/translator/formats.js";

const GEMINI4 = "gemini-4-hydrogen";
const GEMINI35 = "gemini-3.5-flash-lite";
const GEMINI25 = "gemini-2.5-flash";
const CLAUDE = "claude-opus-4.8";

const OPENAI_MESSAGES = [{ role: "user", content: "ping" }];
const CLAUDE_MESSAGES = [{ role: "user", content: [{ type: "text", text: "ping" }] }];

/** thinkingConfig the Gemini route dispatches for a request. */
const thinkingConfig = (source, model, extra) => {
  const messages = source === FORMATS.CLAUDE ? CLAUDE_MESSAGES : OPENAI_MESSAGES;
  const body = { model, messages, max_tokens: 65536, ...extra };
  return translateRequest(source, FORMATS.GEMINI, model, body, false, null, "gemini")
    .generationConfig?.thinkingConfig;
};

describe("isGemini4PlusModel (upstream #21280)", () => {
  it("covers Gemini 4 and every later major", () => {
    for (const id of ["gemini-4-hydrogen", "models/gemini-4.1-pro", "gemini-4", "gemini-5-pro", "gemini-10-flash"]) {
      expect(isGemini4PlusModel(id), id).toBe(true);
    }
  });

  it("leaves an earlier Gemini out", () => {
    for (const id of ["gemini-3.5-flash-lite", "gemini-3.8-flash", "gemini-2.5-flash", "gemma-4-31b-it", "", null]) {
      expect(isGemini4PlusModel(id), String(id)).toBe(false);
    }
  });

  it("keeps the exact gemini-4 predicate beside it", () => {
    expect(isGemini4Model("gemini-4-hydrogen")).toBe(true);
    expect(isGemini4Model("gemini-40")).toBe(false);
  });
});

describe("extractThinking: a disabled thinking control", () => {
  it("reads a boolean `thinking: false` as no thinking", () => {
    expect(extractThinking({ thinking: false })).toEqual({ mode: "none" });
    expect(extractThinking({ thinking: false }, GEMINI4, "gemini")).toEqual({ mode: "none" });
  });

  it("leaves the object-shaped disable control alone", () => {
    expect(extractThinking({ thinking: { type: "disabled" } })).toEqual({ mode: "none" });
  });
});

describe("extractThinking: an explicit control outranks output_config.effort on Gemini 4", () => {
  it("keeps an explicit level", () => {
    expect(extractThinking({ output_config: { effort: "high" }, thinkingLevel: "medium" }, GEMINI4, "gemini"))
      .toEqual({ mode: "level", level: "medium" });
    expect(extractThinking({
      output_config: { effort: "high" },
      generationConfig: { thinkingConfig: { thinkingLevel: "medium" } },
    }, GEMINI4, "gemini")).toEqual({ mode: "level", level: "medium" });
  });

  it("keeps an explicit budget", () => {
    expect(extractThinking({
      output_config: { effort: "high" },
      thinking: { type: "enabled", budget_tokens: 4096 },
    }, GEMINI4, "gemini")).toEqual({ mode: "budget", budget: 4096 });
  });

  it("keeps the budget_tokens 0 sentinel", () => {
    expect(extractThinking({
      output_config: { effort: "high" },
      thinking: { type: "enabled", budget_tokens: 0 },
    }, GEMINI4, "gemini")).toEqual({ mode: "auto" });
  });

  it("still honours output_config.effort on its own", () => {
    expect(extractThinking({ output_config: { effort: "high" } }, GEMINI4, "gemini"))
      .toEqual({ mode: "level", level: "high" });
  });
});

describe("extractThinking: an earlier Gemini stays on reasoning_effort", () => {
  it("ignores the OpenAI-shaped output_config.effort on Gemini 3.5", () => {
    expect(extractThinking({ output_config: { effort: "high" } }, GEMINI35, "gemini")).toBeNull();
  });

  it("reads reasoning_effort instead", () => {
    expect(extractThinking({ output_config: { effort: "high" }, reasoning_effort: "low" }, GEMINI35, "gemini"))
      .toEqual({ mode: "level", level: "low" });
  });

  it("keeps an explicit level", () => {
    expect(extractThinking({ output_config: { effort: "high" }, thinkingLevel: "medium" }, GEMINI35, "gemini"))
      .toEqual({ mode: "level", level: "medium" });
  });
});

describe("extractThinking: every other target keeps its current handling", () => {
  it("keeps the Claude-native output_config.effort control", () => {
    expect(extractThinking({ output_config: { effort: "high" } }, CLAUDE, "anthropic"))
      .toEqual({ mode: "level", level: "high" });
    expect(extractThinking({ output_config: { effort: "none" } }, CLAUDE, "anthropic"))
      .toEqual({ mode: "none" });
  });

  it("keeps output_config.effort on a budget-based Gemini", () => {
    expect(extractThinking({ output_config: { effort: "none" } }, GEMINI25, "gemini"))
      .toEqual({ mode: "none" });
  });
});

describe("translateRequest: Gemini 4 thinking intent", () => {
  it("honours a disabled Claude thinking control", () => {
    expect(thinkingConfig(FORMATS.CLAUDE, GEMINI4, { thinking: false }))
      .toEqual({ thinkingLevel: "low", includeThoughts: false });
    expect(thinkingConfig(FORMATS.CLAUDE, GEMINI4, { thinking: { type: "disabled" } }))
      .toEqual({ thinkingLevel: "low", includeThoughts: false });
  });

  it("prefers an explicit level over output_config.effort", () => {
    expect(thinkingConfig(FORMATS.OPENAI, GEMINI4, {
      output_config: { effort: "high" },
      thinkingLevel: "medium",
    })).toEqual({ thinkingLevel: "medium", includeThoughts: true });
  });

  it("still applies output_config.effort", () => {
    expect(thinkingConfig(FORMATS.OPENAI, GEMINI4, { output_config: { effort: "high" } }))
      .toEqual({ thinkingLevel: "high", includeThoughts: true });
  });
});

describe("translateRequest: Gemini 3.5 keeps the earlier reasoning-only behaviour", () => {
  it("ignores the OpenAI-shaped output_config.effort", () => {
    expect(thinkingConfig(FORMATS.OPENAI, GEMINI35, { output_config: { effort: "high" } })).toBeUndefined();
  });

  it("uses reasoning_effort", () => {
    expect(thinkingConfig(FORMATS.OPENAI, GEMINI35, {
      output_config: { effort: "high" },
      reasoning_effort: "low",
    })).toEqual({ thinkingLevel: "low", includeThoughts: true });
  });
});

describe("translateRequest: a budget-based Gemini keeps output_config.effort", () => {
  it("still switches thinking off for effort none", () => {
    expect(thinkingConfig(FORMATS.CLAUDE, GEMINI25, { output_config: { effort: "none" } }))
      .toEqual({ thinkingBudget: 0, includeThoughts: false });
  });
});
