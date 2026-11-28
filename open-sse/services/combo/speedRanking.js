import { SPEED_MODE, getModelSpeed, markModelProbed, wasProbedRecently } from "../modelSpeed.js";

// Defer the existing parser's routing dependencies until a caller needs it.
async function resolveDefaultModel(model) {
  const { parseModel } = await import("../model.js");
  return parseModel(model);
}

// Tiers for the "fastest" strategy, in the order they are tried.
const SPEED_TIER = {
  PROBE: 0,       // unmeasured and not tried recently: gets a test turn
  MEASURED: 1,    // fastest first, but close speeds keep the combo order
  PROBED: 2,      // had its test turn but no speed yet (short reply or error)
  UNRESOLVED: 3,  // not a provider/model (e.g. a nested combo)
};

// Speeds within this fraction of the fastest count as a tie, and the combo order
// breaks it. Small gaps are measuring noise, so a lower-listed model only jumps
// ahead when it is clearly faster.
const SPEED_CLOSE_MARGIN = 0.2;

// Measured models are in combo order. Repeatedly take the highest-listed model
// within the margin of the fastest one left.
function orderMeasuredBySpeed(measured) {
  const left = [...measured];
  const ordered = [];
  while (left.length > 0) {
    const fastest = Math.max(...left.map((r) => r.tps));
    const next = left.findIndex((r) => r.tps >= fastest * (1 - SPEED_CLOSE_MARGIN));
    ordered.push(...left.splice(next, 1));
  }
  return ordered;
}

/**
 * Order models for the "fastest" strategy. Never drops a model (fallback intact).
 * Also reserves the test turn of the first untested model (see below).
 * @param {string[]} models - Array of model strings
 * @param {Function} [resolveModel] - (modelStr) => {provider, model} (sync or async)
 * @param {string} [mode] - SPEED_MODE of the request; only speeds of that mode are compared
 * @returns {Promise<{ model: string, tps: number|null, tier: number, info: Object|null }[]>}
 */
export async function rankModelsBySpeed(models, resolveModel = resolveDefaultModel, mode = SPEED_MODE.STREAM) {
  if (!Array.isArray(models)) return [];

  // Promise.all keeps combo order.
  const infos = await Promise.all(models.map(async (model) => {
    try { return await resolveModel(model); } catch { return null; }
  }));

  // No await from here until the reservation: parallel requests can't both see
  // the same untested model as free, so each one tests a different model.
  const ranked = models.map((model, i) => {
    const info = infos[i];
    if (!info?.provider || !info?.model) return { model, tier: SPEED_TIER.UNRESOLVED, tps: null, info: null };
    const tps = getModelSpeed(info.provider, info.model, mode);
    let tier = SPEED_TIER.MEASURED;
    if (tps === null) tier = wasProbedRecently(info.provider, info.model, mode) ? SPEED_TIER.PROBED : SPEED_TIER.PROBE;
    return { model, tier, tps, info };
  });
  const probe = ranked.find((r) => r.tier === SPEED_TIER.PROBE);
  if (probe) markModelProbed(probe.info.provider, probe.info.model, mode);

  const inTier = (tier) => ranked.filter((r) => r.tier === tier);
  return [
    ...inTier(SPEED_TIER.PROBE),
    ...orderMeasuredBySpeed(inTier(SPEED_TIER.MEASURED)),
    ...inTier(SPEED_TIER.PROBED),
    ...inTier(SPEED_TIER.UNRESOLVED),
  ];
}
