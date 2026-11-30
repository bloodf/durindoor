import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const require = createRequire(import.meta.url);
const trayPath = require.resolve("../../cli/src/cli/tray/tray.js");
const autoPath = require.resolve("../../cli/src/cli/tray/autostart.js");
const dataPath = require.resolve("../../cli/src/cli/appDataDir.js");
const winPath = require.resolve("../../cli/src/cli/tray/trayWin.js");
const childProcess = require("node:child_process");
let root, env, platform, originalExecSync, originalExec, savedCache;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "tray-context-"));
  env = Object.fromEntries(["HOME", "USERPROFILE", "DATA_DIR", "APPDATA", "DISPLAY"].map((key) => [key, process.env[key]]));
  process.env.HOME = path.join(root, "home");
  process.env.USERPROFILE = process.env.HOME;
  process.env.DATA_DIR = path.join(root, "data");
  process.env.APPDATA = path.join(root, "appdata");
  process.env.DISPLAY = ":fixture";
  platform = Object.getOwnPropertyDescriptor(process, "platform");
  originalExecSync = childProcess.execSync;
  originalExec = childProcess.exec;
  childProcess.execSync = vi.fn(() => "");
  childProcess.exec = vi.fn();
  savedCache = [trayPath, autoPath, winPath, dataPath].map((key) => [key, require.cache[key]]);
  for (const [key] of savedCache) delete require.cache[key];
});

afterEach(() => {
  for (const [key, value] of savedCache) {
    delete require.cache[key];
    if (value) require.cache[key] = value;
  }
  childProcess.execSync = originalExecSync;
  childProcess.exec = originalExec;
  Object.defineProperty(process, "platform", platform);
  for (const [key, value] of Object.entries(env)) {
    if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
  fs.rmSync(root, { recursive: true, force: true });
});

function fakeModule(id, exports) {
  require.cache[id] = { id, filename: id, loaded: true, exports };
}

function menuFixture(autostart) {
  Object.defineProperty(process, "platform", { value: "win32", configurable: true });
  const updateItem = vi.fn();
  let click;
  fakeModule(autoPath, autostart);
  fakeModule(winPath, { initWinTray: (options) => { click = options.onClick; options.onReady(); return { updateItem }; } });
  const { initTray } = require(trayPath);
  const options = { cliPath: path.join(root, "current", "cli.js"), host: "127.0.0.9", port: 23456 };
  initTray(options);
  return { click, updateItem, options };
}

describe("tray autostart context", () => {
  it("passes the current launcher settings when enabling", () => {
    const enableAutoStart = vi.fn(() => true);
    const fixture = menuFixture({ isAutoStartEnabled: vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(false).mockReturnValue(true), enableAutoStart });
    fixture.click(2);
    expect(enableAutoStart).toHaveBeenCalledWith(fixture.options.cliPath, { host: fixture.options.host, port: fixture.options.port });
    expect(fixture.updateItem).toHaveBeenCalledWith(2, "✓ Auto-start Enabled", true);
  });

  it.each(["false", "throw"])("keeps the label when enabling returns %s", (result) => {
    const fixture = menuFixture({ isAutoStartEnabled: () => false, enableAutoStart: () => { if (result === "throw") throw new Error("write failed"); return false; } });
    fixture.click(2);
    expect(fixture.updateItem).not.toHaveBeenCalled();
  });

  it("disables an existing entry and reflects only successful removal", () => {
    const disableAutoStart = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
    const enableAutoStart = vi.fn();
    const fixture = menuFixture({ isAutoStartEnabled: vi.fn().mockReturnValueOnce(true).mockReturnValueOnce(true).mockReturnValueOnce(true).mockReturnValue(false), disableAutoStart, enableAutoStart });
    fixture.click(2);
    expect(fixture.updateItem).not.toHaveBeenCalled();
    fixture.click(2);
    expect(disableAutoStart).toHaveBeenCalledTimes(2);
    expect(enableAutoStart).not.toHaveBeenCalled();
    expect(fixture.updateItem).toHaveBeenCalledWith(2, "Enable Auto-start", true);
  });

  it("keeps failed macOS registration visibly disabled after a successful plist write", () => {
    fakeModule(dataPath, { getAppDataDir: () => process.env.DATA_DIR });
    const realAutostart = require(autoPath);
    const fixture = menuFixture(realAutostart);
    Object.defineProperty(process, "platform", { value: "darwin", configurable: true });
    childProcess.execSync.mockImplementation(() => { throw new Error("launchd unavailable"); });
    fixture.click(2);
    const plist = path.join(process.env.HOME, "Library", "LaunchAgents", "com.9router.autostart.plist");
    expect(fs.existsSync(plist)).toBe(true);
    expect(fs.existsSync(path.join(process.env.DATA_DIR, "autostart-decided"))).toBe(true);
    expect(realAutostart.isAutoStartEnabled()).toBe(false);
    expect(fixture.updateItem).toHaveBeenCalledWith(2, "Enable Auto-start", true);
    expect(fixture.updateItem).not.toHaveBeenCalledWith(2, "✓ Auto-start Enabled", true);
  });

  it.each(["linux", "darwin", "win32"])("writes the current launch arguments on %s", (osName) => {
    Object.defineProperty(process, "platform", { value: osName, configurable: true });
    const cliPath = path.join(root, "current launcher", "cli.js");
    fs.mkdirSync(path.dirname(cliPath), { recursive: true });
    fs.writeFileSync(cliPath, "");
    const startup = path.join(process.env.APPDATA, "Microsoft", "Windows", "Start Menu", "Programs", "Startup");
    fs.mkdirSync(startup, { recursive: true });
    fakeModule(dataPath, { getAppDataDir: () => process.env.DATA_DIR });
    const { enableAutoStart } = require(autoPath);
    expect(enableAutoStart(cliPath, { host: "127.0.0.9", port: 23456 })).toBe(true);
    const entry = osName === "linux" ? path.join(process.env.HOME, ".config", "autostart", "9router.desktop") : osName === "darwin" ? path.join(process.env.HOME, "Library", "LaunchAgents", "com.9router.autostart.plist") : path.join(startup, "9router.vbs");
    const content = fs.readFileSync(entry, "utf8");
    expect(content).toContain(cliPath);
    for (const argument of ["--tray", "--skip-update", "--host", "127.0.0.9", "--port", "23456"]) expect(content).toContain(argument);
    expect(fs.existsSync(path.join(process.env.DATA_DIR, "autostart-decided"))).toBe(true);
  });

  it("passes the running settings from the launcher to the tray", () => {
    const source = fs.readFileSync(new URL("../../cli/cli.js", import.meta.url), "utf8");
    expect(source).toMatch(/cliPath = __filename/);
    expect(source).toMatch(/initTray\(\{\s*cliPath,\s*host,\s*port,/);
  });
});
