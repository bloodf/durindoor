/**
 * GitHub Copilot usage handler
 */

import { proxyAwareFetch } from "../../utils/proxyFetch.js";
import { PROVIDER_OAUTH } from "../../providers/index.js";
import { U, parseResetTime } from "./shared.js";
import { isNumber, isString } from "../../../src/shared/utils/typeChecks.js";

// GitHub API config — single source from registry oauth block
const GITHUB_CONFIG = {
  apiVersion: PROVIDER_OAUTH.github?.apiVersion,
  userAgent: PROVIDER_OAUTH.github?.userAgent,
};

/**
 * GitHub Copilot Usage
 * Uses GitHub accessToken (not copilotToken) to call copilot_internal/user API
 */
export async function getGitHubUsage(accessToken, providerSpecificData, proxyOptions = null) {
  try {
    if (!accessToken) {
      throw new Error("No GitHub access token available. Please re-authorize the connection.");
    }

    // copilot_internal/user API requires GitHub OAuth token, not copilotToken
    const response = await proxyAwareFetch(U("github").url, {
      headers: {
        "Authorization": `token ${accessToken}`,
        "Accept": "application/json",
        "X-GitHub-Api-Version": GITHUB_CONFIG.apiVersion,
        "User-Agent": GITHUB_CONFIG.userAgent,
        "Editor-Version": "vscode/1.100.0",
        "Editor-Plugin-Version": "copilot-chat/0.26.7",
      },
    }, proxyOptions);

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`GitHub API error: ${error}`);
    }

    const data = await response.json();

    // Handle different response formats (paid vs free)
    if (data.quota_snapshots) {
      // Paid plan format
      const snapshots = data.quota_snapshots;
      const resetAt = parseResetTime(data.quota_reset_date);

      return {
        rateLimit: providerSpecificData?.lastRateLimit || null,
        plan: data.copilot_plan,
        resetDate: data.quota_reset_date,
        quotas: {
          chat: { ...formatGitHubQuotaSnapshot(snapshots.chat), resetAt },
          completions: { ...formatGitHubQuotaSnapshot(snapshots.completions), resetAt },
          premium_interactions: { ...formatGitHubQuotaSnapshot(snapshots.premium_interactions), resetAt },
        },
      };
    } else if (data.monthly_quotas || data.limited_user_quotas) {
      // Free/limited plan format
      const monthlyQuotas = data.monthly_quotas || {};
      const usedQuotas = data.limited_user_quotas || {};
      const resetAt = parseResetTime(data.limited_user_reset_date);

      return {
        rateLimit: providerSpecificData?.lastRateLimit || null,
        plan: data.copilot_plan || data.access_type_sku,
        resetDate: data.limited_user_reset_date,
        quotas: {
          chat: {
            used: usedQuotas.chat || 0,
            total: monthlyQuotas.chat || 0,
            unlimited: false,
            resetAt,
          },
          completions: {
            used: usedQuotas.completions || 0,
            total: monthlyQuotas.completions || 0,
            unlimited: false,
            resetAt,
          },
        },
      };
    }

    return { message: "GitHub Copilot connected. Unable to parse quota data.", rateLimit: providerSpecificData?.lastRateLimit || null };
  } catch (error) {
    throw new Error(`Failed to fetch GitHub usage: ${error.message}`);
  }
}

/**
 * Read GitHub's raw `credits_used` field.
 *
 * The field is a running AI Credits total for the billing period, and the
 * local credit cutoff trusts it alone. Its raw type must be checked before
 * any conversion, because `Number(null)`, `Number("")`, `Number("   ")` and
 * `Number(false)` all fabricate `0`, and `Number([])` fabricates `0` too: a
 * blind conversion turns "no reading" into "no credits spent" and lets a
 * request past a configured cutoff.
 *
 * Accepted: a finite non-negative number, or a nonblank string that parses to
 * one. Rejected: null, booleans, blanks, arrays, objects, negative and
 * non-finite values. An absent field reads as absent.
 *
 * @param {unknown} raw - The raw `credits_used` value as GitHub sent it
 * @returns {number|null} The credit count, or null when the value is unusable
 */
function readGitHubCreditsUsed(raw) {
  if (isNumber(raw)) {
    return Number.isFinite(raw) && raw >= 0 ? raw : null;
  }
  if (isString(raw)) {
    if (!raw.trim()) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
  }
  return null;
}

function formatGitHubQuotaSnapshot(quota) {
  if (!quota) return { used: 0, total: 0, unlimited: true };

  const snapshot = {
    used: quota.entitlement - quota.remaining,
    total: quota.entitlement,
    remaining: quota.remaining,
    unlimited: quota.unlimited || false,
  };

  // `credits_used` is GitHub's own running AI Credits total for the billing
  // period. It is the only field the local credit cutoff can trust, so it is
  // surfaced verbatim and only when GitHub reported a usable number — an
  // absent field must stay absent so the cutoff fails closed instead of
  // reading a fabricated zero.
  const creditsUsed = readGitHubCreditsUsed(quota.credits_used);
  if (creditsUsed !== null) {
    snapshot.creditsUsed = creditsUsed;
  }

  return snapshot;
}
