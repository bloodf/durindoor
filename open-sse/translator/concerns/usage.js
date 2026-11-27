// Build OpenAI usage object. Caller computes prompt/completion/total (provider math).
import { isNumber, isObject } from "../../../src/shared/utils/typeChecks.js";
// Optional details added only when > 0 (matches existing claude/gemini/codex behavior).
export function buildUsage({ promptTokens, completionTokens, totalTokens, cachedTokens = 0, cacheCreationTokens = 0, reasoningTokens = 0, outputTokensDetails }) {
  const usage = { prompt_tokens: promptTokens, completion_tokens: completionTokens, total_tokens: totalTokens };
  if (cachedTokens > 0 || cacheCreationTokens > 0) {
    usage.prompt_tokens_details = {};
    if (cachedTokens > 0) usage.prompt_tokens_details.cached_tokens = cachedTokens;
    if (cacheCreationTokens > 0) usage.prompt_tokens_details.cache_creation_tokens = cacheCreationTokens;
  }
  if (reasoningTokens > 0) {
    usage.completion_tokens_details = { reasoning_tokens: reasoningTokens };
  }
  if (outputTokensDetails && isObject(outputTokensDetails)) {
    usage.output_tokens_details = outputTokensDetails;
  }
  return usage;
}

const n = (v) => isNumber(v) ? v : 0;

// Select measured cache reads before projecting inclusive counts for clients.
// Zero is evidence; invalid aliases fall through. DeepSeek's hit alias is a
// Chat-only last fallback, so native Responses/Claude usage ignores it.
export function selectCacheReadTokens(usage) {
  return [
    usage?.prompt_tokens_details?.cached_tokens,
    usage?.cached_tokens,
    usage?.input_tokens_details?.cached_tokens,
    usage?.cache_read_input_tokens,
    usage?.prompt_tokens !== undefined ? usage.prompt_cache_hit_tokens : undefined
  ].find((value) => isNumber(value) && Number.isFinite(value) && value >= 0);
}

// Per-provider raw token field-map + math. Returns buildUsage() args (NOT the usage object).
// Keeps each provider's exact semantics: claude/gemini fold cache+reasoning, others don't.
const USAGE_EXTRACTORS = {
  /**
   * Anthropic counts thinking inside output_tokens; expose its detail without
   * adding it to completion_tokens or changing billing inputs.
   */
  claude(raw) {
    const input = n(raw.input_tokens),output = n(raw.output_tokens);
    const cacheRead = n(raw.cache_read_input_tokens),cacheCreate = n(raw.cache_creation_input_tokens);
    const prompt = input + cacheRead + cacheCreate;
    const outputTokensDetails = raw.output_tokens_details;
    return {
      promptTokens: prompt,
      completionTokens: output,
      totalTokens: prompt + output,
      cachedTokens: cacheRead,
      cacheCreationTokens: cacheCreate,
      reasoningTokens: n(outputTokensDetails?.thinking_tokens),
      outputTokensDetails
    };
  },
  gemini(raw) {
    const cached = n(raw.cachedContentTokenCount);
    const prompt = n(raw.promptTokenCount);
    const thoughts = n(raw.thoughtsTokenCount);
    const total = n(raw.totalTokenCount);
    let candidates = n(raw.candidatesTokenCount);
    // Fallback: derive candidates from total when upstream omits it
    if (candidates === 0 && total > 0) {
      candidates = total - prompt - thoughts;
      if (candidates < 0) candidates = 0;
    }
    // Some Gemini surfaces report candidates excluding thoughts while others
    // include them. When total is present it is authoritative, so derive the
    // canonical completion from total-input and keep thoughts as a subset.
    const canonicalCompletion = total > 0 ?
    Math.max(0, total - prompt) :
    candidates + thoughts;
    return {
      promptTokens: prompt,
      completionTokens: canonicalCompletion,
      totalTokens: total > 0 ? total : prompt + canonicalCompletion,
      cachedTokens: cached,
      reasoningTokens: thoughts
    };
  },
  kiro(raw) {
    const input = n(raw.inputTokens),output = n(raw.outputTokens);
    // ponytail: Amazon Q (Kiro upstream) does not expose cache fields today,
    // but pass through any cache_read/cache_creation/cached_tokens if the
    // event shape grows them later so cost tracking keeps working without
    // a second pass.
    const cached = n(raw.cache_read_input_tokens) || n(raw.cachedTokens) || n(raw.cached_tokens);
    const cacheCreation = n(raw.cache_creation_input_tokens);
    const out = { promptTokens: input, completionTokens: output, totalTokens: input + output };
    if (cached > 0) out.cachedTokens = cached;
    if (cacheCreation > 0) out.cacheCreationTokens = cacheCreation;
    return out;
  },
  /**
   * Ollama prompt accounting is cache-INCLUSIVE: `prompt_eval_count` already
   * includes tokens reported in `prompt_eval_cached_count` (cache-read subset).
   * Do not add cached into prompt/total. Clamp cached to prompt so non-cached
   * input (and cost) cannot go negative. Docs: https://docs.ollama.com/api/usage
   * Absent/null/non-finite/negative cached counts behave like main (no cache detail).
   */
  ollama(raw) {
    const input = n(raw.prompt_eval_count),output = n(raw.eval_count);
    const cachedRaw = raw.prompt_eval_cached_count;
    let cached = 0;
    if (isNumber(cachedRaw) && Number.isFinite(cachedRaw) && cachedRaw >= 0) {
      cached = Number.isFinite(input) ? Math.min(cachedRaw, input) : cachedRaw;
    }
    return { promptTokens: input, completionTokens: output, totalTokens: input + output, cachedTokens: cached };
  },
  commandcode(raw) {
    const input = n(raw.inputTokens),output = n(raw.outputTokens);
    const total = isNumber(raw.totalTokens) ? raw.totalTokens : input + output;
    // `inputTokens` already includes cache reads (noCacheTokens + cacheReadTokens),
    // so the cached count is a detail only: adding it would bill it twice.
    // Reasoning is likewise a detail of `outputTokens`.
    return {
      promptTokens: input,
      completionTokens: output,
      totalTokens: total,
      cachedTokens: n(raw.cachedInputTokens) || n(raw.inputTokenDetails?.cacheReadTokens) || n(raw.cacheReadTokens),
      reasoningTokens: n(raw.reasoningTokens) || n(raw.outputTokenDetails?.reasoningTokens)
    };
  }
};

