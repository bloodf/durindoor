import { duckduckgoFreeProviderDefinition } from "../../services/providerParity/native-duckduckgo-search-search/config.js";

// DuckDuckGo lite HTML search (#2034). Keyless: the selected no-auth
// connection only scopes proxy and accounting; nothing secret is sent.
// /v1/search dispatches to the native adapter (handlers/search/native.js),
// which parses the lite HTML page on the fixed https://lite.duckduckgo.com
// origin. `duckduckgo` is the source search alias; `ddg`/`ddgw` stay with the
// DuckDuckGo AI Chat provider (duckduckgo-web).
const { id, alias, display, category, authType, noAuth, serviceKinds, searchConfig } = duckduckgoFreeProviderDefinition;

export default {
  id,
  alias,
  display: { ...display },
  category,
  authType,
  noAuth,
  serviceKinds: [...serviceKinds],
  searchConfig: { ...searchConfig, searchTypes: [...searchConfig.searchTypes] },
};
