export default {
  id: "stability-ai",
  priority: 60,
  alias: "stability-ai",
  aliases: [
    "stability",
  ],
  uiAlias: "stability",
  display: {
    name: "Stability AI",
    icon: "image",
    color: "#8B5CF6",
    textIcon: "SA",
    website: "https://stability.ai",
    notice: {
      apiKeyUrl: "https://platform.stability.ai/account/keys",
    },
  },
  category: "apikey",
  authType: "apikey",
  transport: null,
  models: [
    { id: "stable-image-ultra", name: "Stable Image Ultra", params: ["size"], kind: "image" },
    { id: "stable-image-core", name: "Stable Image Core", params: ["size","style"], kind: "image" },
    { id: "sd3.5-large", name: "Stable Diffusion 3.5 Large", params: ["size"], kind: "image" },
    { id: "sd3.5-large-turbo", name: "Stable Diffusion 3.5 Large Turbo", params: ["size"], kind: "image" },
    { id: "sd3.5-medium", name: "Stable Diffusion 3.5 Medium", params: ["size"], kind: "image" },
  ],
  serviceKinds: ["image", "upscale"],
  imageConfig: { baseUrl: "https://api.stability.ai/v2beta/stable-image/generate" },
  // POST /v1/images/upscale: /v2beta/stable-image/upscale/{fast,conservative,creative}.
  // Endpoint-scoped rows only, so the bare ids never shadow a chat or image model.
  upscaleConfig: {
    models: [
      { id: "fast", name: "Stability Fast Upscale (4x)", factors: [4] },
      { id: "conservative", name: "Stability Conservative Upscale", factors: [4], promptRequired: true },
      { id: "creative", name: "Stability Creative Upscale", factors: [4], promptRequired: true, async: true },
    ],
  },
};
