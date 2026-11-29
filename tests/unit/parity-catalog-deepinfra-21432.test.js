import { describe, expect, it } from "vitest";
import { FREE_MODEL_BUDGETS } from "../../open-sse/config/freeModelCatalog.data.js";
import { RETIRED_FREE_ROWS } from "../../open-sse/config/freeModelCatalog.retired.data.js";
import { isFreeModel, providerHasFreeModels } from "../../open-sse/config/freeModelCatalog.js";
import deepinfra from "../../open-sse/providers/registry/deepinfra.js";
import { DEEPINFRA_VIDEO_MODELS } from "../../open-sse/services/providerParity/native-deepinfra-video/config.js";
import { embeddingModels, rerankModels } from "../../open-sse/services/providerParity/native-deepinfra-embedding-rerank/config.js";

// OmniRoute #21432, implementation a521b745ebc1af667285ae66dbb96bc2729d3287.
describe("DeepInfra historical free offer", () => {
  const rows = FREE_MODEL_BUDGETS.filter((row) => row.provider === "deepinfra");
  const ids = [
    "anthropic/claude-4-opus", "anthropic/claude-4-sonnet", "openai/gpt-oss-120b", "openai/gpt-oss-20b",
    "google/gemma-4-31B-it", "google/gemma-4-26B-A4B-it", "nvidia/NVIDIA-Nemotron-3-Super-120B-A12B",
    "nvidia/Nemotron-3-Nano-Omni-30B-A3B-Reasoning", "meta-llama/Llama-4-Maverick-17B-128E-Instruct-FP8",
    "meta-llama/Llama-4-Scout-17B-16E-Instruct", "meta-llama/Llama-3.3-70B-Instruct-Turbo",
    "NousResearch/Hermes-3-Llama-3.1-405B", "deepseek-ai/DeepSeek-V4-Pro", "deepseek-ai/DeepSeek-V4-Flash",
    "zai-org/GLM-5.1", "moonshotai/Kimi-K2.6", "MiniMaxAI/MiniMax-M2.5", "Qwen/Qwen3.6-35B-A3B",
    "Qwen/Qwen3.5-397B-A17B", "Qwen/Qwen3.5-122B-A10B", "XiaomiMiMo/MiMo-V2.5-Pro", "XiaomiMiMo/MiMo-V2.5",
  ];

  it("retains the 22 historical models in one pool without a token allowance", () => {
    expect(rows.map((row) => row.modelId)).toEqual(ids);
    for (const row of rows) {
      expect(row).toMatchObject({ monthlyTokens: 0, creditTokens: 0, freeType: "discontinued", poolKey: "deepinfra", tos: "caution" });
    }
    expect(RETIRED_FREE_ROWS.filter((row) => row.provider === "deepinfra")).toEqual([]);
    expect(deepinfra).toMatchObject({ id: "deepinfra", passthroughModels: true, modelsFetcher: { url: "https://api.deepinfra.com/v1/openai/models", type: "openai" } });
    // Chat stays dynamic. Only the three qualified native catalogs are static.
    expect(deepinfra.models.filter(({ kind }) => !["video", "embedding", "rerank"].includes(kind))).toEqual([]);
    expect(deepinfra.models).toEqual([
      ...DEEPINFRA_VIDEO_MODELS.map(({ id, name }) => ({ id, name, kind: "video" })),
      ...embeddingModels.map(({ id, name, dimensions }) => ({ id, name, kind: "embedding", dimensions })),
      ...rerankModels.map(({ id, name }) => ({ id, name, kind: "rerank" })),
    ]);
  });

  it("excludes discontinued offers while honoring other free and paid evidence", () => {
    expect(providerHasFreeModels("deepinfra")).toBe(false);
    for (const id of ids) expect(isFreeModel("deepinfra", { id })).toBe(false);
    expect(isFreeModel("deepinfra", { id: ids[0], pricing: { prompt: 0, completion: 0 } })).toBe(true);
    expect(isFreeModel("deepinfra", { id: ids[0], pricing: { prompt: 1, completion: 1 } })).toBe(false);
    expect(providerHasFreeModels("ai21")).toBe(true);
    expect(isFreeModel("ai21", { id: "jamba-mini-2" })).toBe(true);
  });

  it("preserves unrelated current offers and LLM7 history", () => {
    expect(FREE_MODEL_BUDGETS.find((row) => row.provider === "nara" && row.modelId === "agnes-2.5-flash")).toMatchObject({ monthlyTokens: 210000000, creditTokens: 0, poolKey: "nara-free" });
    expect(FREE_MODEL_BUDGETS.find((row) => row.provider === "byteplus" && row.modelId === "dola-seed-2-1-turbo-260628")).toMatchObject({ monthlyTokens: 0, creditTokens: 500000, poolKey: "byteplus" });
    expect(RETIRED_FREE_ROWS.filter((row) => row.provider === "llm7")).toMatchObject([{ poolKey: "llm7-free", lastListedMonthlyTokens: 3000000 }]);
  });
});