// Convert provider-native usage object → OpenAI usage. Returns null if no extractor/raw.
export function toOpenAIUsage(raw, kind) {
  const extract = USAGE_EXTRACTORS[kind];
  if (!extract || !raw || !isObject(raw)) return null;
  return buildUsage(extract(raw));
}

/**
 * Prompt side of a non-streaming Claude usage object. OpenAI `prompt_tokens`
 * includes the cache counts nested in `prompt_tokens_details`; Claude
 * `input_tokens` excludes them and reports them in their own fields.
 * Keeps an explicitly reported zero cache-read counter distinct from omission
 * across Chat and Responses-shaped cache-read fields (OmniRoute #20949).
 */
export function toClaudePromptUsage(usage) {
  const count = (value) => Number.isFinite(value) && value > 0 ? value : 0;
  const reportedCacheRead = selectCacheReadTokens(usage);
  if (usage?.prompt_tokens == null) {
    return {
      input_tokens: n(usage?.input_tokens),
      ...(reportedCacheRead === 0 ? { cache_read_input_tokens: 0 } : null)
    };
  }
  const cacheRead = reportedCacheRead !== undefined ? Math.min(usage.prompt_tokens, reportedCacheRead) : 0;
  const cacheCreation = count(usage.prompt_tokens_details?.cache_creation_tokens);
  return {
    input_tokens: Math.max(0, usage.prompt_tokens - cacheRead - cacheCreation),
    ...(reportedCacheRead !== undefined ? { cache_read_input_tokens: cacheRead } : null),
    ...(cacheCreation ? { cache_creation_input_tokens: cacheCreation } : null)
  };
}

/**
 * Convert usage to the cache-inclusive Responses contract.
 *
 * Provider-flat `cache_read_input_tokens` is cache-exclusive, so it and cache
 * creation are folded into `input_tokens` once, then the exclusive field is
 * dropped. When either flat field selects exclusive normalization, both flat
 * values are authoritative and stale nested cache values are removed.
 */
