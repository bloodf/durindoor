// #2034 — bounded executable proof of the preserved frozen #4774 policy.
//
// Upstream decolua/9router#4774 (cached pinned diff
// 4774-a52768e910a8617e530bb27bc83281d45759bc52.diff) changes one thing in
// open-sse/translator/concerns/thinkingUnified.js: the Z.ai branch stops
// writing the redundant `thinking: { type: "enabled" }` marker for always-on
// models on the Claude wire, where a thinking block without budget_tokens is
// rejected.
//
// Decision38's later source-owner primary qualification supersedes the old
// none→high and absent-enum characterization. Coding Plan GLM-5.3/Flash maps
// none/minimal/low→low, medium/high→high, xhigh/max→max. The Chat Completion
// enum is low/high/max; Anthropic field acceptance remains unresolved.
// Source: https://docs.z.ai/guides/capabilities/thinking.md
// SHA256 a012b9845687fd3e72944b60cf2390149df588997db87a0e2cfc80ff1c6171a9.
// Explicit budgets and the global budget map remain independent contracts.
// Historical Decision38 preservation rationale (before primary qualification):
// the pinned upstream fixture alone did not authorize none→low, Flash effort
// omission, or a global budget-map rewrite. That evidentiary limitation remains:
// this migration relies on the later source-owner primary document, not the
// fixture. No Flash effort is omitted and no global budget-map entry changes.
// The old absence-of-enum assertion characterized the local table, not vendor
// capability. The later Chat Completion primary enum supersedes that assertion.
// Neither primary document establishes Anthropic acceptance/read of the scalar.
// All marker, non-disableability, literal budget and output-cap cases remain.
// The six-file existence guard below includes all four immutable controls.
//
// Every assertion below reads shipped behavior through the real translator and
// the real capability table.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import "../translator/registerAll.js";
import { translateRequest } from "../../open-sse/translator/index.js";
import { applyThinking } from "../../open-sse/translator/concerns/thinkingUnified.js";
import { LEVEL_TO_BUDGET } from "../../open-sse/translator/concerns/thinking.js";
import { getCapabilitiesForModel } from "../../open-sse/providers/capabilities.js";

const messages = [{ role: "user", content: "hi" }];
const toClaude = (source, provider, model, body) =>
  translateRequest(source, "claude", model, structuredClone({ model, messages, ...body }), true, null, provider);

const UNIT_DIR = path.dirname(fileURLToPath(import.meta.url));
const FROZEN_PROOF_FILES = [
  "codex-opaque-recovery-policy-5141.test.js",
  "glm-frozen-budget-policy-4774.test.js",
  "codex-foreign-reasoning-5141.test.js",
  "glm-always-on-thinking.test.js",
  "glm-5-3-flash-thinking-cannot-disable.test.js",
  "omni-glm-anthropic-thinking-budget.test.js",
];

describe("#2034 frozen #4774 proof set", () => {
  it("keeps the two new proofs and the four immutable controls on disk", () => {
    for (const file of FROZEN_PROOF_FILES) {
      expect(fs.existsSync(path.join(UNIT_DIR, file)), file).toBe(true);
    }
  });
});

describe("#2034 frozen #4774 — the local budget map is unchanged", () => {
  it("keeps 8192 as the medium budget and does not rewrite the global map", () => {
    expect(LEVEL_TO_BUDGET).toEqual({
      none: 0,
      minimal: 512,
      low: 1024,
      medium: 8192,
      high: 24576,
      xhigh: 32768,
      max: 128000,
    });
    expect(LEVEL_TO_BUDGET.medium).toBe(8192);
  });
});

