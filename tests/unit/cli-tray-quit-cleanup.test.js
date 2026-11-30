import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { EventEmitter } from "node:events";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { describe, expect, it, vi } from "vitest";

const require = createRequire(import.meta.url);
const cliSource = fs.readFileSync(new URL("../../cli/cli.js", import.meta.url), "utf8");
const traySource = fs.readFileSync(new URL("../../cli/src/cli/tray/tray.js", import.meta.url), "utf8");
const trayDir = path.dirname(fileURLToPath(new URL("../../cli/src/cli/tray/tray.js", import.meta.url)));

// MENU_INDEX.QUIT in cli/src/cli/tray/tray.js — the tray quit menu entry.
const QUIT_ITEM = 3;

/**
 * Load the real tray module with a mocked systray, process and timers.
 * No tray binary, child process, signal or file system access is involved.
 */
function loadTray() {
  const timers = [];
  const log = { log: vi.fn(), error: vi.fn() };

  const fakeProcess = new EventEmitter();
  fakeProcess.platform = "darwin";
  fakeProcess.env = {};
  fakeProcess.exit = vi.fn();
  fakeProcess.kill = vi.fn();

  class FakeSysTray {
    constructor(options) {
      this.options = options;
      this.killed = [];
      this.click = null;
    }
    onClick(handler) { this.click = handler; }
    ready() { return Promise.resolve(); }
    kill(graceful) { this.killed.push(graceful); }
    sendAction() {}
  }

  const context = {
    module: { exports: {} },
    exports: {},
    __dirname: trayDir,
    console: log,
    process: fakeProcess,
    Buffer,
    setTimeout: (fn, delay) => {
      const timer = { fn, delay, unref: () => {} };
      timers.push(timer);
      return timer;
    },
    clearTimeout: (timer) => { if (timer) timer.cleared = true; },
    setInterval: () => ({ unref: () => {} }),
    clearInterval: () => {},
    require: (name) => {
      if (name === "fs") return { existsSync: () => false, readFileSync: () => Buffer.from("") };
      if (name === "path") return path;
      if (name === "child_process") return { exec: vi.fn() };
      if (name.endsWith("typeChecks.cjs")) return { isFunction: (value) => typeof value === "function" };
      if (name === "systray2") return { default: FakeSysTray };
      if (name.endsWith("sqliteRuntime")) return { getRuntimeNodeModules: () => null };
      if (name === "./autostart") return { isAutoStartEnabled: () => false };
      return {};
    },
  };

  vm.runInNewContext(traySource, context);

  return {
    initTray: context.module.exports.initTray,
    timers,
    log,
    fakeProcess,
    FakeSysTray,
  };
}

/**
 * Start the real launcher in tray mode with a mocked worker, MITM manager,
 * tray, process and timers. The app bundle is never booted.
 */
function startLauncher({ cleanupOk = true } = {}) {
  const timers = [];
  const children = [];
  const log = { log: vi.fn(), error: vi.fn() };

  const fakeProcess = new EventEmitter();
  fakeProcess.env = {};
  fakeProcess.exit = vi.fn();
  fakeProcess.kill = vi.fn();

  const spawn = vi.fn(() => {
    const child = new EventEmitter();
    child.stderr = new EventEmitter();
    child.pid = 4100 + children.length;
    child.exitCode = null;
    child.signalCode = null;
    children.push(child);
    return child;
  });

  const stopMitm = vi.fn(() => cleanupOk);
  const killTray = vi.fn();
  const initTray = vi.fn();
  const ensureTrayRuntime = vi.fn(() => Promise.resolve());

  const context = {
    headless: false, trayMode: true, showLog: false,
    host: "127.0.0.1", DEFAULT_HOST: "0.0.0.0", port: 20128,
    DISPLAY_NAME: "DurinDoor", pkg: { version: "4.11.0" },
    getDisplayHost: () => "127.0.0.1",
    console: log,
    process: fakeProcess,
    spawn,
    RUNTIME: "/node", serverPath: "/app/custom-server.js", standaloneDir: "/app",
    buildNodeArgs: () => ["/app/custom-server.js"], buildEnvWithRuntime: (env) => env,
    Date: { now: () => 100 },
    setTimeout: (fn, delay) => {
      const timer = { fn, delay };
      timers.push(timer);
      return timer;
    },
    clearTimeout: () => {}, setInterval: () => ({}), clearInterval: () => {},
    crypto: { randomBytes: () => Buffer.alloc(24, 1) },
    isIntentionalWorkerHandoff: require("../../cli/src/cli/workerExit.js").isIntentionalWorkerHandoff,
    INTENTIONAL_HANDOFF_EXIT_CODE: 75,
    hasStaleMitmOwnership: () => false,
    waitForWorkerIdentity: vi.fn(() => Promise.resolve()),
    stopMitmViaManagerSync: stopMitm,
    path,
    Buffer,
    getAppDataDir: () => "/private/data",
    killByPidFile: vi.fn(), killTunnelByPidFile: vi.fn(), sleepSync: vi.fn(),
    waitServerReady: vi.fn(() => Promise.resolve(true)),
    showInterfaceMenu: vi.fn(), openBrowser: vi.fn(),
    require: (name) => {
      if (name === "./hooks/trayRuntime") return { ensureTrayRuntime };
      if (name === "./src/cli/tray/tray") return { initTray, killTray };
      throw new Error(`unexpected module ${name}`);
    },
  };

  const source = cliSource.slice(
    cliSource.indexOf("const MAX_RESTARTS ="),
    cliSource.indexOf("function main("),
  );
  vm.runInNewContext(`${source};startServer(null, () => {})`, context);

  return { timers, children, log, fakeProcess, stopMitm, killTray, initTray };
}

