// Model capabilities — what each model can read/do beyond plain text.
//
// Fallback order (first match wins), result merged over DEFAULT_CAPABILITIES:
//   1. PROVIDER_CAPABILITIES[provider][model]  — provider-specific override
//   2. MODEL_CAPABILITIES[model]               — canonical exact id (handles exceptions)
//   3. PATTERN_CAPABILITIES                     — glob match, ordered specific -> generic
//   4. DEFAULT_CAPABILITIES                     — safe floor (always returned)
//
// ── HOW TO ADD / UPDATE A MODEL ──────────────────────────────────────
// First-party model pages are authoritative for curated native metadata:
//   vendorModelCapabilities.js — OpenAI, Anthropic, xAI, and MiniMax
// Provider rows describe the served API/OAuth/reseller contract, not merely a
// model's trained maximum. models.dev can corroborate other families, but
// cannot override verified vendor maxima or turn defaults into ceilings.
// `vision`/`audioInput`/`videoInput` describe native input; hosted search and
// image-generation tools belong in `search`/`supportedTools`, not modalities.

import { isCursorProvider } from "./cursorProviders.js";
import { matchPattern } from "./pricing.js";
import {
  KIRO_GPT_5_6_FAMILY,
  buildKiroGpt56Variants,
  isKiroFamilyProvider } from
"./models/kiroVariants.js";
import { normalizeModelId } from "./models/schema.js";
import { COMMANDCODE_MAX_TOKENS } from "../config/commandcode.js";
import REGISTRY from "./registry/index.js";
import { AUDITED_PROVIDER_CAPABILITIES } from "./vendorModelCapabilities.js";
import { stripThinkingSuffix } from "../translator/concerns/thinkingSuffix.js";
import { OPENAI_RESPONSES_FAMILY } from "../config/openaiResponsesFamily.js";


/**
 * Safe feature floor — every resolved result is merged over this.
 * Unknown token limits remain unknown, not a 200K/64K provider guarantee.
 */
import { isBoolean, isObject, isString } from "../utils/typeChecks.js";
export const DEFAULT_CAPABILITIES = {
  // input modalities
  vision: false, // read images
  pdf: false, // read PDF / documents
  audioInput: false, // read audio
  videoInput: false, // read video
  // output modalities
  imageOutput: false, // generate images
  audioOutput: false, // generate audio
  videoOutput: false, // generate videos
  // features
  structuredOutput: false,
  promptCaching: false,
  search: false, // built-in web search tool / grounding
  tools: true, // function / tool calling
  reasoning: false, // thinking / reasoning
  // thinking wire format (only meaningful when reasoning:true). null → derive from transport.format.
  // enum: openai|openai-low-high-max|commandcode|claude-adaptive|claude-budget|gemini-level|gemini-budget|zai|qwen|deepseek|kimi|opencode|minimax|hunyuan|step|kiro
  thinkingFormat: null,
  thinkingCanDisable: true, // false → model cannot turn thinking off (clamp to min instead of disable)
  thinkingEfforts: null,
  thinkingType: null,
  thinkingModes: null,
  supportedTools: null,
  maxInput: undefined,
  thinkingRange: null, // { min, max } for budget formats; null = no clamp
  // limits (tokens)
  contextWindow: null,
  maxOutput: null
};

/** AI Horde's OpenAI text-template facade exposes text generation only and publishes no fixed limits. */
const AI_HORDE_CAPABILITIES = {
  vision: false,
  tools: false,
  reasoning: false,
  contextWindow: undefined,
  maxOutput: undefined
};

// Service kinds describe endpoint semantics, not chat-model family names.
const MEDIA_CAPABILITIES = {
  vision: false,
  pdf: false,
  audioInput: false,
  videoInput: false,
  imageOutput: false,
  audioOutput: false,
  videoOutput: false,
  tools: false,
  reasoning: false,
  search: false,
  thinkingFormat: null,
  contextWindow: null,
  maxOutput: null
};
const SERVICE_KIND_CAPABILITIES = {
  imageToText: { vision: true },
  image: { ...MEDIA_CAPABILITIES, imageOutput: true },
  stt: { ...MEDIA_CAPABILITIES, audioInput: true },
  tts: { ...MEDIA_CAPABILITIES, audioOutput: true },
  video: { ...MEDIA_CAPABILITIES, videoOutput: true },
  music: { ...MEDIA_CAPABILITIES, audioOutput: true },
  realtime: { ...MEDIA_CAPABILITIES, audioInput: true, audioOutput: true, tools: true },
  audio: { ...MEDIA_CAPABILITIES, audioInput: true, audioOutput: true, tools: true },
  realtimeTranslation: { ...MEDIA_CAPABILITIES, audioInput: true, audioOutput: true },
  realtimeTranscription: { ...MEDIA_CAPABILITIES, audioInput: true },
  live: { ...MEDIA_CAPABILITIES, audioInput: true, audioOutput: true, tools: true },
  moderation: { ...MEDIA_CAPABILITIES },
  embedding: { ...MEDIA_CAPABILITIES },
  systemone: { ...MEDIA_CAPABILITIES },
  documentParsing: { ...MEDIA_CAPABILITIES, vision: true },
  ocr: { ...MEDIA_CAPABILITIES, vision: true }
};

export function capabilitiesFromServiceKind(kind) {
  return SERVICE_KIND_CAPABILITIES[kind] || null;
}


/** Providers that publish an output default, but no enforceable ceiling. */
function hasUnpublishedOutput(provider, model) {
  if (!isString(model)) return false;
  const id = model.toLowerCase();
  if (provider === "xai" && id.includes("grok") ||
  ["grok-cli", "gb", "opencode-zen", "ocz"].includes(provider) &&
  (id.includes("grok-build") || id.includes("grok-composer") || id.startsWith("grok-4"))) return true;
  if (["qoder", "qd", "qoder-cn", "qdc"].includes(provider) && id === "kmodel") return true;
  if ((provider === "cloudflare-ai" || provider === "cf") && id.startsWith("@cf/")) return true;
  if (provider === "ollama-local" && id === "llama3.2:1b") return true;
  return provider === "nvidia" && id === "moonshotai/kimi-k2.6";
}

/**
 * Canonical exact-id overrides — used for exceptions that patterns would
 * otherwise mis-match. Only declare deltas vs DEFAULT.
 */
export const MODEL_CAPABILITIES = {
  "claude-fable-5-2": { vision: true, pdf: true, reasoning: true, search: true, thinkingFormat: "claude-adaptive", thinkingCanDisable: false, contextWindow: 1000000, maxOutput: 128000 },
  "claude-haiku-5-5": { vision: true, pdf: true, reasoning: true, search: true, thinkingFormat: "claude-adaptive", contextWindow: 1000000, maxOutput: 128000 },
  /** DeepSeek V4 Flash Vision's exact bare and vendor-prefixed IDs share this override. */
  "deepseek-v4-flash-vision-exp": { vision: true, reasoning: true, thinkingFormat: "deepseek", contextWindow: 1000000, maxOutput: 384000 },
  /**
   * V4.1-Flash is natively multimodal (models.dev lists opencode-go/deepseek-v4.1-flash
   * with modalities.input ["text","image"]); the retired v4-flash / vision-exp ids route
   * to it upstream, so the live V4.1 ids carry the same image capability as the exp id
   * above. "deepseek-flash" is the GA id on the DeepSeek API; it previously fell through
   * to the generic *deepseek* pattern, whose 128K/64K limits are kept here. The repeated
   * fields are deliberate: an exact entry short-circuits the pattern table, so a
   * vision-only delta would drop them.
   */
  "deepseek-v4.1-flash": { vision: true, reasoning: true, thinkingFormat: "deepseek", thinkingEffortSupported: true, contextWindow: 1000000, maxOutput: 384000 },
  "deepseek-flash": { vision: true, reasoning: true, thinkingFormat: "deepseek", thinkingEffortSupported: true, contextWindow: 128000, maxOutput: 64000 },

  /** Kimi Code docs: canonical K3 supports 1M on Allegretto+ and can disable thinking. */
  k3: { vision: true, videoInput: true, reasoning: true, thinkingFormat: "kimi", thinkingCanDisable: true, thinkingEfforts: ["low", "high", "max"], contextWindow: 1048576, maxOutput: null },
  "k3-256k": { vision: true, videoInput: false, reasoning: true, thinkingFormat: "kimi", thinkingCanDisable: true, thinkingEfforts: ["low", "high", "max"], contextWindow: 262144, maxOutput: null },
  // Kimi Code's shortened registry names still serve K2.8 Preview and K2.7 HighSpeed.
  // https://www.kimi.com/code/docs/en/kimi-code/models.html
  "for-coding": { vision: true, videoInput: true, reasoning: true, thinkingFormat: "kimi", thinkingCanDisable: true, thinkingEfforts: ["low", "high", "max"], contextWindow: 1048576, maxOutput: null },
  "for-coding-highspeed": { vision: true, videoInput: true, reasoning: true, thinkingFormat: "kimi", thinkingCanDisable: false, contextWindow: 262144, maxOutput: null },
  /** Third-party registries retain the upstream `kimi-k3` ID and its verified 1M context. */
  "kimi-k3": { vision: true, videoInput: true, reasoning: true, structuredOutput: true, promptCaching: true, thinkingFormat: "kimi", thinkingCanDisable: false, thinkingEfforts: ["low", "high", "max"], contextWindow: 1048576, maxOutput: 1048576 },
  // https://platform.kimi.ai/docs/models.md — K3.1 Pro / Highspeed share K3 series 1M context + reasoning_effort.
  // https://platform.kimi.ai/docs/guide/use-reasoning-effort.md — low|high|max (default max); always reasons.
  // https://platform.kimi.ai/docs/guide/troubleshooting — default output 131072; max = 1048576 - prompt.
  // Kimi Code uses bare K3.1 identifiers.
  "k3.1-pro": { vision: true, videoInput: true, reasoning: true, thinkingFormat: "kimi", thinkingCanDisable: false, contextWindow: 1048576, maxOutput: 131072 },
  "k3.1-pro-highspeed": { vision: true, videoInput: true, reasoning: true, thinkingFormat: "kimi", thinkingCanDisable: false, contextWindow: 1048576, maxOutput: 131072 },
  "kimi-k3.1-pro": { vision: true, videoInput: true, reasoning: true, structuredOutput: true, promptCaching: true, thinkingFormat: "kimi", thinkingCanDisable: false, thinkingEfforts: ["low", "high", "max"], contextWindow: 1048576, maxOutput: 1048576 },
  "kimi-k3.1-pro-highspeed": { vision: true, videoInput: true, reasoning: true, structuredOutput: true, promptCaching: true, thinkingFormat: "kimi", thinkingCanDisable: false, thinkingEfforts: ["low", "high", "max"], contextWindow: 1048576, maxOutput: 1048576 },
  // https://platform.kimi.ai/docs/guide/kimi-k2-7-code-quickstart — vision+video, thinking always on, 262144 context.
  "kimi-k2.7-code": { vision: true, videoInput: true, reasoning: true, promptCaching: true, thinkingFormat: "kimi", thinkingCanDisable: false, contextWindow: 262144, maxOutput: null },
  "kimi-k2.7-code-highspeed": { vision: true, videoInput: true, reasoning: true, promptCaching: true, thinkingFormat: "kimi", thinkingCanDisable: false, contextWindow: 262144, maxOutput: null },
  // https://platform.kimi.ai/docs/models.md — vision (image/video), thinking and non-thinking, 262144 context.
  "kimi-k2.6": { vision: true, videoInput: true, reasoning: true, promptCaching: true, thinkingFormat: "kimi", thinkingCanDisable: true, contextWindow: 262144, maxOutput: null },
  // Claude 4.6/4.7/4.8 and Kiro Sonnet 5 have 1M context + adaptive thinking (override generic claude pattern)
  "claude-opus-4.6": { vision: true, pdf: true, reasoning: true, search: true, thinkingFormat: "claude-adaptive", contextWindow: 1000000, maxOutput: 128000 },
  "claude-opus-4.7": { vision: true, pdf: true, reasoning: true, search: true, thinkingFormat: "claude-adaptive", contextWindow: 1000000, maxOutput: 128000 },
  "claude-opus-4.8": { vision: true, pdf: true, reasoning: true, search: true, thinkingFormat: "claude-adaptive", contextWindow: 1000000, maxOutput: 128000 },
  "claude-opus-4.8-thinking": { vision: true, pdf: true, reasoning: true, search: true, thinkingFormat: "claude-adaptive", contextWindow: 1000000, maxOutput: 128000 },
  "claude-opus-4-8-thinking": { vision: true, pdf: true, reasoning: true, search: true, thinkingFormat: "claude-adaptive", contextWindow: 1000000, maxOutput: 128000 },
  // Explicit thinking variants keep the generation's 1M window rather than
  // falling through to the legacy budget-thinking family.
  "claude-opus-4.6-thinking": { vision: true, pdf: true, reasoning: true, search: true, thinkingFormat: "claude-adaptive", contextWindow: 1000000, maxOutput: 128000 },
  "claude-opus-4-6-thinking": { vision: true, pdf: true, reasoning: true, search: true, thinkingFormat: "claude-adaptive", contextWindow: 1000000, maxOutput: 128000 },
  "claude-opus-4.7-thinking": { vision: true, pdf: true, reasoning: true, search: true, thinkingFormat: "claude-adaptive", contextWindow: 1000000, maxOutput: 128000 },
  "claude-opus-4-7-thinking": { vision: true, pdf: true, reasoning: true, search: true, thinkingFormat: "claude-adaptive", contextWindow: 1000000, maxOutput: 128000 },
  // Kiro's agentic variants retain the verified generation's 1M window.
  "claude-opus-4.7-agentic": { vision: true, pdf: true, reasoning: true, search: true, thinkingFormat: "claude-adaptive", contextWindow: 1000000, maxOutput: 128000 },
  "claude-opus-4-7-agentic": { vision: true, pdf: true, reasoning: true, search: true, thinkingFormat: "claude-adaptive", contextWindow: 1000000, maxOutput: 128000 },
  "claude-opus-4.7-thinking-agentic": { vision: true, pdf: true, reasoning: true, search: true, thinkingFormat: "claude-adaptive", contextWindow: 1000000, maxOutput: 128000 },
  "claude-opus-4-7-thinking-agentic": { vision: true, pdf: true, reasoning: true, search: true, thinkingFormat: "claude-adaptive", contextWindow: 1000000, maxOutput: 128000 },
  "claude-opus-4.8-agentic": { vision: true, pdf: true, reasoning: true, search: true, thinkingFormat: "claude-adaptive", contextWindow: 1000000, maxOutput: 128000 },
  "claude-opus-4-8-agentic": { vision: true, pdf: true, reasoning: true, search: true, thinkingFormat: "claude-adaptive", contextWindow: 1000000, maxOutput: 128000 },
  "claude-opus-4.8-thinking-agentic": { vision: true, pdf: true, reasoning: true, search: true, thinkingFormat: "claude-adaptive", contextWindow: 1000000, maxOutput: 128000 },
  "claude-opus-4-8-thinking-agentic": { vision: true, pdf: true, reasoning: true, search: true, thinkingFormat: "claude-adaptive", contextWindow: 1000000, maxOutput: 128000 },
  "claude-sonnet-4.6": { vision: true, pdf: true, reasoning: true, search: true, thinkingFormat: "claude-adaptive", contextWindow: 1000000, maxOutput: 128000 },
  "claude-sonnet-5-thinking": { vision: true, pdf: true, reasoning: true, search: true, thinkingFormat: "claude-adaptive", contextWindow: 1000000, maxOutput: 128000 },
  "claude-sonnet-5-agentic": { vision: true, pdf: true, reasoning: true, search: true, thinkingFormat: "claude-adaptive", contextWindow: 1000000, maxOutput: 128000 },
  "claude-sonnet-5-thinking-agentic": { vision: true, pdf: true, reasoning: true, search: true, thinkingFormat: "claude-adaptive", contextWindow: 1000000, maxOutput: 128000 },

  /** Z.ai documents GLM-4.6V's 128K-token context and 32,768-token output limit. */
  "glm-4.6v": { vision: true, reasoning: true, thinkingFormat: "zai", contextWindow: 128000, maxOutput: 32768 },
  /**
   * Z.ai's primary model pages document these limits. The 2026-08-13 Models
   * APIs confirmed all text IDs below except the separately-routed vision ID.
   * https://docs.z.ai/guides/llm/glm-5.3
   * https://docs.z.ai/guides/llm/glm-5.2
   * https://docs.z.ai/guides/llm/glm-5.1
   * https://docs.z.ai/guides/llm/glm-5
   * https://docs.z.ai/guides/llm/glm-5-turbo
   * https://docs.z.ai/guides/llm/glm-4.7
   * https://docs.z.ai/guides/llm/glm-4.6
   * https://docs.z.ai/guides/llm/glm-4.5
   */
  // Source-owner Decision38: docs.z.ai/api-reference/llm/chat-completion.md
  // (eae4f3354f4233654e8e9257ad30710709bb753710e3c5af37717c4174803213)
  // declares low/high/max for exact GLM-5.3/Flash; no Anthropic parity claim.
  "glm-5.3": { reasoning: true, thinkingFormat: "zai", thinkingCanDisable: false, thinkingEfforts: ["low", "high", "max"], contextWindow: 1000000, maxOutput: 131072 },
  "glm-5.2": { reasoning: true, thinkingFormat: "zai", thinkingCanDisable: false, contextWindow: 1000000, maxOutput: 131072 },
  // Agnes AI (apihub.agnes-ai.com): both 3.0 models take text AND image URLs. Without these they
  // fell through to DEFAULT_CAPABILITIES (vision:false, 200k) and the router stripped images.
  "agnes-3.0-pro": { vision: true, reasoning: true, thinkingFormat: "openai", contextWindow: 512000, maxOutput: 65536 },
  "agnes-3.0-flash": { vision: true, reasoning: true, thinkingFormat: "openai", contextWindow: 512000, maxOutput: 65536 },
  // Upstream c61ee37d: z.ai docs say GLM-5.3-FLASH cannot disable thinking and carries the 1M window.
  "glm-5.3-flash": { vision: true, videoInput: true, pdf: true, reasoning: true, thinkingFormat: "zai", thinkingCanDisable: false, thinkingEfforts: ["low", "high", "max"], contextWindow: 1000000, maxOutput: 131072 },
  // OpenCode serves the same weights under this free id from its own inference
  // service, which rejects the zai `thinking` object (400 unknown field
  // "thinking") and accepts reasoning_effort (upstream 32c5f30a, probed on both
  // /inference/v1 and /zen/v1). The opencode lane already emits reasoning_effort
  // through its registry thinkingFormat; this row fixes opencode-zen.
  "glm-5.3-flash-free": { vision: true, videoInput: true, pdf: true, reasoning: true, thinkingFormat: "openai", thinkingCanDisable: false, contextWindow: 1000000, maxOutput: 128000 },
  "glm-5.1": { reasoning: true, thinkingFormat: "zai", thinkingCanDisable: false, contextWindow: 200000, maxOutput: 131072 },
  "glm-5": { reasoning: true, thinkingFormat: "zai", thinkingCanDisable: false, contextWindow: 200000, maxOutput: 131072 },
  "glm-5-turbo": { reasoning: true, thinkingFormat: "zai", thinkingCanDisable: false, contextWindow: 200000, maxOutput: 131072 },
  "glm-4.7": { reasoning: true, thinkingFormat: "zai", thinkingCanDisable: false, contextWindow: 200000, maxOutput: 131072 },
  "glm-4.7-flashx": { reasoning: true, thinkingFormat: "zai", contextWindow: 131072 },
  "glm-4.6": { reasoning: true, thinkingFormat: "zai", contextWindow: 200000, maxOutput: 131072 },
  // GLM-4.5 family publishes a 128K context; keep output unset because its 96K label is not an exact integer.
  "glm-4.5": { reasoning: true, thinkingFormat: "zai", contextWindow: 131072, maxOutput: undefined },
  "glm-4.5-air": { reasoning: true, thinkingFormat: "zai", contextWindow: 131072, maxOutput: undefined },
  "glm-4-32b-0414-128k": { reasoning: true, thinkingFormat: "zai", contextWindow: 131072 },

  // OpenCode Free ids that models.dev reports as reasoning-capable but no table
  // covered (upstream 4c58e7f3, #2690): without a row they fall through to
  // DEFAULT_CAPABILITIES (reasoning: false) and applyThinking() strips the
  // client's reasoning_effort. Modalities and limits are verbatim from
  // models.dev. The opencode lane keeps its registry "opencode" effort enum
  // (resolveFormat prefers it); the format here applies to other lanes such as
  // opencode-zen. big-pickle and x-preview-f-free already have provider rows.
  "space-bunny-free": { vision: true, videoInput: true, reasoning: true, thinkingFormat: "openai", contextWindow: 1048576, maxOutput: 524288 },
  "space-bunny": { vision: true, videoInput: true, reasoning: true, thinkingFormat: "openai", contextWindow: 1048576, maxOutput: 524288 },
  "exo-free": { vision: true, reasoning: true, thinkingFormat: "openai", contextWindow: 1048576, maxOutput: 131072 },
  "fledge-alpha-free": { vision: true, reasoning: true, thinkingFormat: "openai", contextWindow: 1048576, maxOutput: 131072 },
  "longcat-2.0": { reasoning: true, thinkingFormat: "openai", contextWindow: 1000000, maxOutput: 131072 },
  "longcat-2.0-free": { reasoning: true, thinkingFormat: "openai", contextWindow: 1000000, maxOutput: 131072 },
  "longcat-2.5-preview-free": { vision: true, reasoning: true, thinkingFormat: "openai", contextWindow: 1000000, maxOutput: 131072 },
  // OpenCode free-model windows published by its live catalog.
  "longcat-2.5-free": { reasoning: true, thinkingFormat: "openai", contextWindow: 1000000, maxOutput: 262144 },
  "iceman-free": { reasoning: true, thinkingFormat: "openai", contextWindow: 262144, maxOutput: 131072 },
  "inkling-2-small-free": { reasoning: true, thinkingFormat: "openai", contextWindow: 1048576, maxOutput: 131072 },
  "beam-free": { reasoning: true, thinkingFormat: "openai", contextWindow: 1048576, maxOutput: 131072 },
  "flint-40b-free": { reasoning: true, thinkingFormat: "openai", contextWindow: 262144, maxOutput: 65536 },
  "nemotron-3.5-super-vl-free": { reasoning: true, thinkingFormat: "openai", contextWindow: 1048576, maxOutput: 131072 },
  "jev-1.13-free": { reasoning: false, thinkingFormat: "openai", contextWindow: 64000, maxOutput: 32000 },
  "nemotron-3.5-lightning-free": { reasoning: true, thinkingFormat: "openai", contextWindow: 262144, maxOutput: 262144 },
  "hy4-flash-free": { reasoning: true, thinkingFormat: "openai", contextWindow: 1048576, maxOutput: 65536 },
  "tidepool-alpha-free": { reasoning: true, thinkingFormat: "openai", contextWindow: 1048576, maxOutput: 131072 },
  "north-mini-code-free": { reasoning: true, thinkingFormat: "openai", contextWindow: 256000, maxOutput: 64000 },
  "ring-2.6-1t-free": { reasoning: true, thinkingFormat: "openai", contextWindow: 262000, maxOutput: 66000 },

  // Qwen plain coder/text (no vision) — registry "vision-model" / "coder-model" aliases
  "vision-model": { vision: true, reasoning: true, thinkingFormat: "qwen", contextWindow: 1000000 },
  "coder-model": { reasoning: true, thinkingFormat: "qwen", contextWindow: 1000000 },


  // Grok CLI windows come from decolua/9router#2502's HAR-captured /v1/models; xAI documents 128K as a default, not an output ceiling.
  "grok-composer-2.5-fast": { vision: true, reasoning: false, search: false, thinkingFormat: null, contextWindow: 200000 },
  "grok-build": { vision: true, reasoning: false, search: false, thinkingFormat: null, contextWindow: 256000, maxOutput: null },
  // Canonical native IDs inherit the full audited metadata on compatible routes.
  // Explicit provider rows retain higher priority for OAuth and hosted variants.
  ...AUDITED_PROVIDER_CAPABILITIES.openai,
  ...AUDITED_PROVIDER_CAPABILITIES.anthropic,
  ...AUDITED_PROVIDER_CAPABILITIES.xai,
  ...AUDITED_PROVIDER_CAPABILITIES.minimax,
};

