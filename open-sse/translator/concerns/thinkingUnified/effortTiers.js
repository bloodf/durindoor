/** Resolve declared effort contracts and local refusal errors before native rendering. */
import { getThinkingLevels, getThinkingLevelsFromCapabilities, hasUnknownThinkingLevels } from "../../../providers/thinkingLevels.js";
import { HTTP_STATUS } from "../../../config/runtimeConfig.js";

// Astra, Sol and Luna cannot disable reasoning: their published floor is
// `low`, so an unsupported `minimal` (client-sent, or "none" folded to
// "minimal" by the thinkingCanDisable:false clamp above) must not leak
// upstream as-is. Scoped to the exact GPT-6 provider/model rows so no other
// OpenAI-format model's effort resolution changes.
const GPT_6_MINIMAL_FLOOR_PROVIDERS = new Set(["openai", "codex", "cx"]);
const GPT_6_MINIMAL_FLOOR_MODELS = new Set(["gpt-6-astra", "gpt-6-sol", "gpt-6-luna"]);
function isAstraMinimalFloorModel(provider, model) {
  return GPT_6_MINIMAL_FLOOR_PROVIDERS.has(provider) && GPT_6_MINIMAL_FLOOR_MODELS.has(model);
}

// Effort tier order used to fold an unsupported request onto the nearest
// supported rung: the smallest supported tier at or above the request, else
// the highest supported tier. Same rule the upstream registry-tier clamp uses.
const EFFORT_TIER_ORDER = ["none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra"];

function hasReasoningTier(levels) {
  return levels.some((tier) => tier !== "none");
}

/** True when a reasoning model's declared efforts cannot enable reasoning (`["none"]`, or `[]` after thinkingCanDisable). */
export function declaresNoReasoningTier(caps, provider = null, model = null) {
  if (!caps?.reasoning) return false;
  const declared = getThinkingLevelsFromCapabilities(caps, provider, model);
  return Array.isArray(declared) && !hasReasoningTier(declared);
}

/**
 * HTTP 400 for an explicit reasoning request on a model whose declared efforts
 * cannot enable reasoning (only `none`, or nothing once `none` is filtered out
 * by `thinkingCanDisable: false`). Folding the request onto `none` would turn
 * reasoning off without telling the caller; forwarding it would send a tier the
 * model does not declare. Same `statusCode` convention as invalid tool schemas,
 * which chatCore returns to the client as a local 400.
 * @param {string} level - requested effort
 * @param {string[]} supported - declared efforts
 * @param {string|null} model
 */
export function unsupportedReasoningEffortError(level, supported, model = null) {
  const declared = supported.length ? supported.join(", ") : "no efforts";
  const remedy = supported.includes("none") ? 'omit the reasoning effort or send "none"' : "omit the reasoning effort";
  const error = new Error(
    `Reasoning effort "${level}" is not supported by model "${model || "(unknown)"}": ` +
    `it declares ${declared}, which cannot enable reasoning; ${remedy}`
  );
  error.statusCode = HTTP_STATUS.BAD_REQUEST;
  error.unsupportedReasoningEffort = true;
  return error;
}

/**
 * Refuse a thinking intent the model's declared efforts cannot carry, before
 * any provider-specific rendering. Runs for every thinking format (OpenAI,
 * Responses, DeepSeek, Claude adaptive/budget, Gemini, Qwen, ...), so no lane
 * can fold the request onto `none` or forward an undeclared tier.
 *
 * Only a declared set with no reasoning tier triggers it: `["none"]`, or `[]`
 * once `thinkingCanDisable: false` removes `none`. A level, `auto` or budget
 * request is refused; `none` is refused only when the model cannot disable.
 * @param {object|null} cfg - unified thinking intent
 * @param {object} caps - resolved capabilities
 * @param {string|null} provider
 * @param {string|null} model
 */
export function assertDeclaredEffortsCanReason(cfg, caps, provider = null, model = null) {
  if (!cfg || !declaresNoReasoningTier(caps, provider, model)) return;
  const declared = getThinkingLevelsFromCapabilities(caps, provider, model);
  if (cfg.mode === "none" && caps.thinkingCanDisable !== false) return;
  const level = cfg.mode === "level" ? cfg.level
    : cfg.mode === "budget" ? `budget ${cfg.budget}`
      : cfg.mode === "none" ? "none" : "auto";
  // Report what the operator declared, before thinkingCanDisable filtering.
  const reported = Array.isArray(caps.thinkingEfforts) ? caps.thinkingEfforts : declared;
  throw unsupportedReasoningEffortError(level, caps.thinkingCanDisable === false ? [] : reported, model);
}

/**
 * Clamp one effort tier onto a model's declared tier set.
 *
 * A reasoning request (any tier other than `none`, including unknown tiers) is
 * never folded onto `none`. When the declared set has no reasoning tier at all
 * (`["none"]`), the request throws {@link unsupportedReasoningEffortError}.
 * @param {string} level
 * @param {string[]} supported
 * @param {string|null} [model] - only used in the error message
 * @returns {string} the requested tier when supported, else the nearest rung
 */
