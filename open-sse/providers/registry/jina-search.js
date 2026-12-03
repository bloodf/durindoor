import { jinaSearchProviderDefinition, JINA_SEARCH_CREDENTIAL_FALLBACKS, JINA_SEARCH_REQUEST_ALIASES } from "../../services/providerParity/native-jina-search-search/config.js";

// Jina Search (s.jina.ai) for /v1/search (#2034). The key travels as a
// Bearer token to https://s.jina.ai only. /v1/search selects a jina-search
// connection first, then a jina-ai one (searchConfig.credentialProviders),
// and dispatches to the native adapter (handlers/search/native.js).
// `jina-ai`/`jina` name this provider on /v1/search only
// (searchConfig.requestAliases); everywhere else `jina` stays jina-ai.
const { id, alias, display, category, authType, serviceKinds, searchConfig } = jinaSearchProviderDefinition;
const { id: _id, name: _name, ...config } = searchConfig;

export default {
  id,
  alias,
  display: { ...display, notice: { ...display.notice } },
  category,
  authType,
  serviceKinds: [...serviceKinds],
  searchConfig: {
    ...config,
    searchTypes: [...config.searchTypes],
    credentialProviders: [...JINA_SEARCH_CREDENTIAL_FALLBACKS],
    requestAliases: [...JINA_SEARCH_REQUEST_ALIASES],
  },
};
