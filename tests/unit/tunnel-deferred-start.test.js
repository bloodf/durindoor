import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Physical-start contract: disable must win if it lands while cloudflared is
// still being prepared or while a Tailscale --bg command is still in flight.
// A newer enable keeps the funnel; stale cleanup must not reset it afterward.
// Process, filesystem, network, DNS, database, relay, and MITM edges below are
// inert fakes installed before either manager loads. Nothing here starts a
// binary, sends a signal, or touches host tunnel state.

const io = {
  spawn: vi.fn(),
  execSync: vi.fn(() => ""),
  httpsGet: vi.fn(() => {
    throw new Error("https blocked");
  }),
  lookup: vi.fn(() => {
    throw new Error("dns blocked");
  }),
  connect: vi.fn(() => {
    throw new Error("net blocked");
  }),
  fsEffects: [],
  version: "2026.11.1",
};

function hostMagic(buf) {
  if (process.platform === "win32") {
    buf[0] = 0x4d;
    buf[1] = 0x5a;
    return;
  }
  if (process.platform === "darwin") {
    buf[0] = 0xcf;
    buf[1] = 0xfa;
    buf[2] = 0xed;
    buf[3] = 0xfe;
    return;
  }
  buf[0] = 0x7f;
  buf[1] = 0x45;
  buf[2] = 0x4c;
  buf[3] = 0x46;
}

const fsMock = {
  existsSync: vi.fn((file) => {
    const name = String(file);
    if (name.endsWith(".tmp")) return false;
    return name.includes("/durindoor-test/data/bin");
  }),
  statSync: vi.fn(() => ({ size: 2 * 1024 * 1024 })),
  openSync: vi.fn(() => 3),
  readSync: vi.fn((_fd, buf) => {
    hostMagic(buf);
    return 4;
  }),
  closeSync: vi.fn(),
  chmodSync: vi.fn(),
  mkdirSync: vi.fn(),
  unlinkSync: vi.fn(),
  readFileSync: vi.fn((file) => (String(file).endsWith(".cloudflared-version") ? `${io.version}\n` : "")),
  writeFileSync: vi.fn((file) => {
    io.fsEffects.push(`write:${file}`);
  }),
  mkdtempSync: vi.fn((prefix) => {
    io.fsEffects.push(`mkdtemp:${prefix}`);
    return "/durindoor-test/quick";
  }),
  rmSync: vi.fn((file) => {
    io.fsEffects.push(`rm:${file}`);
  }),
  createWriteStream: vi.fn(() => {
    throw new Error("cloudflared download blocked");
  }),
  realpathSync: vi.fn((file) => String(file)),
};

vi.mock("fs", () => ({ default: fsMock, ...fsMock }));
vi.mock("node:fs", () => ({ default: fsMock, ...fsMock }));
vi.mock("child_process", () => ({
  execSync: (...args) => io.execSync(...args),
  spawn: (...args) => io.spawn(...args),
}));
vi.mock("node:child_process", () => ({
  execSync: (...args) => io.execSync(...args),
  spawn: (...args) => io.spawn(...args),
}));
vi.mock("https", () => ({
  default: { get: (...args) => io.httpsGet(...args) },
  get: (...args) => io.httpsGet(...args),
}));
vi.mock("node:https", () => ({
  default: { get: (...args) => io.httpsGet(...args) },
  get: (...args) => io.httpsGet(...args),
}));
vi.mock("dns", () => ({
  lookup: (...args) => io.lookup(...args),
  resolve: (...args) => io.lookup(...args),
  promises: { lookup: (...args) => io.lookup(...args) },
}));
vi.mock("node:dns", () => ({
  lookup: (...args) => io.lookup(...args),
  resolve: (...args) => io.lookup(...args),
  promises: { lookup: (...args) => io.lookup(...args) },
}));
vi.mock("net", () => ({ connect: (...args) => io.connect(...args) }));
vi.mock("node:net", () => ({ connect: (...args) => io.connect(...args) }));

vi.mock("@/lib/dataDir.js", () => ({
  DATA_DIR: "/durindoor-test/data",
  getDataDir: () => "/durindoor-test/data",
}));
vi.mock("@/lib/tunnel/cloudflare/pid.js", () => ({
  savePid: vi.fn(),
  loadPid: vi.fn(() => null),
  clearPid: vi.fn(),
}));

const loadState = vi.fn();
const saveState = vi.fn();
const generateShortId = vi.fn(() => "abc123");
vi.mock("@/lib/tunnel/shared/state.js", () => ({ loadState, saveState, generateShortId }));

