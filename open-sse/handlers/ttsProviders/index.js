import { createMediaRegistry, lookupMediaAdapter } from "../mediaRegistry.js";
// TTS provider registry
import googleTts from "./googleTts.js";
import edgeTts, { fetchEdgeTtsVoices } from "./edgeTts.js";
import localDevice, { fetchLocalDeviceVoices } from "./localDevice.js";
import elevenlabs, { fetchElevenLabsVoices, fetchElevenLabsModels } from "./elevenlabs.js";
import openai from "./openai.js";
import openrouter from "./openrouter.js";
import gemini, { fetchGeminiVoices } from "./gemini.js";
import renderhour from "./renderhour.js";
import vertex, { listVertexTtsVoices } from "../../services/providerParity/native-vertex-tts-stt/speech.js";
import { kieTtsAdapter } from "../../services/providerParity/native-kie-tts-stt/index.js";
import { deapiTtsAdapter } from "../../services/providerParity/native-deapi-tts-stt/index.js";
import { deepgramTtsAdapter } from "../../services/providerParity/native-deepgram-tts/index.js";
import { fishAudioTtsAdapter } from "../../services/providerParity/native-fishaudio-tts/index.js";
import { huggingfaceTtsAdapter } from "../../services/providerParity/native-huggingface-tts/index.js";
import { hyperbolicTtsAdapter } from "../../services/providerParity/native-hyperbolic-tts/index.js";
import { xiaomiMimoTtsAdapter } from "../../services/providerParity/native-xiaomi-tts/index.js";
import { grokCliTtsAdapter } from "../../services/providerParity/native-grok-cli-tts-stt/index.js";
import { nanogptDocumentedTtsAdapter } from "../../services/providerParity/native-nanogpt-tts-stt/index.js";
import { pollinationsTtsAdapter } from "../../services/providerParity/native-pollinations-tts-stt/index.js";
import { sonioxTtsAdapter } from "../../services/providerParity/native-soniox-tts-stt/index.js";
import { dashscopeRegionalTtsAdapter } from "../../services/providerParity/native-dashscope-tts/index.js";
import { ucTtsAdapter } from "../../services/providerParity/native-uc-tts/index.js";
import { syntxTtsAdapter } from "../../services/providerParity/native-syntx-media/index.js";
import { FORMAT_HANDLERS } from "./genericFormats.js";
import { parseModelVoice } from "./_base.js";
import { PROVIDER_MEDIA } from "../../providers/index.js";

// Special providers with custom synthesize() logic
export const TTS_ADAPTERS = createMediaRegistry({
  "google-tts": googleTts,
  "edge-tts": edgeTts,
  "local-device": localDevice,
  elevenlabs,
  openai,
  openrouter,
  gemini,
  // Submit-and-poll speech job; RenderHour picks the voice and container.
  renderhour,
  // Vertex Gemini speech through generateContent on the existing connection.
  vertex,
  vx: vertex,
  // ElevenLabs speech as a Kie createTask job; the audio is fetched without the key.
  kie: kieTtsAdapter,
  // deAPI speech: one bounded POST on https://oai.deapi.ai, mp3 bytes only.
  deapi: deapiTtsAdapter,
  // Native bounded adapters (#2034): one POST to the provider's fixed origin,
  // redirects refused, connection base URLs ignored, uncertain submits recorded
  // as accepted jobs. They run before the generic ttsConfig format handlers.
  deepgram: deepgramTtsAdapter,
  dg: deepgramTtsAdapter,
  "fish-audio": fishAudioTtsAdapter,
  fish: fishAudioTtsAdapter,
  fishaudio: fishAudioTtsAdapter,
  huggingface: huggingfaceTtsAdapter,
  hf: huggingfaceTtsAdapter,
  hyperbolic: hyperbolicTtsAdapter,
  hyp: hyperbolicTtsAdapter,
  // API key connections only; a Xiaomi account session is refused before submit.
  "xiaomi-mimo": xiaomiMimoTtsAdapter,
  // register-wave2-tts-stt. Grok CLI: the OAuth access token (refreshed by the
  // route before dispatch) and the Grok CLI identity on https://api.x.ai only.
  "grok-cli": grokCliTtsAdapter,
  // NanoGPT documented containers (pcm included) on https://nano-gpt.com only.
  nanogpt: nanogptDocumentedTtsAdapter,
  // Pollinations needs a real selected key; lookups do not resolve aliases, so
  // the short id shares the same instance.
  pollinations: pollinationsTtsAdapter,
  pol: pollinationsTtsAdapter,
  // Soniox real-time speech on https://tts-rt.soniox.com only.
  soniox: sonioxTtsAdapter,
  "qwen-cloud-token-plan": dashscopeRegionalTtsAdapter,
  // register-wave3-uc-tts. UC consumer speech: a Clerk session token minted
  // per call from the connection's cookie, one socket to
  // wss://tts-stream.chatuncensored.ai, mp3 only. 403 unless
  // DURINDOOR_UC_CONSUMER_SIGNIN=1; lookups do not resolve aliases.
  uc: ucTtsAdapter,
  ucn: ucTtsAdapter,
  // Staged SYNTX speech adapter, ported from OmniRoute c71f0065 (MIT).
  syntx: syntxTtsAdapter,
  stx: syntxTtsAdapter,
});

export function getTtsAdapter(provider) {
  return lookupMediaAdapter(TTS_ADAPTERS, provider);
}

// Generic config-driven dispatcher (uses ttsConfig.format).
// Core boundary: ttsConfig comes from the open-sse registry (PROVIDER_MEDIA),
// keyed by exact provider id. Core never reads app/UI provider metadata.
export async function synthesizeViaConfig(provider, text, model, credentials, proxyOptions = null, options = {}) {
  const cfg = PROVIDER_MEDIA[provider]?.ttsConfig;
  if (!cfg) return null;
  const handler = FORMAT_HANDLERS[cfg.format];
  if (!handler) return null;
  const apiKey = credentials?.apiKey;
  if (cfg.authType !== "none" && !apiKey) throw new Error(`${provider} API key required`);
  const { PROVIDER_MODELS } = await import("open-sse/config/providerModels.js");
  const ttsModels = cfg.models || (PROVIDER_MODELS[provider] || []).filter(m => (m.kind || m.type) === "tts");
  const defaultModel = ttsModels[0]?.id || "";
  // The old NVIDIA catalog omitted the vendor prefix from this model ID.
  const resolvedModel = provider === "nvidia" && model === "magpie-tts-multilingual" ? `nvidia/${model}` : model;
  const { modelId, voiceId } = parseModelVoice(resolvedModel, defaultModel, cfg.defaultVoice || "", ttsModels);
  const upstreamOptions = provider === "nan" && options.responseFormat && options.responseFormat !== "json" ? { response_format: options.responseFormat } : {};
  return handler({ ...upstreamOptions, ...options, baseUrl: cfg.baseUrl, apiKey, text, modelId, voiceId, proxyOptions });
}

// Voice fetchers (used by /api/media-providers/tts/voices route)
export const VOICE_FETCHERS = {
  "edge-tts": fetchEdgeTtsVoices,
  "local-device": fetchLocalDeviceVoices,
  elevenlabs: fetchElevenLabsVoices,
  gemini: fetchGeminiVoices,
  // Vertex Gemini speech serves the same prebuilt voices.
  vertex: listVertexTtsVoices,
};

// Re-export for backward compat
export { fetchEdgeTtsVoices, fetchLocalDeviceVoices, fetchElevenLabsVoices, fetchElevenLabsModels, fetchGeminiVoices };
