/**
 * OpenCode Go usage support from upstream #3250; 403 EntitlementError
 * (valid key, no Go subscription) distinction from upstream #3791.
 *
 * `percent` is percent used. A spent plan may answer chat with the same HTTP
 * status as invalid authentication, but identifies itself structurally as a
 * `CreditsError`. This endpoint exists only for the paid Go provider; keyless
 * `opencode` remains separate.
 */

import { U, fetchReadWithTimeout, parseResetTime, toFiniteNumber } from "./shared.js";
import { isObject, isString } from "../../../src/shared/utils/typeChecks.js";

const USAGE = U("opencode-go");
export const OPENCODE_GO_USAGE_URL = USAGE.url;

const WINDOW_LABELS = {
  rolling: "Rolling",
  weekly: "Weekly",
  monthly: "Monthly"
};

/** Map Go's percent-used windows to the dashboard quota contract. */
export function parseOpenCodeGoUsage(payload) {
  const windows = payload?.usage;
  if (!windows || !isObject(windows) || Array.isArray(windows)) return null;

  const quotas = {};
  let limitReached = false;
  // Known windows keep their display order; a new upstream window follows them,
  // so a spent one is never hidden behind a healthy-looking table.
  const extraKeys = Object.keys(windows).filter((key) => !Object.hasOwn(WINDOW_LABELS, key)).sort();
  for (const key of [...Object.keys(WINDOW_LABELS), ...extraKeys]) {
    const label = Object.hasOwn(WINDOW_LABELS, key) ? WINDOW_LABELS[key] : key.charAt(0).toUpperCase() + key.slice(1);
    if (Object.hasOwn(quotas, label)) continue;
    const window = windows[key];
    if (!window || !isObject(window) || Array.isArray(window)) continue;

    const rawPercent = toFiniteNumber(window.percent, NaN);
    const status = isString(window.status) ?
    window.status.trim().toLowerCase().replaceAll("_", "-") :
    "";
    const blocked = status === "rate-limited" || Number.isFinite(rawPercent) && rawPercent >= 100;
    const used = Number.isFinite(rawPercent) ?
    Math.max(0, Math.min(100, Math.round(rawPercent))) :
    blocked ? 100 : 0;
    limitReached ||= blocked;
    quotas[label] = {
      used,
      total: 100,
      remainingPercentage: 100 - used,
      resetAt: blocked || used > 0 ? parseResetTime(window.resetsAt) : null,
      unlimited: false
    };
  }

  return Object.keys(quotas).length ? { quotas, limitReached } : null;
}

/** Distinguish a valid-but-spent plan from invalid authentication. */
export function isOpenCodeGoCreditsError(bodyText) {
  try {
    return JSON.parse(bodyText)?.error?.type === "CreditsError";
  } catch {
    return false;
  }
}

/** Keep authentication failure distinct from spent plans and transient upstream failure. */
export function classifyOpenCodeGoValidation(response, bodyText) {
  if (response.ok || isOpenCodeGoCreditsError(bodyText)) return { valid: true, error: null };
  if (response.status === 401 || response.status === 403) return { valid: false, error: "Invalid API key" };
  return { valid: false, error: "Provider unavailable - try again later" };
}

/**
 * Go answers a spent plan with a 403 EntitlementError, so that status parses
 * JSON as well; the other non-2xx statuses are read from the status line only.
 */
function readUsageBody(response) {
  if (response.status === 403) return response.json().catch(() => null);
  if (!response.ok) return null;
  return response.json();
}

/** Fetch authenticated OpenCode Go quota windows. */
export async function getOpenCodeGoUsage(apiKey, proxyOptions = null) {
  if (!apiKey) return { message: "OpenCode Go API key not available." };

  try {
    // Headers and body share one deadline: a provider that answers with prompt
    // headers and then stalls its body must not pin this usage call.
    const { response, body } = await fetchReadWithTimeout(
      OPENCODE_GO_USAGE_URL,
      { headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" } },
      readUsageBody,
      10000,
      proxyOptions
    );
    if (response.status === 401) {
      return { message: "OpenCode Go API key invalid or expired." };
    }
    // Upstream #3791: a 403 EntitlementError means the key is valid but has no
    // Go subscription — report it distinctly instead of as an auth failure.
    if (response.status === 403) {
      const error = body;
      return {
        plan: "OpenCode Go",
        message: error?.error?.type === "EntitlementError" ?
        "OpenCode Go subscription required for this API key." :
        "OpenCode Go access forbidden for this API key."
      };
    }
    if (!response.ok) return { message: `OpenCode Go usage API error (${response.status}).` };

    const parsed = parseOpenCodeGoUsage(body);
    if (!parsed) return { plan: "OpenCode Go", message: "OpenCode Go reported no usage windows.", quotas: {} };
    return { plan: "OpenCode Go", ...parsed };
  } catch (error) {
    return { message: `OpenCode Go usage fetch failed: ${error.message}` };
  }
}