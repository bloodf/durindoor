import { UC_PROVIDER_MEDIA_ADDITIONS } from "../../services/providerParity/native-uc-video-image/config.js";

// Native image and video rows (#2034, register-wave3-uc-video-image) are
// served by the adapters in IMAGE_ADAPTERS and VIDEO_GENERATION_ADAPTERS on
// https://api.uncensored.com with the selected `uai_` key, never through the
// chat transport. Several image ids also exist under other providers, so they
// are uc-direct-scoped rows only. No videoConfig: /v1/videos stays unavailable.
export default {
  id: "uc-direct",
  alias: "ucd",
  display: {
    name: "UC Direct",
    icon: "route",
    color: "#DC2626",
    textIcon: "UC",
    notice: {
      text: "Third-party gateway; review the provider's terms before use.",
    },
  },
  category: "apikey",
  authType: "apikey",
  transport: {
    baseUrl: "https://api.uncensored.com/api/v1/chat/completions",
    validateUrl: "https://api.uncensored.com/api/v1/models",
    auth: { combined: true, header: "x-api-key", scheme: "raw" },
  },
  models: UC_PROVIDER_MEDIA_ADDITIONS.addModels.map((model) => ({ ...model })),
  modelsFetcher: { url: "https://api.uncensored.com/api/v1/models", type: "openai" },
  passthroughModels: true,
  serviceKinds: ["llm", ...UC_PROVIDER_MEDIA_ADDITIONS.addServiceKinds],
  imageConfig: { ...UC_PROVIDER_MEDIA_ADDITIONS.imageConfig },
};
