/**
 * Realtime WebSocket resource limits — CommonJS source of truth.
 *
 * Core boundary: the limits live in `open-sse/config/` so core consumers
 * (`runtimeConfig.js`, `handlers/realtimeCore.js`) never reach into the app tree
 * for them. `src/shared/utils/realtimeConfig.js` is a compatibility facade that
 * re-exports this exact object for app-root consumers (`realtime-upgrade.cjs`).
 *
 * Stays plain CommonJS with no imports or aliases: it is `require()`d at import
 * time by bare-Node code in the `.next/standalone/` bundle, which ships the whole
 * `open-sse/` directory. Env values are read once, at module load.
 * `open-sse/config/runtimeConfig.js` (ESM) re-exports these values; edit HERE to
 * change a limit.
 */

"use strict";

function envPositiveInt(name, def) {
  const raw = process.env[name];
  if (raw == null || raw === "") return def;
  const n = parseInt(raw, 10);
  return Number.isFinite(n) && n > 0 ? n : def;
}

// Upper bound on `session.items`. Oldest non-system items are dropped first
// when the cap is exceeded (system items are preserved so instructions survive
// trimming). Env: REALTIME_MAX_SESSION_ITEMS.
const MAX_SESSION_ITEMS = envPositiveInt("REALTIME_MAX_SESSION_ITEMS", 100);

// Upper bound on a single incoming WebSocket frame (bytes). Enforced via the
// `ws` `maxPayload` option; oversize frames trip a socket error and close with
// code 1009 (Message Too Big). 1 MiB is far above any realistic Realtime text
// frame while still bounding memory/CPU from a hostile or runaway client.
// Env: REALTIME_MAX_FRAME_BYTES.
const MAX_REALTIME_FRAME_BYTES = envPositiveInt("REALTIME_MAX_FRAME_BYTES", 1024 * 1024);

// Bound frames held while gateway auth and native credential selection finish.
// Native audio can arrive before that async control-plane work completes.
const MAX_REALTIME_PREAUTH_FRAMES = envPositiveInt("REALTIME_MAX_PREAUTH_FRAMES", 32);

// Bound aggregate bytes held before auth; one frame remains capped by maxPayload.
const MAX_REALTIME_PREAUTH_BYTES = envPositiveInt("REALTIME_MAX_PREAUTH_BYTES", 2 * 1024 * 1024);

module.exports = {
  MAX_SESSION_ITEMS,
  MAX_REALTIME_FRAME_BYTES,
  MAX_REALTIME_PREAUTH_FRAMES,
  MAX_REALTIME_PREAUTH_BYTES,
};
