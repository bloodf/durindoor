// Unified thinking normalization: extract client intent → apply provider-native format.
// Config-driven: thinking format/limits come from capabilities.js + registry transport,
// never hardcoded per-model here. See .docs/thinking/plan.md MATRIX VI-A.

import { getCapabilitiesForModel, isGemini4Model } from "../../providers/capabilities.js";
import { getThinkingLevels, getThinkingLevelsFromCapabilities, getOpencodeGoEffortTiers, hasUnknownThinkingLevels, isNativeDeepSeekV4 } from "../../providers/thinkingLevels.js";
import { PROVIDERS } from "../../providers/index.js";
import { FORMATS } from "../formats.js";
import { GLM_ANTHROPIC_PROVIDERS, LEVEL_TO_BUDGET, budgetToLevel, effortToBudget, effortToThinkingLevel } from "./thinking.js";
import { parseSuffix, stripThinkingSuffix } from "./thinkingSuffix.js";
import { isObject, isString } from "../../../src/shared/utils/typeChecks.js";
import { HTTP_STATUS } from "../../config/runtimeConfig.js";

export { parseSuffix, stripThinkingSuffix } from "./thinkingSuffix.js";

// Map a target wire-format to its native thinking format (when capability has none).
const FORMAT_TO_NATIVE = {
  openai: "openai",
  "openai-responses": "openai",
  "openai-response": "openai",
  codex: "openai",
  claude: "claude-budget",
  gemini: "gemini-budget",
  "gemini-cli": "gemini-budget",
  vertex: "gemini-budget",
  antigravity: "gemini-budget",
  kiro: "kiro"
};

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

// Resolve thinking format: provider override > capability > derive(targetFormat).
function resolveFormat(targetFormat, model, provider, caps = null) {
  const resolvedCaps = caps || getCapabilitiesForModel(provider, model);
  // An explicitly persisted custom-model thinkingFormat (customKeys marker)
  // outranks the registry-level provider default (e.g. a custom model behind
  // OpenRouter that speaks claude-style thinking, not "openai").
  if (
  resolvedCaps?.thinkingFormat &&
  resolvedCaps.customKeys instanceof Set &&
  resolvedCaps.customKeys.has("thinkingFormat"))
  {
    return resolvedCaps.thinkingFormat;
  }
  // Antigravity uses the Gemini request envelope even for Claude models.
  if (targetFormat === FORMATS.ANTIGRAVITY && resolvedCaps.reasoning) {
    return resolvedCaps.thinkingFormat === "gemini-budget" ? "gemini-budget" : "gemini-level";
  }
  // Dynamic OpenAI-compatible gateways speak the OpenAI wire format regardless
  // of the underlying model family. A Qwen model served through such a gateway
  // must emit reasoning_effort, not native enable_thinking/thinking_budget,
  // which strict compatible upstreams reject with HTTP 400 (port of
  // decolua/9router #2800). An explicit persisted thinkingFormat (handled above)
  // still wins for operators who know their upstream speaks a native format.
  if (isString(provider) && provider.startsWith("openai-compatible-")) {
    return targetFormat === FORMATS.OPENAI_RESPONSES || targetFormat === FORMATS.OPENAI_RESPONSE
      ? "openai-responses" : "openai";
  }
  // DeepSeek on the OpenCode Go Messages lane speaks Claude adaptive thinking.
  if (provider === "opencode-go" && targetFormat === FORMATS.CLAUDE &&
    /^deepseek-/i.test(model.split("/").at(-1))) return "claude-adaptive";
  // Model-scoped Ox Alpha metadata is narrower than OpenCode's gateway-wide
  // default and must retain its low/high/max enum.
  if (resolvedCaps.thinkingFormat === "openai-low-high-max") return resolvedCaps.thinkingFormat;
  // A transports[] entry may declare the thinking shape its endpoint accepts; it wins over
  // the model's thinkingFormat, which describes the Chat wire (upstream 9router d07e5bc3).
  const transportFmt = provider ? PROVIDERS[provider]?.transports?.find((t) => t.format === targetFormat)?.thinkingFormat : null;
  if (transportFmt) return transportFmt;
  const providerFmt = provider ? PROVIDERS[provider]?.thinkingFormat : null;
  if (providerFmt) return providerFmt;
  // The unlisted OpenAI Responses fallback needs the nested reasoning shape even
  // after custom metadata declares its effort enum; the flag picks the wire, not levels.
  if (resolvedCaps.thinkingLevelsUnknown && targetFormat === FORMATS.OPENAI_RESPONSES) return "openai-responses";
  if (resolvedCaps.thinkingFormat) return resolvedCaps.thinkingFormat;
  return FORMAT_TO_NATIVE[targetFormat] || "openai";
}

