import { DASHSCOPE_TTS_CONFIG, DASHSCOPE_TTS_MODELS } from "../../services/providerParity/native-dashscope-tts/config.js";

/**
 * Native DashScope media rows of this identity, served by the adapters in
 * IMAGE_ADAPTERS and VIDEO_GENERATION_ADAPTERS on this identity's own fixed
 * regional origin, never through the chat transport. `qwen-cloud` and
 * `bailian-coding-plan` list the same ids: the identity comes from the
 * request's own provider prefix, never from a bare model id, and these rows
 * stay behind the existing chat rows.
 */
const imageModels = [
  ["wan2.7-image", "Wan 2.7 Image"],
  ["wan2.7-image-pro", "Wan 2.7 Image Pro"],
].map(([id, name]) => ({ id, name, kind: "image" }));

const videoModels = [
  ["happyhorse-1.1-i2v", "HappyHorse 1.1 I2V"],
  ["happyhorse-1.1-t2v", "HappyHorse 1.1 T2V"],
  ["happyhorse-1.1-r2v", "HappyHorse 1.1 R2V"],
].map(([id, name]) => ({ id, name, kind: "video" }));

export default {
  id: "qwen-cloud-token-plan",
  alias: "qct",
  display: {
    name: "Qwen Cloud Token Plan",
    icon: "cloud",
    color: "#615CED",
    textIcon: "QCT",
    website: "https://www.qwencloud.com/pricing/token-plan",
    notice: {
      text: "Use a Qwen Cloud Token Plan key and select its Singapore or Beijing region.",
      apiKeyUrl: "https://www.qwencloud.com/pricing/token-plan",
    },
  },
  category: "apikey",
  authType: "apikey",
  transport: {
    baseUrl: "https://token-plan.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1/chat/completions",
    validateUrl: "https://token-plan.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1/models",
    format: "openai",
  },
  models: [
    {
      id: "qwen3.8-max",
      name: "Qwen3.8 Max",
      supportsReasoning: true,
      supportsVision: true,
      contextLength: 1000000,
      maxOutputTokens: 131072,
    },
    {
      id: "qwen3.7-max",
      name: "Qwen3.7 Max",
      supportsReasoning: true,
      contextLength: 1000000,
      maxOutputTokens: 131072,
    },
    {
      id: "qwen3.7-plus",
      name: "Qwen3.7 Plus",
      supportsReasoning: true,
      supportsVision: true,
      contextLength: 1000000,
      maxOutputTokens: 131072,
    },
    {
      id: "qwen3.6-flash",
      name: "Qwen3.6 Flash",
      supportsReasoning: true,
      supportsVision: true,
      contextLength: 1000000,
      maxOutputTokens: 65536,
    },
    {
      id: "glm-5.2",
      name: "GLM 5.2",
      supportsReasoning: true,
      contextLength: 1000000,
      maxOutputTokens: 131072,
    },
    {
      id: "deepseek-v4-pro",
      name: "DeepSeek V4 Pro",
      supportsReasoning: true,
      contextLength: 1000000,
      maxOutputTokens: 393216,
    },
    {
      id: "deepseek-v4-flash-0731",
      name: "DeepSeek V4 Flash",
      supportsReasoning: true,
      contextLength: 1000000,
      maxOutputTokens: 393216,
    },
    ...imageModels,
    ...videoModels,
    ...DASHSCOPE_TTS_MODELS,
  ],
  modelsFetcher: {
    url: "https://token-plan.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1/models",
    type: "openai",
  },
  serviceKinds: ["llm", "image", "video", "tts"],
  ttsConfig: DASHSCOPE_TTS_CONFIG,
};
