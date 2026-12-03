import { SONIOX_PROVIDER_DEFINITION as def, SONIOX_STT_MODELS, SONIOX_TTS_MODELS } from "../../services/providerParity/native-soniox-tts-stt/config.js";

// Soniox speech and asynchronous transcription (#2034, register-wave2-tts-stt).
// API key only; the native adapters send the key as Authorization: Bearer to
// https://tts-rt.soniox.com and https://api.soniox.com only and ignore any
// connection base URL. No chat transport, no translations. Speech runs the
// `soniox` adapter in TTS_ADAPTERS, so no ttsConfig is needed at runtime;
// sttConfig marks the transcription transport for sttCore's `soniox` branch.
export default {
  id: def.id,
  alias: def.alias,
  aliases: [...def.aliases],
  uiAlias: def.uiAlias,
  display: { ...def.display },
  category: def.category,
  authType: def.authType,
  transport: { ...def.transport },
  models: [
    ...SONIOX_TTS_MODELS.map(({ id, name }) => ({ id, name, kind: "tts" })),
    ...SONIOX_STT_MODELS.map(({ id, name }) => ({ id, name, kind: "stt" })),
  ],
  serviceKinds: [...def.serviceKinds],
  sttConfig: { ...def.sttConfig, translationModels: [] },
};
