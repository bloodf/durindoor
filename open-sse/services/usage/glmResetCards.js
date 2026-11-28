import { fetchReadWithTimeout } from "./shared.js";
import { isString } from "../../../src/shared/utils/typeChecks.js";

// Frozen upstream #5269 supports international GLM only. Never derive this
// credential-bearing URL from request parameters or connection metadata.
const INVENTORY_URL = "https://api.z.ai/api/biz/customer-package-reset/list?targetType=PERSONAL";

/** Fixed, public failure details. Upstream bodies and transport errors are private. */
export class GlmResetCardsError extends Error {
  constructor(code, message, status = 502) {
    super(message);
    this.name = "GlmResetCardsError";
    this.code = code;
    this.status = status;
  }
}

function providerError(status) {
  if (status === 401) return new GlmResetCardsError("unauthorized", "GLM credential invalid or expired.", 401);
  if (status === 403) return new GlmResetCardsError("permission_denied", "GLM reset-card permission denied.", 403);
  if (status === 404) return new GlmResetCardsError("unavailable", "GLM reset-card inventory unavailable.", 404);
  if (status === 429) return new GlmResetCardsError("rate_limited", "GLM reset-card rate limit reached.", 429);
  return new GlmResetCardsError("provider_error", "GLM reset-card API rejected the request.");
}

function malformed() {
  return new GlmResetCardsError("malformed", "Invalid GLM reset-card inventory.");
}

function expiryTime(value) {
  const match = isString(value) && value.trim().match(/^(\d{4}-\d{2}-\d{2})[ T]([01]\d|2[0-3]):([0-5]\d):([0-5]\d)(\.\d{1,6})?(Z|[+-](?:[01]\d|2[0-3]):?[0-5]\d)?$/);
  if (!match) throw malformed();
  const day = new Date(`${match[1]}T00:00:00Z`);
  if (!Number.isFinite(day.getTime()) || day.toISOString().slice(0, 10) !== match[1]) throw malformed();
  // The upstream list's timezone-less dates are Beijing time, independent of HOME/TZ.
  const time = Date.parse(`${match[1]}T${match[2]}:${match[3]}:${match[4]}${match[5] || ""}${match[6] || "+08:00"}`);
  if (!Number.isFinite(time)) throw malformed();
  return time;
}

/**
 * Read international GLM's PERSONAL reset-card inventory without consuming cards.
 * Uses the connection-selected proxy unchanged and a fixed HTTPS origin with
 * redirects refused. Empty inventory is success; unavailable, auth, permission,
 * transport and malformed replies remain failures rather than fabricated zeroes.
 * Only eligible, unexpired card identities/types/ISO expiries leave this helper.
 * No credential refresh, retries at this layer, cache, mutation or logging occurs.
 * @param {string} apiKey Existing stored coding-plan credential.
 * @param {object|null} proxyOptions Resolved connection egress policy.
 * @returns {Promise<{availableCount: number, cards: Array<{recordId: string|number, type: string, expiresAt: string}>}>}
 */
export async function getGlmResetCards(apiKey, proxyOptions = null) {
  if (!isString(apiKey) || !apiKey.trim()) {
    throw new GlmResetCardsError("missing_credential", "GLM credential not available.", 401);
  }
  let result;
  try {
    result = await fetchReadWithTimeout(INVENTORY_URL, {
      method: "GET",
      headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json", "Content-Type": "application/json" },
      redirect: "error",
      strictTls: true,
      cache: "no-store",
    }, async (response) => {
      if (!response.ok) return null;
      try { return await response.json(); } catch (error) {
        if (error instanceof SyntaxError) throw malformed();
        throw error;
      }
    }, 15000, proxyOptions);
  } catch (error) {
    if (error instanceof GlmResetCardsError) throw error;
    throw new GlmResetCardsError("transport_error", "GLM reset-card request failed.");
  }
  const { response, body: payload } = result;
  if (!response.ok) throw providerError(response.status);
  if (payload?.success !== true || ![0, 200].includes(payload.code)) {
    if ([401, 403, 404, 429].includes(payload?.code)) throw providerError(payload.code);
    throw malformed();
  }
  if (!Array.isArray(payload.data?.fiveHourResets) || !Array.isArray(payload.data?.weekResets)) throw malformed();
  const now = Date.now();
  const cards = [];
  for (const [bucket, type] of [["fiveHourResets", "FIVE_HOUR"], ["weekResets", "WEEK"]]) {
    for (const item of payload.data[bucket]) {
      if (item?.available !== true) continue;
      if (!Number.isSafeInteger(item.recordId) && !(isString(item.recordId) && item.recordId.trim())) continue;
      const expiry = expiryTime(item.expireTime);
      if (expiry <= now) continue;
      cards.push({ recordId: item.recordId, type, expiresAt: new Date(expiry).toISOString() });
    }
  }
  cards.sort((a, b) => Date.parse(a.expiresAt) - Date.parse(b.expiresAt));
  return { availableCount: cards.length, cards };
}
