import { FISH_AUDIO_ADDED_TTS_MODELS } from "../../services/providerParity/native-fishaudio-tts/config.js";

// Fish Audio TTS — the model id travels in an HTTP `model` header rather than the
// JSON body, and the voice is a reference_id (a cloned or preset voice model).
// Speech runs the native adapter in TTS_ADAPTERS (bounded, no redirects, format
// and provider_options validated); ttsConfig keeps the model list and endpoint.
export default {
  id: "fish-audio",
  alias: "fish",
  // OmniRoute's id for the same provider.
  aliases: ["fishaudio"],
  display: {
    name: "Fish Audio",
    icon: "record_voice_over",
    color: "#1E9BF0",
    textIcon: "FA",
    website: "https://fish.audio",
    notice: {
      apiKeyUrl: "https://fish.audio/app/api-keys/",
    },
  },
  category: "apikey",
  authType: "apikey",
  serviceKinds: ["tts"],
  ttsConfig: {
    baseUrl: "https://api.fish.audio/v1/tts",
    authType: "apikey",
    authHeader: "bearer",
    format: "fish-audio",
    models: [
      { id: "s2.1-pro-free", name: "S2.1 Pro Free" },
      { id: "s2.1-pro", name: "S2.1 Pro" },
      { id: "s2-pro", name: "S2 Pro" },
      { id: "s1", name: "S1" },
      // Legacy rows kept by the source for existing clients.
      ...FISH_AUDIO_ADDED_TTS_MODELS.map(({ id, name }) => ({ id, name })),
    ],
  },
};
