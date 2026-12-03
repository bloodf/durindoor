import { UPSTAGE_EMBEDDING_MODELS } from "../../services/providerParity/native-upstage-embedding/config.js";

export default {
  id: "upstage",
  alias: "upstage",
  display: {
    name: "Upstage",
    icon: "trending_up",
    color: "#0F766E",
    textIcon: "UP",
    website: "https://www.upstage.ai",
  },
  category: "apikey",
  transport: {
    baseUrl: "https://api.upstage.ai/v1/chat/completions",
  },
  models: [
    { id: "solar-pro3", name: "solar-pro3" },
    { id: "solar-mini", name: "solar-mini" },
    // Native /v1/embeddings (embeddingProviders `upstage`).
    ...UPSTAGE_EMBEDDING_MODELS.map(({ id, name, dimensions }) => ({ id, name, kind: "embedding", dimensions })),
  ],
  serviceKinds: ["llm", "embedding"],
};
