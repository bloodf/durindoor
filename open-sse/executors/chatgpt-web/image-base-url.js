/**
 * ChatGPT Web public base URL derivation for cached image links.
 *
 * Trusted-origin policy (issue #2818): cached image identifiers served at
 * /v1/chatgpt-web/image/<id> are bearer capabilities. Anyone holding the link
 * can fetch the image, so the origin embedded in the link must come only from
 * operator configuration. Caller-controlled request headers (Host,
 * X-Forwarded-Host, X-Forwarded-Proto) are never used to choose, override, or
 * establish that origin, even when the configured origin is local; otherwise a
 * hostile client could make the gateway emit capability links pointing at an
 * attacker-controlled host.
 */
function normalizePublicBaseUrl(value) {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  return trimmed.replace(/\/+$/, "").replace(/\/v1$/i, "");
}


/**
 * Build the absolute base URL the client should use to fetch our cached
 * images at /v1/chatgpt-web/image/<id>.
 *
 * Precedence (operator-configured only):
 *   1. DURINDOOR_PUBLIC_BASE_URL — explicit browser-facing origin (LAN,
 *      tunnel, or reverse-proxy URL for relay clients such as Open WebUI).
 *   2. BASE_URL, then NEXT_PUBLIC_BASE_URL — compatibility fallbacks.
 *   3. http://localhost:<PORT || 20128> — deterministic local fallback.
 *
 * Configured values are trimmed, trailing slashes removed, and an accidental
 * trailing /v1 stripped. `clientHeaders` is accepted for call-site
 * compatibility but intentionally ignored: request headers are untrusted and
 * must not decide where bearer image links point.
 */
function derivePublicBaseUrl(_clientHeaders, log) {
  const explicitPublicBase = normalizePublicBaseUrl(process.env.DURINDOOR_PUBLIC_BASE_URL);
  if (explicitPublicBase) {
    log?.debug?.("CGPT-WEB", `derivePublicBaseUrl: using DURINDOOR_PUBLIC_BASE_URL`);
    return explicitPublicBase;
  }

  const configuredBase =
    normalizePublicBaseUrl(process.env.BASE_URL) ||
    normalizePublicBaseUrl(process.env.NEXT_PUBLIC_BASE_URL);

  log?.debug?.("CGPT-WEB", `derivePublicBaseUrl: configured=${configuredBase ?? "-"}`);

  if (configuredBase) return configuredBase;

  return `http://localhost:${process.env.PORT || 20128}`;
}


const __derivePublicBaseUrlForTesting = derivePublicBaseUrl;


export { derivePublicBaseUrl, __derivePublicBaseUrlForTesting };
