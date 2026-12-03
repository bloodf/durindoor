import { codexSearchProviderDefinition, CODEX_SEARCH_CREDENTIAL_PROVIDERS } from "../../services/providerParity/native-codex-search-search/config.js";

// Codex (ChatGPT) web search through a Responses turn with the web_search
// tool (#2034). Search-only: the `codex` chat provider is unchanged and stays
// the credential owner. /v1/search selects a codex-search connection first,
// then a connected `codex` account (searchConfig.credentialProviders), under
// the search-only lock `websearch:<owner>`, and dispatches to the native
// adapter (handlers/search/native.js). fallbackOnly: explicit provider only.
const { id, alias, display, category, authType, serviceKinds, searchConfig } = codexSearchProviderDefinition;

export default {
  id,
  alias,
  display: { ...display },
  category,
  authType,
  serviceKinds: [...serviceKinds],
  searchConfig: {
    ...searchConfig,
    searchTypes: [...searchConfig.searchTypes],
    credentialProviders: [...CODEX_SEARCH_CREDENTIAL_PROVIDERS],
  },
};
