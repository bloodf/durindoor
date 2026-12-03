// Hyperbolic native image adapter (#2034), registered in IMAGE_ADAPTERS
// (hyperbolic, hyp) by register-native-10-image; ./registration.json records the
// integration points. Source attribution is in ./config.js.
import { createHyperbolicImageAdapter } from "./image.js";

export * from "./config.js";
export {
  buildHyperbolicImageRequest, createHyperbolicImageAdapter, extractHyperbolicImages, hyperbolicAcceptedJob,
  resolveHyperbolicImageCredential, resolveHyperbolicImageModel, sniffImageBase64,
} from "./image.js";

/** Default instance for IMAGE_ADAPTERS under `hyperbolic` (alias `hyp`). */
export const hyperbolicImageAdapter = createHyperbolicImageAdapter();
