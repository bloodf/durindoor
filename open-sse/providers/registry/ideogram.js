import { IDEOGRAM_IMAGE_SIZES, IDEOGRAM_ORIGIN } from "../../services/providerParity/native-ideogram-image/config.js";

export default {
  id: "ideogram",
  priority: 70,
  alias: "ideo",
  display: {
    name: "Ideogram",
    icon: "image",
    color: "#111827",
    textIcon: "ID",
    website: "https://ideogram.ai",
  },
  category: "apikey",
  authType: "apikey",
  transport: null,
  models: [
    { id: "V_3", name: "Ideogram V3", kind: "image" },
    { id: "V_2A", name: "Ideogram V2A", kind: "image" },
  ],
  // Native adapter in IMAGE_ADAPTERS (`ideogram`, `ideo`): it picks /generate
  // (V_2A) or /v1/ideogram-v3/generate (V_3) on this origin per model.
  serviceKinds: ["image"],
  imageConfig: {
    baseUrl: IDEOGRAM_ORIGIN,
    authType: "apikey",
    authHeader: "Api-Key",
    supportedSizes: [...IDEOGRAM_IMAGE_SIZES],
  },
};
