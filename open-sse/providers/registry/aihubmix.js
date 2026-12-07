// OmniRoute #22297 transport port. Official API documentation: https://aihubmix.com
// Keep account-specific discovery; no free-quota or pricing claim is inferred.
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
      "text": "OpenAI-compatible API-key provider. Sync the model list using your account key. Availability and limits depend on the provider account.",
      "apiKeyUrl": "https://aihubmix.com"
    }
  },
  "category": "apikey",
  "authType": "apikey",
  "transport": {
    "baseUrl": "https://aihubmix.com/v1/chat/completions",
    "validateUrl": "https://aihubmix.com/v1/models"
  },
  "models": [],
  "modelsFetcher": {
    "url": "https://aihubmix.com/v1/models",
    "type": "openai"
  },
  "passthroughModels": true
};