/** The real quit callback the launcher hands to the tray. */
async function launcherQuitCallback(launcher) {
  await new Promise((resolve) => setImmediate(resolve));
  expect(launcher.initTray).toHaveBeenCalledTimes(1);
  return launcher.initTray.mock.calls[0][0].onQuit;
}

/** Click the tray quit entry and report what the tray did about it. */
function clickTrayQuit(tray, onQuit) {
  const instance = tray.initTray({ port: 20128, onQuit, onError: vi.fn() });
  expect(instance).not.toBeNull();
  instance.click({ seq_id: QUIT_ITEM });
  return instance;
}

describe("tray quit honours a refused launcher cleanup", () => {
  it("keeps the launcher and the tray alive when cleanup is refused", () => {
    const tray = loadTray();
    const onQuit = vi.fn(() => false);

    const instance = clickTrayQuit(tray, onQuit);

    expect(onQuit).toHaveBeenCalledTimes(1);
    // The tray binary is not killed and the launcher does not exit.
    expect(instance.killed).toEqual([]);
    expect(tray.fakeProcess.kill).not.toHaveBeenCalled();
    expect(tray.fakeProcess.exit).not.toHaveBeenCalled();
    expect(tray.timers.filter(({ delay }) => delay === 500)).toEqual([]);
    expect(tray.log.error).toHaveBeenCalled();
  });

  it("quits when the launcher confirms the cleanup", () => {
    const tray = loadTray();
    const onQuit = vi.fn(() => true);

    const instance = clickTrayQuit(tray, onQuit);

    expect(instance.killed).toEqual([true, false]);
    const exit = tray.timers.filter(({ delay }) => delay === 500);
    expect(exit).toHaveLength(1);
    exit[0].fn();
    expect(tray.fakeProcess.exit).toHaveBeenCalledWith(0);
  });

  it("keeps the legacy quit when the launcher callback reports nothing", () => {
    const tray = loadTray();

    const instance = clickTrayQuit(tray, vi.fn());

    expect(instance.killed).toEqual([true, false]);
    const exit = tray.timers.filter(({ delay }) => delay === 500);
    expect(exit).toHaveLength(1);
    exit[0].fn();
    expect(tray.fakeProcess.exit).toHaveBeenCalledWith(0);
  });

  it("keeps the legacy quit when no quit callback is provided", () => {
    const tray = loadTray();

    const instance = clickTrayQuit(tray, undefined);

    expect(instance.killed).toEqual([true, false]);
    const exit = tray.timers.filter(({ delay }) => delay === 500);
    expect(exit).toHaveLength(1);
    exit[0].fn();
    expect(tray.fakeProcess.exit).toHaveBeenCalledWith(0);
  });
});

describe("launcher quit callback reports the cleanup result", () => {
  it("returns false and keeps the worker alive when cleanup is refused", async () => {
    const launcher = startLauncher({ cleanupOk: false });

    const onQuit = await launcherQuitCallback(launcher);

    expect(onQuit()).toBe(false);
    // Nothing is killed and nothing exits: the app worker keeps the system
    // redirect ownership, and the launcher stays available for a retry.
    expect(launcher.stopMitm).toHaveBeenCalled();
    expect(launcher.fakeProcess.kill).not.toHaveBeenCalled();
    expect(launcher.killTray).not.toHaveBeenCalled();
    expect(launcher.fakeProcess.exit).not.toHaveBeenCalled();
    expect(launcher.timers).toEqual([]);
  });

  it("returns true and schedules the exit when cleanup succeeds", async () => {
    const launcher = startLauncher({ cleanupOk: true });

    const onQuit = await launcherQuitCallback(launcher);

    expect(onQuit()).toBe(true);
    expect(launcher.killTray).toHaveBeenCalledTimes(1);
    expect(launcher.fakeProcess.kill).toHaveBeenCalledWith(4100, "SIGTERM");
    expect(launcher.fakeProcess.exit).not.toHaveBeenCalled();
    const exit = launcher.timers.filter(({ delay }) => delay === 100);
    expect(exit).toHaveLength(1);
    exit[0].fn();
    expect(launcher.fakeProcess.exit).toHaveBeenCalledWith(0);
  });
});

describe("the launcher callback drives the real tray quit", () => {
  it("leaves the tray and the launcher running when cleanup is refused", async () => {
    const launcher = startLauncher({ cleanupOk: false });
    const tray = loadTray();

    const instance = clickTrayQuit(tray, await launcherQuitCallback(launcher));

    expect(instance.killed).toEqual([]);
    expect(tray.fakeProcess.exit).not.toHaveBeenCalled();
    expect(tray.timers.filter(({ delay }) => delay === 500)).toEqual([]);
    expect(launcher.fakeProcess.exit).not.toHaveBeenCalled();
    expect(launcher.fakeProcess.kill).not.toHaveBeenCalled();
  });

  it("quits the tray and the launcher when cleanup succeeds", async () => {
    const launcher = startLauncher({ cleanupOk: true });
    const tray = loadTray();

    const instance = clickTrayQuit(tray, await launcherQuitCallback(launcher));

    expect(instance.killed).toEqual([true, false]);
    const exit = tray.timers.filter(({ delay }) => delay === 500);
    expect(exit).toHaveLength(1);
    exit[0].fn();
    expect(tray.fakeProcess.exit).toHaveBeenCalledWith(0);
    const launcherExit = launcher.timers.filter(({ delay }) => delay === 100);
    expect(launcherExit).toHaveLength(1);
    launcherExit[0].fn();
    expect(launcher.fakeProcess.exit).toHaveBeenCalledWith(0);
  });
});
