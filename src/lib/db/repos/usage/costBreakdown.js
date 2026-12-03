/**
 * Per-rate cost breakdown of usage stats buckets.
 *
 * Concern boundary: turns stored per-row cost splits plus any unsplit
 * remainder into the five published cost columns and `unsplitCost`. It reads
 * pricing only; it never touches usage storage.
 *
 * Invariant: a bucket's category columns plus `unsplitCost` equal its cost.
 * A remainder is priced only when that is exact; otherwise it is reported as
 * not split rather than guessed.
 */
import { USAGE_COST_FIELDS } from "../../../../shared/utils/usageCostAllocation.js";

/**
 * Price the part of a bucket that has no stored split, then scale the result
 * to the cost recorded for that part.
 *
 * Summed tokens cannot say which requests crossed a long-context tier. With no
 * tier, or one that scales input and output alike, the ratios do not depend on
 * that, so scaling to the stored cost is exact. With unequal multipliers they
 * do, so no split is derived.
 *
 * @param {object} rest - Summed token counters and `cost` of the unsplit rows
 * @param {object|null} pricing - Rates for the bucket's model, or null when unknown
 * @param {(tokens: object, pricing: object) => object} calc - `calculateCostBreakdown`
 * @returns {object|null} The five cost fields, or null when no split can be derived
 */
function splitUnsplitCost(rest, pricing, calc) {
  if (!pricing) return null;
  const tiered = Number.isFinite(pricing.longContextThreshold) &&
  (pricing.longContextInputMultiplier || 1) !== (pricing.longContextOutputMultiplier || 1);
  if (tiered) return null;
  const ratedCost = calc({
    prompt_tokens: rest.promptTokens || 0,
    completion_tokens: rest.completionTokens || 0,
    cached_tokens: rest.cachedTokens || 0,
    cache_creation_input_tokens: rest.cacheCreationTokens || 0,
    reasoning_tokens: rest.reasoningTokens || 0
  }, { ...pricing, longContextThreshold: Infinity });
  if (!(ratedCost.totalCost > 0)) return null;
  const scale = (rest.cost || 0) / ratedCost.totalCost;
  const split = {};
  for (const field of USAGE_COST_FIELDS) split[field] = ratedCost[field] * scale;
  return split;
}

/**
 * Finish the per-rate cost split of every dimension bucket.
 *
 * The dashboard used to divide each total by token share on the client, which
 * priced cached input like fresh input and collapsed output to a rounding
 * error on cache-heavy traffic. Each usage row now stores its own split, so a
 * bucket's split is the sum of its rows'. Rows without one are priced here when
 * that is exact (see {@link splitUnsplitCost}); otherwise their cost is
 * published as `unsplitCost`, next to the exact part, instead of guessed at.
 *
 * Provider totals are summed from the model buckets rather than priced again,
 * because a provider row spans several models with different rates.
 *
 * @param {object} stats - Mutated in place
 * @param {(provider: string, model: string) => Promise<object|null>} [lookupPricing] - Defaults to the pricing repo
 */
export async function applyCostBreakdowns(stats, lookupPricing) {
  const [{ getPricingForModel }, { calculateCostBreakdown }] = await Promise.all([
  import("../pricingRepo.js"),
  import("open-sse/providers/pricing.js")]
  );
  const lookup = lookupPricing || getPricingForModel;

  // One await per distinct provider|model, not one per bucket. A failed lookup
  // is logged and not cached, so a transient error does not stick for the call.
  const pricingCache = new Map();
  const pricingFor = async (provider, model) => {
    if (!provider || !model) return null;
    const key = `${provider}|${model}`;
    if (pricingCache.has(key)) return pricingCache.get(key);
    try {
      const pricing = await lookup(provider, model);
      pricingCache.set(key, pricing);
      return pricing;
    } catch (error) {
      console.error(`[usage] pricing lookup failed for ${key}:`, error?.message || error);
      return null;
    }
  };

  // Stored splits are exact and always published. A remainder that cannot be
  // priced exactly is reported as `unsplitCost` rather than guessed at, so the
  // category columns plus `unsplitCost` equal the bucket's cost.
  const bucketSplit = async (entry) => {
    const rest = entry.unsplit;
    const split = { unsplitCost: 0 };
    for (const field of USAGE_COST_FIELDS) split[field] = entry[field] || 0;
    if (!rest) return split;
    const restSplit = rest.mixed ? null : splitUnsplitCost(rest, await pricingFor(entry.rawProvider, entry.rawModel), calculateCostBreakdown);
    if (!restSplit) split.unsplitCost = rest.cost || 0;
    else for (const field of USAGE_COST_FIELDS) split[field] += restSplit[field];
    return split;
  };

  const providerSplits = Object.create(null);
  for (const bucket of ["byModel", "byAccount", "byApiKey", "byEndpoint"]) {
    for (const entry of Object.values(stats[bucket])) {
      const split = await bucketSplit(entry);
      delete entry.unsplit;
      Object.assign(entry, split);
      if (bucket !== "byModel" || !stats.byProvider[entry.rawProvider]) continue;
      const acc = providerSplits[entry.rawProvider] ||= {};
      for (const [field, value] of Object.entries(split)) acc[field] = (acc[field] || 0) + value;
    }
  }
  for (const [provider, split] of Object.entries(providerSplits)) Object.assign(stats.byProvider[provider], split);
}
