// Nebius Token Factory native image adapter (#2034), registered in IMAGE_ADAPTERS
// (nebius) by register-native-10-image; ./registration.json records the
// integration points. Source attribution is in ./config.js.
import { createNebiusImageAdapter } from "./image.js";

export * from "./config.js";
export {
  buildNebiusImageRequest, createNebiusImageAdapter, nebiusAcceptedJob, nebiusPublicUrl, normalizeNebiusImageItems,
  resolveNebiusImageCredential, resolveNebiusImageModel,
} from "./image.js";
export { discoverNebiusModels, isSafeNebiusModelId, parseNebiusModelList } from "./http.js";

/** Default instance for IMAGE_ADAPTERS under `nebius`. */
export const nebiusImageAdapter = createNebiusImageAdapter();
