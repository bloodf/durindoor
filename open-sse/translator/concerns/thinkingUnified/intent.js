/** Extract client intent without mutating request fields; precedence lives here. */
import { getCapabilitiesForModel } from "../../../providers/capabilities.js";
import { isObject, isString } from "../../../../src/shared/utils/typeChecks.js";
import { declaresNoReasoningTier } from "./effortTiers.js";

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

// Extract unified thinking intent from a request body (post-translation, mixed shapes).
// Returns { mode, budget?, level? } or null when no thinking intent present.
export function extractThinking(body, model = null, provider = null, modelCapabilities = null) {
  if (!body || !isObject(body)) return null;

  // Claude output_config.effort (explicit) — priority over adaptive thinking
  const oc = body.output_config?.effort;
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

  // Gemini shape. Keep candidate order explicit so a blank or unsupported
  // nested override does not hide a valid fallback at another spelling/path.
  const geminiConfigs = [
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
  const explicitLevels = [
    ...geminiConfigs.flatMap((config) => config && isObject(config)
      ? [config.thinkingLevel, config.thinking_level] : []),
    body.thinkingLevel,
    body.thinking_level,
  ];
  const caps = modelCapabilities || getCapabilitiesForModel(provider, model || "");
  const nativeGeminiLevels = caps?.thinkingFormat === "gemini-level";
  // First explicit level this lane does not recognize: an unknown native
  // Gemini string, or a non-string value. Normally skipped (passthrough lets
  // the upstream judge it); a none-only model refuses it below (#2648).
  let unrecognizedLevel = null;
  for (const candidate of explicitLevels) {
    if (candidate === undefined || candidate === null || candidate === false) continue;
    if (!isString(candidate)) {
      unrecognizedLevel ??= JSON.stringify(candidate) ?? String(candidate);
      continue;
    }
    if (!candidate.trim()) continue;
    const trimmed = candidate.trim();
    if (nativeGeminiLevels) {
      const level = trimmed.toLowerCase();
      if (["minimal", "low", "medium", "high"].includes(level)) return { mode: "level", level };
      if (level !== "none" && level !== "off") unrecognizedLevel ??= level;
      continue;
    }
    return { mode: "level", level: trimmed.toLowerCase() };
  }
  for (const tc of geminiConfigs) {
    if (tc && isObject(tc)) {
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
  }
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