/**
 * MiniMax-M4 on the direct API-key providers (upstream 9router 7bf4dac6f):
 * 1M context, 262144 output, adaptive thinking that cannot be disabled.
 * Image and video input are declared per OmniRoute #22324; without them a
 * multimodal turn is stripped before it is forwarded.
 */
const MINIMAX_M4_CAPABILITIES = Object.freeze({
  tools: true,
  vision: true,
  videoInput: true,
  reasoning: true,
  thinkingFormat: "claude-adaptive",
  thinkingCanDisable: false,
  contextWindow: 1000000,
  maxOutput: 262144,
});

/**
 * Provider-specific capability overrides. Keyed by provider alias/id.
 */
// OpenAI reasoning models reject `reasoning_effort: "none"` outright
// ("Unsupported value: 'reasoning_effort' does not support 'none'"), so the
// GPT-5.6 family must clamp to the minimum instead of disabling. #4031
const KIRO_GPT_5_6_PROVIDER_CAPS = Object.fromEntries(
  KIRO_GPT_5_6_FAMILY.flatMap(buildKiroGpt56Variants).map((m) => [m.id, {
    vision: true, reasoning: true, search: true, thinkingCanDisable: false,
    thinkingFormat: "kiro", contextWindow: m.contextLength, maxOutput: 32000
  }])
);

// Copilot (github, GHE), NanoGPT, Kiro, Amazon Q and OpenDesign Go serve Claude 5.5 under dotted ids. Same models as the dashed
// rows (Opus 5.5 / Sonnet 5.5 reject thinking.type "disabled"; Sonnet takes "between_tools"),
// scoped per provider so other gateways (e.g. OpenRouter) keep their own handling.
const CLAUDE_5_5_DOTTED_BASE = { vision: true, pdf: true, reasoning: true, search: true, thinkingFormat: "claude-adaptive", thinkingCanDisable: false, contextWindow: 1000000, maxOutput: 128000 };
const CLAUDE_5_5_DOTTED_CAPS = {
  "claude-opus-5.5": CLAUDE_5_5_DOTTED_BASE,
  "claude-sonnet-5.5": { ...CLAUDE_5_5_DOTTED_BASE, thinkingModes: ["adaptive", "between_tools"] },
};
const KIRO_CLAUDE_5_5_CAPS = Object.fromEntries(
  Object.entries(CLAUDE_5_5_DOTTED_CAPS).flatMap(([id, caps]) =>
    ["", "-thinking", "-agentic", "-thinking-agentic"].map((suffix) => [id + suffix, caps]))
);

const ANTHROPIC_API_CAPABILITIES = AUDITED_PROVIDER_CAPABILITIES.anthropic;
// Codex-only models have no direct API counterpart. Published API model sizes
// live in vendorModelCapabilities.js and are reused by all Codex aliases.
const CODEX_ONLY_CAPABILITIES = {
  "gpt-6.2-sol": { vision: true, tools: true, reasoning: true, search: true, thinkingFormat: "openai", thinkingEfforts: ["low", "medium", "high", "xhigh", "max"], contextWindow: 500000, maxOutput: 128000 },
  "gpt-6.2-astra": { vision: true, tools: true, reasoning: true, search: true, thinkingFormat: "openai", thinkingEfforts: ["low", "medium", "high", "xhigh", "max"], contextWindow: 272000, maxOutput: 128000 },
  // GPT 6.3 Astra keeps the 6.2 Astra Codex window until a live Codex catalog reports a larger one.
  "gpt-6.3-astra": { vision: true, tools: true, reasoning: true, search: true, thinkingFormat: "openai", thinkingEfforts: ["low", "medium", "high", "xhigh", "max"], contextWindow: 272000, maxOutput: 128000 },
  "gpt-5.3-codex-spark": { vision: false, reasoning: true, search: true, thinkingFormat: "openai", contextWindow: 128000, maxOutput: null },
  "gpt-5.3-codex-spark-review": { vision: false, reasoning: true, search: true, thinkingFormat: "openai", contextWindow: 128000, maxOutput: null },
};


/**
 * Provider-served limits override trained-model limits. Cloudflare publishes
 * these context windows but no generated-token ceilings (its 256 value is a
 * default), so maxOutput stays explicitly unset.
 */
const CLOUDFLARE_CAPS = {
  "@cf/deepseek-ai/deepseek-r1-distill-qwen-32b": { reasoning: true, thinkingFormat: "deepseek", thinkingCanDisable: false, contextWindow: 80000, maxOutput: undefined },
  "@cf/moonshotai/kimi-k2.5": { vision: true, reasoning: true, thinkingFormat: "kimi", contextWindow: 256000, maxOutput: undefined },
  "@cf/moonshotai/kimi-k2.6": { vision: true, reasoning: true, thinkingFormat: "kimi", contextWindow: 262144, maxOutput: undefined },
  "@cf/zai-org/glm-4.7-flash": { reasoning: true, thinkingFormat: "zai", contextWindow: 131072, maxOutput: undefined },
  "@cf/qwen/qwq-32b": { reasoning: true, thinkingFormat: "qwen", thinkingCanDisable: false, contextWindow: 24000, maxOutput: undefined },
  "@cf/meta/llama-3.2-1b-instruct": { contextWindow: 60000, maxOutput: undefined },
  "@cf/meta/llama-3.2-3b-instruct": { contextWindow: 80000, maxOutput: undefined },
  "@cf/meta/llama-3.3-70b-instruct-fp8-fast": { contextWindow: 24000, maxOutput: undefined },
  "@cf/openai/gpt-oss-120b": { reasoning: true, thinkingFormat: "openai", contextWindow: 128000, maxOutput: undefined },
  "@cf/openai/gpt-oss-20b": { reasoning: true, thinkingFormat: "openai", contextWindow: 128000, maxOutput: undefined },
  "@cf/google/gemma-2b-it-lora": { contextWindow: 8192, maxOutput: undefined },
  "@cf/google/gemma-7b-it-lora": { contextWindow: 3500, maxOutput: undefined },
  "@cf/google/gemma-4-26b-a4b-it": { vision: true, reasoning: true, thinkingFormat: "openai", contextWindow: 256000, maxOutput: undefined },
  "@cf/meta/llama-guard-3-8b": { contextWindow: 131072, maxOutput: undefined },
  "@cf/meta/llama-3.1-8b-instruct-fp8": { contextWindow: 32000, maxOutput: undefined },
  "@cf/meta/llama-3.2-11b-vision-instruct": { vision: true, contextWindow: 128000, maxOutput: undefined },
  // Accepts image_url parts; the generic *mistral* pattern has no vision flag (9router#5730).
  "@cf/mistralai/mistral-small-3.1-24b-instruct": { vision: true, contextWindow: 128000, maxOutput: undefined },
  "@cf/meta/llama-4-scout-17b-16e-instruct": { vision: true, contextWindow: 131000, maxOutput: undefined },
  "@cf/meta-llama/llama-2-7b-chat-hf-lora": { contextWindow: 8192, maxOutput: undefined },
  "@cf/mistral/mistral-7b-instruct-v0.2-lora": { contextWindow: 15000, maxOutput: undefined },
  "@cf/moonshotai/kimi-k2.7-code": { vision: true, reasoning: true, thinkingFormat: "openai", contextWindow: 262144, maxOutput: undefined },
  "@cf/ibm-granite/granite-4.0-h-micro": { contextWindow: 131000, maxOutput: undefined },
  "@cf/zai-org/glm-5.2": { reasoning: true, thinkingFormat: "openai", contextWindow: 262144, maxOutput: undefined },
  "@cf/nvidia/nemotron-3-120b-a12b": { reasoning: true, thinkingFormat: "openai", contextWindow: 256000, maxOutput: undefined },
  "@cf/aisingapore/gemma-sea-lion-v4-27b-it": { contextWindow: 128000, maxOutput: undefined },
  "@cf/qwen/qwen3-30b-a3b-fp8": { reasoning: true, thinkingFormat: "openai", contextWindow: 32768, maxOutput: undefined },
  /** Embedding models have input windows only; null means Cloudflare publishes no usable integer. */
  "@cf/baai/bge-m3": { tools: false, contextWindow: 60000, maxOutput: null },
  "@cf/qwen/qwen3-embedding-0.6b": { tools: false, contextWindow: 8192, maxOutput: null },
  "@cf/pfnet/plamo-embedding-1b": { tools: false, contextWindow: null, maxOutput: null },
  "@cf/baai/bge-small-en-v1.5": { tools: false, contextWindow: null, maxOutput: null },
  "@cf/baai/bge-base-en-v1.5": { tools: false, contextWindow: 153600, maxOutput: null },
  "@cf/google/embeddinggemma-300m": { tools: false, contextWindow: null, maxOutput: null },
  "@cf/baai/bge-large-en-v1.5": { tools: false, contextWindow: null, maxOutput: null }
};

/** Auto-routing aliases have no fixed limits; their selected target owns them. */
const VARIABLE_TARGET_CAPS = { contextWindow: null, maxOutput: null };
/**
 * Token Plan's V2.5 routes are text-only; each row stays independent because
 * the Claude alias uses Anthropic thinking fields and the others use DeepSeek.
 */
const XIAOMI_TOKENPLAN_CAPABILITIES = {
  "mimo-v2.5-pro": { vision: false, audioInput: false, videoInput: false, reasoning: true, thinkingFormat: "deepseek", thinkingCanDisable: false, contextWindow: 1048576, maxOutput: 131072 },
  "mimo-v2.5-pro-claude": { vision: false, audioInput: false, videoInput: false, reasoning: true, thinkingFormat: "claude-budget", thinkingCanDisable: true, contextWindow: 200000, maxOutput: 64000 },
  "mimo-v2.5": { vision: false, audioInput: false, videoInput: false, reasoning: true, thinkingFormat: "deepseek", thinkingCanDisable: false, contextWindow: 1048576, maxOutput: 131072 }
};

/**
 * Qoder capability lookup uses opaque wire IDs, not registry display names.
 * Context and vision values follow Qoder's live catalog/model families; thinking
 * cannot be disabled because model_config fixes reasoning upstream.
 */