export function clampTierToSupported(level, supported, model = null) {
  if (!Array.isArray(supported) || !supported.length) return level;
  if (supported.includes(level)) return level;
  const ranked = supported
    .map((tier) => ({ tier, rank: EFFORT_TIER_ORDER.indexOf(tier) }))
    .filter((entry) => entry.rank >= 0 && (level === "none" || entry.tier !== "none"))
    .sort((a, b) => a.rank - b.rank);
  if (!ranked.length) {
    if (level !== "none" && !hasReasoningTier(supported)) throw unsupportedReasoningEffortError(level, supported, model);
    return level;
  }
  const requestedRank = EFFORT_TIER_ORDER.indexOf(level);
  const nearest = ranked.find((entry) => entry.rank >= requestedRank);
  return nearest ? nearest.tier : ranked[ranked.length - 1].tier;
}

/**
 * Fold a thinking intent onto a model's declared effort tiers.
 *
 * A disable request on a model whose declared tiers exclude "none" is floored
 * onto the lowest declared tier instead of switching thinking off, and a tier
 * the model does not declare is folded onto the nearest supported rung. The
 * result is the same intent for every lane (chat, messages, responses).
 */
export function normalizeToDeclaredTiers(cfg, supported) {
  if (!cfg || !Array.isArray(supported) || !supported.length) return cfg;
  if (cfg.mode === "none") {
    if (supported.includes("none")) return cfg;
    return { ...cfg, mode: "level", level: supported[0] };
  }
  if (cfg.mode === "level") {
    const level = clampTierToSupported(cfg.level, supported);
    return level === cfg.level ? cfg : { ...cfg, mode: "level", level };
  }
  return cfg;
}

// Map requested OpenAI effort to a level the model accepts.
// Preserve when listed in getThinkingLevels; else nearest high-end sibling.
// Unknown/empty metadata keeps legacy safe max/ultra → xhigh clamp.
// The unlisted OpenAI Responses fallback (levels unknown, no declared efforts)
// forwards known OpenAI wire efforts, including max. `ultra` folds to max.
// An unrecognized effort becomes `high` so an unverified tier is not sent.
export function resolveOpenAiEffort(level, provider, model, caps = null) {
  if (!level) return level;
  // Adaptive intent must resolve to an OpenAI wire effort.
  if (level === "auto") level = "high";
  if (hasUnknownThinkingLevels(caps)) {
    if (level === "ultra") return "max";
    return EFFORT_TIER_ORDER.includes(level) ? level : "high";
  }
  const allowed = caps ? getThinkingLevelsFromCapabilities(caps, provider, model) : getThinkingLevels(provider, model);
  if (Array.isArray(allowed)) {
    if (allowed.includes(level)) return level;
    // Declared efforts that cannot enable reasoning: refuse instead of sending
    // "none" (silently disabling) or the undeclared tier.
    if (level !== "none" && !hasReasoningTier(allowed)) throw unsupportedReasoningEffortError(level, allowed, model);
    // Declared tiers beat the unlisted fallback. A known effort, and an
    // unrecognized one ranked as high, moves to the next higher non-none tier.
    // When every declared tier is lower, the compatibility fallback applies:
    // minimal/none → low, ultra → max, max/ultra → xhigh, high, then the first declared non-none tier.
    if (level !== "none" && Array.isArray(caps?.thinkingEfforts)) {
      const ranked = allowed
        .filter((tier) => tier !== "none" && EFFORT_TIER_ORDER.includes(tier))
        .sort((a, b) => EFFORT_TIER_ORDER.indexOf(a) - EFFORT_TIER_ORDER.indexOf(b));
      if (!ranked.length) return EFFORT_TIER_ORDER.includes(level) ? level : "high";
      const rank = EFFORT_TIER_ORDER.indexOf(level);
      const requestedRank = rank < 0 ? EFFORT_TIER_ORDER.indexOf("high") : rank;
      const nearest = ranked.find((tier) => EFFORT_TIER_ORDER.indexOf(tier) >= requestedRank);
      if (nearest) return nearest;
    }
    if (["minimal", "none"].includes(level) && allowed.includes("low")) return "low";
    if (level === "ultra" && allowed.includes("max")) return "max";
    if (["ultra", "max"].includes(level) && allowed.includes("xhigh")) return "xhigh";
    if (allowed.includes("high")) return "high";
    // Never fold a reasoning request onto "none".
    return (level === "none" ? allowed[0] : allowed.find((tier) => tier !== "none")) || level;
  }
  if (level === "ultra" || level === "max") return "xhigh";
  if ((level === "minimal" || level === "none") &&
  (isAstraMinimalFloorModel(provider, model) || /grok-(?:4\.(?:[5-7]|20)|build-latest)/i.test(model || ""))) return "low";
  return level;
}

