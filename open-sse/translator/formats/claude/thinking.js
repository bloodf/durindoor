/**
 * Claude thinking/tool-choice preparation concern.
 *
 * Owns:
 * - model/provider predicates for thinking history (`isAdaptiveThinkingModel`,
 *   `handlesThinkingBlocks`) and synthetic placeholders (`buildThinkingPlaceholder`:
 *   signed with the default signature except for DeepSeek, which stays unsigned),
 * - `reconcileClaudeThinkingBudget`: clamps max_tokens to the model/custom ceiling and
 *   keeps `budget_tokens < max_tokens` (GLM Anthropic hosts also get a derived budget),
 * - `enforceClaudeToolChoiceThinking`: downgrades a forced tool_choice to "auto" when
 *   the body or the model thinks. Must run after thinking is finalized.
 *
 * Helpers mutate the given body in place and return the same reference.
 * Signature validation of historical blocks stays in the `claude.js` facade passes.
 */
import { DEFAULT_THINKING_CLAUDE_SIGNATURE } from "../../../config/defaultThinkingSignature.js";
import { CLAUDE_BLOCK } from "../../schema/index.js";
import { getCapabilitiesForModel } from "../../../providers/capabilities.js";
import { DEFAULT_MAX_TOKENS } from "../../../config/runtimeConfig.js";
import { isObject } from "../../../../src/shared/utils/typeChecks.js";
import { GLM_ANTHROPIC_PROVIDERS, EFFORT_LEVELS, effortToBudget } from "../../concerns/thinking.js";

// Adaptive-thinking models (Fable/Mythos) do not support unsigned or default-
// signature historical thinking blocks and must never receive synthetic placeholders.
export function isAdaptiveThinkingModel(model) {
  return /claude-(fable|mythos)/i.test(model || "");
}

export function handlesThinkingBlocks(provider) {
  return provider === "claude" || provider?.startsWith("anthropic-compatible") || provider === "deepseek";
}

export function buildThinkingPlaceholder(provider) {
  const block = {
    type: CLAUDE_BLOCK.THINKING,
    thinking: "."
  };

  // DeepSeek's Anthropic-compatible endpoint requires a thinking block in
  // thinking mode, but it does not need Anthropic's signed-thinking fallback.
  if (provider !== "deepseek") {
    block.signature = DEFAULT_THINKING_CLAUDE_SIGNATURE;
  }

  return block;
}

/** Room kept for the answer above a derived thinking budget, as in the reconcile step below. */
const GLM_THINKING_RESPONSE_ROOM = 1024;

/**
 * Z.ai's Anthropic endpoint rejects an enabled thinking block that has no
 * budget_tokens (HTTP 400 "missing field budget_tokens") or one below the
 * lowest level budget. A valid explicit budget is kept. A missing or too-small
 * one comes from the local level map: the effort already on the wire, else
 * medium. A derived budget is clamped to the model's thinkingRange and to
 * max_tokens minus answer room; when max_tokens cannot hold the floor, thinking
 * is dropped instead of sending an invalid request. An explicit budget that
 * does not fit max_tokens is left to the raise-then-fit step in
 * reconcileClaudeThinkingBudget. Adaptive, disabled and absent thinking are untouched.
 */
function ensureGlmAnthropicThinkingBudget(body, provider) {
  const thinking = body.thinking;
  if (!isObject(thinking) || thinking.type !== "enabled") return;
  const range = getCapabilitiesForModel(provider, body.model).thinkingRange;
  const floor = Math.max(effortToBudget("low"), range?.min ?? 0);
  const explicit = Number(thinking.budget_tokens);
  if (Number.isFinite(explicit) && explicit >= floor) return;
  if (Number.isFinite(explicit) && explicit > 0) {
    thinking.budget_tokens = floor;
    return;
  }
  const effort = String(body.reasoning_effort ?? "").toLowerCase();
  let budget = effortToBudget(EFFORT_LEVELS.includes(effort) ? effort : "medium");
  if (range?.max != null && budget > range.max) budget = range.max;
  const maxTokens = Number(body.max_tokens);
  if (Number.isFinite(maxTokens) && maxTokens > 0) {
    budget = Math.min(budget, Math.floor(maxTokens) - GLM_THINKING_RESPONSE_ROOM);
  }
  if (budget < floor) {
    delete body.thinking;
    return;
  }
  body.thinking = { ...thinking, budget_tokens: budget };
}

