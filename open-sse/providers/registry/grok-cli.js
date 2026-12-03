/**
 * Grok CLI / Grok Build (cli-chat-proxy.grok.com)
 *
 * Source of truth: HAR capture of official grok-shell/grok-pager talking to
 * https://cli-chat-proxy.grok.com (OpenAI Responses API).
 *
 * Distinct from:
 *  - `xai`      → api.x.ai (API key / Grok Build OAuth PKCE)
 *  - `grok-web` → grok.com web SSO cookie
 *
 * Ported from decolua/9router#2502 (device-code OAuth + Responses executor).
 */
import xai from "./xai.js";

// cli-chat-proxy rejects older CLI identities with HTTP 426 (9router 6b9dc54).
export const GROK_CLI_VERSION = "1.0.44";
export const GROK_CLI_SHELL_USER_AGENT = `grok-shell/${GROK_CLI_VERSION} (linux; x86_64)`;
export const GROK_CLI_PAGER_USER_AGENT = `grok-pager/${GROK_CLI_VERSION} grok-shell/${GROK_CLI_VERSION} (linux; x86_64)`;

export default {
  id: "grok-cli",
  priority: 42,
  // `gb` is the established primary alias (model catalog is keyed by primary
  // alias, see open-sse/providers/index.js). Keep the upstream aliases as
  // secondary lookups while leaving `gc` reserved for Gemini CLI.
  alias: "gb",
  aliases: ["gcli", "grok-build"],
  uiAlias: "gb",
  display: {
    name: "Grok CLI (Grok Build)",
    icon: "terminal",
    color: "#111827",
    textIcon: "GC",
    website: "https://x.ai",
    notice: {
      text: "Sign in with your xAI / Grok account via device code. Uses Grok Build subscription credits (cli-chat-proxy.grok.com).",
      signupUrl: "https://grok.com/supergrok",
    },
  },
  category: "oauth",
  authModes: ["oauth"],
  hasOAuth: true,
  thinkingConfig: {
    options: ["low", "medium", "high", "xhigh"],
    defaultMode: "high",
  },
  transport: {
    // OpenAI Responses API on the Grok CLI chat proxy.
    baseUrl: "https://cli-chat-proxy.grok.com/v1/responses",
    format: "openai-responses",
    forceStream: true,
    modelsUrl: "https://cli-chat-proxy.grok.com/v1/models",
    userUrl: "https://cli-chat-proxy.grok.com/v1/user",
    clientVersion: GROK_CLI_VERSION,
    clientIdentifier: "grok-pager",
    tokenAuth: "xai-grok-cli",
    headers: {
      "User-Agent": GROK_CLI_PAGER_USER_AGENT,
      "x-xai-token-auth": "xai-grok-cli",
      "x-grok-client-identifier": "grok-pager",
      "x-grok-client-version": GROK_CLI_VERSION,
      "x-authenticateresponse": "authenticate-response",
    },
    // Chat accepts the Responses `prompt_cache_key` extension after lowering.
    quirks: { preservePromptCacheKey: true },
    // Compaction threshold mirrored from CLI (x-compaction-at).
    compactionAt: 400000,
    retry: {
      429: { attempts: 2, delayMs: 2000 },
      502: { attempts: 2, delayMs: 1500 },
      503: { attempts: 2, delayMs: 1500 },
    },
  },
  models: [
    {
      id: "grok-build",
      name: "Grok Build",
      contextLength: 256000,
      unsupportedParams: ["presencePenalty", "frequencyPenalty", "logprobs", "topLogprobs"],
    },
    {
      id: "grok-composer-2.5-fast",
      name: "Grok Composer 2.5 Fast",
      contextLength: 200000,
      unsupportedParams: ["presencePenalty", "frequencyPenalty", "logprobs", "topLogprobs"],
    },
    // Grok 4.5 family served by cli-chat-proxy; effort suffixes are virtual
    // models that map to the same upstream id with a reasoning effort.
    { id: "grok-4.5", name: "Grok 4.5", contextLength: 500000 },
    { id: "grok-4.5-high", name: "Grok 4.5 (High)", upstreamModelId: "grok-4.5", contextLength: 500000 },
    { id: "grok-4.5-medium", name: "Grok 4.5 (Medium)", upstreamModelId: "grok-4.5", contextLength: 500000 },
    { id: "grok-4.5-low", name: "Grok 4.5 (Low)", upstreamModelId: "grok-4.5", contextLength: 500000 },
    // Grok 4.7 is the Grok Build default and takes the same effort levels as 4.6.
    { id: "grok-4.7", name: "Grok 4.7", contextLength: 500000 },
    // Accepted by the CLI proxy although absent from its model discovery.
    { id: "grok-4.7-build-fast", name: "Grok 4.7 Build Fast", contextLength: 500000 },
    { id: "grok-code-fast-1", name: "Grok Code Fast 1" },
    { id: "grok-4.7-xhigh", name: "Grok 4.7 (XHigh)", upstreamModelId: "grok-4.7", contextLength: 500000 },
    { id: "grok-4.7-high", name: "Grok 4.7 (High)", upstreamModelId: "grok-4.7", contextLength: 500000 },
    { id: "grok-4.7-medium", name: "Grok 4.7 (Medium)", upstreamModelId: "grok-4.7", contextLength: 500000 },
    { id: "grok-4.7-low", name: "Grok 4.7 (Low)", upstreamModelId: "grok-4.7", contextLength: 500000 },
    // Grok 4.6 accepts xhigh in addition to the established effort levels.
    { id: "grok-4.6", name: "Grok 4.6", contextLength: 500000 },
    { id: "grok-4.6-xhigh", name: "Grok 4.6 (XHigh)", upstreamModelId: "grok-4.6", contextLength: 500000 },
    { id: "grok-4.6-high", name: "Grok 4.6 (High)", upstreamModelId: "grok-4.6", contextLength: 500000 },
    { id: "grok-4.6-medium", name: "Grok 4.6 (Medium)", upstreamModelId: "grok-4.6", contextLength: 500000 },
    { id: "grok-4.6-low", name: "Grok 4.6 (Low)", upstreamModelId: "grok-4.6", contextLength: 500000 },
    // Grok Imagine video on the CLI proxy: synchronous /v1/video/generations
    // only (native-grok-cli-video). No videoConfig: the /v1/videos proxy does
    // not send the Grok CLI media headers. Kept inline (not imported from the
    // adapter config) because that config imports this file's CLI version.
    { id: "grok-imagine-video", name: "Grok Imagine Video (OAuth)", kind: "video" },
    // Grok voice on api.x.ai with the OAuth token and the Grok CLI identity
    // (native-grok-cli-tts-stt, register-wave2-tts-stt). Kept inline for the
    // same import-cycle reason as the video row; the module test pins them to
    // GROK_TTS_MODELS / GROK_STT_MODELS.
    { id: "grok-tts", name: "Grok Text to Speech (OAuth)", kind: "tts" },
    { id: "grok-voice-transcribe-2.0", name: "Grok Voice Transcribe 2.0 (OAuth)", kind: "stt" },
  ],
  serviceKinds: ["llm", "video", "tts", "stt"],
  // GROK_CLI_TTS_CONFIG / GROK_CLI_STT_CONFIG, inline (see above). Speech runs
  // the `grok-cli` adapter in TTS_ADAPTERS; transcription runs the grok-stt
  // branch in sttCore. Both send the OAuth access token to https://api.x.ai
  // only, ignore connection base URLs, and the non-openai format keeps
  // translations off.
  ttsConfig: {
    baseUrl: "https://api.x.ai/v1/tts",
    authType: "oauth",
    authHeader: "bearer",
    format: "grok-tts",
    supportedFormats: ["mp3", "wav", "pcm", "mulaw", "alaw"],
  },
  sttConfig: {
    baseUrl: "https://api.x.ai/v1/stt",
    authType: "oauth",
    authHeader: "bearer",
    format: "grok-stt",
    translationModels: [],
  },
  passthroughModels: true,
  oauth: {
    // Same public client_id as the existing xai OAuth client.
    clientId: xai.transport.clientId,
    deviceCodeUrl: "https://auth.x.ai/oauth2/device/code",
    tokenUrl: "https://auth.x.ai/oauth2/token",
    refreshUrl: "https://auth.x.ai/oauth2/token",
    // Device-code flow (no PKCE) to auth.x.ai.
    flowType: "device_code",
    // HAR scope includes conversations read/write beyond the api-only xai scope.
    scope:
      "openid profile email offline_access grok-cli:access api:access conversations:read conversations:write",
    referrer: "grok-build",
    refresh: { encoding: "form" },
    refreshLeadMs: 5 * 60 * 1000,
  },
  features: { usage: true, oauth: true },
  usage: { url: "https://cli-chat-proxy.grok.com/v1/billing?format=credits", userUrl: "https://cli-chat-proxy.grok.com/v1/user?include=subscription" },
}
