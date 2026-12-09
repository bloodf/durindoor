// OmniRoute #22372 connection port, source b41111a9004aad1e57fc8abbd48607df2cab3b15.
// Use authenticated model discovery; never spend inference quota to validate a key.
export default {
  "id": "apimart",
  "priority": 120,
  "alias": "apimart",
  "uiAlias": "apimart",
  "display": {
    "name": "APIMart",
    "icon": "hub",
    "color": "#475569",
    "textIcon": "AP",
    "website": "https://apimart.ai",
    "notice": {
      "text": "OpenAI-compatible API-key connection. Discover models using your account credentials; model access and account limits apply.",
      "apiKeyUrl": "https://apimart.ai"
    }
  },
  "category": "apikey",
  "authType": "apikey",
  "transport": {
    "baseUrl": "https://api.apimart.ai/v1/chat/completions",
    "validateUrl": "https://api.apimart.ai/v1/models",
    "quirks": {
      "validationChatFallback": false
    }
  },
  "models": [],
  "modelsFetcher": {
    "url": "https://api.apimart.ai/v1/models",
    "type": "openai"
  },
  "passthroughModels": true
};
