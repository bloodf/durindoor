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
