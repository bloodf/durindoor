import { NEBIUS_IMAGE_MODELS } from "../../services/providerParity/native-nebius-image/config.js";

export default {
  id: "nebius",
  priority: 70,
  alias: "nebius",
  display: {
    name: "Nebius AI",
    icon: "cloud",
    color: "#6C5CE7",
    textIcon: "NB",
    website: "https://nebius.com",
    notice: {
      apiKeyUrl: "https://studio.nebius.com/settings/api-keys",
    },
  },
  category: "apikey",
  authType: "apikey",
  transport: {
    baseUrl: "https://api.studio.nebius.ai/v1/chat/completions",
    validateUrl: "https://api.studio.nebius.ai/v1/models",
  },
  models: [
    { id: "meta-llama/Llama-3.3-70B-Instruct", name: "Llama 3.3 70B Instruct" },
    { id: "Qwen/Qwen3-Embedding-8B", name: "Qwen3 Embedding 8B", kind: "embedding" },
    // Native image adapter in IMAGE_ADAPTERS (`nebius`), addressed as nebius/<id>.
    ...NEBIUS_IMAGE_MODELS.map(({ id, name }) => ({ id, name, kind: "image" })),
  ],
  // No imageConfig: its /images/generations URL would open the OpenAI multipart
  // /v1/images/edits passthrough, which the native adapter refuses (no input images).
  serviceKinds: ["llm", "embedding", "image"],
  embeddingConfig: { baseUrl: "https://api.tokenfactory.nebius.com/v1/embeddings" },
};
