import { describe, expect, it } from "vitest";
import { buildGeminiUsageMetadata } from "../../open-sse/translator/response/geminiUsageMetadata.js";

describe("Gemini usage totals from upstream token counts", () => {
  it.each([
    [{ prompt_tokens: 10, completion_tokens: 5 }, 15],
    [{ input_tokens: 10, output_tokens: 5 }, 15],
    [{ prompt_tokens: 10, completion_tokens: 5, total_tokens: 99 }, 99],
    [{ prompt_tokens: "10", completion_tokens: "5" }, 15],
    [{ prompt_tokens: 10, completion_tokens: 5, total_tokens: "99" }, 99],
    [{ prompt_tokens: true, input_tokens: "10", completion_tokens: -2, output_tokens: "5", total_tokens: "invalid" }, 15],
    [{ prompt_tokens: "Infinity", completion_tokens: {}, total_tokens: -1 }, 0],
    [{ prompt_tokens: 1.5, completion_tokens: NaN, total_tokens: Infinity }, 0],
    [{ prompt_tokens: 10, completion_tokens: 5, total_tokens: 0 }, 15],
  ])("normalizes counts and derives only missing/invalid totals: %j", (input, total) => {
    const result = buildGeminiUsageMetadata(input);
    expect(result.totalTokenCount).toBe(total);
    expect(Number.isInteger(result.promptTokenCount)).toBe(true);
    expect(Number.isInteger(result.candidatesTokenCount)).toBe(true);
    expect(result.promptTokenCount).toBeGreaterThanOrEqual(0);
    expect(result.candidatesTokenCount).toBeGreaterThanOrEqual(0);
  });

  it("counts reasoning only once when completion already includes it", () => {
    expect(buildGeminiUsageMetadata({ prompt_tokens: 10, completion_tokens: 8,
      completion_tokens_details: { reasoning_tokens: 3 } })).toEqual({
      promptTokenCount: 10, candidatesTokenCount: 5, thoughtsTokenCount: 3, totalTokenCount: 18,
    });
  });

  it("preserves the local additive-reasoning contract and cached input", () => {
    expect(buildGeminiUsageMetadata({ prompt_tokens: 10, completion_tokens: 8, total_tokens: 21,
      completion_tokens_details: { reasoning_tokens: 3 }, prompt_tokens_details: { cached_tokens: 4 } })).toEqual({
      promptTokenCount: 10, candidatesTokenCount: 8, thoughtsTokenCount: 3,
      cachedContentTokenCount: 4, totalTokenCount: 21,
    });
  });

  it("preserves absent usage and optional detail fields", () => {
    expect(buildGeminiUsageMetadata(null)).toBeNull();
    expect(buildGeminiUsageMetadata({})).toEqual({ promptTokenCount: 0, candidatesTokenCount: 0, totalTokenCount: 0 });
  });
});
