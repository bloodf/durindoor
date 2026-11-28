import { fetchReadWithTimeout } from "./shared.js";
import { GlmResetCardsError } from "./glmResetCards.js";
import { isString } from "../../../src/shared/utils/typeChecks.js";

/**
 * Consume exactly one freshly validated card (frozen decolua/9router #5269).
 * No transport replay/fallback, credential refresh or provider error disclosure.
 * A rejected/malformed/timeout response cannot prove that a card was unused.
 */
export async function redeemGlmResetCard(apiKey, card, proxyOptions = null) {
  if (!isString(apiKey) || !apiKey.trim()) throw new GlmResetCardsError("missing_credential", "GLM credential not available.", 401);
  if (!card || !["FIVE_HOUR", "WEEK"].includes(card.type) ||
      !(Number.isSafeInteger(card.recordId) || (isString(card.recordId) && card.recordId.trim() && card.recordId.length <= 512)) ||
      !Number.isFinite(Date.parse(card.expiresAt)) || Date.parse(card.expiresAt) <= Date.now()) {
    throw new GlmResetCardsError("invalid_card", "Select an available, unexpired GLM reset card.", 400);
  }
  try {
    const { response, body } = await fetchReadWithTimeout("https://api.z.ai/api/biz/customer-package-reset/use", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({ targetType: "PERSONAL", resetType: card.type, recordId: card.recordId, requestId: crypto.randomUUID() }),
      redirect: "error", strictTls: true, cache: "no-store", forceFreshSocket: true, noTransportReplay: true,
    }, (response) => response.json(), 15000, proxyOptions);
    if (response.ok && body?.success === true && [0, 200].includes(body.code)) return { reset: true, uncertain: false };
  } catch { /* A delivered mutation may have lost its response. Never replay. */ }
  throw new GlmResetCardsError("unknown_outcome", "Reset outcome is unknown. Refresh inventory and check the Z.ai dashboard before using another card.", 502);
}
