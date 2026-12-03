import { kimiSearchProviderDefinition, KIMI_SEARCH_ALIASES } from "../../services/providerParity/native-kimi-search-search/config.js";

// Kimi (Moonshot) search tool API (#2034). The key travels as a Bearer token
// to https://api.moonshot.ai only. /v1/search dispatches to the native
// adapter (handlers/search/native.js). `moonshot` is the only new alias:
// `kimi` stays the chat provider whose searchViaChat is unchanged.
const { id, alias, display, category, authType, serviceKinds, searchConfig } = kimiSearchProviderDefinition;

export default {
  id,
  alias,
  aliases: [...KIMI_SEARCH_ALIASES],
  display: { ...display },
  category,
  authType,
  serviceKinds: [...serviceKinds],
  searchConfig: { ...searchConfig, searchTypes: [...searchConfig.searchTypes] },
};