const QODER_CAPABILITIES = {
  // auto, efficient, and lite are variable-target tiers; no fixed family limits or vision guarantee.
  ultimate: { vision: true, reasoning: true, thinkingFormat: "claude-adaptive", thinkingCanDisable: false, contextWindow: 1000000, maxOutput: 128000 },
  performance: { vision: true, reasoning: true, thinkingFormat: "claude-adaptive", thinkingCanDisable: false, contextWindow: 1000000, maxOutput: 128000 },
  dmodel: { reasoning: true, thinkingFormat: "deepseek", thinkingCanDisable: false, contextWindow: 1000000, maxOutput: 65536 },
  dfmodel: { reasoning: true, thinkingFormat: "deepseek", thinkingCanDisable: false, contextWindow: 1000000, maxOutput: 65536 },
  gmodel: { reasoning: true, thinkingFormat: "zai", thinkingCanDisable: false, contextWindow: 1000000, maxOutput: 131072 },
  // GLM-5.3-Flash mirrors the gmodel family limits; vision per the upstream is_vl flag.
  gfmodel: { vision: true, reasoning: true, thinkingFormat: "zai", thinkingCanDisable: false, contextWindow: 1000000, maxOutput: 131072 },
  kmodel_latest: { vision: true, reasoning: true, thinkingFormat: "kimi", thinkingCanDisable: false, contextWindow: 1048576, maxOutput: 262144 },
  kmodel: { vision: true, reasoning: true, thinkingFormat: "kimi", thinkingCanDisable: false, contextWindow: 262144, maxOutput: undefined },
  mmodel: { reasoning: true, thinkingFormat: "minimax", thinkingCanDisable: false, contextWindow: 1000000, maxOutput: 131072 },
  qmodel_latest: { vision: true, reasoning: true, thinkingFormat: "qwen", thinkingCanDisable: false, contextWindow: 1000000, maxOutput: 65536 },
  qmodel: { vision: true, reasoning: true, thinkingFormat: "qwen", thinkingCanDisable: false, contextWindow: 1000000, maxOutput: 65536 },
  qmodel_38max: { vision: true, reasoning: true, thinkingFormat: "qwen", thinkingCanDisable: false, contextWindow: 1000000, maxOutput: 65536 },
  // Qwen3.8-Flash shares the qmodel family limits.
  qfmodel: { vision: true, reasoning: true, thinkingFormat: "qwen", thinkingCanDisable: false, contextWindow: 1000000, maxOutput: 65536 }
};

/** OpenCode Ox Alpha supports images and an always-on low/high/max effort enum. */
const OX_ALPHA_CAPABILITIES = {
  vision: true,
  reasoning: true,
  thinkingFormat: "openai-low-high-max",
  thinkingCanDisable: false,
  contextWindow: 1000000,
  maxOutput: 131072
};

// Antigravity 3.6-3.8 Flash tiers: no "minimal" level, so none/minimal floor to low (same
// mechanism as Gemini 4). Scoped to Antigravity; other providers keep their own metadata.
// Unverified: the 400 "Thinking level MINIMAL is not supported" (upstream decolua/9router#5355) was not reproduced live.
const ANTIGRAVITY_FLASH_TIER_CAPABILITIES = { vision: true, audioInput: true, videoInput: true, reasoning: true, search: true, thinkingFormat: "gemini-level", thinkingCanDisable: false, thinkingEfforts: ["low", "medium", "high"], thinkingFloorHidesThoughts: true, contextWindow: 1048576, maxOutput: 65536 };

// Google AI Studio's tiered Gemini 3.6/3.7 Flash carries the same tier contract as the
// documented 3.8 Flash row below (low|medium|high, no MINIMAL): the tiered family answers
// 400 "Thinking level MINIMAL is not supported for this model" (upstream decolua/9router#5355).
// Scoped to the direct gemini provider — Antigravity keeps its own tier row above and
// resellers keep their own contracts. Not reproduced live in this port (no provider calls).
const GEMINI_FLASH_TIER_CAPABILITIES = { vision: true, audioInput: true, videoInput: true, reasoning: true, search: true, thinkingFormat: "gemini-level", thinkingCanDisable: false, thinkingEfforts: ["low", "medium", "high"], contextWindow: 1048576, maxOutput: 65536 };

const SENSENOVA_INTL_CHAT = { vision: true, reasoning: true, thinkingFormat: "openai", contextWindow: 262144, maxOutput: 65536 };

const AG_NEON_CAPABILITIES = { vision: true, audioInput: true, videoInput: true, reasoning: true, search: true, thinkingFormat: "gemini-level", thinkingCanDisable: false, thinkingEfforts: ["low", "medium", "high", "xhigh"], contextWindow: 1048576, maxOutput: 65536 };
// longDecode: a max_tokens above 64K runs CONTINUATION hops up to 1M (utils/geminiLongDecode.js, upstream 9router 109e4816e3).
const AG_HYDROGEN_CAPABILITIES = { ...AG_NEON_CAPABILITIES, longDecode: true };
const AG_HYDROGEN_ROWS = Object.fromEntries([...["gemini-4-hydrogen", "gemini-4-hydrogen-low", "gemini-4-hydrogen-medium", "gemini-4-hydrogen-high", "gemini-4-hydrogen-xhigh"].map((id) => [id, AG_HYDROGEN_CAPABILITIES]),
  // Neon also serves xhigh on Antigravity (upstream 9router 767d7aeb0b).
  ...["gemini-4-neon", "gemini-4-neon-low", "gemini-4-neon-medium", "gemini-4-neon-high", "gemini-4-neon-xhigh"].map((id) => [id, AG_NEON_CAPABILITIES])]);