const waitForCloudflareHealth = vi.fn(async () => "https://rabc123.relay.example");
const probeUrlAlive = vi.fn(async () => true);
vi.mock("@/lib/tunnel/cloudflare/healthCheck.js", () => ({
  waitForHealth: waitForCloudflareHealth,
  probeUrlAlive,
}));
vi.mock("@/lib/tunnel/cloudflare/config.js", () => ({ WORKER_URL: "https://relay.example" }));
const workerFetch = vi.fn(async () => ({ ok: true }));
vi.mock("@/lib/tunnel/cloudflare/workerFetch.js", () => ({ workerFetch }));

const getSettings = vi.fn(async () => ({ tunnelEnabled: false, tailscaleEnabled: false }));
const updateSettings = vi.fn(async () => {});
vi.mock("@/lib/localDb", () => ({ getSettings, updateSettings }));
vi.mock("@/shared/constants/config", () => ({ getAppPort: () => 20128 }));

const getCachedPassword = vi.fn(() => "");
const loadEncryptedPassword = vi.fn(async () => {});
const initDbHooks = vi.fn();
vi.mock("@/mitm/manager", () => ({ getCachedPassword, loadEncryptedPassword, initDbHooks }));

const startFunnel = vi.fn();
const stopFunnel = vi.fn();
vi.mock("@/lib/tunnel/tailscale/tailscale.js", () => ({
  startFunnel,
  stopFunnel,
  isTailscaleRunning: vi.fn(() => false),
  isTailscaleRunningStrict: vi.fn(async () => true),
  isTailscaleLoggedIn: vi.fn(() => true),
  isTailscaleLoggedInStrict: vi.fn(async () => true),
  isSystemDaemonRunning: vi.fn(() => false),
  getActualFunnelUrl: vi.fn(() => null),
  startLogin: vi.fn(async () => ({})),
  startDaemonWithPassword: vi.fn(async () => {}),
  provisionCert: vi.fn(async () => {}),
}));
vi.mock("@/lib/tunnel/tailscale/healthCheck.js", () => ({ waitForHealth: vi.fn(async () => true) }));

const { enableTunnel, disableTunnel, getTunnelService } = await import("@/lib/tunnel/cloudflare/manager.js");
const { CLOUDFLARED_VERSION, spawnQuickTunnel } = await import("@/lib/tunnel/cloudflare/cloudflared.js");
const { enableTailscale, disableTailscale, getTailscaleService } = await import("@/lib/tunnel/tailscale/manager.js");

const DIRECT_URL = "https://direct.trycloudflare.com";
const FUNNEL_URL = "https://node.example.ts.net";

async function flush(turns = 20) {
  for (let turn = 0; turn < turns; turn += 1) await Promise.resolve();
}

async function waitUntil(label, ready) {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    if (ready()) return;
    await Promise.resolve();
  }
  throw new Error(`timed out waiting for ${label}`);
}

function patches() {
  return updateSettings.mock.calls.map((call) => call[0]);
}

function fakeChild() {
  const child = new EventEmitter();
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.pid = 0;
  child.kill = vi.fn();
  return child;
}

function childThatPrints(url) {
  const child = fakeChild();
  queueMicrotask(() => {
    child.stdout.emit("data", Buffer.from(`INF | ${url}\n`));
  });
  return child;
}

function childThatFails(error) {
  const child = fakeChild();
  queueMicrotask(() => {
    child.emit("error", error);
  });
  return child;
}

const tailscale = {
  auto: "resolve",
  calls: [],
  physical: [],
};

function armCall(port) {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  const call = {
    id: tailscale.calls.length + 1,
    port,
    settled: false,
    promise,
    resolve(value) {
      if (call.settled) return;
      call.settled = true;
      resolve(value);
    },
    reject(error) {
      if (call.settled) return;
      call.settled = true;
      reject(error);
    },
  };
  tailscale.calls.push(call);
  tailscale.physical.push(`start-issued:${call.id}`);
  return call;
}

// Release held --bg commands. When several are already in flight, resolving
// the newest first makes an unsynchronized older command land last.
async function releasePendingStarts({ newestFirst = false } = {}) {
  for (let step = 0; step < 12; step += 1) {
    const pending = tailscale.calls.filter((call) => !call.settled);
    if (pending.length === 0) {
      await flush();
      if (tailscale.calls.filter((call) => !call.settled).length === 0) return;
      continue;
    }
    const target = newestFirst && pending.length > 1 ? pending[pending.length - 1] : pending[0];
    target.resolve({ tunnelUrl: `https://funnel-${target.id}.example.ts.net` });
    await flush();
  }
  const still = tailscale.calls.filter((call) => !call.settled).map((call) => call.id);
  throw new Error(`deferred tailscale starts still pending: ${still.join(",") || "(none)"}`);
}

