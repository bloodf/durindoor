import { describe, expect, it, vi } from "vitest";
import { canonicalizeUsage, extractUsage, normalizeUsage } from "../../open-sse/utils/usageTracking.js";
import { calculateCostFromTokens } from "../../open-sse/providers/pricing.js";
import { extractUsageFromResponse } from "../../open-sse/handlers/chatCore/requestDetail.js";

vi.mock("@/lib/usageDb.js", () => ({
  saveRequestUsage: vi.fn(), appendRequestLog: vi.fn(), saveRequestDetail: vi.fn(),
}));

const base = { prompt_tokens: 100, completion_tokens: 5, cache_read_input_tokens: 20 };
const expected = (creation) => ({
  prompt_tokens: 120 + creation, completion_tokens: 5, total_tokens: 125 + creation,
  cached_tokens: 20, cache_creation_input_tokens: creation,
});
const boundaries = {
  direct: (usage) => canonicalizeUsage(usage),
  normalized: (usage) => canonicalizeUsage(normalizeUsage(usage)),
  extraction: (usage) => canonicalizeUsage(extractUsage({ type: "message_start", message: {
    usage: { ...usage, input_tokens: usage.prompt_tokens, output_tokens: usage.completion_tokens },
  } })),
  nonstream: (usage) => canonicalizeUsage(extractUsageFromResponse({ usage })),
};

describe("canonical cache creation validation", () => {
  for (const [name, boundary] of Object.entries(boundaries)) {
    it.each([-5, -Infinity, NaN])(`${name}: invalid creation cannot reduce accounting (%s)`, (value) => {
      const actual = boundary({ ...base, cache_creation_input_tokens: value });
      expect(actual).toMatchObject({ prompt_tokens: 120, completion_tokens: 5, total_tokens: 125 });
      expect(actual.cache_creation_input_tokens ?? 0).toBe(0);
      expect(calculateCostFromTokens(actual, { input: 1, output: 2, cached: 0.5, cache_creation: 3 }))
        .toBeCloseTo(0.00012, 12);
    });
    it.each([0, 30, "0", "30"])(`${name}: retains valid canonical precedence (%s)`, (value) => {
      expect(boundary({ ...base, cache_creation_input_tokens: value, cache_creation_tokens: 70 }))
        .toMatchObject(expected(Number(value)));
    });
    it.each([null, undefined])(`${name}: nullish creation retains alias fallback (%s)`, (value) => {
      expect(boundary({ ...base, cache_creation_input_tokens: value, cache_creation_tokens: 30 }))
        // Native Claude extraction does not consume the OpenAI creation alias.
        .toMatchObject(expected(name === "extraction" ? 0 : 30));
    });
    it.each([-5, -Infinity, NaN])(`${name}: invalid canonical does not select alias (%s)`, (value) => {
      expect(boundary({ ...base, cache_creation_input_tokens: value, cache_creation_tokens: 70 }))
        .toMatchObject(expected(0));
    });
  }
  for (const [name, boundary] of Object.entries(boundaries).filter(([name]) => name !== "extraction")) {
    it.each([-5, -Infinity, NaN, 0, 30, "30"])(`${name}: inclusive creation remains a subset (%s)`, (value) => {
      const actual = boundary({ prompt_tokens: 100, completion_tokens: 5, total_tokens: 105,
        cached_tokens: 20, cache_creation_input_tokens: value,
        prompt_tokens_details: { cached_tokens: 20, cache_creation_tokens: 70 } });
      expect(actual).toMatchObject({ prompt_tokens: 100, completion_tokens: 5, total_tokens: 105,
        cached_tokens: 20, cache_creation_input_tokens: Number(value) >= 0 ? Number(value) : 0 });
      expect(canonicalizeUsage(actual)).toEqual(actual);
    });
  }
});
