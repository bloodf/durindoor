// Stable validation entry point. Keep orchestration ordered: detect internal leaks
// before target shape errors; inbound guards short-circuit messages/model/scalars.
import { FORMATS } from "./formats.js";
import { isObject } from "../../src/shared/utils/typeChecks.js";
import { INTERNAL_KEYS } from "./validation/payloadNormalization.js";
import {
  validateKiro, validateOpenAI, validateClaude, validateGemini,
  validateOpenAIResponses, validateCommandCode,
} from "./validation/payloadValidators.js";
import {
  validateMessagesField, validateModelField, validateChatScalarParams,
} from "./validation/httpRequests.js";

export { usesClaudeRequestFormat, validateInputAudio } from "./validation/formatPredicates.js";
export { INTERNAL_KEYS, normalizeToolSchemaRoots, stripInternalKeys } from "./validation/payloadNormalization.js";
export { validateMessagesField, validateModelField, validateChatScalarParams };
export { requireJsonContentType } from "./validation/httpRequests.js";

function pushError(errors, path, message) {
  errors.push({ path, message });
}

// Validate the translated body that is about to be dispatched upstream.
// Returns { ok, errors }. errors[] is empty on success.
// Caller is expected to short-circuit (return 400 to the client) on ok=false.
export function validateOutboundPayload(targetFormat, body) {
  const errors = [];
  if (!body || !isObject(body)) {
    return {
      ok: false,
      errors: [
      { path: "<root>", message: "outbound body must be a non-null object" }]

    };
  }
  const b = body;
  // 1. Internal key leak detection (always fails validation by name).
  for (const k of Object.getOwnPropertyNames(b)) {
    if (INTERNAL_KEYS.includes(k)) {
      pushError(errors, k, `internal key "${k}" must not leak upstream`);
    }
  }
  // 2. Format-specific shape checks.
  switch (targetFormat) {
    case FORMATS.OPENAI:
    case FORMATS.CODEX:
    case FORMATS.OLLAMA:
    case FORMATS.CURSOR:
      // Codex / Ollama / Cursor receive OpenAI-shaped bodies from the
      // translator pipeline.
      validateOpenAI(b, errors);
      break;
    case FORMATS.COMMANDCODE:
      validateCommandCode(b, errors);
      break;
    case FORMATS.KIRO:
      validateKiro(b, errors);
      break;
    case FORMATS.CLAUDE:
      validateClaude(b, errors);
      break;
    case FORMATS.GEMINI:
    case FORMATS.GEMINI_CLI:
    case FORMATS.ANTIGRAVITY:
    case FORMATS.VERTEX:
      validateGemini(b, errors);
      break;
    case FORMATS.OPENAI_RESPONSES:
    case FORMATS.OPENAI_RESPONSE:
      validateOpenAIResponses(b, errors);
      break;
    default:
      // Unknown target — at least require a model so we don't dispatch an
      // empty object upstream.
      if (b.model === null || b.model === undefined) {
        pushError(errors, "model", "model is required (unknown target format)");
      }
  }
  return { ok: errors.length === 0, errors };
}

/**
 * Run the full inbound-validation chain for a chat-style body.
 *
 * Order is load-bearing: scalar params and the model/messages type checks are
 * cheap pure functions and short-circuit before any async model resolution.
 * `messages` is checked first (most common client error), then `model`, then
 * scalar params — matching OmniRoute's handler order so error messages line up
 * with upstream behavior for overlapping-invalid bodies.
 *
 * @param {unknown} body - parsed JSON request body.
 * @returns {Response | null} first failing 4xx `Response`, or `null` to proceed.
 */
export function validateChatRequestBody(body) {
  return (
    validateMessagesField(body) ||
    validateModelField(body) ||
    validateChatScalarParams(body) ||
    null);

}

// Keep the original validator entry point compatible for existing callers.
export { jsonNotFoundResponse, headOkResponse, headNotFoundResponse } from "./http-responses.js";
