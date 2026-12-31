// Official API documentation: https://anubisrouter.com/docs
// GET /v1/models answers 401 to a wrong key, so it can validate one without a chat call.
export default {
  id: "anubisrouter",
  alias: "anubisrouter",
  display: {
    name: "Anubis Router",
    icon: "hub",
    color: "#D4A017",
    textIcon: "AR",
    website: "https://anubisrouter.com",
    notice: {
      text: "OpenAI-compatible API-key gateway for closed, open and uncensored models. Model ids are provider/model.",
      apiKeyUrl: "https://anubisrouter.com/console/keys",
    },
  },
  category: "apikey",
  authType: "apikey",
  transport: {
    baseUrl: "https://api.anubisrouter.com/v1/chat/completions",
    validateUrl: "https://api.anubisrouter.com/v1/models",
    quirks: { validationChatFallback: false },
  },
  models: [
    { id: "deepseek/deepseek-v4.1-flash", name: "DeepSeek V4.1 Flash", contextLength: 512000 },
    { id: "z-ai/glm-5.3-flash", name: "GLM 5.3 Flash", contextLength: 1000000 },
    { id: "google/gemini-3.8-flash", name: "Gemini 3.8 Flash", contextLength: 1000000 },
    { id: "anthropic/claude-haiku-5.5", name: "Claude Haiku 5.5", contextLength: 1000000 },
    { id: "anthropic/claude-sonnet-5.5", name: "Claude Sonnet 5.5", contextLength: 1000000 },
    { id: "deepseek/deepseek-v4.1-flash-1214-abliterated", name: "DeepSeek V4.1 Flash 1214 Abliterated", contextLength: 1000000 },
    { id: "z-ai/glm-5.3-abliterated", name: "GLM 5.3 Abliterated" },
    { id: "qwen/qwen4-35b-abliterated", name: "Qwen4 35B Abliterated" },
  ],
  modelsFetcher: { url: "https://api.anubisrouter.com/v1/models", type: "openai" },
  passthroughModels: true,
};
