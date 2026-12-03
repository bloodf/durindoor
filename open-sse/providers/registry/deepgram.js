import { DEEPGRAM_TTS_MODELS } from "../../services/providerParity/native-deepgram-tts/config.js";

export default {
  id: "deepgram",
  priority: 20,
  alias: "deepgram",
  aliases: [
    "dg",
  ],
  uiAlias: "dg",
  display: {
    name: "Deepgram",
    icon: "mic",
    color: "#13EF93",
    textIcon: "DG",
    website: "https://deepgram.com",
    notice: {
      text: "$200 free credit on signup (no card required). Aura-1: $0.015/1k chars, Aura-2: $0.030/1k chars (Pay-As-You-Go).",
      apiKeyUrl: "https://console.deepgram.com/api-keys",
    },
  },
  category: "apikey",
  authType: "apikey",
  transport: {
    baseUrl: "https://api.deepgram.com/v1/listen",
  },
  models: [
    { id: "nova-3", name: "Nova 3", params: ["language", "diarize_model"], kind: "stt" },
    { id: "nova-2", name: "Nova 2", params: ["language", "diarize_model"], kind: "stt" },
    { id: "whisper-large", name: "Whisper Large", params: ["language", "diarize_model"], kind: "stt" },
    { id: "nova", name: "Nova", params: ["language", "diarize_model"], kind: "stt" },
    // Aura speech (the model is the voice) through the native adapter in
    // TTS_ADAPTERS; discovered Aura-1/Aura-2 ids matching the adapter's pattern also run.
    ...DEEPGRAM_TTS_MODELS.map(({ id, name }) => ({ id, name, kind: "tts" })),
  ],
  // No ttsConfig: the adapter is registered in TTS_ADAPTERS, so the generic
  // FORMAT_HANDLERS.deepgram stays unreachable.
  serviceKinds: ["stt", "tts"],
  sttConfig: { baseUrl: "https://api.deepgram.com/v1/listen", authType: "apikey", authHeader: "token", format: "deepgram" },
};
