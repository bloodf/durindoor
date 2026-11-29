import { isBoolean } from "./typeChecks.js";
import { isProviderCombosOnly } from "./providerCombosOnly.js";

export const MODEL_VISIBILITY = Object.freeze({
  VISIBLE: "visible", COMBOS_ONLY: "combos_only", HIDDEN: "hidden",
});

export function normalizeVisibilityMode(value) {
  return Object.values(MODEL_VISIBILITY).includes(value) ? value : null;
}

export function resolveExplicitVisibility(flags, modality = "chat") {
  const scoped = normalizeVisibilityMode(flags?.visibilityModalities?.[modality]);
  if (scoped) return scoped;
  const global = normalizeVisibilityMode(flags?.visibilityMode);
  if (global) return global;
  const legacyScoped = flags?.hiddenModalities?.[modality];
  if (isBoolean(legacyScoped)) return legacyScoped ? "hidden" : "visible";
  if (isBoolean(flags?.isHidden)) return flags.isHidden ? "hidden" : "visible";
  return null;
}

/**
 * @param {{flags?: object, modality?: string, provider?: string, settings?: object, nodes?: object[]}} options
 * @returns {{mode: 'visible'|'combos_only'|'hidden', source: 'model'|'provider'|'default'}}
 * Explicit false legacy flags mean visible. Provider inheritance is never persisted.
 */
export function resolveEffectiveVisibility({ flags, modality = "chat", provider, settings, nodes = [] } = {}) {
  const explicit = resolveExplicitVisibility(flags, modality);
  if (explicit) return { mode: explicit, source: "model" };
  if (isProviderCombosOnly(provider, settings, nodes)) return { mode: "combos_only", source: "provider" };
  return { mode: "visible", source: "default" };
}

/** Catalog/direct/virtual-auto predicate. Stored combos instead use isHiddenForModality. */
export function isBlockedFromDirectUse(options) {
  return resolveEffectiveVisibility(options).mode !== "visible";
}

export function isHiddenForModality(options) {
  return resolveEffectiveVisibility(options).mode === "hidden";
}
