// OmniRoute #22297 connection port; authentication contract: https://infron.ai/docs/billing-apis
export default {
  "id": "infron",
  "priority": 120,
  "alias": "infron",
  "uiAlias": "infron",
  "display": {
    "name": "Infron",
    "icon": "hub",
    "color": "#475569",
    "textIcon": "IN",
    "website": "https://infron.ai",
    "notice": {
      "text": "OpenAI-compatible API-key connection. Validation checks account authentication without generating a completion. Public model discovery does not validate your key; account access and limits apply.",
      "apiKeyUrl": "https://infron.ai"
    }
  },
  "category": "apikey",
  "authType": "apikey",
  "transport": {
    "baseUrl": "https://llm.onerouter.pro/v1/chat/completions",
    "validateUrl": "https://api.onerouter.pro/v1/balance",
    "quirks": {
      "validationChatFallback": false
    }
  },
  "models": [],
  "modelsFetcher": {
    "url": "https://llm.onerouter.pro/v1/models",
    "type": "openai"
  },
  "passthroughModels": true
};
