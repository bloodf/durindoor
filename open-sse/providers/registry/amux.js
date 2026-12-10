// OmniRoute #22372 connection port, source b41111a9004aad1e57fc8abbd48607df2cab3b15.
// Official key verification contract: https://amux.ai/api-reference/platform/me
// Public /v1/models returns HTTP 200 without authentication; validate via GET /v1/me
// without spending inference quota.
export default {
  "id": "amux",
  "priority": 120,
  "alias": "amux",
  "uiAlias": "amux",
  "display": {
    "name": "Amux AI",
    "icon": "hub",
    "color": "#475569",
    "textIcon": "AM",
    "website": "https://amux.ai",
    "notice": {
      "text": "OpenAI-compatible API-key connection. Key validation verifies account identity via GET /v1/me without generating a completion. Public model discovery does not validate your key; model access and account limits apply.",
      "apiKeyUrl": "https://amux.ai"
    }
  },
  "category": "apikey",
  "authType": "apikey",
  "transport": {
    "baseUrl": "https://gateway.amux.ai/v1/chat/completions",
    "validateUrl": "https://gateway.amux.ai/v1/me",
    "quirks": {
      "validationChatFallback": false
    }
  },
  "models": [],
  "modelsFetcher": {
    "url": "https://gateway.amux.ai/v1/models",
    "type": "openai"
  },
  "passthroughModels": true
};
