// Pure helpers shared by the createSSEStream stages (passthrough.js,
// translate.js) and by stream.js itself. Nothing here keeps per-request state.

import { parseSseFrame, formatClaudeSseError } from "../sseFrames.js";
import { FORMATS } from "../../translator/formats.js";
import { isObject, isString } from "../../../src/shared/utils/typeChecks.js";
import { claudeResponsesError, sanitizeErrorMessageWithSecrets, sanitizeStructuredErrorBody } from "../error.js";

// sharedEncoder is stateless — safe to share across streams
export const sharedEncoder = new TextEncoder();

/**
 * Stream modes
 */
export const STREAM_MODE = {
  TRANSLATE: "translate", // Full translation between formats
  PASSTHROUGH: "passthrough" // No translation, normalize output, extract usage
};

// This transform forwards line by line (it also carries NDJSON), so it reads
// each line's fields with the shared parser instead of waiting for whole frames.
/** Trimmed value of a line's `data:` field, or null for any other line. */
export function sseLineData(line) {
  const { hasData, data } = parseSseFrame(line);
  // A bare `data` line (no colon) is forwarded untouched.
  return hasData && line !== "data" ? data.trim() : null;
}

/** A `data:` line holding only the start of a JSON value split over several data lines. */
export function startsSplitData(line) {
  const value = sseLineData(line);
  if (!value?.startsWith("{") && !value?.startsWith("[")) return false;
  try {JSON.parse(value);return false;} catch {return true;}
}

function normalizeStreamError(error, secrets = []) {
  // Public fields only: redact the selected credential values before they reach the client.
  const safe = (value) => sanitizeErrorMessageWithSecrets(String(value), secrets);
  if (!error || !isObject(error)) {
    return { message: safe(error || "Upstream stream error"), type: "server_error", code: "stream_error" };
  }
  return {
    message: safe(error.message || "Upstream stream error"),
    type: safe(error.type || "server_error"),
    code: safe(error.code || "stream_error")
  };
}

/**
 * Redact the selected credential values from a PUBLIC error envelope in place.
 *
 * Recognized failure envelopes (`error`, nested `response.failed`, string
 * errors) are sanitized and re-serialized before they leave the stream.
 * Ordinary non-error frames are left alone. `streamErrorPayload` is a separate
 * copy produced by `extractStreamErrorPayload`, so the internal upstreamError
 * stays raw.
 */
export function sanitizePublicErrorEnvelope(parsed, secrets = []) {
  // isObject(null) is true here, so a bare `data: null` frame would pass and then throw
  // on the property read below.
  if (!isObject(parsed) || parsed === null) return false;
  if (parsed.type !== "response.failed" && parsed.error == null && parsed.type !== "error") {
    // Gemini nested errors reach translators as public text: redact in place (#1342).
    const holder = parsed.promptFeedback?.error ? parsed.promptFeedback :
    parsed.response?.promptFeedback?.error ? parsed.response.promptFeedback :
    parsed.response?.error ? parsed.response : null;
    if (!holder || (!isObject(holder.error) && !isString(holder.error))) return false;
    holder.error = sanitizeStructuredErrorBody(holder.error, secrets);
    return true;
  }
  const error = parsed.type === "response.failed" ? parsed.response?.error :
  parsed.error ?? (parsed.type === "error" ? parsed : null);
  if (error === null || (!isObject(error) && !isString(error))) return false;
  // Error extensions and string errors are public diagnostics too. Reuse the
  // JSON error boundary so nested secrets are redacted while safe metadata and
  // non-error content frames retain their existing shape.
  const safe = sanitizeStructuredErrorBody(isString(error) ? { message: error } : error, secrets);
  if (parsed.type === "response.failed") parsed.response.error = safe;
  else if (parsed.error != null) parsed.error = safe;
  else Object.assign(parsed, safe);
  return true;
}

/** Forward executor-side validation failures in the client's SSE format (#2681). */
export function formatTranslatedStreamError(error, sourceFormat, secrets = [], targetFormat = null) {
  const normalized = normalizeStreamError(error, secrets);
  if (sourceFormat === FORMATS.OPENAI_RESPONSES) {
    const now = Math.floor(Date.now() / 1000);
    const failed = {
      type: "response.failed",
      response: {
        id: `resp_error_${Date.now()}`,
        object: "response",
        created_at: now,
        status: "failed",
        background: false,
        error: normalized,
        output: []
      },
      sequence_number: 0
    };
    return `event: response.failed\ndata: ${JSON.stringify(failed)}\n\ndata: [DONE]\n\n`;
  }
  if (sourceFormat === FORMATS.CLAUDE) {
    // Classify from the original error type/code before normalizeStreamError
    // fills default code:"stream_error", which would otherwise shadow error.type.
    const claudeError = targetFormat === FORMATS.OPENAI_RESPONSES
      ? claudeResponsesError(
          isObject(error) ? { ...error, message: normalized.message } : normalized.message,
          secrets,
        ).error
      : normalized;
    // Claude streams end on the error event; `[DONE]` is an OpenAI sentinel with no
    // place in the Anthropic protocol (same framing as streamHelpers.buildStreamErrorBytes).
    return formatClaudeSseError(claudeError);
  }
  return `data: ${JSON.stringify({ error: normalized })}\n\ndata: [DONE]\n\n`;
}

/** An OpenAI chunk that carries only the usage trailer. */
export const isUsageOnlyChunk = (chunk) => Array.isArray(chunk?.choices) && chunk.choices.length === 0 && Boolean(chunk.usage);
