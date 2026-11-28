import { ROLE } from "../schema/roles.js";
import { CLAUDE_BLOCK } from "../schema/blocks.js";
import { CLAUDE_STOP, OPENAI_FINISH } from "../schema/finishReasons.js";
import { MODEL_FALLBACK } from "../schema/defaults.js";
import { extractReasoningText } from "../concerns/reasoning.js";
import { claudeStopReasonWithToolCalls } from "../concerns/finishReason.js";
import { toClaudePromptUsage } from "../concerns/usage.js";
import { isString } from "../../../src/shared/utils/typeChecks.js";

/**
 * Convert non-streaming OpenAI Chat Completions response to Anthropic Messages format.
 * Used when client speaks Claude format but upstream provider speaks OpenAI format.
 *
 * Input:  OpenAI Chat Completions JSON  {object:"chat.completion", choices:[{message:{...}}]}
 * Output: Anthropic Messages JSON        {id:"msg_...", type:"message", content:[...]}
 *
 * Hub `finish_reason: "error"` never reaches this translator from live handlers:
 * `handleNonStreamingResponse` rejects it via `isCoherentNonStreamingResponse`, and
 * `handleForcedSSEToJson` returns the same incoherent 502 before projection (#1330).
 */
export function translateOpenAIToClaudeIfNeeded(responseBody, sourceFormat, options = {}) {
  if (!responseBody || !responseBody.choices?.[0]) return responseBody;

  const choice = responseBody.choices[0];
  const msg = choice.message || {};
  const finishReason = choice.finish_reason || OPENAI_FINISH.STOP;

  const content = [];

  // Claude emits thinking before visible text for mixed content. Read every
  // reasoning alias (reasoning_content, reasoning, reasoning_text, details[]) so
  // an empty-content Copilot turn with only reasoning_text still yields a thinking
  // block instead of a bare "(empty response)" that detectMalformed rejects (502).
  const reasoningText = extractReasoningText(msg);
  if (reasoningText.length > 0) {
    content.push({ type: CLAUDE_BLOCK.THINKING, thinking: reasoningText });
  }
  if (isString(msg.content) && msg.content.length > 0) {
    content.push({ type: CLAUDE_BLOCK.TEXT, text: msg.content });
  }

  // Tool calls
  const hasToolCalls = Array.isArray(msg.tool_calls) && msg.tool_calls.length > 0;
  if (hasToolCalls) {
    for (const tc of msg.tool_calls) {
      let input = {};
      if (isString(tc.function?.arguments)) {
        try {input = JSON.parse(tc.function.arguments);} catch {input = {};}
      }
      content.push({
        type: CLAUDE_BLOCK.TOOL_USE,
        id: tc.id || `call_${tc.function?.name || "unknown"}_${Date.now()}`,
        name: tc.function?.name || "unknown",
        input
      });
    }
  }

  // If no content blocks at all, add empty text block (Anthropic requires at least one)
  if (content.length === 0) {
    content.push({ type: CLAUDE_BLOCK.TEXT, text: "" });
  }


  const usage = responseBody.usage || {};
  const rawId = String(responseBody.id || "").replace(/^(?:chatcmpl-|msg_)/, "");
  /**
   * OpenAI -> Claude usage mapping.
   *
   * - `prompt_tokens` is cache-INCLUSIVE: the cache read/write counts live in
   *   `prompt_tokens_details`, so `toClaudePromptUsage` splits them out and
   *   Claude `input_tokens` reports only the uncached remainder.
   * - `completion_tokens` is the OUTPUT TOTAL and already contains the
   *   reasoning subset reported in `completion_tokens_details.reasoning_tokens`.
   *   Claude `output_tokens` is that same inclusive total, so the reasoning
   *   detail is never added on top of it (#2753). The streaming projection
   *   (translator/response/openai-to-claude.js) keeps the same inclusive total.
   */
  const claudeUsage = usage.prompt_tokens != null ?
  {
    ...toClaudePromptUsage(usage),
    output_tokens: usage.completion_tokens || 0
  } :
  {};

  return {
    id: `msg_${rawId || Date.now()}`,
    type: "message",
    role: ROLE.ASSISTANT,
    content,
    model: options.model || responseBody.model || MODEL_FALLBACK,
    // Some OpenAI-compatible upstreams report finish_reason "stop" together
    // with tool_calls. A Claude client stops its agent loop unless the turn
    // ends with stop_reason "tool_use" (#18270), so an ordinary stop that
    // carried tool calls is promoted. Truncation, safety and refusal results
    // keep their own reason (see claudeStopReasonWithToolCalls).
    stop_reason: claudeStopReasonWithToolCalls(finishReason, hasToolCalls) || CLAUDE_STOP.END_TURN,
    stop_sequence: null,
    usage: claudeUsage
  };
}
