import { EventEmitter } from "node:events";
import fs from "node:fs";
import path from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const OWNED_PID = 424242;
const NEXT_PID = 424243;
const OWNED_PORT = 8787;
const REQUESTED_PORT = 8791;

const fixtures = vi.hoisted(() => {
  const nodeFs = require("node:fs");
  const os = require("node:os");
  const nodePath = require("node:path");
  const root = nodeFs.mkdtempSync(nodePath.join(os.tmpdir(), "hr-own-5423-"));
  const realDir = nodePath.join(root, "real");
  const venvBin = nodePath.join(root, "headroom", "venv", "bin");
  const linkDir = nodePath.join(root, "links");
  nodeFs.mkdirSync(realDir, { recursive: true });
  nodeFs.mkdirSync(venvBin, { recursive: true });
  nodeFs.mkdirSync(linkDir, { recursive: true });
  const realHeadroom = nodePath.join(realDir, "headroom");
  const realPython = nodePath.join(realDir, "python3.14");
  nodeFs.writeFileSync(realHeadroom, "#!/usr/bin/env python3\n");
  nodeFs.writeFileSync(realPython, "");
  const venvHeadroom = nodePath.join(venvBin, "headroom");
  const pathLink = nodePath.join(linkDir, "headroom");
  nodeFs.symlinkSync(realHeadroom, venvHeadroom);
  nodeFs.symlinkSync(realHeadroom, pathLink);
  const calls = [];
  const record = (value, env) => {
    calls.push({ value: String(value), path: env?.PATH || "" });
  };
  const execSync = vi.fn((command) => {
    record(command);
    if (String(command).includes("headroom")) return Buffer.from(`${pathLink}\n`);
    throw new Error("not found");
  });
  const execFileSync = vi.fn((cmd, args = [], options) => {
    record([cmd, ...args].join(" "), options?.env);
    if ((cmd === "which" || cmd === "where") && args[0] === "headroom") return Buffer.from(`${pathLink}\n`);
    const error = new Error("not found");
    error.stdout = Buffer.from("");
    error.stderr = Buffer.from("");
    throw error;
  });
  return {
    root,
    realHeadroom,
    realPython,
    pathLink,
    calls,
    spawn: vi.fn(),
    execSync,
    execFileSync,
    execFile: vi.fn(),
    getSettings: vi.fn(async () => ({ headroomUrl: `http://127.0.0.1:${REQUESTED_PORT}` })),
  };
});

vi.mock("node:child_process", () => ({
  spawn: fixtures.spawn,
  execSync: fixtures.execSync,
  execFileSync: fixtures.execFileSync,
  execFile: fixtures.execFile,
}));
vi.mock("child_process", () => ({
  spawn: fixtures.spawn,
  execSync: fixtures.execSync,
  execFileSync: fixtures.execFileSync,
  execFile: fixtures.execFile,
}));
vi.mock("@/lib/dataDir.js", () => ({ DATA_DIR: fixtures.root }));
vi.mock("@/lib/localDb", () => ({ getSettings: fixtures.getSettings }));
vi.mock("@/dashboardGuard", () => ({ isOperatorRequest: async () => true }));
vi.mock("next/server", () => ({
  NextResponse: class NextResponse extends Response {
    static json(body, init) {
      return Response.json(body, init);
    }
  },
}));

import { findPython310, getInstalledHeadroomExtras, parsePortFromUrl, resolveHeadroomExecutable } from "../../src/lib/headroom/detect.js";
import { describeExternalInstall } from "../../src/lib/headroom/pythonEnv.js";
import { __test__, restartHeadroomProxy, startHeadroomProxy, stopHeadroomProxy } from "../../src/lib/headroom/process.js";
import { POST as startPost } from "../../src/app/api/headroom/start/route.js";
import { POST as stopPost } from "../../src/app/api/headroom/stop/route.js";
import { GET as statusGet } from "../../src/app/api/headroom/status/route.js";
import { POST as restartPost } from "../../src/app/api/headroom/restart/route.js";

const pidFile = path.join(fixtures.root, "headroom", "proxy.pid");
const alive = new Set();

function assertNoListenerProbe() {
  const text = fixtures.calls.map((call) => call.value).join("\n");
  expect(text).not.toMatch(/lsof|netstat|\bwmic\b|Get-CimInstance|ps -p /);
}

function ownedChild(pid) {
  const child = new EventEmitter();
  child.pid = pid;
  child.unref = vi.fn();
  child.kill = vi.fn((signal) => {
    if (signal === "SIGTERM" || signal === "SIGKILL") alive.delete(pid);
    return true;
  });
  alive.add(pid);
  return child;
}

async function started(pending) {
  await vi.advanceTimersByTimeAsync(8000);
  return pending;
}

