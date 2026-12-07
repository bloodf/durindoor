// The production launcher (cli/cli.js) wires four launcher modules:
// cli/src/cli/launcherArgs.js, launcherSpinner.js, launcherEnvironment.js and
// launcherUpdateCheck.js. This test evaluates the real cli.js in a VM sandbox and
// hands it the real modules, loaded by the host's own require. Every effect the
// launcher can reach (process, console, timers, os, fs, exec, https) is a
// synthetic sandbox value, so a port the wiring forgot to bind would fall through
// to the host realm and fail these assertions. Nothing here spawns, signals,
// opens a browser, reads the network or touches a real data directory.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { EventEmitter } from "node:events";
import { createRequire } from "node:module";
import { describe, expect, it, vi } from "vitest";

const require = createRequire(import.meta.url);
const cliPath = new URL("../../cli/cli.js", import.meta.url);
const source = fs.readFileSync(cliPath, "utf8");
const LAUNCHER_MODULES = ["launcherArgs", "launcherSpinner", "launcherEnvironment", "launcherUpdateCheck"];

class Exit {
  constructor(code) { this.code = code; }
}

function boot({ env = {}, platform = "linux", isTTY = false, stdoutTTY = true, interfaces = () => ({}), execError = null } = {}) {
  const writes = [];
  const timers = [];
  const intervals = [];
  const requests = [];
  const output = { log: vi.fn(), error: vi.fn(), warn: vi.fn() };
  const proc = new EventEmitter();
  Object.assign(proc, {
    platform, env, execPath: "/mock/node", pid: 4242, argv: ["node", "cli.js"],
    stdin: { isTTY }, stdout: { isTTY: stdoutTTY, write: (chunk) => writes.push(chunk) },
    exit: vi.fn((code) => { throw new Exit(code); }),
  });
  const exec = vi.fn((command, options, callback) => callback(execError));
  const forbidden = vi.fn(() => { throw new Error("effect forbidden in wiring test"); });
  const https = {
    get: vi.fn(function get(url, options, onResponse) {
      const req = new EventEmitter();
      req.destroy = vi.fn();
      requests.push({ req, url, options, onResponse, receiver: this });
      return req;
    }),
  };
  const files = { existsSync: vi.fn(() => false), readFileSync: forbidden };
  const loaded = [];
  const modules = {
    child_process: { spawn: forbidden, exec, execSync: forbidden },
    path, fs: files, https, http: { request: forbidden }, crypto: {},
    os: { networkInterfaces: interfaces, totalmem: () => 1 },
    "./src/cli/mitmManagerStop": { stopMitmViaManagerSync: forbidden },
    "./src/cli/appDataDir": { getAppDataDir: () => "/mock/private/data", getGlobalMitmStateDir: () => "/mock/private/global" },
    "./src/cli/waitServerReady": { waitServerReady: forbidden },
    "./src/cli/host": { getProbeHost: () => "127.0.0.1", getDisplayHost: () => "localhost" },
    "./src/cli/utils/launcherProcess": { canBindLauncherPort: forbidden },
    // Real pure helpers; their only effect port (exec) is injected by the launcher.
    "./src/cli/portListener": require("../../cli/src/cli/portListener.js"),
    "./src/lib/processScan": { collectAppPids: forbidden, killAppPids: forbidden, ownProcessChain: forbidden, portOccupantToKill: forbidden },
    "../src/lib/startup/listenConfig.cjs": require("../../src/lib/startup/listenConfig.cjs"),
    "./package.json": { name: "durindoor", version: "4.11.0" },
    "./src/cli/workerExit": { isIntentionalWorkerHandoff: () => false },
    "./hooks/sqliteRuntime": { ensureSqliteRuntime: vi.fn(), buildEnvWithRuntime: (value) => value },
    "./hooks/nodeFlags": { buildNodeArgs: (entry) => [entry] },
    "./hooks/killByPidFile": { killByPidFile: forbidden },
  };
  for (const name of LAUNCHER_MODULES) {
    modules[`./src/cli/${name}`] = require(`../../cli/src/cli/${name}.js`);
  }
  const context = {
    console: output, process: proc, Buffer, URL, Promise,
    setTimeout: vi.fn((fn, ms) => { const timer = { fn, ms }; timers.push(timer); return timer; }),
    clearTimeout: vi.fn((timer) => { if (timer) timer.cleared = true; }),
    setInterval: vi.fn((fn, ms) => { const handle = { fn, ms }; intervals.push(handle); return handle; }),
    clearInterval: vi.fn((handle) => { handle.cleared = true; }),
    __dirname: "/mock/durindoor/cli", __filename: "/mock/durindoor/cli/cli.js",
    module: { exports: {} },
    require: (name) => {
      if (!(name in modules)) throw new Error(`Unmocked require ${name}`);
      loaded.push(name);
      return modules[name];
    },
  };
  context.exports = context.module.exports;
  const body = source.replace(/^#![^\n]*\n/, "");
  const internals = vm.runInNewContext(`(function () { ${body};
    return {
      checkForUpdate, getLanIp, openBrowser, createSpinner,
      setSkipUpdate: (value) => { skipUpdate = value; },
      mode: () => ({ port, host, noBrowser, skipUpdate, showLog, trayMode, headless, foreground }),
    };
  })()`, context);
  return { context, internals, exports: context.module.exports, output, proc, writes, timers, intervals, requests, https, exec, files, loaded };
}

function respond(request, body) {
  const res = new EventEmitter();
  request.onResponse(res);
  res.emit("data", body);
  res.emit("end");
}

describe("launcher module wiring", () => {
  it("requires all four launcher modules at load and keeps the public API without running main", () => {
    const run = boot();
    for (const name of LAUNCHER_MODULES) expect(run.loaded).toContain(`./src/cli/${name}`);
    expect(Object.keys(run.exports).sort()).toEqual(["compareVersions", "hasFlag", "killProcessOnPort", "main", "parseArgs"]);
    expect(run.proc.exit).not.toHaveBeenCalled();
    expect(run.https.get).not.toHaveBeenCalled();
    expect(run.exec).not.toHaveBeenCalled();
  });

  it("exports argument routines that behave as the launcher contract", () => {
    const { exports } = boot();
    expect(exports.compareVersions("4.12.0", "4.11.9")).toBe(1);
    expect(exports.compareVersions("4.11.0", "4.11.0")).toBe(0);
    expect(exports.hasFlag(["--host", "--help"], "--help", "-h")).toBe(false);
    expect(exports.hasFlag(["-n", "-h"], "--help", "-h")).toBe(true);
    expect(exports.parseArgs(["--port", "23456", "--host", "192.0.2.1"], { env: {}, isTTY: true }))
      .toMatchObject({ port: 23456, host: "192.0.2.1", trayMode: false, headless: false });
  });

  it("parseArgs defaults read the launcher's own process env and stdin TTY", () => {
    const { exports } = boot({ env: { PORT: "24680" }, isTTY: false });
    // Detached auto-relaunch: no TTY plus --skip-update falls back to tray.
    expect(exports.parseArgs(["--skip-update"])).toMatchObject({ port: 24680, trayMode: true, skipUpdate: true });
    expect(exports.parseArgs(["--skip-update", "--headless"])).toMatchObject({ trayMode: false, noBrowser: true });
  });

  it("parseArgs propagates the foreground/tray conflict", () => {
    const { exports } = boot();
    expect(() => exports.parseArgs(["--foreground", "--tray"], { env: {}, isTTY: true })).toThrow("--foreground cannot be combined with --tray");
  });
});

describe("main() through the wired argument module", () => {
  it.each([[["--port"]], [["--port", "70000"]], [["-H", "--headless"]]])("rejects %j with exit 2 via the launcher console", (argv) => {
    const run = boot();
    expect(() => run.exports.main(argv)).toThrow(Exit);
    expect(run.proc.exit).toHaveBeenCalledWith(2);
    expect(run.output.error).toHaveBeenCalledOnce();
    expect(run.output.error.mock.calls[0][0]).toMatch(/^Error: (-H|--port) /);
    expect(run.context.process.env.DATA_DIR).toBe("/mock/private/data");
  });

  it("serves --help and --version from hasFlag without starting the launcher", () => {
    const help = boot();
    expect(() => help.exports.main(["-n", "--help"])).toThrow(Exit);
    expect(help.proc.exit).toHaveBeenCalledWith(0);
    expect(help.output.log.mock.calls[0][0]).toContain("Usage: durindoor [options]");

    const version = boot();
    expect(() => version.exports.main(["--host", "127.0.0.1", "-v"])).toThrow(Exit);
    expect(version.output.log).toHaveBeenCalledWith("4.11.0");
    expect(version.files.existsSync).toHaveBeenCalledTimes(1); // listenConfig probe at load only
  });

  it("turns a parse conflict into exit 2 before any runtime preparation", () => {
    const run = boot({ isTTY: true });
    expect(() => run.exports.main(["--tray", "--foreground"])).toThrow(Exit);
    expect(run.output.error).toHaveBeenCalledWith("Error: --foreground cannot be combined with --tray");
    expect(run.proc.exit).toHaveBeenCalledWith(2);
    expect(run.loaded).not.toContain("./hooks/sqliteRuntime");
  });

  it("assigns launcher options from the sandbox and stops at the missing server bundle", () => {
    const run = boot({ isTTY: false });
    expect(() => run.exports.main(["--skip-update", "-p", "23001"])).toThrow(Exit);
    expect(run.proc.exit).toHaveBeenCalledWith(1);
    expect(run.output.error).toHaveBeenCalledWith(expect.stringContaining("custom-server.js is missing"));
    expect(run.internals.mode()).toMatchObject({ port: 23001, host: require("../../src/lib/startup/listenConfig.cjs").DEFAULT_CLI_HOST, skipUpdate: true, trayMode: true, headless: false });
    expect(run.context.process.env.TRAY_MODE).toBe("1");
    expect(run.https.get).not.toHaveBeenCalled();
  });
});

describe("update check through the wired checker", () => {
  it("skips the registry while --skip-update is set, read live", async () => {
    const run = boot();
    run.internals.setSkipUpdate(true);
    await expect(run.internals.checkForUpdate()).resolves.toBeNull();
    expect(run.https.get).not.toHaveBeenCalled();
    expect(run.writes).toEqual([]);
  });

  it("reports a newer registry version with the sandbox https, timers and TTY spinner", async () => {
    const run = boot();
    run.internals.setSkipUpdate(false);
    const pending = run.internals.checkForUpdate();
    expect(run.https.get).toHaveBeenCalledOnce();
    const [request] = run.requests;
    expect(request.url).toBe("https://registry.npmjs.org/durindoor/latest");
    expect(request.options).toEqual({ timeout: 3000 });
    expect(request.receiver).toBe(run.https);
    expect(run.writes[0]).toBe("\r⠋ Checking for updates...");
    expect(run.intervals).toHaveLength(1);
    expect(run.intervals[0].ms).toBe(80);
    run.intervals[0].fn();
    expect(run.writes[1]).toMatch(/^\r. Checking for updates\.\.\.$/);
    const safety = run.timers.find((timer) => timer.ms === 8000);
    expect(safety).toBeDefined();

    respond(request, JSON.stringify({ version: "4.12.0" }));
    await expect(pending).resolves.toBe("4.12.0");
    expect(safety.cleared).toBe(true);
    expect(run.intervals[0].cleared).toBe(true);
    expect(run.writes.at(-1)).toBe("\r\x1b[K");
  });

  it.each([
    ["an equal version", (request) => respond(request, JSON.stringify({ version: "4.11.0" }))],
    ["an unreadable body", (request) => respond(request, "<html>")],
    ["a request error", (request) => request.req.emit("error", new Error("offline"))],
  ])("resolves null and cleans up on %s", async (_label, settle) => {
    const run = boot();
    run.internals.setSkipUpdate(false);
    const pending = run.internals.checkForUpdate();
    settle(run.requests[0]);
    await expect(pending).resolves.toBeNull();
    expect(run.context.clearTimeout).toHaveBeenCalledOnce();
    expect(run.intervals[0].cleared).toBe(true);
    expect(run.writes.at(-1)).toBe("\r\x1b[K");
  });

  it("destroys the request on socket timeout", async () => {
    const run = boot();
    run.internals.setSkipUpdate(false);
    const pending = run.internals.checkForUpdate();
    run.requests[0].req.emit("timeout");
    await expect(pending).resolves.toBeNull();
    expect(run.requests[0].req.destroy).toHaveBeenCalledOnce();
  });

  it("settles once on the 8s safety timer and ignores a late response", async () => {
    const run = boot({ stdoutTTY: false });
    run.internals.setSkipUpdate(false);
    const pending = run.internals.checkForUpdate();
    expect(run.intervals).toHaveLength(0);
    run.timers.find((timer) => timer.ms === 8000).fn();
    await expect(pending).resolves.toBeNull();
    respond(run.requests[0], JSON.stringify({ version: "9.0.0" }));
    expect(run.context.clearTimeout).not.toHaveBeenCalled();
    expect(run.writes).toEqual([]);
  });

  it("rejects when the request cannot be created, which startServer treats as no update", async () => {
    const run = boot();
    run.https.get.mockImplementationOnce(() => { throw new Error("bad agent"); });
    run.internals.setSkipUpdate(false);
    await expect(run.internals.checkForUpdate()).rejects.toThrow("bad agent");
    expect(source).toContain("Promise.resolve(updatePromise).catch(() => null)");
  });
});

describe("host environment through the wired module", () => {
  it("reads LAN addresses from the launcher's os port", () => {
    const run = boot({ interfaces: () => ({ lo: [{ family: "IPv4", internal: true, address: "127.0.0.1" }], en0: [{ family: "IPv4", internal: false, address: "10.1.2.3" }] }) });
    expect(run.internals.getLanIp()).toBe("10.1.2.3");
    const failing = boot({ interfaces: () => { throw new Error("uv_interface_addresses"); } });
    expect(failing.internals.getLanIp()).toBeUndefined();
  });

  it("opens the browser with the launcher's exec and the platform read at call time", () => {
    const run = boot({ platform: "darwin" });
    run.internals.openBrowser("http://localhost:20128/dashboard");
    expect(run.exec).toHaveBeenLastCalledWith('open "http://localhost:20128/dashboard"', { windowsHide: true }, expect.any(Function));
    run.proc.platform = "win32";
    run.internals.openBrowser("http://localhost:20128/dashboard");
    expect(run.exec).toHaveBeenLastCalledWith('start "" "http://localhost:20128/dashboard"', { windowsHide: true }, expect.any(Function));
    expect(run.output.log).not.toHaveBeenCalled();
  });

  it("prints the manual-open hint on the launcher console when exec fails", () => {
    const run = boot({ execError: new Error("no opener") });
    run.internals.openBrowser("http://localhost:20128/dashboard");
    expect(run.exec.mock.calls[0][0]).toBe('xdg-open "http://localhost:20128/dashboard"');
    expect(run.output.log).toHaveBeenCalledWith("Open browser manually: http://localhost:20128/dashboard");
  });
});

describe("removed copies", () => {
  it("leaves no superseded launcher bodies in cli.js", () => {
    for (const body of ["function validateArgs(", "function hasFlag(", "function compareVersions(", "function getLanIp(",
      "function isRestrictedEnvironment(", "function openBrowser(", "function checkForUpdate(", "const frames = ["]) {
      expect(source).not.toContain(body);
    }
  });
});
