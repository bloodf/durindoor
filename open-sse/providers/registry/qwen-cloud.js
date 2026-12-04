import { QWEN_CLOUD_DEFAULT_REGION, QWEN_CLOUD_REGION_CHAT_URLS } from "../../config/qwenCloud.js";

/**
 * Native DashScope media rows of this identity. They are served by the
 * adapters in IMAGE_ADAPTERS and VIDEO_GENERATION_ADAPTERS on this identity's
 * own fixed regional origin, never through the chat transport above. Sibling
 * identities list some of the same ids, so the identity comes from the
 * request's own provider prefix, never from a bare model id; these rows stay
 * behind the existing chat rows.
 */
const imageModels = [
  ["wan2.7-image-pro", "Wan 2.7 Image Pro"],
  ["wan2.7-image", "Wan 2.7 Image"],
  ["qwen-image-3.0-pro", "Qwen Image 3.0 Pro"],
  ["qwen-image-2.0-pro-2026-06-22", "Qwen Image 2.0 Pro (2026-06-22)"],
  ["qwen-image-2.0-2026-03-03", "Qwen Image 2.0 (2026-03-03)"],
  ["z-image-turbo", "Z-Image Turbo"],
].map(([id, name]) => ({ id, name, kind: "image" }));

const videoModels = [
  ["happyhorse-1.1-i2v", "HappyHorse 1.1 I2V"],
  ["happyhorse-1.1-t2v", "HappyHorse 1.1 T2V"],
  ["happyhorse-1.1-r2v", "HappyHorse 1.1 R2V"],
  ["happyhorse-1.0-video-edit", "HappyHorse 1.0 Video Edit"],
  ["wan2.7-t2v", "Wan 2.7 T2V"],
  ["wan2.7-i2v", "Wan 2.7 I2V"],
  ["wan2.7-r2v-2026-06-12", "Wan 2.7 R2V (2026-06-12)"],
  ["wan2.7-videoedit", "Wan 2.7 Video Edit"],
].map(([id, name]) => ({ id, name, kind: "video" }));

export default {
  id: "qwen-cloud",
  alias: "qwc",
  display: {
    name: "Qwen Cloud",
    icon: "cloud",
    color: "#615CED",
    textIcon: "QC",
    website: "https://www.qwencloud.com/",
    notice: {
      text: "Use a Qwen Cloud API key and select its Global or Beijing region.",
      apiKeyUrl: "https://dashscope.console.aliyun.com",
    },
  },
  category: "apikey",
  authType: "apikey",
  // A Qwen Cloud key belongs to one of two DashScope regions. The region
  // selects the origin that receives the key, for inference, validation and
  // model discovery alike. The roots are fixed in open-sse/config/qwenCloud.js
  // (ported from OmniRoute #21443); a region is a label, never a URL.
  regions: [
    { id: "global-sg", label: "Global (Singapore)" },
    { id: "china-beijing", label: "China (Beijing)" },
  ],
  defaultRegion: QWEN_CLOUD_DEFAULT_REGION,
  transport: {
    baseUrl: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions",
    validateUrl: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1/models",
    regions: { ...QWEN_CLOUD_REGION_CHAT_URLS },
    defaultRegion: QWEN_CLOUD_DEFAULT_REGION,
    format: "openai",
  },
  models: [
    { id: "qwen3.8-max", name: "Qwen3.8 Max" },
    { id: "qwen3.7-max-2026-06-08", name: "Qwen3.7 Max (2026-06-08)" },
    { id: "qwen3.7-plus", name: "Qwen3.7 Plus" },
    { id: "qwen3.6-plus", name: "Qwen3.6 Plus" },
    { id: "qwen3.6-27b", name: "Qwen3.6 27B" },
    { id: "qwen3.6-35b-a3b", name: "Qwen3.6 35B A3B" },
    { id: "qwen3.5-plus-2026-04-20", name: "Qwen3.5 Plus (2026-04-20)" },
    { id: "qwen3.5-122b-a10b", name: "Qwen3.5 122B A10B" },
    { id: "qwen3.5-397b-a17b", name: "Qwen3.5 397B A17B" },
    { id: "glm-5.2", name: "GLM 5.2" },
    { id: "glm-5.2-fast-preview", name: "GLM 5.2 Fast Preview" },
    { id: "deepseek-v4-pro", name: "DeepSeek V4 Pro" },
    { id: "deepseek-v4-flash", name: "DeepSeek V4 Flash" },
    { id: "kimi-k2.7-code", name: "Kimi K2.7 Code" },
    ...imageModels,
    ...videoModels,
  ],
  modelsFetcher: { url: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1/models", type: "openai" },
  passthroughModels: true,
  serviceKinds: ["llm", "image", "video"],
};
