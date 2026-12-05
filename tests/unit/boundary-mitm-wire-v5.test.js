// Exercises the production seam where src/mitm/manager.js wires the four
// extracted boundary modules (serverEntrypoint, processControl,
// redirectLifecycle, toolDnsLifecycle). Every effect is synthetic: the shared
// lifecycle harness replaces child_process, process.kill, net, https, the DNS
// helper, cert install and paths before the real manager is loaded.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { cacheModule, installLifecycleHarness } from "./mitm-manager-harness.js";

const require = createRequire(import.meta.url);
const managerPath = require.resolve("../../src/mitm/manager.js");

const BOUNDARIES = [
  ["serverEntrypoint", "createServerEntrypointResolver"],
  ["processControl", "createMitmProcessControl"],
  ["redirectLifecycle", "createRedirectLifecycle"],
  ["toolDnsLifecycle", "createToolDnsLifecycle"],
];

// Wrap each real factory so the test sees the ports manager passes and the
// operations manager actually uses, without changing their behavior.
function spyBoundaries(restorers) {
  const seen = {};
  for (const [file, factory] of BOUNDARIES) {
    const modulePath = `../../src/mitm/${file}.js`;
    const actual = require(modulePath);
    cacheModule(modulePath, {
      ...actual,
      [factory]: (ports) => {
        const operations = actual[factory](ports);
        const spied = Object.fromEntries(Object.entries(operations).map(([name, operation]) =>
          [name, vi.fn(operation)]));
        (seen[file] ||= []).push({ ports, operations: spied });
        return spied;
      },
    }, restorers);
  }
  return seen;
}

const latest = (seen, file) => seen[file].at(-1);
const dnsHelper = () => require("../../src/mitm/dns/dnsConfig.js");
const journalPath = (tmpDir) => path.join(tmpDir, "global-state", "redirect.json");

