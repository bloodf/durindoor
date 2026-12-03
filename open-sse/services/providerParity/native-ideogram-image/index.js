// Ideogram native image adapter (#2034), registered in IMAGE_ADAPTERS
// (ideogram, ideo) by register-native-10-image; ./registration.json records the
// integration points. Source attribution is in ./config.js.
import { createIdeogramImageAdapter } from "./image.js";

export * from "./config.js";
export { buildIdeogramImageRequest, createIdeogramImageAdapter, encodeIdeogramImageRequest } from "./image.js";
export { ideogramAcceptedJob, ideogramPublicUrl } from "./http.js";

/** Default instance for IMAGE_ADAPTERS under `ideogram`. */
export const ideogramImageAdapter = createIdeogramImageAdapter();
