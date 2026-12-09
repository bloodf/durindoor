import { isString } from "../../utils/typeChecks.js";
// OmniRoute #22322: project-scoped Personal Access Token connection.
export const JAMAI_BASE_CHAT_MODEL = "ellm/meta-llama/Llama-3.1-8B-Instruct";
export function buildJamaiBaseProjectHeaders(projectId) {
  const value = isString(projectId) ? projectId.trim() : "";
  return /^[a-z0-9_-]{1,200}$/i.test(value) ? { "X-PROJECT-ID": value } : {};
}
export default {
  id: "jamaibase", priority: 120, alias: "jamaibase", uiAlias: "jamaibase",
  display: { name: "JamAI Base", icon: "hub", color: "#2563EB", textIcon: "JB", website: "https://www.jamaibase.com", notice: { text: "Connect a personal access token and optional project ID. Model access and account limits apply.", apiKeyUrl: "https://cloud.jamaibase.com" } },
  category: "apikey", authType: "apikey",
  transport: { baseUrl: "https://api.jamaibase.com/api/v1/chat/completions", validateUrl: "https://api.jamaibase.com/api/v1/models?capabilities=chat", executor: "jamaibase", quirks: { validationChatFallback: false } },
  models: [{ id: JAMAI_BASE_CHAT_MODEL, name: "ELLM Meta Llama 3.1 8B" }],
  modelsFetcher: { url: "https://api.jamaibase.com/api/v1/models?capabilities=chat", type: "openai" },
  passthroughModels: true
};
