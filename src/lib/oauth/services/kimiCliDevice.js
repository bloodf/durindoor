// Kimi CLI device id import (#2034).
// CLIProxyAPI dbe641f reads device_id under the Kimi config directory and
// falls back to a literal only inside that CLI. This module never reads the
// real home directory: callers pass an explicit root, and a missing root
// returns null so a test cannot touch another user's store.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isString } from "../../../shared/utils/typeChecks.js";
import { normalizeKimiDeviceId } from "../providerParity/kimi/identity.js";

/**
 * Path of the Kimi CLI config directory for a supplied platform and home.
 * Computes the path only. It does not read the filesystem.
 */
export function kimiCliDeviceRoot({ platform, home, env = {} } = {}) {
  if (!isString(platform) || !platform || !isString(home) || !home) return null;
  if (platform === "darwin") return join(home, "Library", "Application Support", "kimi");
  if (platform === "win32") {
    const appData = isString(env.APPDATA) && env.APPDATA ? env.APPDATA : join(home, "AppData", "Roaming");
    return join(appData, "kimi");
  }
  return join(home, ".local", "share", "kimi");
}

/** Read `<root>/device_id`. No root, or an unreadable file, returns null. */
export function readKimiCliDeviceId(explicitRoot) {
  if (!isString(explicitRoot) || !explicitRoot.trim()) return null;
  try {
    const id = normalizeKimiDeviceId(readFileSync(join(explicitRoot, "device_id"), "utf8"));
    return id || null;
  } catch {
    return null;
  }
}
