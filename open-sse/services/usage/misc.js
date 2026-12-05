/**
 * Misc usage handlers (Qwen, iFlow, Ollama, GLM, Vercel AI Gateway, Qoder)
 */

import { proxyAwareFetch } from "../../utils/proxyFetch.js";
import { U } from "./shared.js";

// GLM quota endpoints (region-aware) — url from registry transport.usage
import { isFunction, isObject, isString } from "../../utils/typeChecks.js";
const GLM_QUOTA_URLS = {
  international: U("glm").url,
  china: U("glm-cn").url
};

// Vercel AI Gateway credits endpoint
// Returns { balance: "95.50", total_used: "4.50" } (USD as decimal strings).
const VERCEL_AI_GATEWAY_CREDITS_URL = U("vercel-ai-gateway").url;

/**
 * Qwen Usage
 */
export async function getQwenUsage(accessToken, providerSpecificData) {
  try {
    const resourceUrl = providerSpecificData?.resourceUrl;
    if (!resourceUrl) {
      return { message: "Qwen connected. No resource URL available." };
    }

    // Qwen may have usage endpoint at resource URL
    return { message: "Qwen connected. Usage tracked per request." };
  } catch (error) {
    return { message: "Unable to fetch Qwen usage." };
  }
}

/**
 * iFlow Usage
 */
export async function getIflowUsage(accessToken) {
  try {
    // iFlow may have usage endpoint
    return { message: "iFlow connected. Usage tracked per request." };
  } catch (error) {
    return { message: "Unable to fetch iFlow usage." };
  }
}

const OLLAMA_LIMIT_WINDOWS = {
  session: "Session (5h)",
  weekly: "Weekly (7d)",
  monthly: "Monthly"
};

function addUtcMonths(date, months) {
  const total = date.getUTCMonth() + months;
  const year = date.getUTCFullYear() + Math.floor(total / 12);
  const month = ((total % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(
    year, month, Math.min(date.getUTCDate(), lastDay),
    date.getUTCHours(), date.getUTCMinutes(), date.getUTCSeconds()
  ));
}

// Free plan: "usage resets monthly from the date you signed up" (ollama.com/pricing).
function nextMonthlyResetFromSignup(createdAt, now = new Date()) {
  const anchor = new Date(createdAt);
  if (Number.isNaN(anchor.getTime())) return null;
  const elapsedMonths = (now.getUTCFullYear() - anchor.getUTCFullYear()) * 12 +
  (now.getUTCMonth() - anchor.getUTCMonth());
  for (let i = Math.max(0, elapsedMonths); i <= elapsedMonths + 1; i++) {
    const candidate = addUtcMonths(anchor, i);
    if (candidate > now) return candidate.toISOString();
  }
  return null;
}

/**
 * Ollama Cloud usage.
 *
 * GET https://ollama.com/api/usage has two shapes:
 * - older plans: `limits.<window>.usage` is a 0..1 ratio (1.0 = limit
 *   reached). Paid plans report session (5h) + weekly (7d); the free plan
 *   reports a single monthly window. No reset timestamp is exposed; the free
 *   monthly reset is derived from the account's signup date.
 * - per-token pricing (decolua/9router#4688): no `limits`, only rolling
 *   `totals` for `range=7d|30d` with `usage_usd` spent (not a balance) and
 *   `request_count`. No billing period or plan pool is reported.
 * POST https://ollama.com/api/me — plan label + CreatedAt, fail-open.
 * Auth: `Authorization: Bearer <apiKey>`.
 */
export async function getOllamaUsage(apiKey, providerSpecificData, proxyOptions = null) {
  if (!apiKey) return { message: "Ollama Cloud API key not available." };

  try {
    const response = await proxyAwareFetch("https://ollama.com/api/usage", {
      headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" }
    }, proxyOptions);

    if (response.status === 401 || response.status === 403) {
      return { message: "Ollama Cloud API key invalid or expired." };
    }
    if (!response.ok) {
      return { message: `Ollama Cloud usage API error (${response.status}).` };
    }

    let data;
    try {
      data = await response.json();
    } catch {
      return { message: "Ollama Cloud usage response was not JSON." };
    }

    // Plan label is cosmetic — never fail the usage read over it.
    const me = await proxyAwareFetch("https://ollama.com/api/me", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: "application/json",
        "Content-Length": "0"
      }
    }, proxyOptions).then((r) => r.ok ? r.json() : null).catch(() => null);

    const planRaw = isString(me?.Plan) ? me.Plan : "";
    const plan = planRaw ?
    planRaw.charAt(0).toUpperCase() + planRaw.slice(1).toLowerCase() :
    "Ollama Cloud";

    const limits = data?.limits && isObject(data.limits) ? data.limits : {};

    // `usage` is a 0..1 ratio (1.0 = limit reached), so convert to a 0..100 bar.
    // Deliberately no absolute `remaining`: QuotaTable reads remainingPercentage.
    const ratioQuota = (usageRatio, resetAt = null) => {
      const ratio = Math.max(0, Math.min(1, Number(usageRatio) || 0));
      const usedPct = Math.round(ratio * 100);
      return { used: usedPct, total: 100, remainingPercentage: 100 - usedPct, resetAt, unlimited: false };
    };

    const monthlyResetAt = planRaw.toLowerCase() === "free" && me?.CreatedAt ?
    nextMonthlyResetFromSignup(me.CreatedAt) :
    null;

    const quotas = {};
    for (const [key, label] of Object.entries(OLLAMA_LIMIT_WINDOWS)) {
      const raw = limits[key]?.usage;
      if (raw === undefined || raw === null) continue;
      const ratio = Number(raw);
      if (Number.isNaN(ratio)) continue;
      quotas[label] = ratioQuota(ratio, key === "monthly" ? monthlyResetAt : null);
    }

    if (Object.keys(quotas).length === 0) {
      const spend = await collectOllamaSpend(apiKey, data, proxyOptions);
      const pool = OLLAMA_PLAN_POOL_USD[planRaw.toLowerCase()];
      const spent30d = spend["Spent (30d)"]?.total;
      // An estimate: the pool size is not in the API and 30 days is only a
      // proxy for a billing month. The "Spent" rows are the reported figures.
      const estimate = pool && Number.isFinite(spent30d) ?
      { [`Included usage (${plan} · est.)`]: ollamaPoolEstimate(spent30d, pool) } :
      {};
      const spendQuotas = { ...estimate, ...spend };
      if (Object.keys(spendQuotas).length > 0) return { plan, quotas: spendQuotas };

      return { plan, message: "Ollama Cloud connected. No usage reported for this period.", quotas: {} };
    }

    return { plan, quotas };
  } catch (error) {
    return { message: `Ollama Cloud error: ${error.message}` };
  }
}