beforeEach(() => {
  alive.clear();
  fixtures.calls.length = 0;
  fixtures.spawn.mockReset();
  fixtures.getSettings.mockReset();
  fixtures.getSettings.mockResolvedValue({ headroomUrl: `http://127.0.0.1:${REQUESTED_PORT}` });
  __test__.resetOwnership();
  fs.rmSync(pidFile, { force: true });
  vi.spyOn(process, "kill").mockImplementation((pid, signal) => {
    if (signal === 0) {
      if (!alive.has(pid)) {
        const error = new Error("ESRCH");
        error.code = "ESRCH";
        throw error;
      }
      return true;
    }
    throw new Error(`refused process.kill ${signal} ${pid}`);
  });
  vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 503 })));
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  assertNoListenerProbe();
});

afterAll(() => {
  fs.rmSync(fixtures.root, { recursive: true, force: true });
});

describe("headroom symlink identity (#5423)", () => {
  it("uses the interpreter beside the resolved console script", () => {
    expect(resolveHeadroomExecutable(path.join(fixtures.root, "headroom", "venv", "bin", "headroom"))).toBe(fixtures.realHeadroom);
    expect(findPython310()).toBe(fixtures.realPython);
    expect(fixtures.execFileSync).not.toHaveBeenCalled();
    expect(fixtures.spawn).not.toHaveBeenCalled();
  });

  it("treats a PATH symlink to the managed executable as the same install", () => {
    expect(describeExternalInstall()).toBeNull();
    expect(fixtures.spawn).not.toHaveBeenCalled();
  });

  it("keeps the Python 3.14 framework directory on the probe PATH", () => {
    getInstalledHeadroomExtras(path.join(fixtures.root, "missing-python"));
    expect(fixtures.calls.some((call) => call.path.includes("Python.framework/Versions/3.14/bin"))).toBe(true);
  });
});

describe("requested Headroom port (#5423)", () => {
  it("keeps a missing URL port on 8787", () => {
    expect(parsePortFromUrl("http://127.0.0.1:8791")).toBe(8791);
    expect(parsePortFromUrl("http://localhost")).toBe(8787);
    expect(parsePortFromUrl("not-a-url")).toBe(8787);
  });

  it("refuses a requested port that does not match the owned child", async () => {
    fs.mkdirSync(path.dirname(pidFile), { recursive: true });
    fs.writeFileSync(pidFile, `${OWNED_PID}\n${OWNED_PORT}\n`);
    alive.add(OWNED_PID);

    await expect(startHeadroomProxy({ url: `http://127.0.0.1:${REQUESTED_PORT}`, port: REQUESTED_PORT })).rejects.toMatchObject({ code: "PORT_MISMATCH" });
    await expect(stopHeadroomProxy({ port: REQUESTED_PORT })).resolves.toEqual({ stopped: false, reason: "port_mismatch", pid: OWNED_PID });
    expect(fixtures.spawn).not.toHaveBeenCalled();
    expect(process.kill).not.toHaveBeenCalledWith(OWNED_PID, "SIGTERM");
    expect(process.kill).not.toHaveBeenCalledWith(OWNED_PID, "SIGKILL");
    expect(fs.readFileSync(pidFile, "utf8")).toContain(String(OWNED_PID));
  });

  it("does not adopt or signal a healthy listener it does not own", async () => {
    fetch.mockResolvedValue(new Response("ok"));

    await expect(startHeadroomProxy({ url: `http://127.0.0.1:${REQUESTED_PORT}`, port: REQUESTED_PORT })).resolves.toEqual({
      running: true,
      external: true,
      alreadyRunning: true,
    });
    await expect(restartHeadroomProxy({ url: `http://127.0.0.1:${REQUESTED_PORT}`, port: REQUESTED_PORT })).rejects.toMatchObject({ code: "FOREIGN_LISTENER" });
    await expect(stopHeadroomProxy({ port: REQUESTED_PORT })).resolves.toEqual({ stopped: false, reason: "not_running" });
    expect(fixtures.spawn).not.toHaveBeenCalled();
    expect(process.kill).not.toHaveBeenCalledWith(expect.any(Number), "SIGTERM");
  });
});

