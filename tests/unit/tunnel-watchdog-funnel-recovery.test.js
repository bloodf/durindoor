import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { checkInternet } from "@/lib/tunnel/shared/internetCheck.js";
import { WATCHDOG_INTERVAL_MS } from "@/lib/tunnel/shared/watchdogConfig.js";
import { killCloudflared, spawnQuickTunnel } from "@/lib/tunnel/cloudflare/cloudflared.js";
import { workerFetch } from "@/lib/tunnel/cloudflare/workerFetch.js";

// Watchdog funnel recovery must use the same physical queue and generation as
// enable and disable. A disable during the awaited status probe starts nothing.
// A --bg command already queued settles before disable resets. A newer enable
// stays the owner: stale recovery does not stop its funnel or publish.
// A full enable is a separate yield. The watchdog captures its cancel token
// before checkInternet. Disable cancels that token. A newer enable replaces
// it. Either one, landing while the internet check is still pending, retires
// the attempt so enableTailscale is not called. The Cloudflare watchdog uses
// the same token boundary, so a retired attempt never calls enableTunnel,
// which would kill and respawn cloudflared after disable or a newer enable.
// Startup and watchdog enables go through getTunnelProvider(), so the guard
// cases also assert the shared adapter's enable is not reached.
// Filesystem, process, network, DNS, database, relay, MITM, and timer edges
// below are inert fakes installed before initializeApp and the manager load.
// The watchdog interval is captured and never armed. Signal listeners are not
// attached. Nothing here starts a binary or touches host tunnel state.

const fsMock = {
  existsSync: vi.fn(() => false),
  statSync: vi.fn(() => ({ uid: 0, mode: 0o700, size: 0 })),
  mkdirSync: vi.fn(),
  chmodSync: vi.fn(),
  readFileSync: vi.fn(() => ""),
  writeFileSync: vi.fn(),
  unlinkSync: vi.fn(),
  accessSync: vi.fn(),
  rmSync: vi.fn(),
  openSync: vi.fn(() => 3),
  readSync: vi.fn(() => 0),
  closeSync: vi.fn(),
  realpathSync: vi.fn((file) => String(file)),
  constants: { W_OK: 2 },
};
vi.mock("fs", () => ({ default: fsMock, ...fsMock }));
vi.mock("node:fs", () => ({ default: fsMock, ...fsMock }));

function blockedChild() {
  throw new Error("child_process blocked");
}
vi.mock("child_process", () => ({
  execSync: blockedChild,
  spawn: blockedChild,
  exec: blockedChild,
  execFile: blockedChild,
}));
vi.mock("node:child_process", () => ({
  execSync: blockedChild,
  spawn: blockedChild,
  exec: blockedChild,
  execFile: blockedChild,
}));
vi.mock("net", () => ({
  connect: () => { throw new Error("net blocked"); },
  Socket: class { connect() { throw new Error("net blocked"); } },
}));
vi.mock("node:net", () => ({
  connect: () => { throw new Error("net blocked"); },
  Socket: class { connect() { throw new Error("net blocked"); } },
}));
vi.mock("dns", () => {
  class Resolver { setServers() {} resolve4() { return Promise.reject(new Error("dns blocked")); } }
  return {
    lookup: () => { throw new Error("dns blocked"); },
    resolve: () => { throw new Error("dns blocked"); },
    Resolver,
    promises: { lookup: async () => { throw new Error("dns blocked"); }, resolve4: async () => { throw new Error("dns blocked"); }, Resolver },
  };
});
vi.mock("node:dns", () => {
  class Resolver { setServers() {} resolve4() { return Promise.reject(new Error("dns blocked")); } }
  return {
    lookup: () => { throw new Error("dns blocked"); },
    resolve: () => { throw new Error("dns blocked"); },
    Resolver,
    promises: { lookup: async () => { throw new Error("dns blocked"); }, resolve4: async () => { throw new Error("dns blocked"); }, Resolver },
  };
});
vi.mock("https", () => ({
  default: { get: () => { throw new Error("https blocked"); } },
  get: () => { throw new Error("https blocked"); },
}));
vi.mock("node:https", () => ({
  default: { get: () => { throw new Error("https blocked"); } },
  get: () => { throw new Error("https blocked"); },
}));
vi.mock("os", async () => {
  const actual = await vi.importActual("os");
  const networkInterfaces = () => ({});
  const base = { ...actual, ...actual.default, networkInterfaces };
  return { ...base, default: base };
});
vi.mock("node:os", async () => {
  const actual = await vi.importActual("node:os");
  const networkInterfaces = () => ({});
  const base = { ...actual, ...actual.default, networkInterfaces };
  return { ...base, default: base };
});

