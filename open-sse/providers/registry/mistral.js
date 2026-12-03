import { MISTRAL_STT_CONFIG, MISTRAL_STT_MODELS } from "../../services/providerParity/native-mistral-stt/config.js";
import { MISTRAL_OCR_MODELS } from "../../services/providerParity/native-ocr-mistral/config.js";

export default {
  id: "mistral",
  priority: 80,
  alias: "mistral",
  display: {
    name: "Mistral",
    icon: "air",
    color: "#FF7000",
    textIcon: "MI",
    website: "https://mistral.ai",
    notice: {
      apiKeyUrl: "https://console.mistral.ai/api-keys",
    },
  },
  category: "apikey",
  transport: {
    baseUrl: "https://api.mistral.ai/v1/chat/completions",
    validateUrl: "https://api.mistral.ai/v1/models",
    // Mistral's API validates the body strictly and rejects vendor-native
    // thinking shapes (Anthropic `thinking`, Z.ai `enable_thinking`, …) with
    // 422 extra_forbidden. It only accepts OpenAI `reasoning_effort`, so force
    // the OpenAI shape regardless of which model family is routed here.
    thinkingFormat: "openai",
    quirks: {
      dropClientMetadata: true,
    },
  },
  models: [
    { id: "mistral-large-latest", name: "Mistral Large 3" },
    { id: "codestral-latest", name: "Codestral" },
    { id: "mistral-medium-latest", name: "Mistral Medium 3.5" },
    { id: "mistral-embed", name: "Mistral Embed", kind: "embedding" },
    ...MISTRAL_STT_MODELS.map(({ id, name }) => ({ id, name, kind: "stt" })),
    // Document OCR runs the native adapter (ocrCore) on https://api.mistral.ai only.
    ...MISTRAL_OCR_MODELS.map(({ id, name }) => ({ id, name, kind: "ocr" })),
  ],
  serviceKinds: ["llm","imageToText","embedding","stt","ocr"],
  // Voxtral transcription runs the native adapter (sttCore); no translations.
  sttConfig: { ...MISTRAL_STT_CONFIG, translationModels: [] },
  embeddingConfig: { baseUrl: "https://api.mistral.ai/v1/embeddings", authType: "apikey", authHeader: "bearer" },
};