// Convert unified config to a budget number (for budget-based formats).
function toBudget(cfg, range) {
  let budget;
  if (cfg.mode === "budget") budget = cfg.budget;else
  if (cfg.mode === "level") budget = effortToBudget(cfg.level);else
  if (cfg.mode === "auto") return -1;
  if (!Number.isFinite(budget)) return undefined;
  if (range) {
    if (range.min != null && budget < range.min) budget = range.min;
    if (range.max != null && budget > range.max) budget = range.max;
  }
  return budget;
}

// Convert unified config to a discrete level string.
function toLevel(cfg) {
  if (cfg.mode === "level") return cfg.level;
  if (cfg.mode === "budget") return budgetToLevel(cfg.budget) || "medium";
  if (cfg.mode === "auto") return "auto";
  return null;
}

function toGeminiThinkingLevel(cfg) {
  const raw = cfg.mode === "auto" ? "high" : toLevel(cfg) || "high";
  return effortToThinkingLevel(raw);
}

/**
 * Resolve unified intent to a value accepted by Claude adaptive thinking.
 * Unsupported levels — including the literal "auto" from adaptive intent, which
 * Anthropic rejects with HTTP 400 — fall back to high; minimal uses the nearest
 * lower level. (Upstream #3792)
 */
function toClaudeAdaptiveEffort(cfg, caps, provider, model) {
  const level = toLevel(cfg);
  const allowed = getThinkingLevelsFromCapabilities(caps, provider, model);
  if (allowed?.includes(level)) return level;
  if (level === "minimal" && allowed?.includes("low")) return "low";
  return "high";
}

/** Fold client effort spellings to the exact Kimi Code wire enum. */
function toKimiReasoningEffort(cfg) {
  const level = toLevel(cfg);
  if (level === "auto" || level == null) return "high";
  if (["ultra", "max", "xhigh"].includes(level)) return "max";
  if (["high", "medium"].includes(level)) return "high";
  if (["low", "minimum", "minimal", "light"].includes(level)) return "low";
  return null;
}
/** Map unified effort onto Ox Alpha's always-on low/high/max wire enum. */
function toLowHighMaxLevel(cfg) {
  const level = toLevel(cfg);
  if (["none", "minimal", "low"].includes(level)) return "low";
  if (["medium", "high"].includes(level)) return "high";
  if (["xhigh", "max", "ultra"].includes(level)) return "max";
  return null;
}

/** Convert unified intent to Ollama's top-level `think` field. */
function toOllamaThink(cfg, supportedLevels) {
  if (cfg.mode === "auto") return true;
  const level = toLevel(cfg);
  if (!level || level === "auto") return true;
  if (level === "minimal") return "low";
  if (level === "xhigh") return supportedLevels?.includes("max") ? "max" : "high";
  if (["low", "medium", "high", "max"].includes(level)) {
    return level === "max" && !supportedLevels?.includes("max") ? "high" : level;
  }
  return "medium";
}


/** Minimum maxOutputTokens by Gemini thinkingLevel. */
const GEMINI_LEVEL_OUTPUT_FLOOR = {
  minimal: 4096,
  low: 8192,
  medium: 16384,
  high: 65535
};

/**
 * Minimum maxOutputTokens for a numeric thinkingBudget (gemini-2.5 style).
 * `budget === -1` (dynamic) and non-finite inputs map to a safe default.
 */
function geminiBudgetOutputFloor(budget) {
  if (budget === -1) return 32768;
  if (!Number.isFinite(budget)) return 32768;
  if (budget <= 1024) return 8192;
  if (budget <= 8192) return 16384;
  if (budget <= 24576) return 32768;
  return 65535;
}

