import { NAIVE_RESET_TIMEZONES } from "../../config/naiveResetTimezones.js";

export default {
  id: "glm-cn",
  priority: 130,
  alias: "glm-cn",
  // 429 body prose stamps naive (offset-less) reset timestamps in
  // Asia/Shanghai, not UTC (OmniRoute #14542) — see error.js absoluteResetFromText.
  naiveResetTimezone: NAIVE_RESET_TIMEZONES["glm-cn"],
  display: {
    name: "GLM (China)",
    icon: "code",
    color: "#DC2626",
    textIcon: "GC",
    website: "https://open.bigmodel.cn",
    notice: {
      apiKeyUrl: "https://open.bigmodel.cn/usercenter/apikeys",
    },
  },
  category: "apikey",
  transport: {
    baseUrl: "https://open.bigmodel.cn/api/coding/paas/v4/chat/completions",
    headers: {},
    usage: {
      url: "https://open.bigmodel.cn/api/monitor/usage/quota/limit",
    },
  },
  models: [
    // z.ai's current flagship on the China Coding Plan (upstream 1c6051a90):
    // native image, video and document input, 1M context, thinking cannot be
    // disabled.
    { id: "glm-5.4", name: "GLM 5.4" },
    { id: "glm-5.3", name: "GLM 5.3" },
    { id: "glm-5.3-flash", name: "GLM 5.3 Flash (Vision)" },
    { id: "glm-5.2", name: "GLM 5.2" },
    { id: "glm-5.1", name: "GLM 5.1" },
    { id: "glm-5-turbo", name: "GLM 5 Turbo" },
    { id: "glm-5", name: "GLM 5" },
    { id: "glm-4.7", name: "GLM-4.7" },
    { id: "glm-4.6v", name: "GLM 4.6V (Vision)" },
    { id: "glm-4.6", name: "GLM-4.6" },
    { id: "glm-4.5-air", name: "GLM-4.5-Air" },
  ],
  features: {
    usage: true,
    usageApikey: true,
  },
};
