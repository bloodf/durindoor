/**
 * Canonical MiMo login diagnostic logger, shared by the core account exchange
 * and the app login session. It lives in core so open-sse never imports the app.
 *
 * Boundary: this module must stay content-free and Edge-safe. Only pure core type
 * predicates and Web globals are allowed (no Node-only imports). Never add URLs,
 * raw errors, bodies, cookie inventories, state or digests, or credentials to the
 * logged details. One module instance owns the WeakMap, so app and core callers
 * that pass the same session object share its correlation ID.
 */

import { isObject, isString } from "./typeChecks.js";

const diagnosticIds = new WeakMap();
const TRANSPORT_CODES = new Set([
  "ECONNRESET", "ECONNREFUSED", "ETIMEDOUT", "ENOTFOUND", "EAI_AGAIN",
  "EPIPE", "ENETUNREACH", "EHOSTUNREACH", "ECONNABORTED",
  "UND_ERR_CONNECT_TIMEOUT", "UND_ERR_HEADERS_TIMEOUT", "UND_ERR_BODY_TIMEOUT",
  "UND_ERR_SOCKET", "ERR_PROXY_CONNECTION_FAILED",
]);

/**
 * Content-free diagnostics: events are local literals; only HTTP status, signed
 * 32-bit upstream failure codes and exact allowlisted transport codes survive.
 * Never pass URLs, bodies, cookie inventories, exception messages or raw state
 * to the console. State participates in the credential-release check in the
 * status route, so correlation uses an independently generated random ID per
 * in-memory session, never state or its digest. IDs are not persisted in cookies
 * or accepted from callers; decoded sessions receive fresh diagnostic IDs.
 */
export function logDiagnostic(sess, event, { status, upstreamCode, error } = {}) {
  let correlation;
  if (sess && isObject(sess)) {
    if (!diagnosticIds.has(sess)) {
      diagnosticIds.set(sess, crypto.randomUUID());
    }
    correlation = diagnosticIds.get(sess);
  } else {
    correlation = crypto.randomUUID();
  }
  const details = { event, correlation };
  if (Number.isInteger(status) && status >= 100 && status <= 599) details.status = status;
  if (Number.isInteger(upstreamCode) && upstreamCode !== 0
    && upstreamCode >= -2147483648 && upstreamCode <= 2147483647) {
    details.upstreamCode = upstreamCode;
  }
  // Never stringify/coerce unknown codes or forward error objects to loggers.
  try {
    const code = error?.code;
    if (TRANSPORT_CODES.has(code) && isString(code)) details.transportCode = code;
  } catch { /* A hostile code getter must not interrupt fallback or exchange. */ }
  console.log("[mimo-login]", details);
}
