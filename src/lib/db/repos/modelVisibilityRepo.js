import { isBoolean, isString } from "../../../shared/utils/typeChecks.js";
import { makeKv } from "../helpers/kvStore.js";
import { getProviderNodes } from "./nodesRepo.js";
import { canonicalVisibilityProvider, normalizeVisibilityModelId } from "../../../shared/utils/providerCombosOnly.js";
import { normalizeVisibilityMode } from "../../../shared/utils/modelVisibility.js";

const visibility = makeKv("modelVisibility");

/** Read explicit source-shaped records only. Missing providers have no persisted defaults. */
export async function getProviderModelVisibility(provider) {
  const nodes = await getProviderNodes();
  return visibility.get(canonicalVisibilityProvider(provider, nodes), {});
}

export async function getModelVisibility(provider, modelId) {
  const nodes = await getProviderNodes();
  const records = await visibility.get(canonicalVisibilityProvider(provider, nodes), {});
  const id = normalizeVisibilityModelId(provider, modelId, nodes);
  return Object.hasOwn(records, id) ? records[id] : null;
}

/**
 * Atomically merge explicit visibility for modelIds. A supplied valid visibilityMode wins
 * over legacy isHidden; invalid supplied modes throw. Scoped writes change only that
 * modality. Global writes leave all modality overrides intact. No disabled-model writes.
 */
export async function setProviderModelVisibility(provider, modelIds, patch, { modality } = {}) {
  if (!isString(provider) || !provider.trim() || !Array.isArray(modelIds) || modelIds.some((id) => !isString(id) || !id)) {
    throw new TypeError("Invalid provider or modelIds");
  }
  if (modality !== undefined && (!isString(modality) || !modality.trim())) throw new TypeError("Invalid modality");
  const supplied = Object.hasOwn(patch, "visibilityMode");
  const mode = supplied ? normalizeVisibilityMode(patch.visibilityMode)
    : isBoolean(patch.isHidden) ? (patch.isHidden ? "hidden" : "visible") : null;
  if (!mode) throw new TypeError("Invalid visibilityMode");
  const nodes = await getProviderNodes();
  const key = canonicalVisibilityProvider(provider, nodes);
  return visibility.update(key, (current) => {
    const records = { ...current };
    for (const id of modelIds) {
      const modelId = normalizeVisibilityModelId(provider, id, nodes);
      const existing = Object.hasOwn(records, modelId) ? records[modelId] : undefined;
      const row = { ...existing };
      if (modality !== undefined) {
        row.visibilityModalities = { ...row.visibilityModalities, [modality]: mode };
        row.hiddenModalities = { ...row.hiddenModalities };
        if (mode === "hidden") row.hiddenModalities[modality] = true;
        else delete row.hiddenModalities[modality];
        if (Object.keys(row.hiddenModalities).length === 0) delete row.hiddenModalities;
      } else {
        row.visibilityMode = mode;
        if (mode === "hidden") row.isHidden = true;
        else delete row.isHidden;
      }
      Object.defineProperty(records, modelId, { value: row, enumerable: true, configurable: true, writable: true });
    }
    return records;
  });
}