/**
 * Keep Anthropic's strict token contract valid after unified thinking has
 * applied a budget. Shared by translated requests and native Claude
 * passthrough so neither path can send `budget_tokens >= max_tokens`.
 */
export function reconcileClaudeThinkingBudget(body, provider = "claude", customMaxOutput = null) {
  if (!body || !isObject(body)) return body;
  const glmAnthropic = GLM_ANTHROPIC_PROVIDERS.has(provider);
  if (!body.max_tokens && !glmAnthropic) return body;

  // Custom-model maxOutput overrides the static catalog ceiling; the thinking
  // budget is then fitted inside the already-clamped cap.
  const ceiling = (Number.isFinite(customMaxOutput) && customMaxOutput > 0 ? customMaxOutput : null) ?? (
  getCapabilitiesForModel(provider, body.model).maxOutput || DEFAULT_MAX_TOKENS);
  if (body.max_tokens > ceiling) body.max_tokens = ceiling;
  if (glmAnthropic) ensureGlmAnthropicThinkingBudget(body, provider);
  if (!body.max_tokens) return body;

  if (
  body.thinking?.type === "enabled" &&
  body.thinking.budget_tokens &&
  body.thinking.budget_tokens >= body.max_tokens)
  {
    body.max_tokens = Math.min(body.thinking.budget_tokens + 1024, ceiling);
    if (body.thinking.budget_tokens >= body.max_tokens) {
      // Anthropic requires budget_tokens strictly below max_tokens. The 1024
      // floor assumes a roomy ceiling; a small custom maxOutput may not fit
      // it, so fall back to leaving at least 1 output token, and disable
      // thinking entirely when even that can't fit.
      const fitted = Math.min(Math.max(1024, body.max_tokens - 1024), body.max_tokens - 1);
      if (fitted >= 1) {
        body.thinking.budget_tokens = fitted;
      } else {
        delete body.thinking;
      }
    }
  }

  return body;
}

// Anthropic accepts only "auto" and "none" while thinking is on; these two
// prefill the assistant turn and are rejected.
const FORCED_TOOL_CHOICE_TYPES = new Set(["any", "tool"]);

/**
 * Drop a forced tool choice that Anthropic rejects while thinking is on:
 *
 *   tool_choice: type "tool" and "any" are not supported for this model.
 *
 * A forced choice prefills the assistant turn, which cannot coexist with the
 * thinking/tool-use response format; only "auto" and "none" are accepted.
 *
 * Two ways a request qualifies, and the second is the one that bit us:
 *
 * 1. The body asks for thinking — "enabled" (explicit budget) or "adaptive"
 *    (effort-driven). MUST be evaluated after thinking is finalized, since an
 *    adaptive request downgraded to "enabled" still conflicts.
 *
 * 2. The MODEL always thinks. Fable 5.1 is `thinkingCanDisable: false`, so the
 *    server reasons regardless of what the body says — a request with no
 *    `thinking` field at all is still refused. Checking only the body misses
 *    every OpenAI-format client, because translation emits no thinking key.
 *
 * "auto" is weaker than "any" — the model may answer without calling a tool —
 * but it is the documented substitute, and a soft tool call beats a hard 400.
 * For a model that cannot stop thinking there is no other option.
 * `disable_parallel_tool_use` is preserved so a caller that asked for a single
 * tool call still gets at most one.
 */
export function enforceClaudeToolChoiceThinking(body, model = "", provider = "claude") {
  if (!body || !isObject(body)) return body;
  if (!FORCED_TOOL_CHOICE_TYPES.has(body.tool_choice?.type)) return body;

  const requested = body.thinking?.type;
  const bodyThinks = requested === "enabled" || requested === "adaptive";
  const modelAlwaysThinks = model
    ? getCapabilitiesForModel(provider, model).thinkingCanDisable === false
    : false;
  if (!bodyThinks && !modelAlwaysThinks) return body;

  const { type: _forced, name: _name, ...rest } = body.tool_choice;
  body.tool_choice = { ...rest, type: "auto" };
  return body;
}
