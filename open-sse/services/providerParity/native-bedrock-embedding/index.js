// Bedrock native embeddings (#2034), registered under bedrock and br in
// open-sse/handlers/embeddingProviders/index.js by register-native-08-embedding.
import { createBedrockEmbeddingAdapter } from "./adapter.js";
export * from "./config.js";
export * from "./request.js";
export * from "./adapter.js";
export const bedrockEmbeddingAdapter = createBedrockEmbeddingAdapter();
export { discoverBedrockEmbeddingModels } from "./discovery.js";
