import { extractApiCapabilities } from "../../../open-sse/services/modelMetadata.js";
import { isRecord, isString } from "../../shared/utils/typeChecks.js";
import { resolveModelsDevProviderId } from "./providerMap.js";

const optionalString = (value) => isString(value) && value.trim() ? value : null;

/**
 * Normalize one models.dev row without I/O or persistence. Prices are dollars
 * per million tokens, already in pricingRepo units; they are not live quotes.
 * Shared metadata capability names and bounded limits are reused. Only the
 * models.dev fields are projected, so unrelated API hints cannot override them.
 * Missing tool_call stays unknown; explicit false remains false.
 */
export function normalizeModel(entry) {
  if (!isRecord(entry) || !isString(entry.id) || !entry.id.trim() ||
    entry.id.includes("|") || entry.id.length > 512) return null;

  const limit = isRecord(entry.limit) ? entry.limit : {};
  const modalities = isRecord(entry.modalities) ? entry.modalities : {};
  const numericLimits = {};
  if (Number.isSafeInteger(limit.context)) numericLimits.context = limit.context;
  if (Number.isSafeInteger(limit.output)) numericLimits.output = limit.output;
  const extracted = extractApiCapabilities({
    modalities,
    reasoning: entry.reasoning === true,
    tool_call: entry.tool_call,
    limit: numericLimits,
  });
  const caps = {};
  for (const key of ["vision", "pdf", "audioInput", "videoInput", "imageOutput", "audioOutput", "reasoning"]) {
    caps[key] = extracted[key] === true;
  }
  for (const key of ["tools", "contextWindow", "maxOutput"]) {
    if (extracted[key] !== undefined) caps[key] = extracted[key];
  }

  let pricing = null;
  if (isRecord(entry.cost)) {
    const prices = {};
    for (const [source, target] of [["input", "input"], ["output", "output"],
      ["cache_read", "cached"], ["cache_write", "cache_creation"]]) {
      const value = entry.cost[source];
      if (Number.isFinite(value) && value >= 0) prices[target] = value;
    }
    if (Object.keys(prices).length) pricing = prices;
  }
  return {
    id: entry.id,
    name: optionalString(entry.name) ?? entry.id,
    family: optionalString(entry.family),
    releaseDate: optionalString(entry.release_date),
    lastUpdated: optionalString(entry.last_updated),
    caps,
    pricing,
  };
}

/**
 * Resolve ordered provider identities against a caller-supplied catalog.
 * Unknown providers return null models; a recognized empty provider returns {}.
 * Explicit model ids are preserved; a missing id uses its catalog key. Invalid
 * explicit ids are rejected. Results are keyed by that same normalized identity.
 * This is metadata only: selected membership stays in aliasRepo/custom model
 * APIs, overrides in modelCapabilityOverridesRepo, prices in pricingRepo.
 */
export function normalizeProviderModels(catalog, providerKeys) {
  const missing = { modelsDevId: null, providerName: null, models: null };
  if (!isRecord(catalog)) return missing;
  const ids = Object.keys(catalog).filter((id) => isRecord(catalog[id]) && id.trim());
  const keys = Array.isArray(providerKeys) ? providerKeys : [providerKeys];
  let modelsDevId = null;
  for (const key of keys) {
    modelsDevId = resolveModelsDevProviderId(key, ids);
    if (modelsDevId) break;
  }
  if (!modelsDevId) return missing;
  const provider = catalog[modelsDevId];
  const models = {};
  if (isRecord(provider.models)) {
    for (const [id, raw] of Object.entries(provider.models)) {
      if (!isRecord(raw)) continue;
      const model = normalizeModel({ id, ...raw });
      if (model) Object.defineProperty(models, model.id, {
        value: model, enumerable: true, writable: true, configurable: true,
      });
    }
  }
  return { modelsDevId, providerName: optionalString(provider.name) ?? modelsDevId, models };
}

export { getCatalog, getProviderModels } from "./service.js";