const settings = { tunnelEnabled: false, tailscaleEnabled: false, mitmEnabled: false };
const getSettings = vi.fn(async () => ({ ...settings }));
const updateSettings = vi.fn(async (patch) => { Object.assign(settings, patch); });
vi.mock("@/lib/localDb", () => ({
  cleanupProviderConnections: async () => {},
  getSettings,
  updateSettings,
  getApiKeys: async () => [],
}));
vi.mock("@/shared/constants/config", () => ({ getAppPort: () => 20128 }));
vi.mock("@/lib/tunnel/shared/state.js", () => ({
  loadState: vi.fn(() => ({ tailscaleHostname: "durindoor-test" })),
  saveState: vi.fn(),
  generateShortId: vi.fn(() => "abc123"),
  ensureTunnelDir: vi.fn(),
  TUNNEL_DIR: "/durindoor-test/tunnel",
}));
vi.mock("@/lib/tunnel/shared/internetCheck.js", () => ({ checkInternet: vi.fn(async () => true) }));
vi.mock("@/lib/tunnel/cloudflare/cloudflared.js", () => ({
  spawnQuickTunnel: vi.fn(async () => ({ tunnelUrl: "https://direct.example" })),
  killCloudflared: vi.fn(),
  isCloudflaredRunning: vi.fn(() => false),
  setUnexpectedExitHandler: vi.fn(),
  ensureCloudflared: vi.fn(async () => {}),
  getDownloadStatus: vi.fn(() => ({})),
}));
vi.mock("@/lib/tunnel/cloudflare/healthCheck.js", () => ({
  waitForHealth: vi.fn(async () => true),
  probeUrlAlive: vi.fn(async () => true),
}));
vi.mock("@/lib/tunnel/cloudflare/workerFetch.js", () => ({
  workerFetch: vi.fn(async () => { throw new Error("relay blocked"); }),
}));
vi.mock("@/lib/tunnel/cloudflare/config.js", () => ({ WORKER_URL: "https://relay.example" }));
vi.mock("@/lib/tunnel/cloudflare/pid.js", () => ({
  savePid: vi.fn(),
  loadPid: vi.fn(() => null),
  clearPid: vi.fn(),
}));

const startFunnel = vi.fn(async () => ({ tunnelUrl: "https://node.example.ts.net" }));
const stopFunnel = vi.fn();
const isTailscaleRunning = vi.fn(() => false);
const isTailscaleRunningStrict = vi.fn(async () => false);
const isTailscaleLoggedIn = vi.fn(() => false);
const isTailscaleLoggedInStrict = vi.fn(async () => true);
const isSystemDaemonRunning = vi.fn(() => false);
const isDaemonAlive = vi.fn(() => true);
const getActualFunnelUrl = vi.fn(() => null);
const startLogin = vi.fn(async () => ({}));
const startDaemonWithPassword = vi.fn(async () => {});
const provisionCert = vi.fn(async () => {});
vi.mock("@/lib/tunnel/tailscale/tailscale.js", () => ({
  startFunnel,
  stopFunnel,
  isTailscaleRunning,
  isTailscaleRunningStrict,
  isTailscaleLoggedIn,
  isTailscaleLoggedInStrict,
  isSystemDaemonRunning,
  isDaemonAlive,
  getActualFunnelUrl,
  startLogin,
  startDaemonWithPassword,
  provisionCert,
  isTailscaleInstalled: vi.fn(() => false),
  getTailscaleBin: vi.fn(() => null),
  installTailscale: vi.fn(async () => {}),
  TAILSCALE_SOCKET: "/durindoor-test/tailscale.sock",
}));
vi.mock("@/lib/tunnel/tailscale/healthCheck.js", () => ({
  waitForHealth: vi.fn(async () => true),
  probeUrlAlive: vi.fn(async () => true),
}));