/** Output floor for a named thinkingLevel (defaults to `high` when unknown). */
function geminiLevelOutputFloor(level) {
  return GEMINI_LEVEL_OUTPUT_FLOOR[level] || GEMINI_LEVEL_OUTPUT_FLOOR.high;
}

/**
 * Resolve the generationConfig object thinking fields live on. gemini-cli /
 * antigravity wrap the request in `{ request: { generationConfig } }`; target
 * that envelope's generationConfig when present, else the top-level one,
 * creating whichever is missing.
 */
function getGeminiGenerationConfig(body) {
  if (body.request && isObject(body.request)) {
    if (!body.request.generationConfig || !isObject(body.request.generationConfig)) {
      body.request.generationConfig = {};
    }
    return body.request.generationConfig;
  }
  if (!body.generationConfig || !isObject(body.generationConfig)) {
    body.generationConfig = {};
  }
  return body.generationConfig;
}

function setGeminiThinking(body, tc) {
  const gc = getGeminiGenerationConfig(body);
  gc.thinkingConfig = tc;
}

/**
 * Raise maxOutputTokens to at least `floor` (clamped to caps.maxOutput when
 * known). Never lowers an existing, larger value; never exceeds the provider cap.
 */
function ensureGeminiOutputFloor(body, floor, caps) {
  const cap = Number.isFinite(caps?.maxOutput) ? caps.maxOutput : floor;
  const target = Math.min(floor, cap);
  const gc = getGeminiGenerationConfig(body);
  const current = Number(gc.maxOutputTokens);
  if (!Number.isFinite(current) || current < target) {
    gc.maxOutputTokens = target;
  }
}

// Strip normalized thinking controls while retaining ordinary Responses reasoning
// properties (for example summary and mode) that remain valid on that endpoint.
function stripAll(body, preserveOutputConfig = false, preserveResponsesReasoning = false) {
  const targets = [body];
  if (body.params && isObject(body.params) && Array.isArray(body.params.messages)) {
    targets.push(body.params);
  }
  for (const target of targets) {
    delete target.thinking;
    delete target.reasoning_effort;
    // Nested objects below may be shared with the client's body or with another combo target
    // (the per-target body copy is shallow): replace them, never delete inside them.
    if (preserveResponsesReasoning && target.reasoning && isObject(target.reasoning) && !Array.isArray(target.reasoning)) {
      const { effort: _effort, ...reasoning } = target.reasoning;
      if (Object.keys(reasoning).length === 0) delete target.reasoning;
      else target.reasoning = reasoning;
    } else {
      delete target.reasoning;
    }
    delete target.thinkingConfig;
    delete target.enable_thinking;
    delete target.thinking_budget;
    if (preserveOutputConfig && target.output_config && isObject(target.output_config)) {
      const { effort, ...outputConfig } = target.output_config;
      if (Object.keys(outputConfig).length) target.output_config = outputConfig;
      else delete target.output_config;
    } else {
      delete target.output_config;
    }
    delete target.think;
    if (target.generationConfig?.thinkingConfig !== undefined) {
      const { thinkingConfig: _thinking, ...generationConfig } = target.generationConfig;
      target.generationConfig = generationConfig;
    }
    if (target.request?.generationConfig?.thinkingConfig !== undefined) {
      const { thinkingConfig: _thinking, ...generationConfig } = target.request.generationConfig;
      target.request = { ...target.request, generationConfig };
    }
  }
}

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

