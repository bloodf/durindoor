// Source: OmniRoute c71f0065a7efe9230ec23b96a12253b050c4d7ad (MIT).
// This unofficial web-session adapter has not been live qualified.
import { SYNTX_PROVIDER_DEFINITION as source } from "../../services/providerParity/native-syntx-chat-auth/config.js";
import { SYNTX_REGISTRY_MODELS } from "../../services/providerParity/native-syntx-chat-auth/modelCatalog.js";
import { SYNTX_API_ORIGIN, SYNTX_TRANSCRIBE_URL, syntxModelsForKind } from "../../services/providerParity/native-syntx-media/config.js";

// [source catalog kind, gateway kind]. The source's upscale rows have their own owner.
const MEDIA_KINDS = [["image", "image"], ["video", "video"], ["speech", "tts"], ["transcription", "stt"], ["music", "music"]];
const mediaModels = MEDIA_KINDS.flatMap(([sourceKind, kind]) => syntxModelsForKind(sourceKind)
  .map(({ id, name, inputModalities }) => ({ id, name, kind, inputModalities: [...inputModalities] })));

export default {
  id: source.id,
  alias: source.alias,
  display: {
    name: source.name,
    notice: { text: "Unofficial SYNTX web session; live compatibility has not been verified.", apiKeyUrl: "https://syntx.ai" },
  },
  category: "apikey",
  authType: source.authType,
  authHint: "Paste your SYNTX site session JWT.",
  serviceKinds: [...source.serviceKinds, ...MEDIA_KINDS.map(([, kind]) => kind)],
  transport: { baseUrl: source.baseUrl, format: source.format, executor: source.id, authType: source.authType, authHeader: source.authHeader },
  // Chat rows stay first: the first row is the provider's default model.
  models: [...SYNTX_REGISTRY_MODELS, ...mediaModels],
  passthroughModels: source.passthroughModels,
  // Only these two kinds are dispatched on a config block. Image, video and speech use their
  // adapter maps; imageConfig or videoConfig would open routes SYNTX has no adapter for.
  // The formats are not "openai", so no audio translation route is derived from them.
  sttConfig: { baseUrl: SYNTX_TRANSCRIBE_URL, authType: source.authType, authHeader: source.authHeader, format: "syntx-audio" },
  musicConfig: { baseUrl: `${SYNTX_API_ORIGIN}/api/v1/audio/generate`, authType: source.authType, authHeader: source.authHeader, format: "syntx-music" },
};
