/** Extract client intent without mutating request fields; precedence lives here. */
import { getCapabilitiesForModel, isGemini4PlusModel } from "../../../providers/capabilities.js";
import { isObject, isString } from "../../../utils/typeChecks.js";
import { declaresNoReasoningTier } from "./effortTiers.js";

// Gemini family ids. `gemma-*` rows share the Gemini wire but are a different
// model family, so they keep their own handling.
const GEMINI_FAMILY = /(?:^|\/)gemini-/i;

/**
 * Thinking intent implied by a catalog-resolved `-<effort>` model ID (OmniRoute
 * #21347 port, see resolveSyncedClaudeEffortVariant in src/sse/services/model.js).
 * Unlike a `model(level)` suffix, which overrides the body, this is a default.
 * Precedence, highest first:
 * 1. provider thinking mode `none`/`off`: always drops the resolved effort.
 *    `none` strips the body's thinking fields before this runs, so the body
 *    alone cannot show that the provider disabled thinking; read the setting.
 * 2. any explicit thinking/reasoning field in the request, or one injected by
 *    a provider level setting: wins over the resolved effort.
 * 3. the resolved effort.
 * @param {object} body - request body after the provider thinking override
 * @param {string|undefined} effort - resolved effort, if any
 * @param {{ mode?: string } | null} [providerThinking] - provider thinking setting
 * @returns {{ mode: "level", level: string } | null}
 */
export function catalogEffortIntent(body, effort, providerThinking = null) {
  if (!isString(effort) || !effort) return null;
  if (providerThinking?.mode === "none" || providerThinking?.mode === "off") return null;
  return extractThinking(body) ? null : { mode: "level", level: effort };
}

// Gemini thinking configs, in the order the wire accepts them. Keep candidate
// order explicit so a blank or unsupported nested override does not hide a
// valid fallback at another spelling/path.
function geminiThinkingConfigs(body) {
  return [
    body.thinkingConfig,
    body.thinking_config,
    body.generationConfig?.thinkingConfig,
    body.generationConfig?.thinking_config,
    body.generation_config?.thinkingConfig,
    body.generation_config?.thinking_config,
    body.request?.thinkingConfig,
    body.request?.thinking_config,
    body.request?.generationConfig?.thinkingConfig,
    body.request?.generationConfig?.thinking_config,
    body.request?.generation_config?.thinkingConfig,
    body.request?.generation_config?.thinking_config,
  ];
}

// Explicit Gemini thinking levels, in wire order.
function geminiExplicitLevels(body) {
  return [
    ...geminiThinkingConfigs(body).flatMap((config) => config && isObject(config)
      ? [config.thinkingLevel, config.thinking_level] : []),
    body.thinkingLevel,
    body.thinking_level,
  ];
}

/**
 * First explicit level this lane recognizes: an unknown native Gemini string,
 * or a non-string value. Normally skipped (passthrough lets the upstream judge
 * it); a none-only model refuses it below (#2648).
 * @returns {{ level: string|null, unrecognizedLevel: string|null }}
 */
function pickExplicitGeminiLevel(candidates, nativeGeminiLevels) {
  let unrecognizedLevel = null;
  for (const candidate of candidates) {
    if (candidate === undefined || candidate === null || candidate === false) continue;
    if (!isString(candidate)) {
      unrecognizedLevel ??= JSON.stringify(candidate) ?? String(candidate);
      continue;
    }
    if (!candidate.trim()) continue;
    const trimmed = candidate.trim();
    if (nativeGeminiLevels) {
      const level = trimmed.toLowerCase();
      if (["minimal", "low", "medium", "high"].includes(level)) return { level, unrecognizedLevel };
      if (level !== "none" && level !== "off") unrecognizedLevel ??= level;
      continue;
    }
    return { level: trimmed.toLowerCase(), unrecognizedLevel };
  }
  return { level: null, unrecognizedLevel };
}

/**
 * The explicit Claude budget: `thinking` with `type: "enabled"` and a numeric
 * `budget_tokens`. `budget_tokens: 0` is the dynamic-thinking sentinel, so it
 * still counts as an explicit budget (upstream OmniRoute #6813 / #21280).
 */
function explicitThinkingBudget(body) {
  const t = body.thinking;
  if (!isObject(t) || t.type !== "enabled") return null;
  const budget = Number(t.budget_tokens);
  if (!Number.isFinite(budget)) return null;
  return budget > 0 ? { mode: "budget", budget } : { mode: "auto" };
}

/** The Gemini-native thinking budget, in wire order. */
function geminiConfigBudget(body) {
  for (const tc of geminiThinkingConfigs(body)) {
    if (!tc || !isObject(tc)) continue;
    const tb = Number(tc.thinkingBudget);
    if (Number.isFinite(tb)) {
      if (tb === 0) return { mode: "none" };
      if (tb < 0) return { mode: "auto" };
      return { mode: "budget", budget: tb };
    }
    const tbSnake = Number(tc.thinking_budget);
    if (Number.isFinite(tbSnake)) {
      if (tbSnake === 0) return { mode: "none" };
      if (tbSnake < 0) return { mode: "auto" };
      return { mode: "budget", budget: tbSnake };
    }
  }
  return null;
}

/**
 * The explicit thinking control a request carries: a level or a budget. Both
 * outrank `output_config.effort` on Gemini 4 (upstream OmniRoute #21280).
 */
