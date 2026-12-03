import { HYPERBOLIC_TTS_CONFIG, HYPERBOLIC_TTS_MODELS } from "../../services/providerParity/native-hyperbolic-tts/config.js";
import { HYPERBOLIC_IMAGE_MODELS, HYPERBOLIC_IMAGE_SIZES, HYPERBOLIC_IMAGE_URL } from "../../services/providerParity/native-hyperbolic-image/config.js";

export default {
  id: "hyperbolic",
  priority: 160,
  alias: "hyperbolic",
  aliases: [
    "hyp",
  ],
  uiAlias: "hyp",
  display: {
    name: "Hyperbolic",
    icon: "bolt",
    color: "#00D4FF",
    textIcon: "HY",
    website: "https://hyperbolic.xyz",
    notice: {
      apiKeyUrl: "https://app.hyperbolic.xyz/settings",
    },
  },
  category: "apikey",
  authType: "apikey",
  transport: {
    baseUrl: "https://api.hyperbolic.xyz/v1/chat/completions",
    validateUrl: "https://api.hyperbolic.xyz/v1/models",
  },
  models: [
    { id: "Qwen/QwQ-32B", name: "QwQ 32B" },
    { id: "deepseek-ai/DeepSeek-R1", name: "DeepSeek R1" },
    { id: "deepseek-ai/DeepSeek-V3", name: "DeepSeek V3" },
    { id: "meta-llama/Llama-3.3-70B-Instruct", name: "Llama 3.3 70B" },
    { id: "meta-llama/Llama-3.2-3B-Instruct", name: "Llama 3.2 3B" },
    { id: "Qwen/Qwen2.5-72B-Instruct", name: "Qwen 2.5 72B" },
    { id: "Qwen/Qwen2.5-Coder-32B-Instruct", name: "Qwen 2.5 Coder 32B" },
    { id: "NousResearch/Hermes-3-Llama-3.1-70B", name: "Hermes 3 70B" },
    // Speech through the native adapter in TTS_ADAPTERS (POST /v1/audio/generation).
    ...HYPERBOLIC_TTS_MODELS.map(({ id, name }) => ({ id, name, kind: "tts" })),
    // Images through the native adapter in IMAGE_ADAPTERS (POST /v1/image/generation).
    ...HYPERBOLIC_IMAGE_MODELS.map(({ id, name }) => ({ id, name, kind: "image" })),
  ],
  serviceKinds: ["llm", "tts", "image"],
  ttsConfig: {
    baseUrl: HYPERBOLIC_TTS_CONFIG.baseUrl,
    authType: HYPERBOLIC_TTS_CONFIG.authType,
    authHeader: HYPERBOLIC_TTS_CONFIG.authHeader,
    format: HYPERBOLIC_TTS_CONFIG.format,
    models: HYPERBOLIC_TTS_MODELS.map(({ id, name }) => ({ id, name })),
  },
  // Singular /image/generation: the OpenAI /images/edits passthrough never derives from it.
  imageConfig: {
    baseUrl: HYPERBOLIC_IMAGE_URL,
    supportedSizes: [...HYPERBOLIC_IMAGE_SIZES],
  },
};
