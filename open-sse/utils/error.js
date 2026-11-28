import { codexBillingQuotaCode } from "../shared/codexQuotaWindow.js";
import { FORMATS, detectFormatByEndpoint } from "../translator/formats.js";
import { claudeFastCreditsRequired, claudeUnifiedQuotaRejected, claudeUnifiedResetAt } from "./claudeProtocol.js";
import {
  CLAUDE_ERROR_TYPES,
  ERROR_TYPES,
  DEFAULT_ERROR_MESSAGES,
  MAX_RATE_LIMIT_COOLDOWN_MS,
  GEMINI_DAILY_QUOTA_PARK_MS } from
"../config/errorConfig.js";
import { ACCOUNT_ERROR_MESSAGE_MAX_CHARS, HTTP_STATUS } from "../config/runtimeConfig.js";
import { unwrapClinepassEnvelope } from "./clinepassEnvelope.js";
import { NAIVE_RESET_TIMEZONES } from "../config/naiveResetTimezones.js";

const RESPONSES_INVALID_REQUEST_CODES = new Set([
  "context_length_exceeded", "insufficient_quota", "credit_balance_exhausted",
  "organization_spend_limit_exceeded", "project_spend_limit_exceeded",
  "usage_not_included", "cyber_policy", "bio_policy", "misalignment_policy_violation", "invalid_prompt",
]);

/** Extract the error payload from a Responses `error` or `response.failed` event (#5899). */
export function getResponsesEventError(event, data) {
  if (event !== "error" && event !== "response.failed") return null;
  if (!data || !isObject(data)) return { message: "Upstream Responses request failed" };
  return data.error || data.response?.error || {
    ...(data.type && data.type !== "error" ? { type: data.type } : null),
    code: data.code,
    message: data.message || "Upstream Responses request failed",
  };
}

/**
 * Map a Responses failure payload to a Claude-valid error type and matching
 * HTTP status (#5899), redacting any supplied credential secrets.
 * @param {string|object|null|undefined} error
 * @param {string[]} [secrets]
 */
export function claudeResponsesError(error, secrets = []) {
  const rawMessage = (isString(error) ? error : error?.message) || "Upstream Responses request failed";
  const message = sanitizeErrorMessageWithSecrets(rawMessage, secrets);
  const code = error?.code;
  const errorType = error?.type;
  if (
    RESPONSES_INVALID_REQUEST_CODES.has(code) ||
    RESPONSES_INVALID_REQUEST_CODES.has(errorType) ||
    code === "invalid_request_error" ||
    errorType === "invalid_request_error"
  ) {
    return { status: HTTP_STATUS.BAD_REQUEST, error: { type: "invalid_request_error", message } };
  }
  const type = /overload|at.capacity|service_unavailable/i.test(`${code || ""} ${errorType || ""} ${rawMessage}`)
    ? "overloaded_error"
    : "api_error";
  const status = type === "overloaded_error" ? HTTP_STATUS.SERVICE_UNAVAILABLE : HTTP_STATUS.BAD_GATEWAY;
  return { status, error: { type, message } };
}

/**
 * Build OpenAI-compatible error response body
 * @param {number} statusCode - HTTP status code
 * @param {string} message - Error message
 * @param {{ type?: string, code?: string }} [overrides] - Structured field
 *   overrides for the status's default type/code (e.g. distinguishing 404
 *   `provider_not_configured` from `model_not_found`). SECURITY SEAM: this
 *   only selects structured type/code fields already known to the caller —
 *   it never bypasses sanitizeErrorMessage or injects raw/untrusted text
 *   into `error.message`.
 * @returns {object} Error response object
 */
import { isFunction, isObject, isString } from "../../src/shared/utils/typeChecks.js";
export function buildErrorBody(statusCode, message, overrides = null) {
  const errorInfo = ERROR_TYPES[statusCode] || (
  statusCode >= 500 ?
  { type: "server_error", code: "internal_server_error" } :
  { type: "invalid_request_error", code: "" });

  // Root seam (OmniRoute #6886): every non-streaming (`errorResponse`) and
  // SSE (`writeStreamError`) API error body built here routes its
  // `error.message` through sanitizeErrorMessage — no per-handler wrappers.
  // The status-specific default is sanitized too (harmless) so an empty/blank
  // message still yields the status default, never `""`. A caller-supplied
  // structured errorBody bypasses this builder; createErrorResult sanitizes
  // that shape's `error.message` separately. Other structured fields (e.g.
  // `upstream_details`) are not rewritten here. `overrides` (type/code only)
  // never touches `message`, so this contract holds for overridden bodies too.
  return {
    error: {
      message: sanitizeErrorMessage(message || DEFAULT_ERROR_MESSAGES[statusCode] || "An error occurred"),
      type: overrides?.type || errorInfo.type,
      code: overrides?.code || errorInfo.code
    }
  };
}

/**
 * Create error Response object (for non-streaming)
 * @param {number} statusCode - HTTP status code
 * @param {string} message - Error message
 * @param {{ type?: string, code?: string }} [overrides] - See buildErrorBody.
 * @param {number} [retryAfterSec] - Seconds until the caller may retry (emits Retry-After).
 *   Mirrors the header `unavailableResponse` already sends on combo exhaustion, for the
 *   single-account error path.
 * @returns {Response} HTTP Response object
 */
export function errorResponse(statusCode, message, overrides = null, retryAfterSec = null) {
  const headers = {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*"
  };
  if (Number.isFinite(retryAfterSec) && retryAfterSec > 0) {
    headers["Retry-After"] = String(Math.ceil(retryAfterSec));
  }
  return new Response(JSON.stringify(buildErrorBody(statusCode, message, overrides)), {
    status: statusCode,
    headers
  });
}


/**
 * Return a generic 401 using the client's native error envelope.
 * Anthropic Messages clients require `authentication_error`; other endpoints
 * retain the OpenAI-compatible response shape.
 *
 * @param {string | null} endpoint
 * @param {string} message
 * @returns {Response}
 */
export function authErrorResponse(endpoint, message) {
  const format = detectFormatByEndpoint(endpoint || "", null) || FORMATS.OPENAI;
  return createErrorResult(401, message, undefined, undefined, null, null, 401, format).response;
}

/**
 * Write error to SSE stream (for streaming)
 * @param {WritableStreamDefaultWriter} writer - Stream writer
 * @param {number} statusCode - HTTP status code
 * @param {string} message - Error message
 */
export async function writeStreamError(writer, statusCode, message) {
  const errorBody = buildErrorBody(statusCode, message);
  const encoder = new TextEncoder();
  await writer.write(encoder.encode(`data: ${JSON.stringify(errorBody)}\n\n`));
}

