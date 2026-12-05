// App-side Adobe Firefly web UI adapters.
//
// Callback boundary: the core adapters in open-sse/handlers/{image,video}Providers
// never import the app data directory. This module is the app layer that
// supplies `deps.dataDir` as a lazy async callback. The app dataDir module is
// imported only when the flow calls the callback, which happens after the
// connection config and request validate and right before the browser
// profile is resolved. A caller-supplied `deps.dataDir` (path or callback)
// overrides the app default; every other dep is forwarded unchanged.
import { createAdobeFireflyWebImageAdapter } from "open-sse/handlers/imageProviders/adobe-firefly-web.js";
import { createAdobeFireflyWebVideoAdapter } from "open-sse/handlers/videoProviders/adobe-firefly-web.js";

/** Resolve the app DATA_DIR on first profile-storage need, not at module load. */
export const appFireflyDataDir = async () => (await import("../../lib/dataDir.js")).DATA_DIR;

/** @param {object} [deps] - launcher, dataDir, journal, tmpRoot; dataDir defaults to the app DATA_DIR */
export function createAppFireflyWebImageAdapter(deps = {}) {
  return createAdobeFireflyWebImageAdapter({ dataDir: appFireflyDataDir, ...deps });
}

/** @param {object} [deps] - launcher, dataDir, journal, tmpRoot; dataDir defaults to the app DATA_DIR */
export function createAppFireflyWebVideoAdapter(deps = {}) {
  return createAdobeFireflyWebVideoAdapter({ dataDir: appFireflyDataDir, ...deps });
}
