/**
 * Google usage handlers (Gemini CLI + Antigravity)
 */

import { CLIENT_METADATA } from "../../config/appConstants.js";
import { ANTIGRAVITY_IDE_USER_AGENT, ANTIGRAVITY_IDE_VERSION, ANTIGRAVITY_OAUTH_CLIENT } from "../../providers/shared.js";
import { U, parseResetTime, normalizeCloudCodeProjectId, fetchReadWithTimeout } from "./shared.js";

// Antigravity API config (from Quotio) — urls from registry, oauth client + dynamic UA kept here
import { isNumber, isObject, isString } from "../../../src/shared/utils/typeChecks.js";
const ANTIGRAVITY_CONFIG = {
  ...U("antigravity"),
  ...ANTIGRAVITY_OAUTH_CLIENT,
  userAgent: ANTIGRAVITY_IDE_USER_AGENT
};

/**
 * Google quota payloads are JSON only on a 2xx; the other statuses are answered
 * from the status line alone, so those bodies are never parsed.
 */
function readJsonWhenOk(response) {
  return response.ok ? response.json() : null;
}

/**
 * Gemini CLI Usage — fetch per-model quota via Cloud Code Assist API.
 * Uses retrieveUserQuota (same endpoint as `gemini /stats`) returning
 * per-model buckets with remainingFraction + resetTime.
 */
export async function getGeminiUsage(accessToken, providerSpecificData, proxyOptions = null) {
  if (!accessToken) {
    return { plan: "Free", message: "Gemini CLI access token not available." };
  }

  try {
    // Resolve project id: prefer connection-stored id, else loadCodeAssist lookup.
    // #1271: OAuth save stores projectId on the connection, not providerSpecificData.
    let projectId = normalizeCloudCodeProjectId(providerSpecificData?.projectId);
    let plan = "Free";

    if (!projectId) {
      const subInfo = await getGeminiSubscriptionInfo(accessToken, proxyOptions);
      projectId = normalizeCloudCodeProjectId(subInfo?.cloudaicompanionProject);
      plan = subInfo?.currentTier?.name || plan;
    }

    if (!projectId) {
      return {
        plan,
        message: "Gemini CLI project ID not available. Reconnect Gemini CLI, or configure a Google Cloud project with Gemini Code Assist access before checking quota."
      };
    }

    // Headers and body share one deadline: a provider that answers with prompt
    // headers and then stalls its body must not pin this usage call.
    const { response, body: data } = await fetchReadWithTimeout(
      U("gemini-cli").quotaUrl,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ project: projectId })
      },
      readJsonWhenOk,
      10000,
      proxyOptions
    );

    if (!response.ok) {
      return { plan, message: `Gemini CLI quota error (${response.status}).` };
    }

    const quotas = {};

    if (Array.isArray(data.buckets)) {
      for (const bucket of data.buckets) {
        if (!bucket.modelId || bucket.remainingFraction == null) continue;

        const remainingFraction = Number(bucket.remainingFraction) || 0;
        const total = 1000; // Normalized base, matches antigravity convention
        const remaining = Math.round(total * remainingFraction);
        const used = Math.max(0, total - remaining);

        quotas[bucket.modelId] = {
          used,
          total,
          resetAt: parseResetTime(bucket.resetTime),
          remainingPercentage: remainingFraction * 100,
          unlimited: false
        };
      }
    }

    return { plan, quotas };
  } catch (error) {
    return { message: `Gemini CLI error: ${error.message}` };
  }
}

/**
 * Get Gemini CLI subscription info via loadCodeAssist
 */
async function getGeminiSubscriptionInfo(accessToken, proxyOptions = null) {
  try {
    const { response, body } = await fetchReadWithTimeout(
      U("gemini-cli").loadCodeAssistUrl,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ metadata: CLIENT_METADATA })
      },
      readJsonWhenOk,
      10000,
      proxyOptions
    );
    if (!response.ok) return null;
    return body;
  } catch {
    return null;
  }
}

