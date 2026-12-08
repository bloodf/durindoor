// OmniRoute #22297 transport port. Official API documentation: https://miapi.uk
// Authenticated chat is also required for proxied health checks; never substitute /models.
export default {
  "id": "miapi",
  "priority": 120,
  "alias": "miapi",
  "uiAlias": "miapi",
  "display": {
    "name": "MIAPI",
    "icon": "hub",
    "color": "#0369A1",
    "textIcon": "MI",
    "website": "https://miapi.uk",
    "notice": {
      "text": "OpenAI-compatible API-key provider. MIAPI Grounded is preconfigured; enter other account model IDs manually. Key validation sends a one-token chat probe.",
      "apiKeyUrl": "https://miapi.uk"
    }
  },
  "category": "apikey",
  "authType": "apikey",
  "transport": {
    "baseUrl": "https://api.miapi.uk/v1/chat/completions",
    "probeUsesBaseUrl": true,
    "quirks": { "validationChatFallback": false }
  },
  "models": [
    {
      "id": "miapi-grounded",
      "name": "MIAPI Grounded"
    }
  ],
  "passthroughModels": true
};
