import { describe, expect, it } from "vitest";
import { FREE_MODEL_BUDGETS } from "../../open-sse/config/freeModelCatalog.data.js";
import { RETIRED_FREE_ROWS } from "../../open-sse/config/freeModelCatalog.retired.data.js";
import { isFreeModel, providerHasFreeModels } from "../../open-sse/config/freeModelCatalog.js";
import byteplus from "../../open-sse/providers/registry/byteplus.js";
import nara from "../../open-sse/providers/registry/nara.js";
import xkiro from "../../open-sse/providers/registry/xkiro.js";
import openrouter from "../../open-sse/providers/registry/openrouter.js";

// Literal source snapshot, OmniRoute #21435 head 3bf2bcf3b4ad9c5540d4acbdb6be516b80dfd349.
const activeIds = {
  "byteplus": [
    "dola-seed-2-1-turbo-260628",
    "seed-2-0-lite-260428",
    "seed-2-0-mini-260428",
    "seed-2-0-code-preview-260328",
    "seed-2-0-pro-260328",
    "deepseek-v4-1-flash-economy-261017",
    "deepseek-v4-1-flash-261017",
    "deepseek-v4-1-flash-260910",
    "deepseek-v4-pro-ga-260813",
    "deepseek-v4-flash-ga-260731",
    "deepseek-v4-flash-260425",
    "deepseek-v4-pro-260425",
    "glm-5-3-flash-260828",
    "glm-5-2-260617"
  ],
  "nara": [
    "agnes-2.5-flash"
  ],
  "xkiro": [
    "qwen/qwen3-vl-plus:free",
    "sensenova/sensenova-6.8-flash-lite",
    "qwen/qwen3.5-flash:free",
    "qwen/qwen3.6-plus:free",
    "qwen/qwen3.5-397b-a17b:free",
    "qwen/qwen3.5-omni-flash:free",
    "qwen/qwen3.7-plus:free",
    "qwen/qwen3.6-max-preview:free",
    "qwen/qwen3.5-plus:free",
    "qwen/qwen3.5-omni-plus:free",
    "qwen/qwen3.8-max:free",
    "qwen/qwen3.7-max:free",
    "qwen/qwen3.6-27b:free",
    "qwen/qwen3.6-35b-a3b:free",
    "qwen/qwen3-max:free",
    "qwen/qwen3-coder-plus:free",
    "qwen/qwen-plus-2025-07-28:free",
    "qwen/qwen3-omni-flash:free",
    "cohere/aya-expanse-32b",
    "cohere/aya-vision-32b",
    "cohere/command-a",
    "cohere/command-a-plus",
    "cohere/command-a-reasoning",
    "cohere/command-a-translate",
    "cohere/command-a-vision",
    "cohere/command-r-08-2024",
    "cohere/command-r-plus-08-2024",
    "cohere/command-r7b-12-2024",
    "cohere/north-mini-code",
    "cohere/north-small-translate",
    "cohere/tiny-aya-earth",
    "cohere/tiny-aya-fire",
    "cohere/tiny-aya-global",
    "cohere/tiny-aya-water",
    "qwen/qwen3.7-flash:free",
    "qwen/qwen3.8-max-preview:free",
    "qwen/qwen3.8-omni-flash:free",
    "stealth/big-pickle"
  ],
  "openrouter": [
    "google/gemma-4-31b-it:free",
    "baidu/ernie-5.5-flash-preview:free",
    "google/gemma-4-26b-a4b-it:free",
    "liquid/lfm-3-1.7b:free",
    "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
    "nvidia/nemotron-3-ultra-550b-a55b:free",
    "nvidia/nemotron-3.5-lightning:free",
    "nvidia/nemotron-3.5-super-vl:free",
    "particle-ai/particle-1:free",
    "recursive/flint-v1.0:free"
  ]
};
const retiredMistral = [
  "mistralai/codestral-2508",
  "mistralai/devstral-medium",
  "mistralai/ministral-14b",
  "mistralai/ministral-3b",
  "mistralai/ministral-8b",
  "mistralai/mistral-large-2512",
  "mistralai/mistral-medium-3.5",
  "mistralai/mistral-small-2603"
];
const rows = (provider) => FREE_MODEL_BUDGETS.filter((r) => r.provider === provider);
const active = (provider) => rows(provider).filter((r) => r.freeType !== "discontinued");

