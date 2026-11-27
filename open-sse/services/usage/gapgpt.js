/**
 * GapGPT (GapCode) usage handler
 */

import { isObject } from "../../../src/shared/utils/typeChecks.js";
import { proxyAwareFetch } from "../../utils/proxyFetch.js";
import { parseResetTime, toFiniteNumber } from "./shared.js";

// GapGPT usage API configuration
const GAPGPT_CONFIG = {
  usageUrl: "https://gapgpt.app/api/v1/api/codex/usage",
};

function formatQuotaWindow(window) {
  if (!window || !isObject(window) || Array.isArray(window)) return null;
  if (!Number.isFinite(toFiniteNumber(window.used_percent ?? window.percent_used ?? window.used, NaN))) return null;
  const used = Math.max(0, Math.min(100, toFiniteNumber(window?.used_percent ?? window?.percent_used ?? window?.used, 0)));
  const remaining = Number.isFinite(window?.remaining_percent)
    ? Math.max(0, Math.min(100, window.remaining_percent))
    : Math.max(0, 100 - used);
  return {
    used,
    total: 100,
    remaining,
    resetAt: parseResetTime(window?.reset_at ?? window?.resets_at ?? window?.resetAt ?? null),
    unlimited: false,
  };
}

export async function getGapGptUsage(accessToken, proxyOptions = null) {
  if (!accessToken) {
    return { message: "GapGPT API key / access token required to fetch usage" };
  }

  try {
    if (proxyOptions?.vercelRelayUrl) {
      return { message: "GapGPT usage unavailable: HTTP relay routing is unsupported" };
    }
    const response = await proxyAwareFetch(GAPGPT_CONFIG.usageUrl, {
      method: "GET",
      redirect: "error",
      signal: AbortSignal.timeout(10000),
      headers: {
        "Authorization": `Bearer ${accessToken}`,
        "Accept": "application/json",
      },
    }, proxyOptions);

    if (!response.ok) {
      return { message: `GapGPT usage temporarily unavailable (${response.status}).` };
    }

    const data = await response.json();
    if (!data || !isObject(data) || Array.isArray(data)) return { message: "GapGPT usage unavailable: malformed response" };
    const rateLimit = data.rate_limit || data.rate_limits || data;
    const quotas = {};

    if (rateLimit?.primary_window || rateLimit?.primary || rateLimit?.session) {
      quotas["session"] = formatQuotaWindow(rateLimit.primary_window || rateLimit.primary || rateLimit.session);
    }
    if (rateLimit?.secondary_window || rateLimit?.secondary || rateLimit?.weekly) {
      quotas["weekly"] = formatQuotaWindow(rateLimit.secondary_window || rateLimit.secondary || rateLimit.weekly);
    }

    for (const key of Object.keys(quotas)) if (!quotas[key]) delete quotas[key];
    return {
      plan: data.plan_type || data.plan || "GapGPT",
      limitReached: rateLimit?.limit_reached || false,
      credits: data.credits || null,
      quotas,
    };
  } catch {
    return { message: "GapGPT usage unavailable: network or malformed response" };
  }
}