vi.mock("@/mitm/manager", () => ({
  getMitmStatus: async () => ({ running: false }),
  startMitm: async () => {},
  stopMitm: async () => {},
  loadEncryptedPassword: async () => null,
  initDbHooks: () => {},
  restoreToolDNS: async () => {},
  isSudoPasswordRequired: () => false,
  getCachedPassword: () => "",
}));
vi.mock("@/shared/services/quotaAutoPing", () => ({
  startQuotaAutoPing: () => {},
  stopQuotaAutoPing: () => {},
}));
vi.mock("@/lib/mitmAliasCache", () => ({ syncToJson: async () => {} }));
vi.mock("@/lib/mcp/stdioSseBridge", () => ({ killAllBridges: () => {} }));
vi.mock("@/lib/mcp/gateway/stdioClient", () => ({ killAllStdioEntries: () => {} }));
vi.mock("@/lib/headroom/process", () => ({ stopHeadroomProxy: async () => {} }));
vi.mock("open-sse/config/providerErrorRules.js", () => ({ setOperatorProviderErrorRules: () => {} }));
vi.mock("@/sse/services/backgroundTokenRefresh.js", () => ({
  startBackgroundTokenRefresh: () => {},
  stopBackgroundTokenRefresh: () => {},
}));
vi.mock("@/lib/antigravity/scheduler.js", () => ({
  resumeAntigravitySchedulerIfEnabled: async () => {},
  stopAntigravityScheduler: () => {},
}));

const FUNNEL_URL = "https://node.example.ts.net";
const PORT = 20128;
const intervals = [];
const blockedTimeouts = [];
const physical = [];
const originalOn = process.on;
const originalSetTimeout = globalThis.setTimeout;
const originalMaxListeners = process.getMaxListeners();

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function flush(turns = 30) {
  for (let turn = 0; turn < turns; turn += 1) await Promise.resolve();
}

async function waitUntil(label, ready) {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    if (ready()) return;
    await Promise.resolve();
  }
  throw new Error(`timed out waiting for ${label}`);
}

function patches() {
  return updateSettings.mock.calls.map((call) => call[0]);
}

function logged(fragment) {
  return console.log.mock.calls.some((args) => args.some((part) => String(part).includes(fragment)));
}

let intervalSpy;
let timeoutSpy;
let onSpy;
let killSpy;

beforeEach(() => {
  vi.clearAllMocks();
  checkInternet.mockReset();
  checkInternet.mockImplementation(async () => true);
  vi.resetModules();
  delete global.__appSingleton;
  intervals.length = 0;
  blockedTimeouts.length = 0;
  physical.length = 0;
  settings.tunnelEnabled = false;
  settings.tailscaleEnabled = false;
  settings.mitmEnabled = false;
  delete settings.tailscaleUrl;
  startFunnel.mockResolvedValue({ tunnelUrl: FUNNEL_URL });
  stopFunnel.mockImplementation(() => { physical.push("stop"); });
  isTailscaleRunning.mockReturnValue(false);
  isTailscaleRunningStrict.mockResolvedValue(false);
  isTailscaleLoggedIn.mockReturnValue(false);
  isTailscaleLoggedInStrict.mockResolvedValue(true);
  isDaemonAlive.mockReturnValue(true);
  isSystemDaemonRunning.mockReturnValue(false);
  startLogin.mockResolvedValue({});
  startDaemonWithPassword.mockResolvedValue(undefined);
  provisionCert.mockResolvedValue(undefined);
  updateSettings.mockImplementation(async (patch) => { Object.assign(settings, patch); });
  delete settings.tunnelUrl;
  killCloudflared.mockImplementation(() => { physical.push("cf-kill"); });
  spawnQuickTunnel.mockImplementation(async () => {
    physical.push("cf-spawn");
    return { tunnelUrl: "https://direct.example" };
  });
  workerFetch.mockImplementation(async () => { throw new Error("relay blocked"); });
  getSettings.mockImplementation(async () => ({ ...settings }));
  intervalSpy = vi.spyOn(globalThis, "setInterval").mockImplementation((callback, interval) => {
    const handle = { unref() {} };
    intervals.push({ callback, interval, handle });
    return handle;
  });
  timeoutSpy = vi.spyOn(globalThis, "setTimeout").mockImplementation((callback, delay, ...args) => {
    if (delay >= 1000) {
      const handle = { unref() {}, ref() {} };
      blockedTimeouts.push({ callback, delay, handle });
      return handle;
    }
    return originalSetTimeout(callback, delay, ...args);
  });
  onSpy = vi.spyOn(process, "on").mockImplementation((event, listener) => {
    if (event === "SIGINT" || event === "SIGTERM") return process;
    return originalOn.call(process, event, listener);
  });
  killSpy = vi.spyOn(process, "kill").mockImplementation(() => {
    throw new Error("process.kill blocked");
  });
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  intervalSpy?.mockRestore();
  timeoutSpy?.mockRestore();
  onSpy?.mockRestore();
  killSpy?.mockRestore();
  vi.restoreAllMocks();
  delete global.__appSingleton;
  process.setMaxListeners(originalMaxListeners);
});

