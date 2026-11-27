import { describe, expect, it } from "vitest";
import { FREE_MODEL_BUDGETS } from "../../open-sse/config/freeModelCatalog.data.js";
import { RETIRED_FREE_ROWS } from "../../open-sse/config/freeModelCatalog.retired.data.js";
import { isFreeModel, providerHasFreeModels } from "../../open-sse/config/freeModelCatalog.js";

const active = ["gemini-3.1-pro-preview", "gemini-3-flash-preview", "gemini-2.5-pro", "gemini-2.5-flash", "gemini-2.5-flash-lite"];
const ended = ["gemini-3.1-flash-lite", "gemini-3.7-flash", "gemini-3.6-flash", "gemini-3.5-flash", "gemini-3.5-flash-lite", "deepseek-ai/deepseek-v3.2-maas", "deepseek-ai/deepseek-v3.1-maas", "qwen/qwen3-next-80b-a3b-instruct-maas", "zai-org/glm-5-maas", "claude-opus-4-7", "claude-sonnet-4-6", "gemma-4-31b-it", "DeepSeek-V4-Flash", "DeepSeek-V4-Pro", "Qwen3.6-35B-A3B", "GLM-5.1-FP8"];

describe("Vertex offer parity with OmniRoute #21432", () => {
  const rows = FREE_MODEL_BUDGETS.filter((row) => row.provider === "vertex");
  it("records the shared Express pool and ended offers without token grants", () => {
    expect(rows.map((row) => row.modelId).sort()).toEqual([...active, ...ended].sort());
    for (const row of rows) {
      expect(row).toMatchObject({ monthlyTokens: 0, creditTokens: 0, poolKey: "vertex", tos: "caution", freeType: active.includes(row.modelId) ? "one-time-initial" : "discontinued" });
      if (active.includes(row.modelId)) expect(row.gates).toEqual(["new-accounts-only"]);
      else expect(row.gates).toBeUndefined();
    }
    expect(RETIRED_FREE_ROWS.filter((row) => row.provider === "vertex")).toEqual([]);
  });
  it("classifies active and discontinued offers and respects explicit pricing", () => {
    expect(providerHasFreeModels("vertex")).toBe(true);
    for (const id of active) expect(isFreeModel("vertex", { id })).toBe(true);
    for (const id of ended) expect(isFreeModel("vertex", { id })).toBe(false);
    expect(isFreeModel("vertex", { id: active[0], pricing: { prompt: 1, completion: 1 } })).toBe(false);
    expect(isFreeModel("vertex", { id: ended[0], pricing: { prompt: 0, completion: 0 } })).toBe(true);
  });
  it("preserves unrelated pools and LLM7 history", () => {
    expect(FREE_MODEL_BUDGETS.find((row) => row.provider === "nara" && row.modelId === "agnes-2.5-flash")).toMatchObject({ monthlyTokens: 210000000, poolKey: "nara-free" });
    expect(FREE_MODEL_BUDGETS.find((row) => row.provider === "byteplus" && row.modelId === "dola-seed-2-1-turbo-260628")).toMatchObject({ creditTokens: 500000, poolKey: "byteplus" });
    expect(RETIRED_FREE_ROWS.filter((row) => row.provider === "llm7")).toMatchObject([{ poolKey: "llm7-free", lastListedMonthlyTokens: 3000000 }]);
  });
});
