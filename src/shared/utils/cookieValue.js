/**
 * Compatibility re-export. The source of truth for pure pasted-cookie parsing
 * is open-sse/utils/cookieValue.js (core must not import from src/). Existing
 * app imports keep working through these named exports, which are the same
 * function objects as the core module.
 */
export { extractCookieValue, stripCookieInputPrefix } from "../../../open-sse/utils/cookieValue.js";
