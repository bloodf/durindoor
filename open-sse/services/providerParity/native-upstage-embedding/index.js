// Upstage native embeddings adapter (#2034), registered in
// open-sse/handlers/embeddingProviders/index.js by register-native-08-embedding.
// Source attribution is in ./config.js.
import { createUpstageEmbeddingAdapter } from "./adapter.js";

export * from "./config.js";
export { createUpstageEmbeddingAdapter, normalizeUpstageEmbeddings, packFloat32Base64 } from "./adapter.js";
export { buildUpstageEmbeddingRequest } from "./request.js";
export { upstageAcceptedJob, upstageToken } from "./http.js";

/** Default instance for EMBEDDING_ADAPTERS under `upstage`. */
export const upstageEmbeddingAdapter = createUpstageEmbeddingAdapter();