/**
 * Antigravity weekly-quota fetch + parse (port of OmniRoute #6818).
 *
 * Antigravity enforces both a 5-hour window (surfaced per-model below via
 * `fetchAvailableModels`) and a separate weekly window. The weekly window is NOT
 * part of the per-model `fetchAvailableModels` response — it lives in a distinct
 * upstream RPC, `v1internal:retrieveUserQuotaSummary`, which groups models into
 * families ("Gemini Models", "Claude and GPT models") and reports one bucket per
 * family per window (5h + weekly), keyed by `bucketId`/`displayName` rather than
 * modelId. The window is inferred from bucket text (no explicit type field).
 *
 * Best-effort: a failed/unavailable RPC NEVER breaks the existing per-model rows.
 * The dashboard renders `quota.displayName || modelKey`
 * (ProviderLimits/utils.js#parseQuotaData), so `displayName` carries the friendly
 * weekly label ("Gemini Weekly") — no dashboard file changes needed.
 */
const WEEKLY_QUOTA_URL = "https://cloudcode-pa.googleapis.com/v1internal:retrieveUserQuotaSummary";
const WEEKLY_QUOTA_CACHE_TTL_MS = 60 * 1000;
const _weeklyQuotaCache = new Map();
const _weeklyQuotaInflight = new Map();

// This cache is owned here, so its cleanup timer lives here too.
const _weeklyQuotaCacheCleanupTimer = setInterval(
  () => {
    const now = Date.now();
    for (const [key, entry] of _weeklyQuotaCache) {
      if (now - entry.fetchedAt > WEEKLY_QUOTA_CACHE_TTL_MS) _weeklyQuotaCache.delete(key);
    }
  },
  5 * 60 * 1000
);
_weeklyQuotaCacheCleanupTimer.unref?.();

function _toWeeklyRecord(value) {
  return value && isObject(value) && !Array.isArray(value) ? value : {};
}

/**
 * Fetch the weekly-quota-bearing `retrieveUserQuotaSummary` response (cached, best-effort).
 * Returns `null` on any failure — optional data, never a hard dependency, since the RPC
 * is undocumented and may not be available for every account/tier. Cache key uses the
 * full token (a truncated prefix could collide across accounts and leak quota rows).
 */
async function fetchAntigravityUserQuotaSummaryCached(accessToken, projectId, { headers, proxyOptions } = {}) {
  if (!accessToken || !projectId) return null;

  const cacheKey = `${accessToken}:${projectId || "default"}`;
  const cached = _weeklyQuotaCache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < WEEKLY_QUOTA_CACHE_TTL_MS) {
    return cached.data;
  }

  const inflight = _weeklyQuotaInflight.get(cacheKey);
  if (inflight) return inflight;

  const promise = (async () => {
    try {
      // Headers and body share one deadline. A stalled body used to keep this
      // promise — and with it the in-flight entry below — pending forever.
      const { response, body: data } = await fetchReadWithTimeout(
        WEEKLY_QUOTA_URL,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
            ...(headers || {})
          },
          body: JSON.stringify({ project: projectId })
        },
        readJsonWhenOk,
        10000,
        proxyOptions || null
      );
      if (!response.ok) return null;
      _weeklyQuotaCache.set(cacheKey, { data, fetchedAt: Date.now() });
      return data;
    } catch {
      return null;
    }
  })().finally(() => {
    _weeklyQuotaInflight.delete(cacheKey);
  });

  _weeklyQuotaInflight.set(cacheKey, promise);
  return promise;
}

const WEEKLY_KEYWORD = /\bweekly\b/;
// Port of upstream be3bc764: retrieveUserQuotaSummary also reports a
// sliding 5h/"session" bucket per family, separate from the multi-day weekly
// bucket. "daily" is included because some accounts label the 5h bucket that way.
const SESSION_KEYWORD = /\bfive hour\b|\b5h\b|\bdaily\b/;

