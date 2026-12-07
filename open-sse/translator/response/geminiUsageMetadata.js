// Project an OpenAI Chat usage object onto the Gemini-family usageMetadata shape.
//
// OmniRoute #18643 introduced this helper upstream so the trailing usage-only
// chunk and the finish chunk share one projection instead of two copies of the
// same math.
//
// Local adaptation (deliberate, not an oversight): upstream's helper reports
// `completion_tokens` verbatim as `candidatesTokenCount`. This fork keeps its
// own accounting rule on top of the upstream shape — OpenAI completion tokens
// include reasoning, while Gemini counts thoughts separately — so the
// reasoning share is subtracted from `candidatesTokenCount` (floor 0) and
// reported on its own as `thoughtsTokenCount`. That keeps
// promptTokenCount + candidatesTokenCount + thoughtsTokenCount ===
// totalTokenCount on the stream path, matching the JSON projector. See
// internal/docs/v5-protocol-conformance.md.
//
// Responses names (input_tokens, output_tokens, *_tokens_details) are read when the
// Chat names are absent (OmniRoute #20224). Missing or invalid totals use normalized
// prompt + completion counts (OmniRoute #22211). Valid upstream totals win. Detail fields stay
// absent when the upstream reports none. Reasoning that the upstream total counts on
// top of the output count (see reasoningIsSubsetOfOutput) is not subtracted again.
import { reasoningIsSubsetOfOutput } from "../../utils/usageTracking.js";
import { isString } from "../../utils/typeChecks.js";

function tokenCount(value) {
  const count = isString(value) ? Number(value) : value;
  return Number.isInteger(count) && count >= 0 ? count : undefined;
}

export function buildGeminiUsageMetadata(usage) {
  if (!usage) return null;

  const prompt = tokenCount(usage.prompt_tokens) || tokenCount(usage.input_tokens) || 0;
  const completion = tokenCount(usage.completion_tokens) || tokenCount(usage.output_tokens) || 0;
  const reasoning = usage.completion_tokens_details?.reasoning_tokens ?? usage.output_tokens_details?.reasoning_tokens;
  const cached = usage.prompt_tokens_details?.cached_tokens ?? usage.input_tokens_details?.cached_tokens;

  return {
    promptTokenCount: prompt,
    // Gemini counts thoughts separately from candidates.
    candidatesTokenCount: reasoning && reasoningIsSubsetOfOutput(usage) ?
    Math.max(0, completion - reasoning) :
    completion,
    totalTokenCount: tokenCount(usage.total_tokens) || prompt + completion,
    ...(reasoning ? { thoughtsTokenCount: reasoning } : null),
    ...(cached ? { cachedContentTokenCount: cached } : null)
  };
}
