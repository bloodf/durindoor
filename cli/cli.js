#!/usr/bin/env node

const { spawn, exec, execSync } = require("child_process");
const path = require("path");
const fs = require("fs");
const https = require("https");
const http = require("http");
const crypto = require("crypto");
const os = require("os");
const { stopMitmViaManagerSync } = require("./src/cli/mitmManagerStop");
const { getAppDataDir, getGlobalMitmStateDir } = require("./src/cli/appDataDir");
const { waitServerReady } = require("./src/cli/waitServerReady");
const { getProbeHost, getDisplayHost } = require("./src/cli/host");
const { canBindLauncherPort } = require("./src/cli/utils/launcherProcess");
const { collectAppPids, killAppPids, ownProcessChain, portOccupantToKill } = require("./src/lib/processScan");

// Native spinner - no external dependency
function createSpinner(text) {
  const frames = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
  let i = 0;
  let interval = null;
  let currentText = text;
  return {
    start() {
      if (process.stdout.isTTY) {
        process.stdout.write(`\r${frames[0]} ${currentText}`);
        interval = setInterval(() => {
          process.stdout.write(`\r${frames[i++ % frames.length]} ${currentText}`);
        }, 80);
      }
      return this;
    },
    stop() {
      if (interval) {
        clearInterval(interval);
        interval = null;
      }
      if (process.stdout.isTTY) {
        process.stdout.write("\r\x1b[K");
      }
    },
    succeed(msg) {
      this.stop();
      console.log(`✅ ${msg}`);
    },
    fail(msg) {
      this.stop();
      console.log(`❌ ${msg}`);
    }
  };
}

// The installed launcher keeps the shared startup module in its app bundle.
const listenConfigPath = fs.existsSync(path.join(__dirname, "app/src/lib/startup/listenConfig.cjs"))
  ? "./app/src/lib/startup/listenConfig.cjs" : "../src/lib/startup/listenConfig.cjs";
const { DEFAULT_CLI_HOST: DEFAULT_HOST, DEFAULT_SERVER_PORT: DEFAULT_PORT, resolveListenConfig } = require(listenConfigPath);
const pkg = require("./package.json");

// Configuration constants
const APP_NAME = pkg.name; // Use from package.json
const INSTALL_CMD_LATEST = `npm i -g ${APP_NAME}@latest --prefer-online`;

function validateArgs(args) {
  for (let i = 0; i < args.length; i++) {
    if (["--port", "-p", "--host", "-H"].includes(args[i])) {
      const flag = args[i];
      const value = args[i + 1];
      if (!value || value.startsWith("--")) {
        console.error(`Error: ${flag} requires a value.`);
        process.exit(2);
      }
      if ((flag === "--port" || flag === "-p") && (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) > 65535)) {
        console.error(`Error: ${flag} must be an integer from 1 to 65535.`);
        process.exit(2);
      }
      i++;
    }
  }
}

function hasFlag(args, flag, shortFlag) {
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === flag || arg === shortFlag) return true;
    if (["--port", "-p", "--host", "-H"].includes(arg)) i++;
  }
  return false;
}

// Loaded by main() after the fast paths; the staged artifact has no hooks for --help.
let ensureSqliteRuntime;
let buildEnvWithRuntime;
let buildNodeArgs;
let killByPidFile;

const DISPLAY_NAME = "DurinDoor";
// First non-internal IPv4 — the address remote peers actually reach when bound to 0.0.0.0.
// Returns null when none found, undefined when interface enumeration itself failed.
function getLanIp() {
  try {
    for (const ifaces of Object.values(os.networkInterfaces())) {
      for (const i of ifaces || []) {
        if (i.family === "IPv4" && !i.internal) return i.address;
      }
    }
    return null;
  } catch {
    return undefined;
  }
}

// Local URL stays "localhost"; warn separately when bound to all interfaces (network-exposed).
const MAX_PORT_ATTEMPTS = 10;

// Parse arguments
function parseArgs(args, { env = process.env, isTTY = process.stdin.isTTY } = {}) {
  let port;
  let host = DEFAULT_HOST;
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
      host = args[i + 1] || DEFAULT_HOST;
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

function parseArgsOrExit(args) {
  try {
    return parseArgs(args);
  } catch (error) {
    console.error(`Error: ${error.message}`);
    process.exit(2);
  }
}

// Launcher options, assigned once by main().
let port;
let host;
let noBrowser;
let skipUpdate;
let showLog;
let trayMode;
let headless;
let foreground;

// Always use Node.js runtime with absolute path
const RUNTIME = process.execPath;

// Compare semver versions: returns 1 if a > b, -1 if a < b, 0 if equal
function compareVersions(a, b) {
  const partsA = a.split(".").map(Number);
  const partsB = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    if (partsA[i] > partsB[i]) return 1;
    if (partsA[i] < partsB[i]) return -1;
  }
  return 0;
}

