"use strict";

const VALUE_FLAGS = ["--port", "-p", "--host", "-H"];

/**
 * Launcher argument routines for the `durindoor` CLI.
 *
 * Creating the factory or loading this module reads nothing and has no effects.
 * The returned functions hold no state and never use `this`, so they can be
 * destructured and re-exported. Launcher option variables stay with the caller.
 *
 * @param {object} ports
 * @param {string} ports.defaultHost Host used when `--host` is absent or empty
 *   (`DEFAULT_CLI_HOST` from `listenConfig.cjs`).
 * @param {Function} ports.resolveListenConfig `resolveListenConfig` from
 *   `listenConfig.cjs`. The caller picks the source-tree or app-bundle copy.
 * @param {(code: number) => never} [ports.exit] Called by `validateArgs` on a bad
 *   value. It must not return. Defaults to `process.exit`, looked up per call.
 * @param {(message: string) => void} [ports.error] Receives `validateArgs`
 *   messages. Defaults to `console.error`, looked up per call.
 * @returns {{
 *   validateArgs: (args: string[]) => void,
 *   hasFlag: (args: string[], flag: string, shortFlag?: string) => boolean,
 *   parseArgs: (args: string[], options?: { env?: object, isTTY?: boolean }) => {
 *     port: number, host: string, noBrowser: boolean, skipUpdate: boolean,
 *     showLog: boolean, trayMode: boolean, headless: boolean, foreground: boolean,
 *   },
 *   compareVersions: (a: string, b: string) => -1 | 0 | 1,
 * }}
 */
function createLauncherArgs({
  defaultHost,
  resolveListenConfig,
  exit = (code) => process.exit(code),
  error = (message) => console.error(message),
}) {
  /** Exit 2 when `--port`/`--host` lack a value or the port is out of range. */
  function validateArgs(args) {
    for (let i = 0; i < args.length; i++) {
      if (VALUE_FLAGS.includes(args[i])) {
        const flag = args[i];
        const value = args[i + 1];
        if (!value || value.startsWith("--")) {
          error(`Error: ${flag} requires a value.`);
          exit(2);
        }
        if ((flag === "--port" || flag === "-p") && (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) > 65535)) {
          error(`Error: ${flag} must be an integer from 1 to 65535.`);
          exit(2);
        }
        i++;
      }
    }
  }

  /** Find a flag, skipping tokens consumed as `--port`/`--host` values. */
  function hasFlag(args, flag, shortFlag) {
    for (let i = 0; i < args.length; i++) {
      const arg = args[i];
      if (arg === flag || arg === shortFlag) return true;
      if (VALUE_FLAGS.includes(arg)) i++;
    }
    return false;
  }

  /**
   * Parse launcher options. `env` and `isTTY` default to the live process values.
   * Throws on `--foreground` with `--tray` and on an invalid resolved port.
   */
  function parseArgs(args, { env = process.env, isTTY = process.stdin.isTTY } = {}) {
    let port;
    let host = defaultHost;
    let noBrowser = false;
    let skipUpdate = false;
    let showLog = false;
    let trayMode = false;
    let headless = false;
    let foreground = false;

    for (let i = 0; i < args.length; i++) {
      if (args[i] === "--port" || args[i] === "-p") {
        port = Number(args[i + 1]);
        i++;
      } else if (args[i] === "--host" || args[i] === "-H") {
        host = args[i + 1] || defaultHost;
        i++;
      } else if (args[i] === "--no-browser" || args[i] === "-n") {
        noBrowser = true;
      } else if (args[i] === "--log" || args[i] === "-l") {
        showLog = true;
      } else if (args[i] === "--skip-update") {
        skipUpdate = true;
      } else if (args[i] === "--foreground") {
        foreground = true;
      } else if (args[i] === "--headless") {
        headless = true;
      } else if (args[i] === "--tray" || args[i] === "-t") {
        trayMode = true;
      }
    }

    ({ port, host } = resolveListenConfig({ argv: [], env, port, host }));

    if (foreground && trayMode) throw new Error("--foreground cannot be combined with --tray");
    if (foreground) { headless = true; showLog = true; }

    // Auto-relaunch after update: detached process has no TTY → fallback to tray
    if (!headless && skipUpdate && !trayMode && !isTTY) trayMode = true;

    // Explicit headless mode wins regardless of flag order or inherited tray state.
    if (headless) {
      trayMode = false;
      noBrowser = true;
    }

    return { port, host, noBrowser, skipUpdate, showLog, trayMode, headless, foreground };
  }

  /** Compare the first three version parts: 1 if a > b, -1 if a < b, else 0. */
  function compareVersions(a, b) {
    const partsA = a.split(".").map(Number);
    const partsB = b.split(".").map(Number);
    for (let i = 0; i < 3; i++) {
      if (partsA[i] > partsB[i]) return 1;
      if (partsA[i] < partsB[i]) return -1;
    }
    return 0;
  }

  return { validateArgs, hasFlag, parseArgs, compareVersions };
}

module.exports = { createLauncherArgs };
