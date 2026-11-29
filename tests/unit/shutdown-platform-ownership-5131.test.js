// Frozen upstream 9router #5131 platform/path ownership cases, proven against
// the local implementation in cli/src/lib/processScan.js.
//
// The upstream patch added an ownership helper: a Linux `/proc/<pid>/cwd`
// check, a POSIX `lsof` check, and a Windows command-line check, and used it
// at both termination call sites (the CLI sweep and the app updater). The
// local scanner exposes the same contract through `ownsNextServer` and
// `collectAppPids`. These tests exercise the exported helper directly, in
// every platform branch, with literal owned / nested / foreign /
// same-prefix-sibling / parent / unknown cases, and then exercise the two
// production callers that hand off to it.
//
// The scanner is CommonJS and captures `require("child_process")` when it
// loads, so the subprocess entry points are replaced on the builtin module
// object before the scanner is loaded. Every OS read is answered from a
// fixture: the Linux `/proc/<pid>/cwd` link, the Linux `/proc/<pid>/cmdline`
// command line, the macOS `lsof` cwd and the process table itself. No real
// ps, lsof, taskkill or kill runs from this file, and `process.kill` is
// stubbed wherever production code would otherwise signal a host process.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { createRequire } from "node:module";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const require = createRequire(import.meta.url);
const childProcess = require("child_process");

// The app updater resolves its data directory when the module loads; keep it
// private to this run instead of the shared ~/.9router.
const privateDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-5131-data-"));
process.env.DATA_DIR = privateDataDir;

// Fixture tree. `fixtureParent` is the directory an installation lives in:
// the app directory, a nested directory, a same-prefix sibling ("app-sibling"),
// an unrelated directory and the parent of the app directory all sit beside
// each other, so "inside" and "beside" are distinguishable.
const fixtureBase = fs.mkdtempSync(path.join(os.tmpdir(), "dd-5131-"));
const fixtureParent = path.join(fixtureBase, "root");
const appDir = path.join(fixtureParent, "app");
const nestedDir = path.join(appDir, "nested");
const siblingDir = path.join(fixtureParent, "app-sibling");
const foreignDir = path.join(fixtureParent, "other");
const parentDir = fixtureParent;
const siblingOfParent = `${fixtureParent}-sibling`;
for (const dir of [fixtureParent, appDir, nestedDir, siblingDir, foreignDir, siblingOfParent]) {
  fs.mkdirSync(dir, { recursive: true });
}

const cliDir = path.resolve(new URL("../../cli", import.meta.url).pathname);

// ---------------------------------------------------------------------------
// Subprocess entry points, replaced before the scanner is loaded.
// ---------------------------------------------------------------------------
const originalExecSync = childProcess.execSync;
const originalExecFileSync = childProcess.execFileSync;
const execSyncStub = vi.fn();
const execFileSyncStub = vi.fn();
childProcess.execSync = execSyncStub;
childProcess.execFileSync = execFileSyncStub;

/** Process table rows the mocked `ps`/PowerShell returns. */
let tableRows = [];
/** Live command line per pid; the mocked command reread returns it. */
let liveByPid = new Map();
/** Working directory per pid; the mocked cwd read returns it. */
let cwdByPid = new Map();

function liveCommandFor(location) {
  // On Windows the command line carries the working directory; on POSIX the
  // working directory is read from the OS.
  return process.platform === "win32"
    ? path.join(location, "next-server.js")
    : "next-server (v16.3.4)";
}

execSyncStub.mockImplementation((command) => {
  const cmd = String(command);
  if (/^ps -ww -eo pid=,command=/.test(cmd)) {
    return tableRows.map((row) => `  ${row.pid} ${row.command}`).join("\n");
  }
  const reread = cmd.match(/^ps -p (\d+) -o command=/);
  if (reread) {
    const live = liveByPid.get(Number(reread[1]));
    if (live === undefined) throw new Error(`ps: no process ${reread[1]}`);
    return live;
  }
  if (/kill -9/.test(cmd)) return "";
  if (cmd.includes("ConvertTo-Json")) {
    return JSON.stringify(tableRows.map((row) => ({ ProcessId: row.pid, CommandLine: row.command })));
  }
  if (cmd.includes(".CommandLine")) {
    const pid = Number(cmd.match(/ProcessId=(\d+)/)[1]);
    return liveByPid.get(pid) ?? "";
  }
  if (cmd.includes(".ParentProcessId")) return "0";
  throw new Error(`unexpected subprocess call: ${cmd}`);
});

