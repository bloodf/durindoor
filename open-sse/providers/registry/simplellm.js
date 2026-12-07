// OmniRoute #22297 transport port. Official API documentation: https://simplellm.eu/docs/
// Keep account-specific discovery; no free-quota or pricing claim is inferred.
export default {
  "id": "simplellm",
  "priority": 120,
  "alias": "simplellm",
  "uiAlias": "simplellm",
  "display": {
    "name": "SimpleLLM",
    "icon": "hub",
    "color": "#0369A1",
    "textIcon": "SL",
    "website": "https://simplellm.eu",
    "notice": {
      "text": "OpenAI-compatible API-key provider. Sync the model list using your account key. Availability and limits depend on the provider account.",
      "apiKeyUrl": "https://simplellm.eu"
    }
  },
  "category": "apikey",
  "authType": "apikey",
  "transport": {
    "baseUrl": "https://api.simplellm.eu/v1/chat/completions",
    "validateUrl": "https://api.simplellm.eu/v1/models"
  },
  "models": [],
  "modelsFetcher": {
    "url": "https://api.simplellm.eu/v1/models",
    "type": "openai"
  },
  "passthroughModels": true
};
