/**
 * #2827: a failing quick-tunnel URL observer must stay contained.
 *
 * Everything here is synthetic. The child is a bare EventEmitter, and the
 * filesystem, subprocess, network, PID store, signals and timeout timers are
 * all trapped. No tunnel is downloaded or started.
 */
import { EventEmitter } from "events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const harness = vi.hoisted(() => ({
  version: "",
  commands: new Map(),
  child: null,
  spawn: vi.fn(),
  execSync: vi.fn(),
  httpsGet: vi.fn(),
  savePid: vi.fn(),
  loadPid: vi.fn(),
  clearPid: vi.fn(),
}));

vi.mock("fs", () => {
  const fs = {
    existsSync: () => true,
    statSync: () => ({ size: 50 * 1024 * 1024 }),
    openSync: () => 7,
    readSync: (_fd, buffer) => Buffer.from("7f454c46", "hex").copy(buffer),
    closeSync: () => {},
    chmodSync: () => {},
    mkdirSync: () => {},
    unlinkSync: () => {},
    renameSync: () => {},
    mkdtempSync: () => "/synthetic/quick-config",
    writeFileSync: () => {},
    rmSync: () => {},
    realpathSync: () => "/synthetic/bin/cloudflared",
    readFileSync: (file) => {
      const pid = /^\/proc\/(\d+)\/cmdline$/.exec(String(file))?.[1];
      return pid ? harness.commands.get(Number(pid)) : harness.version;
    },
    createWriteStream: () => { throw new Error("download attempted in test"); },
  };
  return { default: fs, ...fs };
});
vi.mock("os", () => {
  const os = { platform: () => "linux", arch: () => "x64", tmpdir: () => "/synthetic/tmp" };
  return { default: os, ...os };
});
vi.mock("child_process", () => ({ spawn: harness.spawn, execSync: harness.execSync }));
vi.mock("https", () => ({ default: { get: harness.httpsGet } }));
vi.mock("@/lib/dataDir.js", () => ({ DATA_DIR: "/synthetic/data" }));
vi.mock("../../src/lib/tunnel/cloudflare/pid.js", () => ({
  savePid: harness.savePid,
  loadPid: harness.loadPid,
  clearPid: harness.clearPid,
}));

const OWNED_PID = 4242;
const SECRET = "synthetic-secret-do-not-log";
const FAILURE_REPORT = "[Tunnel] URL update callback failed";
const url = (name) => `https://${name}.trycloudflare.com`;

let cloudflared;
let processKill;
let warn;
let error;
let unhandled;
const recordUnhandled = (reason) => unhandled.push(reason);

/** Let promise reactions and Node's unhandled-rejection detection run. */
const settle = () => new Promise((resolve) => setImmediate(resolve));

function emitUrl(name, stream = "stderr") {
  harness.child[stream].emit("data", Buffer.from(`INF | ${url(name)} |\n`));
}

async function connect(onUrlUpdate) {
  const pending = cloudflared.spawnQuickTunnel(20128, onUrlUpdate);
  await settle();
  emitUrl("first");
  return pending;
}

/** An error whose every readable surface carries data that must not be logged. */
function sensitiveError() {
  const failure = new Error(`relay rejected ${url("second")} with ${SECRET}`);
  failure.cause = SECRET;
  return failure;
}

function expectSafeReports(count) {
  expect(warn.mock.calls).toEqual(Array.from({ length: count }, () => [FAILURE_REPORT]));
  expect(error).not.toHaveBeenCalled();
  expect(unhandled).toEqual([]);
}

beforeEach(async () => {
  vi.resetModules();
  vi.clearAllMocks();
  // Fake only the timeout timers; setImmediate stays real for settle().
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });

  const child = new EventEmitter();
  Object.assign(child, { pid: OWNED_PID, stdout: new EventEmitter(), stderr: new EventEmitter(), kill: vi.fn() });
  harness.child = child;
  harness.commands = new Map([[OWNED_PID, "cloudflared\0tunnel\0--url\0http://127.0.0.1:20128\0"]]);
  harness.spawn.mockReturnValue(child);
  harness.loadPid.mockReturnValue(null);

  processKill = vi.spyOn(process, "kill").mockImplementation(() => true);
  vi.spyOn(console, "log").mockImplementation(() => {});
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  error = vi.spyOn(console, "error").mockImplementation(() => {});
  unhandled = [];
  process.on("unhandledRejection", recordUnhandled);

  cloudflared = await import("../../src/lib/tunnel/cloudflare/cloudflared.js");
  harness.version = cloudflared.CLOUDFLARED_VERSION;
});

