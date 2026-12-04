// Registered Topaz Labs native image adapter (#2034). Contract: ./registration.json.
import { createTopazImageAdapter } from "./image.js";

export * from "./config.js";
export {
  buildTopazEnhanceForm, buildTopazEnhanceHeaders, createTopazImageAdapter, decodeTopazInputImage, parseTopazImageRequest,
  resolveTopazImageCredential, resolveTopazImageModel, sniffTopazImage, topazAcceptedJob,
} from "./image.js";

/** Default instance for IMAGE_ADAPTERS under `topaz`. */
export const topazImageAdapter = createTopazImageAdapter();
