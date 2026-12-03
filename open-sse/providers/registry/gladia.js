import { GLADIA_PROVIDER_DEFINITION as def, GLADIA_STT_MODELS } from "../../services/providerParity/native-gladia-stt/config.js";

// Gladia pre-recorded transcription (#2034, register-native-07-stt). API key
// only; the native adapter sends x-gladia-key to https://api.gladia.io only and
// ignores any connection base URL. No chat transport, no translations.
export default {
  id: def.id,
  alias: def.alias,
  display: { ...def.display },
  category: def.category,
  authType: def.authType,
  transport: { ...def.transport },
  models: GLADIA_STT_MODELS.map(({ id, name }) => ({ id, name, kind: "stt" })),
  serviceKinds: [...def.serviceKinds],
  sttConfig: { ...def.sttConfig, translationModels: [] },
};
