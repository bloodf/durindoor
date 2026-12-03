import { describe, expect, it, vi } from "vitest";
import { canonicalizeUsage, normalizeUsage, enrichUsageCost } from "../../open-sse/utils/usageTracking.js";
import { extractUsageFromResponse, saveUsageStats } from "../../open-sse/handlers/chatCore/requestDetail.js";
import { saveRequestUsage } from "@/lib/usageDb.js";
import { normalizeLedgerTokens } from "../../src/lib/db/helpers/ledgerTokens.js";
import { getCommittedTokenCount } from "../../src/lib/db/helpers/committedTokens.js";
import { calculateCostBreakdown, getPricingForModel } from "../../open-sse/providers/pricing.js";
import { chatCoreRuntime } from "../../src/sse/services/chatCoreRuntime.js";

vi.mock("@/lib/usageDb.js", () => ({
  saveRequestUsage: vi.fn(async () => {}), appendRequestLog: vi.fn(), saveRequestDetail: vi.fn(),
}));

const base = { prompt_tokens: 100, completion_tokens: 8, cached_tokens: 20 };
const expected = { prompt_tokens: 100, completion_tokens: 8, total_tokens: 108, cached_tokens: 20, cache_creation_input_tokens: 0 };
const locations = [
  ["flat", (value) => ({ cache_write_tokens: value })],
  ["Chat detail", (value) => ({ prompt_tokens_details: { cache_write_tokens: value } })],
  ["Responses detail", (value) => ({ input_tokens_details: { cache_write_tokens: value } })],
];

describe.each(locations)("inclusive write validation at %s", (_name, alias) => {
  it.each([-1, "30", 2.5, NaN, Infinity, -Infinity, {}, [], true, false, null, undefined])("ignores malformed alias %s through normalization and accounting", (value) => {
    const raw = { ...base, ...alias(value) };
    expect(canonicalizeUsage(raw)).toEqual(expected);
    expect(canonicalizeUsage(normalizeUsage(raw))).toEqual(expected);
    const extracted = extractUsageFromResponse({ usage: raw });
    expect(extracted).toEqual(expected);
    const priced = enrichUsageCost(extracted, "claude", "claude-sonnet-4-6");
    expect(priced.cost_usd).toBeCloseTo(0.000366, 12);
    expect(priced.cost_details).toMatchObject({ status: "estimated", source: "builtin", basis: "response_token_counts", rates: { input: 3, cached: 0.3, cache_creation: 3.75, output: 15 } });
    saveRequestUsage.mockClear();
    saveUsageStats({ provider: "claude", model: "claude-sonnet-4-6", tokens: extracted, silent: true, runtime: chatCoreRuntime });
    const ledger = normalizeLedgerTokens(saveRequestUsage.mock.calls[0][0].tokens);
    expect(ledger).toEqual({ ...expected, reasoning_tokens: 0 });
    expect(getCommittedTokenCount(ledger)).toBe(108);
    const costs = calculateCostBreakdown(ledger, getPricingForModel("claude", "claude-sonnet-4-6"));
    expect(costs.inputCost).toBeCloseTo(0.00024, 12);
    expect(costs.cachedCost).toBeCloseTo(0.000006, 12);
    expect(costs.cacheCreationCost).toBe(0);
    expect(costs.outputCost).toBeCloseTo(0.00012, 12);
    expect(costs.totalCost).toBeCloseTo(0.000366, 12);
  });

  it.each([0, 7])("preserves valid %s without adding it to inclusive totals", (value) => {
    const raw = { ...base, ...alias(value) };
    for (const result of [canonicalizeUsage(raw), canonicalizeUsage(normalizeUsage(raw)), extractUsageFromResponse({ usage: raw })]) {
      expect(result).toEqual({ ...expected, cache_creation_input_tokens: value });
      expect(canonicalizeUsage(result)).toEqual(result);
    }
    expect(enrichUsageCost(raw, "claude", "claude-sonnet-4-6").cost_usd).toBeCloseTo(value === 7 ? 0.00037125 : 0.000366, 12);
  });

  it.each([0, 9])("preserves canonical %s priority", (value) => {
    const raw = { ...base, ...alias(7), cache_creation_input_tokens: value };
    expect(canonicalizeUsage(raw)).toEqual({ ...expected, cache_creation_input_tokens: value });
    expect(canonicalizeUsage(normalizeUsage(raw))).toEqual({ ...expected, cache_creation_input_tokens: value });
  });

  it.each([null, undefined])("falls back from nullish canonical %s", (value) => {
    const raw = { ...base, ...alias(7), cache_creation_input_tokens: value };
    expect(canonicalizeUsage(raw)).toEqual({ ...expected, cache_creation_input_tokens: 7 });
    expect(canonicalizeUsage(normalizeUsage(raw))).toEqual({ ...expected, cache_creation_input_tokens: 7 });
  });
});

it("keeps established creation alias validation and fallback precedence", () => {
  for (const creation of [0, 7, 2.5, "30", -1]) {
    const raw = { ...base, cache_write_tokens: "bad", cache_creation_tokens: creation };
    const count = creation === 7 ? 7 : 0;
    expect(canonicalizeUsage(raw)).toEqual({ ...expected, cache_creation_input_tokens: count });
    expect(canonicalizeUsage(normalizeUsage(raw))).toEqual({ ...expected, cache_creation_input_tokens: count });
  }
  expect(canonicalizeUsage({ ...base, cache_write_tokens: 0, cache_creation_tokens: 7 })).toEqual(expected);
});

it.each([-1, "30", 2.5, NaN, Infinity, {}, true, null])("does not promote malformed flat write %s during normalization", (value) => {
  expect(normalizeUsage({ ...base, cache_write_tokens: value })).toEqual(base);
  expect(canonicalizeUsage({ prompt_tokens: 100, completion_tokens: 8, cache_write_tokens: value }))
    .toEqual({ ...expected, cached_tokens: 0 });
});

it.each([0, 7])("normalizes valid write %s as an inclusive subset", (value) => {
  expect(normalizeUsage({ ...base, cache_write_tokens: value })).toEqual({
    ...base, cache_creation_input_tokens: value, prompt_tokens_details: { cache_creation_tokens: value },
  });
  expect(extractUsageFromResponse({ usage: { input_tokens: 100, output_tokens: 8, input_tokens_details: { cached_tokens: 20, cache_write_tokens: value } } }))
    .toEqual({ ...expected, cache_creation_input_tokens: value });
});

it("retains canonical numeric compatibility and nested creation semantics", () => {
  expect(canonicalizeUsage({ ...base, cache_creation_input_tokens: "2.5", cache_write_tokens: 7 }))
    .toEqual({ ...expected, cache_creation_input_tokens: 2.5 });
  expect(canonicalizeUsage({ ...base, cache_write_tokens: "bad", prompt_tokens_details: { cache_creation_tokens: "2.5" } }))
    .toEqual({ ...expected, cache_creation_input_tokens: 2.5 });
});