/** Turns a group displayName (e.g. "Gemini Models", "Claude and GPT models") into a key stem. */
function slugifyGroupKey(displayName) {
  const cleaned = String(displayName || "").
  toLowerCase().
  replace(/\bmodels?\b/g, "").
  replace(/\band\b/g, " ").
  replace(/[^a-z0-9]+/g, "_").
  replace(/^_+|_+$/g, "");
  return cleaned || null;
}

/** Friendly row label per weekly/session quota key (dashboard renders `displayName`). */
const WEEKLY_DISPLAY_LABELS = {
  gemini_weekly: "Gemini Weekly",
  claude_gpt_weekly: "Claude & GPT Weekly",
  gemini_session: "Gemini 5h",
  gemini_argon_weekly: "Gemini 4 Argon Weekly",
  gemini_argon_session: "Gemini 4 Argon 5h",
  claude_gpt_session: "Claude & GPT 5h"
};

/**
 * Parse the raw `retrieveUserQuotaSummary` response into weekly + 5h-session quota
 * entries, one pair per model family group. Tolerant of both observed envelopes
 * (`groups[]` top-level or nested under `quotaSummary.groups[]`). Missing/partial
 * payloads yield `{}` (or skip the incomplete bucket) — best-effort, never fabricated
 * rows.
 *
 * A weekly bucket disabled by upstream is truly unavailable and skipped. A session
 * (5h) bucket disabled by upstream (typically because the weekly cap was already hit)
 * is kept but pinned to `remainingFraction: 0`, so the UI still shows the 5h row
 * instead of silently dropping it.
 */
export function parseAntigravityWeeklyQuotas(summaryData) {
  const root = _toWeeklyRecord(summaryData);
  const rawGroups = Array.isArray(root.groups) ?
  root.groups :
  Array.isArray(_toWeeklyRecord(root.quotaSummary).groups) ?
  _toWeeklyRecord(root.quotaSummary).groups :
  [];

  const quotas = {};

  for (const groupValue of rawGroups) {
    const group = _toWeeklyRecord(groupValue);
    const buckets = Array.isArray(group.buckets) ? group.buckets : [];
    const groupName = String(group.displayName || "");
    const baseKey = /\bgemini\b.*\bargon\b/i.test(groupName) ? "gemini_argon" : slugifyGroupKey(groupName);
    if (!baseKey) continue;

    for (const bucketValue of buckets) {
      if (!bucketValue || !isObject(bucketValue)) continue;
      const bucket = _toWeeklyRecord(bucketValue);
      const windowType = String(bucket.window || "").toLowerCase();
      const bucketText = `${bucket.bucketId || ""} ${bucket.displayName || ""}`.toLowerCase();
      const isWeekly = windowType === "weekly" || WEEKLY_KEYWORD.test(bucketText);
      const isSession = windowType === "5h" || windowType === "daily" || SESSION_KEYWORD.test(bucketText);
      if (!isWeekly && !isSession) continue;

      const key = `${baseKey}_${isWeekly ? "weekly" : "session"}`;
      if (quotas[key]) continue; // first matching bucket per group+window wins

      if (bucket.disabled === true && isWeekly) continue;

      // Partial-payload guard: accept only a finite number or nonblank numeric string.
      // null/"" coerce to 0 (fabricated depleted quota); objects may throw in Number().
      // A disabled session bucket is forced to 0 instead of being dropped.
      const rawValue = bucket.disabled === true ? 0 : bucket.remainingFraction;
      const usable =
      isNumber(rawValue) && Number.isFinite(rawValue) ||
      isString(rawValue) && rawValue.trim() !== "";
      if (!usable) continue;
      const rawFraction = Number(rawValue);
      if (!Number.isFinite(rawFraction) || rawFraction < 0) continue;

      const remainingFraction = Math.max(0, Math.min(1, rawFraction));
      const resetAt = parseResetTime(bucket.resetTime);
      const isUnlimited = !resetAt && remainingFraction >= 1;
      const total = 1000; // Normalized base, matches per-model convention
      const remaining = Math.round(total * remainingFraction);

      quotas[key] = {
        used: isUnlimited ? 0 : Math.max(0, total - remaining),
        total: isUnlimited ? 0 : total,
        resetAt,
        remainingPercentage: isUnlimited ? 100 : remainingFraction * 100,
        unlimited: isUnlimited,
        displayName: WEEKLY_DISPLAY_LABELS[key] || `${String(group.displayName || baseKey).trim()} (${isWeekly ? "Weekly" : "5h"})`
      };
    }
  }

  return quotas;
}