export const PROVIDER_CAPABILITIES = {
  // Alibaba Token Plan — same infrastructure as QwenCloud, same model specs.
  "alitp-intl": {
    "qwen4-max":         { vision: true, videoInput: true, reasoning: true, thinkingFormat: "qwen", contextWindow: 1000000, maxOutput: 393216 },
    "qwen4-max-preview": { vision: true, videoInput: true, reasoning: true, thinkingFormat: "qwen", contextWindow: 1000000, maxOutput: 393216 },
    "qwen3.8-max":       { vision: true, videoInput: true, reasoning: true, thinkingFormat: "qwen", contextWindow: 1000000, maxOutput: 131072 },
    "qwen3.8-flash":     { vision: true, reasoning: true, thinkingFormat: "qwen", contextWindow: 1000000, maxOutput: 131072 },
    "qwen3.7-max":       { vision: false, reasoning: true, thinkingFormat: "qwen", contextWindow: 1000000, maxOutput: 131072 },
    "qwen3.7-plus":      { vision: true, reasoning: true, thinkingFormat: "qwen", contextWindow: 1000000, maxOutput: 131072 },
    "deepseek-v4-pro-0813": { reasoning: true, thinkingFormat: "deepseek", thinkingEffortSupported: true, contextWindow: 1000000, maxOutput: 393216 },
  },
  // QwenCloud Token Plan — model pages publish a 1M window for the Qwen4/Qwen3.7/
  // Qwen3.8 lines (Qwen4 Max: 393K output, text+image+video in; others: 131K out),
  // while the generic *qwen* patterns cap at 262K/65K.
  "qwencloud": {
    "qwen4-max":         { vision: true, videoInput: true, reasoning: true, thinkingFormat: "qwen", contextWindow: 1000000, maxOutput: 393216 },
    "qwen4-max-preview": { vision: true, videoInput: true, reasoning: true, thinkingFormat: "qwen", contextWindow: 1000000, maxOutput: 393216 },
    "qwen3.8-max":       { vision: true, videoInput: true, reasoning: true, thinkingFormat: "qwen", contextWindow: 1000000, maxOutput: 131072 },
    "qwen3.8-flash":     { vision: true, reasoning: true, thinkingFormat: "qwen", contextWindow: 1000000, maxOutput: 131072 },
    "qwen3.7-max":       { vision: false, reasoning: true, thinkingFormat: "qwen", contextWindow: 1000000, maxOutput: 131072 },
    "qwen3.7-plus":      { vision: true, reasoning: true, thinkingFormat: "qwen", contextWindow: 1000000, maxOutput: 131072 },
    "deepseek-v4-pro-0813": { reasoning: true, thinkingFormat: "deepseek", thinkingEffortSupported: true, contextWindow: 1000000, maxOutput: 393216 },
  },

  nan: {
    "deepseek-v4-flash": { vision: true, reasoning: true, thinkingFormat: "openai", contextWindow: 1000000 },
    "mimo-v2.5": { vision: true, audioInput: true, reasoning: true, thinkingFormat: "openai", contextWindow: 1000000 },
    "mimo-v2.6-flash": { vision: true, audioInput: true, reasoning: true, thinkingFormat: "openai", contextWindow: 1000000 },
    "qwen3.8-flash": { vision: true, reasoning: true, thinkingFormat: "openai", contextWindow: 262144 },
    "glm5.3-flash": { vision: true, reasoning: true, thinkingFormat: "openai", contextWindow: 1000000 },
    "qwen3.6": { vision: true, reasoning: true, thinkingFormat: "openai" },
    "gemma4": { vision: true, reasoning: true, thinkingFormat: "openai" },
    "glm5.3": { reasoning: true, thinkingFormat: "openai", contextWindow: 1000000 },
  },
  // Native Mistral Large 4 catalog limits; resellers retain their own limits.
  mistral: Object.fromEntries(["mistral-large-latest", "mistral-large-4", "mistral-large-4-0"].map(id => [id, { vision: true, contextWindow: 1048576 }])),
  "sensenova-intl": {
    "sensenova-6.8-flash": SENSENOVA_INTL_CHAT,
    "sensenova-6.8-flash-lite": SENSENOVA_INTL_CHAT,
    "sensenova-6.7-flash-lite": SENSENOVA_INTL_CHAT,
  },
  antigravity: {
    ...AG_HYDROGEN_ROWS,
    ...Object.fromEntries(["gemini-3.8-flash", "gemini-3.8-flash-high", "gemini-3.8-flash-medium", "gemini-3.8-flash-low", "gemini-3.7-flash", "gemini-3.7-flash-high", "gemini-3.7-flash-medium", "gemini-3.7-flash-low", "gemini-3.6-flash", "gemini-3.6-flash-high", "gemini-3.6-flash-medium", "gemini-3.6-flash-low", "gemini-3.7", "gemini-3.6"].map((id) => [id, ANTIGRAVITY_FLASH_TIER_CAPABILITIES])),
  },
  agy: AG_HYDROGEN_ROWS,
  // Native API metadata is separate from OAuth and reseller contracts.
  openai: AUDITED_PROVIDER_CAPABILITIES.openai,
  codex: { ...CODEX_ONLY_CAPABILITIES, ...AUDITED_PROVIDER_CAPABILITIES.codex },
  cx: { ...CODEX_ONLY_CAPABILITIES, ...AUDITED_PROVIDER_CAPABILITIES.cx },
  anthropic: ANTHROPIC_API_CAPABILITIES,
  claude: AUDITED_PROVIDER_CAPABILITIES.claude,
  cc: AUDITED_PROVIDER_CAPABILITIES.cc,
  xai: AUDITED_PROVIDER_CAPABILITIES.xai,
  // Exact hosted limits/capabilities, not the upstream model's trained maximum.
  // https://api.cerebras.ai/public/v1/models
  cerebras: {
    "gpt-oss-120b": { vision: false, tools: true, reasoning: true, structuredOutput: true, thinkingFormat: "openai", contextWindow: 131072, maxOutput: 40960 },
    "qwen-3.8-27b": { vision: true, tools: true, reasoning: true, structuredOutput: true, thinkingFormat: "openai", contextWindow: 65536, maxOutput: 32768 }
  },
  // https://ai.google.dev/gemini-api/docs/models/gemini-3.8-flash
  gemini: {
    "gemini-3.8-flash": { vision: true, pdf: true, audioInput: true, videoInput: true, tools: true, reasoning: true, structuredOutput: true, promptCaching: true, search: true, imageOutput: false, audioOutput: false, videoOutput: false, thinkingFormat: "gemini-level", thinkingCanDisable: false, thinkingEfforts: ["low", "medium", "high"], contextWindow: 1048576, maxInput: 1048576, maxOutput: 65536 },
    // Same tiered family, same low|medium|high contract as the 3.8 Flash row above.
    "gemini-3.7-flash": GEMINI_FLASH_TIER_CAPABILITIES,
    "gemini-3.6-flash": GEMINI_FLASH_TIER_CAPABILITIES,
    // Gemini API Hydrogen: 1M window, 64K per hop, xhigh tier and long decode (upstream 9router 109e4816e3).
    "gemini-4-hydrogen": { ...AG_HYDROGEN_CAPABILITIES, pdf: true },
    // Gemini Helium: 1,048,576 window, 65,536 default output, five thinking levels
    // (https://ai.google.dev/gemini-api/docs/models/gemini-helium, checked 2026-12-19).
    "gemini-helium": { vision: true, pdf: true, audioInput: true, videoInput: true, tools: true, reasoning: true, structuredOutput: true, promptCaching: true, search: true, thinkingFormat: "gemini-level", thinkingCanDisable: false, thinkingEfforts: ["minimal", "low", "medium", "high", "xhigh"], contextWindow: 1048576, maxOutput: 65536 }
  },
  dify: {
    "configured-app": { vision: false, tools: false, reasoning: false, contextWindow: null, maxOutput: null }
  },
  // https://docs.cohere.com/docs/models publishes modalities but only K-labelled limits.
  cohere: {
    "command-a-plus-05-2026": { vision: true, reasoning: true, contextWindow: null, maxOutput: null },
    "command-a-03-2025": { vision: false, contextWindow: null, maxOutput: null },
    "command-r7b-12-2024": { vision: false, contextWindow: null, maxOutput: null },
    "command-a-translate-08-2025": { vision: false, contextWindow: null, maxOutput: null },
    "command-a-reasoning-08-2025": { vision: false, reasoning: true, contextWindow: null, maxOutput: null },
    "command-a-vision-07-2025": { vision: true, contextWindow: null, maxOutput: null },
    "command-r-plus-08-2024": { vision: false, contextWindow: null, maxOutput: null },
    "command-r-08-2024": { vision: false, contextWindow: null, maxOutput: null },
    "north-small-translate-1-0": { vision: false, contextWindow: null, maxOutput: null },
    "north-mini-code-1-0": { vision: false, contextWindow: null, maxOutput: null },
    "tiny-aya-global": { vision: false, contextWindow: null, maxOutput: null },
    "tiny-aya-earth": { vision: false, contextWindow: null, maxOutput: null },
    "tiny-aya-fire": { vision: false, contextWindow: null, maxOutput: null },
    "tiny-aya-water": { vision: false, contextWindow: null, maxOutput: null },
    "c4ai-aya-expanse-32b": { vision: false, contextWindow: null, maxOutput: null },
    "c4ai-aya-vision-32b": { vision: true, contextWindow: null, maxOutput: null }
  },
  "cloudflare-ai": CLOUDFLARE_CAPS,
  cf: CLOUDFLARE_CAPS,
  "xiaomi-tokenplan": XIAOMI_TOKENPLAN_CAPABILITIES,
  xmtp: XIAOMI_TOKENPLAN_CAPABILITIES,
  qoder: QODER_CAPABILITIES,
  qd: QODER_CAPABILITIES,
  // Qoder CN serves the identical model catalog from the CN gateway, so it
  // shares the intl Qoder capability table verbatim.
  "qoder-cn": QODER_CAPABILITIES,
  qdc: QODER_CAPABILITIES,
  cursor: { default: VARIABLE_TARGET_CAPS },
  cu: { default: VARIABLE_TARGET_CAPS },
  "9router": { auto: VARIABLE_TARGET_CAPS },
  nr: { auto: VARIABLE_TARGET_CAPS },
  commandcode: {
    "meta/muse-spark-1.2-contributor": {
      reasoning: true,
      thinkingFormat: "commandcode",
      thinkingCanDisable: false,
      maxOutput: 32768
    }
  },

  // Standard BigModel endpoint: BigModel labels the context window “1M”;
  // no exact integer is published, so retain the approved 1000000 catalog
  // value. Both models advertise `max_tokens.maximum = 131072` (vendor labels
  // it 128K output). Wire format is OpenAI's `reasoning_effort` enum {low, high,
  // max}; reasoning is always on and cannot be disabled.
  bigmodel: {
    "glm-5.3": { vision: false, reasoning: true, thinkingFormat: "openai-low-high-max", thinkingCanDisable: false, contextWindow: 1000000, maxOutput: 131072 },
    "glm-5.3-flash": { vision: true, reasoning: true, thinkingFormat: "openai-low-high-max", thinkingCanDisable: false, contextWindow: 1000000, maxOutput: 131072 }
  },
  minimax: { ...AUDITED_PROVIDER_CAPABILITIES.minimax, "MiniMax-M4": MINIMAX_M4_CAPABILITIES },
  "minimax-cn": { ...AUDITED_PROVIDER_CAPABILITIES["minimax-cn"], "MiniMax-M4": MINIMAX_M4_CAPABILITIES },
  // Poolside labels do not establish exact served context/output limits.
  poolside: {
    "laguna-s-2.1": { reasoning: true, thinkingFormat: "openai", contextWindow: null, maxOutput: null },
    "laguna-xs-2.1": { reasoning: true, thinkingFormat: "openai", contextWindow: null, maxOutput: null },
    "laguna-m.1": { reasoning: true, thinkingFormat: "openai", contextWindow: null, maxOutput: null }
  },
  // Kiro GPT-5.6 family (decolua/9router#2596): 1.05M context, Kiro-native
  // thinking (<thinking_mode> prefix), vision + search. thinkingFormat "kiro"
  // keeps applyThinking from adding a stray top-level reasoning_effort to the
  // CodeWhisperer payload. One shared descriptor spread over every
  // generated synthetic variant id (base/-thinking/-agentic/-thinking-agentic)
  // so the 12 keys can never drift from the catalog in providerModels.js.
  // Exposed under both the provider id ("kiro") and its short alias ("kr") —
  // callers pass either. "auto" is Kiro's router mode rather than a synced
  // catalog entry (decolua/9router#5876); without an explicit entry it falls
  // through to vision: false and image turns are stripped or rerouted.
  kiro: { auto: { vision: true }, ...KIRO_GPT_5_6_PROVIDER_CAPS, ...KIRO_CLAUDE_5_5_CAPS },
  kr: { auto: { vision: true }, ...KIRO_GPT_5_6_PROVIDER_CAPS, ...KIRO_CLAUDE_5_5_CAPS },
  github: CLAUDE_5_5_DOTTED_CAPS,
  "ghe-copilot": CLAUDE_5_5_DOTTED_CAPS,
  ghe: CLAUDE_5_5_DOTTED_CAPS,
  // OpenDesign Go lists the same dotted ids; its aliases (odg, opendesign) resolve through the registry id.
  "opendesign-go": CLAUDE_5_5_DOTTED_CAPS,
  // NanoGPT lists the vendor-prefixed id and capability lookup keys on the full registry id.
  nanogpt: { "anthropic/claude-sonnet-5.5": CLAUDE_5_5_DOTTED_CAPS["claude-sonnet-5.5"] },
  "amazon-q": { ...KIRO_GPT_5_6_PROVIDER_CAPS, ...KIRO_CLAUDE_5_5_CAPS },
  aq: { ...KIRO_GPT_5_6_PROVIDER_CAPS, ...KIRO_CLAUDE_5_5_CAPS },
  // Devin cloud-agent (OmniRoute #6894): single placeholder model, not chat-capable.
  devin: { devin: { tools: false } },
  // ClinePass proxies through Vercel's OpenAI Chat Completions API, which only
  // accepts reasoning.effort in {none,minimal,low,medium,high,xhigh}. Force
  // "openai" so thinkingUnified.js emits valid Vercel enum values. Keys are the
  // WIRE ids (`cline-pass/...`) because transformRequest → ensureThinkingBudget
  // receives getModelUpstreamId()'s cleanUpstreamModel, not the short registry id.
  // Source: decolua/9router#2332 @ 005d970f49.
  clinepass: {
    "cline-pass/deepseek-v4-pro": { reasoning: true, thinkingFormat: "openai", thinkingCanDisable: false, contextWindow: 1000000, maxOutput: 50000 },
    "cline-pass/deepseek-v4-flash": { reasoning: true, thinkingFormat: "openai", thinkingCanDisable: false, contextWindow: 1000000, maxOutput: 50000 }
  },
  // Native K3 defaults to 131072 output tokens but permits up to 1048576.
  // Coding-plan routes have separately scoped, unpublished output limits/defaults.
  // https://platform.kimi.ai/docs/guide/kimi-k3-quickstart#important-limits
  // https://platform.kimi.ai/docs/api/models-overview — K3.1 Pro shares K3 parameter constraints.
  // https://platform.kimi.ai/docs/guide/troubleshooting — K3.1 Pro default/ceiling; K2 max = 262144 - prompt.
  kimi: {
    "kimi-k3.1-pro": { vision: true, videoInput: true, reasoning: true, structuredOutput: true, promptCaching: true, thinkingFormat: "kimi", thinkingCanDisable: false, thinkingEfforts: ["low", "high", "max"], contextWindow: 1048576, maxOutput: 1048576, defaultOutput: 131072 },
    "kimi-k3.1-pro-highspeed": { vision: true, videoInput: true, reasoning: true, structuredOutput: true, promptCaching: true, thinkingFormat: "kimi", thinkingCanDisable: false, thinkingEfforts: ["low", "high", "max"], contextWindow: 1048576, maxOutput: 1048576, defaultOutput: 131072 },
    "kimi-k3": { vision: true, videoInput: true, reasoning: true, structuredOutput: true, promptCaching: true, thinkingFormat: "kimi", thinkingCanDisable: false, thinkingEfforts: ["low", "high", "max"], contextWindow: 1048576, maxOutput: 1048576, defaultOutput: 131072 },
    "kimi-k2.7-code": { vision: true, videoInput: true, reasoning: true, promptCaching: true, thinkingFormat: "kimi", thinkingCanDisable: false, contextWindow: 262144, maxOutput: null, defaultOutput: 32768 },
    "kimi-k2.7-code-highspeed": { vision: true, videoInput: true, reasoning: true, promptCaching: true, thinkingFormat: "kimi", thinkingCanDisable: false, contextWindow: 262144, maxOutput: null, defaultOutput: 32768 },
    "kimi-k2.6": { vision: true, videoInput: true, reasoning: true, promptCaching: true, thinkingFormat: "kimi", thinkingCanDisable: true, contextWindow: 262144, maxOutput: null },
  },

  // Kimi Web (www.kimi.com) consumer chat — OpenAI-shaped transport. The
  // `k2d6-thinking` tier supports reasoning via the OpenAI `reasoning_effort`
  // wire format and can be disabled (`reasoning_effort: "none"`); the plain
  // `k2d6` tier has no reasoning. All tiers are toolless until tool mapping
  // exists — the executor folds only system/user/assistant text and never
  // forwards tools/tool_choice or emits tool_calls, so combo or
  // `tool_choice:"required"` routing must not pick Kimi expecting a tool call.
  "kimi-web": {
    "k2d6": { tools: false },
    "k2d6-thinking": { tools: false, reasoning: true, thinkingFormat: "openai", thinkingCanDisable: true },
    // Web K3 takes LOW/HIGH/MAX effort and has no off switch.
    "k3": { tools: false, vision: false, videoInput: false, reasoning: true, thinkingFormat: "openai-low-high-max", thinkingCanDisable: false }
  },
  // ZenMux Free exposes text streaming through its Anthropic-compatible web
  // endpoint but does not return structured tool_use blocks.
  "zenmux-free": {
    "deepseek/deepseek-chat": { tools: false },
    "deepseek/deepseek-reasoner": { tools: false, reasoning: true, thinkingFormat: "deepseek", thinkingCanDisable: false, contextWindow: 128000 },
    "deepseek/deepseek-v4-pro": { tools: false, reasoning: true, thinkingFormat: "deepseek", contextWindow: 1000000, maxOutput: 384000 },
    "kuaishou/kat-coder-pro-v1-free": { tools: false },
    "z-ai/glm-4.7-flash-free": { tools: false },
    "stepfun/step-3.5-flash-free": { tools: false },
    "inclusionai/ling-1t": { tools: false },
    "inclusionai/ling-mini-2.0": { tools: false },
    "inclusionai/ring-1t": { tools: false },
    "sapiens-ai/agnes-1.5-lite": { tools: false },
    "sapiens-ai/agnes-1.5-pro": { tools: false }
  },
  zmf: {
    "deepseek/deepseek-chat": { tools: false },
    "deepseek/deepseek-reasoner": { tools: false, reasoning: true, thinkingFormat: "deepseek", thinkingCanDisable: false, contextWindow: 128000 },
    "deepseek/deepseek-v4-pro": { tools: false, reasoning: true, thinkingFormat: "deepseek", contextWindow: 1000000, maxOutput: 384000 },
    "kuaishou/kat-coder-pro-v1-free": { tools: false },
    "z-ai/glm-4.7-flash-free": { tools: false },
    "stepfun/step-3.5-flash-free": { tools: false },
    "inclusionai/ling-1t": { tools: false },
    "inclusionai/ling-mini-2.0": { tools: false },
    "inclusionai/ring-1t": { tools: false },
    "sapiens-ai/agnes-1.5-lite": { tools: false },
    "sapiens-ai/agnes-1.5-pro": { tools: false }
  },

  // Fireworks AI — all models served via OpenAI-compatible API, so
  // thinkingFormat must be "openai" (overrides family-native patterns like
  // zai/deepseek/kimi/minimax/qwen that would produce wrong wire shapes).
  // vision derived from modalities.input, not attachment field.
  fireworks: {
    "accounts/fireworks/models/glm-5p2": { reasoning: true, thinkingFormat: "openai", thinkingCanDisable: true, contextWindow: 1048575, maxOutput: 131072 },
    "accounts/fireworks/routers/glm-5p2-fast": { reasoning: true, thinkingFormat: "openai", thinkingCanDisable: true, contextWindow: 1048575, maxOutput: 131072 },
    "accounts/fireworks/models/glm-5p1": { reasoning: true, thinkingFormat: "openai", thinkingCanDisable: true, contextWindow: 202800, maxOutput: 131072 },
    "accounts/fireworks/routers/glm-5p1-fast": { reasoning: true, thinkingFormat: "openai", thinkingCanDisable: true, contextWindow: 202800, maxOutput: 131072 },
    "accounts/fireworks/models/qwen3p7-plus": { vision: true, reasoning: true, thinkingFormat: "openai", thinkingCanDisable: true, contextWindow: 262143, maxOutput: 65536 },
    "accounts/fireworks/models/minimax-m3": { vision: true, reasoning: true, thinkingFormat: "openai", thinkingCanDisable: false, contextWindow: 524287, maxOutput: 512000 },
    "accounts/fireworks/models/minimax-m2p7": { reasoning: true, thinkingFormat: "openai", thinkingCanDisable: false, contextWindow: 196607, maxOutput: 196608 },
    "accounts/fireworks/models/kimi-k2p7-code": { vision: true, reasoning: true, thinkingFormat: "openai", thinkingCanDisable: true, contextWindow: 262143, maxOutput: 262000 },
    "accounts/fireworks/routers/kimi-k2p7-code-fast": { vision: true, reasoning: true, thinkingFormat: "openai", thinkingCanDisable: true, contextWindow: 262143, maxOutput: 262000 },
    "accounts/fireworks/models/kimi-k2p6": { vision: true, reasoning: true, thinkingFormat: "openai", thinkingCanDisable: true, contextWindow: 262143, maxOutput: 262000 },
    "accounts/fireworks/routers/kimi-k2p6-turbo": { vision: true, reasoning: true, thinkingFormat: "openai", thinkingCanDisable: true, contextWindow: 262143, maxOutput: 262000 },
    "accounts/fireworks/routers/kimi-k2p6-fast": { vision: true, reasoning: true, thinkingFormat: "openai", thinkingCanDisable: true, contextWindow: 262143, maxOutput: 262000 },
    "accounts/fireworks/models/gpt-oss-120b": { reasoning: true, thinkingFormat: "openai", thinkingCanDisable: false, contextWindow: 131071, maxOutput: 32768 },
    "accounts/fireworks/models/gpt-oss-20b": { reasoning: true, thinkingFormat: "openai", thinkingCanDisable: false, contextWindow: 131071, maxOutput: 32768 },
    "accounts/fireworks/models/deepseek-v4-pro": { reasoning: true, thinkingFormat: "openai", thinkingCanDisable: true, contextWindow: 1048575, maxOutput: 384000 },
    "accounts/fireworks/models/deepseek-v4-flash": { reasoning: true, thinkingFormat: "openai", thinkingCanDisable: true, contextWindow: 1048575, maxOutput: 384000 }
  },

  // NVIDIA NIM is OpenAI-compatible → rejects MiniMax/GLM native `thinking` field.
  // Force openai reasoning_effort format for its reasoning models. #issue
  "nvidia": {
    "nvidia/nemotron-3.5-bolt-e4b": { tools: true, contextWindow: 128000, maxOutput: 8192 },
    "nvidia/nemotron-3.5-lightning-30b-a3b": { tools: false, reasoning: true, thinkingFormat: "openai", contextWindow: 128000, maxOutput: 8192 },
    "poolside/laguna-xs-2.1": { tools: true, contextWindow: 200000, maxOutput: 32000 },
    "meta/llama-guard-4-12b": { tools: false, contextWindow: 128000, maxOutput: 4096 },
    "nvidia/riva-translate-4b-instruct-v2": { tools: false, contextWindow: 128000, maxOutput: 4096 },
    "meta/llama-3.3-70b-instruct": { tools: true, contextWindow: 128000, maxOutput: 4096 },
    /** Retired saved IDs stay OpenAI-shaped until the lifecycle gate returns 410. */
    "minimaxai/minimax-m2.7": { reasoning: false, contextWindow: 200000, maxOutput: 131072 },
    "deepseek-ai/deepseek-v4-pro": { reasoning: true, thinkingFormat: "openai", contextWindow: 1000000, maxOutput: 65536 },
    "deepseek-ai/deepseek-v4-flash": { reasoning: true, thinkingFormat: "openai", contextWindow: 1000000, maxOutput: 65536 },
    "minimaxai/minimax-m3": { tools: false, vision: true, reasoning: true, thinkingFormat: "openai", thinkingCanDisable: false, contextWindow: 512000, maxOutput: 131072 },
    "z-ai/glm-5.2": { reasoning: true, thinkingFormat: "openai", contextWindow: 200000, maxOutput: 128000 },
    /** Upstream #3397: retain Flash limits under NVIDIA's replacement live ID. */
    "deepseek-ai/deepseek-v4-flash-0731": { reasoning: true, thinkingFormat: "openai", contextWindow: 1000000, maxOutput: 65536 },
    // Moonshot publishes a 32,768 default, not a ceiling; do not clamp NVIDIA's route to an invented maximum.
    "moonshotai/kimi-k2.6": { vision: true, reasoning: true, thinkingFormat: "openai", contextWindow: 262144, maxOutput: undefined },
    "meta/llama-3.2-11b-vision-instruct": { vision: true },
    "meta/llama-3.2-90b-vision-instruct": { vision: true },
    "mistralai/mistral-medium-3.5-128b": { reasoning: true, thinkingFormat: "openai", contextWindow: 128000 },
    "nvidia/ising-calibration-1-35b-a3b": { reasoning: true, thinkingFormat: "openai", contextWindow: 128000 },
    "nvidia/nemotron-3-nano-30b-a3b": { reasoning: true, thinkingFormat: "openai", contextWindow: 128000 },
    "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning": { vision: true, audioInput: true, reasoning: true, thinkingFormat: "openai", contextWindow: 128000 },
    /** Upstream ba3bba4709: hosted endpoint accepted 1,000,057 prompt tokens and a streamed tool round (2026-11-13). */
    "nvidia/nemotron-3-ultra-550b-a55b": { tools: true, reasoning: true, thinkingFormat: "openai", contextWindow: 1000000 },
    "nvidia/nemotron-nano-12b-v2-vl": { vision: true, reasoning: true, thinkingFormat: "openai", contextWindow: 128000 },
    "nvidia/nvidia-nemotron-nano-9b-v2": { reasoning: true, thinkingFormat: "openai", contextWindow: 128000 },
    "qwen/qwen3-next-80b-a3b-instruct": { reasoning: false, contextWindow: 262144 },
    "qwen/qwen3.5-122b-a10b": { vision: true, videoInput: true, reasoning: true, thinkingFormat: "openai", contextWindow: 262144, maxOutput: 65536 },
    "stepfun-ai/step-3.5-flash": { reasoning: true, thinkingFormat: "openai", contextWindow: 128000 },
    "stepfun-ai/step-3.7-flash": { reasoning: true, thinkingFormat: "openai", contextWindow: 128000 },
    // NIM rejects the vendor-native thinking object here, so the wire fields are
    // overridden; the audited row still supplies video input and the effort levels.
    "minimaxai/minimax-m3.1-flash": { ...AUDITED_PROVIDER_CAPABILITIES.minimax["MiniMax-M3.1-Flash"], tools: true, vision: true, reasoning: true, thinkingFormat: "openai", thinkingCanDisable: false, contextWindow: 262144, maxOutput: 131072 }
  },
  // CodeBuddy.cn — authoritative per-model metadata from the gateway's model
  // config (contextWindow=maxInputTokens, maxOutput=maxOutputTokens, vision=
  // supportsImages). Every model reasons via OpenAI-style reasoning_effort
  // (see registry thinkingFormat). For thinkingCanDisable use the server's
  // reasoning.canDisableThinking flag — see the note in the codebuddy-cn block
  // below; it is NOT the inverse of onlyReasoning.
  "codebuddy-cn": {
    "glm-5.2":            { vision: true, reasoning: true, thinkingFormat: "openai", thinkingCanDisable: true, contextWindow: 1000000, maxOutput: 131072 },
    "glm-5.1":            { vision: true, reasoning: true, thinkingFormat: "openai", thinkingCanDisable: false, contextWindow: 200000, maxOutput: 48000 },
    "glm-5.0":            { reasoning: true, thinkingFormat: "openai", contextWindow: 200000, maxOutput: 48000 },
    "glm-4.7":            { reasoning: true, thinkingFormat: "openai", contextWindow: 200000, maxOutput: 48000 },
    "minimax-m3":         { vision: true, reasoning: true, thinkingFormat: "openai", thinkingCanDisable: false, contextWindow: 512000, maxOutput: 524288 },
    // Per-model values mirror the server's product-config payload (the plugin
    // fetches it from copilot.tencent.com; the `models[]` entries carry
    // maxInputTokens/maxOutputTokens/supportsImages). contextWindow =
    // maxInputTokens, maxOutput = maxOutputTokens. Where the server and the
    // plugin-baked fallback disagree, the server table wins.
    // ⚠️ thinkingCanDisable maps to the server's reasoning.canDisableThinking —
    // it is NOT the inverse of onlyReasoning. onlyReasoning means "thinking is
    // on by default"; canDisableThinking means "it CAN be turned off". glm-5.3
    // and glm-5.3-flash are onlyReasoning:true BUT canDisableThinking:true, so
    // their thinking is switchable; the hy* models are forced always-on.
    // hy3: 256K official; 192000 is a deliberate conservative gateway value (fork note, upstream e014cb537).
    "hy3":                { vision: true, reasoning: true, thinkingFormat: "openai", thinkingCanDisable: false, contextWindow: 192000, maxOutput: 64000 },
    "hy4-preview":        { vision: true, reasoning: true, thinkingFormat: "openai", thinkingCanDisable: false, contextWindow: 1000000, maxOutput: 64000 },
    "glm-5.3":            { vision: true, reasoning: true, thinkingFormat: "openai", thinkingCanDisable: true, contextWindow: 1000000, maxOutput: 131072 },
    "glm-5.3-flash":      { vision: true, reasoning: true, thinkingFormat: "openai", thinkingCanDisable: true, contextWindow: 1000000, maxOutput: 131072 },
    "kimi-k3-1":          { vision: true, reasoning: true, thinkingFormat: "openai", thinkingCanDisable: false, contextWindow: 1000000, maxOutput: 1048576 },
    // contextWindow is the server's contextWindow.defaultLength (300000), NOT
    // maxInputTokens: k2.8 publishes supportedLengths [300000, 1000000] and the
    // gateway only gives 1M when the request opts in (this executor never does).
    "kimi-k2.8-preview":  { vision: true, reasoning: true, thinkingFormat: "openai", thinkingCanDisable: true, contextWindow: 300000, maxOutput: 131072 },
    "deepseek-v4-pro":    { vision: true, reasoning: true, thinkingFormat: "openai", thinkingCanDisable: true, contextWindow: 1000000, maxOutput: 393216 },
    // deepseek-v4.1-flash replaced v4-flash on the server list; the 2026-09-30
    // snapshot gives it maxOutput 393216 and low/high/max efforts.
    "deepseek-v4.1-flash": { vision: true, reasoning: true, thinkingFormat: "openai", thinkingCanDisable: true, contextWindow: 1000000, maxOutput: 393216 },
  },

  // OpenCode free/stealth ids use the gateway reasoning_effort enum except Ox
  // Alpha, whose model-scoped low/high/max contract is narrower.
  opencode: {
    "x-preview-f-free": OX_ALPHA_CAPABILITIES,
    "big-pickle": { reasoning: true, thinkingFormat: "opencode", contextWindow: 200000, maxOutput: 32000 },
    "muse-spark-1.2": { vision: true, audioInput: true, videoInput: true, reasoning: true, thinkingFormat: "opencode", contextWindow: 1048576, maxOutput: 131072 },
    "muse-spark-1.2-contributor-free": { vision: true, audioInput: true, videoInput: true, reasoning: true, thinkingFormat: "opencode", contextWindow: 1048576, maxOutput: 131072 },
    "mimo-v2.5-free": { vision: true, audioInput: true, videoInput: true, reasoning: true, thinkingFormat: "opencode", contextWindow: 200000, maxOutput: 32000 },
    // The free MiMo route can disable thinking ("none" yields no reasoning,
    // upstream b8331283); the global *mimo*v2.6* pattern describes Xiaomi's own
    // always-on API. Limits repeat that pattern.
    "mimo-v2.6-flash-free": { vision: true, audioInput: true, videoInput: true, reasoning: true, thinkingFormat: "opencode", thinkingCanDisable: true, contextWindow: 1048576, maxOutput: 131072 },
    // Union Alpha routes through the Claude Messages wire (see executors/opencode.js
    // MESSAGES_MODELS), not the opencode reasoning_effort enum.
    "union-alpha": { vision: true, contextWindow: 262144, maxOutput: 131072 },
    // The free backend rejects prompts above ~330k tokens (upstream 1da5b0d7,
    // issue #5097). Publishing 1M made clients skip compaction and hard-fail
    // mid-session with a 400.
    "deepseek-v4.1-flash-free": { vision: true, reasoning: true, thinkingFormat: "deepseek", contextWindow: 330000, maxOutput: 128000 }
  },

  oc: { "x-preview-f-free": OX_ALPHA_CAPABILITIES },
  "opencode-go": {
    "ox-alpha-free": OX_ALPHA_CAPABILITIES,
    // Upstream c8644368: 1M window and 128k output for claude-haiku-5-5 on OpenCode Go (adaptive thinking already comes from the haiku rule).
    "claude-haiku-5-5": { vision: true, pdf: true, reasoning: true, search: true, thinkingFormat: "claude-adaptive", contextWindow: 1000000, maxOutput: 128000 },
    // The global glm-5.3-flash entry uses the z.ai-native "zai" thinkingFormat,
    // so without this provider override it would be sent z.ai-shaped fields. OpenCode Go's backend also rejects the z.ai
    // `thinking` object (400: unknown field "thinking") and wants
    // reasoning_effort, so the format here must be "openai", not "zai". #4226
    "glm-5.3-flash": { vision: true, videoInput: true, pdf: true, reasoning: true, thinkingFormat: "openai", thinkingCanDisable: false, contextWindow: 1000000, maxOutput: 131072 },
    // Gateway id for the direct API row; keep every audited field on this route.
    "minimax-m4": { ...MINIMAX_M4_CAPABILITIES }
  },
  ocg: { "ox-alpha-free": OX_ALPHA_CAPABILITIES },

  // Gateway id for the direct API row; keep every audited field on this route.
  "command-code": {
    "minimax/minimax-m4": { ...MINIMAX_M4_CAPABILITIES }
  },

  // OpenCode Zen — Big Pickle advertises reasoning in the registry but the
  // generic fallback did not read model-level supportsReasoning flags.
  "opencode-zen": {
    "big-pickle": { reasoning: true, thinkingFormat: "openai", thinkingCanDisable: true }
  },

  // Qianfan ERNIE multimodal models exposed as vision-capable chat models.
  qianfan: {
    "ernie-5.1": { vision: true },
    "ernie-5.0-thinking-latest": { vision: true, reasoning: true },
    "ernie-x1.1": { vision: true, contextWindow: 64000 }
  },

  // Reka Edge 2603 is a vision-capable model on an OpenAI-compatible surface.
  reka: {
    "reka-edge-2603": { vision: true }
  },

  // v0 models support image inputs through the Vercel Chat Completions API.
  "v0-vercel": {
    "v0-1.5-md": { vision: true },
    "v0-1.5-lg": { vision: true }
  },

  // SenseNova — SenseChat-Vision is advertised as a vision model; without an
  // override the provider/model id falls through to the default text-only floor
  // and images are stripped before the request reaches the provider.
  // SenseNova Token Plan (validated 2026-07-06): max output tokens are CLAMPED
  // to 65536 via the registry clampRequestBody hook (explicit over-ceiling values
  // only — omitted token fields are left untouched). Only the three supported chat
  // models are exposed; sensenova-u1-fast advertises on /models but 404s on
  // chat completions, so it is omitted from the registry.
  sensenova: {
    // Flash supports vision and OpenAI-style reasoning controls.
    "sensenova-6.8-flash": { vision: true, reasoning: true, thinkingFormat: "openai" },
    "sensenova-6.7-flash-lite": {
      vision: true,
      tools: true,
      // Flash-Lite streams reasoning on the Token Plan endpoint and accepts
      // OpenAI-style reasoning_effort (incl. "none" to disable), so mark it
      // reasoning-capable — otherwise applyThinking strips the client's
      // reasoning_effort/thinking controls for a model that can honour them.
      reasoning: true,
      thinkingFormat: "openai",
      thinkingCanDisable: true,
      contextWindow: 262144,
      maxOutput: 65536
    },
    "deepseek-v4-flash": {
      reasoning: true,
      contextWindow: 1048576,
      maxOutput: 65536,
      // SenseNova's DeepSeek speaks OpenAI-style reasoning_effort (incl. "none"
      // to disable), NOT the native-deepseek thinking wire format — using
      // "deepseek" here would strip a client reasoning_effort. Override to
      // "openai" so it passes through.
      thinkingFormat: "openai",
      thinkingCanDisable: true
    },
    "glm-5.2": {
      reasoning: true,
      contextWindow: 1048576,
      maxOutput: 65536,
      thinkingFormat: "openai"
    }
  },

  // StepFun — step-3.7-flash is documented as a vision-capable reasoning model.
  // preserving the StepFun reasoning wire format.
  stepfun: {
    // step-5-preview reads images natively (OmniRoute stepfun/index.ts, live
    // catalog sweep); the *step-5* pattern alone would leave vision false.
    "step-5-preview": { vision: true, reasoning: true, thinkingFormat: "step", contextWindow: 1000000 },
    "step-3.7-flash": { vision: true, reasoning: true, thinkingFormat: "step", contextWindow: 262144 },
    "step-3.5-flash": { reasoning: true, thinkingFormat: "step", contextWindow: 262144 },
    "step-3.5-flash-2603": { reasoning: true, thinkingFormat: "step", contextWindow: 262144 },
    "step-1o-turbo-vision": { vision: true, reasoning: true, thinkingFormat: "step", contextWindow: 32768 }
  },

  // Tencent Hunyuan — hunyuan-vision is advertised as a vision model, but the
  // generic *hunyuan* pattern only marks reasoning; override so image inputs
  // are not replaced with placeholders before the request is sent.
  tencent: {
    "hunyuan-vision": { vision: true, reasoning: true, thinkingFormat: "hunyuan" }
  },

  // Scaleway AI serves models through an OpenAI-compatible endpoint, so any
  // reasoning model that defaults to a native thinking field must be forced to
  // the openai reasoning_effort shape.
  scaleway: {
    "qwen3-235b-a22b-instruct-2507": { thinkingFormat: "openai" },
    "llama-3.1-70b-instruct": { thinkingFormat: "openai" },
    "llama-3.1-8b-instruct": { thinkingFormat: "openai" },
    "mistral-small-3.2-24b-instruct-2506": { thinkingFormat: "openai" },
    "deepseek-v3-0324": { thinkingFormat: "openai" },
    "gpt-oss-120b": { thinkingFormat: "openai" }
  },
  scw: {
    "qwen3-235b-a22b-instruct-2507": { thinkingFormat: "openai" },
    "llama-3.1-70b-instruct": { thinkingFormat: "openai" },
    "llama-3.1-8b-instruct": { thinkingFormat: "openai" },
    "mistral-small-3.2-24b-instruct-2506": { thinkingFormat: "openai" },
    "deepseek-v3-0324": { thinkingFormat: "openai" },
    "gpt-oss-120b": { thinkingFormat: "openai" }
  },

  // Upstage — solar-pro3 contains "pro3" which matches the OpenAI o-series
  // *o3* pattern, incorrectly marking it vision-capable. Override so it uses
  // the text-only default and images fail locally instead of being forwarded.
  upstage: {
    "solar-pro3": { vision: false, reasoning: false }
  },

  // ZenMux — x-ai/grok-4.1-fast is explicitly text-only, so override vision to
  // false while preserving the Grok pattern's reasoning/search/openai defaults.
  // glm-4.6v-flash is advertised as vision-capable, but the generic *glm-4*
  // pattern below is text-only; override here so images survive.
  zenmux: {
    "x-ai/grok-4.1-fast": { vision: false, reasoning: true, search: true, thinkingFormat: "openai", contextWindow: 256000 },
    "z-ai/glm-4.6v-flash": { vision: true, contextWindow: 128000 }
  }
};


