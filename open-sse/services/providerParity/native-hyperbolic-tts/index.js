// Hyperbolic native speech (TTS) adapter (#2034), registered in TTS_ADAPTERS by
// register-native-06-tts; ./registration.json records the integration
// points. Source attribution is in ./config.js.
import { createHyperbolicTtsAdapter } from "./tts.js";

export * from "./config.js";
export { hyperbolicAcceptedJob } from "./http.js";
export { HYPERBOLIC_SPEECH_RESPONSE_FORMATS, buildHyperbolicSpeechRequest, createHyperbolicTtsAdapter, isMp3 } from "./tts.js";

/** Default instance: TTS_ADAPTERS under `hyperbolic` (and its `hyp` alias). */
export const hyperbolicTtsAdapter = createHyperbolicTtsAdapter();
