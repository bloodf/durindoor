// Native OCR dispatch foundation (#2034), registered by register-native-13-ocr:
// open-sse/handlers/ocrCore.js serves it on POST /v1/ocr (see
// ./registration.json). Source attribution is in ./config.js.
export * from "./config.js";
export { OCR_POLL_STATES, defineOcrAdapter } from "./adapter.js";
export { normalizeOcrDocument, ocrReject, resolveOcrModel, validateOcrRequest } from "./request.js";
export { ocrAcceptedJob, ocrRefusal } from "./http.js";
export { createOcrDispatcher, normalizeOcrResult, ocrAccounting } from "./core.js";
