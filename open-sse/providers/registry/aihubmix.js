// OmniRoute #22297 transport port. Official API documentation: https://aihubmix.com
// Authenticated chat is also required for proxied health checks; never substitute /models.
export default {
  "id": "aihubmix",
  "priority": 120,
  "alias": "aihubmix",
  "uiAlias": "aihubmix",
  "display": {
    "name": "AIHubMix",
    "icon": "hub",
    "color": "#0369A1",
    "textIcon": "AH",
    "website": "https://aihubmix.com",
    "notice": {
      "text": "OpenAI-compatible API-key provider. The public catalog is for model discovery, not key validation. Key validation sends a one-token chat probe.",
      "apiKeyUrl": "https://aihubmix.com"
    }
  },
  "category": "apikey",
  "authType": "apikey",
  "transport": {
    "baseUrl": "https://aihubmix.com/v1/chat/completions",
    "probeUsesBaseUrl": true,
    "quirks": { "validationChatFallback": false }
  },
  "models": [
    {
      "id": "auto",
      "name": "Auto"
    }
  ],
  "modelsFetcher": {
    "url": "https://aihubmix.com/v1/models",
    "type": "openai"
  },
  "passthroughModels": true
};