export function toResponsesUsage(raw) {
  if (!raw || !isObject(raw) || Array.isArray(raw)) return null;

  const baseInputTokens = n(raw.input_tokens) || n(raw.prompt_tokens);
  const outputTokens = n(raw.output_tokens) || n(raw.completion_tokens);
  const rawInputDetails = raw.input_tokens_details || raw.prompt_tokens_details;
  const inputDetails = rawInputDetails && isObject(rawInputDetails) && !Array.isArray(rawInputDetails) ?
  { ...rawInputDetails } : {};
  const hasExclusiveCache = raw.cache_read_input_tokens !== undefined || (
  raw.cache_creation_input_tokens != null &&
  raw.cached_tokens === undefined &&
  inputDetails.cache_creation_tokens === undefined);
  const cachedTokens = hasExclusiveCache ?
  n(raw.cache_read_input_tokens) :
  isNumber(raw.cached_tokens) ? raw.cached_tokens : n(inputDetails.cached_tokens);
  // Exclusive receipts use only top-level aliases, write before creation.
  // Inclusive `cache_write_tokens` may also be nested (OmniRoute #21110).
  // A canonical count wins over an alias, including a reported zero. A malformed
  // alias is ignored so it cannot create a creation counter.
  const aliasCount = (value) => Number.isInteger(value) && value >= 0 ? value : undefined;
  const cacheCreationTokens = hasExclusiveCache ?
  n(raw.cache_creation_input_tokens ?? aliasCount(raw.cache_write_tokens) ?? aliasCount(raw.cache_creation_tokens)) :
  [raw.cache_creation_input_tokens, aliasCount(raw.cache_write_tokens),
  inputDetails.cache_creation_tokens, aliasCount(inputDetails.cache_write_tokens)].find(isNumber) ?? 0;
  const inputTokens = hasExclusiveCache ? baseInputTokens + cachedTokens + cacheCreationTokens : baseInputTokens;
  if (hasExclusiveCache) {
    delete inputDetails.cached_tokens;
    delete inputDetails.cache_creation_tokens;
    delete inputDetails.cache_write_tokens;
  }

  const usage = {
    input_tokens: inputTokens,
    output_tokens: outputTokens,
    // A negative receipt is not a count; zero/missing still use components.
    // Keep independently reported positive totals, even when components differ.
    total_tokens: hasExclusiveCache || !(n(raw.total_tokens) > 0) ? inputTokens + outputTokens : raw.total_tokens
  };

  if (cachedTokens > 0) {
    usage.cached_tokens = cachedTokens;
    inputDetails.cached_tokens = cachedTokens;
  }
  if (cacheCreationTokens > 0) {
    usage.cache_creation_input_tokens = cacheCreationTokens;
    inputDetails.cache_creation_tokens = cacheCreationTokens;
  }
  if (Object.keys(inputDetails).length > 0) usage.input_tokens_details = inputDetails;

  const rawOutputDetails = raw.output_tokens_details || raw.completion_tokens_details;
  const outputDetails = rawOutputDetails && isObject(rawOutputDetails) && !Array.isArray(rawOutputDetails) ?
  { ...rawOutputDetails } : {};
  const reasoningTokens = n(raw.reasoning_tokens);
  if (reasoningTokens > 0 && !isNumber(outputDetails.reasoning_tokens)) outputDetails.reasoning_tokens = reasoningTokens;
  if (Object.keys(outputDetails).length > 0) usage.output_tokens_details = outputDetails;

  return usage;
}

/** Required counter of each Responses details object, then its optional counters. */
const RESPONSES_DETAIL_COUNTERS = [
  ["input_tokens_details", "cached_tokens", ["cache_write_tokens", "cache_creation_tokens"]],
  ["output_tokens_details", "reasoning_tokens", []],
];

/**
 * Return usage whose present detail objects carry integer counters. Strict
 * Responses clients reject details without the required one. Sibling fields
 * are kept, and an absent details object stays absent.
 */
export function withResponsesDetailCounters(usage) {
  const next = { ...usage };
  for (const [field, required, optional] of RESPONSES_DETAIL_COUNTERS) {
    if (!next[field] || !isObject(next[field])) continue;
    const details = { ...next[field] };
    for (const key of [required, ...optional.filter((name) => name in details)]) {
      if (!Number.isInteger(details[key]) || details[key] < 0) details[key] = 0;
    }
    next[field] = details;
  }
  return next;
}

/** Fill every required counter of the usage on a final Responses reply. */
export function toRequiredResponsesUsage(usage) {
  if (!usage || !isObject(usage) || Array.isArray(usage)) return usage;
  const count = (value) => Number.isInteger(value) && value >= 0 ? value : 0;
  const next = withResponsesDetailCounters(usage);
  next.input_tokens = count(next.input_tokens);
  next.output_tokens = count(next.output_tokens);
  if (!Number.isInteger(next.total_tokens) || next.total_tokens < 0) {
    next.total_tokens = next.input_tokens + next.output_tokens;
  }
  return next;
}
