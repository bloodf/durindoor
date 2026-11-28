/**
 * HTTP-shaped passkey results. No Next.js response type and no secret logging.
 * Route adapters in a later stage copy `status`, `body`, and `headers`.
 */
import { isRecord } from "../../shared/utils/typeChecks.js";
import { PasskeyError, NO_STORE_HEADERS } from "./passkey.js";

/**
 * @param {unknown} body
 * @param {number} [status]
 * @param {Record<string, string>} [headers]
 */
export function passkeyJson(body, status = 200, headers = {}) {
  return {
    status,
    body,
    headers: { ...NO_STORE_HEADERS, ...headers },
  };
}

/**
 * @param {{ retryAfter?: number }} lock
 */
export function lockedResponse(lock) {
  const retryAfter = Number(lock?.retryAfter) || 0;
  return passkeyJson(
    { error: `Too many failed attempts. Try again in ${retryAfter}s.`, retryAfter },
    429,
    { "Retry-After": String(retryAfter) }
  );
}

/**
 * `PasskeyError` keeps its status and message. Every other error uses the fallback
 * and does not copy `error.message` into the body.
 * @param {unknown} error
 * @param {string} fallbackMessage
 */
export function passkeyErrorResponse(error, fallbackMessage) {
  if (error instanceof PasskeyError) return passkeyJson({ error: error.message }, error.status);
  return passkeyJson({ error: fallbackMessage }, 500);
}

/**
 * @param {{ json?: () => Promise<unknown> }} request
 * @returns {Promise<Record<string, unknown>>}
 */
export async function readJsonBody(request) {
  try {
    const body = await request.json();
    return isRecord(body) ? body : {};
  } catch {
    return {};
  }
}
