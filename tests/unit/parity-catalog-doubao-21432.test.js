import { describe, expect, it } from "vitest";
import { FREE_MODEL_BUDGETS } from "../../open-sse/config/freeModelCatalog.data.js";
import { RETIRED_FREE_ROWS } from "../../open-sse/config/freeModelCatalog.retired.data.js";
import { isFreeModel, providerHasFreeModels } from "../../open-sse/config/freeModelCatalog.js";
import doubao from "../../open-sse/providers/registry/doubao.js";

const ids = ["doubao-seed-2-1-pro-260915", "doubao-seed-2-1-lite-260915", "doubao-seed-2-1-turbo-260628"];

describe("Doubao catalog parity with OmniRoute #21432", () => {
  it("records the three model offers without inventing a token allowance", () => {
    const rows = FREE_MODEL_BUDGETS.filter((row) => row.provider === "doubao");
    expect(rows.map((row) => row.modelId)).toEqual(ids);
    for (const row of rows) expect(row).toMatchObject({ monthlyTokens: 0, creditTokens: 0, freeType: "one-time-initial", poolKey: "doubao", tos: "ambiguous", gates: ["region"] });
    expect(RETIRED_FREE_ROWS.filter((row) => row.provider === "doubao")).toEqual([]);
    expect(doubao.models.filter((model) => ids.includes(model.id)).map(({ id, contextLength }) => [id, contextLength])).toEqual([[ids[0], 1048576], [ids[1], 1048576], [ids[2], 262144]]);
    expect(doubao.models.some((model) => model.id === "doubao-pro-32k")).toBe(true);
  });

  it("classifies active offers and excludes the former offer", () => {
    expect(providerHasFreeModels("doubao")).toBe(true);
    for (const id of ids) expect(isFreeModel("doubao", { id })).toBe(true);
    expect(isFreeModel("doubao", { id: "doubao-pro-32k" })).toBe(false);
    expect(isFreeModel("deepinfra", { id: "anthropic/claude-4-opus" })).toBe(false);
  });

  it("preserves other offers and LLM7 history", () => {
    expect(FREE_MODEL_BUDGETS.find((row) => row.provider === "nara" && row.modelId === "agnes-2.5-flash")).toMatchObject({ monthlyTokens: 210000000, creditTokens: 0, poolKey: "nara-free" });
    expect(FREE_MODEL_BUDGETS.find((row) => row.provider === "byteplus" && row.modelId === "dola-seed-2-1-turbo-260628")).toMatchObject({ monthlyTokens: 0, creditTokens: 500000, poolKey: "byteplus" });
    expect(RETIRED_FREE_ROWS.filter((row) => row.provider === "llm7")).toMatchObject([{ poolKey: "llm7-free", lastListedMonthlyTokens: 3000000 }]);
  });
});