describe("tunnel deferred physical start", () => {
  let consoleSpies;
  let processKill;

  beforeEach(() => {
    vi.clearAllMocks();
    io.fsEffects.length = 0;
    io.version = CLOUDFLARED_VERSION;
    tailscale.auto = "resolve";
    tailscale.calls.length = 0;
    tailscale.physical.length = 0;
    consoleSpies = ["log", "warn", "error"].map((method) => vi.spyOn(console, method).mockImplementation(() => {}));
    processKill = vi.spyOn(process, "kill").mockImplementation((pid, signal) => {
      throw new Error(`process.kill blocked pid=${pid} signal=${signal}`);
    });
    loadState.mockReturnValue({
      shortId: "abc123",
      ownershipSecret: "ab".repeat(32),
      tailscaleHostname: "durindoor-test",
    });
    saveState.mockImplementation(() => {});
    workerFetch.mockResolvedValue({ ok: true });
    waitForCloudflareHealth.mockResolvedValue("https://rabc123.relay.example");
    probeUrlAlive.mockResolvedValue(true);
    updateSettings.mockResolvedValue(undefined);
    getSettings.mockResolvedValue({ tunnelEnabled: false, tailscaleEnabled: false });
    io.spawn.mockImplementation(() => childThatPrints(DIRECT_URL));
    startFunnel.mockImplementation((port) => {
      const call = armCall(port);
      const result = call.promise.then(
        (value) => {
          tailscale.physical.push(`start-applied:${call.id}`);
          return value;
        },
        (error) => {
          tailscale.physical.push(`start-rejected:${call.id}`);
          throw error;
        },
      );
      if (tailscale.auto === "resolve") call.resolve({ tunnelUrl: FUNNEL_URL });
      if (tailscale.auto === "reject") call.reject(new Error("funnel command failed"));
      return result;
    });
    stopFunnel.mockImplementation(() => {
      tailscale.physical.push("stop");
    });
  });

  afterEach(() => {
    for (const spy of consoleSpies) spy.mockRestore();
    processKill.mockRestore();
  });

  describe("cloudflare", () => {
    it("aborts before filesystem and spawn when disable lands during ensure", async () => {
      const pending = enableTunnel();
      const disabling = disableTunnel();

      await disabling;
      await expect(pending).rejects.toThrow(/tunnel cancelled/);
      expect(io.spawn).not.toHaveBeenCalled();
      expect(io.fsEffects.some((effect) => effect.startsWith("mkdtemp:"))).toBe(false);
      expect(patches().filter((patch) => patch.tunnelEnabled === true)).toHaveLength(0);
      expect(patches().at(-1)).toMatchObject({ tunnelEnabled: false, tunnelUrl: "" });
      expect(getTunnelService().spawnInProgress).toBe(false);
    });

    it("checks an ownership guard after ensure and before filesystem or spawn", async () => {
      let guardRan = false;
      const pending = spawnQuickTunnel(20128, vi.fn(), () => {
        guardRan = true;
        expect(io.fsEffects.some((effect) => effect.startsWith("mkdtemp:"))).toBe(false);
        expect(io.spawn).not.toHaveBeenCalled();
        return false;
      });

      await expect(pending).rejects.toThrow(/tunnel cancelled/);
      expect(guardRan).toBe(true);
      expect(io.spawn).not.toHaveBeenCalled();
      expect(io.httpsGet).not.toHaveBeenCalled();
    });

    it("keeps the two-argument spawn path on ordinary success", async () => {
      await expect(spawnQuickTunnel(20128, vi.fn())).resolves.toMatchObject({ tunnelUrl: DIRECT_URL });

      expect(io.spawn).toHaveBeenCalledOnce();
      expect(String(io.spawn.mock.calls[0][1])).toContain("http://127.0.0.1:20128");
      expect(io.fsEffects.some((effect) => effect.startsWith("mkdtemp:"))).toBe(true);
      expect(io.execSync).not.toHaveBeenCalled();
    });

    it("publishes enabled state and releases progress on ordinary success", async () => {
      await expect(enableTunnel()).resolves.toMatchObject({
        success: true,
        tunnelUrl: DIRECT_URL,
        shortId: "abc123",
      });

      expect(io.spawn).toHaveBeenCalledOnce();
      expect(updateSettings).toHaveBeenCalledWith({ tunnelEnabled: true, tunnelUrl: DIRECT_URL });
      expect(getTunnelService().spawnInProgress).toBe(false);
      expect(workerFetch).toHaveBeenCalledOnce();
    });

    it("cleans a rejected spawn without publishing enabled state", async () => {
      io.spawn.mockImplementation(() => childThatFails(new Error("cloudflared boom")));

      await expect(enableTunnel()).rejects.toThrow(/cloudflared boom/);
      expect(getTunnelService().spawnInProgress).toBe(false);
      expect(patches().filter((patch) => patch.tunnelEnabled === true)).toHaveLength(0);
      expect(io.fsEffects.some((effect) => effect.startsWith("rm:"))).toBe(true);
    });
  });

  describe("tailscale", () => {
    it("leaves the funnel stopped when disable lands during the pending command", async () => {
      tailscale.auto = "hold";
      const pending = enableTailscale();
      await waitUntil("funnel command", () => tailscale.calls.length === 1);
      const disabling = disableTailscale();
      tailscale.calls[0].resolve({ tunnelUrl: FUNNEL_URL });

      await disabling;
      await expect(pending).rejects.toThrow(/tailscale cancelled/);
      const appliedAt = tailscale.physical.indexOf("start-applied:1");
      expect(appliedAt).toBeGreaterThan(-1);
      expect(tailscale.physical.lastIndexOf("stop")).toBeGreaterThan(appliedAt);
      expect(patches().filter((patch) => patch.tailscaleEnabled === true)).toHaveLength(0);
      expect(patches().at(-1)).toMatchObject({ tailscaleEnabled: false, tailscaleUrl: "" });
      expect(getTailscaleService().spawnInProgress).toBe(false);
    });

    it("leaves the funnel stopped when a second enable overlaps disable", async () => {
      tailscale.auto = "hold";
      const first = enableTailscale();
      await waitUntil("first command", () => tailscale.calls.length === 1);
      const second = enableTailscale();
      await flush();
      const disabling = disableTailscale();
      await releasePendingStarts({ newestFirst: true });

      await disabling;
      const settled = await Promise.allSettled([first, second]);
      expect(settled.every((result) => result.status === "rejected")).toBe(true);
      expect(tailscale.physical.at(-1)).toBe("stop");
      expect(patches().filter((patch) => patch.tailscaleEnabled === true)).toHaveLength(0);
      expect(getTailscaleService().spawnInProgress).toBe(false);
    });

    it("keeps the latest enable when an older disable is still pending", async () => {
      tailscale.auto = "hold";
      const first = enableTailscale();
      await waitUntil("older command", () => tailscale.calls.length === 1);
      const disabling = disableTailscale();
      const second = enableTailscale();
      await flush();
      await releasePendingStarts({ newestFirst: true });

      await disabling;
      await expect(first).rejects.toThrow(/tailscale cancelled/);
      await expect(second).resolves.toMatchObject({ success: true });
      const winner = tailscale.calls.at(-1).id;
      expect(winner).toBeGreaterThan(1);
      expect(tailscale.physical.at(-1)).toBe(`start-applied:${winner}`);
      expect(patches().filter((patch) => patch.tailscaleEnabled === true)).toHaveLength(1);
      expect(patches().at(-1).tailscaleEnabled).toBe(true);
      expect(getTailscaleService().spawnInProgress).toBe(false);
    });

    it("publishes enabled state and ends on the start for ordinary success", async () => {
      await expect(enableTailscale()).resolves.toMatchObject({ success: true, tunnelUrl: FUNNEL_URL });

      expect(startFunnel.mock.calls[0]).toEqual([20128]);
      expect(tailscale.physical.at(-1)).toBe("start-applied:1");
      expect(tailscale.physical.filter((event) => event === "stop")).toHaveLength(1);
      expect(updateSettings).toHaveBeenCalledWith({ tailscaleEnabled: true, tailscaleUrl: FUNNEL_URL });
      expect(getTailscaleService().spawnInProgress).toBe(false);
    });

    it("stops a rejected command that this operation still owns", async () => {
      tailscale.auto = "reject";

      await expect(enableTailscale()).rejects.toThrow(/funnel command failed/);
      const rejectedAt = tailscale.physical.indexOf("start-rejected:1");
      expect(rejectedAt).toBeGreaterThan(-1);
      expect(tailscale.physical.indexOf("stop", rejectedAt)).toBeGreaterThan(rejectedAt);
      expect(tailscale.physical.at(-1)).toBe("stop");
      expect(patches().filter((patch) => patch.tailscaleEnabled === true)).toHaveLength(0);
      expect(getTailscaleService().spawnInProgress).toBe(false);
    });

    it("does not let rejected-command cleanup stop a newer enable", async () => {
      tailscale.auto = "hold";
      const first = enableTailscale();
      await waitUntil("older command", () => tailscale.calls.length === 1);
      const second = enableTailscale();
      await flush();
      tailscale.calls[0].reject(new Error("funnel command failed"));
      await releasePendingStarts({ newestFirst: true });

      await expect(first).rejects.toThrow(/tailscale cancelled|funnel command failed/);
      await expect(second).resolves.toMatchObject({ success: true });
      const winner = tailscale.calls.at(-1).id;
      expect(tailscale.physical.at(-1)).toBe(`start-applied:${winner}`);
      expect(winner).toBeGreaterThan(1);
    });
  });
});