// Monthly usage credits per plan, as published on ollama.com/pricing.
const OLLAMA_PLAN_POOL_USD = { pro: 60, max: 300, team: 1000 };
const OLLAMA_SPEND_RANGES = ["7d", "30d"];

function ollamaPoolEstimate(spentUsd, poolUsd) {
  const used = Math.round(spentUsd * 100) / 100;
  const remainingPercentage = Math.max(0, Math.min(100, Math.round((1 - used / poolUsd) * 100)));
  return { used, total: poolUsd, remainingPercentage, resetAt: null, unlimited: false, isEstimate: true };
}

/** One rolling-spend row, or null when the window is malformed or empty. */
function ollamaSpendQuota(totals) {
  const usd = Number(totals?.usage_usd);
  if (!Number.isFinite(usd) || usd < 0) return null;
  const requestCount = Number(totals?.request_count) || 0;
  if (usd === 0 && requestCount === 0) return null;
  // `used` stays numeric for the shared row helpers; `total` is the spend.
  return { used: 0, total: usd, requestCount, isSpend: true, currency: "USD", resetAt: null };
}

async function fetchOllamaUsageRange(apiKey, range, proxyOptions) {
  try {
    const response = await proxyAwareFetch(`https://ollama.com/api/usage?range=${range}`, {
      headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" }
    }, proxyOptions);
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

/** Fail-open per window; reuses the totals the first usage read already holds. */
async function collectOllamaSpend(apiKey, firstData, proxyOptions) {
  const rows = await Promise.all(OLLAMA_SPEND_RANGES.map(async (range) => {
    const data = firstData?.range === range ?
    firstData :
    await fetchOllamaUsageRange(apiKey, range, proxyOptions);
    return [`Spent (${range})`, ollamaSpendQuota(data?.totals)];
  }));
  return Object.fromEntries(rows.filter(([, quota]) => quota !== null));
}

/**
 * GLM Coding Plan usage (international + China regions)
 */
export async function getGlmUsage(apiKey, provider, proxyOptions = null) {
  if (!apiKey) {
    return { message: "GLM API key not available." };
  }

  const region = provider === "glm-cn" ? "china" : "international";
  const quotaUrl = GLM_QUOTA_URLS[region];

  try {
    const response = await proxyAwareFetch(quotaUrl, {
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: "application/json"
      }
    }, proxyOptions);

    if (!response.ok) {
      if (response.status === 401) {
        return { message: "GLM API key invalid or expired." };
      }
      return { message: `GLM quota API error (${response.status}).` };
    }

    const json = await response.json();
    const data = json?.data && isObject(json.data) ? json.data : {};
    const limits = Array.isArray(data.limits) ? data.limits : [];
    const quotas = {};

    for (const limit of limits) {
      if (!limit || limit.type !== "TOKENS_LIMIT") continue;
      const usedPercent = Number(limit.percentage) || 0;
      const resetMs = Number(limit.nextResetTime) || 0;
      const remaining = Math.max(0, 100 - usedPercent);

      quotas["session"] = {
        used: usedPercent,
        total: 100,
        remaining,
        remainingPercentage: remaining,
        resetAt: resetMs > 0 ? new Date(resetMs).toISOString() : null,
        unlimited: false
      };
    }

    const levelRaw = isString(data.level) ? data.level : "";
    const plan = levelRaw ?
    levelRaw.charAt(0).toUpperCase() + levelRaw.slice(1).toLowerCase() :
    "Unknown";

    return { plan, quotas };
  } catch (error) {
    return { message: `GLM error: ${error.message}` };
  }
}

/**
 * Vercel AI Gateway usage — credit balance for the API key
 *
 * Calls GET /v1/credits which returns:
 *   { "balance": "95.50", "total_used": "4.50" }   (USD as decimal strings)
 *
 * We surface this as a single "Balance ($)" quota row so the existing
 * QuotaTable / progress-bar UI can render it. used = total_used,
 * total = balance + total_used (the original credit allotment), so the
 * remaining percentage equals balance / total.
 *
 * Docs: https://vercel.com/docs/ai-gateway/usage
 */
export async function getVercelAiGatewayUsage(apiKey, proxyOptions = null) {
  if (!apiKey) {
    return { message: "Vercel AI Gateway API key not available." };
  }

  try {
    const response = await proxyAwareFetch(VERCEL_AI_GATEWAY_CREDITS_URL, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: "application/json"
      }
    }, proxyOptions);

    if (response.status === 401 || response.status === 403) {
      return { message: "Vercel AI Gateway API key invalid or expired." };
    }

    if (!response.ok) {
      const errorText = await response.text().catch(() => "");
      const trimmed = errorText ? `: ${errorText.slice(0, 200)}` : "";
      return { message: `Vercel AI Gateway credits API error (${response.status})${trimmed}` };
    }

    const data = await response.json();

    // Vercel returns numeric strings; coerce safely.
    const balance = Number(data?.balance) || 0;
    const totalUsed = Number(data?.total_used) || 0;

    // Vercel gives $5/month free credit. The API doesn't return the
    // monthly allocation so we use the known constant as the denominator.
    const MONTHLY_CREDIT = 5;
    const remainingPercentage = balance / MONTHLY_CREDIT * 100;

    if (balance <= 0 && totalUsed <= 0) {
      return {
        plan: "Pay-as-you-go",
        message: "Vercel AI Gateway connected. No credit allocation found (BYOK or unfunded account).",
        quotas: {}
      };
    }

    // "Used (USD)": how much has been spent this month (no fixed cap → unlimited).
    // "Remaining (USD)": balance remaining out of the $5 monthly allocation.
    return {
      plan: "Pay-as-you-go",
      quotas: {
        "Used (USD)": {
          used: totalUsed,
          total: 0,
          remaining: 0,
          remainingPercentage: 100,
          unlimited: true
        },
        "Remaining (USD)": {
          used: balance,
          total: MONTHLY_CREDIT,
          remaining: balance,
          remainingPercentage,
          unlimited: false
        }
      }
    };
  } catch (error) {
    return { message: `Vercel AI Gateway error: ${error.message}` };
  }
}

