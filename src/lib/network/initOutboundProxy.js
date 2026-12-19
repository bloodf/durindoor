import { getSettings } from "@/lib/localDb";
import { applyOutboundProxyEnv } from "@/lib/network/outboundProxy";

let initialized = false;

export async function ensureOutboundProxyInitialized() {
  if (initialized) return true;

  try {
    const settings = await getSettings();
    applyOutboundProxyEnv(settings);
    initialized = true;
  } catch (error) {
    console.error("[ServerInit] Error initializing outbound proxy:", error);
  }

  return initialized;
}

// Layouts and routes are also imported by concurrent static page workers.
// Match the runtime bootstrap guard so packaging never opens the settings DB.
const building = process.env.DURINDOOR_BUILD === "1" || process.env.npm_lifecycle_event === "build" ||
  ["phase-production-build", "phase-export", "phase-static"].includes(process.env.NEXT_PHASE);
if (!building) {
  // Keep the normal server startup deferred. Explicit request-time calls
  // still use the same initializer and retry behavior.
  setImmediate(() => {
    ensureOutboundProxyInitialized().catch(console.log);
  });
}

export default ensureOutboundProxyInitialized;