function explicitGeminiControl(body, nativeGeminiLevels) {
  const { level } = pickExplicitGeminiLevel(geminiExplicitLevels(body), nativeGeminiLevels);
  if (level) return { mode: "level", level };
  return explicitThinkingBudget(body) || geminiConfigBudget(body);
}

// Extract unified thinking intent from a request body (post-translation, mixed shapes).
// Returns { mode, budget?, level? } or null when no thinking intent present.
export function extractThinking(body, model = null, provider = null, modelCapabilities = null) {
  if (!body || !isObject(body)) return null;

  const caps = modelCapabilities || getCapabilitiesForModel(provider, model || "");
  const nativeGeminiLevels = caps?.thinkingFormat === "gemini-level";
  const gemini4Plus = isGemini4PlusModel(model);

  // The OpenAI-shaped `output_config.effort` reaches a Gemini native-level
  // model from Gemini 4 onwards; an earlier one (3.x) stays on
  // `reasoning_effort` (upstream OmniRoute #21280, row C099). A budget-based
  // Gemini (2.5) keeps its historical `output_config.effort` handling, and
  // every non-Gemini target keeps the Claude-native control.
  const honoursOutputConfigEffort =
  !(GEMINI_FAMILY.test(String(model || "")) && nativeGeminiLevels && !gemini4Plus);

  // Gemini 4 and later: an explicit level or budget outranks
  // `output_config.effort` (upstream OmniRoute #21280, row C094).
  if (gemini4Plus) {
    const explicit = explicitGeminiControl(body, nativeGeminiLevels);
    if (explicit) return explicit;
  }

  // Claude output_config.effort (explicit) — priority over adaptive thinking.
  // The OpenAI-shaped read is gated above; the Claude-native one is not.
  const oc = honoursOutputConfigEffort ? body.output_config?.effort : null;
  if (isString(oc) && oc) {
    const e = oc.toLowerCase();
    if (e === "none" || e === "off") return { mode: "none" };
    if (e === "auto") return { mode: "auto" };
    return { mode: "level", level: e };
  }

  // camelCase `reasoningEffort` (OpenCode provider options, port of 9router #1936) wins over snake_case.
  const effort = body.reasoningEffort ?? body.reasoning_effort ?? (isObject(body.reasoning) ? body.reasoning?.effort : null);

  /**
   * Explicit Claude disable/budget intent wins over provider-injected effort.
   * Only Z.AI's generic enabled shape without a budget defers to its effort.
   */
  const t = body.thinking;
  // A boolean `thinking: false` is a disable control, not an absent one
  // (upstream OmniRoute #21280): the body carries no budget and no level, so
  // it would otherwise fall through as "no thinking intent".
  if (t === false) return { mode: "none" };
  if (t && isObject(t)) {
    if (t.type === "disabled") return { mode: "none" };
    if (t.type === "between_tools") {
      const level = isString(effort) ? effort.toLowerCase() : null;
      return level && level !== "auto" ? { mode: "level", level, thinkingType: "between_tools" } : { mode: "auto", thinkingType: "between_tools" };
    }
    if (t.type === "adaptive" || t.type === "enabled") {
      const budget = Number(t.budget_tokens);
      if (Number.isFinite(budget) && budget > 0) return { mode: "budget", budget };
      if (Number.isFinite(budget) || t.type === "adaptive" || !isString(effort) || !effort) return { mode: "auto" };
    }
  }

  // OpenAI chat / Responses shape; also Z.AI's generic enabled/no-budget shape.
  if (isString(effort) && effort) {
    const e = effort.toLowerCase();
    if (e === "none" || e === "off") return { mode: "none" };
    if (e === "auto") return { mode: "auto" };
    return { mode: "level", level: e };
  }

  // Ollama shape: boolean auto/off or a named effort level.
  if (body.think !== undefined) {
    const value = body.think;
    if (value === false) return { mode: "none" };
    if (value === true) return { mode: "auto" };
    if (isString(value)) {
      const level = value.toLowerCase().trim();
      if (["none", "off", "false"].includes(level)) return { mode: "none" };
      if (["auto", "true"].includes(level)) return { mode: "auto" };
      if (level) return { mode: "level", level: level === "xhigh" ? "max" : level };
    }
    return value ? { mode: "auto" } : { mode: "none" };
  }

  // Gemini shape.
  const { level: explicitLevel, unrecognizedLevel } = pickExplicitGeminiLevel(geminiExplicitLevels(body), nativeGeminiLevels);
  if (explicitLevel) return { mode: "level", level: explicitLevel };
  const configBudget = geminiConfigBudget(body);
  if (configBudget) return configBudget;
  // A model declaring no reasoning tier must see an explicit but unrecognized
  // level as a reasoning request, so applyThinking answers with a local 400
  // instead of forwarding it unchanged. Other models keep native passthrough.
  if (unrecognizedLevel !== null && declaresNoReasoningTier(caps, provider, model)) {
    return { mode: "level", level: unrecognizedLevel };
  }

  // Qwen shape
  if (body.enable_thinking === false) return { mode: "none" };
  if (body.enable_thinking === true) {
    const tb = Number(body.thinking_budget);
    if (Number.isFinite(tb) && tb > 0) return { mode: "budget", budget: tb };
    return { mode: "auto" };
  }

  return null;
}

// Capture thinking intent from a body. Alias of extractThinking, named for clarity
// at the call-site where intent is snapshotted before format translation.
export function captureThinking(body, model = null, provider = null, modelCapabilities = null) {
  return extractThinking(body, model, provider, modelCapabilities);
}
