import { ELEVENLABS_STT_CONFIG, ELEVENLABS_STT_MODELS } from "../../services/providerParity/native-elevenlabs-stt/config.js";
import { ELEVENLABS_MUSIC_CONFIG } from "../../services/providerParity/native-elevenlabs-music/config.js";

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
    "stt",
    "music"
  ],
  // Scribe transcription runs the native adapter (sttCore); TTS is unchanged.
  // yieldToBareIds stays set: the bare KIE id elevenlabs/speech-to-text is KIE's.
  // Music rows are published here too: the catalog builder does not read
  // musicConfig.models, so listing them only there hides them from discovery.
  models: [
    ...ELEVENLABS_STT_MODELS.map(({ id, name }) => ({ id, name, kind: "stt" })),
    ...ELEVENLABS_MUSIC_CONFIG.models.map(({ id, name }) => ({ id, name, kind: "music" })),
  ],
  sttConfig: { ...ELEVENLABS_STT_CONFIG, translationModels: [] },
  // Eleven Music runs the native adapter (musicGenerationCore). ElevenLabs
  // publishes no music model listing, so the pinned rows stay in musicConfig.
  musicConfig: {
    baseUrl: ELEVENLABS_MUSIC_CONFIG.baseUrl,
    authType: ELEVENLABS_MUSIC_CONFIG.authType,
    authHeader: ELEVENLABS_MUSIC_CONFIG.authHeader,
    format: ELEVENLABS_MUSIC_CONFIG.format,
    models: ELEVENLABS_MUSIC_CONFIG.models.map(({ id, name }) => ({ id, name })),
  },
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
