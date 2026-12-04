/**
 * Late completion of a retired tunnel child after a provider switch.
 *
 * Contract: once a tunnel is released, nothing its child emits afterwards (URL,
 * `error`, `exit`, `close`) may change the status, URL, settings or process
 * ownership of whichever tunnel is active now. Releasing again is a no-op, and
 * must not change how a later child's own exit is reported.
 *
 * Production behavior pinned (src/lib/tunnel/cloudflare/cloudflared.js): only the
 * child that still owns the module handle clears the handle and the PID file on
 * exit, and a deliberate kill marks that one child, not the module. So a replaced
 * child's late exit leaves its replacement owned, and a release with no child
 * does not hide the next child's crash. Both the quick (`spawnQuickTunnel`) and
 * named (`spawnCloudflared`) exit paths follow this.
 *
 * Real code under test: the tunnel index, both provider adapters, both managers,
 * `cloudflared.js`, `tailscale.js`, the PID store and the state file. Faked at
 * the boundary: subprocesses (inert EventEmitters whose events the test emits),
 * `/proc`, process signals, `fetch`, DNS, settings storage and the MITM sudo
 * helpers. The data directory is a throwaway temp directory. No daemon, socket,
 * subprocess or network is used.
 */
import { EventEmitter } from "node:events";
import nodeFs from "node:fs";
import nodeOs from "node:os";
import nodePath from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const harness = vi.hoisted(() => ({
  dataDir: "",
  settings: {},
  children: [],
  alive: new Set(),
  funnelResets: 0,
  nextPid: 700_000,
}));

const SYSTEM_SOCKET = "/var/run/tailscale/tailscaled.sock";
const PORT = 20128;
const RELAY = "https://relay.example";
const NODE_STATUS = JSON.stringify({
  BackendState: "Running",
  Self: { Online: true, DNSName: "node.example.ts.net." },
});
const FUNNEL_STATUS = JSON.stringify({ AllowFunnel: { "node.example.ts.net:443": true } });
const FUNNEL_URL = "https://node.example.ts.net";
const quickUrl = (name) => `https://${name}.trycloudflare.com`;
const FOREIGN_SECRET = "synthetic-foreign-secret";
const NAMED_TOKEN = "synthetic-named-tunnel-token";
const NAMED_CONNECTED = "INF Registered tunnel connection\n".repeat(4);

vi.mock("fs", async (importOriginal) => {
  const real = await importOriginal();
  const procPid = (file, leaf) => Number(new RegExp(`^/proc/(\\d+)/${leaf}$`).exec(String(file))?.[1]);
  const fs = {
    ...real.default,
    existsSync: (file) => (file === SYSTEM_SOCKET ? false : real.existsSync(file)),
    realpathSync: (file, ...rest) => (procPid(file, "exe") ? "/synthetic/cloudflared" : real.realpathSync(file, ...rest)),
    // The command line is the fake child's own argv, so ownership checks see
    // a named tunnel (`tunnel run --token`) differently from a quick one.
    readFileSync: (file, ...rest) => {
      const pid = procPid(file, "cmdline");
      if (!pid) return real.readFileSync(file, ...rest);
      const child = harness.children.find((candidate) => candidate.pid === pid);
      return ["cloudflared", ...(child?.args ?? [])].join("\0") + "\0";
    },
  };
  return { ...fs, default: fs };
});
vi.mock("os", async (importOriginal) => {
  const real = await importOriginal();
  const os = { ...real.default, platform: () => "linux", arch: () => "x64" };
  return { ...os, default: os };
});
vi.mock("child_process", async () => {
  const { EventEmitter: Emitter } = await import("node:events");

  function output(command) {
    if (command.startsWith("pgrep")) return "1 tailscaled --tun=userspace-networking";
    if (command.includes("funnel --bg reset")) {
      harness.funnelResets += 1;
      return "";
    }
    if (command.includes("funnel status --json")) return FUNNEL_STATUS;
    if (command.includes("status --json")) return NODE_STATUS;
    return "";
  }

  return {
    spawn: vi.fn((command, args, options) => {
      const child = new Emitter();
      harness.nextPid += 1;
      Object.assign(child, {
        pid: harness.nextPid,
        command,
        args,
        options,
        stdout: new Emitter(),
        stderr: new Emitter(),
        unref: () => {},
        // Signals are recorded only. The test decides when `exit` arrives.
        kill: vi.fn(() => harness.alive.delete(child.pid)),
      });
      harness.children.push(child);
      harness.alive.add(child.pid);
      return child;
    }),
    execSync: vi.fn((command) => output(String(command))),
    execFileSync: vi.fn(() => ""),
    exec: vi.fn((command, options, callback) => {
      const done = typeof options === "function" ? options : callback;
      queueMicrotask(() => done(null, { stdout: output(String(command)), stderr: "" }));
    }),
  };
});
vi.mock("https", () => ({ default: { get: () => { throw new Error("download attempted in test"); } } }));
vi.mock("@/lib/dataDir.js", () => ({
  get DATA_DIR() {
    return harness.dataDir;
  },
}));
vi.mock("@/lib/tunnel/shared/dnsResolver.js", () => ({ resolveDns: async () => true }));
vi.mock("@/lib/localDb", () => ({
  getSettings: async () => ({ ...harness.settings }),
  updateSettings: async (patch) => {
    Object.assign(harness.settings, patch);
  },
}));
vi.mock("@/mitm/manager", () => ({
  getCachedPassword: () => "",
  loadEncryptedPassword: async () => {},
  initDbHooks: () => {},
}));
vi.mock("@/mitm/dns/dnsConfig", () => ({ execWithPassword: async () => { throw new Error("sudo attempted in test"); } }));

