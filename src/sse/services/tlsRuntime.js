/**
 * App binding of the TLS client runtime port (#2255/#2314).
 *
 * `open-sse/services/tlsClientBase.js` never imports the app data directory.
 * Callers pass this object as the third argument of `runWithTlsProxyOptions`
 * (or call {@link runWithAppTlsRuntime}), and the core invokes `getDataDir`
 * only when it initializes a TLS client that must download its native library.
 *
 * The callback resolves the directory when called. It deliberately does not
 * import `@/lib/dataDir.js`, whose module-level `DATA_DIR` would resolve (and
 * create) the directory as soon as this module loads. It performs the same
 * resolution as that module's `getDataDir()`.
 *
 * Nothing registers this binding globally; wiring it into the shared chat
 * boundary is a separate step.
 *
 * @module src/sse/services/tlsRuntime
 */
import { runWithTlsProxyOptions } from "open-sse/services/tlsClientBase.js";
import { isHosted } from "../../shared/utils/deploymentMode.js";
import dataDir from "../../lib/updater/dataDir.cjs";

/** @type {Readonly<{getDataDir: () => string}>} */
export const tlsRuntime = Object.freeze({
  getDataDir: () => dataDir.resolveDataDir(isHosted),
});

/**
 * Run `fn` in a TLS scope carrying `proxyOptions` and the app data-dir callback.
 * @template T
 * @param {object|null} proxyOptions
 * @param {() => T} fn
 * @returns {T}
 */
export function runWithAppTlsRuntime(proxyOptions, fn) {
  return runWithTlsProxyOptions(proxyOptions, fn, tlsRuntime);
}
