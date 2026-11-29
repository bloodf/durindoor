import { isNumber } from "../../../shared/utils/typeChecks.js";
import { getAdapter } from "../driver.js";
import { parseJson, stringifyJson } from "../helpers/jsonCol.js";
import { makeKv } from "../helpers/kvStore.js";
import { isValidNativePricing, NATIVE_PRICING_UNITS } from "../../../shared/utils/nativePricing.js";

const pricingKv = makeKv("pricing");
const CACHE_TTL_MS = 5000;
const EDITABLE_PRICING_FIELDS = new Set([
  "input",
  "output",
  "cached",
  "reasoning",
  "cache_creation",
]);

let cache = { value: null, expiresAt: 0 };

function invalidate() {
  cache = { value: null, expiresAt: 0 };
}

export async function getUserPricing() {
  return await pricingKv.getAll();
}

function editableTokenRates(pricing) {
  return Object.fromEntries(
    Object.entries(pricing).filter(([key]) => EDITABLE_PRICING_FIELDS.has(key))
  );
}

function editableRates(pricing) {
  const result = editableTokenRates(pricing);
  if (Object.hasOwn(pricing, "native")) {
    if (!isValidNativePricing(pricing.native)) throw new TypeError("Invalid native pricing: expected one supported unit and finite nonnegative USD rate");
    result.native = { ...pricing.native };
  }
  return result;
}

function mergeCurrentPricing(defaultPricing, customPricing) {
  const customRates = editableRates(customPricing);
  return defaultPricing ? { ...defaultPricing, ...customRates } : customRates;
}

export async function getPricing() {
  const now = Date.now();
  if (cache.value && cache.expiresAt > now) return cache.value;

  const userPricing = await getUserPricing();
  const { PROVIDER_PRICING, getPricingForModel: resolveConst } = await import("open-sse/providers/pricing.js");
  const merged = {};

  for (const [provider, models] of Object.entries(PROVIDER_PRICING)) {
    merged[provider] = { ...models };
    if (userPricing[provider]) {
      for (const [model, pricing] of Object.entries(userPricing[provider])) {
        merged[provider][model] = mergeCurrentPricing(
          merged[provider][model],
          pricing
        );
      }
    }
  }

  for (const [provider, models] of Object.entries(userPricing)) {
    if (!merged[provider]) merged[provider] = {};
    for (const [model, pricing] of Object.entries(models)) {
      if (!merged[provider][model]) {
        merged[provider][model] = mergeCurrentPricing(resolveConst(provider, model), pricing);
      }
    }
  }

  cache = { value: merged, expiresAt: now + CACHE_TTL_MS };
  return merged;
}

// Resolve rates and their origin together so the ledger never pairs a price
// with a later override read. Existing callers still receive only the rates.
export async function resolvePricingForModel(provider, model) {
  if (!model) return null;
  const userPricing = await getUserPricing();
  let overrideModel = model;
  let customPricing = provider ? userPricing[provider]?.[model] : null;
  // An override on the exact annotated id wins; otherwise "model(xhigh)" takes
  // the override saved on its base id (decolua/9router#4635).
  const { stripThinkingSuffix } = await import("open-sse/translator/concerns/thinkingSuffix.js");
  const baseModel = stripThinkingSuffix(model, provider);
  if (!customPricing && baseModel !== model) {
    customPricing = userPricing[provider]?.[baseModel];
    if (customPricing) overrideModel = baseModel;
  }
  // Kiro GPT-5.6 synthetic variants (#2596): a user override saved on the bare
  // tier (e.g. kiro["gpt-5.6-sol"]) must also cover its `-thinking`/`-agentic`
  // variants. Scoped to kiro/kr so other providers' `*-thinking` keys are exact.
  const kiroVariants = await import("open-sse/providers/models/kiroVariants.js");
  if (!customPricing && kiroVariants.isKiroFamilyProvider(provider)) {
    const { stripKiroSyntheticSuffixes } = kiroVariants;
    const canonical = stripKiroSyntheticSuffixes(baseModel);
    if (canonical !== baseModel) {
      customPricing = userPricing[provider]?.[canonical];
      if (customPricing) overrideModel = canonical;
    }
  }
  const { canonicalModelId, getPricingForModel: resolveConst } = await import("open-sse/providers/pricing.js");
  const defaultPricing = resolveConst(provider, model);
  if (!customPricing) {
    const canonical = canonicalModelId(provider, baseModel);
    if (canonical !== baseModel) {
      customPricing = userPricing[provider]?.[canonical];
      if (customPricing) overrideModel = canonical;
    }
  }
  const overrides = customPricing ? editableTokenRates(customPricing) : {};
  const pricing = Object.keys(overrides).length ? { ...defaultPricing, ...overrides } : defaultPricing;
  if (!pricing) return null;
  const provenance = {
    source: Object.keys(overrides).length ? "override" : "builtin",
    unit: "USD_per_million_tokens",
    provider,
    model,
    rates: { ...pricing },
  };
  if (Object.keys(overrides).length) {
    provenance.overrideModel = overrideModel;
    provenance.overrides = overrides;
  }
  return { pricing, provenance };
}

