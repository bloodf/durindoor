import falVideo from "../../services/providerParity/native-fal-ai-video/adapter.js";
import { kieVideoAdapter } from "../../services/providerParity/native-kie-video-image/index.js";
import { createMediaRegistry, lookupMediaAdapter } from "../mediaRegistry.js";
// Synchronous video generation adapters for /v1/video/generations: each one
// submits a job, polls it within fixed bounds and returns the result once.
// The shared /v1/videos proxy (videoCore.js) is not used for these providers,
// because it hands job ids to the client and has no accepted-job ledger.
import alibaba from "./alibaba.js";
import renderhour from "./renderhour.js";
import adobeFireflyWeb from "./adobe-firefly-web.js";
import adobeFireflyApi from "./adobe-firefly-api.js";
import { agnesVideoAdapter as agnes } from "../../services/providerParity/native-agnes-video-image/index.js";
import vertex from "../../services/providerParity/native-vertex-video/adapter.js";
import { haiperVideoAdapter } from "../../services/providerParity/native-haiper-video-image/index.js";
import { leonardoVideoAdapter } from "../../services/providerParity/native-leonardo-video-image/index.js";
import veoAiFree from "../../services/providerParity/native-veoaifree-web-video/index.js";
import runwayVideo from "../../services/providerParity/native-runwayml-video/index.js";
import { deepinfraVideoAdapter } from "../../services/providerParity/native-deepinfra-video/index.js";
import segmindVideo from "../../services/providerParity/native-segmind-video/adapter.js";
import { deapiVideoAdapter } from "../../services/providerParity/native-deapi-video-image/index.js";
import { novitaVideoAdapter } from "../../services/providerParity/native-novita-video/index.js";
import { minimaxVideoAdapter } from "../../services/providerParity/native-minimax-video/index.js";
import { openrouterVideoAdapter } from "../../services/providerParity/native-openrouter-video/index.js";
import { xaiVideoAdapter } from "../../services/providerParity/native-xai-video/index.js";
import { grokCliVideoAdapter } from "../../services/providerParity/native-grok-cli-video/index.js";
import { ucVideoAdapter } from "../../services/providerParity/native-uc-video-image/index.js";
import { dashscopeRegionalVideoAdapters } from "../../services/providerParity/native-dashscope-video/index.js";
import { syntxVideoAdapter } from "../../services/providerParity/native-syntx-media/index.js";

export const VIDEO_GENERATION_ADAPTERS = createMediaRegistry({
  "fal-ai": falVideo,
  fal: falVideo,
  kie: kieVideoAdapter,
  alibaba,
  ali: alibaba,
  renderhour,
  // Agnes submit-and-poll jobs on the fixed apihub origin; result URLs only.
  agnes,
  // Vertex AI Veo long-running operations; the MP4 returns as b64_json only.
  vertex,
  vx: vertex,
  // Adobe's native video model through the Firefly Services API only.
  "adobe-firefly-api": adobeFireflyApi,
  "adobe-firefly-web": adobeFireflyWeb,
  // Haiper Gen 2 and Leonardo Motion jobs on fixed origins; result URLs only.
  haiper: haiperVideoAdapter,
  hp: haiperVideoAdapter,
  leonardo: leonardoVideoAdapter,
  leo: leonardoVideoAdapter,
  // Veo AI Free WordPress AJAX: anonymous, or the selected connection's saved
  // session cookie on its own AJAX calls only. One submit, never replayed.
  "veoaifree-web": veoAiFree,
  "veo-free": veoAiFree,
  // Runway text/image-to-video tasks on the fixed API origin; result URLs only.
  runwayml: runwayVideo,
  runway: runwayVideo,
  // DeepInfra /v1/inference: one synchronous render, result URL only.
  deepinfra: deepinfraVideoAdapter,
  // Segmind: one synchronous POST answered with MP4 bytes, returned as b64_json.
  segmind: segmindVideo,
  // deAPI /v1/videos job: bounded poll, then the key-gated /content MP4 as b64_json.
  deapi: deapiVideoAdapter,
  // Novita /v3/async task on the existing novita connection; result URLs only.
  novita: novitaVideoAdapter,
  // MiniMax v1 create, poll and file retrieve on api.minimax.io; result URLs
  // only. The async /v1/videos proxy (videoConfig minimax-multi) is unchanged.
  minimax: minimaxVideoAdapter,
  // OpenRouter /api/v1/videos job; the same-origin content read as b64_json.
  openrouter: openrouterVideoAdapter,
  // xAI Grok Imagine generations with a bounded status poll; result URLs only.
  // The async /v1/videos proxy (videoConfig) is unchanged.
  xai: xaiVideoAdapter,
  // Grok Imagine on the Grok CLI proxy with the OAuth token and CLI media headers.
  "grok-cli": grokCliVideoAdapter,
  // DashScope video-synthesis for the three identities that are not `alibaba`:
  // each one submits and polls on its own fixed regional origin with its own
  // selected key and its own model list. `alibaba`/`ali` above keep the
  // integrated client, its two origins and its own model list.
  "qwen-cloud": dashscopeRegionalVideoAdapters["qwen-cloud"],
  qwc: dashscopeRegionalVideoAdapters["qwen-cloud"],
  "qwen-cloud-token-plan": dashscopeRegionalVideoAdapters["qwen-cloud-token-plan"],
  qct: dashscopeRegionalVideoAdapters["qwen-cloud-token-plan"],
  "bailian-coding-plan": dashscopeRegionalVideoAdapters["bailian-coding-plan"],
  bcp: dashscopeRegionalVideoAdapters["bailian-coding-plan"],
  // UC Direct metered REST video: one submit, then a bounded poll of a
  // status_url restricted to api.uncensored.com/api/v1/videos/; result URLs only.
  "uc-direct": ucVideoAdapter,
  ucd: ucVideoAdapter,
  // SYNTX native video jobs reuse the staged OmniRoute c71f0065 adapter.
  syntx: syntxVideoAdapter,
  stx: syntxVideoAdapter,
});

/** The adapter for `provider`, or null when it has none. */
export function getVideoGenerationAdapter(provider) {
  return lookupMediaAdapter(VIDEO_GENERATION_ADAPTERS, provider);
}

/** Default output formats for an adapter that declares none: result URLs, never downloaded. */
export const VIDEO_GENERATION_RESPONSE_FORMATS = Object.freeze(["url"]);
