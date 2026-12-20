import { NAIVE_RESET_TIMEZONES } from "../../config/naiveResetTimezones.js";

export default {
  id: "zai",
  alias: "zai",
  // 429 body prose stamps naive (offset-less) reset timestamps in
  // Asia/Shanghai, not UTC (OmniRoute #14542) — see error.js absoluteResetFromText.
  naiveResetTimezone: NAIVE_RESET_TIMEZONES.zai,
  display: {
    name: "Z.AI",
    icon: "psychology",
    color: "#2563EB",
    textIcon: "ZA",
    website: "https://open.bigmodel.cn",
    notice: {
      apiKeyUrl: "https://open.bigmodel.cn/usercenter/apikeys",
    },
  },
  category: "apikey",
  transport: {
    baseUrl: "https://api.z.ai/api/anthropic/v1/messages",
    format: "claude",
    urlSuffix: "?beta=true",
    headers: {
      "Anthropic-Version": "2023-06-01",
      "Anthropic-Beta": "claude-code-20250219,interleaved-thinking-2025-05-14",
    },
    auth: {
      combined: true,
      header: "x-api-key",
      scheme: "raw",
    },
  },
  models: [
    // GLM-5.3 family on this API key (OmniRoute zai/index.ts). The registry
    // rows stay format-agnostic like glm-5.4 below: this provider publishes
    // only the Anthropic-compatible transport, so no per-model targetFormat is
    // declared here. Limits and the low/high/max efforts come from
    // capabilities.js.
    { id: "glm-5.3", name: "GLM 5.3" },
    { id: "glm-5.3-flash", name: "GLM 5.3 Flash" },
    { id: "glm-5.2", name: "GLM 5.2" },
    { id: "glm-5.1", name: "GLM 5.1" },
    { id: "glm-5", name: "GLM 5" },
    { id: "glm-5-turbo", name: "GLM 5 Turbo" },
    { id: "glm-4.7-flash", name: "GLM 4.7 Flash (Free)", free: true },
    { id: "glm-4.7", name: "GLM 4.7" },
    // OmniRoute #21221: zai has no live model discovery here, so this list is
    // the only catalog. Upstream reports glm-5.4 answering on this API
    // (2026-11-25); not checked live from DurinDoor. Capabilities and pricing
    // come from the existing glm-5 patterns.
    { id: "glm-5.4", name: "GLM 5.4" },
    { id: "glm-4.7-flashx", name: "GLM 4.7 FlashX" },
    { id: "glm-4.6", name: "GLM 4.6" },
    { id: "glm-4.5", name: "GLM 4.5" },
    { id: "glm-4.5-x", name: "GLM 4.5 X" },
    { id: "glm-4.5-air", name: "GLM 4.5 Air" },
    { id: "glm-4.5-airx", name: "GLM 4.5 AirX" },
    { id: "glm-4-32b-0414-128k", name: "GLM 4 32B 0414 128K" },
    { id: "glm-4.5-flash", name: "GLM 4.5 Flash (Free)", free: true },
  ],
};
