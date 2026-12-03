// SenseNova (China) native image adapter (#2034), registered in IMAGE_ADAPTERS
// (sensenova) by register-native-10-image; ./registration.json records the
// integration points. Source attribution is in ./config.js.
import { createSensenovaImageAdapter } from "./image.js";

export * from "./config.js";
export {
  buildSensenovaImageRequest, createSensenovaImageAdapter, normalizeSensenovaImageItems, resolveSensenovaImageCredential,
  resolveSensenovaImageModel, sensenovaAcceptedJob, sensenovaPublicUrl,
} from "./image.js";
export { isSafeSensenovaModelId } from "./http.js";

/** Default instance for IMAGE_ADAPTERS under `sensenova`. */
export const sensenovaImageAdapter = createSensenovaImageAdapter();
