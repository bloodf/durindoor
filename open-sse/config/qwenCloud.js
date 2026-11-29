// Qwen Cloud (qwc) regional origins and the DashScope chat-model filter.
//
// Qwen Cloud is the API-key provider whose keys live in one of two DashScope
// regions. The region selects the OpenAI-compatible origin that receives the
// key:
//
//   global-sg     -> https://dashscope-intl.aliyuncs.com/compatible-mode/v1
//   china-beijing -> https://dashscope.aliyuncs.com/compatible-mode/v1
//
// Ported from OmniRoute #21443, head 1ef0cc746eb9933c255d9efc53de4dfb124457a0
// (MIT): src/shared/constants/alibabaProviderRegions.ts (ALIBABA_PROVIDER_REGION_VALUES,
// ALIBABA_PROVIDER_ENDPOINTS["qwen-cloud"], normalizeAlibabaProviderRegion,
// resolveAlibabaProviderRegion) and open-sse/services/dashscopeTextModels.ts (the
// non-chat model markers).
//
// The same two DashScope origins are the native region pair in
// open-sse/services/alibabaVideo/job.js (ALIBABA_DASHSCOPE_INTL_ORIGIN and
// ALIBABA_DASHSCOPE_CN_ORIGIN). That module stays media-only: no media root, no
// media model list and no media route is derived from here, and the video
// handler is not wired to a Qwen Cloud connection.
//
// A region is a label, never a URL. Only the two roots above are reachable, so
// a stored or submitted region value cannot point a key at another host. An
// unknown value falls back to the default region instead of being used as one.
//
// Qwen Cloud (qwc) is a different provider from qwen-cloud-token-plan and from
// the native DashScope media providers. Only the qwc API-key connection uses
// this module.

import { isString } from "../../src/shared/utils/typeChecks.js";

/** The regions a Qwen Cloud key can belong to. */
export const QWEN_CLOUD_REGION_VALUES = Object.freeze(["global-sg", "china-beijing"]);

/** The region a connection without a stored region uses. */
export const QWEN_CLOUD_DEFAULT_REGION = "global-sg";

/**
 * The OpenAI-compatible API root of each Qwen Cloud region. These are the two
 * source-backed DashScope roots; no other host is reachable through a region.
 */
export const QWEN_CLOUD_REGION_ROOTS = Object.freeze({
  "global-sg": "https://dashscope-intl.aliyuncs.com/compatible-mode/v1",
  "china-beijing": "https://dashscope.aliyuncs.com/compatible-mode/v1",
});

/**
 * The chat endpoint of each Qwen Cloud region, in the same shape the registry
 * transport uses for its base URL.
 */
export const QWEN_CLOUD_REGION_CHAT_URLS = Object.freeze(
  Object.fromEntries(
    Object.entries(QWEN_CLOUD_REGION_ROOTS).map(([region, root]) => [
      region,
      `${root}/chat/completions`,
    ])
  )
);

/**
 * Accepted spellings of each region. The aliases are the ones the source
 * resolver accepts; every alias maps to a fixed root, so an alias never widens
 * the set of reachable origins.
 */
const QWEN_CLOUD_REGION_ALIASES = new Map([
  ["global-sg", "global-sg"],
  ["global", "global-sg"],
  ["international", "global-sg"],
  ["singapore", "global-sg"],
  ["ap-southeast-1", "global-sg"],
  ["china-beijing", "china-beijing"],
  ["china", "china-beijing"],
  ["cn", "china-beijing"],
  ["beijing", "china-beijing"],
  ["cn-beijing", "china-beijing"],
]);

/**
 * Normalize a region value to one of QWEN_CLOUD_REGION_VALUES.
 *
 * @param {unknown} value - the stored or submitted region
 * @param {string} [fallback] - region used when the value is unknown
 * @returns {string} one of QWEN_CLOUD_REGION_VALUES
 */
export function normalizeQwenCloudRegion(value, fallback = QWEN_CLOUD_DEFAULT_REGION) {
  const safeFallback = QWEN_CLOUD_REGION_ALIASES.has(fallback)
    ? QWEN_CLOUD_REGION_ALIASES.get(fallback)
    : QWEN_CLOUD_DEFAULT_REGION;
  if (!isString(value)) return safeFallback;
  return QWEN_CLOUD_REGION_ALIASES.get(value.trim().toLowerCase()) || safeFallback;
}

/**
 * Whether a value names a Qwen Cloud region. An unknown value is not a region.
 *
 * @param {unknown} value
 * @returns {boolean}
 */
export function isQwenCloudRegion(value) {
  return isString(value) && QWEN_CLOUD_REGION_ALIASES.has(value.trim().toLowerCase());
}

/**
 * The region of a stored connection. The connection's own providerSpecificData
 * is the only source; nothing is derived from the key or from another
 * connection.
 *
 * @param {object|null} credentials - connection credentials
 * @returns {string} one of QWEN_CLOUD_REGION_VALUES
 */
export function resolveQwenCloudRegion(credentials) {
  return normalizeQwenCloudRegion(credentials?.providerSpecificData?.region);
}

