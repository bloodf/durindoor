import { ELEVENLABS_STT_CONFIG, ELEVENLABS_STT_MODELS } from "../../services/providerParity/native-elevenlabs-stt/config.js";

export default {
  id: "elevenlabs",
  alias: "el",
  display: {
    name: "ElevenLabs",
    icon: "record_voice_over",
    color: "#6C47FF",
    textIcon: "EL",
    website: "https://elevenlabs.io",
    notice: {
      apiKeyUrl: "https://elevenlabs.io/app/settings/api-keys"
    }
  },
  category: "apikey",
  authType: "apikey",
  serviceKinds: [
    "tts",
    "stt"
  ],
  // Scribe transcription runs the native adapter (sttCore); TTS is unchanged.
  // yieldToBareIds stays set: the bare KIE id elevenlabs/speech-to-text is KIE's.
  models: ELEVENLABS_STT_MODELS.map(({ id, name }) => ({ id, name, kind: "stt" })),
  sttConfig: { ...ELEVENLABS_STT_CONFIG, translationModels: [] },
  ttsConfig: {
    baseUrl: "https://api.elevenlabs.io/v1/text-to-speech",
    authType: "apikey",
    authHeader: "xi-api-key",
    format: "elevenlabs",
    models: [
      { id: "eleven_v4", name: "Eleven v4" },
      { id: "eleven_v4_turbo", name: "Eleven v4 Turbo" },
      { id: "eleven_v3", name: "Eleven v3" },
      { id: "eleven_multilingual_v2", name: "Eleven Multilingual v2" },
      { id: "eleven_flash_v2_5", name: "Eleven Flash v2.5" },
      { id: "eleven_flash_v2", name: "Eleven Flash v2" },
    ]
  }
};
