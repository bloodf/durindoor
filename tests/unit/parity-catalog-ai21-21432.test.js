import { describe, expect, it } from "vitest";
import { FREE_MODEL_BUDGETS } from "../../open-sse/config/freeModelCatalog.data.js";
import { RETIRED_FREE_ROWS } from "../../open-sse/config/freeModelCatalog.retired.data.js";
import { isFreeModel, providerHasFreeModels } from "../../open-sse/config/freeModelCatalog.js";
import ai21 from "../../open-sse/providers/registry/ai21.js";

// OmniRoute #21432, implementation a521b745ebc1af667285ae66dbb96bc2729d3287.
describe("AI21 trial catalog", () => {
  const rows = FREE_MODEL_BUDGETS.filter((row) => row.provider === "ai21");

  it("records both trial models in one pool without inventing a token budget", () => {
    expect(rows.map((row) => row.modelId)).toEqual(["jamba-large-1.7", "jamba-mini-2"]);
    expect(ai21.models.map((model) => model.id)).toEqual(["jamba-large-1.7", "jamba-mini-2"]);
    for (const row of rows) {
      expect(row).toMatchObject({ monthlyTokens: 0, creditTokens: 0, freeType: "one-time-initial", poolKey: "ai21", tos: "avoid", gates: ["new-accounts-only"] });
    }
    expect(new Set(rows.map((row) => row.poolKey))).toEqual(new Set(["ai21"]));
    expect(RETIRED_FREE_ROWS.filter((row) => row.provider === "ai21")).toEqual([]);
  });

  it("classifies active trial rows and excludes discontinued catalog entries", () => {
    expect(providerHasFreeModels("ai21")).toBe(true);
    expect(isFreeModel("ai21", { id: "jamba-large-1.7" })).toBe(true);
    expect(isFreeModel("ai21", { id: "jamba-mini-2" })).toBe(true);
    expect(isFreeModel("ai21", { id: "jamba-mini-2", pricing: { prompt: 1, completion: 1 } })).toBe(false);
    expect(isFreeModel("api-airforce", { id: "x-ai/grok-2-1212" })).toBe(false);
  });

  it("preserves unrelated current and historical shared pools", () => {
    expect(FREE_MODEL_BUDGETS.find((row) => row.provider === "nara" && row.modelId === "agnes-2.5-flash")).toMatchObject({ monthlyTokens: 210000000, creditTokens: 0, poolKey: "nara-free" });
    expect(FREE_MODEL_BUDGETS.find((row) => row.provider === "byteplus" && row.modelId === "dola-seed-2-1-turbo-260628")).toMatchObject({ monthlyTokens: 0, creditTokens: 500000, poolKey: "byteplus" });
    expect(RETIRED_FREE_ROWS.filter((row) => row.provider === "llm7")).toMatchObject([{ poolKey: "llm7-free", lastListedMonthlyTokens: 3000000 }]);
  });
});
