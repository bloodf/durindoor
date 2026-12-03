/** Inbound HTTP guards own client error envelopes and response construction.
 * They perform no routing, body reads or outbound payload mutation. */
import { isNumber, isObject, isString, runtimeTypeName } from "../../../src/shared/utils/typeChecks.js";

// ---------------------------------------------------------------------------
// Inbound HTTP-layer validators (OmniRoute O-A port).
//
// These run at the route boundary, BEFORE model/provider resolution, so a
// schema-invalid request fails fast with a clear OpenAI-shaped 4xx instead of
// surfacing as a misleading `model_not_found` 404 from downstream lookup. They
// are intentionally separate from `validateOutboundPayload` above (which guards
// the translated body right before the upstream dispatch). Keep both: outbound
// catches translator bugs; these catch client bugs.
//
// Source pins (TS → JS hand-translation):
//   diegosouzapw/OmniRoute#6515 (messages array guard, #6402)
//   diegosouzapw/OmniRoute#6433 (non-string model, #6407)
//   diegosouzapw/OmniRoute#6437 (scalar params, #6412 / #6424)
//   diegosouzapw/OmniRoute#6513 + #6434 (Content-Type 415, #6414)
// ---------------------------------------------------------------------------

// `Response.json` sets its own Content-Type; passing an explicit header would
// risk a duplicate/combined value on some runtimes, so the error builders below
// deliberately omit it.

/**
 * Build an OpenAI-compatible error envelope.
 * @param {string} message - human-readable message (field-prefixed).
 * @param {string} type - OpenAI error type, e.g. `invalid_request_error`.
 * @param {string} [code] - machine-readable code.
 * @returns {{error: {message: string, type: string, code?: string}}}
 */
function errorEnvelope(message, type, code) {
  const error = { message, type };
  if (code) error.code = code;
  return { error };
}

/**
 * Validate the `messages` / Responses-API `input` discriminator of a chat body.
 *
 * Mirrors OmniRoute `handleChat` early guard (#6402): a present-but-non-array
 * `messages`, an empty array, or a fully-absent `messages` (when `input` is also
 * absent) must be rejected with a 400 before any routing. Responses-API
 * requests that carry `input` (no `messages`) pass through untouched.
 *
 * @param {unknown} body - parsed JSON request body (may be any value).
 * @returns {Response | null} a 400 `Response` on failure, or `null` to proceed.
 */
export function validateMessagesField(body) {
  const b = body && isObject(body) ? body : {};
  const hasMessages = Object.prototype.hasOwnProperty.call(b, "messages");
  const hasInput = Object.prototype.hasOwnProperty.call(b, "input");

  if (hasMessages && !Array.isArray(b.messages)) {
    return Response.json(
      errorEnvelope("messages: Expected array", "invalid_request_error"),
      { status: 400 }
    );
  }
  if (Array.isArray(b.messages) && b.messages.length === 0) {
    return Response.json(
      errorEnvelope("messages: at least one message is required", "invalid_request_error"),
      { status: 400 }
    );
  }
  if (!hasMessages && !hasInput) {
    return Response.json(
      errorEnvelope("messages: Expected array, received undefined", "invalid_request_error"),
      { status: 400 }
    );
  }
  return null;
}

/**
 * Validate the `model` field type.
 *
 * A non-string `model` (number/boolean/array/object) crashes downstream
 * `.toLowerCase()` / `.split()` lookups and escapes the error sanitizer as a
 * 500 with an empty body (#6407). `null` / `undefined` are left for the
 * existing `Missing model` guard to report; anything else that is not a string
 * is a client type error and is rejected here with a 400.
 *
 * @param {unknown} body - parsed JSON request body.
 * @returns {Response | null} a 400 `Response` on failure, or `null` to proceed.
 */
export function validateModelField(body) {
  const b = body && isObject(body) ? body : {};
  const raw = b.model;
  if (raw === undefined || raw === null || isString(raw)) return null;
  const received = Array.isArray(raw) ? "array" : runtimeTypeName(raw);
  return Response.json(
    errorEnvelope(`model: Expected string, received ${received}`, "invalid_request_error"),
    { status: 400 }
  );
}

/**
 * Validate widely-supported OpenAI scalar chat params.
 *
 * Runs BEFORE provider/model resolution so a malformed param (e.g.
 * `temperature: "foo"`) on an unknown model returns a 400 naming the field
 * rather than a 404 `model_not_found` (#6412). Kept narrow to the OpenAI-spec
 * params that every upstream accepts so provider-specific fields are never
 * rejected here: `temperature` (number, 0..2), `top_p` (number, 0..1),
 * `max_tokens` (integer ≥ 1), `n` (integer ≥ 1). Omitted params pass.
 *
 * @param {unknown} body - parsed JSON request body.
 * @returns {Response | null} a 400 `Response` on failure, or `null` to proceed.
 */
export function validateChatScalarParams(body) {
  const b = body && isObject(body) ? body : {};
  const bad = (name, msg) =>
  Response.json(errorEnvelope(`${name}: ${msg}`, "invalid_request_error"), {
    status: 400
  });

  if (b.temperature !== undefined) {
    if (!isNumber(b.temperature) || Number.isNaN(b.temperature)) {
      return bad("temperature", "must be a number");
    }
    if (b.temperature < 0 || b.temperature > 2) {
      return bad("temperature", "must be between 0 and 2");
    }
  }
  if (b.top_p !== undefined) {
    if (!isNumber(b.top_p) || Number.isNaN(b.top_p)) {
      return bad("top_p", "must be a number");
    }
    if (b.top_p < 0 || b.top_p > 1) {
      return bad("top_p", "must be between 0 and 1");
    }
  }
  if (b.max_tokens !== undefined) {
    if (
    !isNumber(b.max_tokens) ||
    !Number.isInteger(b.max_tokens) ||
    b.max_tokens < 1)
    {
      return bad("max_tokens", "must be a positive integer");
    }
  }
  if (b.n !== undefined) {
    if (!isNumber(b.n) || !Number.isInteger(b.n) || b.n < 1) {
      return bad("n", "must be a positive integer");
    }
  }
  return null;
}

/**
 * Content-Type guard for JSON POST/PUT/PATCH routes (#6414).
 *
 * OpenAI's reference API returns HTTP 415 `unsupported_media_type` when a POST
 * arrives with a non-JSON Content-Type (or none). Without this guard a
 * `text/plain` body is silently parsed as JSON and falls through to provider
 * lookup, surfacing as a misleading error. Only inspects the header — no body
 * read, no I/O. A `; charset=…` suffix is permitted; matching is
 * case-insensitive.
 *
 * @param {Request} request - inbound request.
 * @returns {Response | null} a 415 `Response` on rejection, or `null` to proceed.
 */
export function requireJsonContentType(request) {
  const method = String(request.method || "").toUpperCase();
  if (method !== "POST" && method !== "PUT" && method !== "PATCH") return null;
  const raw = request.headers.get("content-type");
  const ct = (raw ?? "").trim().toLowerCase();
  if (ct.startsWith("application/json")) return null;
  return Response.json(
    errorEnvelope(
      "Content-Type must be application/json",
      "invalid_request_error",
      "unsupported_media_type"
    ),
    { status: 415 }
  );
}

