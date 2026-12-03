// Mixedbread native embeddings adapter (#2034), registered in
// open-sse/handlers/embeddingProviders/index.js by register-native-08-embedding.
// Source attribution is in ./config.js.
import { createMixedbreadEmbeddingAdapter } from "./adapter.js";

export * from "./config.js";
export { createMixedbreadEmbeddingAdapter, normalizeMixedbreadEmbeddings, packFloat32Base64 } from "./adapter.js";
export { buildMixedbreadEmbeddingRequest } from "./request.js";
export { mixedbreadAcceptedJob, mixedbreadToken } from "./http.js";

/** Default instance for EMBEDDING_ADAPTERS under `mixedbread`. */
export const mixedbreadEmbeddingAdapter = createMixedbreadEmbeddingAdapter();
