// OmniRoute #22297 connection port; official contract: https://api.bee.heossi.com/openapi.json
// The public model catalog cannot authenticate a key. Use the read-only account endpoint.
export default {
  "id": "bee",
  "priority": 120,
  "alias": "bee",
  "uiAlias": "bee",
  "display": {
    "name": "Bee-Heossi",
    "icon": "hub",
    "color": "#B45309",
    "textIcon": "BE",
    "website": "https://bee.heossi.com",
    "notice": {
      "text": "OpenAI-compatible API-key connection. Key validation reads authenticated account usage without generating a completion. The model catalog is public; account access and limits still apply.",
      "apiKeyUrl": "https://bee.heossi.com"
    }
  },
  "category": "apikey",
  "authType": "apikey",
  "transport": {
    "baseUrl": "https://api.bee.heossi.com/bee/chat/completions",
    "validateUrl": "https://api.bee.heossi.com/bee/usage",
    "quirks": {
      "validationChatFallback": false
    }
  },
  "models": [
    {
      "id": "bee-cell",
      "name": "Bee Cell"
    }
  ],
  "modelsFetcher": {
    "url": "https://api.bee.heossi.com/bee/models",
    "type": "openai"
  },
  "passthroughModels": true
};
