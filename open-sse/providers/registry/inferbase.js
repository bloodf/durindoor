// OmniRoute #22309 connection port. The public model list does not authenticate keys.
export const INFERBASE_AUTO_MODEL = "auto";
export default {
  "id": "inferbase",
  "priority": 120,
  "alias": "inferbase",
  "uiAlias": "inferbase",
  "display": {
    "name": "Inferbase",
    "icon": "hub",
    "color": "#2563EB",
    "textIcon": "IB",
    "website": "https://inferbase.ai",
    "notice": {
      "text": "API-key connection using the Auto routing model. Key validation reads account credits without generating a completion. Account limits apply.",
      "apiKeyUrl": "https://inferbase.ai"
    }
  },
  "category": "apikey",
  "authType": "apikey",
  "transport": {
    "baseUrl": "https://api.inferbase.ai/v1/chat/completions",
    "validateUrl": "https://api.inferbase.ai/api/v1/inference/credits",
    "executor": "inferbase",
    "quirks": {
      "validationChatFallback": false
    }
  },
  "models": [
    {
      "id": "auto",
      "name": "Inferbase Auto"
    }
  ]
};
