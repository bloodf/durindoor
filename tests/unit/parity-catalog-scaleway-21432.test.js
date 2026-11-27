import { describe, expect, it } from "vitest";
import { FREE_MODEL_BUDGETS } from "../../open-sse/config/freeModelCatalog.data.js";
import { RETIRED_FREE_ROWS } from "../../open-sse/config/freeModelCatalog.retired.data.js";
import { isFreeModel, providerHasFreeModels } from "../../open-sse/config/freeModelCatalog.js";
import scaleway from "../../open-sse/providers/registry/scaleway.js";

describe("Scaleway signup offer from OmniRoute #21432", () => {
  const ids = ["qwen3-235b-a22b-instruct-2507", "mistral-small-3.2-24b-instruct-2506", "gpt-oss-120b"];
  const removed = ["llama-3.1-70b-instruct", "llama-3.1-8b-instruct", "deepseek-v3-0324"];

  it("records one shared signup pool with a payment-method gate", () => {
    const rows = FREE_MODEL_BUDGETS.filter((row) => row.provider === "scaleway");
    expect(rows.map((row) => row.modelId)).toEqual(ids);
    for (const row of rows) {
      expect(row).toMatchObject({ monthlyTokens: 0, creditTokens: 1000000, freeType: "one-time-initial", poolKey: "scaleway", tos: "ok", gates: ["card"] });
    }
    expect(RETIRED_FREE_ROWS.filter((row) => row.provider === "scaleway")).toEqual([]);
  });

  it("classifies active rows and honors explicit pricing for removed offers", () => {
    expect(providerHasFreeModels("scaleway")).toBe(true);
    for (const id of ids) {
      expect(isFreeModel("scaleway", { id })).toBe(true);
      expect(isFreeModel("scaleway", { id, pricing: { prompt: 1, completion: 1 } })).toBe(false);
    }
    for (const id of removed) expect(isFreeModel("scaleway", { id })).toBe(false);
    expect(isFreeModel("scaleway", { id: removed[0], pricing: { prompt: 0, completion: 0 } })).toBe(true);
    expect(providerHasFreeModels("deepinfra")).toBe(false);
    expect(isFreeModel("deepinfra", { id: "openai/gpt-oss-120b" })).toBe(false);
  });

  it("preserves registry models and unrelated current and historical pools", () => {
    expect(scaleway.models.map((model) => model.id)).toEqual([
      "qwen3-235b-a22b-instruct-2507", "mistral-small-3.2-24b-instruct-2506", "deepseek-v3-0324", "gpt-oss-120b",
      "glm-5.2", "deepseek-v4-flash-0731", "qwen3.8-27b", "qwen3.6-35b-a3b", "qwen3.5-397b-a17b",
      "llama-3.3-70b-instruct", "mistral-medium-3.5-128b",
    ]);
    expect(FREE_MODEL_BUDGETS.find((row) => row.provider === "nara" && row.modelId === "agnes-2.5-flash")).toMatchObject({ monthlyTokens: 210000000, creditTokens: 0, poolKey: "nara-free" });
    expect(FREE_MODEL_BUDGETS.find((row) => row.provider === "byteplus" && row.modelId === "dola-seed-2-1-turbo-260628")).toMatchObject({ monthlyTokens: 0, creditTokens: 500000, poolKey: "byteplus" });
    expect(RETIRED_FREE_ROWS.filter((row) => row.provider === "llm7")).toMatchObject([{ poolKey: "llm7-free", lastListedMonthlyTokens: 3000000 }]);
  });
});
