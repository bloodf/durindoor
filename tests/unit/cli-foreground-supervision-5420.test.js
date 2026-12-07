import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";

// Read source only. Every require used by the entrypoint is intercepted before
// main boots; no real CLI/server, process query, signal, socket or config write.
const source = fs.readFileSync(new URL("../../cli/cli.js", import.meta.url), "utf8");
const policySource = fs.readFileSync(new URL("../../cli/src/lib/foregroundSupervision.js", import.meta.url), "utf8");
const scannerSource = fs.readFileSync(new URL("../../cli/src/lib/processScan.js", import.meta.url), "utf8");
const handoffSource = fs.readFileSync(new URL("../../cli/src/cli/workerExit.js", import.meta.url), "utf8");
// The real launcher modules cli.js wires; evaluated in the same VM sandbox.
const launcherSources = Object.fromEntries(["launcherArgs", "launcherSpinner", "launcherEnvironment", "launcherUpdateCheck", "portListener"]
  .map(name => [`./src/cli/${name}`, fs.readFileSync(new URL(`../../cli/src/cli/${name}.js`, import.meta.url), "utf8")]));
async function flush() { for (let i = 0; i < 20; i++) await Promise.resolve(); }
function boot({ platform = "linux", args = ["--foreground"], stale = false,
  cleanup = true, owned = true, identity = true, spawnThrows = false, portFree = true } = {}) {
  const state = { stale, cleanup, owned, identity, spawnThrows };
  const effects = [];
  const children = [];
  const timers = new Set();
  const proc = new EventEmitter();
  Object.assign(proc, { platform, execPath: "/mock/node", env: { TRAY_MODE: "1" },
    stdin: { isTTY: false }, stdout: { isTTY: false }, pid: 100,
    exit: vi.fn(), kill: vi.fn((pid, signal) => effects.push(["kill", pid, signal])) });
  const output = { log: vi.fn(), error: vi.fn() };
  const spawn = vi.fn((command, argv, options) => {
    effects.push(["spawn", options.env.DURINDOOR_FOREGROUND_CLEANUP_ONLY]);
    if (state.spawnThrows) throw new Error("fixture spawn failed");
    const child = new EventEmitter();
    Object.assign(child, { pid: 4000 + children.length, exitCode: null, signalCode: null });
    child.finish = (code, signal = null) => {
      child.exitCode = code; child.signalCode = signal;
      child.emit("exit", code, signal); child.emit("close", code, signal);
    };
    children.push(child);
    return child;
  });
  const stop = vi.fn(() => { effects.push(["cleanup", state.cleanup]); return state.cleanup; });
  let scan;
  const http = { request: vi.fn((options, callback) => {
    const request = new EventEmitter();
    request.end = () => queueMicrotask(() => {
      const res = new EventEmitter();
      res.statusCode = 200;
      res.headers = { "x-durindoor-worker-nonce": state.identity ? "01".repeat(24) : "wrong" };
      res.resume = () => {};
      effects.push(["identity", options.path]);
      callback(res); res.emit("end");
    });
    return request;
  }) };
  let now = 0;
  const shared = { console: output, process: proc, Buffer, URL, Promise,
    Date: { now: () => (now += 31_000) },
    setTimeout: (fn) => { timers.add(fn); return fn; }, clearTimeout: fn => timers.delete(fn),
    setInterval: (fn) => { timers.add(fn); return fn; }, clearInterval: fn => timers.delete(fn) };
  function evaluate(body, requireImpl, dirname = "/mock/durindoor/cli") {
    const module = { exports: {} };
    vm.runInNewContext(body.replace(/^#![^\n]*\n/, ""), {
      ...shared, module, exports: module.exports, require: requireImpl, __dirname: dirname,
    });
    return module.exports;
  }
  // Real canonical scanner, including table parsing and live-PID revalidation.
  // Its OS reads are synthetic and never leave this VM.
  const workerCommand = platform === "win32"
    ? "9router next-server /mock/durindoor/cli/app/worker.js"
    : "9router next-server";
  const liveCommand = () => state.owned ? workerCommand : "/foreign/editor";
  const scanner = evaluate(scannerSource, name => {
    if (name === "path") return path;
    if (name === "fs") return {
      readFileSync: file => file.endsWith("/status") ? "PPid: 1\n" : liveCommand().replaceAll(" ", "\0"),
      readlinkSync: () => "/mock/durindoor/cli/app", realpathSync: file => file,
    };
    if (name === "child_process") return {
      execSync: command => {
        if (command.includes("ParentProcessId")) return "1";
        if (command.includes("-Filter")) return liveCommand();
        if (platform === "win32") return JSON.stringify(children.map(c => ({
          ProcessId: c.pid, CommandLine: workerCommand,
        })));
        return children.map(c => `${c.pid} ${workerCommand}`).join("\n");
      },
    };
    throw new Error(`Unmocked scanner require ${name}`);
  });
  scan = vi.fn(options => { effects.push(["scan"]); return scanner.collectAppPids(options); });
  const policy = evaluate(policySource, name => { throw new Error(`Unexpected policy require ${name}`); });
  const handoff = evaluate(handoffSource, () => { throw new Error("Unexpected handoff dependency"); });
  const launcherModules = Object.fromEntries(Object.entries(launcherSources)
    .map(([name, body]) => [name, evaluate(body, dep => { throw new Error(`Unexpected launcher dependency ${dep}`); })]));
  const ui = vi.fn(() => { throw new Error("UI forbidden"); });
  const files = { existsSync: vi.fn(file => file.endsWith("custom-server.js") ||
    (state.stale && (file.endsWith(".mitm.pid") || file.endsWith("redirect.json")))) };
  const modules = {
    child_process: { spawn, exec: ui, execSync: ui }, path, fs: files, http, https: { get: ui },
    crypto: { randomBytes: () => Buffer.alloc(24, 1) }, os: { totalmem: () => 1 },
    "./package.json": { name: "durindoor", version: "0.0.0" },
    "../src/lib/startup/listenConfig.cjs": { DEFAULT_CLI_HOST: "0.0.0.0", DEFAULT_SERVER_PORT: 20128,
      resolveListenConfig: ({ port, host }) => ({ port: port || 20128, host }) },
    "./src/cli/mitmManagerStop": { stopMitmViaManagerSync: stop },
    "./src/cli/appDataDir": { getAppDataDir: () => "/mock/private/data", getGlobalMitmStateDir: () => "/mock/private/global" },
    "./src/cli/waitServerReady": { waitServerReady: ui },
    "./src/cli/host": { getProbeHost: () => "127.0.0.1", getDisplayHost: () => "localhost" },
    "./src/cli/utils/launcherProcess": { canBindLauncherPort: async () => portFree },
    "./src/lib/processScan": { collectAppPids: scan, killAppPids: ui, portOccupantToKill: ui },
    "./src/cli/workerExit": handoff, "./src/lib/foregroundSupervision": policy,
    ...launcherModules,
    "./hooks/sqliteRuntime": { ensureSqliteRuntime: vi.fn(), buildEnvWithRuntime: env => env },
    "./hooks/nodeFlags": { buildNodeArgs: entry => [entry] }, "./hooks/killByPidFile": { killByPidFile: ui },
    "/mock/durindoor/cli/app/src/shared/constants/processExitCodes.js": { INTENTIONAL_HANDOFF_EXIT_CODE: 75 },
  };
  const cli = evaluate(source, name => {
    if (!(name in modules)) throw new Error(`Unmocked require ${name}`);
    return modules[name];
  });
  // Real parseArgs and main, without executing require.main implicitly.
  if (args.includes("--tray") || args.includes("-t")) {
    expect(() => cli.parseArgs(args)).toThrow("cannot be combined");
  } else cli.main(args);
  return { proc, spawn, stop, scan, state, children, effects, output, timers, ui, http, cli };
}

