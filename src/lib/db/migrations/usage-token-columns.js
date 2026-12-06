// Shared by the write path, daily rollups and the scalar-column backfill.
import { isNumber, isRecord } from "../../../shared/utils/typeChecks.js";

export function usageTokenColumns(tokens = {}) {
  return {
    cachedTokens: tokens?.cached_tokens || tokens?.cache_read_input_tokens || 0,
    reasoningTokens: tokens?.reasoning_tokens || tokens?.completion_tokens_details?.reasoning_tokens || tokens?.output_tokens_details?.reasoning_tokens || 0,
    cacheCreationTokens: tokens?.cache_creation_input_tokens || 0,
  };
}

// Cache-read completeness, recorded BEFORE `usageTokenColumns` coalesces a
// missing count to 0. `cachedTokens` is `REAL NOT NULL DEFAULT 0`, so the
// numeric column alone cannot tell an upstream-reported zero from an absent
// count; `cachedTokensComplete` carries that difference (1 = known, NULL =
// unknown) and is read by callers that must not show an unknown read as zero.
const CACHE_READ_ALIASES = [
  (tokens) => tokens?.cached_tokens,
  (tokens) => tokens?.cache_read_input_tokens,
  (tokens) => tokens?.prompt_tokens_details?.cached_tokens,
  (tokens) => tokens?.input_tokens_details?.cached_tokens,
];

// A reported cache-read count: a finite, nonnegative number. Anything else is
// not a count the upstream sent, so it cannot make the column known.
const isCount = (value) => isNumber(value) && Number.isFinite(value) && value >= 0;

/**
 * Completeness of the cache-read count in a RAW usage object — the object as it
 * reaches the ledger, before normalization and before the coalescing above.
 * The aliases are exactly the ones the ledger folds into `cached_tokens`, so the
 * flag always describes the value the numeric column ends up holding.
 *
 * @param {object} [tokens] raw upstream usage
 * @returns {1|null} 1 when a numeric cache-read count is present (including an
 *   explicit 0), null when it is absent
 */
export function usageCacheReadCompleteness(tokens) {
  return CACHE_READ_ALIASES.some((read) => isCount(read(tokens))) ? 1 : null;
}

/**
 * Completeness provable from RETAINED token data on a row written before the
 * flag existed. Only two shapes prove the count was known:
 * - `cache_read_input_tokens` is a raw alias the ledger's normalizer never
 *   emits (it folds the alias into `cached_tokens`), so its presence — zero
 *   included — is upstream evidence, and it is the alias the numeric column read.
 * - a positive `cached_tokens`, because normalization only ever defaults the
 *   count to 0, so a positive value cannot have been synthesized.
 * Everything else stays unknown: a stored `cached_tokens: 0` is exactly what
 * normalization writes for an absent count, so it proves nothing.
 *
 * @param {object} [tokens] parsed `usageHistory.tokens`
 * @returns {1|null} 1 only where retained data proves the count was known
 */
export function retainedCacheReadCompleteness(tokens) {
  if (!isRecord(tokens)) return null;
  if (isCount(tokens.cache_read_input_tokens)) return 1;
  return isCount(tokens.cached_tokens) && tokens.cached_tokens > 0 ? 1 : null;
}
