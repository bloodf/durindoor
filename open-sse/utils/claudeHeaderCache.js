/**
 * Request-scoped selector for Claude Code client identity headers.
 *
 * Boundary: this module holds no state. The only input is the current
 * request's client headers (`requestContext.clientHeaders`, built by chatCore
 * after capture-control headers are removed). Nothing captured from one
 * request may reach another request, principal, connection or provider.
 *
 * The user agent / `x-app` check is a compatibility hint that decides whether
 * the client's fingerprint is worth forwarding. It is not authentication and
 * grants nothing: auth comes only from the stored connection credentials.
 * Authorization, cookies, API keys, forwarding and capture-control headers are
 * never on the whitelist.
 */
import { isRecord, isString } from "../../src/shared/utils/typeChecks.js";

const CLAUDE_IDENTITY_HEADERS = Object.freeze([
"user-agent",
"anthropic-beta",
"anthropic-version",
"anthropic-dangerous-direct-browser-access",
"x-app",
"x-stainless-helper-method",
"x-stainless-retry-count",
"x-stainless-runtime-version",
"x-stainless-package-version",
"x-stainless-runtime",
"x-stainless-lang",
"x-stainless-arch",
"x-stainless-os",
"x-stainless-timeout",
"x-claude-code-session-id",
"package-version",
"runtime-version",
"os",
"arch"]);

// Header values must be non-empty strings without CR/LF/NUL.
function isUsableValue(value) {
  return isString(value) && value.trim() !== "" && !/[\r\n\0]/.test(value);
}

// Compatibility hint only; malformed or absent values fail closed.
function isClaudeCodeClient(headers) {
  const ua = isUsableValue(headers["user-agent"]) ? headers["user-agent"].toLowerCase() : "";
  const xApp = isUsableValue(headers["x-app"]) ? headers["x-app"].toLowerCase() : "";
  return ua.includes("claude-cli") || ua.includes("claude-code") || xApp === "cli";
}

/**
 * Select the whitelisted Claude Code identity headers from one request.
 * Pure: never reads or writes shared state and never mutates its input.
 * @param {object|null|undefined} clientHeaders - Lowercase header key/value object of the current request
 * @returns {object|null} A fresh object with the usable whitelisted headers, or
 *   null when the request carries no usable Claude Code identity (callers then
 *   keep their static defaults).
 */
export function selectClaudeIdentityHeaders(clientHeaders) {
  if (!isRecord(clientHeaders)) return null;
  if (!isClaudeCodeClient(clientHeaders)) return null;
  const selected = {};
  for (const key of CLAUDE_IDENTITY_HEADERS) {
    if (Object.hasOwn(clientHeaders, key) && isUsableValue(clientHeaders[key])) selected[key] = clientHeaders[key];
  }
  return Object.keys(selected).length > 0 ? selected : null;
}
