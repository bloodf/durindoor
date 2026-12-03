// MaxAI native image adapter (#2034), registered in IMAGE_ADAPTERS
// (maxai, mx) by register-native-10-image; ./registration.json records the
// integration points. Source attribution is in ./config.js.
import { createMaxaiImageAdapter } from "./image.js";

export * from "./config.js";
export {
  buildMaxaiImageRequest, createMaxaiImageAdapter, extractMaxaiImageUrls, maxaiAcceptedJob, maxaiPublicUrl,
  resolveMaxaiImageModel,
} from "./image.js";
export {
  MAXAI_HEADER_NAMES, buildMaxaiSignedHeaders, computeMaxaiProof, isUsableMaxaiConstants, maxaiAesEncrypt,
  maxaiStaticHeaders, resolveMaxaiImageCredential,
} from "./signing.js";
export { createMaxaiConstantsSource, discoverMaxaiConstants, parseMaxaiBundle } from "./http.js";

/** Default instance for IMAGE_ADAPTERS under `maxai` (alias `mx`). */
export const maxaiImageAdapter = createMaxaiImageAdapter();