describe("owned Headroom lifecycle (#5423)", () => {
  it("starts, repeats, stops, and restarts only the owned child", async () => {
    vi.useFakeTimers();
    fixtures.spawn.mockReturnValueOnce(ownedChild(OWNED_PID));

    await expect(started(startHeadroomProxy({ port: REQUESTED_PORT }))).resolves.toMatchObject({ pid: OWNED_PID, alreadyRunning: false });
    expect(fs.readFileSync(pidFile, "utf8")).toContain(String(REQUESTED_PORT));
    await expect(startHeadroomProxy({ port: REQUESTED_PORT })).resolves.toMatchObject({ pid: OWNED_PID, alreadyRunning: true });
    expect(fixtures.spawn).toHaveBeenCalledTimes(1);

    await expect(stopHeadroomProxy({ port: REQUESTED_PORT })).resolves.toEqual({ stopped: true, pid: OWNED_PID });
    await expect(stopHeadroomProxy({ port: REQUESTED_PORT })).resolves.toEqual({ stopped: false, reason: "not_running" });
    expect(process.kill).not.toHaveBeenCalledWith(OWNED_PID, "SIGTERM");

    fixtures.spawn.mockReturnValueOnce(ownedChild(OWNED_PID));
    await expect(started(startHeadroomProxy({ port: REQUESTED_PORT }))).resolves.toMatchObject({ pid: OWNED_PID, alreadyRunning: false });
    fixtures.spawn.mockReturnValueOnce(ownedChild(NEXT_PID));
    await expect(started(restartHeadroomProxy({ url: `http://127.0.0.1:${REQUESTED_PORT}`, port: REQUESTED_PORT }))).resolves.toMatchObject({ pid: NEXT_PID, alreadyRunning: false });
    expect(alive.has(OWNED_PID)).toBe(false);
    expect(alive.has(NEXT_PID)).toBe(true);
  });

  it("clears the owned pid when startup exits", async () => {
    const child = ownedChild(OWNED_PID);
    fixtures.spawn.mockReturnValue(child);

    const pending = startHeadroomProxy({ port: REQUESTED_PORT });
    child.emit("exit", 1);

    await expect(pending).rejects.toMatchObject({ code: "EARLY_EXIT" });
    expect(fs.existsSync(pidFile)).toBe(false);
    expect(__test__.getManagedChild()).toBeNull();
    expect(process.kill).not.toHaveBeenCalledWith(OWNED_PID, "SIGTERM");
  });

  it("serves the routes for mismatch, foreign refusal, ownership, and repetition", async () => {
    vi.useFakeTimers();
    fs.mkdirSync(path.dirname(pidFile), { recursive: true });
    fs.writeFileSync(pidFile, `${OWNED_PID}\n${OWNED_PORT}\n`);
    alive.add(OWNED_PID);
    fixtures.getSettings.mockResolvedValue({ headroomUrl: `http://127.0.0.1:${REQUESTED_PORT}` });

    const mismatch = await startPost();
    expect(mismatch.status).toBe(409);
    await expect(mismatch.json()).resolves.toMatchObject({ diagnostic: { code: "PORT_MISMATCH" } });

    const stopMismatch = await stopPost();
    expect(stopMismatch.status).toBe(409);
    await expect(stopMismatch.json()).resolves.toMatchObject({ reason: "port_mismatch", pid: OWNED_PID });

    const statusMismatch = await statusGet(new Request("http://127.0.0.1/api/headroom/status"));
    expect(statusMismatch.status).toBe(200);
    await expect(statusMismatch.json()).resolves.toMatchObject({ managedPid: null });

    fixtures.getSettings.mockResolvedValue({ headroomUrl: `http://127.0.0.1:${OWNED_PORT}` });
    const statusOwned = await statusGet(new Request("http://127.0.0.1/api/headroom/status"));
    await expect(statusOwned.json()).resolves.toMatchObject({ managedPid: OWNED_PID });

    alive.delete(OWNED_PID);
    fs.rmSync(pidFile, { force: true });
    fetch.mockResolvedValue(new Response("ok"));
    fixtures.getSettings.mockResolvedValue({ headroomUrl: `http://127.0.0.1:${REQUESTED_PORT}` });
    const foreign = await startPost();
    expect(foreign.status).toBe(200);
    await expect(foreign.json()).resolves.toMatchObject({ success: true, external: true, alreadyRunning: true });
    const foreignRestart = await restartPost();
    expect(foreignRestart.status).toBe(409);
    await expect(foreignRestart.json()).resolves.toMatchObject({ diagnostic: { code: "FOREIGN_LISTENER" } });

    fetch.mockResolvedValue(new Response(null, { status: 503 }));
    fixtures.spawn.mockReturnValueOnce(ownedChild(OWNED_PID)).mockReturnValueOnce(ownedChild(NEXT_PID));
    const starting = startPost();
    await vi.advanceTimersByTimeAsync(8000);
    const startedResponse = await starting;
    expect(startedResponse.status).toBe(200);
    await expect(startedResponse.json()).resolves.toMatchObject({ success: true, pid: OWNED_PID, alreadyRunning: false });
    const repeated = await startPost();
    expect(repeated.status).toBe(200);
    await expect(repeated.json()).resolves.toMatchObject({ pid: OWNED_PID, alreadyRunning: true });
    const restarting = restartPost();
    await vi.advanceTimersByTimeAsync(8000);
    const restarted = await restarting;
    expect(restarted.status).toBe(200);
    await expect(restarted.json()).resolves.toMatchObject({ success: true, pid: NEXT_PID, alreadyRunning: false });

    fixtures.getSettings.mockResolvedValue({ headroomUrl: "http://example.test:8791" });
    const externalStop = await stopPost();
    expect(externalStop.status).toBe(400);
    await expect(externalStop.json()).resolves.toMatchObject({ diagnostic: { code: "EXTERNAL_PROXY" } });
    expect(alive.has(NEXT_PID)).toBe(true);
    expect(fixtures.spawn).toHaveBeenCalledTimes(2);
    expect(process.kill).not.toHaveBeenCalledWith(OWNED_PID, "SIGTERM");
    expect(process.kill).not.toHaveBeenCalledWith(NEXT_PID, "SIGTERM");
  });
});
