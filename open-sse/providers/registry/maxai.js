// Ported from OmniRoute release/v3.8.55 (4265bb2ad5477450a07d3a43ea33a62c6c874878),
// open-sse/config/providers/registry/maxai/index.ts and executors/maxai.ts.
import { MAXAI_IMAGE_MODELS, MAXAI_IMAGE_SIZES, MAXAI_IMAGE_URL } from "../../services/providerParity/native-maxai-image/config.js";

export const cookieCaptureProfile = Object.freeze({
  origin: "https://www.maxai.co",
  domains: ["maxai.co", "maxai.me"],
  cookieNames: ["access_token", "device_id", "user_id"],
  validationProbe: { url: "https://api.maxai.me/models/get_config", method: "GET", okStatus: [200] },
});
const models = [
  { id: "gpt-5.6-luna", name: "GPT-5.6 Luna", contextLength: 1050000, supportsVision: true },
  { id: "claude-haiku-4-5", name: "Claude Haiku 4.5", contextLength: 200000, supportsVision: true },
  { id: "gemini-3-1-flash-lite", name: "Gemini 3.1 Flash Lite", contextLength: 1000000, supportsVision: true },
  { id: "grok-4-1-fast-non-reasoning", name: "Grok 4.1 Fast", contextLength: 2000000 },
  { id: "llama-3.3-70b", name: "Llama 3.3 70B", contextLength: 128000 },
  { id: "deepseek-v3.2", name: "DeepSeek V3.2", contextLength: 128000 },
  { id: "gpt-5.6", name: "GPT-5.6", contextLength: 1050000, supportsVision: true },
  { id: "claude-5-sonnet", name: "Claude 5 Sonnet", contextLength: 1000000 },
  { id: "grok-4-1-fast-reasoning", name: "Grok 4.1 Fast (Reasoning)", contextLength: 2000000, supportsReasoning: true },
  { id: "gpt-5.6-thinking", name: "GPT-5.6 Thinking", contextLength: 1050000, supportsReasoning: true, supportsVision: true },
  { id: "gemini-3.1-pro-preview", name: "Gemini 3.1 Pro Preview", contextLength: 1000000, supportsReasoning: true, supportsVision: true },
  { id: "grok-4.5", name: "Grok 4.5", contextLength: 500000, supportsReasoning: true },
  { id: "deepseek-r1", name: "DeepSeek R1", contextLength: 128000, supportsReasoning: true },
];
export default {
  id: "maxai", alias: "mx",
  display: { name: "MaxAI", icon: "hub", color: "#6B5CE7", textIcon: "MX", website: "https://www.maxai.co", notice: { text: "Paste a complete MaxAI session object with accessToken, deviceId and userId, plus refreshToken if you have it. The extension cannot capture MaxAI: no source names its site cookies or storage keys.", apiKeyUrl: "https://www.maxai.co/app/" } },
  category: "webCookie", authType: "cookie", authHint: "Paste a complete session object {\"accessToken\",\"deviceId\",\"userId\",\"refreshToken\"} from an authorized export. A legacy access_token, device_id and user_id Cookie header is still accepted.",
  // #2034: no inspected source names MaxAI site cookies, so the extension cannot capture them.
  // The dashboard keeps the legacy manual Cookie header, cURL and HAR import for existing accounts.
  cookieImport: { ...cookieCaptureProfile, extensionCapture: false },
  serviceKinds: ["llm", "image"], transport: { baseUrl: "https://api.maxai.me/gpt/cwc/chat", format: "openai", executor: "maxai", authType: "cookie" },
  // Images through the native signed adapter in IMAGE_ADAPTERS (`maxai`, `mx`); same session tuple as chat.
  models: [...models, ...MAXAI_IMAGE_MODELS.map(({ id, name }) => ({ id, name, kind: "image" }))], passthroughModels: true,
  imageConfig: { baseUrl: MAXAI_IMAGE_URL, authType: "cookie", supportedSizes: [...MAXAI_IMAGE_SIZES] },
};
