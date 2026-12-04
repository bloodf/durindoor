/**
 * Compatibility facade. The source of truth for web-session cookie/token
 * helpers is open-sse/utils/webCookieAuth.js (core must not import from src/).
 * Existing app imports keep working through this export-star, which yields the
 * same function and object identities as the core module.
 */
export * from "../../../open-sse/utils/webCookieAuth.js";