async function boot({ tailscaleEnabled = false } = {}) {
  settings.tailscaleEnabled = tailscaleEnabled;
  const manager = await import("@/lib/tunnel/tailscale/manager.js");
  const { initializeApp } = await import("@/shared/services/initializeApp.js");
  const svc = manager.getTailscaleService();
  svc.activeLocalPort = PORT;
  svc.spawnInProgress = false;
  svc.lastRestartAt = 0;
  svc.cancelToken.cancelled = false;
  await initializeApp();
  await vi.dynamicImportSettled();
  return manager;
}

function watchdogTick() {
  const tick = intervals.find((entry) => entry.interval === WATCHDOG_INTERVAL_MS);
  if (!tick) throw new Error("watchdog interval was not registered");
  tick.callback();
}

// The same module instance initializeApp reads after vi.resetModules().
async function spyProviderEnable(providerId) {
  const { getTunnelProvider } = await import("@/lib/tunnel");
  return vi.spyOn(getTunnelProvider(providerId), "enable");
}

function holdStarts() {
  const gates = [];
  startFunnel.mockImplementation((port) => {
    const gate = deferred();
    const id = gates.length + 1;
    gates.push({ id, port, ...gate });
    return gate.promise.then((value) => {
      physical.push(`start-applied:${id}`);
      return value;
    });
  });
  return gates;
}