execFileSyncStub.mockImplementation((file, args) => {
  if (file !== "lsof") throw new Error(`unexpected subprocess call: ${file}`);
  const pid = Number(args[args.indexOf("-p") + 1]);
  const cwd = cwdByPid.get(pid);
  if (cwd === undefined) throw new Error(`lsof: no process ${pid}`);
  const header = `p${pid}\nfcwd\n`;
  // `null` means lsof answered, but with no cwd entry for the process.
  return cwd === null ? header : `${header}n${cwd}\n`;
});

// The app updater reaches the MITM manager through the authenticated stop
// path; only that boundary is stubbed here.
const { stopServer, getCachedPassword, loadEncryptedPassword } = vi.hoisted(() => ({
  stopServer: vi.fn(),
  getCachedPassword: vi.fn(),
  loadEncryptedPassword: vi.fn(),
}));
vi.mock("@/mitm/manager", () => ({ stopServer, getCachedPassword, loadEncryptedPassword }));

const processScan = (await import("../../cli/src/lib/processScan.js")).default;
const appUpdater = await import("../../src/lib/appUpdater.js");

const { collectAppPids, ownsNextServer } = processScan;

let readlinkSpy;
let readFileSpy;
let killSpy;
let cwdSpy;

beforeEach(() => {
  tableRows = [];
  liveByPid = new Map();
  cwdByPid = new Map();

  // Linux cwd link: /proc/<pid>/cwd.
  readlinkSpy = vi.spyOn(fs, "readlinkSync").mockImplementation((target) => {
    const match = String(target).match(/^\/proc\/(\d+)\/cwd$/);
    if (!match) throw new Error(`unexpected readlink: ${target}`);
    const cwd = cwdByPid.get(Number(match[1]));
    if (cwd === undefined) {
      const error = new Error("ENOENT");
      error.code = "ENOENT";
      throw error;
    }
    return cwd;
  });

  // Linux command reread: /proc/<pid>/cmdline.
  const originalReadFileSync = fs.readFileSync;
  readFileSpy = vi.spyOn(fs, "readFileSync").mockImplementation((target, ...rest) => {
    const match = String(target).match(/^\/proc\/(\d+)\/cmdline$/);
    if (!match) return originalReadFileSync.call(fs, target, ...rest);
    const live = liveByPid.get(Number(match[1]));
    if (live === undefined) {
      const error = new Error("ENOENT");
      error.code = "ENOENT";
      throw error;
    }
    return live;
  });

  execSyncStub.mockClear();
  execFileSyncStub.mockClear();
});

afterEach(() => {
  readlinkSpy?.mockRestore();
  readFileSpy?.mockRestore();
  killSpy?.mockRestore();
  cwdSpy?.mockRestore();
  killSpy = undefined;
  cwdSpy = undefined;
});

afterAll(() => {
  childProcess.execSync = originalExecSync;
  childProcess.execFileSync = originalExecFileSync;
  fs.rmSync(fixtureBase, { recursive: true, force: true });
  fs.rmSync(privateDataDir, { recursive: true, force: true });
  delete process.env.DATA_DIR;
});