let tunnel;
let cloudflared;
let cloudflare;
let tailscale;
let fetchCalls;
let logs;
let onUnexpectedExit;
let signals;

/** Drain promise reactions and queued callbacks without real time passing. */
async function settle() {
  for (let turn = 0; turn < 5; turn += 1) await new Promise((resolve) => setImmediate(resolve));
}

async function childAt(index) {
  await vi.waitFor(() => expect(harness.children.length).toBeGreaterThan(index));
  return harness.children[index];
}

function emitUrl(child, name, stream = "stderr") {
  child[stream].emit("data", Buffer.from(`INF | ${quickUrl(name)} |\n`));
}

function emitExit(child, code, signal) {
  harness.alive.delete(child.pid);
  child.emit("exit", code, signal);
  child.emit("close", code, signal);
}

async function startCloudflare(name) {
  const index = harness.children.length;
  const pending = cloudflare.enable(PORT);
  const child = await childAt(index);
  expect(child.args.slice(0, 3)).toEqual(["tunnel", "--url", `http://127.0.0.1:${PORT}`]);
  emitUrl(child, name);
  await expect(pending).resolves.toMatchObject({ success: true, tunnelUrl: quickUrl(name) });
  return child;
}

async function startTailscale() {
  const index = harness.children.length;
  const pending = tailscale.enable(PORT);
  const child = await childAt(index);
  expect(child.args.slice(-3)).toEqual(["funnel", "--bg", `${PORT}`]);
  child.stdout.emit("data", Buffer.from("Available on the internet:\n"));
  await expect(pending).resolves.toMatchObject({ success: true, tunnelUrl: FUNNEL_URL });
  return child;
}

function dataFile(...parts) {
  const file = nodePath.join(harness.dataDir, ...parts);
  return nodeFs.existsSync(file) ? nodeFs.readFileSync(file, "utf8") : null;
}

/** Everything an operator can observe about both providers. */
async function observe() {
  return {
    cloudflare: await cloudflare.getStatus(),
    tailscale: await tailscale.getStatus(),
    settings: { ...harness.settings },
    state: dataFile("tunnel", "state.json"),
    pid: dataFile("tunnel", "cloudflared.pid"),
    relayCalls: fetchCalls.filter(([url]) => url.startsWith(`${RELAY}/api/`)).length,
    funnelResets: harness.funnelResets,
  };
}

/**
 * The relay ownership secret and an unrelated auth key stay out of logs, status,
 * settings, child argv and the environment built for cloudflared.
 */
async function expectSecretsContained() {
  const { ownershipSecret } = JSON.parse(dataFile("tunnel", "state.json"));
  expect(ownershipSecret).toMatch(/^[0-9a-f]{64}$/);
  const exposed = JSON.stringify([
    logs,
    await cloudflare.getStatus(),
    await tailscale.getStatus(),
    harness.settings,
    harness.children.map((child) => [child.command, child.args, child.options.env]),
  ]);
  expect(exposed).not.toContain(ownershipSecret);
  expect(exposed).not.toContain(FOREIGN_SECRET);
}

