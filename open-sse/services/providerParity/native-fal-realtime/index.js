// fal.ai native realtime bundle, registered by register-wave3-fal-realtime:
// served by POST /v1/fal/realtime (see ./registration.json).
export * from "./config.js";
export { connectFalRealtime, falRealtimeFrameEvent, falRealtimeToken, normalizeFalRealtimeOutput } from "./realtime.js";
export {
  FalRealtimeError,
  canonicalFalRealtimeEndpoint,
  compileFalRealtimeInput,
  falRealtimeInputProperties,
  falRealtimeInputSchema,
  falRealtimePath,
  falRealtimeUrl,
} from "./schema.js";
export { openFalRealtimeSocket, falRealtimeSseEvent } from "./socket.js";
export { decodeMsgpack, encodeMsgpack, FAL_MSGPACK_MAX_DEPTH } from "./msgpack.js";