describe("#5131 ownsNextServer - Linux cwd (/proc/<pid>/cwd)", () => {
  const command = "next-server (v16.3.4)";

  it("owns a worker whose cwd is the app directory", () => {
    cwdByPid.set(5000001, appDir);
    expect(ownsNextServer(5000001, appDir, command, "linux")).toBe(true);
  });

  it("owns a worker whose cwd is nested inside the app directory", () => {
    cwdByPid.set(5000002, nestedDir);
    expect(ownsNextServer(5000002, appDir, command, "linux")).toBe(true);
  });

  it("refuses a worker whose cwd belongs to another installation", () => {
    cwdByPid.set(5000003, foreignDir);
    expect(ownsNextServer(5000003, appDir, command, "linux")).toBe(false);
  });

  it("refuses a same-prefix sibling directory", () => {
    // "app-sibling" starts with "app", but it is not inside the app directory.
    cwdByPid.set(5000004, siblingDir);
    expect(ownsNextServer(5000004, appDir, command, "linux")).toBe(false);
  });

  it("refuses the parent directory of the app directory", () => {
    cwdByPid.set(5000005, parentDir);
    expect(ownsNextServer(5000005, appDir, command, "linux")).toBe(false);
  });

  it("fails closed when the working directory cannot be read", () => {
    expect(ownsNextServer(5000006, appDir, command, "linux")).toBe(false);
  });

  it("reads the working directory from /proc/<pid>/cwd and from nowhere else", () => {
    cwdByPid.set(5000007, appDir);
    ownsNextServer(5000007, appDir, command, "linux");
    expect(readlinkSpy).toHaveBeenCalledWith("/proc/5000007/cwd");
    expect(execFileSyncStub).not.toHaveBeenCalled();
    expect(execSyncStub).not.toHaveBeenCalled();
  });

  it("refuses without an app directory and reads nothing", () => {
    expect(ownsNextServer(5000008, "", command, "linux")).toBe(false);
    expect(readlinkSpy).not.toHaveBeenCalled();
  });
});

describe("#5131 ownsNextServer - macOS cwd (lsof)", () => {
  const command = "next-server (v16.3.4)";

  it("owns a worker whose lsof cwd is the app directory", () => {
    cwdByPid.set(5000011, appDir);
    expect(ownsNextServer(5000011, appDir, command, "darwin")).toBe(true);
  });

  it("owns a worker whose lsof cwd is nested inside the app directory", () => {
    cwdByPid.set(5000012, nestedDir);
    expect(ownsNextServer(5000012, appDir, command, "darwin")).toBe(true);
  });

  it("refuses a worker whose lsof cwd belongs to another installation", () => {
    cwdByPid.set(5000013, foreignDir);
    expect(ownsNextServer(5000013, appDir, command, "darwin")).toBe(false);
  });

  it("refuses a same-prefix sibling directory", () => {
    cwdByPid.set(5000014, siblingDir);
    expect(ownsNextServer(5000014, appDir, command, "darwin")).toBe(false);
  });

  it("refuses the parent directory of the app directory", () => {
    cwdByPid.set(5000015, parentDir);
    expect(ownsNextServer(5000015, appDir, command, "darwin")).toBe(false);
  });

  it("fails closed when lsof reports no working directory", () => {
    cwdByPid.set(5000016, null);
    expect(ownsNextServer(5000016, appDir, command, "darwin")).toBe(false);
  });

  it("fails closed when lsof cannot answer for the process", () => {
    expect(ownsNextServer(5000017, appDir, command, "darwin")).toBe(false);
  });

  it("asks lsof for the working directory of that pid only", () => {
    cwdByPid.set(5000018, appDir);
    ownsNextServer(5000018, appDir, command, "darwin");
    expect(execFileSyncStub.mock.calls.map((call) => call.slice(0, 2))).toEqual([
      ["lsof", ["-a", "-p", "5000018", "-d", "cwd", "-Fn"]],
    ]);
    expect(readlinkSpy).not.toHaveBeenCalled();
  });
});

