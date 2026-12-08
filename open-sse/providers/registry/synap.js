// OmniRoute #22297 connection port; authentication contract: https://synap402.com/openapi.json
export default {
  "id": "synap",
  "priority": 120,
  "alias": "synap",
  "uiAlias": "synap",
  "display": {
    "name": "Synap",
    "icon": "hub",
    "color": "#475569",
    "textIcon": "SY",
    "website": "https://synap402.com",
    "notice": {
      "text": "OpenAI-compatible API-key connection. Validation checks account authentication without generating a completion. Public model discovery does not validate your key; account access and limits apply.",
      "apiKeyUrl": "https://synap402.com"
    }
  },
  "category": "apikey",
  "authType": "apikey",
  "transport": {
    "baseUrl": "https://synap402.com/v1/chat/completions",
    "validateUrl": "https://synap402.com/v1/",
    "quirks": {
      "validationChatFallback": false
    }
  },
  "models": [],
  "modelsFetcher": {
    "url": "https://synap402.com/v1/models",
    "type": "openai"
  },
  "passthroughModels": true
};