const RESET_HEADERS = Object.freeze([
"x-ratelimit-reset",
"x-ratelimit-reset-requests",
"x-ratelimit-reset-tokens"]
);
const RELATIVE_MILLISECOND_FIELDS = new Set(["retry_after_ms", "retryafterms"]);
const RELATIVE_SECOND_FIELDS = new Set(["retryafter", "retry_after"]);
const ABSOLUTE_RESET_FIELDS = new Set(["reset_at", "resets_at", "resetat", "resetsat"]);
const CODEBUDDY_DATA_RESET_FIELDS = [
"resetTime", "reset_time", "resetAt", "reset_at", "resetsAt", "resets_at",
"unlockTime", "unlock_time", "availableAt"];
const EXPLICIT_QUOTA_TEXT = /(?:\bquota\b[^\n]{0,48}\b(?:reached|exceeded|exhausted|depleted|reset)\b|\b(?:reached|exceeded|exhausted|depleted)\b[^\n]{0,48}\bquota\b|\b(?:weekly|daily|session|usage)\b[^\n]{0,48}\blimit\b[^\n]{0,48}\b(?:reached|exceeded|exhausted)\b|\b(?:reached|exceeded|exhausted)\b[^\n]{0,48}\b(?:weekly|daily|session|usage)\b[^\n]{0,48}\blimit\b|\blimit\b[^\n]{0,48}\b(?:weekly|daily|session|usage)\b[^\n]{0,48}\b(?:reached|exceeded|exhausted)\b)/i;
const STRUCTURED_QUOTA_EXHAUSTION_CODES = new Set([
"billing_hard_limit_reached",
"insufficient_quota",
"quota_exceeded",
"usage_limit_reached"]
);
// Antigravity's own reason codes for a real quota 429, distinct from the
// generic EXPLICIT_QUOTA_TEXT sentence match above: that regex also matches
// Antigravity's content-triggered rejection prose ("Resource has been
// exhausted (e.g. check quota)."), which is not a quota signal at all. This
// list must stay narrow to the machine-readable markers only.
const ANTIGRAVITY_QUOTA_SIGNAL_MARKERS = ["RATE_LIMIT_EXCEEDED", "QUOTA_EXHAUSTED", "Individual quota reached"];
// Antigravity's generic content-triggered 429 uses this exact boilerplate
// sentence regardless of cause; it happens to satisfy EXPLICIT_QUOTA_TEXT
// ("exhausted" ... "quota") even though it carries none of the markers above.
// Left unguarded, that false "exhausted" state gets persisted as a runtime
// snapshot and benches a healthy model/account on the next preflight check.
const ANTIGRAVITY_CONTENT_REJECTION_TEXT = "Resource has been exhausted (e.g. check quota).";

function hasAntigravityQuotaSignal(bodyText) {
  return isString(bodyText) && ANTIGRAVITY_QUOTA_SIGNAL_MARKERS.some((marker) => bodyText.includes(marker));
}

/**
 * decolua/9router#3394: Antigravity names an empty Google One AI credit balance
 * only in `google.rpc.ErrorInfo.reason`. The 429 body is redacted after this
 * module, so account fallback can only learn it from the evidence.
 */
function hasAntigravityCreditExhaustion(bodyText) {
  if (!isString(bodyText) || bodyText.length > 64 * 1024) return false;
  let root;
  try {root = JSON.parse(bodyText);} catch {return false;}
  const details = root?.error?.details ?? root?.details;
  return Array.isArray(details) && details.slice(0, 50).some((detail) =>
    isString(detail?.["@type"]) && detail["@type"].includes("ErrorInfo") &&
    String(detail.reason || "").toUpperCase() === "INSUFFICIENT_G1_CREDITS_BALANCE");
}

function isAntigravityContentRejection(bodyText) {
  return isString(bodyText) && bodyText.includes(ANTIGRAVITY_CONTENT_REJECTION_TEXT) && !hasAntigravityQuotaSignal(bodyText);
}

function boundedAbsoluteReset(value, now, maxDelayMs) {
  const reset = Number(value);
  if (!Number.isFinite(reset) || reset <= now || reset - now > maxDelayMs) return null;
  return Math.floor(reset);
}

function absoluteFromEpoch(value, now, maxDelayMs) {
  if (isString(value) && !/^\d{1,16}$/.test(value.trim())) return null;
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) return null;
  return boundedAbsoluteReset(number < 1e12 ? number * 1000 : number, now, maxDelayMs);
}

function absoluteFromIso(value, now, maxDelayMs) {
  if (!isString(value) || !value.trim() || value.length > 128) return null;
  return boundedAbsoluteReset(Date.parse(value), now, maxDelayMs);
}

function relativeReset(value, multiplier, now, maxDelayMs) {
  if (isString(value) && !/^\d{1,12}$/.test(value.trim())) return null;
  const duration = Number(value) * multiplier;
  if (!Number.isSafeInteger(duration) || duration <= 0 || duration > maxDelayMs) return null;
  return now + duration;
}

function retryAfterReset(value, now, maxDelayMs) {
  if (!isString(value) || !value.trim() || value.length > 128) return null;
  const text = value.trim();
  if (/^\d{1,9}$/.test(text)) return relativeReset(text, 1000, now, maxDelayMs);
  // Any other number is not an HTTP date, but Date.parse reads "-3000" as a year.
  if (Number.isFinite(Number(text))) return null;
  return absoluteFromIso(text, now, maxDelayMs);
}

function durationHeaderReset(value, now, maxDelayMs) {
  if (!isString(value) || !value.trim() || value.length > 64) return null;
  const compact = value.trim().replace(/\s+/g, "");
  if (!/^(?:\d{1,6}(?:ms|[wdhms]))+$/i.test(compact)) return null;
  const factors = { w: 604_800_000, d: 86_400_000, h: 3_600_000, m: 60_000, s: 1_000, ms: 1 };
  let duration = 0;
  let consumed = "";
  for (const match of compact.matchAll(/(\d{1,6})(ms|[wdhms])/gi)) {
    const amount = Number(match[1]);
    const factor = factors[match[2].toLowerCase()];
    duration += amount * factor;
    consumed += match[0];
    if (!Number.isSafeInteger(duration) || duration <= 0 || duration > maxDelayMs) return null;
  }
  return consumed.toLowerCase() === compact.toLowerCase() ? now + duration : null;
}

// Google ErrorInfo reset hints use bounded Go-style durations, including fractional seconds.
function googleQuotaDelayReset(value, now, maxDelayMs) {
  if (!isString(value) || value.length > 64) return null;
  const text = value.trim();
  const match = /^(?:(\d{1,9})h)?(?:(\d{1,9})m)?(?:(\d{1,9}(?:\.\d{1,12})?)s)?$/i.exec(text);
  let duration;
  if (match && (match[1] || match[2] || match[3])) {
    duration = Math.round(Number(match[1] || 0) * 3_600_000 + Number(match[2] || 0) * 60_000 + Number(match[3] || 0) * 1000);
  } else if (/^\d{1,9}(?:\.\d{1,12})?[hm]$/i.test(text)) {
    duration = Math.round(Number(text.slice(0, -1)) * (text.at(-1).toLowerCase() === "h" ? 3_600_000 : 60_000));
  } else if (/^\d{1,9}(?:\.\d{1,12})?ms$/i.test(text)) {
    duration = Math.round(Number(text.slice(0, -2)));
  } else if (/^\d{1,9}(?:\.\d{1,12})?$/.test(text)) {
    duration = Math.round(Number(text) * 1000);
  } else return null;
  return Number.isSafeInteger(duration) && duration > 0 && duration <= maxDelayMs ? now + duration : null;
}

function googleErrorInfoReset(root, now, maxDelayMs) {
  const details = root?.error?.details ?? root?.details;
  if (!Array.isArray(details)) return null;
  for (const detail of details.slice(0, 50)) {
    if (!isString(detail?.["@type"]) || !detail["@type"].includes("ErrorInfo")) continue;
    const metadata = detail.metadata;
    const reset = absoluteFromIso(metadata?.quotaResetTimeStamp, now, maxDelayMs) ||
      googleQuotaDelayReset(metadata?.quotaResetDelay, now, maxDelayMs);
    if (reset) return reset;
  }
  // google.rpc.RetryInfo.retryDelay ("30s") is the weaker hint: only used when no
  // ErrorInfo reset exists, so a precise quota window always wins (9router #1716).
  for (const detail of details.slice(0, 50)) {
    if (!isString(detail?.["@type"]) || !detail["@type"].includes("RetryInfo")) continue;
    const reset = googleQuotaDelayReset(detail.retryDelay, now, maxDelayMs);
    if (reset) return reset;
  }
  return null;
}

