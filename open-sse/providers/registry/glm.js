import { CLAUDE_API_HEADERS } from "../shared.js";
import { NAIVE_RESET_TIMEZONES } from "../../config/naiveResetTimezones.js";

export default {
  id: "glm",
  priority: 140,
  alias: "glm",
  // 429 body prose stamps naive (offset-less) reset timestamps in
  // Asia/Shanghai, not UTC (OmniRoute #14542) — see error.js absoluteResetFromText.
  naiveResetTimezone: NAIVE_RESET_TIMEZONES.glm,
  display: {
    name: "GLM Coding",
    icon: "code",
    color: "#2563EB",
    textIcon: "GL",
    website: "https://open.bigmodel.cn",
    notice: {
      apiKeyUrl: "https://open.bigmodel.cn/usercenter/apikeys",
    },
  },
  category: "apikey",
  serviceKinds: ["llm", "webSearch"],
  transport: {
    baseUrl: "https://api.z.ai/api/anthropic/v1/messages",
    format: "claude",
    urlSuffix: "?beta=true",
    headers: { ...CLAUDE_API_HEADERS },
    auth: {
      combined: true,
      header: "x-api-key",
      scheme: "raw",
    },
    usage: {
      url: "https://api.z.ai/api/monitor/usage/quota/limit",
    },
  },
  // Multi-endpoint: pick the transport matching client sourceFormat to skip translation.
  transports: [
    {
      format: "openai",
      baseUrl: "https://api.z.ai/api/coding/paas/v4/chat/completions",
      auth: { combined: true, header: "Authorization", scheme: "bearer" },
    },
    {
      format: "claude",
      baseUrl: "https://api.z.ai/api/anthropic/v1/messages",
      urlSuffix: "?beta=true",
      headers: { ...CLAUDE_API_HEADERS },
      auth: { combined: true, header: "x-api-key", scheme: "raw" },
    },
  ],
  models: [
    // z.ai's current flagship on the Coding Plan (upstream 1c6051a90): native
    // image, video and document input, 1M context, thinking cannot be disabled.
    { id: "glm-5.4", name: "GLM 5.4" },
    { id: "glm-5.3", name: "GLM 5.3" },
    { id: "glm-5.3-flash", name: "GLM 5.3 Flash (Vision)" },
    { id: "glm-5.2", name: "GLM 5.2" },
    { id: "glm-5.1", name: "GLM 5.1" },
    { id: "glm-5", name: "GLM 5" },
    /** Live coding and general Models APIs 2026-08-13 returned these exact text-generation IDs. */
    { id: "glm-5-turbo", name: "GLM 5 Turbo" },
    { id: "glm-4.7", name: "GLM 4.7" },
    { id: "glm-4.6", name: "GLM 4.6" },
    { id: "glm-4.5", name: "GLM 4.5" },
    { id: "glm-4.5-air", name: "GLM 4.5 Air" },
    { id: "glm-4.6v", name: "GLM 4.6V (Vision)" },
  ],
  // Coding plan bundles web search on the same API key as chat.
  searchConfig: {
    baseUrl: "https://api.z.ai/api/mcp/web_search_prime/mcp",
    method: "POST",
    authType: "apikey",
    authHeader: "bearer",
    costPerQuery: 0,
    searchTypes: ["web"],
    defaultMaxResults: 5,
    maxMaxResults: 50,
    timeoutMs: 10000,
    cacheTTLMs: 300000,
  },
  features: {
    usage: true,
    usageApikey: true,
  },
};