// Kill tunnel processes (cloudflared/tailscale) by their PID files
function killTunnelByPidFile() {
  const tunnelDir = path.join(getAppDataDir(), "tunnel");
  killByPidFile(path.join(tunnelDir, "cloudflared.pid"));
  killByPidFile(path.join(tunnelDir, "tailscale.pid"));
}

// Kill DurinDoor / legacy 9router processes that belong to this installation (#2204, #2205)
function killAllAppProcesses(appPort, scanProcesses = true) {
  return new Promise((resolve, reject) => {
    try {
      const dataDir = getAppDataDir();
      const mitmPidFile = path.join(dataDir, "mitm", ".mitm.pid");
      const managerStopped = stopMitmViaManagerSync(appPort, { host });
      if (!managerStopped && fs.existsSync(mitmPidFile)) {
        reject(new Error("MITM manager cleanup could not be confirmed; refusing to orphan system redirect state"));
        return;
      }
      // Kill Headroom proxy by PID file — detached process that outlives the main server.
      // Must stop before npm rename; it holds a handle on the app/ directory on Windows (#2265).
      killByPidFile(path.join(getAppDataDir(), "headroom", "proxy.pid"));
      // Kill cloudflared/tailscale by PID file (precise, only this app's tunnel)
      killTunnelByPidFile();

      if (!scanProcesses) {
        resolve();
        return;
      }

      // Pids come from the pid column and every candidate is verified (alive, still
      // ours, and owned by this installation/port) before the kill; our own process
      // and its ancestors are never targets. See src/lib/processScan.js.
      let pids = [];
      try {
        pids = collectAppPids({
          appDir: path.join(__dirname, "app"),
          installDir: __dirname,
          dataDir,
          appPort,
          cloudflaredPidFile: path.join(dataDir, "tunnel", "cloudflared.pid"),
        });
      } catch {
        // No processes found or error - continue
      }

      if (pids.length > 0) {
        killAppPids(pids);

        // Wait for processes to fully terminate
        setTimeout(() => resolve(), 1000);
      } else {
        resolve();
      }
    } catch (err) {
      // Silent fail - continue anyway
      resolve();
    }
  });
}

// Sleep helper using SharedArrayBuffer wait (sync, no busy-loop)
function sleepSync(ms) {
  try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); } catch { /* ignore */ }
}

function listeningPid(port, platform, exec) {
  if (platform === "win32") {
    try {
      const output = exec(`netstat -ano | findstr :${port}`, {
        encoding: "utf8",
        shell: true,
        windowsHide: true,
        timeout: 5000
      }).trim();
      const listener = output.split("\n").find(line => line.includes("LISTENING"));
      if (!listener) return null;
      return Number(listener.trim().split(/\s+/).pop());
    } catch {
      return null;
    }
  }
  try {
    // -sTCP:LISTEN: the occupant is a listener. A client that merely has an
    // established connection to this port (a supervisor's health probe, for
    // instance) is not one — and `lsof -ti:${port}` used to hand us its pid.
    const pidOutput = exec(`lsof -ti tcp:${port} -sTCP:LISTEN`, {
      encoding: "utf8",
      stdio: ["pipe", "pipe", "ignore"]
    }).trim();
    if (!pidOutput) return null;
    return Number(pidOutput.split("\n")[0]);
  } catch {
    return null;
  }
}

function portListenerRefusal(port, pid, reason) {
  const who = Number.isInteger(pid) && pid > 1 ? `pid ${pid}` : "an unidentified process";
  if (reason === "foreign") {
    return `Port ${port} is held by ${who}, which is not a DurinDoor process from this installation. DurinDoor will not stop it. Choose another port or stop the listener yourself.`;
  }
  if (reason === "changed") {
    return `Port ${port} is held by ${who}, and that process changed identity before DurinDoor could stop it. DurinDoor will not stop it. Choose another port or stop the listener yourself.`;
  }
  return `Port ${port} is held by ${who}, and DurinDoor could not verify that the listener belongs to this installation. DurinDoor will not stop it. Choose another port or stop the listener yourself.`;
}