export const ANTIGRAVITY_QUOTA_MODELS = [
'gemini-4-hydrogen-xhigh',
'gemini-4-hydrogen-high',
'gemini-4-hydrogen-medium',
'gemini-4-hydrogen-low',
'gemini-4-argon-high',
'gemini-4-argon-medium',
'gemini-4-argon-low',
'gemini-4-neon-xhigh',
'gemini-4-neon-high',
'gemini-4-neon-medium',
'gemini-4-neon-low',
'gemini-3.8-flash-high',
'gemini-3.8-flash-medium',
'gemini-3.8-flash-low',
'gemini-3.7-flash-high',
'gemini-3.7-flash-medium',
'gemini-3.7-flash-low',
'gemini-3.6-flash-high',
'gemini-3.6-flash-medium',
'gemini-3.6-flash-low',
'gemini-3-flash-agent',
'gemini-3.5-flash-low',
'gemini-3.5-flash-extra-low',
'gemini-3.1-pro-high',
'gemini-pro-agent',
'gemini-3.1-pro-low',
'claude-sonnet-5-5-max',
'claude-sonnet-5-5-high',
'claude-sonnet-5-5-medium',
'claude-sonnet-5-5-low',
'claude-sonnet-5-5',
'claude-opus-5-5-max',
'claude-opus-5-5-high',
'claude-opus-5-5-medium',
'claude-opus-5-5-low',
'claude-opus-5-5',
'claude-sonnet-4-6',
'claude-opus-4-6-thinking',
'gpt-oss-120b-medium',
'gemini-3-flash',
'gemini-3.1-flash-image',
'gemini-3-pro-image'];


/**
 * Antigravity Usage - Fetch quota from Google Cloud Code API.
 *
 * Tier handling:
 * - Paid tiers (`subscriptionInfo.paidTier.id !== "free-tier"`) get BOTH the
 *   per-model 5h rows (parsed from `fetchAvailableModels`) AND the weekly
 *   family overlay (from `retrieveUserQuotaSummary`). On paid tiers the
 *   per-model rows are the primary signal — the weekly row shows the wider
 *   cap.
 * - Free-tier (and missing/unknown `paidTier.id`) accounts only get the
 *   weekly overlay: Google's `fetchAvailableModels` returns misleading
 *   per-model rows for free-tier (missing `remainingFraction` defaults to 0,
 *   or reflects the weekly limit instead of a 5h window). Skipping per-model
 *   parsing avoids showing users fake "0%" bars. The weekly row IS the only
 *   meaningful quota on free-tier.
 *
 * Exhausted-model reconciliation (paid-tier only — free-tier has no
 * per-model data to reconcile against):
 * - When every model in a Gemini or Claude & GPT family reports
 *   `remainingPercentage === 0`, the corresponding 5h session row (not the
 *   weekly row) is forced to `used = total`, `remainingPercentage = 0`, and
 *   inherits the max `resetAt` across the exhausted models. This works
 *   around an upstream bug where free Starter accounts get
 *   `remainingFraction: 1` from `retrieveUserQuotaSummary` even after the
 *   starter quota is depleted and every per-model call 429s. The weekly row
 *   is a separate, longer window and is left untouched.
 */
