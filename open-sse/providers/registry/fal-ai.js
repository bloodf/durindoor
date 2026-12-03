import { FAL_VIDEO_MODELS } from "../../services/providerParity/native-fal-ai-video/config.js";
import { FAL_MUSIC_MODELS } from "../../services/providerParity/native-fal-ai-music/config.js";
import { FAL_HTTP_WEBSOCKET_PROVIDER_METADATA } from "../../services/providerParity/native-fal-http-websocket/config.js";
import { FAL_REALTIME_PROVIDER_METADATA } from "../../services/providerParity/native-fal-realtime/config.js";

export default {
  id: "fal-ai",
  priority: 90,
  hasFree: true,
  alias: "fal-ai",
  aliases: [
    "fal",
  ],
  uiAlias: "fal",
  display: {
    name: "Fal.ai",
    icon: "image",
    color: "#2563EB",
    textIcon: "FL",
    website: "https://fal.ai",
    notice: {
      apiKeyUrl: "https://fal.ai/dashboard/keys",
    },
  },
  category: "apikey",
  authType: "apikey",
  transport: null,
  models: [
    ...FAL_VIDEO_MODELS.map(({ id, name }) => ({ id, name, kind: "video" })),
    ...FAL_MUSIC_MODELS.map(({ id, name }) => ({ id, name, kind: "music" })),
    { id: "fal-ai/flux/schnell", name: "FLUX Schnell", params: ["n","size"], kind: "image" },
    { id: "fal-ai/flux/dev", name: "FLUX Dev", params: ["n","size"], kind: "image" },
    { id: "fal-ai/flux-pro/v1.1", name: "FLUX Pro v1.1", params: ["n","size"], kind: "image" },
    { id: "fal-ai/flux-pro/v1.1-ultra", name: "FLUX Pro v1.1 Ultra", params: ["n","size"], kind: "image" },
    { id: "fal-ai/recraft-v3", name: "Recraft V3", params: ["n","size","style"], kind: "image" },
    { id: "fal-ai/ideogram/v2", name: "Ideogram V2", params: ["n","size","style"], kind: "image" },
    { id: "fal-ai/stable-diffusion-v35-large", name: "SD 3.5 Large", params: ["n","size"], kind: "image" },
  ],
  serviceKinds: ["image", "video", "music", "realtime"],
  musicConfig: { baseUrl: "https://queue.fal.run" },
  imageConfig: { baseUrl: "https://queue.fal.run" },
  // fal HTTP over WebSockets, served by POST /v1/fal/run (+ /v1/fal/jobs/{id}).
  httpWebsocketConfig: FAL_HTTP_WEBSOCKET_PROVIDER_METADATA.httpWebsocketConfig,
  // fal native realtime (MessagePack over wss://fal.run), served by POST /v1/fal/realtime.
  realtimeConfig: FAL_REALTIME_PROVIDER_METADATA.realtimeConfig,
};