describe.each(["linux", "win32"])("foreground actual launcher wiring on %s", platform => {
  it("inherits output, ignores stdin, isolates worker and never initializes UI", async () => {
    const run = boot({ platform }); await flush();
    expect(run.spawn).toHaveBeenCalledOnce();
    expect(run.spawn.mock.calls[0][2]).toMatchObject({ stdio: ["ignore", "inherit", "inherit"], detached: true });
    expect(run.proc.env.TRAY_MODE).toBeUndefined();
    expect(run.ui).not.toHaveBeenCalled();
    run.proc.emit("SIGINT"); run.proc.emit("SIGTERM"); await flush();
    expect(run.effects.map(e => e[0])).toEqual(["spawn", "identity", "cleanup", "scan", "kill"]);
    expect(run.proc.kill).toHaveBeenCalledExactlyOnceWith(4000, "SIGTERM");
    expect(run.proc.exit).not.toHaveBeenCalled();
    run.proc.emit("SIGTERM"); await flush();
    expect(run.proc.kill).toHaveBeenCalledOnce();
    run.children[0].finish(0); run.proc.emit("SIGHUP"); await flush();
    expect(run.proc.exit).toHaveBeenCalledExactlyOnceWith(0);
    expect(run.stop).toHaveBeenCalledOnce();
    expect(run.timers.size).toBe(0);
  });
  it.each([["--foreground", "--tray"], ["-t", "--foreground"]])("rejects tray conflict %j", (...args) => {
    expect(boot({ platform, args }).spawn).not.toHaveBeenCalled();
  });
  it("retains launcher and live worker on cleanup failure, then retries with status 1", async () => {
    const r = boot({ platform, cleanup: false }); await flush();
    r.proc.emit("SIGTERM"); await flush();
    expect(r.proc.kill).not.toHaveBeenCalled(); expect(r.proc.exit).not.toHaveBeenCalled();
    expect(r.timers.size).toBe(1); expect(r.proc.exitCode).toBe(1);
    r.state.cleanup = true; r.proc.emit("SIGTERM"); await flush();
    r.children[0].finish(0); expect(r.proc.exit).toHaveBeenCalledWith(1);
  });
  it("refuses stale/reused or foreign PID after manager cleanup", async () => {
    const r = boot({ platform, owned: false }); await flush();
    r.proc.emit("SIGINT"); await flush();
    expect(r.stop).toHaveBeenCalledOnce(); expect(r.scan).toHaveBeenCalledOnce();
    expect(r.proc.kill).not.toHaveBeenCalled(); expect(r.proc.exit).not.toHaveBeenCalled();
    expect(r.proc.exitCode).toBe(1);
  });
  it.each([[0, null], [7, null], [null, "SIGTERM"]])("unexpected close %s/%s exits 1 without serving restart", async (code, signal) => {
    const r = boot({ platform }); await flush(); r.children[0].finish(code, signal); await flush();
    expect(r.proc.exit).toHaveBeenCalledWith(1); expect(r.spawn).toHaveBeenCalledOnce();
    expect(r.proc.kill).not.toHaveBeenCalled();
  });
  it("accepts reserved handoff only without ownership", async () => {
    const r = boot({ platform }); await flush(); r.children[0].finish(75); await flush();
    expect(r.proc.exit).toHaveBeenCalledWith(0); expect(r.spawn).toHaveBeenCalledOnce();
  });
  it("rejects owned handoff and runs one verified cleanup-only recovery", async () => {
    const r = boot({ platform }); await flush(); r.state.stale = true;
    r.children[0].finish(75); await flush();
    expect(r.spawn).toHaveBeenCalledTimes(2);
    expect(r.spawn.mock.calls[1][1].slice(0, 2)).toEqual(["--require", "/mock/durindoor/cli/src/lib/foregroundSupervision.js"]);
    expect(r.spawn.mock.calls[1][2].env.DURINDOOR_FOREGROUND_CLEANUP_ONLY).toBe("1");
    expect(r.effects.map(e => e[0])).toEqual(["spawn", "spawn", "identity", "cleanup", "scan", "kill"]);
    r.children[1].finish(0); expect(r.proc.exit).toHaveBeenCalledWith(1);
    expect(r.output.error.mock.calls.flat().join(" ")).toContain("ONE identity-verified cleanup-only");
  });
  it("retains failed recovery and permits cleanup retry without a second recovery", async () => {
    const r = boot({ platform }); await flush(); r.state.stale = true; r.state.identity = false;
    r.children[0].finish(null, "SIGKILL"); await flush();
    expect(r.spawn).toHaveBeenCalledTimes(2); expect(r.stop).not.toHaveBeenCalled();
    expect(r.proc.kill).not.toHaveBeenCalled(); expect(r.proc.exit).not.toHaveBeenCalled();
    r.state.identity = true; r.proc.emit("SIGINT"); await flush();
    expect(r.proc.kill).toHaveBeenCalledWith(4001, "SIGTERM");
    r.children[1].finish(0); expect(r.proc.exit).toHaveBeenCalledWith(1);
  });
  it("retains state if the sole recovery worker also dies", async () => {
    const r = boot({ platform }); await flush(); r.state.stale = true; r.state.identity = false;
    r.children[0].finish(9); await flush(); r.children[1].finish(9); await flush();
    r.proc.emit("SIGTERM"); await flush();
    expect(r.spawn).toHaveBeenCalledTimes(2); expect(r.proc.exit).not.toHaveBeenCalled();
    expect(r.proc.exitCode).toBe(1); expect(r.timers.size).toBe(1);
  });
  it.each([true, false])("reports synchronous/asynchronous spawn failure (%s)", async synchronous => {
    const r = boot({ platform, spawnThrows: synchronous }); await flush();
    if (!synchronous) { r.children[0].emit("error", new Error("spawn ENOENT")); await flush(); }
    expect(r.proc.exit).toHaveBeenCalledWith(1); expect(r.proc.kill).not.toHaveBeenCalled();
  });
  it("ignores late events from the failed child after recovery starts", async () => {
    const r = boot({ platform }); await flush(); r.state.stale = true;
    r.children[0].emit("error", new Error("worker failure"));
    r.children[0].finish(1); await flush();
    expect(r.spawn).toHaveBeenCalledTimes(2);
    expect(r.proc.kill).toHaveBeenCalledExactlyOnceWith(4001, "SIGTERM");
    r.children[1].finish(0); expect(r.proc.exit).toHaveBeenCalledWith(1);
  });
  it("does not replace an initial cleanup-only worker after synchronous spawn failure", async () => {
    const r = boot({ platform, stale: true, cleanup: false, spawnThrows: true }); await flush();
    r.proc.emit("SIGTERM"); await flush();
    expect(r.spawn).toHaveBeenCalledOnce(); expect(r.proc.exit).not.toHaveBeenCalled();
    expect(r.proc.exitCode).toBe(1); expect(r.proc.kill).not.toHaveBeenCalled();
  });
  it("does not signal an occupied startup port", async () => {
    const r = boot({ platform, portFree: false }); await flush();
    expect(r.spawn).not.toHaveBeenCalled(); expect(r.proc.kill).not.toHaveBeenCalled(); expect(r.proc.exitCode).toBe(1);
  });
  it("uses only cleanup recovery when stale ownership cannot be cleared at startup", async () => {
    const r = boot({ platform, stale: true, cleanup: false }); await flush();
    expect(r.spawn).toHaveBeenCalledOnce();
    expect(r.spawn.mock.calls[0][2].env.DURINDOOR_FOREGROUND_CLEANUP_ONLY).toBe("1");
    expect(r.proc.exit).not.toHaveBeenCalled(); expect(r.proc.kill).not.toHaveBeenCalled();
  });
});

