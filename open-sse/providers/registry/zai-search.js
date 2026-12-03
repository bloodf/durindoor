import { searchConfig, ZAI_SEARCH_ALIASES, ZAI_SEARCH_CREDENTIAL_PROVIDERS, ZAI_SEARCH_ID } from "../../services/providerParity/native-zai-search-search/config.js";

// Z.AI web_search_prime over MCP Streamable HTTP (#2034). The same search
// also serves the existing `glm` provider. /v1/search selects a zai-search
// connection first, then a glm one, then a zai one
// (searchConfig.credentialProviders), and dispatches to the native MCP client
// (handlers/search/native.js). The key travels as a Bearer token to
// https://api.z.ai only.
const { id: _id, name, ...config } = searchConfig;

export default {
  id: ZAI_SEARCH_ID,
  alias: ZAI_SEARCH_ALIASES[0],
  display: {
    name,
    icon: "travel_explore",
    color: "#2563EB",
    textIcon: "ZS",
    website: "https://docs.z.ai",
  },
  category: "apikey",
  authType: "apikey",
  serviceKinds: ["webSearch"],
  searchConfig: {
    ...config,
    searchTypes: [...config.searchTypes],
    credentialProviders: [...ZAI_SEARCH_CREDENTIAL_PROVIDERS],
  },
};