// Free the port only when the listener is a verified stale process from this
// installation. Foreign and unverifiable listeners refuse startup. `scan` is
// the inert fixture seam: tests pass listeners, a chain, and command reads so
// this never signals a real process.
function killProcessOnPort(port, scan = {}) {
  const exec = scan.execSync || execSync;
  const platform = scan.platform || process.platform;
  const delayMs = scan.delayMs == null ? 500 : scan.delayMs;
  const warn = scan.warn || console.warn;

  return new Promise((resolve, reject) => {
    const pid = listeningPid(port, platform, exec);
    const dataDir = scan.dataDir || getAppDataDir();
    const chain = scan.chain || ownProcessChain(scan.selfPid, scan.parentLookup);
    const ownership = {
      appDir: scan.appDir || path.join(__dirname, "app"),
      installDir: scan.installDir || __dirname,
      dataDir,
      appPort: port,
      cloudflaredPidFile: scan.cloudflaredPidFile || path.join(dataDir, "tunnel", "cloudflared.pid"),
      cliPath: scan.cliPath,
      readCommand: scan.readCommand,
      ownsNextServer: scan.ownsNextServer,
      ownsCloudflared: scan.ownsCloudflared,
      ownsTrayProcess: scan.ownsTrayProcess,
      readPidFile: scan.readPidFile,
      platform,
    };

    let occupant;
    try {
      occupant = portOccupantToKill(pid, chain, ownership);
    } catch {
      reject(new Error(portListenerRefusal(port, pid, "unknown")));
      return;
    }

    if (occupant.reason === "ok") {
      let confirmed;
      try {
        confirmed = portOccupantToKill(pid, chain, { ...ownership, expectedCommand: occupant.command });
      } catch {
        confirmed = { pid: null, reason: "unknown" };
      }
      if (confirmed.reason !== "ok" || confirmed.command !== occupant.command) {
        const reason = confirmed.reason === "ok" ? "changed" : (confirmed.reason || "changed");
        reject(new Error(portListenerRefusal(port, pid, reason)));
        return;
      }
      try {
        if (platform === "win32") {
          exec(`taskkill /F /PID ${confirmed.pid} 2>nul`, { stdio: "ignore", shell: true, windowsHide: true, timeout: 3000 });
        } else {
          exec(`kill -9 ${confirmed.pid} 2>/dev/null`, { stdio: "ignore", timeout: 3000 });
        }
      } catch {
        // A verified listener that exits before the signal is not someone else's process.
      }
      setTimeout(() => resolve(), delayMs);
      return;
    }

    if (occupant.reason === "own-process-tree") {
      // Whoever launched us (a supervisor, a shell, a service manager) is not a
      // stale copy of us: killing it takes down the thing keeping us running.
      warn(`[port ${port}] is held by pid ${pid}, part of our own process tree — leaving it alone`);
      setTimeout(() => resolve(), delayMs);
      return;
    }

    if (occupant.reason === "none") {
      setTimeout(() => resolve(), delayMs);
      return;
    }

    reject(new Error(portListenerRefusal(port, pid, occupant.reason)));
  });
}


// Detect if running in restricted environment (Codespaces, Docker)
function isRestrictedEnvironment() {
  // Check for Codespaces
  if (process.env.CODESPACES === "true" || process.env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN) {
    return "GitHub Codespaces";
  }

  // Check for Docker
  if (fs.existsSync("/.dockerenv") || (fs.existsSync("/proc/1/cgroup") && fs.readFileSync("/proc/1/cgroup", "utf8").includes("docker"))) {
    return "Docker";
  }

  return null;
}