// Gemini can state its delay only in prose: "Please retry in 22.230404999s." (decolua/9router#4348).
function geminiPromptReset(text, now, maxDelayMs) {
  if (!isString(text) || text.length > 64 * 1024) return null;
  const delay = text.match(/\bplease retry in\s+((?:\d{1,9}(?:\.\d{1,12})?(?:ms|[hms]))+)/i)?.[1];
  return delay ? googleQuotaDelayReset(delay, now, maxDelayMs) : null;
}

/** True when a google.rpc.QuotaFailure names a per-day quota. Message prose is never consulted. */
function hasGeminiDailyQuotaViolation(text) {
  if (!isString(text) || text.length > 64 * 1024) return false;
  let root;
  try {root = JSON.parse(text);} catch {return false;}
  const details = root?.error?.details ?? root?.details;
  return Array.isArray(details) && details.slice(0, 50).some((detail) =>
    isString(detail?.["@type"]) && detail["@type"].includes("QuotaFailure") && Array.isArray(detail.violations) &&
    detail.violations.slice(0, 50).some((violation) => isString(violation?.quotaId) && /perday/i.test(violation.quotaId)));
}

function findJsonReset(value, now, maxDelayMs, provider) {
  let visited = 0;
  const visit = (node, depth) => {
    if (depth > 4 || visited++ > 100 || !node || !isObject(node)) return null;
    for (const [rawKey, item] of Object.entries(node).slice(0, 50)) {
      const key = rawKey.toLowerCase();
      // OmniRoute fb5fe2a: only CodeBuddy treats its data envelope as a reset hint.
      if (depth === 0 && key === "data") {
        if (provider === "codebuddy-intl" && item && isObject(item)) {
          // OmniRoute a104888: the envelope's reset field has several spellings.
          for (const field of CODEBUDDY_DATA_RESET_FIELDS) {
            const reset = absoluteFromEpoch(item[field], now, maxDelayMs) || absoluteFromIso(item[field], now, maxDelayMs);
            if (reset) return reset;
          }
        }
        continue;
      }
      let reset = null;
      if (RELATIVE_MILLISECOND_FIELDS.has(key)) reset = relativeReset(item, 1, now, maxDelayMs);else
      if (RELATIVE_SECOND_FIELDS.has(key)) {
        reset = relativeReset(item, 1000, now, maxDelayMs) || absoluteFromIso(item, now, maxDelayMs);
      } else if (ABSOLUTE_RESET_FIELDS.has(key)) {
        reset = absoluteFromEpoch(item, now, maxDelayMs) || absoluteFromIso(item, now, maxDelayMs);
      }
      if (reset) return reset;
      const nested = visit(item, depth + 1);
      if (nested) return nested;
    }
    return null;
  };
  return visit(value, 0);
}

function hasStructuredQuotaExhaustion(text) {
  if (!isString(text) || text.length > 64 * 1024) return false;
  let root;
  try {root = JSON.parse(text);} catch {return false;}
  let visited = 0;
  const visit = (node, depth) => {
    if (depth > 4 || visited++ > 100 || !node || !isObject(node)) return false;
    for (const [key, value] of Object.entries(node).slice(0, 50)) {
      if (["code", "type", "reason"].includes(key.toLowerCase())) {
        const normalized = String(value || "").trim().toLowerCase();
        if (STRUCTURED_QUOTA_EXHAUSTION_CODES.has(normalized)) return true;
      }
      if (visit(value, depth + 1)) return true;
    }
    return false;
  };
  return visit(root, 0);
}

function absoluteResetFromText(text, now, maxDelayMs, naiveZoneSuffix = "Z") {
  if (!isString(text) || text.length > 64 * 1024) return null;
  // Open, unmerged decolua/9router#3612 asserts UTC for its observed GLM/Z.AI
  // sample (`Your limit will reset at 2026-08-17 02:56:15`) without
  // provider-scoped proof. DurinDoor adopts that reading only as this
  // lower-priority prose fallback, after executor, Retry-After, reset-header,
  // and structured-body evidence. A wrong offset can shift the deadline by
  // hours but remains bounded by the seven-day MAX_RATE_LIMIT_COOLDOWN_MS.
  //
  // Z.AI/BigModel GLM actually stamp this naive timestamp in Asia/Shanghai
  // (+08:00), not UTC (OmniRoute #14542): reading it as UTC adds 8 phantom
  // hours to a 5-hour quota cooldown. `naiveZoneSuffix` lets a caller supply
  // the provider's real offset via its registry `naiveResetTimezone` flag;
  // providers with no such flag keep defaulting to "Z".
  let resetAtMs = null;
  for (const match of text.matchAll(/\breset(?:s)?\s+at\s+(\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2})(?![A-Za-z0-9:+-])/gi)) {
    if (resetAtMs !== null) return null;
    resetAtMs = absoluteFromIso(`${match[1].replace(" ", "T")}${naiveZoneSuffix}`, now, maxDelayMs);
    if (!resetAtMs) return null;
  }
  return resetAtMs;
}

// OmniRoute #20457: a compact countdown ("Resets in 76h25m43s") is relative
// prose, not an upstream clock, so the lock writer bounds it separately.
const RELATIVE_RESET_COUNTDOWN_RE = /\b(?:will\s+reset\s+after|resets?\s+(?:after|in))\s+(?=\d)(?:\d{1,6}h)?(?:\d{1,6}m)?(?:\d{1,6}(?:\.\d{1,9})?s)?(?![a-z0-9])/i;

function durationResetFromText(text, now, maxDelayMs, { allowTryAgain = false } = {}) {
  if (!isString(text) || text.length > 64 * 1024) return null;
  const unitMs = {
    w: 7 * 24 * 60 * 60 * 1000,
    week: 7 * 24 * 60 * 60 * 1000,
    weeks: 7 * 24 * 60 * 60 * 1000,
    d: 24 * 60 * 60 * 1000,
    day: 24 * 60 * 60 * 1000,
    days: 24 * 60 * 60 * 1000,
    h: 60 * 60 * 1000,
    hour: 60 * 60 * 1000,
    hours: 60 * 60 * 1000,
    m: 60 * 1000,
    minute: 60 * 1000,
    minutes: 60 * 1000,
    s: 1000,
    second: 1000,
    seconds: 1000
  };
  const durations = new Set();
  const clausePattern = /\b(retry|retrying|reset|resets|resetting|try again)\b[^\r\n]{0,32}?\b(?:in|after)\s+((?:\d{1,6}(?:\.\d{1,9})?\s*(?:weeks?|days?|hours?|minutes?|seconds?|[wdhms])\s*){1,6})/gi;
  for (const clause of text.matchAll(clausePattern)) {
    if (!allowTryAgain && clause[1].toLowerCase() === "try again") continue;
    let duration = 0;
    let matches = 0;
    for (const match of clause[2].matchAll(/(\d{1,6}(?:\.\d{1,9})?)\s*(weeks?|days?|hours?|minutes?|seconds?|[wdhms])/gi)) {
      const amount = Number(match[1]);
      const factor = unitMs[match[2].toLowerCase()];
      if (!Number.isFinite(amount) || !factor) continue;
      duration += Math.round(amount * factor);
      matches += 1;
      if (!Number.isSafeInteger(duration)) return null;
    }
    if (matches > 0 && duration > 0) durations.add(duration);
  }
  return durations.size === 1 ? now + Math.min([...durations][0], maxDelayMs) : null;
}

/**
 * Reduce a 429 response to bounded, non-secret evidence. Raw headers and body
 * are consumed only for parsing and never appear in the returned object.
 */
