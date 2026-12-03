// MiniMax native video adapter (#2034), registered in
// open-sse/handlers/videoProviders/index.js by register-native-11-video; see
// ./registration.json. Source attribution is in ./config.js.
import { createMinimaxVideoAdapter } from "./adapter.js";

export * from "./config.js";
export { createMinimaxVideoAdapter } from "./adapter.js";
export { buildMinimaxVideoRequest, resolveMinimaxTiming, MINIMAX_MAX_PROMPT_CHARS } from "./request.js";
export { runMinimaxVideoTask } from "./job.js";
export { minimaxAcceptedJob, minimaxPublicUrl } from "./http.js";

/** Default instance for VIDEO_GENERATION_ADAPTERS under `minimax`. */
export const minimaxVideoAdapter = createMinimaxVideoAdapter();