// Apply unified thinking config to body in the resolved provider-native format.
// `targetFormat` is the wire format the body is dispatched on: the native
// thinking shape alone does not tell whether the marker is valid there.
function applyFormat(fmt, body, cfg, caps, model = null, provider = null, requestedDisplay = undefined, requestedThinkingType = undefined, targetFormat = null) {
  const none = cfg.mode === "none";
  const canDisable = caps.thinkingCanDisable !== false;
  // Model cannot disable thinking → clamp "none" to minimal effort instead.
  const eff = none && !canDisable ? { mode: "level", level: "minimal" } : cfg;

  switch (fmt) {
    case "openai":{
        if (none && canDisable) {body.reasoning_effort = "none";break;}
        const level = toLevel(eff);
        // Config-driven: preserve supported effort; nearest sibling otherwise.
        // A Step model behind a compatible gateway keeps an explicit level (decolua/9router#5064).
        const keepExplicit = caps.thinkingFormat === "step" && eff.mode === "level";
        if (level) body.reasoning_effort = keepExplicit ? level : resolveOpenAiEffort(level, provider, model, caps);
        if (caps.thinkingType === "adaptive") body.thinking = { type: "adaptive" };
        break;
      }
    case "openai-responses": {
        // Responses API nests effort as reasoning:{effort,summary}; strict upstreams reject
        // top-level reasoning_effort / thinking:{type}. "none" is expressed by omitting reasoning,
        // which leaves the upstream default effort. The unlisted OpenAI fallback cannot send
        // "none" blindly (GPT-6 Astra/Sol rows reject it); once custom metadata declares its
        // efforts, "none" goes on the wire when listed and floors to the lowest tier otherwise.
        const declaredLevels = none && canDisable && caps.thinkingLevelsUnknown === true ?
          getThinkingLevelsFromCapabilities(caps, provider, model) : null;
        if (none && canDisable && !declaredLevels?.length) {delete body.reasoning;break;}
        const level = declaredLevels?.length ? clampTierToSupported("none", declaredLevels, model) : toLevel(eff);
        if (level) {
          const current = isObject(body.reasoning) ? body.reasoning : {};
          body.reasoning = { ...current, effort: declaredLevels?.length ? level : resolveOpenAiEffort(level, provider, model, caps) };
          if (!body.reasoning.summary) body.reasoning.summary = "auto";
        }
        delete body.reasoning_effort;
        break;
      }
    case "openai-low-high-max": {
        const level = toLowHighMaxLevel(eff);
        if (level) body.reasoning_effort = level;
        break;
      }
    case "llmtr": {
        // LLMTR Chat Completions accepts a boolean reasoning switch.
        body.reasoning = !(none && canDisable);
        break;
      }
    case "tokenmarket": {
        // Token Market exposes a provider-agnostic boolean switch under
        // extra_body rather than portable effort levels or thinking budgets.
        // Other extra_body routing controls (e.g. provider sort preferences)
        // must survive, so this merges rather than replacing the object.
        // `isObject` here accepts null and arrays, so guard both: an array or a
        // null extra_body must be replaced, not written through.
        if (!body.extra_body || !isObject(body.extra_body) || Array.isArray(body.extra_body)) body.extra_body = {};
        body.extra_body.enable_thinking = !(none && canDisable);
        break;
      }
    case "ollama":{
        // Ollama `/api/chat` accepts only top-level `think`, never reasoning_effort.
        if (none && canDisable) {body.think = false;break;}
        body.think = toOllamaThink(eff, getThinkingLevels(provider, model));
        break;
      }
    case "commandcode":{
        const level = eff.mode === "auto" ? "high" : toLevel(eff);
        const levels = getThinkingLevels(provider, model);
        if (level && levels?.includes(level)) {
          const params = body.params && isObject(body.params) ? body.params : body;
          params.reasoning_effort = level;
        }
        break;
      }
    case "claude-adaptive":{
        // `between_tools` is Sonnet 5.5's only non-adaptive native mode. It
        // accepts no extra thinking fields and only low|medium|high effort.
        const effort = toClaudeAdaptiveEffort(eff, caps, provider, model);
        if (requestedThinkingType === "between_tools" && caps.thinkingModes?.includes("between_tools") &&
          (cfg.mode === "auto" || (cfg.mode === "level" && ["low", "medium", "high"].includes(cfg.level)))) {
          body.output_config = { ...body.output_config, effort };
          body.thinking = { type: "between_tools" };
          break;
        }
        if (none && canDisable) {body.thinking = { type: "disabled" };break;}
        body.output_config = { ...body.output_config, effort };
        // Opus 4.7/4.8/Sonnet5/Fable5/Mythos5 default thinking.display to "omitted",
        // so default to summarized to keep reasoning summary flowing to clients —
        // but a client that explicitly asked for a display mode (e.g. "omitted"
        // to suppress the summary) wins over that default.
        // Harmless on 4.6/Sonnet4.6 where "summarized" is already the default.
        body.thinking = { type: "adaptive", display: requestedDisplay || "summarized" };
        break;
      }
    case "claude-budget":{
        if (none && canDisable) {body.thinking = { type: "disabled" };break;}
        const budget = toBudget(eff, caps.thinkingRange);
        body.thinking = budget === -1 ? { type: "enabled" } : { type: "enabled", budget_tokens: budget || 8192 };
        if (requestedDisplay) body.thinking.display = requestedDisplay;
        break;
      }
    case "gemini-level":{
        // Antigravity serves xhigh (Hydrogen, Neon) and max (Claude 5.5) natively; keep a
        // tier the model declares, and fold max onto xhigh where only xhigh exists
        // (upstream 9router 767d7aeb0b).
        const agLevels = ["antigravity", "ag", "agy"].includes(provider) ?
          (caps.thinkingEfforts || (/claude-(sonnet|opus)-5[.-]5/i.test(model || "") ? getThinkingLevels(provider, model) : null) || []) : [];
        const requested = String(toLevel(eff) || "").toLowerCase();
        let level = none ? "minimal" :
          ["xhigh", "max"].includes(requested) && agLevels.includes(requested) ? requested :
          requested === "max" && agLevels.includes("xhigh") ? "xhigh" : toGeminiThinkingLevel(eff);
        // Antigravity tiers: none/minimal asked for no visible thoughts even though the level is floored to low.
        // Gemini 4 floors "none" to low as well, so the opt-out must hide thoughts (OmniRoute #21280).
        const hideThoughts = none && isGemini4Model(model) ||
          caps.thinkingFloorHidesThoughts === true && level === "minimal";
        const allowed = caps.thinkingEfforts;
        const nativeTopTier = ["xhigh", "max"].includes(level) && agLevels.includes(level);
        if (!nativeTopTier && Array.isArray(allowed) && allowed.length && !allowed.includes(level)) {
          level = ["none", "minimal"].includes(level) && allowed.includes("low") ?
            "low" : allowed.includes("high") ? "high" : allowed[0];
        }
        setGeminiThinking(body, { thinkingLevel: level, includeThoughts: !hideThoughts && level !== "minimal" });
        ensureGeminiOutputFloor(body, geminiLevelOutputFloor(level), caps);
        break;
      }
    case "gemini-budget":{
        if (none && canDisable) {setGeminiThinking(body, { thinkingBudget: 0, includeThoughts: false });break;}
        const budget = toBudget(eff, caps.thinkingRange);
        setGeminiThinking(body, { thinkingBudget: budget ?? -1, includeThoughts: true });
        ensureGeminiOutputFloor(body, geminiBudgetOutputFloor(budget ?? -1), caps);
        break;
      }
    case "zai":{
        // Z.ai ignores thinking.disabled → must use enable_thinking:false to turn off.
        if (none && canDisable) {body.enable_thinking = false;delete body.thinking;break;}
        // Always-on models reason without an enable marker. Anthropic-wire
        // upstreams require budget_tokens on a thinking block, so the redundant
        // marker is rejected there — omit it and keep the reasoning effort.
        if (canDisable || targetFormat !== FORMATS.CLAUDE) body.thinking = { type: "enabled" };
        // The Anthropic wire requires budget_tokens on an enabled block, so a
        // client's explicit budget must survive (even for always-on models,
        // where it still caps reasoning). A missing budget is filled later by
        // reconcileClaudeThinkingBudget, once max_tokens is final.
        if (targetFormat === FORMATS.CLAUDE && GLM_ANTHROPIC_PROVIDERS.has(provider) && cfg.mode === "budget") {
          const budget = toBudget(cfg, caps.thinkingRange);
          if (Number.isFinite(budget) && budget > 0) body.thinking = { type: "enabled", budget_tokens: budget };
        }
        // Other Claude-wire routes serving GLM need the same field (decolua/9router#4877).
        // GLM_ANTHROPIC_PROVIDERS get a max_tokens-aware one from reconcileClaudeThinkingBudget.
        if (targetFormat === FORMATS.CLAUDE && body.thinking && !GLM_ANTHROPIC_PROVIDERS.has(provider)) {
          const budget = toBudget(eff, caps.thinkingRange);
          body.thinking.budget_tokens = budget > 0 ?
          Math.max(effortToBudget("low"), budget) : effortToBudget("medium");
        }
        // Coding Plan GLM-5.3/Flash scalar tiers: primary thinking guide,
        // source-owner Decision38 qualification (2026-11-28). Chat Completion
        // evidence does not establish Anthropic endpoint acceptance.
        // Ark-compatible object effort remains independently normalized.
        const level = toLevel(eff);
        const objectEffort = ["minimal", "low", "medium", "high"].includes(level) ?
        level : ["xhigh", "max"].includes(level) ? "high" : "medium";
        body.reasoning_effort = ["glm-5.3", "glm-5.3-flash"].includes(model?.toLowerCase()) &&
        ["none", "minimal", "low"].includes(level) ? "low" :
        ["xhigh", "max"].includes(level) ? "max" : "high";
        body.reasoning = { effort: objectEffort };
        break;
      }
    case "qwen-effort": {
      if (none) { body.reasoning_effort = "none"; break; }
      const level = toLevel(eff);
      if (!level || level === "auto") break;
      body.reasoning_effort = level === "minimal" ? "low"
        : ["high", "max", "ultra"].includes(level) ? "xhigh" : level;
      break;
    }
    case "qwen":{
        if (none && canDisable) {body.enable_thinking = false;break;}
        body.enable_thinking = true;
        const budget = toBudget(eff, caps.thinkingRange);
        if (Number.isFinite(budget) && budget > 0) body.thinking_budget = budget;
        break;
      }
    case "deepseek":{
        // OpenCode Go declares model-scoped DeepSeek effort tiers (the same rows
        // the catalog advertises). The intent was already folded onto the
        // declared set in applyThinking, so the tier is forwarded verbatim and
        // a tier the model does not declare never reaches the wire.
        const goTiers = getOpencodeGoEffortTiers(provider, model);
        if (goTiers) {
          const requested = eff.mode === "none" ? "none" : (toLevel(eff) || "high");
          const tier = clampTierToSupported(requested === "auto" ? "high" : requested, goTiers, model);
          body.reasoning_effort = tier;
          body.thinking = { type: tier === "none" ? "disabled" : "enabled" };
          break;
        }
        if (none && canDisable) {body.thinking = { type: "disabled" };break;}
        body.thinking = { type: "enabled" };
        // Native DeepSeek V4 accepts reasoning_effort "max"; legacy V3.2 models
        // (deepseek-chat/deepseek-reasoner) only accept low/high on the wire.
        const level = toLevel(eff);
        const wantsMax = level === "xhigh" || level === "max";
        // OpenCode Zen's free deepseek-v4.1-flash publishes low|high|max and
        // forwards the level verbatim, so collapsing low/max to high would make
        // them unreachable (upstream 313559f4).
        if (/deepseek-v4\.1-flash-free/i.test(model || "")) {
          body.reasoning_effort = wantsMax ? "max" : level === "low" || level === "minimal" ? "low" : "high";
          break;
        }
        body.reasoning_effort = wantsMax && isNativeDeepSeekV4(provider, model) ? "max" : "high";
        break;
      }
    case "kimi":{
        if (none && canDisable) {body.thinking = { type: "disabled" };break;}
        const levels = getThinkingLevels(provider, model);
        const effort = levels?.length === 1 && levels[0] === "max" ? "max" : toKimiReasoningEffort(eff);
        if (effort) body.reasoning_effort = effort;
        break;
      }
    case "opencode":{
        // OpenCode gateway accepts none|low|medium|high|max on reasoning_effort.
        if (none && canDisable) {body.reasoning_effort = "none";break;}
        const level = toLevel(eff);
        if (!level || level === "auto") break;
        body.reasoning_effort = level === "minimal" ? "low" :
        ["xhigh", "ultra"].includes(level) ? "max" : level;
        break;
      }
    case "minimax":{
        // M3 adaptive; M2.x cannot disable (handled via canDisable clamp).
        body.thinking = { type: none && canDisable ? "disabled" : "adaptive" };
        break;
      }
    case "hunyuan":{
        if (none && canDisable) {body.thinking = { type: "disabled" };break;}
        const budget = toBudget(eff, caps.thinkingRange);
        body.thinking = budget === -1 ? { type: "enabled" } : { type: "enabled", budget_tokens: budget || 8192 };
        break;
      }
    case "step":{
        if (none && canDisable) break;
        const level = toLevel(eff);
        // Only a budget conversion is capped; explicit intent is preserved (decolua/9router#5064).
        const capped = eff.mode !== "level" && (level === "xhigh" || level === "max");
        if (level) body.reasoning_effort = capped ? "high" : level;
        break;
      }
    case "kiro":
      // Kiro thinking handled via system-tag injection in openai-to-kiro.js; no body field here.
      break;
    default:
      break;
  }
}