afterEach(() => {
  process.off("unhandledRejection", recordUnhandled);
  expect(harness.httpsGet).not.toHaveBeenCalled();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("quick-tunnel URL update callback containment (#2827)", () => {
  const failures = {
    "synchronous throw": () => { throw sensitiveError(); },
    "asynchronous rejection": async () => { throw sensitiveError(); },
    "rejecting thenable": () => ({ then: (_resolve, reject) => reject(sensitiveError()) }),
    "non-Error throw": () => { throw SECRET; },
    "undefined rejection": () => Promise.reject(undefined),
  };

  it.each(Object.entries(failures))("contains a %s and delivers the next notification", async (_label, fail) => {
    const onUrlUpdate = vi.fn().mockImplementationOnce(fail);
    const connection = await connect(onUrlUpdate);
    expect(connection).toEqual({ child: harness.child, tunnelUrl: url("first") });
    expect(onUrlUpdate).not.toHaveBeenCalled();

    expect(() => emitUrl("second")).not.toThrow();
    await settle();
    expectSafeReports(1);

    emitUrl("third", "stdout");
    await settle();
    expect(onUrlUpdate.mock.calls).toEqual([[url("second")], [url("third")]]);
    expectSafeReports(1);
  });

  it("stays silent for successful synchronous and asynchronous callbacks", async () => {
    const onUrlUpdate = vi.fn().mockReturnValueOnce(undefined).mockResolvedValueOnce("ok");
    await connect(onUrlUpdate);

    emitUrl("second");
    emitUrl("third");
    await settle();

    expect(onUrlUpdate.mock.calls).toEqual([[url("second")], [url("third")]]);
    expectSafeReports(0);
  });

  it("does not wait for a pending callback and reports its later rejection", async () => {
    let rejectFirst;
    const onUrlUpdate = vi.fn().mockImplementationOnce(() => new Promise((_resolve, reject) => { rejectFirst = reject; }));
    await connect(onUrlUpdate);

    emitUrl("second");
    emitUrl("third");
    expect(onUrlUpdate.mock.calls).toEqual([[url("second")], [url("third")]]);

    rejectFirst(sensitiveError());
    await settle();
    expectSafeReports(1);
  });

  it("keeps duplicate-URL semantics after a failure", async () => {
    const onUrlUpdate = vi.fn().mockRejectedValueOnce(sensitiveError());
    await connect(onUrlUpdate);

    emitUrl("first");
    emitUrl("second");
    await settle();
    emitUrl("second", "stdout");
    await settle();
    expect(onUrlUpdate.mock.calls).toEqual([[url("second")]]);

    // Only the last URL is deduplicated, so returning to an earlier one notifies.
    emitUrl("first");
    expect(onUrlUpdate.mock.calls).toEqual([[url("second")], [url("first")]]);
    expectSafeReports(1);
  });

  it("allows URL changes without a callback", async () => {
    await connect();
    expect(() => emitUrl("second")).not.toThrow();
    await settle();
    expectSafeReports(0);
  });

  it("leaves the live operation owned, killable and quiet on deliberate kill", async () => {
    const onExit = vi.fn();
    cloudflared.setUnexpectedExitHandler(onExit);
    await connect(vi.fn().mockRejectedValue(sensitiveError()));
    emitUrl("second");
    await settle();

    expect(harness.savePid.mock.calls).toEqual([[OWNED_PID]]);
    expect(harness.clearPid).not.toHaveBeenCalled();
    expect(harness.child.kill).not.toHaveBeenCalled();
    expect(processKill).not.toHaveBeenCalled();

    cloudflared.killCloudflared(20128);
    expect(harness.child.kill).toHaveBeenCalledTimes(1);
    harness.child.emit("exit", null, "SIGTERM");
    expect(onExit).not.toHaveBeenCalled();
    expectSafeReports(1);
  });

  it("still reports an unexpected exit of the owned child after a failure", async () => {
    const onExit = vi.fn();
    cloudflared.setUnexpectedExitHandler(onExit);
    await connect(() => { throw sensitiveError(); });
    emitUrl("second");

    harness.child.emit("exit", 1, null);

    expect(onExit).toHaveBeenCalledTimes(1);
    expect(harness.clearPid).toHaveBeenCalledTimes(1);
    expectSafeReports(1);
  });

  it("does not signal a child whose PID no longer belongs to a quick tunnel", async () => {
    await connect(vi.fn().mockRejectedValue(sensitiveError()));
    emitUrl("second");
    await settle();
    harness.commands.set(OWNED_PID, "unrelated\0--serve\0");

    cloudflared.killCloudflared(20128);

    expect(harness.child.kill).not.toHaveBeenCalled();
    expect(processKill.mock.calls).toEqual([[OWNED_PID, 0]]);
  });
});