/**
 * Pattern fallback — glob (* = wildcard), matched case-insensitively and
 * anchored (^...$) so a pattern must match the full model id. ORDER MATTERS:
 * vision/specific variants first, text-only/generic families last, to avoid
 * a broad family pattern swallowing an exception (e.g. glm-4.6v vs glm-5).
 */
export const PATTERN_CAPABILITIES = [
/** Embedders do not have chat-generation limits; null prevents family globs from inventing them. */
{ pattern: "*embed*", caps: { tools: false, contextWindow: null, maxOutput: null } },

// ── Claude (4.6+ = adaptive thinking; 5 = 1M context; older/haiku = budget) ──────
{ pattern: "*claude*opus-5-5*", caps: { vision: true, pdf: true, reasoning: true, search: true, thinkingFormat: "claude-adaptive", thinkingCanDisable: false, contextWindow: 1000000, maxOutput: 128000 } },
{ pattern: "*claude*opus-4-7*", caps: { vision: true, pdf: true, reasoning: true, search: true, thinkingFormat: "claude-adaptive" } },
{ pattern: "*claude*opus-4-8*", caps: { vision: true, pdf: true, reasoning: true, search: true, thinkingFormat: "claude-adaptive" } },
{ pattern: "*claude*opus-5*", caps: { vision: true, pdf: true, reasoning: true, search: true, thinkingFormat: "claude-adaptive", contextWindow: 1000000, maxOutput: 128000 } },
{ pattern: "*claude*sonnet-5*", caps: { vision: true, pdf: true, reasoning: true, search: true, thinkingFormat: "claude-adaptive", contextWindow: 1000000, maxOutput: 128000 } },
/** Claude 4.6+ variants share the generation's 1M context and 128K output limits. */
{ pattern: "*claude*opus-4.6*", caps: { vision: true, pdf: true, reasoning: true, search: true, thinkingFormat: "claude-adaptive", contextWindow: 1000000, maxOutput: 128000 } },
{ pattern: "*claude*opus-4.7*", caps: { vision: true, pdf: true, reasoning: true, search: true, thinkingFormat: "claude-adaptive", contextWindow: 1000000, maxOutput: 128000 } },
{ pattern: "*claude*opus-4.8*", caps: { vision: true, pdf: true, reasoning: true, search: true, thinkingFormat: "claude-adaptive", contextWindow: 1000000, maxOutput: 128000 } },
{ pattern: "*claude*sonnet-4.6*", caps: { vision: true, pdf: true, reasoning: true, search: true, thinkingFormat: "claude-adaptive", contextWindow: 1000000, maxOutput: 128000 } },
{ pattern: "*claude*sonnet-4.7*", caps: { vision: true, pdf: true, reasoning: true, search: true, thinkingFormat: "claude-adaptive", contextWindow: 1000000, maxOutput: 128000 } },
// PDF input is supported by current Claude families; legacy/generic fallbacks stay conservative.
// https://platform.claude.com/docs/en/build-with-claude/pdf-support
{ pattern: "*claude*haiku-5*", caps: { vision: true, pdf: true, reasoning: true, search: true, thinkingFormat: "claude-budget" } },
{ pattern: "*claude*haiku-4*", caps: { vision: true, pdf: true, reasoning: true, search: true, thinkingFormat: "claude-budget" } },
{ pattern: "*claude*opus-4*", caps: { vision: true, pdf: true, reasoning: true, search: true, thinkingFormat: "claude-budget" } },
{ pattern: "*claude*sonnet-4*", caps: { vision: true, pdf: true, reasoning: true, search: true, thinkingFormat: "claude-budget" } },
{ pattern: "*claude*haiku*", caps: { vision: true, reasoning: true, search: true, thinkingFormat: "claude-budget" } },
{ pattern: "*claude*opus*", caps: { vision: true, reasoning: true, search: true, thinkingFormat: "claude-budget" } },
{ pattern: "*claude*sonnet*", caps: { vision: true, reasoning: true, search: true, thinkingFormat: "claude-budget" } },
{ pattern: "*claude*fable*", caps: { vision: true, pdf: true, reasoning: true, search: true, thinkingFormat: "claude-adaptive", thinkingCanDisable: false, contextWindow: 1000000, maxOutput: 128000 } },
{ pattern: "*claude*mythos*", caps: { vision: true, pdf: true, reasoning: true, search: true, thinkingFormat: "claude-adaptive", thinkingCanDisable: false, contextWindow: 1000000, maxOutput: 128000 } },
{ pattern: "*claude-3*", caps: { vision: true } },
{ pattern: "*claude*", caps: { vision: true, reasoning: true, search: true, thinkingFormat: "claude-budget" } },

// ── Gemini (all 2.0+ multimodal + google_search grounding, 1M ctx) ─
{ pattern: "*gemini*image*", caps: { vision: true, imageOutput: true, contextWindow: 1048576 } },
// Gemini 4 (Argon): no "minimal" tier and cannot disable thinking (upstream 9router 29fc880e).
// Frozen decolua/9router#4887/#4934: PDF is proven for these Argon IDs only.
{ pattern: "gemini-4-argon", caps: { vision: true, pdf: true, audioInput: true, videoInput: true, reasoning: true, search: true, thinkingFormat: "gemini-level", thinkingCanDisable: false, thinkingEfforts: ["low", "medium", "high"], contextWindow: 1048576, maxOutput: 65536 } },
{ pattern: "gemini-4-argon-low", caps: { vision: true, pdf: true, audioInput: true, videoInput: true, reasoning: true, search: true, thinkingFormat: "gemini-level", thinkingCanDisable: false, thinkingEfforts: ["low", "medium", "high"], contextWindow: 1048576, maxOutput: 65536 } },
{ pattern: "gemini-4-argon-medium", caps: { vision: true, pdf: true, audioInput: true, videoInput: true, reasoning: true, search: true, thinkingFormat: "gemini-level", thinkingCanDisable: false, thinkingEfforts: ["low", "medium", "high"], contextWindow: 1048576, maxOutput: 65536 } },
{ pattern: "gemini-4-argon-high", caps: { vision: true, pdf: true, audioInput: true, videoInput: true, reasoning: true, search: true, thinkingFormat: "gemini-level", thinkingCanDisable: false, thinkingEfforts: ["low", "medium", "high"], contextWindow: 1048576, maxOutput: 65536 } },
{ pattern: "*gemini-4*", caps: { vision: true, audioInput: true, videoInput: true, reasoning: true, search: true, thinkingFormat: "gemini-level", thinkingCanDisable: false, thinkingEfforts: ["low", "medium", "high"], contextWindow: 1048576, maxOutput: 65536 } },
{ pattern: "*gemini-3.8*", caps: { vision: true, audioInput: true, videoInput: true, reasoning: true, search: true, thinkingFormat: "gemini-level", thinkingCanDisable: false, contextWindow: 1048576, maxOutput: 65536 } },
{ pattern: "*gemini-3*pro*", caps: { vision: true, audioInput: true, videoInput: true, reasoning: true, search: true, thinkingFormat: "gemini-level", thinkingCanDisable: false, contextWindow: 1048576, maxOutput: 65535 } },
{ pattern: "*gemini-3*", caps: { vision: true, audioInput: true, videoInput: true, reasoning: true, search: true, thinkingFormat: "gemini-level", thinkingCanDisable: false, contextWindow: 1048576, maxOutput: 65536 } },
{ pattern: "*gemini-2.5*", caps: { vision: true, audioInput: true, videoInput: true, reasoning: true, search: true, thinkingFormat: "gemini-budget", thinkingRange: { min: 0, max: 24576 }, contextWindow: 1048576, maxOutput: 65536 } },
{ pattern: "*gemini-2*", caps: { vision: true, audioInput: true, videoInput: true, search: true, contextWindow: 1048576, maxOutput: 65536 } },
{ pattern: "*gemini*", caps: { vision: true, search: true, contextWindow: 1048576 } },
// Gemma 4 on Gemini API accepts thinkingLevel, not Gemini 2.5 thinkingBudget.
{ pattern: "*gemma-4*", caps: { vision: true, reasoning: true, thinkingFormat: "gemini-level", contextWindow: 128000 } },
{ pattern: "*gemma*", caps: { vision: true, contextWindow: 128000 } },
{ pattern: "*nanobanana*", caps: { vision: true, imageOutput: true } },

// Verified GPT-6 families also cover compatible routes and discovered snapshots.
// Exact provider rows above retain their separate OAuth/reseller contracts.
// Image variants ("-image" suffix) generate images; first match wins, so they
// must precede the chat family rows (upstream decolua/9router@fbac1220).
{ pattern: "*gpt-6*image*", caps: { imageOutput: true } },
{ pattern: "*gpt-6.1-terra*", caps: AUDITED_PROVIDER_CAPABILITIES.openai["gpt-6.1-terra"] },
{ pattern: "*gpt-6.1-sol*", caps: AUDITED_PROVIDER_CAPABILITIES.openai["gpt-6.1-sol"] },
{ pattern: "*gpt-6.2-sol*", caps: AUDITED_PROVIDER_CAPABILITIES.openai["gpt-6.2-sol"] },
{ pattern: "*gpt-6.2-astra*", caps: AUDITED_PROVIDER_CAPABILITIES.openai["gpt-6.2-astra"] },
// GPT-6.3 Astra: same API surface as 6.2 Astra (1.05M context, 128K output, efforts low..max; OmniRoute #22705).
{ pattern: "*gpt-6.3-astra*", caps: AUDITED_PROVIDER_CAPABILITIES.openai["gpt-6.2-astra"] },
{ pattern: "*gpt-6-astra*", caps: AUDITED_PROVIDER_CAPABILITIES.openai["gpt-6-astra"] },
{ pattern: "*gpt-6-sol*", caps: AUDITED_PROVIDER_CAPABILITIES.openai["gpt-6-sol"] },
{ pattern: "*gpt-6-luna*", caps: AUDITED_PROVIDER_CAPABILITIES.openai["gpt-6-luna"] },

// ── OpenAI GPT-5.x (vision + thinking + web search) ──────────────
{ pattern: "*gpt-5*image*", caps: { imageOutput: true } },
// Spark's effort-suffixed ids (`-high`) miss the exact codex entries and would take
// the 400K family window below (decolua/9router#3664).
{ pattern: "*gpt-5.3-codex-spark*", caps: { vision: false, reasoning: true, search: true, thinkingFormat: "openai", contextWindow: 128000, maxOutput: null } },
{ pattern: "*gpt-5*codex*", caps: { vision: true, reasoning: true, search: true, thinkingFormat: "openai", contextWindow: 400000, maxOutput: 128000 } },
{ pattern: "*gpt-5*", caps: { vision: true, reasoning: true, search: true, thinkingFormat: "openai", contextWindow: 400000, maxOutput: 128000 } },
{ pattern: "*gpt-4o*", caps: { vision: true, search: true, contextWindow: 128000, maxOutput: 16384 } },
{ pattern: "*gpt-4.1*", caps: { vision: true, contextWindow: 1047576, maxOutput: 32768 } },
{ pattern: "*gpt-4-turbo*", caps: { vision: true, contextWindow: 128000, maxOutput: 4096 } },
{ pattern: "*gpt-4*", caps: { contextWindow: 128000 } },
{ pattern: "*gpt-3.5*", caps: { contextWindow: 16385, maxOutput: 4096 } },
{ pattern: "*gpt-oss*", caps: { reasoning: true, thinkingFormat: "openai", contextWindow: 128000 } },

// ── Cline free tier (Upstage Solar Pro 4, LongCat) ───────────────
// MUST stay above the o-series catch-alls: "solar-pro4" contains "o4", so left
// below them it inherits vision:true and a 100K output ceiling and the gateway
// advertises image support for a text-only model. The same trap already bit
// solar-pro3 against "*o3*", which is why the exact `upstage.solar-pro3`
// override exists above — that override is deliberately provider-scoped, so
// this pattern is scoped to `solar-pro4` rather than a `*solar-pro*` glob that
// would also swallow solar-pro3 and erase the evidence for that override.
// Windows are unverified upstream, so these carry the conservative 200K/32K the
// other free agentic models use rather than the o-series' 200K/100K.
{ pattern: "*solar-pro4*", caps: { vision: false, reasoning: true, thinkingFormat: "openai", contextWindow: 200000, maxOutput: 32000 } },
{ pattern: "*longcat*", caps: { reasoning: true, thinkingFormat: "openai", contextWindow: 200000, maxOutput: 32000 } },

// ── OpenAI o-series (reasoning, vision) ──────────────────────────
{ pattern: "*o1-mini*", caps: { reasoning: true, thinkingFormat: "openai", contextWindow: 128000 } },
{ pattern: "*o1*", caps: { vision: true, reasoning: true, thinkingFormat: "openai", contextWindow: 200000, maxOutput: 100000 } },
{ pattern: "*o3-mini*", caps: { vision: false, reasoning: true, thinkingFormat: "openai", contextWindow: 200000, maxOutput: 100000 } },
{ pattern: "*o3*", caps: { vision: true, reasoning: true, thinkingFormat: "openai", contextWindow: 200000, maxOutput: 100000 } },
{ pattern: "*o4*", caps: { vision: true, reasoning: true, thinkingFormat: "openai", contextWindow: 200000, maxOutput: 100000 } },

// ── Grok (vision + Live Search) ──────────────────────────────────
{ pattern: "*grok*image*", caps: { imageOutput: true } },
// Composer keeps the 200K window from decolua/9router#2502's HAR-captured Grok CLI /v1/models response.
{ pattern: "*grok-composer*", caps: { vision: true, reasoning: false, search: false, thinkingFormat: null, contextWindow: 200000 } },
// Public aliases follow xAI's decimal 256,000-token Build 0.1 contract; the
// exact CLI `grok-build` above retains its separate non-reasoning metadata.
// Published aliases resolve to other models: grok-build-latest is grok-4.5,
// grok-code-fast[-1-0825] is grok-build-0.1. They must win over the families below.
// https://docs.x.ai/developers/models/grok-4.5 https://docs.x.ai/developers/models/grok-build-0.1
{ pattern: "*grok-build-latest*", caps: AUDITED_PROVIDER_CAPABILITIES.xai["grok-4.5"] },
{ pattern: "*grok-code-fast*", caps: AUDITED_PROVIDER_CAPABILITIES.xai["grok-build-0.1"] },
{ pattern: "*grok-build*", caps: AUDITED_PROVIDER_CAPABILITIES.xai["grok-build-0.1"] },
{ pattern: "*grok-code*", caps: { reasoning: true, thinkingFormat: "openai", contextWindow: 256000 } },
// Current 4.x models are 500K or 1M; 500K is the conservative floor that cannot over-promise.
// Aliases and effort-suffixed ids (grok-4.3-latest, grok-4.20-non-reasoning,
// grok-4.7-high) miss the exact rows, so the families carry their published
// windows and reasoning rules here. https://docs.x.ai/developers/models
{ pattern: "*grok-4.20*non-reasoning*", caps: AUDITED_PROVIDER_CAPABILITIES.xai["grok-4.20-0309-non-reasoning"] },
{ pattern: "*grok-4.20*multi-agent*", caps: AUDITED_PROVIDER_CAPABILITIES.xai["grok-4.20-multi-agent"] },
{ pattern: "*grok-4.20*", caps: AUDITED_PROVIDER_CAPABILITIES.xai["grok-4.20-0309-reasoning"] },
{ pattern: "*grok-4.3*", caps: AUDITED_PROVIDER_CAPABILITIES.xai["grok-4.3"] },
{ pattern: "*grok-4.7*", caps: AUDITED_PROVIDER_CAPABILITIES.xai["grok-4.7"] },
{ pattern: "*grok-4.6*", caps: AUDITED_PROVIDER_CAPABILITIES.xai["grok-4.6"] },
{ pattern: "*grok-4.5*", caps: AUDITED_PROVIDER_CAPABILITIES.xai["grok-4.5"] },
{ pattern: "*grok-4*", caps: { vision: true, reasoning: true, search: true, thinkingFormat: "openai", contextWindow: 500000 } },
// Keep retired Grok 3 ids usable for stored user configurations.
{ pattern: "*grok-3*", caps: { vision: true, reasoning: true, search: true, thinkingFormat: "openai", contextWindow: 131072 } },
{ pattern: "*grok*", caps: { vision: true, reasoning: true, search: true, thinkingFormat: "openai", contextWindow: 256000 } },

/** Cloudflare publishes 32,768 tokens for @cf/qwen/qwen2.5-coder-32b-instruct. */
{ pattern: "*@cf/qwen/qwen2.5-coder-32b-instruct", caps: { reasoning: false, thinkingFormat: null, contextWindow: 32768 } },

// ── Qwen (3.5+ = native vision/video; coder = text-only; QwQ = thinking-only) ─
/** Qwen 3.8 uses reasoning_effort; keep its rows above the legacy omni/Max patterns. */
{ pattern: "*qwen3.8*omni*", caps: { vision: true, audioInput: true, videoInput: true, reasoning: true, thinkingFormat: "qwen-effort", contextWindow: 262144, maxOutput: 65536 } },
{ pattern: "*qwen3.8*27b*", caps: { vision: true, reasoning: true, thinkingFormat: "qwen-effort", contextWindow: 262144, maxOutput: 262144 } },
{ pattern: "*qwen3.8-2.4t*", caps: { reasoning: true, thinkingFormat: "qwen-effort", contextWindow: 262144 } },
// Qwen3.8 Flash-Next is the open-weight preview weight, not on the hosted API line's 1M
// window: every models.dev lane (amd, requesty + @eu, tensorx, vultr) caps it at 262144
// context, with 131072 output on the canonical listing (lanes diverge between 64000 and
// 262144). Providers outside the static registry get no synced-catalog overlay, so the
// pattern table decides alone — the generic row below published 1M for them.
// Placed above *qwen3.8* (first-match wins) so the hosted API family keeps its window.
{ pattern: "*qwen3.8*flash*next*", caps: { vision: true, videoInput: true, reasoning: true, thinkingFormat: "qwen-effort", contextWindow: 262144, maxOutput: 131072 } },
{ pattern: "*qwen3.8*", caps: { vision: true, videoInput: true, reasoning: true, thinkingFormat: "qwen-effort", contextWindow: 1000000, maxOutput: 131072 } },
{ pattern: "*qwen*vl*", caps: { vision: true, reasoning: true, thinkingFormat: "qwen", contextWindow: 262144 } },
{ pattern: "*qwen*omni*", caps: { vision: true, audioInput: true, videoInput: true, reasoning: true, thinkingFormat: "qwen", contextWindow: 262144, maxOutput: 65536 } },
{ pattern: "*qwen*coder*", caps: { reasoning: true, thinkingFormat: "qwen", contextWindow: 1000000 } },
{ pattern: "*qwen*max*", caps: { vision: true, reasoning: true, thinkingFormat: "qwen", contextWindow: 1000000, maxOutput: 65536 } },
{ pattern: "*qwen3.5*", caps: { vision: true, videoInput: true, reasoning: true, thinkingFormat: "qwen", contextWindow: 1000000, maxOutput: 65536 } },
{ pattern: "*qwen3.6*", caps: { vision: true, videoInput: true, reasoning: true, thinkingFormat: "qwen", contextWindow: 1000000, maxOutput: 65536 } },
{ pattern: "*qwen3.7*", caps: { vision: true, videoInput: true, reasoning: true, thinkingFormat: "qwen", contextWindow: 1000000, maxOutput: 65536 } },
{ pattern: "*qwen*plus*", caps: { vision: true, reasoning: true, thinkingFormat: "qwen", contextWindow: 1000000, maxOutput: 65536 } },
{ pattern: "*qwen*235b*", caps: { reasoning: true, thinkingFormat: "qwen", contextWindow: 262144 } },
{ pattern: "*qwq*", caps: { reasoning: true, thinkingFormat: "qwen", thinkingCanDisable: false, contextWindow: 131072 } },
{ pattern: "*qwen*", caps: { reasoning: true, thinkingFormat: "qwen", contextWindow: 262144 } },

// ── Kimi Code (explicit first-party IDs before generic third-party fallbacks) ──
/** K3's 1M ceiling requires Pro/Allegretto+; Plus/Moderato is limited to 262144. */
{ pattern: "k3-256k", caps: { vision: true, videoInput: false, reasoning: true, thinkingFormat: "kimi", thinkingCanDisable: true, thinkingEfforts: ["low", "high", "max"], contextWindow: 262144, maxOutput: null } },
{ pattern: "k3", caps: { vision: true, videoInput: true, reasoning: true, thinkingFormat: "kimi", thinkingCanDisable: true, thinkingEfforts: ["low", "high", "max"], contextWindow: 1048576, maxOutput: null } },
{ pattern: "kimi-for-coding-highspeed", caps: { vision: true, videoInput: true, reasoning: true, thinkingFormat: "kimi", thinkingCanDisable: false, contextWindow: 262144, maxOutput: null } },
{ pattern: "kimi-for-coding", caps: { vision: true, videoInput: true, reasoning: true, thinkingFormat: "kimi", thinkingCanDisable: true, thinkingEfforts: ["low", "high", "max"], contextWindow: 1048576, maxOutput: null } },
/** Generic Kimi arms preserve third-party registry IDs; exact first-party IDs above win first. */
{ pattern: "*kimi*k2.7*code*", caps: { vision: true, videoInput: true, reasoning: true, promptCaching: true, thinkingFormat: "kimi", thinkingCanDisable: false, contextWindow: 262144, maxOutput: null } },
{ pattern: "*kimi*k2*", caps: { vision: true, videoInput: true, reasoning: true, promptCaching: true, thinkingFormat: "kimi", contextWindow: 262144, maxOutput: null } },
{ pattern: "*kimi*", caps: { reasoning: true, thinkingFormat: "kimi", contextWindow: 262144 } },

// ── GLM / Z.ai (thinking.enabled; disable via enable_thinking:false) ─
// GLM-5.4 is z.ai's first flagship with native vision (upstream 1c6051a90,
// docs.z.ai/guides/llm/glm-5.4): input is text, image, video and file. Without
// the three modality flags below, image_url/video_url parts are replaced with
// placeholders before the request is forwarded. 1M window, 128K output, and
// thinking cannot be disabled.
{ pattern: "*glm-5.4*", caps: { vision: true, videoInput: true, pdf: true, reasoning: true, thinkingFormat: "zai", thinkingEffortSupported: true, thinkingCanDisable: false, contextWindow: 1000000, maxOutput: 128000 } },
// Upstream c61ee37d: the whole 5.3 line cannot disable thinking (prefixed ids such as z-ai/glm-5.3-flash).
{ pattern: "*glm-5.3*", caps: { reasoning: true, thinkingFormat: "zai", thinkingCanDisable: false, contextWindow: 1000000, maxOutput: 128000 } },
{ pattern: "*glm-5*", caps: { reasoning: true, thinkingFormat: "zai", contextWindow: 200000, maxOutput: 128000 } },
{ pattern: "*glm-4.7*", caps: { reasoning: true, thinkingFormat: "zai", contextWindow: 200000, maxOutput: 128000 } },
{ pattern: "*glm-4*", caps: { reasoning: true, thinkingFormat: "zai", contextWindow: 200000 } },
{ pattern: "*glm*", caps: { reasoning: true, thinkingFormat: "zai", contextWindow: 200000 } },

// ── DeepSeek (thinking.enabled + reasoning_effort; r1 = thinking-only) ─
/** Match vendor-prefixed vision variants before the text-only V4 family fallback. */
{ pattern: "*deepseek-v4*vision*", caps: { vision: true, reasoning: true, thinkingFormat: "deepseek", contextWindow: 1000000, maxOutput: 384000 } },
// v4.1+ dotted releases have real image input (probed live on Alibaba MaaS: correct
// color read from a PNG). v4-pro / v4-flash-0731 accept image blocks but ignore them
// (answered "Unknown"), so vision stays scoped to the dotted v4.* ids below them.
{ pattern: "*deepseek-v4.*", caps: { vision: true, reasoning: true, thinkingFormat: "deepseek", thinkingEffortSupported: true, contextWindow: 1000000, maxOutput: 128000 } },
{ pattern: "*deepseek-v4*", caps: { reasoning: true, thinkingFormat: "deepseek", thinkingEffortSupported: true, contextWindow: 1000000, maxOutput: 384000 } },
{ pattern: "*reasoner*", caps: { reasoning: true, thinkingFormat: "deepseek", thinkingCanDisable: false, contextWindow: 128000 } },
{ pattern: "*deepseek-r*", caps: { reasoning: true, thinkingFormat: "deepseek", thinkingCanDisable: false, contextWindow: 128000 } },
{ pattern: "*deepseek-chat*", caps: { contextWindow: 128000 } },
{ pattern: "*deepseek*", caps: { reasoning: true, thinkingFormat: "deepseek", contextWindow: 128000 } },

// ── MiniMax (M3 = adaptive; M2.x cannot disable) ─────────────────
{ pattern: "*minimax*image*", caps: { imageOutput: true } },
{ pattern: "*minimax-m3.1-flash-preview*", caps: AUDITED_PROVIDER_CAPABILITIES.minimax["MiniMax-M3.1-Flash-Preview"] },
{ pattern: "*minimax-m3.1-flash", caps: AUDITED_PROVIDER_CAPABILITIES.minimax["MiniMax-M3.1-Flash"] },
{ pattern: "*minimax-m3", caps: AUDITED_PROVIDER_CAPABILITIES.minimax["MiniMax-M3"] },
{ pattern: "*minimax-m2.7*", caps: { vision: false, reasoning: true, thinkingFormat: "minimax", thinkingCanDisable: false, contextWindow: 204800, maxOutput: undefined } },
{ pattern: "*minimax-m2.5*", caps: { vision: false, reasoning: true, thinkingFormat: "minimax", thinkingCanDisable: false, contextWindow: 204800, maxOutput: undefined } },
/** MiniMax publishes 204,800 tokens for every M2-family model. */
{ pattern: "*minimax-m2.1*", caps: { reasoning: true, thinkingFormat: "minimax", thinkingCanDisable: false, contextWindow: 204800, maxOutput: undefined } },
{ pattern: "*minimax-m2", caps: { reasoning: true, thinkingFormat: "minimax", thinkingCanDisable: false, contextWindow: 204800, maxOutput: 128000 } },
{ pattern: "*minimax*", caps: { reasoning: true, thinkingFormat: "minimax", thinkingCanDisable: false, contextWindow: 200000, maxOutput: 131072 } },

// ── Xiaomi MiMo (vision + <think>-tag reasoning, always-on, can't disable) ──
{ pattern: "*mimo*v2.6*", caps: { vision: true, audioInput: true, videoInput: true, reasoning: true, thinkingFormat: "deepseek", thinkingCanDisable: false, contextWindow: 1048576, maxOutput: 131072 } },
{ pattern: "*mimo*v2.5*", caps: { vision: true, reasoning: true, thinkingFormat: "deepseek", thinkingCanDisable: false, contextWindow: 1048576, maxOutput: 131072 } },
{ pattern: "*mimo*omni*", caps: { vision: true, audioInput: true, reasoning: true, thinkingFormat: "deepseek", thinkingCanDisable: false, contextWindow: 262144, maxOutput: 131072 } },
{ pattern: "*mimo*", caps: { vision: true, reasoning: true, thinkingFormat: "deepseek", thinkingCanDisable: false, contextWindow: 262144, maxOutput: 131072 } },

// ── Llama (4 = vision/1M; 3.x = text-only/128K) ──────────────────
{ pattern: "*llama-4*", caps: { vision: true, contextWindow: 1000000 } },
{ pattern: "*llama*", caps: { contextWindow: 128000 } },

// ── Mistral (Large 3 = vision/256K; codestral text) ──────────────
{ pattern: "*codestral*", caps: { contextWindow: 256000 } },
{ pattern: "*mistral-large*", caps: { vision: true, contextWindow: 256000 } },
{ pattern: "*mistral*", caps: { contextWindow: 128000 } },

// ── Cohere (Command A Vision = vision; others text) ──────────────
{ pattern: "*command-a-vision*", caps: { vision: true, contextWindow: 128000 } },
{ pattern: "*command*", caps: { contextWindow: 128000 } },

// ── Perplexity (web search native) ───────────────────────────────
{ pattern: "*sonar*", caps: { search: true, contextWindow: 128000 } },
{ pattern: "*pplx*", caps: { search: true, contextWindow: 128000 } },
{ pattern: "*perplexity*", caps: { search: true, contextWindow: 128000 } },

/** Meta Muse patterns are ordered specific-first because capability resolution stops at the first match. */
{ pattern: "*muse-spark*", caps: { vision: true, videoInput: true, audioInput: true, reasoning: true, search: true, thinkingFormat: "openai", thinkingCanDisable: false, contextWindow: 1048576 } },
{ pattern: "*muse-glimmer*", caps: { vision: true, reasoning: true, thinkingFormat: "openai", contextWindow: 128000 } },
{ pattern: "*muse*", caps: { vision: true, reasoning: true, thinkingFormat: "openai", contextWindow: 128000 } },

// ── Others ───────────────────────────────────────────────────────
{ pattern: "*hunyuan*", caps: { reasoning: true, thinkingFormat: "hunyuan", contextWindow: 262144, maxOutput: 262144 } },
{ pattern: "hy3*", caps: { reasoning: true, thinkingFormat: "hunyuan", contextWindow: 262144, maxOutput: 262144 } },
// Step 5 ships a 1M window (decolua/9router#4942); keep it above the older family pin.
{ pattern: "*step-5*", caps: { reasoning: true, thinkingFormat: "step", contextWindow: 1000000 } },
{ pattern: "*step-*", caps: { reasoning: true, thinkingFormat: "step", contextWindow: 128000 } },
{ pattern: "*nemotron*", caps: { reasoning: true, contextWindow: 128000 } },
{ pattern: "*ling-*", caps: { reasoning: true, contextWindow: 128000 } }];