describe("MITM manager boundary wiring", () => {
  let tmpDir;
  let restorers;
  let savedEnv;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "durindoor-mitm-wire-"));
    savedEnv = { ...process.env };
    process.env.MITM_GLOBAL_STATE_DIR = path.join(tmpDir, "global-state");
    delete process.env.MITM_SERVER_PATH;
    delete globalThis.__mitmSudoPassword;
    restorers = [];
    vi.useFakeTimers();
  });

  afterEach(() => {
    delete require.cache[managerPath];
    for (const restore of restorers.reverse()) restore();
    vi.useRealTimers();
    vi.restoreAllMocks();
    process.env = savedEnv;
    delete globalThis.__mitmSudoPassword;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("builds every boundary once per manager load with live call-time ports", () => {
    installLifecycleHarness({ tmpDir, restorers });
    const seen = spyBoundaries(restorers);
    const manager = require(managerPath);

    for (const [file] of BOUNDARIES) expect(seen[file]).toHaveLength(1);
    expect(Object.keys(manager)).toEqual([
      "getMitmStatus", "startServer", "stopServer", "enableToolDNS", "disableToolDNS", "trustCert",
      "startMitm", "stopMitm", "getCachedPassword", "setCachedPassword", "loadEncryptedPassword",
      "clearEncryptedPassword", "isSudoPasswordRequired", "initDbHooks", "restoreToolDNS",
      "hasDnsPrivilege", "hasMitmCleanupState", "isAdmin", "removeAllDNSEntriesSync",
    ]);
    // Tool DNS / trust are the module's own operations, not manager copies.
    const toolDns = latest(seen, "toolDnsLifecycle");
    expect(manager.enableToolDNS).toBe(toolDns.operations.enableToolDNS);
    expect(manager.disableToolDNS).toBe(toolDns.operations.disableToolDNS);
    expect(manager.trustCert).toBe(toolDns.operations.trustCert);

    // The entrypoint resolver trusts the manager's own directory and reads the
    // environment and cwd live.
    const entry = latest(seen, "serverEntrypoint").ports;
    expect(entry.managerDir).toBe(path.dirname(managerPath));
    process.env.MITM_SERVER_PATH = "/late/value";
    expect(entry.env().MITM_SERVER_PATH).toBe("/late/value");
    expect(entry.cwd()).toBe(process.cwd());

    // processKill follows a process.kill replaced after the manager loaded.
    const processPorts = latest(seen, "processControl").ports;
    const lateKill = vi.fn(() => true);
    const harnessKill = process.kill;
    process.kill = lateKill;
    try {
      processPorts.processKill(4242, 0);
    } finally {
      process.kill = harnessKill;
    }
    expect(lateKill).toHaveBeenCalledWith(4242, 0);
    expect(processPorts.isWindows()).toBe(process.platform === "win32");

    // Redirect ports keep the former manager constants and journal store.
    const redirectPorts = latest(seen, "redirectLifecycle").ports;
    expect(redirectPorts.publicPort).toBe(443);
    expect(redirectPorts.internalPort).toBe(8443);
    expect(redirectPorts.isMac()).toBe(process.platform === "darwin");
    expect(redirectPorts.execWithPassword).toBeUndefined();
    expect(redirectPorts.runElevatedPowerShell).toBeUndefined();

    // A reload builds fresh instances instead of reusing a previous harness.
    delete require.cache[managerPath];
    require(managerPath);
    for (const [file] of BOUNDARIES) expect(seen[file]).toHaveLength(2);
  });

  it.skipIf(process.platform === "win32")("starts and stops through the wired entrypoint, redirect and process modules", async () => {
    const healthPid = 616161;
    const harness = installLifecycleHarness({ tmpDir, restorers, healthPid });
    const seen = spyBoundaries(restorers);
    const manager = require(managerPath);
    manager.initDbHooks(async () => ({ mitmEnabled: true }), async () => {});

    const start = manager.startServer("fixture-key", "fixture-password");
    await vi.runAllTimersAsync();
    await expect(start).resolves.toMatchObject({ pid: healthPid });
    const entry = latest(seen, "serverEntrypoint").operations;
    const redirect = latest(seen, "redirectLifecycle").operations;
    expect(entry.resolveBundledServerPath).toHaveBeenCalledTimes(1);
    expect(entry.resolveBundledServerPath.mock.results[0].value)
      .toBe(fs.realpathSync(path.join(path.dirname(managerPath), "server.js")));
    expect(redirect.installPortRedirect).toHaveBeenCalledWith("fixture-password");
    expect(JSON.parse(fs.readFileSync(journalPath(tmpDir), "utf8"))).toMatchObject({ state: "installed" });

    const stop = manager.stopServer("fixture-password");
    await vi.runAllTimersAsync();
    await stop;
    const control = latest(seen, "processControl").operations;
    expect(control.killProcess).toHaveBeenCalledWith(healthPid, expect.any(Boolean), "fixture-password",
      harness.processStartFor(healthPid));
    expect(harness.killedPids).toContain(healthPid);
    expect(redirect.removePortRedirect).toHaveBeenCalled();
    expect(fs.existsSync(journalPath(tmpDir))).toBe(false);
    expect(fs.existsSync(path.join(harness.mitmDir, ".mitm.pid"))).toBe(false);
  });

  it.skipIf(process.platform === "win32")("rolls back a confirmed redirect install failure through the wired lifecycle", async () => {
    const redirectInstallError = new Error("confirmed redirect failure");
    const harness = installLifecycleHarness({ tmpDir, restorers, redirectInstallError });
    const seen = spyBoundaries(restorers);
    const manager = require(managerPath);

    await expect(manager.startServer("fixture-key", "fixture-password")).rejects.toBe(redirectInstallError);
    const redirect = latest(seen, "redirectLifecycle").operations;
    expect(redirect.installPortRedirect).toHaveBeenCalledTimes(1);
    // Install and the exact inverse were dispatched; the journal was discarded.
    expect(harness.commands.length).toBeGreaterThanOrEqual(2);
    expect(fs.existsSync(journalPath(tmpDir))).toBe(false);
    expect(require("node:child_process").spawn).not.toHaveBeenCalled();
    expect(manager.hasMitmCleanupState()).toBe(false);
  });

  it.skipIf(process.platform === "win32")("refuses a symlinked override entrypoint before any privileged mutation", async () => {
    const harness = installLifecycleHarness({ tmpDir, restorers, healthPid: 626262 });
    const seen = spyBoundaries(restorers);
    const target = path.join(tmpDir, "real-server.js");
    const link = path.join(tmpDir, "linked-server.js");
    fs.writeFileSync(target, "// fixture\n");
    fs.symlinkSync(target, link);
    process.env.MITM_SERVER_PATH = link;
    const manager = require(managerPath);

    await expect(manager.startServer("fixture-key", "fixture-password"))
      .rejects.toThrow(`Unsafe MITM server entrypoint: ${link}`);
    expect(latest(seen, "redirectLifecycle").operations.installPortRedirect).not.toHaveBeenCalled();
    expect(harness.commands).toEqual([]);
    expect(require("node:child_process").spawn).not.toHaveBeenCalled();
    expect(fs.existsSync(journalPath(tmpDir))).toBe(false);
  });

  it.skipIf(process.platform === "win32")("refuses to signal a PID whose start identity changed", async () => {
    installLifecycleHarness({ tmpDir, restorers, launcherPid: 636363 });
    const seen = spyBoundaries(restorers);
    require(managerPath);
    const { killProcess } = latest(seen, "processControl").operations;
    process.kill.mockClear();

    await expect(killProcess(636363, true, null, "different-start")).rejects.toMatchObject({
      code: "MITM_PROCESS_IDENTITY_CHANGED",
    });
    expect(process.kill.mock.calls.filter(([, signal]) => signal !== 0)).toEqual([]);
  });

  it("refuses tool DNS while stopped and rolls back a failed disable", async () => {
    installLifecycleHarness({ tmpDir, restorers });
    const manager = require(managerPath);
    const { addDNSEntry, removeDNSEntry } = dnsHelper();

    await expect(manager.enableToolDNS("claude", "pw")).rejects.toThrow("MITM server is not running");
    expect(addDNSEntry).not.toHaveBeenCalled();

    const saveError = new Error("settings write failed");
    manager.initDbHooks(async () => ({ dnsToolEnabled: { claude: true } }), async () => {throw saveError;});
    await expect(manager.disableToolDNS("claude", "pw")).rejects.toBe(saveError);
    expect(removeDNSEntry).toHaveBeenCalledWith("claude", "pw");
    expect(addDNSEntry).toHaveBeenCalledWith("claude", "pw");

    const updates = [];
    manager.initDbHooks(async () => ({ dnsToolEnabled: { claude: true } }), async (patch) => {updates.push(patch);});
    await expect(manager.disableToolDNS("claude", "pw")).resolves.toEqual({ success: true });
    expect(updates).toEqual([{ dnsToolEnabled: { claude: false } }]);
  });

  it("trusts the Root CA through the lifecycle and caches only a successful password", async () => {
    const harness = installLifecycleHarness({ tmpDir, restorers });
    const manager = require(managerPath);

    await expect(manager.trustCert("pw")).rejects.toThrow("Root CA not found");
    expect(harness.installCert).not.toHaveBeenCalled();

    fs.mkdirSync(harness.mitmDir, { recursive: true });
    const certPath = path.join(harness.mitmDir, "rootCA.crt");
    fs.writeFileSync(certPath, "fixture-cert");
    harness.installCert.mockRejectedValueOnce(new Error("trust store refused"));
    await expect(manager.trustCert("first-pw")).rejects.toThrow("trust store refused");
    expect(manager.getCachedPassword()).toBeNull();

    await expect(manager.trustCert("second-pw")).resolves.toBeUndefined();
    expect(harness.installCert).toHaveBeenLastCalledWith("second-pw", certPath);
    expect(manager.getCachedPassword()).toBe("second-pw");
  });
});
