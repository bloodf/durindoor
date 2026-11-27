import { getProviderNodes, getSettings } from "@/lib/localDb";
import { makeKv } from "@/lib/db/helpers/kvStore.js";
import { canonicalVisibilityProvider, normalizeVisibilityModelId } from "@/shared/utils/providerCombosOnly.js";
import { isBlockedFromDirectUse, isHiddenForModality } from "@/shared/utils/modelVisibility.js";

const requests = new WeakMap();

/** One lazy visibility snapshot shared by direct, rerouted and nested attempts. */
export function getRequestVisibilitySnapshot(request, settings) {
  if (request && requests.has(request)) return requests.get(request);
  let loaded;
  const snapshot = {
    then(resolve, reject) {
      loaded ||= Promise.all([
        makeKv("modelVisibility").getAll(),
        settings || getSettings(),
      ]).then(async ([records, currentSettings]) => {
        const hasRules = Object.keys(records).length > 0 || currentSettings?.combosOnlyProviders?.length > 0;
        const nodes = hasRules ? await getProviderNodes() : [];
        return { records, nodes, settings: currentSettings };
      });
      return loaded.then(resolve, reject);
    },
  };
  if (request) requests.set(request, snapshot);
  return snapshot;
}

/** Normalize identities only; precedence belongs to the foundation resolver. */
export function createModelVisibilityLookup({ records, nodes = [], settings }, modality = "chat") {
  const normalized = new Map();
  for (const [provider, models] of Object.entries(records)) {
    const key = canonicalVisibilityProvider(provider, nodes);
    const rows = normalized.get(key) || new Map();
    for (const [model, flags] of Object.entries(models)) {
      rows.set(normalizeVisibilityModelId(provider, model, nodes), flags);
    }
    normalized.set(key, rows);
  }
  const options = (provider, model) => ({
    provider, settings, nodes, modality,
    flags: normalized.get(canonicalVisibilityProvider(provider, nodes))?.get(normalizeVisibilityModelId(provider, model, nodes)),
  });
  return {
    isBlockedFromDirectUse: (provider, model) => isBlockedFromDirectUse(options(provider, model)),
    isHiddenInCombo: (provider, model) => isHiddenForModality(options(provider, model)),
  };
}