/**
 * The OpenAI-compatible API root of the connection's selected region.
 *
 * @param {object|null} credentials - connection credentials
 * @returns {string} API root without a trailing slash
 */
export function resolveQwenCloudBaseUrl(credentials) {
  return QWEN_CLOUD_REGION_ROOTS[resolveQwenCloudRegion(credentials)];
}

/**
 * The authenticated model-list endpoint of the connection's selected region.
 * Listing models is not billable, so it answers both discovery and validation.
 *
 * @param {object|null} credentials - connection credentials
 * @returns {string} absolute URL
 */
export function resolveQwenCloudModelsUrl(credentials) {
  return `${resolveQwenCloudBaseUrl(credentials)}/models`;
}

/**
 * The chat endpoint of the connection's selected region.
 *
 * @param {object|null} credentials - connection credentials
 * @returns {string} absolute URL
 */
export function resolveQwenCloudChatUrl(credentials) {
  return `${resolveQwenCloudBaseUrl(credentials)}/chat/completions`;
}

// DashScope publishes image, video, audio, embedding, rerank and OCR models
// next to the chat models on the same /compatible-mode/v1/models endpoint.
// Adapted from the MIT-licensed dashscopeTextModels.ts at the exact pin above.
// Its text-only heuristic also excludes compatible multimodal chat. Keep only
// unambiguous task markers here; vl, omni and uncertain audio rows stay visible.
const DASHSCOPE_NON_CHAT_MODEL_TOKEN =
  /(?:^|[-_.\/])(?:asr|embedding|image|ocr|rerank|tts|video|voice-design|voice-enrollment)(?:$|[-_.\/])/i;

const DASHSCOPE_VISION_MODEL_PREFIXES = ["wan", "qwen-image", "happyhorse", "z-image"];

const DASHSCOPE_VISION_MODEL_TOKEN =
  /(?:^|[-_.\/])(?:i2v|t2v|r2v|vace|kf2v|videoedit|animate|image-edit)(?:$|[-_.\/])/i;

const DASHSCOPE_AUDIO_MODEL_PREFIXES = [
  "cosyvoice",
  "fun-asr",
  "qwen-voice",
  "voice-enrollment",
];

// The source's text-model rule is an allowlist of vendor prefixes, so it also
// proves that the bare routing keyword is not a chat model id. The keyword is
// kept as an exact literal here: a model id that merely contains the word
// stays in the catalog.
const DASHSCOPE_NON_CHAT_MODEL_IDS = new Set(["auto"]);

/**
 * Whether a DashScope model id names a chat model.
 *
 * The rule excludes only the ids the source proves are not chat models. It
 * does not restrict the catalog to a vendor prefix allowlist, so a chat model
 * the provider adds later stays discoverable.
 *
 * @param {unknown} value - a model id
 * @returns {boolean}
 */
export function isDashscopeChatModelId(value) {
  if (!isString(value)) return false;
  const id = value.trim().toLowerCase();
  if (!id) return false;
  if (DASHSCOPE_NON_CHAT_MODEL_IDS.has(id)) return false;
  if (DASHSCOPE_NON_CHAT_MODEL_TOKEN.test(id)) return false;
  if (DASHSCOPE_VISION_MODEL_PREFIXES.some((prefix) => id.startsWith(prefix))) return false;
  if (DASHSCOPE_AUDIO_MODEL_PREFIXES.some((prefix) => id.startsWith(prefix))) return false;
  if (DASHSCOPE_VISION_MODEL_TOKEN.test(id)) return false;
  return true;
}

/**
 * Drop the non-chat rows from a parsed model list. The rows keep the shape the
 * provider returned; no capability, price or limit is added.
 *
 * @param {Array<object>} models - parsed model rows
 * @returns {Array<object>} the chat rows
 */
export function filterDashscopeChatModels(models) {
  if (!Array.isArray(models)) return [];
  return models.filter((model) => isDashscopeChatModelId(model?.id));
}

/** Recognize the pinned OpenAI-compatible catalog envelope, including empty lists.
 * Reject error envelopes and malformed rows before normalization or key verification.
 */
export function isQwenCloudModelCatalog(data) {
  const rows = data?.data ?? data?.models;
  return Array.isArray(rows) && !data.error && !data.code &&
    rows.every((row) => isString(row?.id) && row.id.trim().length > 0);
}

/** Read the catalog under the request deadline, even if a body reader stalls. */
export async function readQwenCloudModelCatalog(response, signal) {
  let onAbort;
  const aborted = new Promise((_, reject) => {
    onAbort = () => reject(signal.reason || new Error("Model catalog read aborted"));
    if (signal.aborted) onAbort();
    else signal.addEventListener("abort", onAbort, { once: true });
  });
  try {
    const data = await Promise.race([response.json(), aborted]);
    if (!isQwenCloudModelCatalog(data)) throw new Error("Invalid model catalog");
    return data;
  } finally {
    signal.removeEventListener("abort", onAbort);
  }
}
