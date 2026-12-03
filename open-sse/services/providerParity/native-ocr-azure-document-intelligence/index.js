// Azure Document Intelligence native OCR adapter (#2034), registered by register-native-13-ocr:
// open-sse/handlers/ocrCore.js serves it on POST /v1/ocr (see
// ./registration.json). Source attribution is in ./config.js.
export * from "./config.js";
export {
  azureDocumentIntelligenceAnalyzeUrl, azureDocumentIntelligenceEndpoint, azureDocumentIntelligenceOcrSpec, azureDocumentIntelligenceOrigin,
  azureDocumentIntelligencePollState, azureDocumentIntelligenceSource, parseAzureDocumentIntelligenceResult,
} from "./adapter.js";