describe("#5131 ownsNextServer - Windows command line", () => {
  const winAppDir = "C:\\Program Files\\durindoor\\app";

  it("owns a command line inside the app directory", () => {
    expect(ownsNextServer(
      5000021,
      winAppDir,
      "C:\\Program Files\\durindoor\\app\\node_modules\\next\\dist\\bin\\next-server.js",
      "win32",
    )).toBe(true);
  });

  it("owns a command line in a nested directory", () => {
    expect(ownsNextServer(
      5000022,
      winAppDir,
      "C:\\Program Files\\durindoor\\app\\.next\\standalone\\next-server.js",
      "win32",
    )).toBe(true);
  });

  it("refuses a command line in another installation", () => {
    expect(ownsNextServer(
      5000023,
      winAppDir,
      "C:\\OtherApp\\next-server.js",
      "win32",
    )).toBe(false);
  });

  it("refuses a same-prefix sibling directory", () => {
    expect(ownsNextServer(5000024, "C:\\app", "C:\\app-2\\next-server.js", "win32")).toBe(false);
  });

  it("refuses the parent directory of the app directory", () => {
    expect(ownsNextServer(5000025, "C:\\app\\sub", "C:\\app\\next-server.js", "win32")).toBe(false);
  });

  it("refuses a command line with no path evidence", () => {
    expect(ownsNextServer(5000026, winAppDir, "next-server (v16.3.4)", "win32")).toBe(false);
  });

  it("matches the command line case-insensitively", () => {
    expect(ownsNextServer(
      5000027,
      winAppDir,
      "C:\\PROGRAM FILES\\DURINDOOR\\APP\\next-server.js",
      "win32",
    )).toBe(true);
  });

  it("reads no process state on Windows", () => {
    ownsNextServer(
      5000028,
      winAppDir,
      "C:\\Program Files\\durindoor\\app\\next-server.js",
      "win32",
    );
    expect(readlinkSpy).not.toHaveBeenCalled();
    expect(execFileSyncStub).not.toHaveBeenCalled();
    expect(execSyncStub).not.toHaveBeenCalled();
  });
});

describe("#5131 collectAppPids - the real ownership helper decides", () => {
  // Pids far above the kernel pid ceiling, so none of them can be a real
  // host process or an ancestor of this test run.
  const OWNED = 5000031;
  const NESTED = 5000032;
  const SIBLING = 5000033;
  const FOREIGN = 5000034;
  const PARENT = 5000035;
  const UNKNOWN = 5000036;
  const VANISHED = 5000037;
  const RECYCLED = 5000038;
  const NOT_OURS = 5000039;
  const SELF = 5000040;
  const ANCESTOR = 5000041;

  function seedRows() {
    const rows = [
      { pid: OWNED, command: liveCommandFor(appDir) },
      { pid: NESTED, command: liveCommandFor(nestedDir) },
      { pid: SIBLING, command: liveCommandFor(siblingDir) },
      { pid: FOREIGN, command: liveCommandFor(foreignDir) },
      { pid: PARENT, command: liveCommandFor(parentDir) },
      { pid: UNKNOWN, command: liveCommandFor(foreignDir) },
      { pid: VANISHED, command: liveCommandFor(appDir) },
      { pid: RECYCLED, command: liveCommandFor(appDir) },
      { pid: NOT_OURS, command: "vim /home/me/notes.txt" },
      { pid: SELF, command: liveCommandFor(appDir) },
      { pid: ANCESTOR, command: liveCommandFor(appDir) },
    ];
    tableRows = rows;
    for (const row of rows) liveByPid.set(row.pid, row.command);
    // The owned worker really runs in the app directory.
    cwdByPid.set(OWNED, appDir);
    cwdByPid.set(NESTED, nestedDir);
    cwdByPid.set(SIBLING, siblingDir);
    cwdByPid.set(FOREIGN, foreignDir);
    cwdByPid.set(PARENT, parentDir);
    // UNKNOWN has no readable working directory.
    cwdByPid.delete(UNKNOWN);
    // VANISHED: the process is gone by the time it is re-read.
    liveByPid.delete(VANISHED);
    // RECYCLED: the pid now runs something else.
    liveByPid.set(RECYCLED, "vim /tmp/notes.txt");
    return rows;
  }

  it("returns exactly the owned pids after the command reread", () => {
    const rows = seedRows();
    const pids = collectAppPids({
      processes: rows,
      selfPid: SELF,
      parentLookup: (pid) => (pid === SELF ? ANCESTOR : pid === ANCESTOR ? 5000042 : null),
      appDir,
    });
    expect(pids).toEqual([OWNED, NESTED]);
  });

  it("keeps the ancestor and the self pid out of the result", () => {
    const rows = seedRows();
    const pids = collectAppPids({
      processes: rows,
      selfPid: SELF,
      parentLookup: (pid) => (pid === SELF ? ANCESTOR : pid === ANCESTOR ? 5000042 : null),
      appDir,
    });
    expect(pids).not.toContain(SELF);
    expect(pids).not.toContain(ANCESTOR);
    // The ancestor rule is decided before any ownership probe runs.
    expect(readlinkSpy).not.toHaveBeenCalledWith(`/proc/${SELF}/cwd`);
    expect(readlinkSpy).not.toHaveBeenCalledWith(`/proc/${ANCESTOR}/cwd`);
  });

  it("drops a pid that vanished or was recycled between the table and the reread", () => {
    const rows = seedRows();
    const pids = collectAppPids({
      processes: rows,
      selfPid: SELF,
      parentLookup: (pid) => (pid === SELF ? ANCESTOR : pid === ANCESTOR ? 5000042 : null),
      appDir,
    });
    expect(pids).not.toContain(VANISHED);
    expect(pids).not.toContain(RECYCLED);
    expect(pids).not.toContain(NOT_OURS);
  });

  it("proves the ownership probe itself ran, not an injected callback", () => {
    const rows = seedRows();
    collectAppPids({
      processes: rows,
      selfPid: SELF,
      parentLookup: (pid) => (pid === SELF ? ANCESTOR : pid === ANCESTOR ? 5000042 : null),
      appDir,
    });
    if (process.platform === "linux") {
      expect(readlinkSpy).toHaveBeenCalledWith(`/proc/${OWNED}/cwd`);
    } else if (process.platform === "darwin") {
      expect(execFileSyncStub.mock.calls.map((call) => call[1][2])).toContain(String(OWNED));
    }
  });
});

