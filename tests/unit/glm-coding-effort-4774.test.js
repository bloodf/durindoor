import { describe, expect, it } from "vitest";
import "../translator/registerAll.js";
import { applyThinking } from "../../open-sse/translator/concerns/thinkingUnified.js";
import { translateRequest } from "../../open-sse/translator/index.js";
import { getCapabilitiesForModel } from "../../open-sse/providers/capabilities.js";

// Source-owner qualification, Decision38 (2026-11-28):
// docs.z.ai/guides/capabilities/thinking.md
// SHA256 a012b9845687fd3e72944b60cf2390149df588997db87a0e2cfc80ff1c6171a9.
// Chat Completion evidence does not establish Anthropic endpoint acceptance.
const mapping = { none: "low", minimal: "low", low: "low", medium: "high", high: "high", xhigh: "max", max: "max" };
describe("#4774 Coding Plan scalar effort", () => {
  for (const provider of ["glm", "zai", "glm-cn"]) {
    for (const model of ["glm-5.3", "glm-5.3-flash"]) {
      it(`${provider}/${model} declares the primary Chat Completion enum`, () => {
        expect(getCapabilitiesForModel(provider, model).thinkingEfforts).toEqual(["low", "high", "max"]);
      });
      for (const [intent, expected] of Object.entries(mapping)) {
        for (const format of ["openai", "claude"]) {
          it(`${provider}/${model} ${format} ${intent} → ${expected}`, () => {
            const body = { reasoning_effort: intent };
            applyThinking(format, model, body, provider);
            expect(body.reasoning_effort).toBe(expected);
            const out = translateRequest("openai", format, model, {
              model, messages: [{ role: "user", content: "hi" }], reasoning_effort: intent, max_tokens: 8192,
            }, true, null, provider);
            expect(out.reasoning_effort).toBe(expected);
          });
        }
      }
      it(`${provider}/${model} preserves literal budget and output room`, () => {
        if (provider === "glm-cn") {
          const body = { thinking: { type: "enabled", budget_tokens: 8192 } };
          applyThinking("claude", model, body, provider);
          expect(body.thinking).toBeUndefined();
          return;
        }
        const out = translateRequest("claude", "claude", model, {
          model, messages: [{ role: "user", content: "hi" }], max_tokens: 8192,
          thinking: { type: "enabled", budget_tokens: 8192 },
        }, true, null, provider);
        expect(out.thinking.budget_tokens).toBe(8192);
        expect(out.max_tokens).toBe(9216);
      });
    }
  }
  it("preserves older scalar and Ark object effort", () => {
    for (const model of ["glm-4.6", "glm-5.2", "glm-5.3-future"]) {
      const body = { reasoning_effort: "low" };
      applyThinking("openai", model, body, "glm");
      expect(body.reasoning_effort).toBe("high");
      expect(body.reasoning).toEqual({ effort: "low" });
    }
    const body = { reasoning_effort: "low" };
    applyThinking("openai", "glm-5.3", body, "openrouter");
    expect(body.thinking).toBeUndefined();
    expect(body.reasoning_effort).toBe("low");
  });
});
