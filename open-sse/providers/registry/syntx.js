// Source: OmniRoute c71f0065a7efe9230ec23b96a12253b050c4d7ad (MIT).
// This unofficial web-session adapter has not been live qualified.
import { SYNTX_PROVIDER_DEFINITION as source } from "../../services/providerParity/native-syntx-chat-auth/config.js";
import { SYNTX_REGISTRY_MODELS } from "../../services/providerParity/native-syntx-chat-auth/models.js";

export default {
  id: source.id,
  alias: source.alias,
  display: {
    name: source.name,
    notice: { text: "Unofficial SYNTX web session; live compatibility has not been verified.", apiKeyUrl: "https://syntx.ai" },
  },
  category: "apikey",
  authType: source.authType,
  authHint: "Paste your SYNTX site session JWT.",
  serviceKinds: [...source.serviceKinds],
  transport: { baseUrl: source.baseUrl, format: source.format, executor: source.id, authType: source.authType, authHeader: source.authHeader },
  models: [...SYNTX_REGISTRY_MODELS],
  passthroughModels: source.passthroughModels,
};
