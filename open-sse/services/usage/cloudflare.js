import { proxyAwareFetch } from "../../utils/proxyFetch.js";
import { toFiniteNumber } from "./shared.js";
import { isNumber, isString } from "../../../src/shared/utils/typeChecks.js";

const GRAPHQL_URL = "https://api.cloudflare.com/client/v4/graphql";
const DAILY_ALLOCATION = 10_000;

/** Fetch account-scoped Workers AI analytics against the daily free neuron allocation.
 * The allocation is a reference, not a spending cap; analytics may be delayed or sampled.
 */
export async function getCloudflareUsage(apiKey, providerSpecificData, proxyOptions = null) {
  const accountId = providerSpecificData?.accountId;
  if (!isString(accountId) || !accountId.trim()) return { message: "Missing Cloudflare Account ID" };
  if (!isString(apiKey) || !apiKey.trim()) return { message: "No Cloudflare API token available" };

  const now = new Date();
  const start = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const since = new Date(start).toISOString();
  const resetAt = new Date(start + 86400000).toISOString();
  const query = `query WorkersAiUsage($accountTag: string!, $since: Time!) {
    viewer { accounts(filter: { accountTag: $accountTag }) {
      aiInferenceAdaptiveGroups(filter: { datetime_geq: $since }, limit: 1) {
        count sum { totalNeurons }
      }
    } }
  }`;

  try {
    const response = await proxyAwareFetch(GRAPHQL_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ query, variables: { accountTag: accountId, since } }),
      signal: AbortSignal.timeout(15000),
    }, proxyOptions);
    if (!response.ok) return { message: `Cloudflare analytics error: ${response.status}` };
    const data = await response.json();
    if (data.errors?.length) return { message: "Cloudflare analytics unavailable" };
    const groups = data?.data?.viewer?.accounts?.[0]?.aiInferenceAdaptiveGroups;
    const validNumber = (value) => (isNumber(value) || (isString(value) && value.trim())) && Number.isFinite(Number(value)) && Number(value) >= 0;
    if (!Array.isArray(groups) || groups.some((group) => !validNumber(group?.sum?.totalNeurons) || !validNumber(group?.count))) {
      return { message: "Cloudflare analytics data unavailable" };
    }
    const used = groups.reduce((sum, group) => sum + toFiniteNumber(group.sum.totalNeurons), 0);
    const requests = groups.reduce((sum, group) => sum + toFiniteNumber(group.count), 0);
    return {
      plan: "Workers AI · daily free allocation",
      requests,
      resetDate: resetAt,
      quotas: { neurons: {
        name: "Daily free allocation", used, total: DAILY_ALLOCATION, unit: "neurons", unlimited: false,
        remainingPercentage: Math.max(0, Math.round(((DAILY_ALLOCATION - used) / DAILY_ALLOCATION) * 100)),
        resetAt,
      } },
    };
  } catch {
    return { message: "Failed to fetch Cloudflare usage" };
  }
}
