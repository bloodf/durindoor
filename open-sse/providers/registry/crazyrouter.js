// OmniRoute #22372 connection port, source b41111a9004aad1e57fc8abbd48607df2cab3b15.
// Use authenticated model discovery; never spend inference quota to validate a key.
export default {
  "id": "crazyrouter",
  "priority": 120,
  "alias": "crazyrouter",
  "uiAlias": "crazyrouter",
  "display": {
    "name": "Crazyrouter",
    "icon": "hub",
    "color": "#475569",
    "textIcon": "CR",
    "website": "https://crazyrouter.com",
    "notice": {
      "text": "OpenAI-compatible API-key connection. Discover models using your account credentials; model access and account limits apply.",
      "apiKeyUrl": "https://crazyrouter.com"
    }
  },
  "category": "apikey",
  "authType": "apikey",
  "transport": {
    "baseUrl": "https://api.crazyrouter.com/v1/chat/completions",
    "validateUrl": "https://api.crazyrouter.com/v1/models",
    "quirks": {
      "validationChatFallback": false
    }
  },
  "models": [],
  "modelsFetcher": {
    "url": "https://api.crazyrouter.com/v1/models",
    "type": "openai"
  },
  "passthroughModels": true
};