// Same conservative pool accounting as the existing recurring-allowance evidence test.
function totals(entries) {
  const pools = new Map();
  for (const r of entries.filter((r) => r.freeType !== "discontinued")) {
    const key = r.provider + "/" + r.poolKey;
    const previous = pools.get(key) || { monthly: 0, credit: 0 };
    pools.set(key, { monthly: Math.max(previous.monthly, r.monthlyTokens), credit: Math.max(previous.credit, r.creditTokens) });
  }
  return [...pools.values()].reduce((sum, p) => ({ monthly: sum.monthly + p.monthly, credit: sum.credit + p.credit }), { monthly: 0, credit: 0 });
}

describe("current provider catalog quotas, OmniRoute #21435", () => {
  it.each([
    ["byteplus", 14, "byteplus", 0, 500000, "one-time-initial"],
    ["nara", 1, "nara-free", 210000000, 0, "recurring-daily"],
    ["xkiro", 38, "xkiro-free", 15000000, 0, "recurring-daily"],
    ["openrouter", 10, "openrouter-free", 1200000, 0, "recurring-daily"],
  ])("pins %s IDs, independent credit and recurring counters, and pool", (provider, count, poolKey, monthlyTokens, creditTokens, freeType) => {
    expect(active(provider).map((r) => r.modelId).sort()).toEqual([...activeIds[provider]].sort());
    expect(active(provider)).toHaveLength(count);
    for (const r of active(provider)) {
      expect(r).toMatchObject({ poolKey, monthlyTokens, creditTokens, freeType, tos: "caution" });
      expect(isFreeModel(provider, { id: r.modelId })).toBe(true);
      expect(isFreeModel(provider, { id: r.modelId, pricing: { prompt: "1", completion: "1" } })).toBe(false);
    }
    expect(providerHasFreeModels(provider)).toBe(true);
    expect(totals(rows(provider))).toEqual({ monthly: monthlyTokens, credit: creditTokens });
  });

  it("keeps the exact nine new OpenRouter IDs in one existing pool", () => {
    const nine = [
  "baidu/ernie-5.5-flash-preview:free",
  "google/gemma-4-26b-a4b-it:free",
  "liquid/lfm-3-1.7b:free",
  "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
  "nvidia/nemotron-3-ultra-550b-a55b:free",
  "nvidia/nemotron-3.5-lightning:free",
  "nvidia/nemotron-3.5-super-vl:free",
  "particle-ai/particle-1:free",
  "recursive/flint-v1.0:free"
];
    expect(nine).toHaveLength(9);
    expect(active("openrouter").filter((r) => r.modelId !== "google/gemma-4-31b-it:free").map((r) => r.modelId).sort()).toEqual([...nine].sort());
    for (const id of nine) expect(openrouter.models.some((m) => m.id === id)).toBe(true);
    expect(totals(active("openrouter"))).toEqual({ monthly: 1200000, credit: 0 });
  });

  it("pins the exact twenty source-added xKiro IDs", () => {
    const added = [
  "cohere/aya-expanse-32b",
  "cohere/aya-vision-32b",
  "cohere/command-a",
  "cohere/command-a-plus",
  "cohere/command-a-reasoning",
  "cohere/command-a-translate",
  "cohere/command-a-vision",
  "cohere/command-r-08-2024",
  "cohere/command-r-plus-08-2024",
  "cohere/command-r7b-12-2024",
  "cohere/north-mini-code",
  "cohere/north-small-translate",
  "cohere/tiny-aya-earth",
  "cohere/tiny-aya-fire",
  "cohere/tiny-aya-global",
  "cohere/tiny-aya-water",
  "qwen/qwen3.7-flash:free",
  "qwen/qwen3.8-max-preview:free",
  "qwen/qwen3.8-omni-flash:free",
  "stealth/big-pickle"
];
    expect(added).toHaveLength(20);
    expect(active("xkiro").filter((r) => added.includes(r.modelId)).map((r) => r.modelId).sort()).toEqual([...added].sort());
    for (const registry of [byteplus, nara, xkiro]) expect(registry.hasFree).toBe(true);
  });

  it("records eligibility and hard-stop metadata separately", () => {
    for (const r of active("byteplus")) {
      expect(r.gates).toEqual(["kyc", "new-accounts-only"]);
      expect(r.hardStopGuaranteed).toBeUndefined();
    }
    expect(active("nara")[0].gates).toEqual(["telegram"]);
    expect(active("nara")[0].hardStopGuaranteed).toBeUndefined();
    for (const r of active("xkiro")) {
      expect(r.gates).toBeUndefined();
      expect(r.hardStopGuaranteed).toBe(true);
    }
  });

  it("pins eight newly retired Mistral IDs and their literal history", () => {
    expect(rows("xkiro").filter((r) => r.modelId.startsWith("mistralai/")).map((r) => r.modelId).sort()).toEqual(retiredMistral);
    for (const modelId of retiredMistral) {
      expect(rows("xkiro").find((r) => r.modelId === modelId)).toMatchObject({ monthlyTokens: 0, creditTokens: 0, freeType: "discontinued" });
      expect(isFreeModel("xkiro", { id: modelId })).toBe(false);
      expect(RETIRED_FREE_ROWS.find((r) => r.provider === "xkiro" && r.modelId === modelId)).toEqual({ provider: "xkiro", modelId, poolKey: "xkiro-free", lastListedMonthlyTokens: 15000000, retiredAt: "2026-11-27", reason: "id-retired", evidence: "api-public https://api.xkiro.com/v1/models (2026-11-27) — the ID is absent from the public model list" });
    }
    expect(RETIRED_FREE_ROWS.some((r) => r.provider === "nara" && r.modelId === "agnes-2.5-flash")).toBe(false);
    expect(rows("nara").filter((r) => r.freeType === "discontinued").map((r) => r.modelId).sort()).toEqual([
  "agnes-2.0-flash",
  "laguna-s-2.1",
  "minimax-m3-free",
  "mistral-large",
  "mistral-medium-3-5",
  "qwen3.8-27b",
  "stepfun-3.7-flash"
]);
    expect(rows("xkiro").filter((r) => r.freeType === "discontinued").map((r) => r.modelId).sort()).toEqual([
  "deepseek/deepseek-chat-v3.1",
  "deepseek/deepseek-v3.2",
  "deepseek/deepseek-v4-flash",
  "deepseek/deepseek-v4-pro",
  "minimax/minimax-m2.1-highspeed:free",
  "minimax/minimax-m2.1:free",
  "minimax/minimax-m2.5-highspeed:free",
  "minimax/minimax-m2.5:free",
  "minimax/minimax-m2.7-highspeed:free",
  "minimax/minimax-m2.7:free",
  "minimax/minimax-m2:free",
  "minimax/minimax-m3:free",
  "mistralai/codestral-2508",
  "mistralai/devstral-medium",
  "mistralai/ministral-14b",
  "mistralai/ministral-3b",
  "mistralai/ministral-8b",
  "mistralai/mistral-large-2512",
  "mistralai/mistral-medium-3.5",
  "mistralai/mistral-small-2603",
  "sensenova/sensenova-6.7-flash-lite"
]);
    for (const provider of ["nara", "xkiro"]) {
      const history = RETIRED_FREE_ROWS.filter((r) => r.provider === provider);
      expect(history.map((r) => r.modelId).sort()).toEqual(rows(provider).filter((r) => r.freeType === "discontinued").map((r) => r.modelId).sort());
    }
  });

  it("does not multiply provider totals and keeps IDs unique", () => {
    const selected = FREE_MODEL_BUDGETS.filter((r) => Object.hasOwn(activeIds, r.provider));
    expect(totals(selected)).toEqual({ monthly: 226200000, credit: 500000 });
    for (const p of Object.keys(activeIds)) expect(new Set(rows(p).map((r) => r.modelId)).size).toBe(rows(p).length);
    for (const registry of [byteplus, nara, xkiro, openrouter]) {
      expect(new Set(registry.models.map((m) => m.id)).size).toBe(registry.models.length);
      for (const id of activeIds[registry.id]) expect(registry.passthroughModels || registry.models.some((m) => m.id === id)).toBe(true);
    }
  });

  it("preserves LLM7's literal historical allowance without active offers", () => {
    expect(providerHasFreeModels("llm7")).toBe(false);
    expect(RETIRED_FREE_ROWS.filter((r) => r.provider === "llm7")).toEqual([{
      provider: "llm7", modelId: "gpt-4o-mini-2024-07-18", poolKey: "llm7-free", lastListedMonthlyTokens: 3000000, retiredAt: "2026-11-23", reason: "unverifiable", evidence: "https://docs.llm7.io/limits listed 100,000 tokens per 24 hours on 2026-11-18 and answered 404 on 2026-11-23",
    }]);
    for (const r of rows("llm7")) expect(r).toMatchObject({ monthlyTokens: 0, creditTokens: 0, freeType: "discontinued" });
  });
});