export async function getQoderUsage(accessToken, proxyOptions = null, providerId = "qoder") {
  if (!accessToken) {
    return { message: "Qoder usage unavailable: no access token" };
  }
  try {
    const response = await proxyAwareFetch(
      U(providerId).url,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: "application/json"
        }
      },
      proxyOptions
    );
    if (!response.ok) {
      return { message: `Qoder connected. Usage fetch returned ${response.status}.` };
    }
    const body = await response.json().catch(() => null);
    if (!body) {
      return { message: "Qoder connected. Usage response was not JSON." };
    }
    // Quota records live under `quotas`; scalar metadata
    // (totalUsagePercentage, isQuotaExceeded, expiresAt) are surfaced as
    // siblings so the dashboard parser doesn't try to render them as rows.
    const userQuota = body.userQuota || {};
    const orgQuota = body.orgResourcePackage || {};
    // Add-on credits (free grants / promos). Qoder emits this block only when
    // the account holds a grant, so gate on total > 0 to keep the no-grant
    // shape unchanged.
    const addOnQuota = body.addOnQuota || {};
    const addOnTotal = Number(addOnQuota.total) || 0;
    // Qoder publishes a single absolute reset timestamp (`expiresAt` in ms);
    // surface it on every quota record as ISO so the table can render
    // "resets at" alongside used/total. 253402214400000 (9999-12-31T00:00:00Z)
    // is Qoder's "never expires" sentinel for open-ended plans.
    const expiresAtMs = Number.isFinite(Number(body.expiresAt)) && Number(body.expiresAt) > 0 ?
    Number(body.expiresAt) :
    null;
    const NO_RESET_SENTINEL_MS = 253402214400000;
    const neverExpires = expiresAtMs === NO_RESET_SENTINEL_MS;
    const resetAt = expiresAtMs && !neverExpires ? new Date(expiresAtMs).toISOString() : null;
    const quotas = {
      user: {
        total: Number(userQuota.total) || 0,
        used: Number(userQuota.used) || 0,
        remaining: Number(userQuota.remaining) || 0,
        unit: userQuota.unit || "credits",
        resetAt,
        neverExpires
      },
      organization: {
        total: Number(orgQuota.total) || 0,
        used: Number(orgQuota.used) || 0,
        remaining: Number(orgQuota.remaining) || 0,
        unit: orgQuota.unit || "credits",
        resetAt,
        neverExpires
      }
    };
    if (addOnTotal > 0) {
      // The add-on block has no expiry of its own; the account-level `expiresAt`
      // describes the plan, not the grants, so leave resetAt unset and link to
      // Qoder's usage page. detailUrl is provider-controlled and rendered as an
      // href, so accept only https URLs.
      const detailUrl = isString(addOnQuota.detailUrl) && /^https:\/\//i.test(addOnQuota.detailUrl.trim()) ?
      addOnQuota.detailUrl.trim() :
      null;
      quotas.addOn = {
        total: addOnTotal,
        used: Number(addOnQuota.used) || 0,
        remaining: Number(addOnQuota.remaining) || 0,
        unit: addOnQuota.unit || "credits",
        resetAt: null,
        neverExpires: false,
        detailUrl
      };
    }
    return {
      quotas,
      totalUsagePercentage: Number(body.totalUsagePercentage) || 0,
      isQuotaExceeded: !!body.isQuotaExceeded,
      expiresAt: expiresAtMs
    };
  } catch (error) {
    return { message: `Qoder connected. Unable to fetch usage: ${error.message}` };
  }
}