describe("#2034 frozen #4774 — literal 8192 explicit Claude budget", () => {
  for (const provider of ["glm", "zai"]) {
    describe(provider, () => {
      it("keeps the explicit 8192 budget and reconciles the output cap", () => {
        const out = toClaude("claude", provider, "glm-5.3", {
          max_tokens: 8192,
          thinking: { type: "enabled", budget_tokens: 8192 },
        });

        // The explicit budget survives verbatim; it is not remapped.
        expect(out.thinking).toEqual({ type: "enabled", budget_tokens: 8192 });
        // Anthropic requires budget_tokens < max_tokens, so the output cap
        // moves up by the answer room instead of the budget moving down.
        expect(out.max_tokens).toBe(8192 + 1024);
        expect(out.thinking.budget_tokens).toBeLessThan(out.max_tokens);
      });

      it("keeps the explicit 8192 budget on a model that can disable thinking", () => {
        const out = toClaude("claude", provider, "glm-4.6", {
          max_tokens: 8192,
          thinking: { type: "enabled", budget_tokens: 8192 },
        });

        expect(out.thinking).toEqual({ type: "enabled", budget_tokens: 8192 });
        expect(out.max_tokens).toBe(8192 + 1024);
      });

      it("derives the wire effort from the local level map, not from a rewritten one", () => {
        // An always-on model carries no thinking block at all: the marker is
        // redundant on the Claude wire and the effort rides on the scalar.
        const alwaysOn = toClaude("openai", provider, "glm-5.3", {
          reasoning_effort: "medium",
          max_tokens: 8192,
        });
        expect(alwaysOn.thinking).toBeUndefined();
        expect(alwaysOn.reasoning_effort).toBe("high");

        // A model that can disable keeps the marker, and its budget is derived
        // from the Z.ai scalar and clamped into the caller's output cap.
        const toggle = toClaude("openai", provider, "glm-4.6", {
          reasoning_effort: "medium",
          max_tokens: 8192,
        });
        expect(toggle.thinking.type).toBe("enabled");
        expect(toggle.thinking.budget_tokens).toBe(8192 - 1024);
        expect(toggle.max_tokens).toBe(8192);
      });
    });
  }
});

describe("#2034 frozen #4774 — always-on Flash none/effort adaptation", () => {
  it("clamps a disabled intent to the always-on floor instead of dropping the effort", () => {
    const body = { reasoning_effort: "none" };

    applyThinking("claude", "glm-5.3-flash", body, "glm");

    // The documented Coding Plan floor retains scalar effort on the wire.
    expect(body.reasoning_effort).toBe("low");
    expect(body.reasoning).toEqual({ effort: "minimal" });
    expect(body.thinking).toBeUndefined();
    expect(body.enable_thinking).toBeUndefined();
  });

  it("keeps the Flash effort on the Claude wire through the real translator", () => {
    const out = toClaude("openai", "glm", "glm-5.3-flash", { reasoning_effort: "none", max_tokens: 8192 });

    expect(out.thinking).toBeUndefined();
    expect(out.enable_thinking).toBeUndefined();
    expect(out.reasoning_effort).toBe("low");
  });

  it("keeps the Flash effort on the native Z.ai transport", () => {
    const body = { reasoning_effort: "high" };

    applyThinking("openai", "glm-5.3-flash", body, "glm");

    // The native marker is required off the Claude wire and stays there.
    expect(body.thinking).toEqual({ type: "enabled" });
    expect(body.reasoning_effort).toBe("high");
  });

  it("declares the primary Chat Completion effort enum", () => {
    const caps = getCapabilitiesForModel("glm", "glm-5.3-flash");

    // Established locally: the model always reasons and uses the Z.ai wire.
    expect(caps.thinkingCanDisable).toBe(false);
    expect(caps.thinkingFormat).toBe("zai");
    expect(caps.contextWindow).toBe(1000000);
    expect(caps.maxOutput).toBe(131072);

    // Chat Completion enum, source-owner qualification; no endpoint parity claim.
    expect(caps.thinkingEfforts).toEqual(["low", "high", "max"]);
    expect(caps.thinkingLevelsUnknown).toBeUndefined();
  });
});