describe("#5131 CLI caller handoff - cli/cli.js killAllAppProcesses", () => {
  function runKillAllAppProcesses({ dataDir, managerStopped }) {
    const cliSource = fs.readFileSync(new URL("../../cli/cli.js", import.meta.url), "utf8");
    const start = cliSource.indexOf("function killAllAppProcesses");
    const end = cliSource.indexOf("function sleepSync");
    if (start < 0 || end <= start) {
      throw new Error("cli/cli.js: killAllAppProcesses block not found");
    }
    const calls = { collect: [], kill: [], pidFiles: [], tunnels: 0 };
    const sandbox = {
      __dirname: cliDir,
      path,
      fs,
      host: "127.0.0.1",
      getAppDataDir: () => dataDir,
      stopMitmViaManagerSync: () => managerStopped,
      killByPidFile: (file) => calls.pidFiles.push(file),
      killTunnelByPidFile: () => { calls.tunnels += 1; },
      collectAppPids: (options) => { calls.collect.push(options); return [5000051, 5000052]; },
      killAppPids: (pids) => { calls.kill.push(pids); },
      setTimeout: (fn) => { fn(); return 0; },
      console: { log() {}, error() {}, warn() {} },
    };
    const promise = vm.runInNewContext(
      `${cliSource.slice(start, end)};killAllAppProcesses(20128)`,
      sandbox,
    );
    return { calls, promise };
  }

  it("hands the app directory, install directory, data directory and port to the scanner", async () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-5131-cli-"));
    try {
      const { calls, promise } = runKillAllAppProcesses({ dataDir, managerStopped: true });
      await promise;
      expect(calls.collect).toEqual([{
        appDir: path.join(cliDir, "app"),
        installDir: cliDir,
        dataDir,
        appPort: 20128,
        cloudflaredPidFile: path.join(dataDir, "tunnel", "cloudflared.pid"),
      }]);
    } finally {
      fs.rmSync(dataDir, { recursive: true, force: true });
    }
  });

  it("kills exactly the pids the scanner returned", async () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-5131-cli-"));
    try {
      const { calls, promise } = runKillAllAppProcesses({ dataDir, managerStopped: true });
      await promise;
      expect(calls.kill).toEqual([[5000051, 5000052]]);
    } finally {
      fs.rmSync(dataDir, { recursive: true, force: true });
    }
  });

  it("refuses to scan or kill when the MITM manager cleanup is unconfirmed", async () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-5131-cli-"));
    fs.mkdirSync(path.join(dataDir, "mitm"), { recursive: true });
    fs.writeFileSync(path.join(dataDir, "mitm", ".mitm.pid"), "4242\n");
    try {
      const { calls, promise } = runKillAllAppProcesses({ dataDir, managerStopped: false });
      await expect(promise).rejects.toThrow(/MITM manager cleanup could not be confirmed/);
      expect(calls.collect).toEqual([]);
      expect(calls.kill).toEqual([]);
      expect(calls.pidFiles).toEqual([]);
      expect(calls.tunnels).toBe(0);
    } finally {
      fs.rmSync(dataDir, { recursive: true, force: true });
    }
  });
});