/**
 * Aggregate xAI usage from local usageHistory scoped to a connection.
 * xAI does not currently expose a stable usage API for consumer accounts, so
 * the quota view falls back to per-request totals captured by the proxy.
 *
 * Callback boundary (#2255/#2314): history is read through the injected
 * `getUsageHistory({ provider, connectionId, startDate })` callback (bound by the
 * app usage runtime, src/sse/services/usage.js), never by importing app storage.
 * A missing callback or a failed read is reported as an empty 30-day window.
 *
 * @param {string} connectionId
 * @param {{ getUsageHistory?: (filter: { provider: string, connectionId: string, startDate: Date }) => Promise<object[]> }} [ports]
 */
export async function getXaiUsage(connectionId, { getUsageHistory } = {}) {
  const plan = "xAI / Grok Build";
  if (!connectionId) {
    return {
      message: "xAI usage requires a connection id.",
      plan,
      quotas: {}
    };
  }

  let rows = [];
  try {
    if (isFunction(getUsageHistory)) {
      const startDate = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
      const history = await getUsageHistory({ provider: "xai", connectionId, startDate });
      rows = Array.isArray(history) ? history : [];
    }
  } catch {
    rows = [];
  }

  if (rows.length === 0) {
    return {
      message: "No requests recorded for this xAI connection in the last 30 days.",
      plan,
      quotas: {}
    };
  }

  let totalTokens = 0;
  let totalCost = 0;
  const perModel = new Map();
  for (const r of rows) {
    const prompt = Number(r.promptTokens || 0);
    const completion = Number(r.completionTokens || 0);
    const tokens = prompt + completion;
    const cost = Number(r.cost || 0);
    totalTokens += tokens;
    totalCost += cost;
    const bucket = perModel.get(r.model) || { used: 0, cost: 0 };
    bucket.used += tokens;
    bucket.cost += cost;
    perModel.set(r.model, bucket);
  }

  const quotas = {
    "Total tokens (30d)": { used: totalTokens, limit: null, unit: "tokens" },
    "Total spend (30d)": { used: totalCost, limit: null, unit: "usd" }
  };
  for (const [model, agg] of perModel) {
    quotas[`${model} (30d)`] = { used: agg.used, limit: null, unit: "tokens" };
  }
  return {
    message: `Aggregated ${rows.length} request${rows.length === 1 ? "" : "s"} for this xAI connection.`,
    plan,
    quotas
  };
}

export async function getGrokWebUsage() {
  return {
    message: "Grok Web connected. Subscription quota is not exposed by a stable usage API; local request usage is tracked by DurinDoor.",
    quotas: {}
  };
}