export function parseRateLimitEvidence({
  status,
  headers = null,
  bodyText = "",
  executorResetAtMs = null,
  now = Date.now(),
  maxDelayMs = MAX_RATE_LIMIT_COOLDOWN_MS,
  provider = null
} = {}) {
  if (Number(status) !== 429) return null;
  const clock = Number(now);
  const safeNow = Number.isFinite(clock) ? clock : Date.now();
  // The content-rejection sentence is Antigravity's own generic boilerplate;
  // a different Gemini-family provider can legitimately hit the same 429 for
  // a real quota exhaustion, so the carve-out must never fire outside
  // antigravity/agy, and it only vetoes the loose prose match, never a
  // structured quota code.
  const isAntigravityProvider = provider === "antigravity" || provider === "agy";
  const explicitQuota = hasStructuredQuotaExhaustion(bodyText) || (
  EXPLICIT_QUOTA_TEXT.test(String(bodyText || "")) &&
  !(isAntigravityProvider && isAntigravityContentRejection(bodyText)));

  let resetAtMs = boundedAbsoluteReset(executorResetAtMs, safeNow, maxDelayMs);
  let source = resetAtMs ? "executor" : null;
  if (!resetAtMs) {
    resetAtMs = retryAfterReset(headers?.get?.("retry-after"), safeNow, maxDelayMs);
    if (resetAtMs) source = "retry_after";
  }
  if (!resetAtMs) {
    const headerDeadlines = RESET_HEADERS.
    map((header) => {
      const value = headers?.get?.(header);
      return absoluteFromEpoch(value, safeNow, maxDelayMs) || durationHeaderReset(value, safeNow, maxDelayMs);
    }).
    filter(Number.isFinite).
    sort((left, right) => right - left);
    resetAtMs = headerDeadlines[0] || null;
    if (resetAtMs) source = "reset_header";
  }
  if (!resetAtMs && isString(bodyText) && bodyText.length <= 64 * 1024) {
    try {
      const body = JSON.parse(bodyText);
      resetAtMs = googleErrorInfoReset(body, safeNow, maxDelayMs) || findJsonReset(body, safeNow, maxDelayMs, provider);
      if (resetAtMs) source = "structured_body";
    } catch {/* non-JSON provider body */}
  }
  if (!resetAtMs && provider === "gemini") {
    resetAtMs = geminiPromptReset(bodyText, safeNow, maxDelayMs);
    if (resetAtMs) source = "quota_text";
  }
  let relativeCountdown = false;
  if (!resetAtMs) {
    const naiveZoneSuffix = NAIVE_RESET_TIMEZONES[provider] || "Z";
    resetAtMs = absoluteResetFromText(bodyText, safeNow, maxDelayMs, naiveZoneSuffix);
    if (!resetAtMs) {
      // "try again in N" is read for ordinary cooldowns only (upstream #3612):
      // on an exhausted quota that wording stays with the Cline-scoped parser.
      resetAtMs = durationResetFromText(bodyText, safeNow, maxDelayMs, { allowTryAgain: !explicitQuota });
      relativeCountdown = Boolean(resetAtMs) && RELATIVE_RESET_COUNTDOWN_RE.test(bodyText);
    }
    if (resetAtMs) source = "quota_text";
  }

  const dailyExhausted = provider === "gemini" && hasGeminiDailyQuotaViolation(bodyText);
  if (dailyExhausted) {
    const { min, max } = GEMINI_DAILY_QUOTA_PARK_MS;
    const parkUntil = safeNow + Math.min(min + Math.floor(Math.random() * (max - min)), maxDelayMs);
    if (!resetAtMs || resetAtMs < parkUntil) {
      resetAtMs = parkUntil;
      source = "structured_body";
      relativeCountdown = false;
    }
  }

  // An upstream reset stays authoritative; the flag only covers an open-ended one.
  const creditsExhausted = isAntigravityProvider && !resetAtMs && hasAntigravityCreditExhaustion(bodyText);

  return {
    state: explicitQuota || dailyExhausted || creditsExhausted ? "exhausted" : "cooldown",
    resetAtMs,
    source: source || "local_policy",
    ...(relativeCountdown ? { relativeCountdown: true } : null),
    ...(creditsExhausted ? { creditsExhausted: true } : null)
  };
}

/**
 * Parse upstream provider error response
 * @param {Response} response - Fetch response from provider
 * @param {object} [executor] - Optional executor with parseError() override for provider-specific parsing
 * @returns {Promise<{statusCode: number, message: string, resetsAtMs?: number}>}
 */
export async function readBoundedResponseText(response, {
  signal = null,
  maxBytes = 64 * 1024,
  timeoutMs = 2_000,
  throwOnTimeout = false
} = {}) {
  const timeoutFailure = () => {
    const error = new Error("Provider response body timed out");
    error.name = "TimeoutError";
    return error;
  };
  const abortFailure = () => signal?.reason instanceof Error && signal.reason.name === "AbortError" ?
  signal.reason :
  new DOMException("Request aborted", "AbortError");
  if (signal?.aborted) throw abortFailure();
  const reader = response?.body?.getReader?.();
  if (!reader) {
    const readCompatibilityBody = isFunction(response?.text) ?
    () => response.text() :
    isFunction(response?.json) ?
    async () => JSON.stringify(await response.json()) :
    null;
    if (!readCompatibilityBody) return "";
    let timeout = null;
    let onAbort = null;
    const timeoutPromise = new Promise((resolve) => {
      timeout = setTimeout(() => resolve({ timedOut: true }), timeoutMs);
    });
    const abortPromise = signal ?
    new Promise((_, reject) => {
      onAbort = () => reject(abortFailure());
      signal.addEventListener("abort", onAbort, { once: true });
      if (signal.aborted) onAbort();
    }) :
    new Promise(() => {});
    try {
      const result = await Promise.race([
      Promise.resolve().then(readCompatibilityBody).then((text) => ({ text })),
      timeoutPromise,
      abortPromise]
      );
      if (signal?.aborted) throw abortFailure();
      if (result?.timedOut) {
        if (throwOnTimeout) throw timeoutFailure();
        return "";
      }
      if (!isString(result?.text)) return "";
      return new TextEncoder().encode(result.text).byteLength <= maxBytes ? result.text : "";
    } finally {
      if (timeout) clearTimeout(timeout);
      if (onAbort) signal?.removeEventListener?.("abort", onAbort);
    }
  }
  const chunks = [];
  let total = 0;
  let timeout = null;
  let onAbort = null;
  const timeoutPromise = new Promise((resolve) => {
    timeout = setTimeout(() => resolve({ timedOut: true }), timeoutMs);
  });
  const abortPromise = signal ?
  new Promise((_, reject) => {
    onAbort = () => {
      reject(abortFailure());
      void reader.cancel("provider error body aborted").catch(() => {});
    };
    signal.addEventListener("abort", onAbort, { once: true });
    if (signal.aborted) onAbort();
  }) :
  new Promise(() => {});
  try {
    while (true) {
      const result = await Promise.race([reader.read(), timeoutPromise, abortPromise]);
      if (signal?.aborted) throw abortFailure();
      if (result?.timedOut) {
        void reader.cancel("provider error body timeout").catch(() => {});
        if (throwOnTimeout) throw timeoutFailure();
        return "";
      }
      if (result.done) break;
      const value = result.value instanceof Uint8Array ? result.value : new Uint8Array(result.value || []);
      total += value.byteLength;
      if (total > maxBytes) {
        void reader.cancel("provider error body exceeds limit").catch(() => {});
        return "";
      }
      chunks.push(value);
    }
    const joined = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {joined.set(chunk, offset);offset += chunk.byteLength;}
    return new TextDecoder().decode(joined);
  } finally {
    if (timeout) clearTimeout(timeout);
    if (onAbort) signal?.removeEventListener?.("abort", onAbort);
    try {reader.releaseLock();} catch {/* already released */}
  }
}

