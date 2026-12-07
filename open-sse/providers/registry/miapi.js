// OmniRoute #22297 transport port. Official API documentation: https://miapi.uk
// Keep account-specific discovery; no free-quota or pricing claim is inferred.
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
      "text": "OpenAI-compatible API-key provider. Sync the model list using your account key. Availability and limits depend on the provider account.",
      "apiKeyUrl": "https://miapi.uk"
    }
  },
  "category": "apikey",
  "authType": "apikey",
  "transport": {
    "baseUrl": "https://api.miapi.uk/v1/chat/completions",
    "validateUrl": "https://api.miapi.uk/v1/models"
  },
  "models": [
    {
      "id": "miapi-grounded",
      "name": "MIAPI Grounded"
    }
  ],
  "modelsFetcher": {
    "url": "https://api.miapi.uk/v1/models",
    "type": "openai"
  },
  "passthroughModels": true
};
