// OmniRoute #22297 connection port; official contract: https://zro.moonmath.ai/openapi.json
// Authenticated model discovery validates credentials without an inference request.
export default {
  "id": "zro",
  "priority": 120,
  "alias": "zro",
  "uiAlias": "zro",
  "display": {
    "name": "Zro",
    "icon": "hub",
    "color": "#475569",
    "textIcon": "ZR",
    "website": "https://zro.moonmath.ai",
    "notice": {
      "text": "OpenAI-compatible API-key connection. Discover models using your account credentials; model access and account limits apply.",
      "apiKeyUrl": "https://zro.moonmath.ai"
    }
  },
  "category": "apikey",
  "authType": "apikey",
  "transport": {
    "baseUrl": "https://zro.moonmath.ai/v1/chat/completions",
    "validateUrl": "https://zro.moonmath.ai/v1/models",
    "quirks": {
      "validationChatFallback": false
    }
  },
  "models": [],
  "modelsFetcher": {
    "url": "https://zro.moonmath.ai/v1/models",
    "type": "openai"
  },
  "passthroughModels": true
};
