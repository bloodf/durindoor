import { SPEECHMATICS_PROVIDER_DEFINITION as def, SPEECHMATICS_STT_MODELS } from "../../services/providerParity/native-speechmatics-stt/config.js";

// Speechmatics batch transcription jobs (#2034, register-native-07-stt). API
// key only; the native adapter sends Bearer auth to
// https://asr.api.speechmatics.com only and ignores any connection base URL.
// No chat transport, no translations.
export default {
  id: def.id,
  alias: def.alias,
  aliases: [...def.aliases],
  uiAlias: def.uiAlias,
  display: { ...def.display },
  category: def.category,
  authType: def.authType,
  transport: { ...def.transport },
  models: SPEECHMATICS_STT_MODELS.map(({ id, name }) => ({ id, name, kind: "stt" })),
  serviceKinds: [...def.serviceKinds],
  sttConfig: { ...def.sttConfig, translationModels: [] },
};
