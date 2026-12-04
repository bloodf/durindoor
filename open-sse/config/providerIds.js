/**
 * Provider-node id prefixes and the pure predicates over provider ids.
 *
 * Boundary: this module owns only id-shape facts the shared runtime needs. It
 * must not import the app. UI metadata and registry alias resolution
 * (`resolveProviderId`) stay in `src/shared/constants/providers.js`, which
 * re-exports these exact bindings.
 * @module open-sse/config/providerIds
 */
import { SYSTEMONE_COMPATIBLE_PREFIX } from "./systemone.js";
import { isString } from "../utils/typeChecks.js";

export const OPENAI_COMPATIBLE_PREFIX = "openai-compatible-";
export const ANTHROPIC_COMPATIBLE_PREFIX = "anthropic-compatible-";
export const CUSTOM_EMBEDDING_PREFIX = "custom-embedding-";

export function isOpenAICompatibleProvider(providerId) {
  return isString(providerId) && providerId.startsWith(OPENAI_COMPATIBLE_PREFIX);
}

export function isAnthropicCompatibleProvider(providerId) {
  return isString(providerId) && providerId.startsWith(ANTHROPIC_COMPATIBLE_PREFIX);
}

export function isLocalOllamaProvider(providerId) {
  return providerId === "ollama-local";
}

export function isCustomEmbeddingProvider(providerId) {
  return isString(providerId) && providerId.startsWith(CUSTOM_EMBEDDING_PREFIX);
}

export { SYSTEMONE_COMPATIBLE_PREFIX };

export function isSystemoneCompatibleProvider(providerId) {
  return isString(providerId) && providerId.startsWith(SYSTEMONE_COMPATIBLE_PREFIX);
}
