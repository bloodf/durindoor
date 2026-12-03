import { xquikSearchProviderDefinition, XQUIK_SEARCH_ALIASES } from "../../services/providerParity/native-xquik-search/config.js";

// Xquik X (Twitter) post search (#2034). The connection's key travels as
// x-api-key to https://xquik.com only. /v1/search dispatches to the native
// adapter (handlers/search/native.js); search_type is "x" ("web" is read as
// "x", as the source route does). fallbackOnly: never picked automatically.
const { id, alias, display, category, authType, serviceKinds, searchConfig } = xquikSearchProviderDefinition;

export default {
  id,
  alias,
  aliases: XQUIK_SEARCH_ALIASES.filter((name) => name !== alias),
  display: { ...display },
  category,
  authType,
  serviceKinds: [...serviceKinds],
  searchConfig: { ...searchConfig, searchTypes: [...searchConfig.searchTypes] },
};
