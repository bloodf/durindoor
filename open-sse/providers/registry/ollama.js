import { CLAUDE_API_HEADERS } from "../shared.js";

export default {
  id: "ollama",
  priority: 30,
  hidden: true,
  alias: "ollama",
  aliases: ["ollama-search"],
  display: {
    name: "Ollama Cloud",
    icon: "cloud",
    color: "#ffffffff",
    textIcon: "OL",
    website: "https://ollama.com",
    notice: {
      text: "No free plan: cloud models are pay per token or covered by paid plans (checked 2026-11-23).",
      apiKeyUrl: "https://ollama.com/settings/keys",
    },
  },
  category: "freeTier",
  authType: "apikey",
  authModes: ["apikey"],
  quirks: {
    preserveNativeClaudeThinking: true,
    normalizeNativeClaudeTransport: true,
    dropClaudeCacheControl: true,
    claudeImagesRequireBase64: true,
  },
  thinkingFormat: "ollama",
  transport: {
    baseUrl: "https://ollama.com/api/chat",
    validateUrl: "https://ollama.com/api/tags",
    format: "ollama",
  },
  // Multi-endpoint: pick the transport matching client sourceFormat to skip translation.
  transports: [
    {
      format: "claude",
      baseUrl: "https://ollama.com/v1/messages",
      headers: { ...CLAUDE_API_HEADERS },
      // COMP-04: ollama cloud authenticates with Authorization: Bearer (same scheme as the
      // working /api/chat path — ollama.com auth domain), NOT the Anthropic-compat x-api-key
      // convention. Confirmed by live probe: x-api-key raw → 401 Unauthorized.
      auth: { combined: true, header: "Authorization", scheme: "bearer" },
    },
  ],
  models: [
    { id: "gpt-oss:120b", name: "GPT OSS 120B" },
    { id: "kimi-k2.5", name: "Kimi K2.5" },
    { id: "glm-5", name: "GLM 5" },
    { id: "minimax-m2.5", name: "MiniMax M2.5" },
    { id: "glm-4.7-flash", name: "GLM 4.7 Flash" },
    { id: "qwen3.5", name: "Qwen3.5" },
    { id: "minimax-m3", name: "MiniMax M3" },
    { id: "deepseek-v4.1-flash:cloud", name: "DeepSeek V4.1 Flash" },
    { id: "gpt-oss:20b", name: "GPT-OSS 20B" },
    { id: "deepseek-v4-pro", name: "DeepSeek V4 Pro" },
    { id: "deepseek-v4-flash", name: "DeepSeek V4 Flash" },
    { id: "kimi-k2.6", name: "Kimi K2.6" },
    { id: "glm-5.1", name: "GLM 5.1" },
    { id: "glm-5.2", name: "GLM 5.2" },
    { id: "minimax-m2.7", name: "MiniMax M2.7" },
    { id: "gemma4:31b", name: "Gemma 4 31B" },
    { id: "nemotron-3-super", name: "NVIDIA Nemotron 3 Super" },
    { id: "qwen3.5:397b", name: "Qwen 3.5 397B" },
  ],
  serviceKinds: ["llm", "webSearch", "webFetch"],
  searchConfig: {
    baseUrl: "https://ollama.com/api/web_search",
    method: "POST",
    authType: "apikey",
    authHeader: "bearer",
    costPerQuery: 0,
    freeMonthlyQuota: 1000,
    searchTypes: ["web"],
    defaultMaxResults: 5,
    maxMaxResults: 10,
    timeoutMs: 10000,
    cacheTTLMs: 300000,
  },
  fetchConfig: {
    baseUrl: "https://ollama.com/api/web_fetch",
    method: "POST",
    authType: "apikey",
    authHeader: "bearer",
    costPerQuery: 0,
    freeMonthlyQuota: 1000,
    formats: ["markdown"],
    maxCharacters: 4096,
    truncateBytes: 4096,
    timeoutMs: 5000,
  },
  features: {
    usage: true,
    // Ollama Cloud authenticates with an API key (ollama.com/settings/keys), so it
    // must also join USAGE_APIKEY_PROVIDERS (derived from `usageApikey`) or the
    // /api/usage/[connectionId] route rejects key-based cloud connections before
    // the dispatcher runs. ollama-local intentionally stays unregistered.
    usageApikey: true,
  },
};
