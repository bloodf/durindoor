// Per-stream Claude usage projection for createSSEStream (#2302 extraction of
// stream.js `accumulateClaudeText` and `projectClaudeOutput`). Each call owns
// one Claude provider receipt; nothing here is shared across streams.

import { mergeUsage, refreshProvisionalOutput, resolveProvisionalOutput } from "../usageTracking.js";
import { isFunction, isString } from "../typeChecks.js";

/**
 * Create the Claude usage projection for one stream.
 *
 * State ownership:
 * - Owned here (exclusively): the Claude provider receipt (stream.js `claudeUsage`).
 *   Translators rebuild `state.usage`, so the receipt is retained separately and
 *   only its output is projected back; input/cache accounting stays with the caller.
 * - Shared with the owner, reached only through live ports (never snapshotted):
 *   the Claude output character count (`claudeOutputChars`, also read by the
 *   passthrough stage and incremented by recordCompletionData), and the saved
 *   content text/length (`totalContentLength`, `contentChunks`).
 *
 * Wiring in stream.js replaces:
 * - `const accumulateClaudeText = (parsed) => {...}` with `projection.accumulateClaudeText`
 * - `let claudeUsage = null;` and `const projectClaudeOutput = ...` with `projection.projectClaudeOutput`
 * - `claudeUsage = mergeUsage(claudeUsage, extracted);` in recordCompletionData with
 *   `projection.recordReceipt(extracted);` (the caller keeps its existing
 *   `summary && TRANSLATE && targetFormat === CLAUDE && extracted` gate)
 *
 * @param {object} ports
 * @param {function(): number} ports.getOutputChars - Live read of `claudeOutputChars`
 * @param {function(number): void} ports.addContentLength - Adds to `totalContentLength`
 * @param {function(string): void} ports.appendContent - Appends saved completion text
 * @returns {{
 *   accumulateClaudeText: function(object): void,
 *   recordReceipt: function(object|null): void,
 *   projectClaudeOutput: function(object, boolean=): object,
 *   getReceipt: function(): (object|null)
 * }}
 *   `accumulateClaudeText(parsed)` saves a non-empty string `parsed.delta.text`
 *   once (length port first, then content port); call it once per parsed frame.
 *   `recordReceipt(extracted)` merges one extracted Claude usage into the receipt
 *   with `mergeUsage` (falsy input leaves it unchanged).
 *   `projectClaudeOutput(currentUsage, final = false)` returns `currentUsage`
 *   itself when no receipt exists; otherwise a new object copying `currentUsage`
 *   with `completion_tokens` from the receipt (a provisional receipt is refreshed
 *   from the live output chars), `output_tokens` only when `currentUsage` had it,
 *   and `total_tokens` = prompt_tokens + output only when `currentUsage` had it.
 *   With `final`, a provisional receipt is resolved and kept, so later calls are
 *   idempotent. `getReceipt()` is a live read of the owned receipt.
 */
export function createClaudeUsageProjection({ getOutputChars, addContentLength, appendContent } = {}) {
  for (const [name, port] of Object.entries({ getOutputChars, addContentLength, appendContent })) {
    if (!isFunction(port)) throw new TypeError(`createClaudeUsageProjection: missing ${name} port`);
  }

  let claudeUsage = null;

  // Live and EOF Claude deltas must contribute to both the saved text and
  // fallback token estimate. Each parsed frame reaches this collector once.
  const accumulateClaudeText = (parsed) => {
    if (isString(parsed.delta?.text) && parsed.delta.text) {
      addContentLength(parsed.delta.text.length);
      appendContent(parsed.delta.text);
    }
  };

  const recordReceipt = (extracted) => {
    if (extracted) claudeUsage = mergeUsage(claudeUsage, extracted);
  };

  const projectClaudeOutput = (currentUsage, final = false) => {
    if (!claudeUsage) return currentUsage;
    const outputChars = getOutputChars();
    const outputUsage = final ? resolveProvisionalOutput(claudeUsage, outputChars) :
      refreshProvisionalOutput(claudeUsage, outputChars);
    if (final) claudeUsage = outputUsage;
    return {
      ...currentUsage,
      completion_tokens: outputUsage.completion_tokens,
      ...(currentUsage?.output_tokens !== undefined ? { output_tokens: outputUsage.completion_tokens } : null),
      ...(currentUsage?.total_tokens !== undefined ? { total_tokens: (currentUsage.prompt_tokens || 0) + outputUsage.completion_tokens } : null)
    };
  };

  return { accumulateClaudeText, recordReceipt, projectClaudeOutput, getReceipt: () => claudeUsage };
}
