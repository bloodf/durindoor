// Grok CLI (Grok Build) native video adapter (#2034), registered in
// open-sse/handlers/videoProviders/index.js by register-native-11-video; see
// ./registration.json. Source attribution is in ./config.js.
import { createGrokCliVideoAdapter } from "./adapter.js";

export * from "./config.js";
export { createGrokCliVideoAdapter } from "./adapter.js";
export { buildGrokCliVideoRequest, resolveGrokCliTiming } from "./request.js";
export { runGrokCliVideoJob } from "./job.js";
export { grokCliAcceptedJob, grokCliMediaHeaders, grokCliPublicUrl, grokCliToken } from "./http.js";

/** Default instance for VIDEO_GENERATION_ADAPTERS under `grok-cli`. */
export const grokCliVideoAdapter = createGrokCliVideoAdapter();