export async function getAntigravityUsage(accessToken, providerSpecificData, proxyOptions = null) {
  try {
    // Fetch subscription info once — reuse for both projectId and plan
    const subscriptionInfo = await getAntigravitySubscriptionInfo(accessToken, proxyOptions);
    // Prefer the connection-stored project id (#1271 convention) — the loadCodeAssist
    // response is only a fallback and may be partial for some accounts.
    const projectId =
    normalizeCloudCodeProjectId(providerSpecificData?.projectId) ||
    normalizeCloudCodeProjectId(subscriptionInfo?.cloudaicompanionProject) ||
    null;

    // Fetch the 5h per-model quota and the weekly summary RPC in parallel after
    // project resolution. The weekly window lives only in `retrieveUserQuotaSummary`
    // (grouped by model family, not per-model); best-effort — an unavailable/failed
    // RPC yields `{}` and never affects the existing per-model rows.
    const weeklyPromise = fetchAntigravityUserQuotaSummaryCached(accessToken, projectId, {
      proxyOptions,
      // Same official IDE headers as the 5h quota call (single source: ANTIGRAVITY_CONFIG).
      headers: {
        "User-Agent": ANTIGRAVITY_CONFIG.userAgent,
        "X-Client-Name": "antigravity",
        "X-Client-Version": ANTIGRAVITY_IDE_VERSION
      }
    }).then(parseAntigravityWeeklyQuotas);
    const [{ response, body: data }, weeklyQuotas] = await Promise.all([
    fetchReadWithTimeout(ANTIGRAVITY_CONFIG.quotaApiUrl, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${accessToken}`,
        "User-Agent": ANTIGRAVITY_CONFIG.userAgent,
        "Content-Type": "application/json",
        "X-Client-Name": "antigravity",
        "X-Client-Version": ANTIGRAVITY_IDE_VERSION
      },
      body: JSON.stringify({
        ...(projectId ? { project: projectId } : null),
        // Match the native quota client envelope (upstream #141).
        metadata: CLIENT_METADATA,
        mode: 1
      })
    }, readJsonWhenOk, 10000, proxyOptions),
    weeklyPromise]
    );

    if (response.status === 403) {
      return {
        message: "Antigravity quota API access forbidden. Chat may still work.",
        quotas: {}
      };
    }

    if (response.status === 401) {
      return {
        message: "Antigravity quota API authentication expired. Chat may still work.",
        quotas: {}
      };
    }

    if (!response.ok) {
      throw new Error(`Antigravity API error: ${response.status}`);
    }

    const quotas = {};
    // Reconciliation needs the original percentage, before the display clamp.
    const rawPercentages = new Map();

    // `currentTier` is the display label only; upstream's `paidTier.id` is the
    // entitlement signal. Missing paidTier must remain free/unknown rather than
    // inferring paid access from a Pro-looking currentTier name.
    // Free-tier accounts only have weekly quotas (no separate 5h window).
    // Their fetchAvailableModels quota info is misleading: missing
    // remainingFraction defaults to 0, or reflects the weekly limit instead.
    const paidTierId = subscriptionInfo?.paidTier?.id;
    const isFreeTier = !paidTierId || paidTierId === "free-tier";

    // Parse model quotas only for paid-tier accounts (inspired by vscode-antigravity-cockpit).
    // Free-tier accounts skip this — their only meaningful quota is the weekly limit.
    if (!isFreeTier && data.models) {
      // Filter only recommended/important models (must match PROVIDER_MODELS ag ids)
      const importantModels = ANTIGRAVITY_QUOTA_MODELS;

      for (const [modelKey, info] of Object.entries(data.models)) {
        // Skip models without quota info
        if (!info.quotaInfo) {
          continue;
        }

        // Skip internal models and non-important models
        if (info.isInternal || !importantModels.includes(modelKey)) {
          continue;
        }

        const remainingFraction = info.quotaInfo.remainingFraction || 0;
        rawPercentages.set(modelKey, remainingFraction * 100);
        // Keep provider-derived counts intact; only bound the percentage consumed
        // by the legacy display surface. The grouped parser has its own clamp.
        const displayFraction = Number.isFinite(remainingFraction) ?
        Math.max(0, Math.min(1, remainingFraction)) : remainingFraction;
        const remainingPercentage = displayFraction * 100;

        // Convert percentage to used/total for UI compatibility
        const total = 1000; // Normalized base
        const remaining = Math.round(total * remainingFraction);
        const used = total - remaining;

        // Use modelKey as key (matches PROVIDER_MODELS id)
        quotas[modelKey] = {
          used,
          total,
          resetAt: parseResetTime(info.quotaInfo.resetTime),
          remainingPercentage,
          unlimited: false,
          displayName: info.displayName || modelKey
        };
      }
    }

    // Best-effort weekly quota overlay — never blocks or breaks per-model results.
    // Wraps the reconciliation + Object.assign together so a reconciliation throw
    // does not silently drop the weekly rows.
    try {
      // Reconcile the 5h session quota against model family status (port of
      // upstream be3bc764): if every model in a family is locked/exhausted
      // (remainingPercentage === 0) until a future reset time, the sliding 5h
      // window cannot still be 100% available. Target the session bucket, not
      // the weekly one — the weekly cap is a separate, longer window and must
      // not be clobbered by a short-window exhaustion signal.
      const entries = Object.entries(quotas);
      const gemini = entries.filter(([id]) => id.startsWith("gemini-") && !id.includes("image"));
      const argon = gemini.filter(([id]) => id.includes("argon"));
      const hasArgonPool = Boolean(weeklyQuotas.gemini_argon_session || weeklyQuotas.gemini_argon_weekly);
      const families = [
        [weeklyQuotas.gemini_session, hasArgonPool ? gemini.filter(([id]) => !id.includes("argon")) : gemini],
        [weeklyQuotas.gemini_argon_session, argon],
        [weeklyQuotas.claude_gpt_session, entries.filter(([id]) => id.startsWith("claude-"))]
      ];
      for (const [session, models] of families) {
        if (!session || !models.length || !(session.remainingPercentage > 0)) continue;
        if (!models.every(([id]) => (rawPercentages.get(id) ?? 0) === 0)) continue;
        const reset = models.reduce((latest, [, quota]) =>
          !latest || (quota.resetAt && Date.parse(quota.resetAt) > Date.parse(latest)) ? quota.resetAt : latest, null);
        session.used = session.total;
        session.remainingPercentage = 0;
        if (reset) session.resetAt = reset;
      }

      Object.assign(quotas, weeklyQuotas);
    } catch {
      // Silently ignore — weekly + reconciliation are best-effort
    }

    return {
      plan: subscriptionInfo?.currentTier?.name || "Unknown",
      quotas,
      subscriptionInfo
    };
  } catch (error) {
    console.error("[Antigravity Usage] Error:", error.message, error.cause);
    return { message: `Antigravity error: ${error.message}` };
  }
}

/**
 * Get Antigravity subscription info
 */
async function getAntigravitySubscriptionInfo(accessToken, proxyOptions = null) {
  try {
    const { response, body } = await fetchReadWithTimeout(ANTIGRAVITY_CONFIG.loadProjectApiUrl, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${accessToken}`,
        "User-Agent": ANTIGRAVITY_CONFIG.userAgent,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ metadata: CLIENT_METADATA, mode: 1 })
    }, readJsonWhenOk, 10000, proxyOptions);

    if (!response.ok) return null;
    return body;
  } catch (error) {
    console.error("[Antigravity Subscription] Error:", error.message);
    return null;
  }
}
