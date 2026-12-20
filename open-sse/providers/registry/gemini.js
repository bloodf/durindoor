import { GOOGLE_OAUTH_CLIENT } from "../shared.js";
import { GEMINI_MUSIC_CONFIG } from "../../services/providerParity/native-google-music/config.js";

export default {
  id: "gemini",
  priority: 50,
  hasFree: true,
  alias: "gemini",
  display: {
    name: "Gemini",
    icon: "diamond",
    color: "#4285F4",
    textIcon: "GE",
    website: "https://ai.google.dev",
    notice: {
      apiKeyUrl: "https://aistudio.google.com/app/apikey",
    },
  },
  category: "freeTier",
  features: { usage: true, usageApikey: true },
  mediaPriority: 1,
  transport: {
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/models",
    format: "gemini",
    clientId: GOOGLE_OAUTH_CLIENT.clientId, // Set via env var — see SECRETS_AND_CONFIG.md
    clientSecret: GOOGLE_OAUTH_CLIENT.clientSecret, // Set via env var — see SECRETS_AND_CONFIG.md
    auth: {
      apiKey: {
        header: "x-goog-api-key",
        scheme: "raw",
      },
      oauth: {
        header: "Authorization",
        scheme: "bearer",
      },
    },
  },
  models: [
    // Gemini 4 Argon (upstream 9router 29fc880e).
    { id: "gemini-4-hydrogen", name: "Gemini 4 Hydrogen" },
    { id: "gemini-4-argon", name: "Gemini 4 Argon" },
    { id: "gemini-4-carbon", name: "Gemini 4 Carbon", toolCalling: true, supportsVision: true },
    { id: "gemini-4-neon", name: "Gemini 4 Neon", contextLength: 1048576, maxOutputTokens: 65536, supportsVision: true, toolCalling: true, supportsReasoning: true },
    // Gemini Helium, GA 2026-12-18: 1,048,576 context, 65,536 default output, thinking levels
    // minimal..xhigh (https://ai.google.dev/gemini-api/docs/models/gemini-helium).
    { id: "gemini-helium", name: "Gemini Helium", contextLength: 1048576, maxOutputTokens: 65536, supportsVision: true, toolCalling: true, supportsReasoning: true },
    { id: "gemini-3.8-flash", name: "Gemini 3.8 Flash", contextLength: 1048576, maxOutputTokens: 65536, supportsVision: true, toolCalling: true, supportsReasoning: true },
    { id: "gemini-3.7-flash", name: "Gemini 3.7 Flash" },
    { id: "gemini-3.6-flash", name: "Gemini 3.6 Flash" },
    { id: "gemini-3.5-flash", name: "Gemini 3.5 Flash" },
    { id: "gemini-3.5-flash-lite", name: "Gemini 3.5 Flash Lite" },
    { id: "gemini-3.1-pro-preview", name: "Gemini 3.1 Pro Preview" },
    { id: "gemini-3.1-flash-lite", name: "Gemini 3.1 Flash Lite" },
    { id: "gemini-3-flash-preview", name: "Gemini 3 Flash Preview" },
    { id: "gemini-2.5-pro", name: "Gemini 2.5 Pro" },
    { id: "gemini-2.5-flash", name: "Gemini 2.5 Flash" },
    { id: "gemini-2.5-flash-lite", name: "Gemini 2.5 Flash Lite" },
    { id: "gemma-4-31b-it", name: "Gemma 4 31B IT" },
    { id: "gemini-embedding-2-preview", name: "Gemini Embedding 2 Preview", kind: "embedding" },
    { id: "gemini-embedding-2", name: "Gemini Embedding 2", kind: "embedding" },
    { id: "gemini-embedding-001", name: "Gemini Embedding 001", kind: "embedding" },
    { id: "text-embedding-005", name: "Text Embedding 005", kind: "embedding" },
    { id: "text-embedding-004", name: "Text Embedding 004 (Legacy)", kind: "embedding" },
    { id: "gemini-3.1-flash-image", name: "Gemini 3.1 Flash Image (Nano Banana 2)", params: [], kind: "image" },
    { id: "gemini-3.1-flash-lite-image", name: "Gemini 3.1 Flash Lite Image (Nano Banana 2 Lite)", params: [], kind: "image" },
    { id: "gemini-3-pro-image", name: "Gemini 3 Pro Image (Nano Banana Pro)", params: [], kind: "image" },
    { id: "gemini-2.5-flash-image", name: "Gemini 2.5 Flash Image (Nano Banana)", params: [], kind: "image" },
    { id: "gemini-3.8-flash-tts", name: "Gemini 3.8 Flash TTS", kind: "tts" },
    { id: "gemini-3.8-flash-lite-tts", name: "Gemini 3.8 Flash Lite TTS", kind: "tts" },
    { id: "gemini-3.1-flash-tts-preview", name: "Gemini 3.1 Flash TTS", kind: "tts" },
    { id: "gemini-2.5-flash-preview-tts", name: "Gemini 2.5 Flash TTS", kind: "tts" },
    { id: "gemini-2.5-pro-preview-tts", name: "Gemini 2.5 Pro TTS", kind: "tts" },
    { id: "gemini-3.5-transcribe", name: "Gemini 3.5 Transcribe", params: ["language","custom_vocabulary","mode","diarization_mode","timestamp_granularities"], kind: "stt" },
    { id: "gemini-3.8-live", name: "Gemini 3.8 Live", kind: "live" },
    { id: "gemini-3.8-live-extended-thinking", name: "Gemini 3.8 Live Extended Thinking", kind: "live", supportsReasoning: true },
    { id: "gemini-3.5-transcribe-live", name: "Gemini 3.5 Transcribe Live", kind: "live" },
    // Same id as the live row: sttCore also accepts it for file transcription,
    // so publish an stt row too (the catalog keeps one row per id otherwise).
    { id: "gemini-3.5-transcribe-live", name: "Gemini 3.5 Transcribe Live", kind: "stt" },
    { id: "embedding-001", name: "Embedding 001", dimensions: 768, kind: "embedding" },
    // Lyria 3 runs the native music adapter (musicGenerationCore) on this same
    // connection; these ids are music, never chat.
    ...GEMINI_MUSIC_CONFIG.models.map(({ id, name }) => ({ id, name, kind: "music" })),
  ],
  serviceKinds: ["llm","embedding","image","imageToText","webSearch","tts","stt","live","music"],
  ttsConfig: {
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/models",
    authType: "apikey",
    authHeader: "key",
    format: "gemini-tts",
    defaultModel: "gemini-3.8-flash-tts",
    models: [
      { id: "gemini-3.8-flash-tts", name: "Gemini 3.8 Flash TTS" },
      { id: "gemini-3.8-flash-lite-tts", name: "Gemini 3.8 Flash Lite TTS" },
      { id: "gemini-2.5-flash-preview-tts", name: "Gemini 2.5 Flash TTS" },
      { id: "gemini-2.5-pro-preview-tts", name: "Gemini 2.5 Pro TTS" },
      { id: "gemini-3.1-flash-tts-preview", name: "Gemini 3.1 Flash TTS" },
    ],
  },
  sttConfig: {
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/models",
    authType: "apikey",
    authHeader: "key",
    format: "gemini-stt",
    models: [
      { id: "gemini-3.5-transcribe", name: "Gemini 3.5 Transcribe" },
      // Gemini Live file transcription: the kind "live" row above stays for the
      // realtime relay; sttCore sends this id to the native Live adapter.
      { id: "gemini-3.5-transcribe-live", name: "Gemini 3.5 Transcribe Live" },
      { id: "gemini-2.5-pro", name: "Gemini 2.5 Pro" },
      { id: "gemini-2.5-flash", name: "Gemini 2.5 Flash" },
      { id: "gemini-2.5-flash-lite", name: "Gemini 2.5 Flash Lite" },
    ],
  },
  embeddingConfig: { baseUrl: "https://generativelanguage.googleapis.com/v1beta/models", authType: "apikey", authHeader: "key" },
  musicConfig: {
    baseUrl: GEMINI_MUSIC_CONFIG.baseUrl,
    authType: GEMINI_MUSIC_CONFIG.authType,
    authHeader: GEMINI_MUSIC_CONFIG.authHeader,
    format: GEMINI_MUSIC_CONFIG.format,
  },
  imageConfig: { baseUrl: "https://generativelanguage.googleapis.com/v1beta/models" },
  searchViaChat: {
    defaultModel: "gemini-2.5-flash",
    endpoint: "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
    pricingUrl: "https://ai.google.dev/pricing",
    freeTier: "Free tier: 15 RPM, 1M tokens/day on gemini-2.5-flash via AI Studio.",
  },
};
