// Pollinations native image adapter (#2034), registered in IMAGE_ADAPTERS
// (pollinations, pol) by register-native-10-image; ./registration.json records the
// integration points. Source attribution is in ./config.js.
import { createPollinationsImageAdapter } from "./image.js";

export * from "./config.js";
export { buildPollinationsImageRequest, createPollinationsImageAdapter } from "./image.js";
export { pollinationsAcceptedJob, pollinationsAuth, pollinationsPublicUrl } from "./http.js";

/** Default instance for IMAGE_ADAPTERS under `pollinations` (and the `pol` alias). */
export const pollinationsImageAdapter = createPollinationsImageAdapter();
