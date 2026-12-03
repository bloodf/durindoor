import { MIXEDBREAD_PROVIDER_DEFINITION as definition } from "../../services/providerParity/native-mixedbread-embedding/config.js";

// Mixedbread AI: embeddings only, API key, no chat transport (#2034,
// register-native-08-embedding). embeddingsCore sends every request through the
// bounded native adapter in embeddingProviders; embeddingConfig records the
// fixed endpoint and auth for the catalog and key check only. Plain copies keep
// the staged frozen definition out of code that annotates registry entries.
export default {
  id: definition.id,
  alias: definition.alias,
  uiAlias: definition.uiAlias,
  display: { ...definition.display },
  category: definition.category,
  authType: definition.authType,
  transport: null,
  models: definition.models.map((model) => ({ ...model })),
  serviceKinds: [...definition.serviceKinds],
  embeddingConfig: { ...definition.embeddingConfig },
};