// Check if new version available, return latest version or null
function checkForUpdate() {
  return new Promise((resolve) => {
    if (skipUpdate) {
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

// Open browser
function openBrowser(url) {
  const platform = process.platform;
  let cmd;

  if (platform === "darwin") {
    cmd = `open "${url}"`;
  } else if (platform === "win32") {
    cmd = `start "" "${url}"`;
  } else {
    cmd = `xdg-open "${url}"`;
  }

  exec(cmd, { windowsHide: true }, (err) => {
    if (err) {
      console.log(`Open browser manually: ${url}`);
    }
  });
}

// The owner-aware wrapper is mandatory: starting the bare Next server would
// bypass real-peer, anti-spoofing, and privileged-control proof checks.
const standaloneDir = path.join(__dirname, "app");
const customServerPath = path.join(standaloneDir, "custom-server.js");
const serverPath = customServerPath;
let INTENTIONAL_HANDOFF_EXIT_CODE;
const { isIntentionalWorkerHandoff } = require("./src/cli/workerExit");

function hasStaleMitmOwnership() {
  const mitmDir = path.join(getAppDataDir(), "mitm");
  return fs.existsSync(path.join(mitmDir, ".mitm.pid"))
    || fs.existsSync(path.join(getGlobalMitmStateDir(), "redirect.json"));
}

function waitForWorkerIdentity(child, expectedNonce, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (error) => {
      if (settled) return;
      settled = true;
      child.removeListener("exit", onExit);
      if (error) reject(error); else resolve();
    };
    const onExit = (code) => finish(new Error(`Recovery worker exited before readiness (code ${code})`));
    child.once("exit", onExit);
    const attempt = () => {
      if (settled) return;
      const req = http.request({
        hostname: getProbeHost(host),
        port,
        path: "/api/health",
        method: "GET",
        timeout: 1000,
      }, (res) => {
        const matches = res.statusCode >= 200
          && res.statusCode < 300
          && res.headers["x-durindoor-worker-nonce"] === expectedNonce;
        res.resume();
        res.on("end", () => {
          if (matches) finish();
          else if (Date.now() >= deadline) finish(new Error("Recovery worker identity could not be verified"));
          else setTimeout(attempt, 250);
        });
      });
      req.on("timeout", () => req.destroy());
      req.on("error", () => {
        if (Date.now() >= deadline) finish(new Error("Recovery worker did not become ready"));
        else setTimeout(attempt, 250);
      });
      req.end();
    };
    attempt();
  });
}

async function recoverStaleMitmOwnershipBeforeStartup() {
  if (!hasStaleMitmOwnership()) return;
  if (stopMitmViaManagerSync(port, { preserveDesiredState: true, host })) return;

  const nonce = crypto.randomBytes(24).toString("hex");
  const child = spawn(RUNTIME, buildNodeArgs(serverPath, process.env), {
    cwd: standaloneDir,
    // A recovery worker may intentionally outlive this CLI after a failed
    // cleanup. Ignore inherited output so no referenced/fillable pipe can keep
    // the parent alive or stall that retained worker.
    stdio: "ignore",
    detached: true,
    windowsHide: true,
    env: {
      ...buildEnvWithRuntime(process.env),
      PORT: port.toString(),
      HOSTNAME: "127.0.0.1",
      DURINDOOR_WORKER_NONCE: nonce,
    },
  });
  try {
    await waitForWorkerIdentity(child, nonce);
    if (!stopMitmViaManagerSync(port, { preserveDesiredState: true, host })) {
      throw new Error("Recovery worker could not clean stale MITM ownership");
    }
    try { process.kill(child.pid, "SIGTERM"); } catch { /* already stopped */ }
    try { process.kill(-child.pid, "SIGKILL"); } catch { /* platform/process-group fallback */ }
  } catch (error) {
    child.unref();
    throw new Error(`${error.message}; recovery worker was retained for a safe cleanup retry`);
  }
}

// Show interface selection menu
async function showInterfaceMenu(latestVersion) {
  const { selectMenu } = require("./src/cli/utils/input");
  const { clearScreen } = require("./src/cli/utils/display");
  const { getEndpoint } = require("./src/cli/utils/endpoint");

  clearScreen();

  const displayHost = getDisplayHost(host);

  // Detect tunnel/local mode for server URL display
  let serverUrl;
  try {
    const { endpoint, tunnelEnabled } = await getEndpoint(port);
    serverUrl = tunnelEnabled ? endpoint.replace(/\/v1$/, "") : `http://${displayHost}:${port}`;
  } catch (e) {
    serverUrl = `http://${displayHost}:${port}`;
  }

  const subtitle = `🚀 Server: \x1b[32m${serverUrl}\x1b[0m`;

  const menuItems = [];

  if (latestVersion) {
    menuItems.push({ label: `Update to v${latestVersion} (current: v${pkg.version})`, icon: "⬆" });
  }

  menuItems.push(
    { label: "Web UI (Open in Browser)", icon: "🌐" },
    { label: "Terminal UI (Interactive CLI)", icon: "💻" },
    { label: "Hide to Tray (Background)", icon: "🔔" },
    { label: "Exit", icon: "🚪" }
  );

  const selected = await selectMenu(`Choose Interface (v${pkg.version})`, menuItems, 0, subtitle);

  const offset = latestVersion ? 1 : 0;

  if (latestVersion && selected === 0) return "update";
  if (selected === offset) return "web";
  if (selected === offset + 1) return "terminal";
  if (selected === offset + 2) return "hide";
  return "exit";
}

const MAX_RESTARTS = 2;
const RESTART_RESET_MS = 30000; // Reset counter if alive > 30s

function startServer(updatePromise, installAccelerator, { foregroundMode = false, recoveryOnly = false } = {}) {
  if (foregroundMode) {
    const { superviseForeground } = require("./src/lib/foregroundSupervision");
    return superviseForeground({
      process, console, recoveryOnly,
      spawnWorker: (nonce, cleanupOnly) => spawn(RUNTIME, [
        ...(cleanupOnly ? ["--require", path.join(__dirname, "src/lib/foregroundSupervision.js")] : []),
        ...buildNodeArgs(serverPath, process.env),
      ], {
        cwd: standaloneDir, stdio: ["ignore", "inherit", "inherit"],
        detached: true, windowsHide: true,
        env: { ...buildEnvWithRuntime(process.env), PORT: String(port), HOSTNAME: host,
          DURINDOOR_WORKER_NONCE: nonce,
          DURINDOOR_FOREGROUND_CLEANUP_ONLY: cleanupOnly ? "1" : "0" },
      }),
      nonce: () => crypto.randomBytes(24).toString("hex"),
      verifyIdentity: waitForWorkerIdentity,
      cleanup: () => stopMitmViaManagerSync(port, { host, preserveDesiredState: false }),
      hasOwnership: hasStaleMitmOwnership,
      acceptsHandoff: (code) => isIntentionalWorkerHandoff(code, INTENTIONAL_HANDOFF_EXIT_CODE, hasStaleMitmOwnership()),
      ownsWorker: (pid) => collectAppPids({ appDir: standaloneDir, installDir: __dirname,
        dataDir: getAppDataDir(), appPort: port }).includes(pid),
    });
  }
  // Accept either a Promise (parallel update check) or a resolved value.
  // Swallow update-check failures: a network blip must never crash startup or
  // surface an unhandled rejection; the existing update menu simply sees null.
  const latestVersionPromise = Promise.resolve(updatePromise).catch(() => null);
  const displayHost = getDisplayHost(host);
  // getDisplayHost formats wildcard and IPv6 addresses for URLs.
  const url = `http://${displayHost}:${port}/dashboard`;
  // Surface real network exposure when bound to all interfaces (default 0.0.0.0).
  if (host === DEFAULT_HOST) {
    const lanIp = getLanIp();
    if (lanIp) console.log(`\x1b[33m⚠ Network-exposed: reachable at http://${lanIp}:${port} (bound 0.0.0.0). Use --host 127.0.0.1 for local-only.\x1b[0m`);
    else console.log(`\x1b[33m⚠ Network-exposed: bound 0.0.0.0 on port ${port}, ${lanIp === undefined ? "but the binding address is unknown (network interfaces unavailable)" : "but no external IPv4 address was found"}. Use --host 127.0.0.1 for local-only.\x1b[0m`);
  }

  let restartCount = 0;
  let serverStartTime = Date.now();
  let recoveryInProgress = false;

  const CRASH_LOG_LINES = 50;
  let crashLog = [];

  function spawnServer(extraEnv = {}) {
    serverStartTime = Date.now();
    crashLog = [];
    const child = spawn(RUNTIME, buildNodeArgs(serverPath, process.env), {
      cwd: standaloneDir,
      stdio: showLog ? "inherit" : ["ignore", "ignore", "pipe"],
      // POSIX needs its own process group for the group kill in cleanup(). On
      // Windows a detached worker gets its own console group and can outlive
      // the launcher (upstream #3026).
      detached: process.platform !== "win32",
      windowsHide: true,
      env: {
        ...buildEnvWithRuntime(process.env),
        PORT: port.toString(),
        HOSTNAME: host,
        ...extraEnv,
      }
    });
    if (!showLog && child.stderr) {
      child.stderr.on("data", (data) => {
        const lines = data.toString().split("\n").filter(Boolean);
        crashLog.push(...lines);
        if (crashLog.length > CRASH_LOG_LINES) crashLog = crashLog.slice(-CRASH_LOG_LINES);
      });
    }
    return child;
  }

  let server = spawnServer();

  // Cleanup function - force kill server process
  let isCleaningUp = false;
  function cleanup() {
    if (isCleaningUp) return false;
    isCleaningUp = true;
    try {
      const mitmStopped = stopMitmViaManagerSync(port, { host });
      if (!mitmStopped) {
        console.error("MITM manager cleanup could not be confirmed; leaving the app worker alive to preserve system redirect ownership.");
        isCleaningUp = false;
        return false;
      }

      // Kill tray if running
      try {
        const { killTray } = require("./src/cli/tray/tray");
        killTray();
      } catch (e) { }
      // Kill Headroom proxy (detached process, holds handle on app/ on Windows)
      killByPidFile(path.join(getAppDataDir(), "headroom", "proxy.pid"));
      // Kill cloudflared/tailscale via PID file (only this app's tunnel)
      killTunnelByPidFile();
      // Graceful stop so Next.js can flush DB / run its own cleanup
      if (server?.pid) {
        try { process.kill(server.pid, "SIGTERM"); } catch (e) { }
        sleepSync(400);
      }
      // Kill server process directly
      if (server?.pid) {
        try { process.kill(server.pid, "SIGKILL"); } catch (e) { }
      }
      // Also try to kill process group
      if (server?.pid) {
        try { process.kill(-server.pid, "SIGKILL"); } catch (e) { }
      }
      return true;
    } catch (error) {
      console.error(`Cleanup failed: ${error.message}`);
      isCleaningUp = false;
      return false;
    }
  }

  function exitAfterCleanup(code = 0, delayMs = 100) {
    if (!cleanup()) {
      isShuttingDown = false;
      return false;
    }
    setTimeout(() => process.exit(code), delayMs);
    return true;
  }

  // Suppress all errors during shutdown (systray lib throws JSON parse errors)
  let isShuttingDown = false;
  process.on("uncaughtException", (err) => {
    if (isShuttingDown) return;
    console.error("Error:", err.message);
  });

  // Handle all exit scenarios
  process.on("SIGINT", () => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    console.log("\nExiting...");
    exitAfterCleanup(0);
  });
  process.on("SIGTERM", () => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    exitAfterCleanup(0);
  });
  process.on("SIGHUP", () => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    exitAfterCleanup(0);
  });

  // Initialize tray icon (runs alongside TUI)
  const initTrayIcon = (callbacks = {}) => {
    if (headless) return;
    try {
      const { ensureTrayRuntime } = require("./hooks/trayRuntime");
      return Promise.resolve(ensureTrayRuntime({ silent: true, asynchronous: true })).then(() => {
        const { initTray } = require("./src/cli/tray/tray");
        // Some embedded launchers omit the CommonJS filename; autostart can
        // resolve its package path when it is unavailable.
        let cliPath;
        try { cliPath = __filename; } catch {}
        initTray({
          cliPath,
          host,
          port,
          // Quit contract: this launcher owns shutdown cleanup. exitAfterCleanup
          // returns false when cleanup is refused (for example, MITM ownership
          // could not be confirmed), and the tray must keep the launcher alive in
          // that case instead of exiting and orphaning the app worker that still
          // holds the system redirect state.
          onQuit: () => {
            isShuttingDown = true;
            console.log("\n👋 Shutting down from tray...");
            return exitAfterCleanup(0);
          },
          onOpenDashboard: () => openBrowser(url),
          ...callbacks
        });
      }).catch((err) => callbacks.onError?.(err));
    } catch (err) {
      callbacks.onError?.(err);
    }
  };

  // Headless keeps the server lifecycle handlers, without optional UI preparation.
  if (headless) {
    attachServerEvents();
    console.log(`Server: http://${displayHost}:${port}`);
    if (installAccelerator) waitServerReady(port, { host }).then((ready) => ready && !isShuttingDown && installAccelerator());
    return;
  }

  // Tray-only mode: no TUI, just tray icon. Attach the same worker restart/exit
  // lifecycle handlers as headless and TUI modes before returning (#2205).
  if (trayMode) {
    attachServerEvents();
    // Ignore SIGHUP so macOS terminal close doesn't kill the background tray process
    process.removeAllListeners("SIGHUP");
    process.on("SIGHUP", () => {});

    console.log(`\n🚀 ${DISPLAY_NAME} v${pkg.version}`);
    console.log(`Server: http://${displayHost}:${port}`);

    waitServerReady(port, { host }).then((ready) => {
      if (recoveryInProgress || isShuttingDown) return;
      if (!ready) console.log("Server readiness could not be confirmed.");
      const trayStep = initTrayIcon({
        onReady: () => console.log("DurinDoor tray is available. Right-click the icon to open the dashboard or quit."),
        onError: (error) => console.error(`DurinDoor tray unavailable: ${error.message}`)
      });
      // After the tray step: two npm installs must not share the runtime dir at once.
      if (ready) Promise.resolve(trayStep).then(installAccelerator);
    });

    return;
  }

  // Wait for server to be ready, then show interface menu loop + tray
  waitServerReady(port, { host }).then(async (ready) => {
    if (recoveryInProgress) return;
    if (!ready) {
      // Readiness failed after the deadline: the backend may have crashed and
      // menu actions would hit a dead server. Keep the tray for control, but do
      // not enter the interactive web/TUI loop; server event handlers manage
      // restart/exit.
      console.error("\n✖ Server did not become ready in time; not showing interface menu.");
      console.error("  Check the server logs above.");
      initTrayIcon();
      return;
    }
    // Resolve parallel update check (already running); don't block server start on it.
    const latestVersion = await latestVersionPromise;
    // Start tray icon alongside TUI; the accelerator install follows the tray install.
    Promise.resolve(initTrayIcon()).then(installAccelerator);

    try {
      while (true) {
        const choice = await showInterfaceMenu(latestVersion);

        if (choice === "update") {
          isShuttingDown = true;
          const { clearScreen } = require("./src/cli/utils/display");
          clearScreen();
          console.log(`\n⬆  Update v${pkg.version} → v${latestVersion}\n`);
          console.log(`Run this after exit:\n`);
          console.log(`   \x1b[33m${INSTALL_CMD_LATEST}\x1b[0m\n`);
          if (!cleanup()) {
            isShuttingDown = false;
            continue;
          }
          await killAllAppProcesses(port);
          await killProcessOnPort(port);
          setTimeout(() => process.exit(0), 200);
          return;
        } else if (choice === "web") {
          openBrowser(url);
          // Wait for user to come back
          const { pause } = require("./src/cli/utils/input");
          await pause("\nPress Enter to go back to menu...");
        } else if (choice === "terminal") {
          // Start Terminal UI - it will return when user selects Back
          const { startTerminalUI } = require("./src/cli/terminalUI");
          await startTerminalUI(port, host);
          // Loop continues, show menu again
        } else if (choice === "hide") {
          const { clearScreen } = require("./src/cli/utils/display");
          clearScreen();

          // Enable auto startup once, without overriding later user choices.
          try {
            const { ensureAutoStart } = require("./src/cli/tray/autostart");
            ensureAutoStart(__filename, { host, port });
          } catch (e) { }

          if (process.platform === "darwin") {
            // macOS: keep current process alive — spawning a detached child puts
            // it outside the login session so NSStatusItem silently fails.
            process.removeAllListeners("SIGHUP");
            process.on("SIGHUP", () => {});

            console.log(`\n⏳ Switching to tray mode... `);
            console.log(`🔔 ${DISPLAY_NAME} is running (PID: ${process.pid})`);
            console.log(`   Server: http://${displayHost}:${port}`);
            console.log(`\n💡 You can close this terminal.\n`);

            // Tray already init'd at startup — just keep event loop alive.
            return;
          }

          // Stop the current worker before creating its replacement. If MITM
          // ownership cleanup cannot be confirmed, do not fork and orphan it.
          isShuttingDown = true;
          if (!cleanup()) {
            isShuttingDown = false;
            continue;
          }

          // Windows/Linux: spawn detached bgProcess (systray works fine in child)
          console.log(`\n⏳ Starting background process...`);

          /** Keep the detached tray CLI on IPv4-first DNS ordering (upstream #2699). */
          const bgProcess = spawn(process.execPath, ["--dns-result-order=ipv4first", __filename, "--tray", "--skip-update", "--host", host, "--port", port.toString()], {
            detached: true,
            stdio: "ignore",
            windowsHide: true,
            env: { ...process.env }
          });
          // spawn() reports failure asynchronously: exiting right away would
          // announce a tray that never started (upstream #3026).
          try {
            await new Promise((resolve, reject) => {
              bgProcess.once("error", reject);
              bgProcess.once("spawn", resolve);
            });
          } catch (error) {
            console.error(`Could not start the background tray: ${error.message}. The server is stopped; start ${DISPLAY_NAME} again.`);
            process.exit(1);
            return;
          }
          bgProcess.unref();

          console.log(`🔔 ${DISPLAY_NAME} is now running in background (PID: ${bgProcess.pid})`);
          console.log(`   Server: http://${displayHost}:${port}`);
          console.log(`\n💡 You can close this terminal.\n`);

          process.exit(0);
        } else if (choice === "exit") {
          isShuttingDown = true;
          console.log("\nExiting...");
          exitAfterCleanup(0);
        }
      }
    } catch (err) {
      console.error("Error:", err.message);
      isShuttingDown = true;
      exitAfterCleanup(1, 0);
    }
  });

  function attachServerEvents() {
    server.on("error", (err) => {
      console.error("Failed to start server:", err.message);
      if (recoveryInProgress) return;
      if (!isShuttingDown) tryRestart();
      else if (cleanup()) process.exit(1);
    });

    server.on("close", (code) => {
      if (recoveryInProgress) return;
      if (isIntentionalWorkerHandoff(
        code,
        INTENTIONAL_HANDOFF_EXIT_CODE,
        hasStaleMitmOwnership(),
      )) {
        isShuttingDown = true;
        process.exit(0);
        return;
      }
      if (isShuttingDown) {
        process.exit(code || 0);
        return;
      }
      if (code === INTENTIONAL_HANDOFF_EXIT_CODE) {
        console.error("Intentional worker handoff was rejected because MITM ownership state remains.");
      }
      // A clean Next.js exit is still unexpected at the CLI layer. Restart so
      // the manager can re-adopt or explicitly clean any active MITM state.
      tryRestart(code || 1);
    });
  }

  function tryRestart(code) {
    const aliveMs = Date.now() - serverStartTime;
    // Reset counter if last run was stable
    if (aliveMs >= RESTART_RESET_MS) restartCount = 0;

    if (restartCount >= MAX_RESTARTS) {
      console.error(`\n⚠️  Server crashed ${MAX_RESTARTS} times. Starting one recovery worker to clean MITM system state...`);
      recoveryInProgress = true;
      void recoverAfterRestartExhaustion();
      return;
    }

    restartCount++;
    const delay = Math.min(1000 * restartCount, 10000);
    console.error(`\n⚠️  Server exited (code=${code ?? "unknown"}). Restarting in ${delay / 1000}s... (${restartCount}/${MAX_RESTARTS})`);
    if (crashLog.length) {
      console.error("\n--- Server crash log ---");
      crashLog.forEach(l => console.error(l));
      console.error("--- End crash log ---\n");
    }

    setTimeout(() => {
      server = spawnServer();
      attachServerEvents();
    }, delay);
  }

  async function recoverAfterRestartExhaustion() {
    try {
      const nonce = crypto.randomBytes(24).toString("hex");
      server = spawnServer({ DURINDOOR_WORKER_NONCE: nonce });
      attachServerEvents();
      await waitForWorkerIdentity(server, nonce);
      const cleanupOptions = { preserveDesiredState: false };
      if (host !== "127.0.0.1") cleanupOptions.host = host;
      if (!stopMitmViaManagerSync(port, cleanupOptions)) {
        throw new Error("MITM manager cleanup could not be confirmed on the recovery worker");
      }
      console.error("MITM system state was cleaned and disabled; exiting instead of continuing the crash loop.");
      isShuttingDown = true;
      if (!cleanup()) {
        isShuttingDown = false;
        throw new Error("Recovery worker shutdown cleanup could not be confirmed");
      }
      process.exit(1);
    } catch (error) {
      // Keep a live recovery worker when possible; it retains ownership and
      // gives the operator a safe surface from which to retry cleanup.
      console.error(`Recovery cleanup failed: ${error.message}`);
      if (server?.exitCode != null || server?.signalCode != null) {
        recoveryInProgress = false;
      }
      isShuttingDown = false;
    }
  }

  attachServerEvents();
}

