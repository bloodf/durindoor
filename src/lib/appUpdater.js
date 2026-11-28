import { shutdownProcess } from "./shutdown.js";
import { spawn } from "child_process";
import path from "path";
import fs from "fs";
import { getDataDir } from "./dataDir.js";
import { createHash } from "crypto";
import { UPDATER_CONFIG } from "@/shared/constants/config";
import processExitCodes from "@/shared/constants/processExitCodes";
import { getCachedPassword, loadEncryptedPassword, stopServer } from "@/mitm/manager";
import processScan from "../../cli/src/lib/processScan.js";

const PROCESS_WAIT_MS = 1500;
const { INTENTIONAL_HANDOFF_EXIT_CODE } = processExitCodes;

// The CLI parent treats only this reserved code as an intentional worker
// handoff. Ordinary code-0 exits remain restartable crash/recovery events.
export function scheduleIntentionalHandoffExit(delayMs) {
  setTimeout(() => shutdownProcess(INTENTIONAL_HANDOFF_EXIT_CODE), delayMs);
}

// Stop MITM through its authenticated manager path before killing app workers.
export async function stopMitmForUpdate() {
  await loadEncryptedPassword();
  const password = getCachedPassword();
  await stopServer(password, { preserveDesiredState: true });
}

// PIDs of our leftover processes, from the shared scan: pid-column parsing,
// verified candidates, and never our own process or an ancestor (see
// cli/src/lib/processScan.js — the ancestor rule is what keeps a supervisor alive).
function collectAppPids() {
  return processScan.collectAppPids({ appDir: process.cwd() });
}

function resolveBundledUpdaterPath() {
  if (process.env.UPDATER_SCRIPT_PATH && fs.existsSync(process.env.UPDATER_SCRIPT_PATH)) {
    return process.env.UPDATER_SCRIPT_PATH;
  }
  // Production standalone: cwd is binAppDir (see bin/cli.js)
  // Dev: cwd is app/
  const fromCwd = path.join(process.cwd(), "src", "lib", "updater", "updater.js");
  if (fs.existsSync(fromCwd)) return fromCwd;
  const fromParent = path.join(process.cwd(), "..", "src", "lib", "updater", "updater.js");
  if (fs.existsSync(fromParent)) return fromParent;
  return fromCwd;
}

function fileSha256(filePath) {
  return createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

/** Copy the bundled updater into DATA_DIR when missing or content-divergent. */
export function ensureRuntimeUpdater(bundledPath) {
  try {
    if (!bundledPath || !fs.existsSync(bundledPath)) return bundledPath;
    const runtimeDir = path.join(getDataDir(), "runtime", "updater");
    const runtimePath = path.join(runtimeDir, "updater.js");
    // The detached updater needs the same resolver after the package is replaced.
    const resolverPath = path.join(path.dirname(bundledPath), "dataDir.cjs");
    const runtimeResolver = path.join(runtimeDir, "dataDir.cjs");
    const modeParserPath = path.join(path.dirname(bundledPath), "deploymentMode.cjs");
    const runtimeModeParser = path.join(runtimeDir, "deploymentMode.cjs");
    const statusCorsPath = path.join(path.dirname(bundledPath), "statusCors.cjs");
    const runtimeStatusCors = path.join(runtimeDir, "statusCors.cjs");
    fs.mkdirSync(runtimeDir, { recursive: true });
    if (fs.existsSync(resolverPath)) fs.copyFileSync(resolverPath, runtimeResolver);
    if (fs.existsSync(modeParserPath)) fs.copyFileSync(modeParserPath, runtimeModeParser);
    if (fs.existsSync(statusCorsPath)) fs.copyFileSync(statusCorsPath, runtimeStatusCors);
    if (fs.existsSync(runtimePath)) {
      try {
        if (fileSha256(bundledPath) === fileSha256(runtimePath)) return runtimePath;
      } catch { /* recopy */ }
    }
    fs.mkdirSync(runtimeDir, { recursive: true });
    fs.copyFileSync(bundledPath, runtimePath);
    return runtimePath;
  } catch {
    return bundledPath;
  }
}

// Kill all app-related processes to release file locks (esp. on Windows)
export async function killAppProcesses() {
  await stopMitmForUpdate();
  const pids = collectAppPids();
  processScan.killAppPids(pids);

  if (pids.length > 0) {
    await new Promise(r => setTimeout(r, PROCESS_WAIT_MS));
  }
}

// Resolve npx/9router binary to relaunch after update (cross-platform)
function resolveRelaunchCommand() {
  const isWin = process.platform === "win32";
  // Prefer `npx 9router` — works regardless of global bin path changes after npm i -g
  const npx = isWin ? "npx.cmd" : "npx";
  return { cmd: npx, args: [UPDATER_CONFIG.npmPackageName] };
}

// Spawn detached headless updater (Node process) then exit current server
export function spawnUpdaterAndExit(packageName = UPDATER_CONFIG.npmPackageName) {
  const updaterPath = ensureRuntimeUpdater(resolveBundledUpdaterPath());
  const isTray = process.env.TRAY_MODE === "1";
  const relaunch = resolveRelaunchCommand();
  const appPort = String(process.env.PORT || UPDATER_CONFIG.appPort);
  const appHost = String(process.env.HOSTNAME || "0.0.0.0");
  // Relaunch matching original env: tray stays tray, foreground stays foreground
  const relaunchArgs = isTray
    ? [...relaunch.args, "--tray", "--skip-update", "--port", appPort, "--host", appHost]
    : [...relaunch.args, "--skip-update", "--port", appPort, "--host", appHost];

  spawn(process.execPath, [updaterPath], {
    detached: true,
    stdio: "ignore",
    windowsHide: true,
    env: {
      ...process.env,
      UPDATER_PKG_NAME: packageName,
      UPDATER_PORT: String(UPDATER_CONFIG.statusPort),
      UPDATER_TAIL_LINES: String(UPDATER_CONFIG.statusLogTailLines),
      UPDATER_RETRIES: String(UPDATER_CONFIG.installRetries),
      UPDATER_RETRY_DELAY_MS: String(UPDATER_CONFIG.installRetryDelayMs),
      UPDATER_LINGER_MS: String(UPDATER_CONFIG.lingerAfterDoneMs),
      UPDATER_WAIT_MIN_MS: String(UPDATER_CONFIG.waitForExitMinMs),
      UPDATER_WAIT_MAX_MS: String(UPDATER_CONFIG.waitForExitMaxMs),
      UPDATER_WAIT_CHECK_MS: String(UPDATER_CONFIG.waitForExitCheckMs),
      // Prefer live server port so wait/relaunch match instance (not hardcoded default)
      UPDATER_APP_PORT: appPort,
      UPDATER_DEPLOYMENT_MODE: process.env.DEPLOYMENT_MODE || "local",
      UPDATER_RELAUNCH: "1",
      UPDATER_RELAUNCH_CMD: relaunch.cmd,
      UPDATER_RELAUNCH_ARGS: JSON.stringify(relaunchArgs),
    },
  }).unref();

  scheduleIntentionalHandoffExit(UPDATER_CONFIG.exitDelayMs);
}
