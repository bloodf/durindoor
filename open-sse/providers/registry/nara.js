export default {
  id: "nara",
  hasFree: true,
  alias: "nara",
  display: {
    name: "NaraRouter",
    icon: "route",
    color: "#0F766E",
    textIcon: "NR",
    website: "https://router.bynara.id",
    notice: {
      text: "Free plan: Agnes 2.5 Flash shares 7M tokens/day. Link Telegram before calling /v1 (checked 2026-11-27).",
    },
  },
  category: "apikey",
  authType: "apikey",
  transport: {
    baseUrl: "https://router.bynara.id/v1/chat/completions",
    validateUrl: "https://router.bynara.id/v1/models",
  },
  // Seed snapshot from OmniRoute release/v3.8.52 (61e07fb7), which took the free-plan models from
  // the provider's plans API on 2026-09-02. No models endpoint is configured, so it is not refreshed.
  models: [
    { id: "agnes-2.0-flash", name: "Agnes 2.0 Flash", contextLength: 262144, supportsVision: true },
    { id: "agnes-2.5-flash", name: "Agnes 2.5 Flash", contextLength: 524288, supportsVision: true },
    { id: "laguna-s-2.1", name: "Laguna S 2.1", contextLength: 262144 },
    { id: "minimax-m3-free", name: "MiniMax M3 (free)", contextLength: 1000000, supportsVision: true },
    { id: "mistral-large", name: "Mistral Large", contextLength: 252000 },
    { id: "mistral-medium-3-5", name: "Mistral Medium 3.5", contextLength: 256000, supportsVision: true },
    { id: "qwen3.8-27b", name: "Qwen3.8 27B" },
    { id: "stepfun-3.7-flash", name: "StepFun 3.7 Flash", contextLength: 262144 },
  ],
  serviceKinds: ["llm"],
};
