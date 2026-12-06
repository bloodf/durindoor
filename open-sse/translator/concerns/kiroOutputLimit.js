/**
 * Kiro output-ceiling guard (shared translator concern).
 *
 * Kiro enforcement of `inferenceConfig.maxTokens` is not verified, so an
 * explicit output ceiling on a translated Kiro request is rejected with
 * HTTP 400 instead of being forwarded. This lives in `concerns/` so both
 * Kiro request translators (OpenAI → Kiro and Claude → Kiro) can share it
 * without one request module importing another.
 */
import { HTTP_STATUS } from "../../config/runtimeConfig.js";

/** Reject explicit output ceilings on either translated Kiro request route. */
export function validateKiroOutputLimit(body) {
  const requestedMaxTokens = body.max_tokens ?? body.max_completion_tokens;
  if (requestedMaxTokens != null) {
    const field = body.max_tokens != null ? "max_tokens" : "max_completion_tokens";
    const valid = Number.isFinite(requestedMaxTokens) &&
      Number.isInteger(requestedMaxTokens) && requestedMaxTokens > 0;
    const error = new Error(valid
      ? `Kiro cannot enforce ${field} output ceilings; omit the limit or choose a provider that supports it.`
      : `${field} must be a finite positive integer.`);
    error.statusCode = HTTP_STATUS.BAD_REQUEST;
    throw error;
  }
}