export async function parseUpstreamError(response, executor = null, options = {}) {
  let bodyText = "";
  try {
    bodyText = await readBoundedResponseText(response, options);
  } catch (error) {
    if (error?.name === "AbortError") throw error;
    bodyText = "";
  }

  // Let the executor-specific parser extract provider-specific fields (e.g. codex
  // resetsAtMs, kiro confirmed credit-exhaustion reset). parseError may be sync
  // (codex) or async (kiro, which may issue a follow-up quota lookup) — awaiting a
  // plain value is a no-op, so both shapes work. Credentials/proxyOptions are
  // threaded through options for parsers that need a follow-up lookup.
  let executorParsed = null;
  if (executor && isFunction(executor.parseError)) {
    try {
      const parsed = await executor.parseError(response, bodyText, options?.credentials ?? null, options?.proxyOptions ?? null);
      if (parsed && isObject(parsed)) {
        executorParsed = parsed;
      }
    } catch {/* fall through to default parsing */}
  }

  const effectiveStatus = executorParsed?.status || response.status;
  const rateLimitEvidence = parseRateLimitEvidence({
    status: effectiveStatus,
    headers: response.headers,
    bodyText,
    executorResetAtMs: executorParsed?.resetsAtMs,
    now: options?.now ?? Date.now(),
    provider: executor?.provider ?? options?.provider ?? null
  });
  // Computed from the raw body before the 429 message gets redacted below, so
  // callers can gate provider-specific behavior (e.g. Antigravity's strike
  // breaker) on the real reason code instead of the client-facing message.
  const antigravityQuotaSignal = (effectiveStatus === 429 || effectiveStatus === 409) && hasAntigravityQuotaSignal(bodyText);
  if (executorParsed) {
    const claudeOAuth = executor.provider === "claude" && !options.credentials?.apiKey && options.credentials?.accessToken;
    const sharedQuota = claudeOAuth && effectiveStatus === 429 && claudeUnifiedQuotaRejected(response.headers);
    if (sharedQuota) {
      rateLimitEvidence.state = "exhausted";
      rateLimitEvidence.scope = "connection";
      const quotaResetAt = claudeUnifiedResetAt(response.headers, options.now ?? Date.now(), MAX_RATE_LIMIT_COOLDOWN_MS);
      if (quotaResetAt && quotaResetAt > (rateLimitEvidence.resetAtMs ?? 0)) {
        rateLimitEvidence.resetAtMs = quotaResetAt;
        rateLimitEvidence.source = "reset_header";
        // The countdown marker describes the replaced deadline, not the response as a whole.
        delete rateLimitEvidence.relativeCountdown;
      }
    }

    let claudeErrorBody;
    if (claudeOAuth && (options.claudeRequestScoped || effectiveStatus === 529)) {
      try {
        const error = JSON.parse(bodyText)?.error;
        if (effectiveStatus !== 429 && isObject(error)) claudeErrorBody = { type: "error", error };
        // Keep the generic 429 redaction policy for arbitrary upstream text.
        if (effectiveStatus === 429 && isString(error?.message) && claudeFastCreditsRequired(error.message)) {
          claudeErrorBody = { type: "error", error: { type: "rate_limit_error", message: "Usage credits are required for fast mode" } };
        }
      } catch { /* Plain upstream error text uses the standard fallback. */ }
    }
    const parsedMessage = executorParsed.message || DEFAULT_ERROR_MESSAGES[effectiveStatus] || `Upstream error: ${effectiveStatus}`;
    // A 429 evidence object is the bounded authority, including an intentional
    // null reset. Falling back on null would resurrect a rejected raw executor
    // deadline and let downstream compatibility code turn it into a long lock.
    const normalizedResetAtMs = rateLimitEvidence ?
    rateLimitEvidence.resetAtMs :
    executorParsed.resetsAtMs;
    return {
      statusCode: effectiveStatus,
      // A raw 429 body can contain request/account material. The client gets a
      // stable wire-compatible message while the bounded evidence travels out
      // of band for fallback state.
      message: effectiveStatus === 429 ? DEFAULT_ERROR_MESSAGES[429] : sanitizeErrorMessage(parsedMessage),
      resetsAtMs: normalizedResetAtMs,
      // Only retain the executor-built, secret-free Codex billing envelope.
      errorBody: claudeErrorBody ?? (executor.provider === "codex" && codexBillingQuotaCode(executorParsed.errorBody) ? executorParsed.errorBody : effectiveStatus === 429 ? undefined : executorParsed.errorBody),
      rateLimitEvidence,
      antigravityQuotaSignal,
      noQuotaMetadata: executorParsed.noQuotaMetadata === true && !rateLimitEvidence?.resetAtMs && rateLimitEvidence?.state !== "exhausted" && !executorParsed.resetsAtMs && !antigravityQuotaSignal
    };
  }

  let message = "";
  let errorBody;
  try {
    const json = JSON.parse(bodyText);
    errorBody = json;
    // ClinePass wraps failures as {success:false, error}; surface the inner
    // message instead of the wrapper. Source: decolua/9router#2332 @ 005d970f49.
    const { error: envError } = unwrapClinepassEnvelope(json, executor?.getProvider?.() || executor?.provider);
    if (envError) {
      message = envError.message;
    } else {
      message = json.error?.message || json.message || json.error || bodyText;
    }
  } catch {
    message = bodyText;
  }

  const messageStr = isString(message) ? message : JSON.stringify(message);
  const finalMessage = messageStr || DEFAULT_ERROR_MESSAGES[response.status] || `Upstream error: ${response.status}`;

  return {
    statusCode: response.status,
    message: response.status === 429 ? DEFAULT_ERROR_MESSAGES[429] : sanitizeErrorMessage(finalMessage),
    resetsAtMs: rateLimitEvidence?.resetAtMs,
    errorBody: response.status === 429 ? undefined : errorBody,
    rateLimitEvidence,
    antigravityQuotaSignal
  };
}

const SENSITIVE_ERROR_BODY_KEY = /^(?:access[-_]?token|refresh[-_]?token|id[-_]?token|session[-_]?token|ctoken|token|x[-_]?api[-_]?key|api[-_]?key|key|auth|authorization|authorization[-_]?code|oauth[-_]?code|code[-_]?verifier|oauth[-_]?state|proxy[-_]?authorization|cookie|set[-_]?cookie|secret|client[-_]?secret|password|private[-_]?key|signature|sig)$/i;

function collectCredentialSecrets(value, key = "", inheritedSensitive = false, secrets = [], seen = new WeakSet()) {
  const sensitive = inheritedSensitive || SENSITIVE_ERROR_BODY_KEY.test(key);
  if (isString(value)) {
    if (sensitive && value) secrets.push(value);
    return secrets;
  }
  if (!value || !isObject(value) || seen.has(value)) return secrets;
  seen.add(value);
  for (const [nestedKey, nestedValue] of Object.entries(value)) {
    collectCredentialSecrets(nestedValue, nestedKey, sensitive, secrets, seen);
  }
  return secrets;
}

/** Sanitize public JSON error metadata without changing caller-owned objects. */
export function sanitizeStructuredErrorBody(value, secrets = []) {
  if (isString(value)) return sanitizeErrorMessageWithSecrets(value, secrets);
  if (Array.isArray(value)) return value.map((nested) => sanitizeStructuredErrorBody(nested, secrets));
  if (!value || !isObject(value)) return value;

  return Object.fromEntries(Object.entries(value).map(([key, nested]) => [
  key,
  SENSITIVE_ERROR_BODY_KEY.test(key) ? "[redacted]" : sanitizeStructuredErrorBody(nested, secrets)]
  ));
}

/**
 * Only some upstreams mislabel an explicit missing-model ModelError as 401.
 * Keep its narrow client-facing 404 normalization separate from terminal
 * fallback classification; every other valid upstream status is preserved.
 */
