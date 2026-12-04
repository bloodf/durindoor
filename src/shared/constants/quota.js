/**
 * Compatibility facade: the canonical provider-quota vocabulary now lives in
 * open-sse/config/quotaVocabulary.js (core). Re-exporting keeps the same module
 * instance, so frozen-object identity and every value/order are unchanged.
 */
export * from "../../../open-sse/config/quotaVocabulary.js";