beforeEach(async () => {
  vi.resetModules();
  harness.dataDir = nodeFs.mkdtempSync(nodePath.join(nodeOs.tmpdir(), "tunnel-late-exit-"));
  harness.settings = {};
  harness.children = [];
  harness.alive = new Set();
  harness.funnelResets = 0;

  vi.stubEnv("TUNNEL_WORKER_URL", RELAY);
  vi.stubEnv("TAILSCALE_AUTHKEY", FOREIGN_SECRET);

  const bin = nodePath.join(harness.dataDir, "bin");
  nodeFs.mkdirSync(bin, { recursive: true });
  const binary = Buffer.alloc(1024 * 1024);
  Buffer.from("7f454c46", "hex").copy(binary);
  nodeFs.writeFileSync(nodePath.join(bin, "cloudflared"), binary);
  nodeFs.writeFileSync(nodePath.join(bin, "tailscale"), "");

  fetchCalls = [];
  vi.stubGlobal("fetch", async (url, init) => {
    fetchCalls.push([String(url), init]);
    return { ok: true };
  });

  signals = [];
  vi.spyOn(process, "kill").mockImplementation((pid, signal) => {
    if (!harness.alive.has(pid)) throw Object.assign(new Error("kill ESRCH"), { code: "ESRCH" });
    if (signal !== 0) {
      signals.push(pid);
      harness.alive.delete(pid);
    }
    return true;
  });

  logs = [];
  for (const method of ["log", "warn", "error"]) {
    vi.spyOn(console, method).mockImplementation((...args) => logs.push(args.map(String).join(" ")));
  }

  tunnel = await import("@/lib/tunnel");
  cloudflared = await import("@/lib/tunnel/cloudflare/cloudflared.js");
  nodeFs.writeFileSync(nodePath.join(bin, ".cloudflared-version"), `${cloudflared.CLOUDFLARED_VERSION}\n`);
  cloudflare = tunnel.getTunnelProvider("cloudflare");
  tailscale = tunnel.getTunnelProvider("tailscale");
  onUnexpectedExit = vi.fn();
  tunnel.setTunnelUnexpectedExitCallback(onUnexpectedExit);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  nodeFs.rmSync(harness.dataDir, { recursive: true, force: true });
});