function isMissingModelError(errorText) {
  let error = errorText;
  if (isString(errorText)) {
    try {
      error = JSON.parse(errorText);
    } catch {
      return false;
    }
  }

  return isObject(error) && error.type === "ModelError" &&
    isString(error.message) && /model\s+(?:not\s+found|does\s+not\s+exist)/i.test(error.message);
}

/**
 * Return status clients should act on. An upstream 401 with an explicit
 * missing-model ModelError is actionable as 404; all other real 4xx/5xx
 * statuses remain unchanged. Non-integer or out-of-range statuses fall back
 * to 503.
 *
 * HTTP 524 is the one exception: only the client-facing projection is normalized to
 * 502 — the internal status stays 524, so account-fallback classification and
 * the persisted lock keep the original evidence.
 *
 * @param {number|string|null|undefined} status - upstream status
 * @param {string|object|null|undefined} errorText - upstream error text or body
 * @returns {number} client-facing status
 */
export function getClientStatusFromError(status, errorText = null) {
  const numericStatus = Number(status);
  if (numericStatus === 401 && isMissingModelError(errorText)) return 404;
  if (numericStatus === 524) return HTTP_STATUS.BAD_GATEWAY;
  return Number.isInteger(numericStatus) && numericStatus >= 400 && numericStatus <= 599 ?
    numericStatus : HTTP_STATUS.SERVICE_UNAVAILABLE;
}

/**
 * Message of an error envelope (`error`, `errors[]`, `response.error`) that an
 * upstream sent with HTTP 2xx, or null (upstream 9router #5864).
 */
export function errorEnvelopeMessage(payload) {
  const error = payload?.error || payload?.errors?.[0] || payload?.response?.error;
  if (!error) return null;
  const message = isString(error) ? error : error.message || error.detail || error.code || error.type;
  return isString(message) && message ? message : "Upstream returned an error payload";
}

/**
 * Create error result for chatCore handler.
 * @param {number} statusCode - HTTP status retained for internal fallback state
 * @param {string} message - Error message
 * @param {number} [resetsAtMs] - Optional precise cooldown expiry (ms epoch) for provider-specific quota errors
 * @param {object} [errorBody] - Structured upstream error response
 * @param {object} [rateLimitEvidence] - Normalized quota evidence
 * @param {object} [credentialSource] - Selected credentials whose values must never be echoed
 * @param {number} [clientStatus] - Optional client-facing status
 * @param {string} [clientFormat] - Client format for the sanitized error envelope
 * @returns {{ success: false, status: number, error: string, response: Response, resetsAtMs?: number }}
 */
export function createErrorResult(statusCode, message, resetsAtMs, errorBody, rateLimitEvidence = null, credentialSource = null, clientStatus = statusCode, clientFormat = FORMATS.OPENAI) {
  // Preserve provider error type/code/details while rebuilding every nested
  // value. Both sensitive field names and the selected connection's opaque
  // credential values are redacted without mutating the caller-owned object.
  const credentialSecrets = collectCredentialSecrets(credentialSource);
  const safeMessage = sanitizeErrorMessageWithSecrets(message, credentialSecrets);
  const safeBody = errorBody ? sanitizeStructuredErrorBody(errorBody, credentialSecrets) : null;
  // Surface the resolved cooldown to the client too (RFC 7231 Retry-After),
  // mirroring unavailableResponse's combo-exhaustion header. Without it an
  // OpenAI-compatible caller sees a bare error and falls back to its own short
  // generic backoff, hammering a provider that already told us how long to wait.
  const retryAfterSec = Number.isFinite(resetsAtMs) ?
  Math.max(Math.ceil((resetsAtMs - Date.now()) / 1000), 1) :
  null;
  const details = isObject(safeBody?.error) ? safeBody.error : safeBody;
  const defaults = buildErrorBody(clientStatus, safeMessage).error;
  const rendered = {
    message: isString(details?.message) ? details.message : safeMessage,
    type: isString(details?.type) ? details.type : defaults.type,
    code: isString(details?.code) ? details.code : defaults.code
  };
  const body = clientFormat === FORMATS.CLAUDE ? {
    type: "error",
    error: {
      type: clientStatus === 401 ? CLAUDE_ERROR_TYPES[clientStatus] :
        (isString(details?.type) ? details.type : CLAUDE_ERROR_TYPES[clientStatus] ?? rendered.type),
      message: rendered.message
    }
  } : { ...(isObject(safeBody?.error) ? safeBody : null), error: { ...(isObject(safeBody?.error) ? details : null), ...rendered } };
  return {
    success: false, status: statusCode, error: safeMessage, resetsAtMs,
    ...(rateLimitEvidence ? { rateLimitEvidence } : null),
    ...(safeBody ? { errorBody: safeBody } : null),
    response: new Response(JSON.stringify(body), {
      status: clientStatus,
      headers: {
        "Content-Type": "application/json", "Access-Control-Allow-Origin": "*",
        ...(retryAfterSec !== null ? { "Retry-After": String(retryAfterSec) } : null)
      }
    })
  };
}

/**
 * Create unavailable response when all accounts are rate limited
 * @param {number} statusCode - Original error status code
 * @param {string} message - Error message (without retry info)
 * @param {string} retryAfter - ISO timestamp when earliest account becomes available
 * @param {string} retryAfterHuman - Human-readable retry info e.g. "reset after 30s"
 * @returns {Response}
 */
export function unavailableResponse(statusCode, message, retryAfter, retryAfterHuman) {
  const retryAfterMs = new Date(retryAfter).getTime();
  const hasRetryDeadline = Number.isFinite(retryAfterMs) && retryAfterMs > Date.now();
  const retryAfterSec = hasRetryDeadline ?
  Math.max(Math.ceil((retryAfterMs - Date.now()) / 1000), 1) :
  null;
  // Sanitize at this shared builder too (OmniRoute #6886) — unavailableResponse
  // bypasses buildErrorBody. The human retry suffix is appended after
  // sanitizing the base message so it survives verbatim.
  const msg = `${sanitizeErrorMessage(message)}${retryAfterHuman ? ` (${retryAfterHuman})` : ""}`;
  const error = { message: msg };
  // #6523: for 429 rate-limit responses, surface the OpenAI-shaped type/code
  // and an ISO `retry_after` timestamp so SDKs can back off deterministically.
  // Kept alongside the `Retry-After` seconds header (RFC 7231) — some clients
  // read one, some the other. Only emitted for 429; other statuses keep the
  // legacy minimal envelope to avoid changing existing call-site contracts.
  if (statusCode === 429) {
    error.type = "rate_limit_error";
    error.code = "rate_limit_exceeded";
    if (hasRetryDeadline) {
      error.retry_after = new Date(retryAfterMs).toISOString();
    }
  }
  const headers = { "Content-Type": "application/json" };
  if (retryAfterSec !== null) headers["Retry-After"] = String(retryAfterSec);
  return new Response(
    JSON.stringify({ error }),
    {
      status: statusCode,
      headers
    }
  );
}

/**
 * Format provider error with context
 * @param {Error} error - Original error
 * @param {string} provider - Provider name
 * @param {string} model - Model name
 * @param {number|string} statusCode - HTTP status code or error code
 * @returns {string} Formatted error message
 */
export function formatProviderError(error, provider, model, statusCode) {
  const code = statusCode || error.code || "FETCH_FAILED";
  const message = sanitizeErrorMessage(error.message || "Unknown error");
  // Expose low-level cause (e.g. UND_ERR_SOCKET, ECONNRESET, ETIMEDOUT) for diagnosing fetch failures
  const causeCode = error.cause?.code;
  const causeMsg = error.cause?.message ? sanitizeErrorMessage(error.cause.message) : null;
  const safeCauseCode = isString(causeCode) && /^[A-Z0-9_]{1,64}$/.test(causeCode) ? causeCode : null;
  const causeStr = safeCauseCode || causeMsg ? ` (cause: ${[safeCauseCode, causeMsg].filter(Boolean).join(": ")})` : "";
  return `[${code}]: ${message}${causeStr}`;
}