function main(argv = process.argv.slice(2)) {
  // Resolve once before any worker changes cwd. Every CLI helper and the Next
  // worker inherit the same absolute path, so database, PID, CA, and auth-token
  // state cannot split across process working directories.
  process.env.DATA_DIR = getAppDataDir();

  validateArgs(argv);

  // Administration never enters launcher startup, updates, or runtime repair.
  if (argv[0] === "admin") {
    require("./src/cli/admin").runAdmin(argv.slice(1)).then((code) => {
      process.exitCode = code;
    }).catch(() => {
      console.error(JSON.stringify({ error: "Administration request failed" }));
      process.exitCode = 1;
    });
    return;
  }

  if (hasFlag(argv, "--help", "-h")) {
    console.log(`
Usage: ${APP_NAME} [options]
       ${APP_NAME} admin combos get <id> [--port <port>]

Options:
  -p, --port <port>   Port to run the server (default: ${DEFAULT_PORT})
  -H, --host <host>   Host to bind (default: ${DEFAULT_HOST})
  -n, --no-browser    Don't open browser automatically
  -l, --log           Show server logs (default: hidden)
  -t, --tray          Run in system tray mode (background)
  --headless          Run without browser, tray or menu (overrides --tray)
  --foreground        Inherit output, no UI or serving restart; rejects --tray
  --skip-update       Skip auto-update check
  -h, --help          Show this help message
  -v, --version       Show version
`);
    process.exit(0);
  }

  if (hasFlag(argv, "--version", "-v")) {
    console.log(pkg.version);
    process.exit(0);
  }

  ({ port, host, noBrowser, skipUpdate, showLog, trayMode, headless, foreground } = parseArgsOrExit(argv));

  ({ ensureSqliteRuntime, buildEnvWithRuntime } = require("./hooks/sqliteRuntime"));
  const nodeFlags = require("./hooks/nodeFlags");
  // Older runtimes or platforms may not expose a usable process constraint.
  let constrainedMemory;
  try { constrainedMemory = process.constrainedMemory?.(); } catch {}
  buildNodeArgs = (entry, env) => nodeFlags.buildNodeArgs(entry, env, os.totalmem(), constrainedMemory);
  ({ killByPidFile } = require("./hooks/killByPidFile"));

  // Verify SQLite runtime deps. Missing sql.js may be repaired because it is the
  // required fallback; optional better-sqlite3 is installed in the background after
  // the server is ready, so ordinary startup never blocks on npm/node-gyp.
  try { ensureSqliteRuntime({ silent: true }); } catch {}

  if (trayMode) process.env.TRAY_MODE = "1";
  if (headless) delete process.env.TRAY_MODE;

  if (!fs.existsSync(customServerPath)) {
    console.error("Error: owner-aware custom-server.js is missing. Reinstall DurinDoor.");
    process.exit(1);
  }
  ({ INTENTIONAL_HANDOFF_EXIT_CODE } = require(
    path.join(standaloneDir, "src", "shared", "constants", "processExitCodes.js"),
  ));

  if (!fs.existsSync(serverPath)) {
    console.error("Error: Standalone build not found.");
    console.error("Please run 'npm run build:cli' first.");
    process.exit(1);
  }

  // Kick off the update check in parallel with cleanup/port-release (not on the
  // critical path for server start). MITM/stale-redirect recovery stays sequential
  // BEFORE killAllAppProcesses: safety-critical system redirect cleanup.
  const updatePromise = foreground ? Promise.resolve(null) : checkForUpdate();
  (async () => {
    if (foreground) {
      // Foreground never frees an unverified port occupant or starts a serving
      // replacement while redirect ownership is awaiting recovery.
      if (hasStaleMitmOwnership() && !stopMitmViaManagerSync(port, { host })) {
        startServer(null, null, { foregroundMode: true, recoveryOnly: true });
        return;
      }
      if (!await canBindLauncherPort(port, host)) throw new Error("Foreground port is occupied; refusing to replace its worker");
      startServer(null, null, { foregroundMode: true });
      return;
    }
    await recoverStaleMitmOwnershipBeforeStartup();
    const portWasAvailable = await canBindLauncherPort(port, host);
    await killAllAppProcesses(port, !portWasAvailable);
    if (!portWasAvailable) await killProcessOnPort(port);
    startServer(updatePromise, () => require("./hooks/sqliteRuntime").installBetterSqliteInBackground().catch(() => {}));
  })().catch((error) => {
    console.error(`Startup cleanup failed: ${error.message}`);
    process.exitCode = 1;
  });
}

module.exports = { main, parseArgs, hasFlag, compareVersions, killProcessOnPort };

if (require.main === module) main();
