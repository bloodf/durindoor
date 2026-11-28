// Ported from OmniRoute release/v3.8.55 (4265bb2ad5477450a07d3a43ea33a62c6c874878),
// open-sse/config/providers/registry/zai-web/index.ts.
const MODELS = [
  { id: "glm-5.3-flash", name: "GLM-5.3-Flash", supportsReasoning: true, supportsVision: true },
  { id: "glm-5.3", name: "GLM-5.3", supportsReasoning: true },
  { id: "glm-5.2", name: "GLM-5.2", supportsReasoning: true },
];

/**
 * Capture/import profile (#2034). The only source-backed session location is the chat.z.ai Local
 * Storage item `token`: OmniRoute (MIT) open-sse/services/tokenExtractionConfig.ts, blob
 * d91c9cdb413b8fbc16c06d5bf506173c303235e7 at 4265bb2ad5477450a07d3a43ea33a62c6c874878, lists
 * `{ type: "localStorage", key: "token" }` and no cookie. So `cookieNames` stays empty: extension
 * capture and the import dialog carry that item alone, never a cookie beside it. The import API
 * stores it in `providerSpecificData.token` (see `apiKeyOptionalWith`), which the executor reads.
 * A token pasted by hand in Add Connection (`token=<value>`, Bearer or bare) is still accepted.
 * There is no in-page sign-in (`webLogin`): it can only capture cookies, and no source names a
 * chat.z.ai session cookie.
 */
export const ZAI_WEB_CREDENTIAL_PROFILE = Object.freeze({
  origin: "https://chat.z.ai",
  domains: ["chat.z.ai"],
  cookieNames: [],
  localStorageKeys: ["token"],
});

export default {
  id: "zai-web",
  priority: 252,
  alias: "zai-web",
  uiAlias: "zw",
  display: { name: "Z.ai Web", icon: "hub", color: "#2563EB", textIcon: "Z.ai", website: "https://chat.z.ai" },
  category: "webCookie",
  authType: "cookie",
  authHint: "Send the chat.z.ai Local Storage `token` with the cookie-capture extension or the import dialog, or paste that value in Add Connection. Each request also needs a browser-issued CAPTCHA proof.",
  // An imported Local Storage token is stored here instead of in the cookie field.
  apiKeyOptionalWith: "token",
  cookieImport: { ...ZAI_WEB_CREDENTIAL_PROFILE, extensionCapture: true },
  transport: { baseUrl: "https://chat.z.ai/api/v2/chat/completions", format: "openai", executor: "zai-web", authType: "cookie" },
  models: MODELS,
  serviceKinds: ["llm"],
};