/** Preserve unknown combo limits instead of coercing them to zero/NaN. */
function minKnownLimit(caps, key) {
  const values = caps.map((item) => item[key]).filter((value) => Number.isFinite(value) && value > 0);
  return values.length ? Math.min(...values) : undefined;
}


/**
 * Aggregate capabilities for a combo from its constituent model IDs.
 * Each entry in comboModels is a fully-qualified "provider/model" string.
 *
 * Union:        vision, pdf, audioInput, videoInput, imageOutput, audioOutput, search
 * Intersection: tools
 * Primary:      reasoning fields from the first (primary) model
 * Conservative: contextWindow = min; maxOutput = min
 *
 * @param {string[]} comboModels
 * @param {Object|null} [comboLookup] optional map of combo name → models array
 *   or `{ models, capabilities }` for nested resolution with an operator cap.
 * @param {Object|null} [aliasToProviderId] optional map of model-list output alias
 *   (incl. custom connection prefixes like `mykr`) → provider id, so combo
 *   member ids keyed by a connection prefix resolve that provider's caps rows
 *   instead of falling through to generic patterns.
 * @param {number} [_depth] internal recursion depth guard
 * @returns {object|null} full capabilities object, or null for empty input
 */
export function aggregateComboCapabilities(comboModels, comboLookup = null, aliasToProviderId = null, _depth = 0, customCapsById = null) {
  if (!comboModels?.length || _depth > 6) return null;
  const allCaps = comboModels.map((fullId) => {
    // Nested combo: legacy arrays remain supported. Object values carry the
    // nested combo's ceiling, preventing an outer combo from re-advertising a
    // capability intentionally capped by an inner combo.
    if (!fullId.includes("/") && comboLookup?.[fullId]) {
      const nested = comboLookup[fullId];
      const nestedModels = Array.isArray(nested) ? nested : Array.isArray(nested.models) ? nested.models : [];
      const nestedCaps = aggregateComboCapabilities(nestedModels, comboLookup, aliasToProviderId, _depth + 1, customCapsById) ?? getCapabilitiesForModel(null, fullId);
      return overlayComboCapabilities(nestedCaps, Array.isArray(nested) ? null : nested.capabilities);
    }
    const slash = fullId.indexOf("/");
    const provider = slash === -1 ? null : fullId.slice(0, slash);
    const providerId = aliasToProviderId?.[provider] ?? provider;
    const model = stripThinkingSuffix(slash === -1 ? fullId : fullId.slice(slash + 1), providerId);
    // Persisted custom-model overrides (keyed canonical "providerId/modelId")
    // merge over the static catalog so advertised combo capabilities match
    // routing. Members may use a static alias or a connection's custom output
    // prefix; both normalize through aliasToProviderId above.
    const custom = customCapsById?.get?.(`${providerId}/${model}`);
    const staticCaps = getCapabilitiesForModel(providerId, model);
    const merged = enforceCursorCapabilities(providerId, custom ? { ...staticCaps, ...custom } : staticCaps);
    // getCapabilitiesForModel merges generic defaults into unknown models for
    // feature detection. Those floors are not provider guarantees, so exclude
    // them from combo limits exactly as individual /v1/models rows do.
    const explicitCustom = custom ? { ...custom, customKeys: new Set(Object.keys(custom)) } : null;
    const limits = resolveModelLimits(providerId, model, explicitCustom, null, null, true);
    return {
      ...merged,
      contextWindow: limits.known ? limits.contextWindow : undefined,
      maxOutput: Number.isFinite(custom?.maxOutput) && custom.maxOutput > 0 ? custom.maxOutput :
      limits.known ? limits.maxOutput : undefined
    };
  });
  const first = allCaps[0];
  const combined = {
    vision: allCaps.some((c) => c.vision),
    pdf: allCaps.some((c) => c.pdf),
    audioInput: allCaps.some((c) => c.audioInput),
    videoInput: allCaps.some((c) => c.videoInput),
    imageOutput: allCaps.some((c) => c.imageOutput),
    audioOutput: allCaps.some((c) => c.audioOutput),
    videoOutput: allCaps.some((c) => c.videoOutput),
    search: allCaps.some((c) => c.search),
    tools: allCaps.every((c) => c.tools),
    reasoning: first.reasoning,
    thinkingFormat: first.thinkingFormat,
    thinkingCanDisable: first.thinkingCanDisable,
    thinkingRange: first.thinkingRange,
    contextWindow: minKnownLimit(allCaps, "contextWindow"),
    maxOutput: minKnownLimit(allCaps, "maxOutput")
  };
  return combined;
}
/**
 * Apply an operator-declared capability ceiling to a member-derived cap set.
 *
 * Semantics: `derived ∩ operator_cap` (member-safe minimum).
 *   • Boolean modality flags (vision, pdf, audioInput, videoInput,
 *     imageOutput, audioOutput, search, tools, reasoning) may only be
 *     disabled. A cap cannot enable a modality the derivation would not
 *     already permit — the cap is an upper bound, not a lower one.
 *   • Numeric limits (contextWindow, maxOutput) lower an already-derived
 *     positive safe-integer limit only. Unknown derived limits remain unknown.
 *     Omitted cap entries leave the derived limit untouched.
 *   • Missing cap fields preserve the derived value, so an empty cap is
 *     never an unintended disable.
 *   • When a cap disables reasoning, thinking metadata is cleared. No thinking
 *     metadata is configurable through this cap schema.
 * The cap is `null`/non-object safe: no overlay, derived result returned.
 * @param {object|null|undefined} derived
 * @param {object|null|undefined} cap
 * @returns {object|null}
 */