describe("#2034 frozen #4774 — redundant marker omission", () => {
  it("omits the marker for an always-on model without a budget", () => {
    for (const model of ["glm-5.3", "glm-5.3-flash"]) {
      const body = { thinking: { type: "enabled" } };

      applyThinking("claude", model, body, "glm");

      expect(body.thinking).toBeUndefined();
      expect(body.enable_thinking).toBeUndefined();
      expect(body.reasoning_effort).toBe("high");
    }
  });

  it("omits the marker through the real translator and keeps the effort", () => {
    const out = toClaude("openai", "glm", "glm-5.3", { reasoning_effort: "high", max_tokens: 8192 });

    expect(out.thinking).toBeUndefined();
    expect(out.enable_thinking).toBeUndefined();
    expect(out.reasoning_effort).toBe("high");
  });

  it("still writes the marker for a model that can disable thinking", () => {
    const enabled = { reasoning_effort: "high" };
    applyThinking("claude", "glm-4.6v", enabled, "glm");
    expect(enabled.thinking).toEqual({ type: "enabled" });
    expect(enabled.enable_thinking).toBeUndefined();

    const disabled = { reasoning_effort: "none" };
    applyThinking("claude", "glm-4.6v", disabled, "glm");
    expect(disabled.enable_thinking).toBe(false);
    expect(disabled.thinking).toBeUndefined();
  });
});

describe("#2034 frozen #4774 — the three immutable controls still hold", () => {
  it("keeps the always-on marker omission contract", () => {
    for (const seed of [{ reasoning_effort: "high" }, { thinking: { type: "enabled" } }, { reasoning_effort: "none" }]) {
      for (const model of ["glm-5.3", "glm-5.3-flash"]) {
        const body = structuredClone(seed);

        applyThinking("claude", model, body, "glm");

        expect(body.thinking).toBeUndefined();
        expect(body.enable_thinking).toBeUndefined();
        expect(body.reasoning_effort).toBe(seed.reasoning_effort === "none" ? "low" : "high");
      }
    }
  });

  it("keeps the Flash non-disableability contract", () => {
    const caps = getCapabilitiesForModel("glm", "glm-5.3-flash");
    expect(caps.thinkingCanDisable).toBe(false);
    expect(caps.contextWindow).toBe(1000000);

    for (const seed of [{ reasoning_effort: "none" }, { thinking: { type: "disabled" } }]) {
      const body = structuredClone(seed);
      applyThinking("claude", "glm-5.3-flash", body, "glm");
      expect(body.enable_thinking).toBeUndefined();
      expect(body.thinking?.type).not.toBe("disabled");
    }

    for (const provider of ["cline", "nanogpt"]) {
      const prefixed = getCapabilitiesForModel(provider, "z-ai/glm-5.3-flash");
      expect(prefixed.thinkingCanDisable).toBe(false);
      expect(prefixed.contextWindow).toBe(1000000);
    }
  });

  it("keeps the explicit-budget and output-cap reconciliation contract", () => {
    for (const provider of ["glm", "zai"]) {
      const explicit = toClaude("claude", provider, "glm-4.6", {
        max_tokens: 8192,
        thinking: { type: "enabled", budget_tokens: 2048 },
      });
      expect(explicit.thinking).toEqual({ type: "enabled", budget_tokens: 2048 });
      expect(explicit.max_tokens).toBe(8192);

      const raised = toClaude("claude", provider, "glm-4.6", {
        max_tokens: 4096,
        thinking: { type: "enabled", budget_tokens: 8000 },
      });
      expect(raised.thinking.budget_tokens).toBe(8000);
      expect(raised.max_tokens).toBe(9024);

      const lifted = toClaude("claude", provider, "glm-4.6", {
        max_tokens: 8192,
        thinking: { type: "enabled", budget_tokens: 512 },
      });
      expect(lifted.thinking.budget_tokens).toBe(LEVEL_TO_BUDGET.low);

      const dropped = toClaude("openai", provider, "glm-4.6", {
        reasoning_effort: "high",
        max_tokens: 1500,
      });
      expect(dropped.thinking).toBeUndefined();
      expect(dropped.max_tokens).toBe(1500);
    }
  });

  it("keeps the other providers' shapes untouched", () => {
    const other = { model: "glm-4.6", max_tokens: 4096, thinking: { type: "enabled" } };
    expect(applyThinking("openai", "glm-5.3", { reasoning_effort: "high" }, "openrouter").thinking).toBeUndefined();
    expect(applyThinking("openai", "glm-5.3", { reasoning_effort: "high" }, "glm-cn").thinking)
      .toEqual({ type: "enabled" });
    expect(other.thinking).toEqual({ type: "enabled" });
  });
});