describe("#5131 updater caller handoff - src/lib/appUpdater.js killAppProcesses", () => {
  it("scans with the running server's own directory and signals only owned pids", async () => {
    const OWNED = 5000061;
    const NESTED = 5000062;
    const SIBLING = 5000063;
    const FOREIGN = 5000064;
    const PARENT = 5000065;
    const UNKNOWN = 5000066;

    // The updater scans with `process.cwd()` as the app directory.
    cwdSpy = vi.spyOn(process, "cwd").mockReturnValue(fixtureParent);
    killSpy = vi.spyOn(process, "kill").mockImplementation(() => true);

    // Where each candidate actually runs. The owned worker runs in the app
    // directory, the nested one below it; the sibling, the unrelated
    // directory and the parent of the app directory are not ours.
    const locations = new Map([
      [OWNED, fixtureParent],
      [NESTED, appDir],
      [SIBLING, siblingOfParent],
      [FOREIGN, os.tmpdir()],
      [PARENT, fixtureBase],
    ]);
    tableRows = [...locations].map(([pid, location]) => ({ pid, command: liveCommandFor(location) }));
    tableRows.push({ pid: UNKNOWN, command: "next-server (v16.3.4)" });
    for (const row of tableRows) liveByPid.set(row.pid, row.command);
    for (const [pid, location] of locations) cwdByPid.set(pid, location);
    // UNKNOWN has no readable working directory.
    cwdByPid.delete(UNKNOWN);

    loadEncryptedPassword.mockResolvedValue("stored-password");
    getCachedPassword.mockReturnValue("stored-password");
    stopServer.mockResolvedValue({ running: false, pid: null });

    await appUpdater.killAppProcesses();

    expect(killSpy.mock.calls).toEqual([[OWNED, "SIGSTOP"], [NESTED, "SIGSTOP"]]);
    expect(stopServer).toHaveBeenCalledWith("stored-password", { preserveDesiredState: true });
  });

  it("never signals a host process: every kill goes through the stubs", async () => {
    const OWNED = 5000071;
    cwdSpy = vi.spyOn(process, "cwd").mockReturnValue(fixtureParent);
    killSpy = vi.spyOn(process, "kill").mockImplementation(() => true);

    tableRows = [{ pid: OWNED, command: liveCommandFor(fixtureParent) }];
    liveByPid.set(OWNED, tableRows[0].command);
    cwdByPid.set(OWNED, fixtureParent);

    loadEncryptedPassword.mockResolvedValue("stored-password");
    getCachedPassword.mockReturnValue("stored-password");
    stopServer.mockResolvedValue({ running: false, pid: null });

    await appUpdater.killAppProcesses();

    // The scanner's process table and the kill command are both served by the
    // mocked subprocess entry points, and the signal is a stub.
    const commands = execSyncStub.mock.calls.map((call) => String(call[0]));
    expect(commands).toContain("ps -ww -eo pid=,command= 2>/dev/null");
    expect(commands).toContain(`kill -9 ${OWNED} 2>/dev/null`);
    expect(killSpy.mock.calls).toEqual([[OWNED, "SIGSTOP"]]);
  });
});
