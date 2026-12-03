// Mistral native OCR adapter (#2034), registered by register-native-13-ocr:
// open-sse/handlers/ocrCore.js serves it on POST /v1/ocr (see
// ./registration.json). Source attribution is in ./config.js.
import { createMistralOcrAdapter } from "./adapter.js";

export * from "./config.js";
export {
  MISTRAL_OCR_OPTIONS, buildMistralOcrRequest, createMistralOcrAdapter, createMistralOcrDispatcher, mistralOcrAuthHeaders, mistralOcrDocument,
  parseMistralOcrResponse, validateMistralOcrPages,
} from "./adapter.js";

/** Default adapter instance, for the OCR core's adapter list at registration. */
export const mistralOcrAdapter = createMistralOcrAdapter();
