import { afterEach, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { createMitmProcessControl } = require("../../src/mitm/processControl.js");

const FIXED = "/usr/sbin:/usr/bin:/sbin:/bin";
const errno = (code) => Object.assign(new Error(code), { code });

// Synthetic process table: no real process is ever signalled or scanned.
function fixture({ windows = false, pkill = "/usr/bin/pkill", alive = [70001], starts = {} } = {}) {
  const live = new Set(alive);
  const startOf = { ...starts };
  const calls = [];
  const deps = {
    FIXED_UNIX_PATH: FIXED,
    isWindows: vi.fn(() => windows),
    buildMinimalWindowsEnv: vi.fn(() => ({ SystemRoot: "C:\\Windows" })),
    resolveWindowsSystemBinary: vi.fn((name) => `C:\\Windows\\System32\\${name}`),
    resolveTrustedUnixBinary: vi.fn((name, opts) => (name === "pkill" ? pkill : `/usr/bin/${name}`)),
    getProcessStartIdentity: vi.fn((pid) => startOf[pid] ?? null),
    processKill: vi.fn((pid, sig) => {
      if (sig !== 0) calls.push(["kill", pid, sig]); // liveness probes are not effects
      if (!live.has(pid)) throw errno("ESRCH");
      if (sig === "SIGKILL" || sig === "SIGTERM") live.delete(pid);
    }),
    execFile: vi.fn((cmd, args, opts, cb) => {
      calls.push(["execFile", cmd, args, opts]);
      queueMicrotask(() => cb(null, "ok", ""));
    }),
    execFileSync: vi.fn()
  };
  return { deps, live, startOf, calls, pc: createMitmProcessControl(deps) };
}

afterEach(() => { vi.useRealTimers(); });

describe("createMitmProcessControl exports", () => {
  it("returns exactly the five manager routines with legacy arity", () => {
    const { pc } = fixture();
    expect(Object.keys(pc).sort()).toEqual(
      ["execFileCommand", "getProcessUsingPort443", "isProcessAlive", "killProcess", "waitForProcessExit"]);
    expect(pc.killProcess.length).toBe(1);
    expect(pc.waitForProcessExit.length).toBe(1);
  });
});

describe("isProcessAlive", () => {
  it("probes with signal 0 and treats EPERM/EACCES as alive, others as dead", () => {
    const { deps, pc } = fixture();
    expect(pc.isProcessAlive(70001)).toBe(true);
    expect(deps.processKill).toHaveBeenLastCalledWith(70001, 0);
    expect(pc.isProcessAlive(70002)).toBe(false);
    deps.processKill = vi.fn(() => { throw errno("EPERM"); });
    expect(pc.isProcessAlive(70003)).toBe(true);
    deps.processKill = vi.fn(() => { throw errno("EACCES"); });
    expect(pc.isProcessAlive(70003)).toBe(true);
  });
});

describe("execFileCommand", () => {
  it("passes windowsHide/timeout/utf8/env and resolves stdout", async () => {
    const { deps, pc } = fixture();
    await expect(pc.execFileCommand("/bin/x", ["a"], { env: { A: "1" } })).resolves.toBe("ok");
    expect(deps.execFile.mock.calls[0][2]).toEqual({ windowsHide: true, timeout: 5000, encoding: "utf8", env: { A: "1" } });
  });

  it("attaches stderr to the rejected error and does not drop it", async () => {
    const { deps, pc } = fixture();
    const failure = new Error("boom");
    deps.execFile = vi.fn((c, a, o, cb) => cb(failure, "", "bad stderr"));
    await expect(pc.execFileCommand("/bin/x", [], { timeout: 10 })).rejects.toBe(failure);
    expect(failure.stderr).toBe("bad stderr");
  });
});

describe("waitForProcessExit", () => {
  it("returns true once the pid disappears and false after the deadline", async () => {
    vi.useFakeTimers();
    const { live, pc } = fixture();
    const exiting = pc.waitForProcessExit(70001, 1000);
    await vi.advanceTimersByTimeAsync(100);
    live.delete(70001);
    await vi.advanceTimersByTimeAsync(100);
    await expect(exiting).resolves.toBe(true);

    live.add(70009);
    const stuck = pc.waitForProcessExit(70009);
    await vi.advanceTimersByTimeAsync(1600);
    await expect(stuck).resolves.toBe(false);
  });
});

describe("getProcessUsingPort443", () => {
  it("uses trusted lsof with the fixed Unix env and returns the command column", () => {
    const { deps, pc } = fixture();
    deps.execFileSync.mockReturnValue("COMMAND PID\nnginx 123 root\n");
    expect(pc.getProcessUsingPort443()).toBe("nginx");
    const [cmd, args, opts] = deps.execFileSync.mock.calls[0];
    expect(cmd).toBe("/usr/bin/lsof");
    expect(args).toEqual(["-nP", "-iTCP:443", "-sTCP:LISTEN"]);
    expect(opts.env).toEqual({ PATH: FIXED, LANG: "C", LC_ALL: "C" });
  });

  it("returns null when nothing listens or the scan fails (untrusted lsof)", () => {
    const { deps, pc } = fixture();
    deps.execFileSync.mockReturnValue("COMMAND PID\n");
    expect(pc.getProcessUsingPort443()).toBeNull();
    deps.resolveTrustedUnixBinary = vi.fn(() => { throw new Error("No trusted root-owned lsof binary is available"); });
    expect(pc.getProcessUsingPort443()).toBeNull();
    expect(deps.execFileSync).toHaveBeenCalledTimes(1);
  });

  it("uses System32 powershell/tasklist with a minimal env on Windows and ignores system pids", () => {
    const { deps, pc } = fixture({ windows: true });
    deps.execFileSync.mockReturnValueOnce("4321\r\n").mockReturnValueOnce('"nginx.exe","4321"\r\n');
    expect(pc.getProcessUsingPort443()).toBe("nginx");
    expect(deps.execFileSync.mock.calls.map((c) => c[0])).toEqual([
      "C:\\Windows\\System32\\powershell.exe", "C:\\Windows\\System32\\tasklist.exe"]);
    expect(deps.execFileSync.mock.calls[1][1]).toEqual(["/FI", "PID eq 4321", "/FO", "CSV", "/NH"]);
    for (const call of deps.execFileSync.mock.calls) expect(call[2].env).toEqual({ SystemRoot: "C:\\Windows" });

    deps.execFileSync.mockReset().mockReturnValueOnce("4");
    expect(pc.getProcessUsingPort443()).toBeNull();
    expect(deps.execFileSync).toHaveBeenCalledTimes(1);
  });

  it("reads the platform port at call time (live getter)", () => {
    let win = false;
    const { deps, pc } = fixture();
    deps.isWindows = () => win;
    deps.execFileSync.mockReturnValue("0");
    win = true;
    expect(pc.getProcessUsingPort443()).toBeNull();
    expect(deps.execFileSync.mock.calls[0][0]).toBe("C:\\Windows\\System32\\powershell.exe");
  });
});

describe("killProcess (Unix)", () => {
  it("graceful: pkill children with SIGTERM under fixed env, then signals the parent, no wait", async () => {
    const { calls, pc } = fixture({ starts: { 70001: "start-a" } });
    await pc.killProcess(70001, false, "secret-pw", "start-a");
    expect(calls.map((c) => c.slice(0, 3))).toEqual([
      ["execFile", "/usr/bin/pkill", ["-SIGTERM", "-P", "70001"]],
      ["kill", 70001, "SIGTERM"]
    ]);
    expect(calls[0][3]).toMatchObject({ timeout: 3000, env: { PATH: FIXED, LANG: "C", LC_ALL: "C" } });
  });

  it("never forwards the sudo password to any command, env or signal", async () => {
    const { calls, deps, pc } = fixture();
    await pc.killProcess(70001, true, "hunter2-secret");
    expect(JSON.stringify(calls)).not.toContain("hunter2-secret");
    expect(deps.resolveTrustedUnixBinary).not.toHaveBeenCalledWith("sudo", expect.anything());
  });

  it("force: SIGKILL then waits for exit", async () => {
    const { calls, pc } = fixture();
    await pc.killProcess(70001, true);
    expect(calls.map((c) => c.slice(0, 3))).toEqual([
      ["execFile", "/usr/bin/pkill", ["-SIGKILL", "-P", "70001"]],
      ["kill", 70001, "SIGKILL"]
    ]);
  });

  it("force: throws when the process survives the wait", async () => {
    vi.useFakeTimers();
    const { deps, pc } = fixture();
    deps.processKill = vi.fn(() => {}); // signal accepted, process never exits
    const pending = pc.killProcess(70001, true);
    const assertion = expect(pending).rejects.toThrow("MITM process 70001 remained alive after forced termination");
    await vi.advanceTimersByTimeAsync(1600);
    await assertion;
  });

  it("refuses to signal when the start identity changed (PID reuse)", async () => {
    const { calls, pc } = fixture({ starts: { 70001: "other-start" } });
    await expect(pc.killProcess(70001, true, null, "start-a")).rejects.toMatchObject({
      code: "MITM_PROCESS_IDENTITY_CHANGED"
    });
    expect(calls).toEqual([]);
  });

  it("rechecks identity after pkill and refuses to signal the parent", async () => {
    const { calls, deps, startOf, pc } = fixture({ starts: { 70001: "start-a" } });
    deps.execFile = vi.fn((c, a, o, cb) => { startOf[70001] = "reused"; cb(errno("ENOMATCH"), "", ""); });
    await expect(pc.killProcess(70001, false, null, "start-a")).rejects.toMatchObject({
      code: "MITM_PROCESS_IDENTITY_CHANGED"
    });
    expect(calls.filter((c) => c[0] === "kill" && c[2] !== 0)).toEqual([]);
  });

  it("continues to the parent when pkill matched no children", async () => {
    const { calls, deps, pc } = fixture();
    deps.execFile = vi.fn((c, a, o, cb) => cb(Object.assign(new Error("no match"), { code: 1 }), "", ""));
    await pc.killProcess(70001, false);
    expect(calls).toContainEqual(["kill", 70001, "SIGTERM"]);
  });

  it("skips pkill when no trusted pkill exists", async () => {
    const { calls, deps, pc } = fixture({ pkill: null });
    await pc.killProcess(70001, false);
    expect(deps.resolveTrustedUnixBinary).toHaveBeenCalledWith("pkill", {
      candidates: ["/usr/bin/pkill", "/bin/pkill"], required: false
    });
    expect(calls).toEqual([["kill", 70001, "SIGTERM"]]);
  });

  it("refuses elevation on EPERM for a still-live process", async () => {
    const { deps, pc } = fixture({ pkill: null });
    deps.processKill = vi.fn((pid, sig) => { throw errno("EPERM"); });
    await expect(pc.killProcess(70001, false, "pw")).rejects.toThrow(
      "Refusing to elevate termination for unprivileged MITM process 70001");
  });

  it("treats ESRCH or a raced exit as success", async () => {
    const { pc } = fixture({ pkill: null, alive: [] });
    await expect(pc.killProcess(70005, true)).resolves.toBeUndefined();
  });

  it("swallows a kill error only if the process is gone afterwards", async () => {
    const { deps, live, pc } = fixture({ pkill: null });
    deps.processKill = vi.fn((pid, sig) => {
      if (sig === 0) { if (!live.has(pid)) throw errno("ESRCH"); return; }
      live.delete(pid);
      throw errno("EIO");
    });
    await expect(pc.killProcess(70001, false)).resolves.toBeUndefined();

    live.add(70002);
    deps.processKill = vi.fn((pid, sig) => { if (sig !== 0) throw errno("EIO"); });
    await expect(pc.killProcess(70002, false)).rejects.toMatchObject({ code: "EIO" });
  });
});

describe("killProcess (Windows)", () => {
  it("uses System32 taskkill with /T, adds /F only when forced, minimal env", async () => {
    const { calls, deps, pc } = fixture({ windows: true });
    await pc.killProcess(70001, false);
    expect(calls[0].slice(1, 3)).toEqual(["C:\\Windows\\System32\\taskkill.exe", ["/PID", "70001", "/T"]]);
    expect(calls[0][3]).toMatchObject({ timeout: 5000, env: { SystemRoot: "C:\\Windows" } });
    expect(deps.resolveTrustedUnixBinary).not.toHaveBeenCalled();

    deps.execFile = vi.fn((c, a, o, cb) => { calls.push(["execFile", c, a, o]); cb(null, "", ""); });
    deps.processKill = vi.fn((pid, sig) => { if (sig === 0) throw errno("ESRCH"); });
    await pc.killProcess(70001, true);
    expect(calls.at(-1)[2]).toEqual(["/PID", "70001", "/T", "/F"]);
  });

  it("refuses taskkill when the start identity changed", async () => {
    const { deps, pc } = fixture({ windows: true, starts: { 70001: "new" } });
    await expect(pc.killProcess(70001, true, null, "old")).rejects.toMatchObject({
      code: "MITM_PROCESS_IDENTITY_CHANGED"
    });
    expect(deps.execFile).not.toHaveBeenCalled();
  });
});