// Public entry: normalize thinking for the resolved target format.
// Mutates and returns body. No-op when model has no reasoning capability.
// `intent` is a pre-captured config (from captureThinking on the original body);
// falls back to extracting from the current body when omitted.
export function applyThinking(targetFormat, model, body, provider = null, intent = undefined, modelCapabilities = null) {
  if (!body || !isObject(body)) return body;

  const { cleanModel, override } = parseSuffix(model);
  const caps = modelCapabilities || getCapabilitiesForModel(provider, cleanModel);
  const cfg = override || intent || extractThinking(body, cleanModel, provider, caps);
  // Declared efforts that cannot enable reasoning refuse a reasoning request
  // here, before any early return or format-specific rendering (#2648).
  assertDeclaredEffortsCanReason(cfg, caps, provider, cleanModel);

  // ponytail: ceiling = ollama under claude transport. Lift into PROVIDERS[ollama].quirks
  // or a capability flag if a second native-claude provider lands.
  // Explicit custom thinking-related overrides (customKeys marker) must not be
  // bypassed by the native-Claude compatibility shortcut below.
  const hasExplicitThinkingOverride =
  modelCapabilities?.customKeys instanceof Set &&
  ["reasoning", "thinkingCanDisable", "thinkingRange", "thinkingFormat"].
  some((k) => modelCapabilities.customKeys.has(k));
  const preservesNativeClaudeThinking = (PROVIDERS[provider]?.quirks?.preserveNativeClaudeThinking ||
  provider === "ollama" ||
  provider === "ollama-local") &&
  !hasExplicitThinkingOverride;
  if (preservesNativeClaudeThinking && targetFormat === FORMATS.CLAUDE) {
    // WR-01: chatCore.js:66-68 injects `reasoning_effort` (OpenAI field) for level-mode
    // providerThinking configs. On the Claude wire it is not a valid Messages field.
    // Normalize to Claude shape: fold into output_config.effort unless a Claude-native
    // thinking field is already present (let the client's Claude field win). Keep the
    // early-return so stripAll does not undo Claude-native fields.
    if (body.reasoning_effort) {
      if (body.thinking) {
        delete body.reasoning_effort;
      } else {
        // Copy, not edit: output_config may be shared with another combo target.
        body.output_config = { ...body.output_config };
        if (!body.output_config.effort) body.output_config.effort = body.reasoning_effort;
        delete body.reasoning_effort;
      }
    }
    return body;
  }

  // Grok Build (grok-cli) rejects reasoning.effort but still accepts summary/
  // encrypted-content continuity. Let the executor own the wire normalization so
  // a caller-supplied summary is not stripped by the reasoning:false capability.
  // Upstream decolua/9router#2590.
  if (provider === "grok-cli" && cleanModel === "grok-build") {
    return body;
  }

  // OpenCode Go publishes model-scoped DeepSeek effort tiers (the same rows the
  // catalog advertises). Fold the requested tier onto the declared set once,
  // before any lane renders it, so the chat, messages and responses lanes all
  // carry a rung the model accepts.
  const goTiers = getOpencodeGoEffortTiers(provider, cleanModel);
  const tieredCfg = goTiers ? normalizeToDeclaredTiers(cfg, goTiers) : cfg;

  // Model cannot reason → strip any stray thinking fields.
  if (!caps.reasoning) {
    stripAll(body, targetFormat === FORMATS.CLAUDE);
    return body;
  }
  if (!tieredCfg) return body;
  if ((provider === "minimax" || provider === "minimax-cn") && /^MiniMax-M[23]/.test(cleanModel)) {
    const reasoningDetails = body.reasoning && isObject(body.reasoning) ? { ...body.reasoning } : {};
    stripAll(body, targetFormat === FORMATS.CLAUDE);
    const disabled = tieredCfg.mode === "none" && caps.thinkingCanDisable !== false;
    const level = tieredCfg.mode === "none" && !disabled ? "low" : toLevel(tieredCfg);
    if (targetFormat === FORMATS.OPENAI_RESPONSES || targetFormat === FORMATS.OPENAI_RESPONSE) {
      if (disabled || level && level !== "auto") {
        body.reasoning = { ...reasoningDetails, effort: disabled ? "none" : level };
      }
    } else {
      body.thinking = { type: disabled ? "disabled" : "adaptive" };
      if ((cleanModel === "MiniMax-M3.1-Flash" || cleanModel === "MiniMax-M3.1-Flash-Preview") && level && level !== "auto") {
        if (targetFormat === FORMATS.CLAUDE) body.output_config = { ...body.output_config, effort: level };
        else body.reasoning_effort = level;
      }
    }
    return body;
  }

  // Interactions Hydrogen has a distinct documented enum; do not apply the
  // generic Gemini xhigh-to-high conversion. Unsupported intents are omitted.
  if (provider === "gemini-interactions" && cleanModel === "gemini-4-hydrogen") {
    stripAll(body, false);
    if (cfg.mode === "level" && ["low", "medium", "high", "xhigh"].includes(cfg.level)) {
      body.reasoning_effort = cfg.level;
    }
    return body;
  }

  const fmt = resolveFormat(targetFormat, cleanModel, provider, caps);
  // Anthropic's `display` (summarized | omitted) decides whether thinking text
  // comes back at all; capture what the client asked for before stripAll wipes
  // body.thinking, so an explicit client choice survives the reformat.
  const requestedDisplay = isString(body.thinking?.display) ? body.thinking.display : undefined;
  const requestedThinkingType = body.thinking?.type || tieredCfg.thinkingType;
  stripAll(body, targetFormat === FORMATS.CLAUDE, targetFormat === FORMATS.OPENAI_RESPONSES || targetFormat === FORMATS.OPENAI_RESPONSE);
  applyFormat(fmt, body, tieredCfg, caps, cleanModel, provider, requestedDisplay, requestedThinkingType, targetFormat);
  // A compatible DeepSeek gateway can validate the explicit source budget.
  if (targetFormat === FORMATS.OPENAI && provider?.startsWith("openai-compatible-") &&
    caps.thinkingFormat === "deepseek" && ["openai", "deepseek"].includes(fmt) &&
    tieredCfg.mode === "budget" && Number.isFinite(tieredCfg.budget) && tieredCfg.budget > 0) {
    body.thinking = { type: "enabled", budget_tokens: tieredCfg.budget };
  }
  if (provider === "kimi" && targetFormat === FORMATS.CLAUDE) {
    // Moonshot Messages exposes effort through output_config, not OpenAI reasoning_effort.
    if (body.reasoning_effort) body.output_config = { ...body.output_config, effort: body.reasoning_effort };
    delete body.reasoning_effort;
    delete body.thinking;
  }
  return body;
}

// Apply per-transport requestDefaults from the provider registry when the client
// did not set a field. Multi-endpoint providers can scope defaults to a format
// (e.g. MiniMax openai transport → reasoning_split).
// Ported from upstream decolua/9router PR #2525 (head 72385571c6).
export function applyTransportRequestDefaults(targetFormat, body, provider = null) {
  if (!body || !isObject(body) || !provider) return body;
  const config = PROVIDERS[provider];
  if (!config) return body;

  let defaults = null;
  const transports = config.transports;
  if (Array.isArray(transports) && transports.length) {
    defaults = transports.find((t) => t.format === targetFormat)?.requestDefaults;
  } else {
    defaults = config.requestDefaults ?? config.transport?.requestDefaults;
  }

  if (!defaults || !isObject(defaults)) return body;
  for (const [key, value] of Object.entries(defaults)) {
    if (body[key] === undefined) body[key] = value;
  }
  return body;
}
