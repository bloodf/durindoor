/**
 * Shared classification of HTTP statuses that mean "the credential was rejected".
 *
 * 401 and 403 answer the same question for every provider: the key, cookie or
 * token did not authorize this request. The set is owned here so the provider
 * probes, the health monitor and the browser-session executors cannot drift
 * apart on which statuses count as an auth failure.
 *
 * Only the status set is shared. The error TEXT stays with each caller: a
 * provider probe says "Invalid API key", the Gemini Web session check names
 * the expired cookie, and the Bedrock probe names the AWS credential. Callers
 * therefore keep their own provider-specific wording and only borrow the
 * classification.
 *
 * Lives under `open-sse/utils/` because `src/lib` already imports from
 * `open-sse/...` — the dashboard layer must not own a status rule that the
 * provider executors also need.
 *
 * @module open-sse/utils/authFailureStatuses
 */

/** HTTP statuses that mean the supplied credential was rejected. */
export const AUTH_FAILURE_STATUSES = new Set([401, 403]);

/**
 * Whether a status means the credential was rejected.
 *
 * @param {number|undefined|null} status - the upstream HTTP status
 * @returns {boolean}
 */
export function isAuthFailureStatus(status) {
  return AUTH_FAILURE_STATUSES.has(status);
}
