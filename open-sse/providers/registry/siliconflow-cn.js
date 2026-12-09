// OmniRoute #22372 connection port, source b41111a9004aad1e57fc8abbd48607df2cab3b15.
// Use authenticated model discovery; never spend inference quota to validate a key.
export default {
  "id": "siliconflow-cn",
  "priority": 120,
  "alias": "siliconflow-cn",
  "uiAlias": "siliconflow-cn",
  "display": {
    "name": "SiliconFlow China",
    "icon": "hub",
    "color": "#475569",
    "textIcon": "SC",
    "website": "https://siliconflow.cn",
    "notice": {
      "text": "OpenAI-compatible API-key connection. Discover models using your account credentials; model access and account limits apply.",
      "apiKeyUrl": "https://siliconflow.cn"
    }
  },
  "category": "apikey",
  "authType": "apikey",
  "transport": {
    "baseUrl": "https://api.siliconflow.cn/v1/chat/completions",
    "validateUrl": "https://api.siliconflow.cn/v1/models",
    "quirks": {
      "validationChatFallback": false
    }
  },
  "models": [],
  "modelsFetcher": {
    "url": "https://api.siliconflow.cn/v1/models",
    "type": "openai"
  },
  "passthroughModels": true
};
