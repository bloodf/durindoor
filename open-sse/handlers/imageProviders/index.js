import { topazImageAdapter } from "../../services/providerParity/native-topaz-image/index.js";
import { kieImageAdapter } from "../../services/providerParity/native-kie-video-image/index.js";
import { createMediaRegistry, lookupMediaAdapter } from "../mediaRegistry.js";
// Image provider adapter registry
import createOpenAIAdapter from "./openai.js";
import gemini from "./gemini.js";
import codex from "./codex.js";
import sdwebui from "./sdwebui.js";
import comfyui from "./comfyui.js";
import huggingface from "./huggingface.js";
import nanobanana from "./nanobanana.js";
import falAi from "./falAi.js";
import stabilityAi from "./stabilityAi.js";
import blackForestLabs from "./blackForestLabs.js";
import runwayml from "./runwayml.js";
import cloudflareAi from "./cloudflareAi.js";
import antigravity from "./antigravity.js";
import minimax from "./minimax.js";
import together from "./together.js";
import nvidia from "./nvidia.js";
import magnific from "./magnific.js";
import deepai from "./deepai.js";
import copilotM365 from "./copilotM365.js";
import renderhour from "./renderhour.js";
import adobeFireflyWeb from "./adobe-firefly-web.js";
import adobeFireflyApi from "./adobe-firefly-api.js";
import aihorde from "./aihorde.js";
import { agnesImageAdapter as agnes } from "../../services/providerParity/native-agnes-video-image/index.js";
import { haiperImageAdapter } from "../../services/providerParity/native-haiper-video-image/index.js";
import { leonardoImageAdapter } from "../../services/providerParity/native-leonardo-video-image/index.js";
import { deapiImageAdapter } from "../../services/providerParity/native-deapi-video-image/index.js";
import { hyperbolicImageAdapter } from "../../services/providerParity/native-hyperbolic-image/index.js";
import { ideogramImageAdapter } from "../../services/providerParity/native-ideogram-image/index.js";
import { nebiusImageAdapter } from "../../services/providerParity/native-nebius-image/index.js";
import { nanoGptImageAdapter } from "../../services/providerParity/native-nanogpt-image/index.js";
import { pollinationsImageAdapter } from "../../services/providerParity/native-pollinations-image/index.js";
import { sensenovaImageAdapter } from "../../services/providerParity/native-sensenova-image/index.js";
import { maxaiImageAdapter } from "../../services/providerParity/native-maxai-image/index.js";
import { dashscopeRegionalImageAdapters } from "../../services/providerParity/native-dashscope-image/index.js";
import { ucImageAdapter } from "../../services/providerParity/native-uc-video-image/index.js";
import { syntxImageAdapter } from "../../services/providerParity/native-syntx-media/index.js";
import { PROVIDER_MEDIA } from "../../providers/index.js";