describe("watchdog funnel recovery ownership", () => {
  it("does not start a funnel when disable lands during the awaited status probe", async () => {
    const probe = deferred();
    isTailscaleRunningStrict.mockImplementation(() => probe.promise);
    const manager = await boot({ tailscaleEnabled: true });
    await waitUntil("status probe", () => isTailscaleRunningStrict.mock.calls.length === 1);
    expect(startFunnel).not.toHaveBeenCalled();

    await manager.disableTailscale();
    probe.resolve(false);
    await flush();

    expect(startFunnel).not.toHaveBeenCalled();
    expect(startDaemonWithPassword).not.toHaveBeenCalled();
    expect(startLogin).not.toHaveBeenCalled();
    expect(patches().some((patch) => patch.tailscaleEnabled === true)).toBe(false);
    expect(patches().at(-1)).toMatchObject({ tailscaleEnabled: false, tailscaleUrl: "" });
    expect(logged("funnel re-established")).toBe(false);
  });

  it("settles a pending recovery before disable resets the funnel", async () => {
    const gates = holdStarts();
    const manager = await boot();
    settings.tailscaleEnabled = true;
    watchdogTick();
    await waitUntil("recovery command", () => gates.length === 1);

    let settled = false;
    const disabling = manager.disableTailscale().then(() => { settled = true; });
    await flush();
    expect(settled).toBe(false);
    expect(physical).not.toContain("stop");

    gates[0].resolve({ tunnelUrl: FUNNEL_URL });
    await disabling;
    await flush();

    expect(settled).toBe(true);
    expect(physical).toEqual(["start-applied:1", "stop"]);
    expect(gates[0].port).toBe(PORT);
    expect(startDaemonWithPassword).not.toHaveBeenCalled();
    expect(startLogin).not.toHaveBeenCalled();
    expect(patches().some((patch) => patch.tailscaleEnabled === true)).toBe(false);
    expect(patches().at(-1)).toMatchObject({ tailscaleEnabled: false, tailscaleUrl: "" });
    expect(manager.getTailscaleService().spawnInProgress).toBe(false);
  });

  it("lets a newer enable keep the funnel when recovery is still in flight", async () => {
    const gates = holdStarts();
    const manager = await boot();
    settings.tailscaleEnabled = true;
    isTailscaleRunningStrict.mockResolvedValue(true);
    watchdogTick();
    await waitUntil("recovery command", () => gates.length === 1);

    const enabling = manager.enableTailscale();
    await flush();
    expect(gates).toHaveLength(1);
    expect(physical).not.toContain("stop");

    gates[0].resolve({ tunnelUrl: FUNNEL_URL });
    await waitUntil("enable command", () => gates.length === 2);
    expect(physical.indexOf("start-applied:1")).toBeLessThan(physical.indexOf("stop"));
    gates[1].resolve({ tunnelUrl: FUNNEL_URL });
    await expect(enabling).resolves.toMatchObject({ success: true, tunnelUrl: FUNNEL_URL });

    expect(physical).toEqual(["start-applied:1", "stop", "start-applied:2"]);
    const published = patches().filter((patch) => Object.hasOwn(patch, "tailscaleEnabled"));
    expect(published).toHaveLength(1);
    expect(published[0]).toMatchObject({ tailscaleEnabled: true, tailscaleUrl: FUNNEL_URL });
    expect(manager.getTailscaleService().spawnInProgress).toBe(false);
  });

  it("re-establishes only the funnel on an ordinary watchdog tick", async () => {
    const manager = await boot();
    const svc = manager.getTailscaleService();
    settings.tailscaleEnabled = true;
    watchdogTick();
    await waitUntil("funnel recovered", () => svc.lastRestartAt > 0);

    expect(startFunnel).toHaveBeenCalledTimes(1);
    expect(startFunnel.mock.calls[0]).toEqual([PORT]);
    expect(stopFunnel).not.toHaveBeenCalled();
    expect(startDaemonWithPassword).not.toHaveBeenCalled();
    expect(startLogin).not.toHaveBeenCalled();
    expect(updateSettings).not.toHaveBeenCalled();
    expect(logged("funnel re-established")).toBe(true);
    expect(svc.spawnInProgress).toBe(false);
    expect(blockedTimeouts).toHaveLength(0);
  });

  it("logs a rejected funnel command without restarting the daemon or publishing", async () => {
    startFunnel.mockRejectedValue(new Error("funnel command failed"));
    const manager = await boot();
    settings.tailscaleEnabled = true;
    watchdogTick();
    await waitUntil("recovery failure", () => logged("funnel recovery failed"));

    expect(startFunnel).toHaveBeenCalledTimes(1);
    expect(console.log).toHaveBeenCalledWith("[Tailscale] funnel recovery failed:", "funnel command failed");
    expect(stopFunnel).not.toHaveBeenCalled();
    expect(startDaemonWithPassword).not.toHaveBeenCalled();
    expect(startLogin).not.toHaveBeenCalled();
    expect(updateSettings).not.toHaveBeenCalled();
    expect(manager.getTailscaleService().lastRestartAt).toBe(0);
    expect(manager.getTailscaleService().spawnInProgress).toBe(false);
    expect(logged("funnel re-established")).toBe(false);
  });

  it("does not enable when disable lands while the internet check is pending", async () => {
    const internet = deferred();
    checkInternet.mockImplementation(() => internet.promise);
    isDaemonAlive.mockReturnValue(false);
    const providerEnable = await spyProviderEnable("tailscale");
    const manager = await boot();
    settings.tailscaleEnabled = true;
    watchdogTick();
    await waitUntil("internet check", () => checkInternet.mock.calls.length === 1);
    expect(startFunnel).not.toHaveBeenCalled();
    expect(startDaemonWithPassword).not.toHaveBeenCalled();
    expect(startLogin).not.toHaveBeenCalled();

    await manager.disableTailscale();
    internet.resolve(true);
    await flush();

    expect(startDaemonWithPassword).not.toHaveBeenCalled();
    expect(startFunnel).not.toHaveBeenCalled();
    expect(startLogin).not.toHaveBeenCalled();
    expect(providerEnable).not.toHaveBeenCalled();
    expect(logged("daemon not running")).toBe(false);
    expect(patches().at(-1)).toMatchObject({ tailscaleEnabled: false, tailscaleUrl: "" });
    expect(manager.getTailscaleService().spawnInProgress).toBe(false);
  });

  it("does not enable when a newer operation lands while the internet check is pending", async () => {
    const internet = deferred();
    checkInternet.mockImplementation(() => internet.promise);
    isDaemonAlive.mockReturnValue(false);
    isTailscaleRunningStrict.mockResolvedValue(true);
    const providerEnable = await spyProviderEnable("tailscale");
    const manager = await boot();
    settings.tailscaleEnabled = true;
    watchdogTick();
    await waitUntil("internet check", () => checkInternet.mock.calls.length === 1);
    expect(startDaemonWithPassword).not.toHaveBeenCalled();
    expect(startFunnel).not.toHaveBeenCalled();

    await expect(manager.enableTailscale()).resolves.toMatchObject({
      success: true,
      tunnelUrl: FUNNEL_URL,
    });
    // The newer enable resets once, then starts. A retired watchdog must not
    // do that again when the deferred internet check resolves.
    expect(startDaemonWithPassword).toHaveBeenCalledTimes(1);
    expect(startFunnel).toHaveBeenCalledTimes(1);
    expect(stopFunnel).toHaveBeenCalledTimes(1);

    internet.resolve(true);
    await flush();

    expect(startDaemonWithPassword).toHaveBeenCalledTimes(1);
    expect(startFunnel).toHaveBeenCalledTimes(1);
    expect(stopFunnel).toHaveBeenCalledTimes(1);
    expect(startLogin).not.toHaveBeenCalled();
    expect(providerEnable).not.toHaveBeenCalled();
    const published = patches().filter((patch) => Object.hasOwn(patch, "tailscaleEnabled"));
    expect(published).toHaveLength(1);
    expect(published[0]).toMatchObject({ tailscaleEnabled: true, tailscaleUrl: FUNNEL_URL });
    expect(logged("daemon not running")).toBe(false);
    expect(manager.getTailscaleService().spawnInProgress).toBe(false);
  });

  it("enables through the shared interface when the daemon is down", async () => {
    isDaemonAlive.mockReturnValue(false);
    isTailscaleRunningStrict.mockResolvedValue(true);
    const providerEnable = await spyProviderEnable("tailscale");
    const manager = await boot();
    const svc = manager.getTailscaleService();
    settings.tailscaleEnabled = true;
    watchdogTick();
    await waitUntil("tailscale restarted", () => svc.lastRestartAt > 0);

    expect(providerEnable.mock.calls).toEqual([[]]);
    expect(startFunnel.mock.calls).toEqual([[PORT]]);
    expect(logged("daemon not running")).toBe(true);
    expect(logged("restart success")).toBe(true);
    expect(patches().at(-1)).toMatchObject({ tailscaleEnabled: true, tailscaleUrl: FUNNEL_URL });
    expect(svc.spawnInProgress).toBe(false);
  });

  describe("cloudflare watchdog", () => {
    async function bootTunnel() {
      const manager = await import("@/lib/tunnel/cloudflare/manager.js");
      const { initializeApp } = await import("@/shared/services/initializeApp.js");
      await initializeApp();
      await vi.dynamicImportSettled();
      return manager;
    }

    it("does not restart cloudflared when disable lands while the internet check is pending", async () => {
      const internet = deferred();
      checkInternet.mockImplementation(() => internet.promise);
      const providerEnable = await spyProviderEnable("cloudflare");
      const manager = await bootTunnel();
      settings.tunnelEnabled = true;
      watchdogTick();
      await waitUntil("internet check", () => checkInternet.mock.calls.length === 1);
      expect(physical).toEqual([]);

      await manager.disableTunnel();
      expect(physical).toEqual(["cf-kill"]);
      internet.resolve(true);
      await flush();

      expect(providerEnable).not.toHaveBeenCalled();
      expect(spawnQuickTunnel).not.toHaveBeenCalled();
      expect(physical).toEqual(["cf-kill"]);
      expect(logged("tunnel unreachable")).toBe(false);
      expect(patches().some((patch) => patch.tunnelEnabled === true)).toBe(false);
      expect(patches().at(-1)).toMatchObject({ tunnelEnabled: false, tunnelUrl: "" });
      expect(manager.getTunnelService().spawnInProgress).toBe(false);
    });

    it("does not restart cloudflared when a newer enable lands while the internet check is pending", async () => {
      const internet = deferred();
      checkInternet.mockImplementation(() => internet.promise);
      workerFetch.mockResolvedValue({ ok: true });
      const providerEnable = await spyProviderEnable("cloudflare");
      const manager = await bootTunnel();
      settings.tunnelEnabled = true;
      watchdogTick();
      await waitUntil("internet check", () => checkInternet.mock.calls.length === 1);

      await expect(manager.enableTunnel()).resolves.toMatchObject({
        success: true,
        tunnelUrl: "https://direct.example",
      });
      expect(physical).toEqual(["cf-kill", "cf-spawn"]);

      internet.resolve(true);
      await flush();

      // The retired watchdog must not kill the newer cloudflared or respawn it.
      expect(providerEnable).not.toHaveBeenCalled();
      expect(physical).toEqual(["cf-kill", "cf-spawn"]);
      expect(logged("tunnel unreachable")).toBe(false);
      const published = patches().filter((patch) => Object.hasOwn(patch, "tunnelEnabled"));
      expect(published).toHaveLength(1);
      expect(published[0]).toMatchObject({ tunnelEnabled: true, tunnelUrl: "https://direct.example" });
      expect(manager.getTunnelService().spawnInProgress).toBe(false);
    });

    it("restarts cloudflared on an ordinary watchdog tick", async () => {
      workerFetch.mockResolvedValue({ ok: true });
      const providerEnable = await spyProviderEnable("cloudflare");
      const manager = await bootTunnel();
      const svc = manager.getTunnelService();
      settings.tunnelEnabled = true;
      watchdogTick();
      await waitUntil("tunnel restarted", () => svc.lastRestartAt > 0);
      expect(providerEnable.mock.calls).toEqual([[]]);

      expect(physical).toEqual(["cf-kill", "cf-spawn"]);
      expect(spawnQuickTunnel.mock.calls[0][0]).toBe(PORT);
      expect(logged("restart success")).toBe(true);
      const published = patches().filter((patch) => Object.hasOwn(patch, "tunnelEnabled"));
      expect(published).toHaveLength(1);
      expect(published[0]).toMatchObject({ tunnelEnabled: true, tunnelUrl: "https://direct.example" });
      expect(svc.spawnInProgress).toBe(false);
      expect(startFunnel).not.toHaveBeenCalled();
    });

    it("resumes an enabled tunnel at startup through the shared interface", async () => {
      workerFetch.mockResolvedValue({ ok: true });
      settings.tunnelEnabled = true;
      const providerEnable = await spyProviderEnable("cloudflare");
      const manager = await bootTunnel();
      const svc = manager.getTunnelService();
      await waitUntil("tunnel resumed", () => svc.lastRestartAt > 0);

      expect(providerEnable.mock.calls).toEqual([[]]);
      expect(physical).toEqual(["cf-kill", "cf-spawn"]);
      expect(spawnQuickTunnel.mock.calls[0][0]).toBe(PORT);
      expect(svc.spawnInProgress).toBe(false);
    });
  });
});
