"use strict";

/**
 * Launcher update check: ask the npm registry whether a newer release of this
 * package exists (#2292 extraction of `checkForUpdate` from `cli/cli.js`).
 *
 * The module requires nothing and does nothing on load. Every effect arrives
 * through the factory ports, and creating a checker has no effect either.
 */

/**
 * Create the launcher's update checker.
 *
 * Every port is required; there are no defaults.
 *
 * @param {object} ports
 * @param {{ name: string, version: string }} ports.pkg Package identity. `name`
 *   and `version` are read when they are used, not copied at creation.
 * @param {(a: string, b: string) => number} ports.compareVersions Version
 *   policy: only a result above 0 reports an update.
 * @param {{ get: Function }} ports.https Node's `https`, or a stand-in. `get` is
 *   looked up on this object at each check and called with it as receiver.
 * @param {(fn: () => void, ms: number) => unknown} ports.setTimeout Arms the
 *   safety timer.
 * @param {(handle: unknown) => void} ports.clearTimeout Disarms it.
 * @param {(text: string) => { start(): { stop(): void } }} ports.createSpinner
 *   Progress line; `start()` must return the object that has `stop()`.
 * @param {() => boolean} ports.getSkipUpdate Live read of the launcher's
 *   `--skip-update` state, which is assigned after the checker is created.
 * @returns {{ checkForUpdate: () => Promise<string | null> }}
 *   `checkForUpdate` does not use `this`, so it can be destructured. It keeps no
 *   state between calls: each call owns its spinner, timer, request and
 *   settled flag.
 */
function createUpdateChecker({
  pkg,
  compareVersions,
  https,
  setTimeout,
  clearTimeout,
  createSpinner,
  getSkipUpdate,
}) {
  /**
   * Check if new version available.
   *
   * Resolves the registry's version string when it is newer, otherwise `null`:
   * skipped check, older or equal version, unreadable body, request error,
   * 3s socket timeout (the request is destroyed) or the 8s safety timer (the
   * request is left alone). The HTTP status is not inspected. The spinner is
   * stopped once, by whichever outcome settles first.
   *
   * A synchronous throw from a port while the check is being set up rejects the
   * promise; the launcher's caller treats a rejection as "no update".
   *
   * @returns {Promise<string | null>}
   */
  function checkForUpdate() {
    return new Promise((resolve) => {
      if (getSkipUpdate()) {
        resolve(null);
        return;
      }

      const spinner = createSpinner("Checking for updates...").start();
      let resolved = false;

      const safetyTimeout = setTimeout(() => {
        if (!resolved) {
          resolved = true;
          spinner.stop();
          resolve(null);
        }
      }, 8000);

      const done = (version) => {
        if (resolved) return;
        resolved = true;
        clearTimeout(safetyTimeout);
        spinner.stop();
        resolve(version);
      };

      const req = https.get(`https://registry.npmjs.org/${pkg.name}/latest`, { timeout: 3000 }, (res) => {
        let data = "";
        res.on("data", chunk => data += chunk);
        res.on("end", () => {
          try {
            const latest = JSON.parse(data);
            if (latest.version && compareVersions(latest.version, pkg.version) > 0) {
              done(latest.version);
            } else {
              done(null);
            }
          } catch (e) {
            done(null);
          }
        });
      });

      req.on("error", () => done(null));
      req.on("timeout", () => { req.destroy(); done(null); });
    });
  }

  return { checkForUpdate };
}

module.exports = { createUpdateChecker };