export function overlayComboCapabilities(derived, cap) {
  if (!derived) return derived;
  if (!cap || !isObject(cap) || Array.isArray(cap)) return derived;
  const out = { ...derived };
  const BOOLEAN_KEYS = [
    "vision",
    "pdf",
    "audioInput",
    "videoInput",
    "imageOutput",
    "audioOutput",
    "videoOutput",
    "search",
    "tools",
    "reasoning"
  ];
  for (const key of BOOLEAN_KEYS) {
    if (key in cap) out[key] = derived[key] === true && cap[key] === true;
  }
  if ("contextWindow" in cap) {
    const capValue = cap.contextWindow;
    const derivedValue = derived.contextWindow;
    if (Number.isSafeInteger(capValue) && capValue > 0 && Number.isSafeInteger(derivedValue) && derivedValue > 0) {
      out.contextWindow = Math.min(derivedValue, capValue);
    }
  }
  if ("maxOutput" in cap) {
    const capValue = cap.maxOutput;
    const derivedValue = derived.maxOutput;
    if (Number.isSafeInteger(capValue) && capValue > 0 && Number.isSafeInteger(derivedValue) && derivedValue > 0) {
      out.maxOutput = Math.min(derivedValue, capValue);
    }
  }
  if (out.reasoning === false) {
    out.thinkingFormat = null;
    out.thinkingCanDisable = true;
    out.thinkingRange = null;
  }
  return out;
}

const ALLOWED_CAPABILITY_KEYS = new Set([
  "vision",
  "pdf",
  "audioInput",
  "videoInput",
  "imageOutput",
  "audioOutput",
  "videoOutput",
  "search",
  "tools",
  "reasoning",
  "contextWindow",
  "maxOutput"
]);

/**
 * Validate an operator-declared combo capability ceiling. Rejects unknown
 * keys, non-booleans, and non-positive safe-integer numeric limits. `null`
 * clears a persisted cap; `{}` stores an intentionally empty cap with no
 * effective change.
 * @param {unknown} input
 * @returns {{ ok: true, capabilities: object|null } | { ok: false, error: string }}
 */
export function normalizeComboCapabilities(input) {
  if (input === null || input === undefined) return { ok: true, capabilities: null };
  if (!input || !isObject(input) || Array.isArray(input)) {
    return { ok: false, error: "capabilities must be an object or null" };
  }
  const out = {};
  for (const key of Object.keys(input)) {
    if (!ALLOWED_CAPABILITY_KEYS.has(key)) {
      return { ok: false, error: `unknown capability key: ${key}` };
    }
  }
  for (const key of ALLOWED_CAPABILITY_KEYS) {
    if (!(key in input)) continue;
    const value = input[key];
    if (key === "contextWindow" || key === "maxOutput") {
      if (!Number.isSafeInteger(value) || value <= 0) {
        return { ok: false, error: `${key} must be a positive integer` };
      }
    } else if (!isBoolean(value)) {
      return { ok: false, error: `${key} must be a boolean` };
    }
    out[key] = value;
  }
  return { ok: true, capabilities: out };
}




// Mirrors Command Code CLI's `isKnownTextOnlyModel` (no image input). New models
// default to vision; only this denylist stays text-only (port of decolua/9router 13b468b8).
const COMMANDCODE_TEXT_ONLY = new Set([
  "deepseek/deepseek-v4-pro",
  "deepseek/deepseek-v4-flash",
  "deepseek/deepseek-v4-flash-fast",
  "zai-org/glm-5.3",
  "zai-org/glm-5.2",
  "zai-org/glm-5.2-fast",
  "zai-org/glm-5.1",
  "zai-org/glm-5",
  "minimaxai/minimax-m2.7",
  "minimax/minimax-m2.7-free",
  "minimaxai/minimax-m2.5",
  "xiaomi/mimo-v2.5-pro",
  "qwen/qwen3.6-max-preview",
  "qwen/qwen3.7-max",
  "meituan/longcat-2.0:free",
  "stepfun/step-3.5-flash",
  "tencent/hy4-preview",
  "tencent/hy3",
  "tencent/hy3-paid",
  "nvidia/nemotron-3-ultra-550b-a55b",
  "poolside/laguna-s-2.1-free",
  "inclusionai/ling-3.0-flash-free",
  "inclusionai/ling-3.0-flash-sante:free",
]);

function isCommandCodeTextOnly(model) {
  const key = String(model || "").toLowerCase();
  if (COMMANDCODE_TEXT_ONLY.has(key)) return true;
  for (const id of COMMANDCODE_TEXT_ONLY) {
    const base = id.includes("/") ? id.slice(id.lastIndexOf("/") + 1) : id;
    if (key === base || key.endsWith("/" + base)) return true;
  }
  return false;
}

/** Apply Cursor's hard transport limit to an owned, fully overlaid capability object. */
export function enforceCursorCapabilities(provider, capabilities) {
  if (capabilities && isCursorProvider(provider)) capabilities.vision = false;
  return capabilities;
}

// 9router 0ad0a722 (#1367): Haiku 3/4 take budget thinking; Haiku 5+ accepts only
// adaptive thinking + output_config.effort. The version may follow "haiku"
// (haiku-4-5, haiku-5.5) or precede it (claude-3-5-haiku). Unversioned Haiku keeps
// the conservative budget shape; dated ids (haiku-20260101) count as unversioned.
// Single source for getCapabilitiesForModel (translated path) and the native
// passthrough (normalizeClaudePassthrough).
export function isLegacyHaikuModel(model = "") {
  if (!/haiku/i.test(model)) return false;
  const match = String(model).match(/haiku[-._]?(\d{1,2})(?!\d)|(?<![\d.])(\d{1,2})(?:[-._]\d{1,2})?[-._]?haiku/i);
  return match ? Number(match[1] || match[2]) < 5 : true;
}

/**
 * Haiku 5+ family caps; overrides the budget-shaped `*claude*haiku*` pattern.
 * Limits are left to defaults/catalog overlays: the global family has no cited source.
 */
const ADAPTIVE_HAIKU_CAPABILITIES = { vision: true, pdf: true, reasoning: true, search: true, thinkingFormat: "claude-adaptive" };

/**
 * Resolve capabilities for a model using the 4-step fallback chain,
 * merged over DEFAULT_CAPABILITIES so the result is always complete.
 * Cursor (`cursor`/`cu`) cannot encode image input in its current protobuf
 * transport, so final resolution forces vision off without changing other capabilities.
 *
 * @param {string} provider
 * @param {string} model
 * @returns {object} full capabilities object
 */
/**
 * @param {string} provider
 * @param {string} model
 * @param {string} [kind] Declared service kind of the row. An `image` row that
 *   is not a registered image model keeps none of the chat-family tools,
 *   reasoning, vision or token limits its id would match: an image id such as
 *   `gpt-6.1-sol-image` starts with its chat sibling's id.
 */
