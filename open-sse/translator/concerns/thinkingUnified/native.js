/** Own wire-format selection, field replacement and provider output floors.
 * Callers validate intent first and capture display/type before stripping controls.
 */
import { getCapabilitiesForModel, isGemini4Model } from "../../../providers/capabilities.js";
import { getThinkingLevels, getThinkingLevelsFromCapabilities, getOpencodeGoEffortTiers, isNativeDeepSeekV4 } from "../../../providers/thinkingLevels.js";
import { PROVIDERS } from "../../../providers/index.js";
import { FORMATS } from "../../formats.js";
import { GLM_ANTHROPIC_PROVIDERS, budgetToLevel, effortToBudget, effortToThinkingLevel } from "../thinking.js";
import { isObject, isString } from "../../../../src/shared/utils/typeChecks.js";
import { clampTierToSupported, resolveOpenAiEffort } from "./effortTiers.js";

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

// Resolve thinking format: provider override > capability > derive(targetFormat).
export function resolveFormat(targetFormat, model, provider, caps = null) {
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
export function toLevel(cfg) {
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
export function stripAll(body, preserveOutputConfig = false, preserveResponsesReasoning = false) {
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

// Apply unified thinking config to body in the resolved provider-native format.
// `targetFormat` is the wire format the body is dispatched on: the native
// thinking shape alone does not tell whether the marker is valid there.
export function applyFormat(fmt, body, cfg, caps, model = null, provider = null, requestedDisplay = undefined, requestedThinkingType = undefined, targetFormat = null) {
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

