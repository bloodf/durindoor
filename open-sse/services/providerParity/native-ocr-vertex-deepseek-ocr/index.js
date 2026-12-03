// Vertex-deepseek-ocr OCR adapter (#2034), registered by register-native-13-ocr:
// open-sse/handlers/ocrCore.js serves it on POST /v1/ocr (see
// ./registration.json). Source attribution is in ./config.js.
export * from "./config.js";
export {
  acceptsVertexDeepseekOcrModel,
  buildVertexDeepseekOcrBody,
  createVertexDeepseekOcrAdapter,
  isRetiredVertexDeepseekOcrModel,
  parseVertexDeepseekOcrResponse,
} from "./adapter.js";
export { defaultVertexOcrTokenMinter, resolveVertexOcrToken, vertexDeepseekOcrScope } from "./auth.js";
export { runVertexDeepseekOcr } from "./ocr.js";