/**
 * Describe a provider failure for persistent operator diagnostics without
 * serializing attached request/header payloads. Output is one line and bounded
 * to the provider connection `lastError` budget.
 * @param {unknown} error
 * @returns {string}
 */
export function describeProviderError(error) {
  const clamp = (value, limit = ACCOUNT_ERROR_MESSAGE_MAX_CHARS) => sanitizeErrorMessage(value).replace(/\s+/g, " ").trim().slice(0, limit).trimEnd() || "Provider error";
  if (isString(error)) return clamp(error);
  if (!error || !isObject(error)) return "Provider error";

  const rawCode = isString(error.code) ? error.code : error.cause?.code;
  const code = isString(rawCode) && /^[A-Z0-9_]{1,64}$/.test(rawCode) ? rawCode : null;
  const candidates = [
    error.error?.message,
    error.message,
    isString(error.error) ? error.error : null,
    error.detail,
    error.reason
  ];
  const rawMessage = candidates.find((value) => isString(value) && value.trim());
  if (rawMessage) {
    const message = clamp(rawMessage);
    if (!code || message.includes(code)) return message;
    const suffix = ` (${code})`;
    return `${clamp(rawMessage, ACCOUNT_ERROR_MESSAGE_MAX_CHARS - suffix.length)}${suffix}`;
  }
  return code ? `Provider error (${code})` : "Provider error";
}

// Source extensions whose absolute paths are masked (upstream OmniRoute #6886
// looksLikeAbsolutePath). Whitespace-tokenized instead of one regex so a safe
// URL like `https://cdn/app.js` (token has a scheme, not an absolute-path head)
// survives unchanged and CodeQL js/polynomial-redos stays clean.
const SOURCE_EXT = ["ts", "tsx", "js", "jsx", "mjs", "cjs"];

