import { CLAUDE_API_HEADERS } from "../shared.js";

/**
 * Native DashScope media rows of this identity, served by the adapters in
 * IMAGE_ADAPTERS and VIDEO_GENERATION_ADAPTERS on this identity's own fixed
 * regional origin, never through the Anthropic Messages chat transport.
 * `alibaba`, `qwen-cloud` and `qwen-cloud-token-plan` list some of the same
 * ids: the identity comes from the request's own provider prefix, never from a
 * bare model id, and these rows stay behind the existing chat rows.
 */
const imageModels = [
  ["wan2.7-image", "Wan 2.7 Image"],
  ["wan2.7-image-pro", "Wan 2.7 Image Pro"],
  ["qwen-image-2.0", "Qwen Image 2.0"],
  ["qwen-image-2.0-pro", "Qwen Image 2.0 Pro"],
].map(([id, name]) => ({ id, name, kind: "image" }));

const videoModels = [
  ["happyhorse-1.1-i2v", "HappyHorse 1.1 I2V"],
  ["happyhorse-1.1-t2v", "HappyHorse 1.1 T2V"],
  ["happyhorse-1.1-r2v", "HappyHorse 1.1 R2V"],
].map(([id, name]) => ({ id, name, kind: "video" }));

export default {
  id: "bailian-coding-plan",
  alias: "bcp",
  uiAlias: "bcp",
  display: {
    name: "Alibaba Coding Plan",
    icon: "code",
    color: "#FF6A00",
    textIcon: "BCP",
    website: "https://www.alibabacloud.com/help/en/model-studio/coding-plan",
  },
  category: "apikey",
  transport: {
    // DefaultExecutor uses baseUrl verbatim, so keep the Anthropic Messages path inline.
    baseUrl: "https://coding-intl.dashscope.aliyuncs.com/apps/anthropic/v1/messages",
    format: "claude",
    headers: { ...CLAUDE_API_HEADERS },
    auth: { combined: true, header: "Authorization", scheme: "bearer" },
    // Bailian Coding Plan exposes an Anthropic Messages endpoint; keep
    // reasoning in the documented Claude shape (budget/adaptive via
    // FORMAT_TO_NATIVE for format:"claude"). DefaultExecutor will still
    // receive reasoning_effort from mixed-format clients and pass native
    // thinking fields to the Messages endpoint.
    thinkingFormat: "claude",
  },
  features: {
    usage: true,
    usageApikey: true,
  },
  models: [
    { id: "qwen3.7-plus", name: "Qwen3.7 Plus(vision)", contextLength: 1000000 },
    { id: "qwen3-coder-plus", name: "Qwen3 Coder Plus", contextLength: 1000000 },
    { id: "qwen3-coder-next", name: "Qwen3 Coder Next", contextLength: 262144 },
    { id: "glm-4.7", name: "GLM 4.7", contextLength: 202752 },
    { id: "qwen3.6-plus", name: "Qwen3.6 Plus(vision)" },
    { id: "qwen3.5-plus", name: "Qwen3.5 Plus(vision)" },
    { id: "qwen3-max-2026-01-23", name: "Qwen3 Max" },
    { id: "kimi-k2.5", name: "Kimi K2.5(vision)" },
    { id: "glm-5", name: "GLM 5" },
    { id: "MiniMax-M2.5", name: "MiniMax M2.5" },
    ...imageModels,
    ...videoModels,
  ],
  // Chat stays on the Anthropic Messages transport above; image and video run
  // on the native DashScope adapters. "llm" is named explicitly because this
  // entry carried no serviceKinds before.
  serviceKinds: ["llm", "image", "video"],
};
