import { isString } from "./typeChecks.js";
import { getProviderByAlias, resolveProviderId } from "../constants/providers.js";

/** Canonical provider/node identity; node prefixes are caller-supplied, never guessed. */
export function canonicalVisibilityProvider(provider, nodes = []) {
  if (!isString(provider)) return "";
  const value = provider.trim();
  const node = nodes.find((entry) => entry.id === value || entry.prefix === value);
  return node?.id || resolveProviderId(value);
}

/** @returns {string[]} Trimmed, deduplicated canonical ids. Accepts an array or Set. */
export function normalizeCombosOnlyProviders(values, nodes = []) {
  const entries = values instanceof Set ? [...values] : values;
  return [...new Set((Array.isArray(entries) ? entries : [])
    .filter((value) => isString(value) && value.trim())
    .map((value) => canonicalVisibilityProvider(value, nodes)))];
}

export function isProviderCombosOnly(provider, settings, nodes = []) {
  return normalizeCombosOnlyProviders(settings?.combosOnlyProviders, nodes)
    .includes(canonicalVisibilityProvider(provider, nodes));
}

/** Strip only a qualifier naming this provider. Vendor slashes remain model data. */
export function normalizeVisibilityModelId(provider, modelId, nodes = []) {
  const slash = modelId.indexOf("/");
  const qualifier = slash > 0 ? modelId.slice(0, slash) : "";
  const recognized = getProviderByAlias(qualifier) || nodes.some((node) => node.id === qualifier || node.prefix === qualifier);
  if (recognized && canonicalVisibilityProvider(qualifier, nodes) === canonicalVisibilityProvider(provider, nodes)) {
    return modelId.slice(slash + 1);
  }
  return modelId;
}

/**
 * PATCH /api/settings body key for one provider-scoped default change (#2718):
 * `{ combosOnlyProviderChange: { provider: string, enabled: boolean } }`.
 * The server merges it against the stored list inside the settings transaction,
 * so concurrent changes to different providers cannot overwrite each other.
 * It is a command, never a stored setting.
 */
export const COMBOS_ONLY_PROVIDER_CHANGE_KEY = "combosOnlyProviderChange";
const MAX_PROVIDER_ID_LENGTH = 256;

/**
 * Validate a provider-default change command.
 * @returns {{ provider: string, enabled: boolean } | null} null when malformed:
 *   not a plain object, extra keys, empty/oversized provider, or non-boolean enabled.
 */
export function parseCombosOnlyProviderChange(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const keys = Object.keys(value);
  if (keys.length !== 2 || !keys.includes("provider") || !keys.includes("enabled")) return null;
  if (!isString(value.provider) || typeof value.enabled !== "boolean") return null;
  const provider = value.provider.trim();
  if (!provider || provider.length > MAX_PROVIDER_ID_LENGTH) return null;
  return { provider, enabled: value.enabled };
}

/**
 * Apply one change to a stored combosOnlyProviders list. Entries for other providers
 * keep their stored spelling and order; enabling an already-enabled provider and
 * disabling an absent one return the list unchanged (idempotent).
 * @returns {string[]}
 */
export function applyCombosOnlyProviderChange(values, { provider, enabled }, nodes = []) {
  const entries = (Array.isArray(values) ? values : []).filter((value) => isString(value) && value.trim());
  const canonical = canonicalVisibilityProvider(provider, nodes);
  const matches = (entry) => canonicalVisibilityProvider(entry, nodes) === canonical;
  if (!enabled) return entries.filter((entry) => !matches(entry));
  return entries.some(matches) ? entries : [...entries, canonical];
}
