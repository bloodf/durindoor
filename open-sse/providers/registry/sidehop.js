// Official API documentation: https://sidehop.com/docs/
// GET /v1/models answers 200 for any key, so key validation uses authenticated
// chat; never substitute /models.
export default {
  "id": "sidehop",
  "priority": 120,
  "alias": "sidehop",
  "uiAlias": "sidehop",
  "display": {
    "name": "Sidehop",
    "icon": "hub",
    "color": "#19E76E",
    "textIcon": "SH",
    "website": "https://sidehop.com/",
    "notice": {
      "text": "OpenAI-compatible API-key provider for open and uncensored models. The model catalog is for discovery, not key validation. Key validation sends a one-token chat probe.",
      "apiKeyUrl": "https://sidehop.com/dashboard/settings/keys/"
    }
  },
  "category": "apikey",
  "authType": "apikey",
  "transport": {
    "baseUrl": "https://api.sidehop.com/v1/chat/completions",
    "probeUsesBaseUrl": true,
    "quirks": { "validationChatFallback": false }
  },
  "models": [
    { "id": "glm-5.3", "name": "GLM 5.3", "contextLength": 1048576 },
    { "id": "glm-5.3-flash", "name": "GLM 5.3 Flash", "contextLength": 262144 },
    { "id": "deepseek-v4.1-flash-1214", "name": "DeepSeek V4.1 Flash 1214", "contextLength": 1048576 },
    { "id": "deepseek-v4-pro", "name": "DeepSeek V4 Pro", "contextLength": 1000000 },
    { "id": "kimi-k3.1-pro", "name": "Kimi K3.1 Pro", "contextLength": 1048576 },
    { "id": "minimax-m3.1-flash", "name": "MiniMax M3.1 Flash", "contextLength": 1000000 },
    { "id": "qwen4-35b-a3b", "name": "Qwen4 35B A3B", "contextLength": 1048576 },
    { "id": "gpt-oss-120b", "name": "GPT OSS 120B", "contextLength": 131072 },
    { "id": "gpt-oss-20b", "name": "GPT OSS 20B", "contextLength": 131072 },
    { "id": "deepseek-v4.1-flash-1214-uncensored", "name": "DeepSeek V4.1 Flash 1214 Uncensored", "contextLength": 1000000 },
    { "id": "glm-5.3-flash-uncensored", "name": "GLM 5.3 Flash Uncensored", "contextLength": 262144 },
    { "id": "kimi-k3.1-pro-abliterated", "name": "Kimi K3.1 Pro Abliterated", "contextLength": 1048576 },
    { "id": "venice-uncensored-1.2", "name": "Venice Uncensored 1.2", "contextLength": 128000 }
  ],
  // jev ids are served on /v1/decisions, not chat completions.
  "modelsFetcher": {
    "url": "https://api.sidehop.com/v1/models",
    "type": "openai",
    "excludeIdPattern": "^jev-"
  },
  "passthroughModels": true
};
