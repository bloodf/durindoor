// OpenRouter native video adapter (#2034), registered in
// open-sse/handlers/videoProviders/index.js by register-native-11-video; see
// ./registration.json. Source attribution is in ./config.js.
import { createOpenrouterVideoAdapter } from "./video.js";

export * from "./config.js";
export {
  buildOpenrouterVideoRequest, createOpenrouterVideoAdapter, resolveOpenrouterTiming, runOpenrouterVideoJob,
} from "./video.js";
export { openrouterAcceptedJob, openrouterContentUrl } from "./http.js";

/** Default instance for VIDEO_GENERATION_ADAPTERS under `openrouter`. */
export const openrouterVideoAdapter = createOpenrouterVideoAdapter();
