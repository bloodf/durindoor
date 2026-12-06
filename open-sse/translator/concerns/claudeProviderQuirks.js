/**
 * Single read point for the provider quirks that shape Claude-wire requests.
 *
 * The Claude format facade used to reach into the provider registry itself, so
 * one translation concern owned a dependency on the whole registry. Every quirk
 * read now funnels through `getClaudeProviderQuirks`, which keeps the registry
 * dependency in exactly one module and leaves the format facade free of it
 * (#2259).
 *
 * Quirks are provider-declared opt-ins (see `providers/registry/*.js`); an
 * unknown provider declares none, so callers read flags off an empty object
 * instead of guarding each access.
 */
import { PROVIDERS } from "../../providers/index.js";

/**
 * Quirks declared for `provider` in the provider registry.
 *
 * @param {string} provider - Provider id (e.g. "minimax", "deepseek", "ollama").
 * @returns {object} The provider's quirks, or an empty object when the
 *   provider is unknown or declares none.
 */
export function getClaudeProviderQuirks(provider) {
  return PROVIDERS[provider]?.quirks ?? {};
}
