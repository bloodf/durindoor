// Unified thinking normalization: extract client intent → apply provider-native format.
// Config-driven: thinking format/limits come from capabilities.js + registry transport,
// never hardcoded per-model here. See .docs/thinking/plan.md MATRIX VI-A.

import { getCapabilitiesForModel } from "../../providers/capabilities.js";
import { getOpencodeGoEffortTiers } from "../../providers/thinkingLevels.js";
import { PROVIDERS } from "../../providers/index.js";
import { FORMATS } from "../formats.js";
import { parseSuffix, parseGemini4FixedTier } from "./thinkingSuffix.js";
import { isObject, isString } from "../../utils/typeChecks.js";
import { extractThinking } from "./thinkingUnified/intent.js";
import { assertDeclaredEffortsCanReason, normalizeToDeclaredTiers } from "./thinkingUnified/effortTiers.js";
import { resolveFormat, toLevel, stripAll, applyFormat } from "./thinkingUnified/native.js";

export { parseSuffix, stripThinkingSuffix, parseGemini4FixedTier } from "./thinkingSuffix.js";
export { catalogEffortIntent, extractThinking, captureThinking } from "./thinkingUnified/intent.js";
export {
  declaresNoReasoningTier, unsupportedReasoningEffortError, assertDeclaredEffortsCanReason,
  clampTierToSupported, normalizeToDeclaredTiers, resolveOpenAiEffort,
} from "./thinkingUnified/effortTiers.js";

// Routes that carry the native Gemini 4 tier contract: the direct Gemini API,
// Vertex and the Gemini CLI. The Antigravity route keeps its catalog presets
// (open-sse/providers/registry/antigravity.js) and is deliberately out of scope.
const GEMINI_4_DIRECT_ROUTES = new Set(["gemini", "vertex", "gemini-cli"]);

/**
 * Gemini 4 fixed-tier default for the direct Gemini routes (OmniRoute PR #21280,
 * parity row C093, upstream commit 3a9330c381564ca07a163e34c40c25921c0fb250).
 *
 * A `gemini-4-<family>-<tier>` id carries its own tier and a bare
 * `gemini-4-<family>` id carries that family's default level. The tier is a
 * default, never an override: an explicit client control — a level, a budget,
 * an effort, or a thinking opt-out — always wins over it.
 */
function gemini4FixedTierIntent(provider, model, body) {
  if (!GEMINI_4_DIRECT_ROUTES.has(provider)) return null;
  const spec = parseGemini4FixedTier(model);
  if (!spec?.defaultLevel) return null;
  // `thinking: false` is an explicit opt-out. extractThinking only reads the
  // object shape, so the fixed tier must not re-enable thinking here
  // (upstream applies its default after the same opt-out check).
  if (body?.thinking === false) return null;
  return { mode: "level", level: spec.defaultLevel };
}

// Public entry: normalize thinking for the resolved target format.
// Mutates and returns body. No-op when model has no reasoning capability.
// `intent` is a pre-captured config (from captureThinking on the original body);
// falls back to extracting from the current body when omitted.
export function applyThinking(targetFormat, model, body, provider = null, intent = undefined, modelCapabilities = null) {
  if (!body || !isObject(body)) return body;

  const { cleanModel, override } = parseSuffix(model);
  const caps = modelCapabilities || getCapabilitiesForModel(provider, cleanModel);
  // The Gemini 4 fixed tier fills in only when the request carries no thinking
  // control at all, so an explicit level, budget, effort or opt-out still wins.
  const fixedTier = gemini4FixedTierIntent(provider, cleanModel, body);
  const cfg = override || intent || extractThinking(body, cleanModel, provider, caps) || fixedTier;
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
