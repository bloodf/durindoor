"use strict";

/**
 * Host environment probes and the browser launch used by the CLI launcher.
 *
 * The module requires nothing and owns no state. Every effect goes through a
 * port passed by the caller, and each port is read when a routine runs, so a
 * later change to `process.env` or `process.platform` is still observed.
 *
 * @param {object} ports
 * @param {Pick<typeof import("os"), "networkInterfaces">} ports.os
 * @param {Pick<typeof import("fs"), "existsSync" | "readFileSync">} ports.fs
 * @param {Pick<NodeJS.Process, "env" | "platform">} ports.process
 * @param {typeof import("child_process").exec} ports.exec Runs a shell command line.
 * @param {Pick<Console, "log">} ports.console
 * @returns {{
 *   getLanIp: () => string | null | undefined,
 *   isRestrictedEnvironment: () => "GitHub Codespaces" | "Docker" | null,
 *   openBrowser: (url: string) => void,
 * }} Receiver-free functions, safe to destructure.
 */
function createLauncherEnvironment({ os, fs, process, exec, console }) {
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

  // Detect if running in restricted environment (Codespaces, Docker).
  // Filesystem errors are not caught here; they reach the caller.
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

  // Open browser. `url` is interpolated into a shell command line, so callers
  // must pass a URL they built themselves, never untrusted input.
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

  return { getLanIp, isRestrictedEnvironment, openBrowser };
}

module.exports = { createLauncherEnvironment };
