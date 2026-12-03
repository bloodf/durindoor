import { createMediaRegistry, lookupMediaAdapter } from "../mediaRegistry.js";
// Embeddings provider adapter registry
import createOpenAIEmbeddingAdapter from "./openai.js";
import cloudflare from "./cloudflare.js";
import cohere from "./cohere.js";
import gemini from "./gemini.js";
import github from "./github.js";
import openaiCompatNode from "./openaiCompatNode.js";
import ollamaLocal from "./ollama-local.js";
import { deepinfraEmbeddingAdapter } from "../../services/providerParity/native-deepinfra-embedding-rerank/index.js";
import { deapiEmbeddingAdapter } from "../../services/providerParity/native-deapi-embedding/index.js";
import { bedrockEmbeddingAdapter } from "../../services/providerParity/native-bedrock-embedding/index.js";
import { clovaEmbeddingAdapter } from "../../services/providerParity/native-clova-studio-embedding/index.js";
import { mixedbreadEmbeddingAdapter } from "../../services/providerParity/native-mixedbread-embedding/index.js";
import { nanogptEmbeddingAdapter } from "../../services/providerParity/native-nanogpt-embedding/index.js";
import { upstageEmbeddingAdapter } from "../../services/providerParity/native-upstage-embedding/index.js";
import { vertexEmbeddingAdapter } from "../../services/providerParity/native-vertex-embedding/index.js";

const OPENAI_COMPAT_PROVIDERS = [
  "paraloncloud", "morph", "trustedrouter",
  "openai", "openrouter", "mistral", "voyage-ai", "fireworks",
  "together", "nebius", "nvidia", "jina-ai",
  "vercel-ai-gateway", "venice", "nan",
];

export const EMBEDDING_ADAPTERS = createMediaRegistry({
  ...Object.fromEntries(OPENAI_COMPAT_PROVIDERS.map((id) => [id, createOpenAIEmbeddingAdapter(id)])),
  "cloudflare-ai": cloudflare,
  cohere,
  gemini,
  github,
  google_ai_studio: gemini,
  "ollama-local": ollamaLocal,
  // Marks DeepInfra as an embedding transport. embeddingsCore sends DeepInfra
  // through the bounded native service, never through the generic fetch below.
  deepinfra: deepinfraEmbeddingAdapter,
  // deAPI: embeddingsCore calls its bounded `embed`, never the generic fetch.
  deapi: deapiEmbeddingAdapter,
  // Native bounded adapters (#2034, register-native-08-embedding). Each `embed`
  // owns one selected connection, its deadline and the caller's signal; none
  // goes through the generic OpenAI-compatible fetch, refresh or retry.
  // Bedrock: Bearer API key only; AWS SigV4 and profile/SSO connections are refused.
  bedrock: bedrockEmbeddingAdapter,
  br: bedrockEmbeddingAdapter,
  "clova-studio": clovaEmbeddingAdapter,
  mixedbread: mixedbreadEmbeddingAdapter,
  nanogpt: nanogptEmbeddingAdapter,
  upstage: upstageEmbeddingAdapter,
  // Vertex: explicit service-account JSON only.
  vertex: vertexEmbeddingAdapter,
});

export function getEmbeddingAdapter(provider) {
  const adapter = lookupMediaAdapter(EMBEDDING_ADAPTERS, provider);
  if (adapter) return adapter;
  if (provider?.startsWith?.("openai-compatible-") || provider?.startsWith?.("custom-embedding-")) {
    return openaiCompatNode;
  }
  return null;
}