describe("retired tunnel child after a provider switch", () => {
  it("keeps Tailscale active when the released quick tunnel reports a URL, error, exit and close", async () => {
    const retired = await startCloudflare("first");
    await expect(cloudflare.disable()).resolves.toEqual({ success: true });
    expect(retired.kill).toHaveBeenCalledOnce();
    await startTailscale();
    const active = await observe();
    expect(active.tailscale).toMatchObject({ enabled: true, running: true, tunnelUrl: FUNNEL_URL });
    expect(active.cloudflare).toMatchObject({ enabled: false, running: false, tunnelUrl: "" });

    emitUrl(retired, "late");
    emitUrl(retired, "later", "stdout");
    retired.emit("error", new Error("late child error"));
    emitExit(retired, null, "SIGTERM");
    emitExit(retired, null, "SIGTERM");
    await settle();

    expect(await observe()).toEqual(active);
    expect(onUnexpectedExit).not.toHaveBeenCalled();

    // Releasing the already released provider again touches neither tunnel.
    await expect(cloudflare.disable()).resolves.toEqual({ success: true });
    await expect(cloudflare.disable()).resolves.toEqual({ success: true });
    expect(await observe()).toEqual(active);
    expect(retired.kill).toHaveBeenCalledOnce();
    expect(signals).toEqual([]);
    await expectSecretsContained();

    await expect(tailscale.disable()).resolves.toEqual({ success: true });
    const released = await observe();
    await expect(tailscale.disable()).resolves.toEqual({ success: true });
    // The funnel reset command may run again; nothing observable changes.
    expect({ ...(await observe()), funnelResets: released.funnelResets }).toEqual(released);
    expect(released.tailscale).toMatchObject({ enabled: false, running: false, tunnelUrl: "" });
    expect([cloudflare.isReconnecting(), tailscale.isReconnecting()]).toEqual([false, false]);
  });

  it("keeps Cloudflare active when a cancelled funnel command completes after the switch", async () => {
    const enabling = tailscale.enable(PORT);
    const cancelled = expect(enabling).rejects.toThrow("tailscale cancelled");
    const funnel = await childAt(0);
    // Disable waits behind the in-flight command; Cloudflare does not.
    const releases = [tailscale.disable(), tailscale.disable()];
    await startCloudflare("active");
    const active = await observe();
    expect(active.cloudflare).toMatchObject({ enabled: true, running: true, tunnelUrl: quickUrl("active") });

    funnel.stdout.emit("data", Buffer.from("Available on the internet:\n"));
    await cancelled;
    await expect(Promise.all(releases)).resolves.toEqual([{ success: true }, { success: true }]);
    funnel.stderr.emit("data", Buffer.from("late output\n"));
    funnel.emit("error", new Error("late child error"));
    emitExit(funnel, 1, null);
    await settle();

    const after = await observe();
    expect(after.cloudflare).toEqual(active.cloudflare);
    expect(after.tailscale).toMatchObject({ enabled: false, running: false, tunnelUrl: "" });
    expect(after.settings).toMatchObject({
      tunnelEnabled: true,
      tunnelUrl: quickUrl("active"),
      tailscaleEnabled: false,
      tailscaleUrl: "",
    });
    expect([after.state, after.pid, after.relayCalls]).toEqual([active.state, active.pid, active.relayCalls]);
    expect(onUnexpectedExit).not.toHaveBeenCalled();
    await expectSecretsContained();
  });

  it("keeps the replacement quick tunnel owned when the replaced child exits after switching back", async () => {
    const retired = await startCloudflare("first");
    await cloudflare.disable();
    await startTailscale();
    await tailscale.disable();
    const replacement = await startCloudflare("second");
    const active = await observe();
    expect(active.cloudflare).toMatchObject({ enabled: true, running: true, tunnelUrl: quickUrl("second") });
    expect(active.pid).toBe(String(replacement.pid));

    emitUrl(retired, "late");
    emitExit(retired, null, "SIGTERM");
    await settle();

    expect(onUnexpectedExit).not.toHaveBeenCalled();
    // Soft, so one run reports the whole effect: PID record, status and handle.
    const after = await observe();
    expect.soft(after.pid, "PID record of the replacement child").toBe(String(replacement.pid));
    expect.soft(after.cloudflare.running, "replacement still reported running").toBe(true);
    expect.soft(after.cloudflare.enabled, "replacement still reported enabled").toBe(true);
    expect.soft(after.cloudflare.tunnelUrl).toBe(quickUrl("second"));
    expect.soft(after.settings).toEqual(active.settings);
    await cloudflare.disable();
    expect.soft(replacement.kill, "release signals the replacement through its handle").toHaveBeenCalledOnce();
  });

  it("reports the active child's own crash after releases that had no child to release", async () => {
    // Enable's own pre-spawn cleanup is also a release with no child.
    await cloudflare.disable();
    await cloudflare.disable();
    const active = await startCloudflare("only");

    emitExit(active, 1, null);
    await settle();

    expect((await cloudflare.getStatus()).running).toBe(false);
    expect(onUnexpectedExit, "unexpected exit of the active child").toHaveBeenCalledOnce();
  });
  it("keeps a quick tunnel owned when the named tunnel it replaced exits late", async () => {
    // A release with no child, then a connected named tunnel crashing: reported.
    await cloudflare.disable();
    const onNamedExit = vi.fn();
    cloudflared.setUnexpectedExitHandler(onNamedExit);
    const crashing = cloudflared.spawnCloudflared(NAMED_TOKEN);
    const crashed = await childAt(0);
    expect(crashed.args.slice(0, 2)).toEqual(["tunnel", "run"]);
    crashed.stderr.emit("data", Buffer.from(NAMED_CONNECTED));
    await expect(crashing).resolves.toBe(crashed);
    expect(dataFile("tunnel", "cloudflared.pid")).toBe(String(crashed.pid));
    emitExit(crashed, 1, null);
    await settle();
    expect(onNamedExit, "named tunnel crash after a childless release").toHaveBeenCalledOnce();
    expect(dataFile("tunnel", "cloudflared.pid")).toBe(null);

    // A second named tunnel is replaced by a quick tunnel, then exits late.
    const replacing = cloudflared.spawnCloudflared(NAMED_TOKEN);
    const replaced = await childAt(1);
    replaced.stdout.emit("data", Buffer.from(NAMED_CONNECTED));
    await expect(replacing).resolves.toBe(replaced);
    const quick = await startCloudflare("quick");
    const active = await observe();
    expect(active.cloudflare).toMatchObject({ enabled: true, running: true, tunnelUrl: quickUrl("quick") });
    expect(active.pid).toBe(String(quick.pid));

    replaced.emit("error", new Error("late named error"));
    emitExit(replaced, 0, null);
    await settle();

    expect(await observe()).toEqual(active);
    expect(onNamedExit).toHaveBeenCalledOnce();
    expect(onUnexpectedExit).not.toHaveBeenCalled();
    // The named token is argv by design; it must not reach logs, status or settings.
    expect(JSON.stringify([logs, active.cloudflare, active.tailscale, harness.settings])).not.toContain(NAMED_TOKEN);
    await expectSecretsContained();

    await expect(cloudflare.disable()).resolves.toEqual({ success: true });
    expect(quick.kill, "release signals the quick tunnel through its handle").toHaveBeenCalledOnce();
    expect((await observe()).pid).toBe(null);
  });
});