it("preloaded recovery gate denies inference, aliases and upgrades before dispatch", () => {
  class Server extends EventEmitter {}
  const process = { env: { DURINDOOR_FOREGROUND_CLEANUP_ONLY: "1" } };
  const module = { exports: {} };
  vm.runInNewContext(policySource, { process, module, require: name => {
    expect(name).toBe("http"); return { Server };
  } });
  const server = new Server(); const dispatch = vi.fn(); server.on("request", dispatch);
  for (const [method, url] of [["POST", "/v1/chat/completions"], ["POST", "/v1/responses"],
    ["POST", "/v1/messages"], ["POST", "/api/cli-tools/antigravity-mitm"],
    ["DELETE", "/api/cli-tools/antigravity-mitm?alias=1"], ["GET", "/%76%31/models"]]) {
    const res = { writeHead: vi.fn(), end: vi.fn() };
    server.emit("request", { method, url }, res);
    expect(res.writeHead).toHaveBeenCalledWith(503, expect.any(Object));
  }
  expect(dispatch).not.toHaveBeenCalled();
  for (const [method, url] of [["GET", "/api/health"], ["DELETE", "/api/cli-tools/antigravity-mitm"]])
    server.emit("request", { method, url }, {});
  expect(dispatch).toHaveBeenCalledTimes(2);
  for (const event of ["upgrade", "connect"]) {
    const socket = { destroy: vi.fn() }; server.emit(event, {}, socket); expect(socket.destroy).toHaveBeenCalledOnce();
  }
});
