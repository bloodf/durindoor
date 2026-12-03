// Vertex native embeddings (#2034), registered under vertex in
// open-sse/handlers/embeddingProviders/index.js by register-native-08-embedding.
export * from "./config.js";
export { buildVertexEmbeddingPlan, mapVertexEmbeddingResponse } from "./request.js";
export { vertexEmbeddingScope, vertexEmbeddingUrl, mintVertexEmbeddingToken } from "./auth.js";
export { createVertexEmbeddingAdapter, vertexEmbeddingAcceptedJob } from "./adapter.js";
import { createVertexEmbeddingAdapter } from "./adapter.js";
export const vertexEmbeddingAdapter = createVertexEmbeddingAdapter();