export async function getPricingForModel(provider, model) {
  return (await resolvePricingForModel(provider, model))?.pricing ?? null;
}

/** Exact provider/model native tariff; no alias, prefix, token or vendor fallback. */
export async function resolveNativePricing(provider, model, modality, nativeUnits) {
  if (!provider || !model || !modality) return null;
  const configured = (await getUserPricing())[provider]?.[model]?.native;
  if (configured === undefined) return null;
  if (!isValidNativePricing(configured)) throw new TypeError("Invalid stored native pricing");
  const spec = NATIVE_PRICING_UNITS[configured.unit];
  const quantity = nativeUnits?.[spec.quantity];
  if (!spec.modalities.includes(modality)) return null;
  if (quantity === undefined) {
    return { cost: null, split: null, costStatus: "unknown", costSource: "unavailable" };
  }
  if (!isNumber(quantity) || !Number.isFinite(quantity) || quantity < 0 ||
      (spec.integer && !Number.isInteger(quantity))) throw new TypeError("Invalid native pricing quantity");
  const cost = quantity * configured.rate;
  if (!Number.isFinite(cost)) throw new TypeError("Native pricing cost overflow");
  return {
    cost, split: null, costStatus: "estimated", costSource: "native-pricing",
    pricing: { source: "override", currency: "USD", unit: configured.unit, rate: configured.rate,
      quantity, quantityField: spec.quantity, provider, model, overrideModel: model },
  };
}

// Atomic merge inside transaction (per-provider read-modify-write)
export async function updatePricing(pricingData) {
  const db = await getAdapter();
  db.transaction(() => {
    for (const [provider, models] of Object.entries(pricingData)) {
      const row = db.get(`SELECT value FROM kv WHERE scope = 'pricing' AND key = ?`, [provider]);
      const current = row ? (parseJson(row.value, {}) || {}) : {};
      const merged = { ...current };
      for (const [model, pricing] of Object.entries(models)) {
        const next = { ...current[model], ...editableRates(pricing) };
        if (next.modelsDev) {
          next.modelsDev = { ...next.modelsDev };
          for (const key of Object.keys(editableRates(pricing))) delete next.modelsDev[key];
        }
        merged[model] = next;
      }
      db.run(
        `INSERT INTO kv(scope, key, value) VALUES('pricing', ?, ?) ON CONFLICT(scope, key) DO UPDATE SET value = excluded.value`,
        [provider, stringifyJson(merged)]
      );
    }
  });
  invalidate();
  return await getUserPricing();
}

export async function resetPricing(provider, model) {
  if (!provider) return await getUserPricing();
  const db = await getAdapter();
  db.transaction(() => {
    if (!model) {
      db.run(`DELETE FROM kv WHERE scope = 'pricing' AND key = ?`, [provider]);
      return;
    }
    const row = db.get(`SELECT value FROM kv WHERE scope = 'pricing' AND key = ?`, [provider]);
    const current = row ? (parseJson(row.value, {}) || {}) : {};
    delete current[model];
    if (Object.keys(current).length === 0) {
      db.run(`DELETE FROM kv WHERE scope = 'pricing' AND key = ?`, [provider]);
    } else {
      db.run(
        `INSERT INTO kv(scope, key, value) VALUES('pricing', ?, ?) ON CONFLICT(scope, key) DO UPDATE SET value = excluded.value`,
        [provider, stringifyJson(current)]
      );
    }
  });
  invalidate();
  return await getUserPricing();
}

export async function resetAllPricing() {
  await pricingKv.clear();
  invalidate();
  return {};
}

/** Called inside the importer transaction. Preserve manual rates and outer metadata. */
export function writeImportedPricing(db, provider, models) {
  const row = db.get("SELECT value FROM kv WHERE scope = 'pricing' AND key = ?", [provider]);
  const current = row ? parseJson(row.value, {}) : {};
  for (const model of models) {
    if (!model.pricing) continue;
    const previous = current[model.id] || {};
    const next = { ...previous };
    const imported = {};
    for (const [key, value] of Object.entries(model.pricing)) {
      if (!Object.hasOwn(previous, key) || previous[key] === previous.modelsDev?.[key]) {
        next[key] = value;
        imported[key] = value;
      }
    }
    next.modelsDev = { ...previous.modelsDev, ...imported };
    current[model.id] = next;
  }
  db.run(`INSERT INTO kv(scope, key, value) VALUES('pricing', ?, ?)
    ON CONFLICT(scope, key) DO UPDATE SET value = excluded.value`, [provider, stringifyJson(current)]);
}

export function invalidatePricingCache() { invalidate(); }
