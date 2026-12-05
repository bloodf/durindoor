/**
 * MITM process control, extracted from manager.
 * Bare-Node CommonJS boundary: require/module.exports, no ESM loader or bundler.
 *
 * createMitmProcessControl(deps) takes every effect explicitly and loads no
 * OS/process API itself. Each dependency is read from `deps` at call time, so
 * getters and replaced properties stay live across manager mocks and reloads.
 *
 * Required ports:
 * - isWindows(): boolean. Manager passes `() => IS_WIN` (its load-time flag).
 * - execFile(command, args, options, callback): child_process.execFile shape.
 * - execFileSync(command, args, options): child_process.execFileSync shape.
 * - processKill(pid, signal): process.kill shape. Manager passes
 *   `(pid, signal) => process.kill(pid, signal)` so a replaced process.kill is used.
 * - getProcessStartIdentity(pid): string | null, from ./processIdentity.
 * - resolveWindowsSystemBinary(name), resolveTrustedUnixBinary(name, options),
 *   buildMinimalWindowsEnv(): from ./trustedBinaries.
 * - FIXED_UNIX_PATH: string from ./trustedBinaries.
 * Timers and Date use the global APIs, as the manager bodies did.
 *
 * Returns { getProcessUsingPort443, isProcessAlive, execFileCommand,
 * waitForProcessExit, killProcess } with the manager's legacy signatures. The
 * factory holds no mutable state; manager keeps all server/PID state.
 *
 * killProcess keeps the manager contract: an expected start identity is checked
 * before every signal, a changed identity throws MITM_PROCESS_IDENTITY_CHANGED,
 * EPERM/EACCES on the parent refuses elevation, and `sudoPassword` is accepted
 * for signature compatibility but never used or forwarded.
 */
"use strict";

function createMitmProcessControl(deps) {
  const unixEnv = () => ({ PATH: deps.FIXED_UNIX_PATH, LANG: "C", LC_ALL: "C" });

  function getProcessUsingPort443() {
    try {
      if (deps.isWindows()) {
        const powershell = deps.resolveWindowsSystemBinary("powershell.exe");
        const pidStr = deps.execFileSync(powershell, ["-NoProfile", "-NonInteractive", "-Command",
        "$c = Get-NetTCPConnection -LocalPort 443 -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1; if ($c) { $c.OwningProcess } else { 0 }"], {
          encoding: "utf8", windowsHide: true, timeout: 5000, env: deps.buildMinimalWindowsEnv()
        }).trim();
        const pid = parseInt(pidStr, 10);
        if (pid && pid > 4) {
          const tasklistResult = deps.execFileSync(deps.resolveWindowsSystemBinary("tasklist.exe"),
          ["/FI", `PID eq ${pid}`, "/FO", "CSV", "/NH"],
          { encoding: "utf8", windowsHide: true, timeout: 5000, env: deps.buildMinimalWindowsEnv() });
          const processMatch = tasklistResult.match(/"([^"]+)"/);
          if (processMatch) return processMatch[1].replace(".exe", "");
        }
      } else {
        const result = deps.execFileSync(deps.resolveTrustedUnixBinary("lsof"), ["-nP", "-iTCP:443", "-sTCP:LISTEN"], {
          encoding: "utf8", windowsHide: true, timeout: 5000,
          env: unixEnv()
        });
        const lines = result.trim().split("\n");
        if (lines.length > 1) return lines[1].split(/\s+/)[0];
      }
    } catch {
      return null;
    }
    return null;
  }

  function isProcessAlive(pid) {
    try {
      deps.processKill(pid, 0);
      return true;
    } catch (err) {
      // POSIX reports EPERM for a live process owned by another effective UID;
      // Windows can surface EACCES. Both mean "alive but not signalable", not
      // stale metadata.
      return err.code === "EPERM" || err.code === "EACCES";
    }
  }

  function execFileCommand(command, args, { timeout = 5000, env } = {}) {
    return new Promise((resolve, reject) => {
      deps.execFile(command, args, { windowsHide: true, timeout, encoding: "utf8", env }, (error, stdout, stderr) => {
        if (error) {
          error.stderr = stderr;
          reject(error);
        } else {
          resolve(stdout);
        }
      });
    });
  }

  async function waitForProcessExit(pid, timeoutMs = 1500) {
    const deadline = Date.now() + timeoutMs;
    while (isProcessAlive(pid) && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    return !isProcessAlive(pid);
  }

  // sudoPassword is kept for the legacy signature only; elevation is refused.
  async function killProcess(pid, force = false, sudoPassword = null, expectedStartIdentity = null) {
    const assertIdentity = () => {
      if (expectedStartIdentity && deps.getProcessStartIdentity(pid) !== expectedStartIdentity) {
        const error = new Error(`MITM process ${pid} identity changed before termination`);
        error.code = "MITM_PROCESS_IDENTITY_CHANGED";
        throw error;
      }
    };
    try {
      assertIdentity();
      if (deps.isWindows()) {
        const args = ["/PID", String(pid), "/T"];
        if (force) args.push("/F");
        await execFileCommand(deps.resolveWindowsSystemBinary("taskkill.exe"), args, {
          timeout: 5000,
          env: deps.buildMinimalWindowsEnv()
        });
      } else {
        const sig = force ? "SIGKILL" : "SIGTERM";
        const pkill = deps.resolveTrustedUnixBinary("pkill", {
          candidates: ["/usr/bin/pkill", "/bin/pkill"],
          required: false
        });
        if (pkill) {
          try {
            assertIdentity();
            await execFileCommand(pkill, [`-${sig}`, "-P", String(pid)], {
              timeout: 3000,
              env: unixEnv()
            });
          } catch (error) {
            if (error.code === "MITM_PROCESS_IDENTITY_CHANGED") throw error;
            // No child process matched; continue with the authenticated parent.
          }
        }
        assertIdentity();
        try {deps.processKill(pid, sig);}
        catch (error) {
          if (error.code === "EPERM" || error.code === "EACCES") {
            throw new Error(`Refusing to elevate termination for unprivileged MITM process ${pid}`);
          }
          if (error.code !== "ESRCH") throw error;
        }
      }
    } catch (error) {
      // A process can exit between the liveness probe and the kill command.
      if (isProcessAlive(pid)) throw error;
    }

    if (force && !(await waitForProcessExit(pid))) {
      throw new Error(`MITM process ${pid} remained alive after forced termination`);
    }
  }

  return { getProcessUsingPort443, isProcessAlive, execFileCommand, waitForProcessExit, killProcess };
}

module.exports = { createMitmProcessControl };