// Free seats use both spellings across provider catalogs and the capability table.
function freeSeatAlternate(id) {
  if (id.endsWith(":free")) return `${id.slice(0, -5)}-free`;
  if (id.endsWith("-free")) return `${id.slice(0, -5)}:free`;
  return id;
}

// Custom gateways often hyphenate GLM minor versions (e.g. glm-5-3-flash -> glm-5.3-flash, #5895).
function normalizeGlmVersion(id) {
  return isString(id) ? id.replace(/^glm-(\d+)-(\d+)(?=-|$)/i, "glm-$1.$2") : id;
}

const LIMIT_SOURCE_KEYS = ["contextWindow", "maxOutput"];

/** Existing capability API. Diagnostics use the very same resolver. */
export function getCapabilitiesForModel(provider, model, kind = undefined) {
  return resolveCapabilities(provider, model, kind, null);
}

/**
 * Per-limit diagnostics. `materialized` is the cache-only request model after
 * catalog and persisted custom overlays, never a second capability engine.
 * Unknown/invalid limits cannot acquire catalog provenance.
 */
export function getCapabilitiesWithSource(provider, model, kind = undefined, materialized = null) {
  const capsSource = {};
  const base = resolveCapabilities(provider, model, kind, capsSource);
  if (!materialized) return { caps: base, capsSource };
  const caps = materialized.capabilities;
  const registry = REGISTRY.find((entry) => entry.id === provider || entry.alias === provider || entry.uiAlias === provider || entry.aliases?.includes(provider));
  const providerId = registry?.id || provider;
  const catalogLabel = `catalog:${providerId}/${model}`;
  for (const key of LIMIT_SOURCE_KEYS) {
    if (caps.customKeys?.has(key)) {
      capsSource[key] = `custom:${providerId}/${model}`;
      continue;
    }
    const live = materialized.discoveredCapabilities?.[key];
    if (Number.isFinite(live) && live > 0 && caps[key] === live &&
        !(providerId === "codex" && capsSource[key].startsWith("override:"))) {
      capsSource[key] = catalogLabel;
    } else if (caps[key] !== base[key]) {
      capsSource[key] = Number.isFinite(caps[key]) && caps[key] > 0 ? catalogLabel : "default";
    }
  }
  return { caps, capsSource };
}

function resolveCapabilities(provider, model, kind, sources) {
  let declaration = null;
  let label = "default";
  const select = (caps, source) => { declaration = caps; label = source; return caps; };
  const finalize = (caps) => {
    let result = enforceCursorCapabilities(provider, provider === "huggingchat" ? { ...caps, vision: false } : caps);
    if (provider === "gemini-interactions" && model === "gemini-4-hydrogen") {
      result = { ...result, thinkingEfforts: ["low", "medium", "high", "xhigh"] };
    }
    // Workers AI pages publish max_tokens defaults, never enforceable ceilings.
    if ((provider === "cloudflare-ai" || provider === "cf") && model?.startsWith("@cf/")) {
      result = { ...result, maxOutput: undefined };
    }
    if (hasUnpublishedOutput(provider, model)) result = { ...result, maxOutput: undefined };
    if (sources) for (const key of LIMIT_SOURCE_KEYS) {
      sources[key] = declaration && Object.hasOwn(declaration, key) && result[key] === caps[key] ? label : "default";
    }
    return result;
  };
  // Operator model IDs have no implied chat/model-family capabilities.
  if (provider === "adobe-firefly-web") return finalize({ ...DEFAULT_CAPABILITIES, ...MEDIA_CAPABILITIES, ...(["image", "video"].includes(kind) ? capabilitiesFromServiceKind(kind) : null) });
  // Local names are operator aliases; cloud-family limits cannot describe their served window.
  if (provider === "ollama-local") {
    return finalize({ ...DEFAULT_CAPABILITIES, tools: false, contextWindow: null, maxOutput: null });
  }
  if (!model) return finalize({ ...DEFAULT_CAPABILITIES });
  if (provider === "aihorde" || provider === "horde") {
    // Native image-catalog rows are image generators, not facade chat models.
    if (kind === "image") return finalize({ ...DEFAULT_CAPABILITIES, ...MEDIA_CAPABILITIES, ...capabilitiesFromServiceKind("image") });
    return finalize({ ...DEFAULT_CAPABILITIES, ...AI_HORDE_CAPABILITIES });
  }

  const normalizedModel = stripThinkingSuffix(model);
  const baseModel = normalizedModel.includes("/") ? normalizedModel.split("/").pop() : normalizedModel;

  // Kimi's `k3[1m]` is a Claude Code-only inbound spelling of canonical `k3`.
  const registry = REGISTRY.find((entry) => entry.id === provider || entry.alias === provider || entry.uiAlias === provider);
  const registryModel = registry?.models?.find((entry) =>
    entry.id === normalizedModel || entry.id === baseModel ||
    entry.aliases?.includes(normalizedModel) || entry.aliases?.includes(baseModel));
  const capabilityBaseModel = registryModel?.id || (/^glm-5\.3\[1m\]$/i.test(baseModel) ? "glm-5.3" :
    /^k3\[1m\]$/i.test(baseModel) ? "k3" : baseModel);
  const kindCaps = capabilitiesFromServiceKind(registryModel?.kind || registryModel?.type);
  if (!kindCaps && kind === "image") {
    return finalize({ ...DEFAULT_CAPABILITIES, ...capabilitiesFromServiceKind("image") });
  }
  if (kindCaps && registryModel?.kind !== "imageToText" && registryModel?.type !== "imageToText") {
    const declaredCaps = PROVIDER_CAPABILITIES[registry.id]?.[capabilityBaseModel] || PROVIDER_CAPABILITIES[registry.id]?.[freeSeatAlternate(capabilityBaseModel)] || MODEL_CAPABILITIES[capabilityBaseModel] || MODEL_CAPABILITIES[freeSeatAlternate(capabilityBaseModel)] || {};
    return finalize({ ...DEFAULT_CAPABILITIES, ...kindCaps, ...select(declaredCaps, PROVIDER_CAPABILITIES[registry.id]?.[capabilityBaseModel] ? `override:${registry.id}` : `builtin:${capabilityBaseModel}`) });
  }
  if (provider) {
    const providerCaps = PROVIDER_CAPABILITIES[provider] || PROVIDER_CAPABILITIES[registry?.id];
    if (providerCaps?.[normalizedModel]) return finalize({ ...DEFAULT_CAPABILITIES, ...select(providerCaps[normalizedModel], `override:${registry?.id || provider}`) });
    if (providerCaps?.[capabilityBaseModel]) return finalize({ ...DEFAULT_CAPABILITIES, ...select(providerCaps[capabilityBaseModel], `override:${registry?.id || provider}`) });
    if (providerCaps?.[freeSeatAlternate(normalizedModel)]) return finalize({ ...DEFAULT_CAPABILITIES, ...select(providerCaps[freeSeatAlternate(normalizedModel)], `override:${registry?.id || provider}`) });
    if (providerCaps?.[freeSeatAlternate(capabilityBaseModel)]) return finalize({ ...DEFAULT_CAPABILITIES, ...select(providerCaps[freeSeatAlternate(capabilityBaseModel)], `override:${registry?.id || provider}`) });
    if (isKiroFamilyProvider(provider)) {
      const normalized = normalizeModelId(normalizedModel);
      const normalizedBase = normalizeModelId(baseModel);
      if (providerCaps?.[normalized]) return finalize({ ...DEFAULT_CAPABILITIES, ...select(providerCaps[normalized], `override:${registry?.id || provider}`) });
      if (providerCaps?.[normalizedBase]) return finalize({ ...DEFAULT_CAPABILITIES, ...select(providerCaps[normalizedBase], `override:${registry?.id || provider}`) });
    }
    // Command Code's wire is /alpha/generate for every model it lists, so the
    // global family patterns below (e.g. "*deepseek-v4*" -> thinkingFormat
    // "deepseek", vision false) must not win here: they'd send reasoning_effort
    // to the wrong envelope field and hide vision on models that support it.
    // Reached only when no exact per-model override matched above.
    if (provider === "commandcode" || provider === "cmc") {
      label = `provider:${registry?.id || provider}`;
      declaration = { contextWindow: 1000000, maxOutput: COMMANDCODE_MAX_TOKENS };
      return finalize({
        ...DEFAULT_CAPABILITIES,
        reasoning: true,
        thinkingFormat: "commandcode",
        vision: !isCommandCodeTextOnly(normalizedModel),
        contextWindow: 1000000,
        maxOutput: COMMANDCODE_MAX_TOKENS,
      });
    }
  }

  const glmNormalized = normalizeGlmVersion(capabilityBaseModel);
  const exactId = [
    capabilityBaseModel,
    normalizedModel,
    freeSeatAlternate(capabilityBaseModel),
    freeSeatAlternate(normalizedModel),
    glmNormalized,
    freeSeatAlternate(glmNormalized),
  ].find((id) => MODEL_CAPABILITIES[id]);
  const exactCaps = MODEL_CAPABILITIES[exactId];
  if (exactCaps) {
    const merged = { ...DEFAULT_CAPABILITIES, ...select(exactCaps, `builtin:${exactId}`) };
    if (hasUnpublishedOutput(provider, exactId)) merged.maxOutput = undefined;
    return finalize(merged);
  }

  if (/claude/i.test(normalizedModel) && /haiku/i.test(normalizedModel) && !isLegacyHaikuModel(normalizedModel)) {
    return finalize({ ...DEFAULT_CAPABILITIES, ...ADAPTIVE_HAIKU_CAPABILITIES });
  }

  for (const { pattern, caps } of PATTERN_CAPABILITIES) {
    if (matchPattern(pattern, capabilityBaseModel) || matchPattern(pattern, glmNormalized) || matchPattern(pattern, normalizedModel)) {
      const merged = { ...DEFAULT_CAPABILITIES, ...select(caps, `pattern:${pattern}`) };
      if (hasUnpublishedOutput(provider, baseModel)) merged.maxOutput = undefined;
      return finalize(merged);
    }
  }
  // The OpenAI Responses routing fallback also implies reasoning support for
  // unlisted chat IDs. Keep effort levels unknown until metadata declares them;
  // explicit capabilities, catalog service kinds and family patterns win above,
  // and a custom or synced `thinkingEfforts` merged over this row wins as well.
  if (provider === "openai" && !registryModel && OPENAI_RESPONSES_FAMILY.test(normalizedModel)) {
    return finalize({ ...DEFAULT_CAPABILITIES, reasoning: true, thinkingFormat: "openai", thinkingLevelsUnknown: true });
  }
  return finalize({ ...DEFAULT_CAPABILITIES });
}

/**
 * Resolve the input/output limits advertised for a routed model.
 *
 * Explicit request-scoped custom limits win when supplied. Caller-provided
 * live limits are next, then static catalogs. Only explicit model limits count
 * as registry capacity: transport defaults configure requests, not supported
 * maxima, and cannot replace family specifications. This module is cache-agnostic.
 *
 * @param {string} provider
 * @param {string} model
 * @param {object|null} customCaps
 * @param {object|null} connection Reserved for request context compatibility.
 * @param {object|null} liveLimits Already-resolved server-side cache value.
 * @param {boolean} [requireExplicitOutput] Unknown output ceilings are omitted regardless of this option.
 * @returns {{contextWindow: number|undefined, maxOutput: number|undefined, known: boolean, source: "custom"|"live"|"provider"|"exact"|"pattern"|"registry"|"default"}}
 */
export function resolveModelLimits(provider, model, customCaps = null, connection = null, liveLimits = null, requireExplicitOutput = false) {
  const baseModel = isString(model) && model.includes("/") ? model.split("/").pop() : model;
  const positive = (value) => Number.isFinite(value) && value > 0;
  const customKeys = customCaps?.customKeys instanceof Set ? customCaps.customKeys : null;
  const customContext = positive(customCaps?.contextWindow) && (!customKeys || customKeys.has("contextWindow")) ?
  customCaps.contextWindow :
  undefined;
  const customOutput = positive(customCaps?.maxOutput) && (!customKeys || customKeys.has("maxOutput")) ?
  customCaps.maxOutput :
  undefined;
  if (provider === "aihorde" || provider === "horde" || provider === "ollama-local") {
    const liveContext = Number.isFinite(liveLimits?.contextWindow) && liveLimits.contextWindow > 0 ? liveLimits.contextWindow : undefined;
    const liveOutput = Number.isFinite(liveLimits?.maxOutput) && liveLimits.maxOutput > 0 ? liveLimits.maxOutput : undefined;
    return {
      contextWindow: customContext ?? liveContext,
      maxOutput: customOutput ?? liveOutput,
      known: customContext !== undefined || liveContext !== undefined || customOutput !== undefined || liveOutput !== undefined,
      source: customContext !== undefined || customOutput !== undefined ? "custom" : liveContext !== undefined || liveOutput !== undefined ? "live" : "default"
    };
  }

  // Resolve request aliases before selecting provider-specific limits.
  const registry = REGISTRY.find((entry) => entry.id === provider || entry.alias === provider || entry.uiAlias === provider);
  const registryModel = registry?.models?.find((entry) =>
    entry.id === model || entry.id === baseModel || entry.aliases?.includes(model) || entry.aliases?.includes(baseModel));
  const capabilityBaseModel = registryModel?.id || (/^glm-5\.3\[1m\]$/i.test(baseModel) ? "glm-5.3" :
    /^k3\[1m\]$/i.test(baseModel) ? "k3" : baseModel);
  const asLimits = (caps, source, unpublishedOutput = false) => {
    const contextWindow = positive(caps?.contextWindow) ? caps.contextWindow : undefined;
    const maxOutput = !unpublishedOutput && positive(caps?.maxOutput) ? caps.maxOutput : undefined;
    if (contextWindow === undefined && maxOutput === undefined) return null;
    return {
      contextWindow,
      maxOutput,
      known: true,
      source
    };
  };
  const liveCaps = liveLimits;
  const preferredContext = customContext ?
  { value: customContext, source: "custom" } :
  positive(liveCaps?.contextWindow) ? { value: liveCaps.contextWindow, source: "live" } : null;
  const preferredOutput = customOutput || (positive(liveCaps?.maxOutput) ? liveCaps.maxOutput : undefined);
  const applyPreferred = (fallback) => ({
    ...fallback,
    ...(preferredContext ? {
      contextWindow: preferredContext.value,
      known: true,
      source: preferredContext.source
    } : null),
    ...(preferredOutput ? {
      maxOutput: preferredOutput,
      known: true,
      ...(!preferredContext && !fallback.known ? { source: customOutput ? "custom" : "live" } : null)
    } : null)
  });

  if (provider) {
    const providerCaps = PROVIDER_CAPABILITIES[provider] || PROVIDER_CAPABILITIES[registry?.id];
    const ids = isKiroFamilyProvider(provider) ?
    [model, baseModel, capabilityBaseModel, normalizeModelId(model), normalizeModelId(baseModel)] :
    [model, baseModel, capabilityBaseModel];
    for (const id of ids) {
      const hit = providerCaps?.[id] && asLimits(providerCaps[id], "provider", hasUnpublishedOutput(provider, id));
      if (hit) return applyPreferred(hit);
      if (providerCaps?.[id]?.contextWindow === null) {
        return applyPreferred({ contextWindow: undefined, maxOutput: undefined, known: false, source: "provider" });
      }
    }
  }

  const glmNormalized = normalizeGlmVersion(capabilityBaseModel);
  for (const id of [capabilityBaseModel, baseModel, model, glmNormalized]) {
    const hit = MODEL_CAPABILITIES[id] && asLimits(MODEL_CAPABILITIES[id], "exact", hasUnpublishedOutput(provider, id));
    if (hit) return applyPreferred(hit);
    if (MODEL_CAPABILITIES[id]?.contextWindow === null) {
      return applyPreferred({ contextWindow: undefined, maxOutput: undefined, known: false, source: "exact" });
    }
  }

  if (registryModel) {
    const hit = asLimits({
      contextWindow: registryModel.contextLength,
      maxOutput: registryModel.maxOutputTokens
    }, "registry", hasUnpublishedOutput(provider, baseModel));
    if (hit) return applyPreferred(hit);
  }

  for (const { pattern, caps } of PATTERN_CAPABILITIES) {
    if (!matchPattern(pattern, capabilityBaseModel) && !matchPattern(pattern, glmNormalized) && !matchPattern(pattern, baseModel) && !matchPattern(pattern, model)) continue;
    const hit = asLimits(caps, "pattern", hasUnpublishedOutput(provider, baseModel));
    if (hit) return applyPreferred(hit);
    if (caps?.contextWindow === null) break;
  }

  return applyPreferred({
    contextWindow: undefined,
    maxOutput: undefined,
    known: false,
    source: "default"
  });
}

/**
 * Gemini 4 (Argon) rejects sampling params and merged user turns whose last
 * part is not a functionResponse (upstream 9router eb373017 / #4802).
 */
export function isGemini4Model(model) {
  return /(?:^|\/)gemini-4(?:$|[-.])/i.test(String(model || ""));
}

/**
 * Gemini 4 and later, whatever the major version (upstream OmniRoute #21280
 * `isGemini4PlusModel`). The OpenAI-shaped `output_config.effort` control
 * reaches a Gemini model only from this generation on; an earlier Gemini keeps
 * the reasoning-only behaviour.
 *
 * `isGemini4Model` above stays as it is: it names the exact `gemini-4` major.
 */
export function isGemini4PlusModel(model) {
  return /(?:^|\/)gemini-(?:[4-9]|[1-9]\d+)(?:$|[-.])/i.test(String(model || ""));
}