export const IMAGE_ADAPTERS = createMediaRegistry({
  kie: kieImageAdapter,
  topaz: topazImageAdapter,
  openai: createOpenAIAdapter("openai"),
  // Dedicated adapter (OmniRoute #7108): MiniMax image_generation is not
  // OpenAI-compatible (aspect_ratio request, data.image_urls response).
  minimax,
  // Same API on the China host the registry declares.
  "minimax-cn": { ...minimax, buildUrl: () => PROVIDER_MEDIA["minimax-cn"]?.imageConfig?.baseUrl },
  openrouter: createOpenAIAdapter("openrouter"),
  "sensenova-intl": createOpenAIAdapter("sensenova-intl"),
  venice: createOpenAIAdapter("venice"),
  nan: createOpenAIAdapter("nan"),
  recraft: createOpenAIAdapter("recraft"),
  "vercel-ai-gateway": createOpenAIAdapter("vercel-ai-gateway"),
  uberllm: createOpenAIAdapter("uberllm"),
  together,
  nvidia,
  xai: createOpenAIAdapter("xai"),
  gemini,
  codex,
  sdwebui,
  comfyui,
  huggingface,
  nanobanana,
  antigravity,
  agy: antigravity,
  "fal-ai": falAi,
  "stability-ai": stabilityAi,
  "black-forest-labs": blackForestLabs,
  runwayml,
  magnific,
  deepai,
  "cloudflare-ai": cloudflareAi,
  // One chat turn plus a Designer artifact download; needs a native sign-in connection.
  "copilot-m365-web": copilotM365,
  // Async submit-and-poll jobs on fixed origins; file URLs only (#2034, 1127).
  renderhour,
  // Adobe Firefly Services API (operator S2S credential). Never the consumer
  // firefly.adobe.com web app: `adobe-firefly` and `firefly` stay unknown.
  "adobe-firefly-api": adobeFireflyApi,
  "adobe-firefly-web": adobeFireflyWeb,
  // Native AI Horde image jobs on the existing `aihorde` provider: the selected
  // connection's key or the anonymous sentinel, `apikey` header, kudos never
  // priced. Chat stays on the registry's OpenAI facade transport.
  aihorde,
  horde: aihorde,
  // Native Agnes image generation on the existing `agnes` chat connection:
  // the selected key goes only to apihub.agnes-ai.com; `size` is required.
  agnes,
  // Native submit-and-poll jobs on fixed origins with the selected key; result
  // URLs only, never downloaded. Haiper sends its raw HAIPER_KEY header.
  haiper: haiperImageAdapter,
  hp: haiperImageAdapter,
  leonardo: leonardoImageAdapter,
  leo: leonardoImageAdapter,
  // deAPI: one bounded OpenAI-shaped call on https://oai.deapi.ai with the
  // selected key; public https result URLs or b64_json, no edits.
  deapi: deapiImageAdapter,
  // #2034 native image adapters (register-native-10-image): one bounded,
  // never-replayed call per request on each provider's fixed origin with the
  // selected connection's credential; uncertain submits record an accepted job.
  hyperbolic: hyperbolicImageAdapter,
  hyp: hyperbolicImageAdapter,
  ideogram: ideogramImageAdapter,
  ideo: ideogramImageAdapter,
  nebius: nebiusImageAdapter,
  nanogpt: nanoGptImageAdapter,
  // Keyless or with the saved key; placeholders never send Authorization.
  pollinations: pollinationsImageAdapter,
  pol: pollinationsImageAdapter,
  // api.sensenova.cn only; sensenova-intl keeps its OpenAI adapter above.
  sensenova: sensenovaImageAdapter,
  // Signed MaxAI web session (access token, device and user ids).
  maxai: maxaiImageAdapter,
  mx: maxaiImageAdapter,
  // DashScope multimodal-generation on the four Alibaba-family identities:
  // one bounded call per request to that identity's own fixed regional origin
  // with the selected connection's key. Several identities list the same image
  // ids, so the identity comes from the request's own provider prefix only.
  alibaba: dashscopeRegionalImageAdapters.alibaba,
  "qwen-cloud": dashscopeRegionalImageAdapters["qwen-cloud"],
  "qwen-cloud-token-plan": dashscopeRegionalImageAdapters["qwen-cloud-token-plan"],
  "bailian-coding-plan": dashscopeRegionalImageAdapters["bailian-coding-plan"],
  // UC Direct metered REST images: one bounded, never-replayed POST to
  // api.uncensored.com with the selected uai_ key (X-api-key); chat unchanged.
  "uc-direct": ucImageAdapter,
  ucd: ucImageAdapter,
  // Unofficial SYNTX web session, not live qualified (OmniRoute c71f0065, MIT):
  // one generate submit on https://api.syntx.ai with the selected connection's
  // JWT, then polling. A failure after the submit carries `acceptedJob`, so it
  // is never replayed on another account. Dispatch only: the registry
  // advertises no SYNTX image capability or model yet.
  syntx: syntxImageAdapter,
  stx: syntxImageAdapter,
});

export function getImageAdapter(provider) {
  return lookupMediaAdapter(IMAGE_ADAPTERS, provider);
}

export function isImageProvider(provider) {
  return provider in IMAGE_ADAPTERS;
}