function looksLikeAbsolutePath(tok) {
  if (tok.length < 4 || tok.length > 2048) return false;
  const isPosix = tok.charCodeAt(0) === 0x2f; // '/'
  const isWindows = tok.length > 2 && tok.charCodeAt(1) === 0x3a && /[A-Za-z]/.test(tok[0]);
  // Windows UNC (`\\\\server\\share\\file.ts`) — a network-share source path.
  const isUnc = tok.charCodeAt(0) === 0x5c && tok.charCodeAt(1) === 0x5c;
  if (!isPosix && !isWindows && !isUnc) return false;
  const dot = tok.lastIndexOf(".");
  if (dot <= 0 || dot === tok.length - 1) return false;
  // Strip a parenthesized line/col suffix (`app.ts(10,5)`) before the colon
  // form so the extension check sees `ts`, not `ts(10,5` (Codex P2).
  const ext = tok.slice(dot + 1).replace(/\(.*$/, "").split(":", 1)[0].toLowerCase();
  return SOURCE_EXT.includes(ext);
}

function maskSourcePaths(line) {
  // Split on captured separators to preserve original whitespace. Stack frames
  // wrap paths in `("...")` and JSON/key-value bodies wrap them in
  // `"key":"value"` — strip those wrappers for the detection test, then
  // replace the WHOLE token so no path fragment survives adjacent to
  // punctuation (Codex P2: `{"path":"/opt/app.ts"}` must still mask).
  const parts = line.split(/(\s+)/);
  for (let i = 0; i < parts.length; i++) {
    // Unwrap iteratively: nested bodies wrap a path in several layers, e.g.
    // `{"error":{"message":"/opt/x.ts"}}` (Codex P2). Each pass strips one
    // wrapper (quotes/braces/punct, then a `"key":"` or `key=` prefix) until
    // nothing changes, so a path at any JSON depth is detected.
    let core = parts[i];
    for (;;) {
      const next = core.
      replace(/^[("'{]+|[)"',.;:}]+$/g, "").
      replace(/^[A-Za-z0-9_-]+":"/, "").
      replace(/^[A-Za-z0-9_-]+=/, "");
      if (next === core) break;
      core = next;
    }
    if (core && looksLikeAbsolutePath(core)) parts[i] = "<path>";
  }
  return parts.join("");
}

// Quoted absolute paths under directories with spaces are broken by the
// whitespace walker above — mask them with a single pass (Codex P2).
function maskQuotedPaths(line) {
  return line.replace(/["'`]((?:[A-Za-z]:[\\/]|\\\\|\/)[^"'`\r\n]*\.(?:ts|tsx|js|jsx|mjs|cjs)(?:[:(][^"'`]*)?)["'`]/gi, '"<path>"');
}

/**
 * Keep provider- and API-facing error messages useful without leaking stack
 * traces, credentials, or local absolute paths.
 *
 * Contract (OmniRoute #6886 "Rule 12" port):
 * - Stack tail: only the FIRST line survives (stack frames live on later lines).
 * - Absolute source paths: POSIX (`/home/u/x.ts`, `/opt/app/src/db.js:88:12`, …)
 *   and Windows (`C:\\Users\\u\\app.ts`, `D:/proj/a.mjs:10`) whitespace-delimited
 *   tokens whose final extension is a source extension (ts/tsx/js/jsx/mjs/cjs)
 *   become `<path>`. Separately, the legacy rule masks anything under
 *   `/Users|/home|/var|/tmp` (and `file://` URLs) as `[path]`. URLs with a
 *   scheme (`https://cdn/app.js`) are NOT source-path-masked.
 * - Secrets: URL userinfo, Bearer tokens, JSON credential fields, `key: value`
 *   pairs, and query-param credentials become `[redacted]`.
 *   Quoted JSON credentials are also redacted when an upstream truncates the
 *   value before its closing quote, independently of the local output cap.
 * - Encoded JSON diagnostics with escaped quotes, slashes, or Unicode use a
 *   fixed fallback; decoding arbitrary nesting is not a safe diagnostic contract.
 * - Other safe messages (no stack/path/secret) pass through UNCHANGED.
 * - Output is capped at 4096 chars (pathological-input guard).
 * @param {string} message
 * @returns {string}
 */
export function sanitizeErrorMessage(message) {
  // Cap BEFORE tokenization (upstream MAX_ERROR_LEN) so a pathological
  // multi-MB single-line message cannot stall the whitespace-token walker.
  // When the cap actually cut the message, a credential tail can lose the
  // closing delimiter its redactor needs (`"...@`, `"..."`) — redact such an
  // incomplete tail too, but ONLY in the truncated form so a safe terminal
  // URL (`https://api.example.com`) or ordinary text is untouched otherwise
  // (Codex P1 on OmniRoute #6886).
  const full = String(message || "Upstream provider error");
  // The incomplete-tail rules below apply only when the 4096 cap cut the
  // FIRST line itself (a long single-line credential). If the excess length
  // lives in later stack lines, the first line ended normally and its
  // delimiters are intact — tail redaction would be a false positive.
  const raw = full.slice(0, 4096);
  // Encoded JSON can hide credential keys or terminate a regex match inside a
  // secret. Fail closed on the bounded diagnostic instead of recursively decoding.
  if (/\\(?:"|\/|u[0-9a-fA-F]{4})/.test(raw)) return "Upstream provider error";
  const firstLineCut = full.length > 4096 && !raw.includes("\n") && !raw.includes("\r");
  const firstLine = raw.split(/\r?\n/)[0].trim();
  let out = maskQuotedPaths(maskSourcePaths(firstLine)).
  replace(/\b(https?|socks5h?):\/\/[^@\s/]+@/gi, "$1://[redacted]@")
  // Complete non-HTTP credential URLs (db/redis/…): `scheme://[user:]<token>@host`.
  .replace(/\b([a-z][a-z0-9+.\-]{1,15}):\/\/(?:[^@\s/:]+:)?[^@\s/]+@/gi, "$1://[redacted]@").
  replace(/\bBearer\s+\S+/gi, "Bearer [redacted]").
  // Raw credential shapes that carry no `key=` label to key off — the token IS
  // the whole match, so only the shape identifies it (OmniRoute #12620,
  // GHSA-qv45-56jc-4wmj). The JWT alternative allows a clipped third segment
  // so a JWT truncated by the 4096-char cap is still recognized. Quantifiers
  // stay upper-bounded: this runs over untrusted upstream error bodies.
  replace(/\b(?:sk[-_][A-Za-z0-9_-]{8,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|glpat-[A-Za-z0-9_-]{12,}|ya29\.[A-Za-z0-9._-]{12,}|AIza[A-Za-z0-9_-]{20,}|eyJ[A-Za-z0-9_-]{8,400}\.[A-Za-z0-9_-]{8,800}\.[A-Za-z0-9_-]{1,800})\b/gi, "[redacted]").
  replace(
    /("(?:access[-_]?token|refresh[-_]?token|id[-_]?token|session[-_]?token|ctoken|token|x[-_]?api[-_]?key|api[-_]?key|key|auth|authorization|authorization[-_]?code|oauth[-_]?code|code[-_]?verifier|oauth[-_]?state|proxy[-_]?authorization|cookie|set[-_]?cookie|secret|client[-_]?secret|password|private[-_]?key|signature|sig)"\s*:\s*")[^"]*(?:"|$)/gi,
    '$1[redacted]"'
  ).
  replace(/([A-Za-z0-9_-]*(?:auth(?:orization)?|cookie|token|key|secret|signature|password|credential)[A-Za-z0-9_-]*\s*:\s*)[^\r\n]+/gi, "$1[redacted]").
  replace(
    /((?:[?&;#]\s*|^)(?:access[-_]?token|refresh[-_]?token|id[-_]?token|session[-_]?token|ctoken|token|x[-_]?api[-_]?key|api[-_]?key|key|auth|authorization|authorization[-_]?code|oauth[-_]?code|code|code[-_]?verifier|state|oauth[-_]?state|cookie|secret|client[-_]?secret|password|private[-_]?key|signature|sig)=)[^&;\s]+/gi,
    "$1[redacted]"
  )
  // Inline key=value assignments (e.g. `provider rejected api_key=SECRET` or
  // `password = SECRET`) using the same explicit credential-key list as the
  // JSON/query redactors so non-secret words containing `key` stay readable.
  .replace(
    /\b(access[-_]?token|refresh[-_]?token|id[-_]?token|session[-_]?token|ctoken|token|x[-_]?api[-_]?key|api[-_]?key|key|auth|authorization|authorization[-_]?code|oauth[-_]?code|code[-_]?verifier|oauth[-_]?state|proxy[-_]?authorization|cookie|set[-_]?cookie|secret|client[-_]?secret|password|private[-_]?key|signature|sig)\b(\s*=\s*)[^\s&;]+/gi,
    "$1$2[redacted]"
  ).
  replace(/file:\/\/\S+/g, "[path]").
  replace(/\/(?:Users|home|var|tmp)\/\S+/g, "[path]");
  if (firstLineCut) {
    // A capped URL may lose its userinfo delimiter; a numeric port is not
    // a password. JSON credential tails are handled above even without a cap.
    out = out.
    replace(/\b([a-z][a-z0-9+.\-]{1,15}):\/\/[^@\s/:]+:(?![0-9]+$)[^@\s/]+$/i, "$1://[redacted]@");
    // Token-only URL userinfo cut at the cap (`scheme://TOKEN`, no `:`/`@` in
    // the kept text). Capped text alone cannot tell a truncated credential from
    // a safe dotless host (`https://localhost…`), so redact only when the
    // OMITTED original suffix proves the cap removed the userinfo delimiter:
    // an `@` after offset 4096 before any `/`, `?`, `#`, or whitespace.
    if (firstLineCut && /^[^\s/?#@]*@/.test(full.slice(4096))) {
      out = out.replace(/\b([a-z][a-z0-9+.\-]{1,15}):\/\/[^@\s/]+$/i, "$1://[redacted]@");
    }
    // Standalone credential prefixes (ghp_, sk[-_], AIza, eyJ…) cut at the cap:
    // if the omitted suffix continues the same token, the last word in the
    // capped text is a partial secret and must be redacted.
    if (firstLineCut && /^[A-Za-z0-9._-]/.test(full.slice(4096))) {
      out = out.replace(/\b(?:sk[-_]|gh[pousr]_|github_pat_|glpat-|ya29\.|AIza|eyJ)\S*$/i, "[redacted]");
    }
  }
  if (out.length > 4096 && out.endsWith("[redacted]")) {
    return `${out.slice(0, 4096 - "[redacted]".length)}[redacted]`;
  }
  return out.slice(0, 4096) || "Upstream provider error";
}

/** Selected credential values that must never appear in public or persisted error text. */
export function credentialErrorSecrets(credentials) {
  return [credentials?.apiKey, credentials?.accessToken, credentials?.refreshToken, credentials?.idToken, credentials?.providerSpecificData?.sessionToken];
}

/** Redact known credential values before applying generic error sanitization. */
export function sanitizeErrorMessageWithSecrets(message, secrets = []) {
  let out = String(message || "Upstream provider error");
  for (const secret of secrets) {
    if (isString(secret) && secret) out = out.split(secret).join("[redacted]");
  }
  return sanitizeErrorMessage(out);
}

// Names fetch raises for AbortSignal.timeout() and other aborts.
const UPSTREAM_TIMEOUT_NAMES = new Set(["TimeoutError", "AbortError"]);
const UPSTREAM_TIMEOUT_CODES = new Set([
  "ETIMEDOUT", "UND_ERR_CONNECT_TIMEOUT", "UND_ERR_HEADERS_TIMEOUT", "UND_ERR_BODY_TIMEOUT"]);
// The peer could not be reached at all (DNS, TCP, TLS).
const UPSTREAM_UNREACHABLE_CODES = new Set([
  "ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED", "ECONNRESET", "EHOSTUNREACH", "ENETUNREACH", "EPIPE",
  "UND_ERR_SOCKET", "CERT_HAS_EXPIRED", "UNABLE_TO_VERIFY_LEAF_SIGNATURE", "DEPTH_ZERO_SELF_SIGNED_CERT"]);

/**
 * Classify a thrown fetch failure against an upstream provider, so a dead or
 * slow upstream answers 502/504 instead of a blanket 500 (decolua/9router#4843).
 * @param {unknown} error - the value thrown by fetch
 * @returns {{status: number, code: string, message: string}}
 */
export function classifyUpstreamError(error) {
  const name = error?.name || "";
  // DOMException carries a numeric legacy `code`; only string codes identify a socket failure.
  const code = [error?.code, error?.cause?.code].find((value) => isString(value)) || "";
  if (UPSTREAM_TIMEOUT_NAMES.has(name) || UPSTREAM_TIMEOUT_CODES.has(code)) {
    return { status: 504, code: "UPSTREAM_TIMEOUT", message: `Upstream provider timed out (${code || name})` };
  }
  if (UPSTREAM_UNREACHABLE_CODES.has(code)) {
    return { status: 502, code: "UPSTREAM_UNREACHABLE", message: `Upstream provider unreachable (${code})` };
  }
  return {
    status: 500,
    code: "UPSTREAM_FETCH_FAILED",
    message: sanitizeErrorMessage(error?.message || "Failed to reach upstream provider")
  };
}
