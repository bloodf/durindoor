import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Operation contract: the current enable owns publication and the progress
// flag. A later enable or disable retires older work, so a late relay
// callback, strict probe, or finally block cannot publish enabled state or
// clear a newer operation. The same token is handed to the physical start
// so a disable during cloudflared ensure or an in-flight Tailscale command
// cannot publish afterwards. Every process, relay, health, state, database,
// and MITM interaction below is an inert fake installed before the managers load.

function deferred() {
  let resolve;
  const promise = new Promise((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

async function waitUntil(label, ready) {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    if (ready()) return;
    await Promise.resolve();
  }
  throw new Error(`timed out waiting for ${label}`);
}

const loadState = vi.fn();
const saveState = vi.fn();
const generateShortId = vi.fn(() => "abc123");
vi.mock("@/lib/tunnel/shared/state.js", () => ({ loadState, saveState, generateShortId }));

const spawnQuickTunnel = vi.fn();
const killCloudflared = vi.fn();
const isCloudflaredRunning = vi.fn(() => false);
const setUnexpectedExitHandler = vi.fn();
vi.mock("@/lib/tunnel/cloudflare/cloudflared.js", () => ({
  spawnQuickTunnel,
  killCloudflared,
  isCloudflaredRunning,
  setUnexpectedExitHandler,
}));
vi.mock("@/lib/tunnel/cloudflare/pid.js", () => ({ clearPid: vi.fn() }));

const waitForCloudflareHealth = vi.fn(async () => "https://rabc123.relay.example");
const probeUrlAlive = vi.fn(async () => true);
vi.mock("@/lib/tunnel/cloudflare/healthCheck.js", () => ({
  waitForHealth: waitForCloudflareHealth,
  probeUrlAlive,
}));
vi.mock("@/lib/tunnel/cloudflare/config.js", () => ({ WORKER_URL: "https://relay.example" }));

const workerFetch = vi.fn();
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
const isTailscaleRunning = vi.fn(() => false);
const isTailscaleRunningStrict = vi.fn(async () => true);
const isTailscaleLoggedIn = vi.fn(() => false);
const isTailscaleLoggedInStrict = vi.fn(async () => true);
const isSystemDaemonRunning = vi.fn(() => false);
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
  getActualFunnelUrl,
  startLogin,
  startDaemonWithPassword,
  provisionCert,
}));
const waitForTailscaleHealth = vi.fn(async () => true);
vi.mock("@/lib/tunnel/tailscale/healthCheck.js", () => ({ waitForHealth: waitForTailscaleHealth }));

const { enableTunnel, disableTunnel, getTunnelService } = await import("@/lib/tunnel/cloudflare/manager.js");
const { enableTailscale, disableTailscale, getTailscaleService } = await import("@/lib/tunnel/tailscale/manager.js");

const DIRECT_URL = "https://direct.trycloudflare.com";
const FUNNEL_URL = "https://node.example.ts.net";
const LATE_URL = "https://late.example";

function patches() {
  return updateSettings.mock.calls.map((call) => call[0]);
}

function assertDisabledWins(flag) {
  const relevant = patches().filter((patch) => Object.hasOwn(patch, flag));
  const lastEnabled = relevant.findLastIndex((patch) => patch[flag] === true);
  const lastDisabled = relevant.findLastIndex((patch) => patch[flag] === false);
  expect(lastDisabled).toBeGreaterThan(lastEnabled);
  expect(relevant.at(-1)[flag]).toBe(false);
}

describe("tunnel operation ownership", () => {
  let consoleSpies;

  beforeEach(() => {
    vi.clearAllMocks();
    consoleSpies = ["log", "warn", "error"].map((method) => vi.spyOn(console, method).mockImplementation(() => {}));
    loadState.mockReturnValue({
      shortId: "abc123",
      ownershipSecret: "ab".repeat(32),
      tailscaleHostname: "durindoor-test",
    });
    isCloudflaredRunning.mockReturnValue(false);
    spawnQuickTunnel.mockResolvedValue({ tunnelUrl: DIRECT_URL });
    workerFetch.mockResolvedValue({ ok: true });
    waitForCloudflareHealth.mockResolvedValue("https://rabc123.relay.example");
    probeUrlAlive.mockResolvedValue(true);
    updateSettings.mockResolvedValue(undefined);
    getSettings.mockResolvedValue({ tunnelEnabled: false, tailscaleEnabled: false });
    startDaemonWithPassword.mockResolvedValue(undefined);
    loadEncryptedPassword.mockResolvedValue(undefined);
    getCachedPassword.mockReturnValue("");
    isTailscaleLoggedInStrict.mockResolvedValue(true);
    isTailscaleRunningStrict.mockResolvedValue(true);
    startFunnel.mockResolvedValue({ tunnelUrl: FUNNEL_URL });
    provisionCert.mockResolvedValue(undefined);
    waitForTailscaleHealth.mockResolvedValue(true);
    startLogin.mockResolvedValue({});
  });

  afterEach(() => {
    for (const spy of consoleSpies) spy.mockRestore();
  });

  describe("cloudflare", () => {
    it("publishes enabled state and releases the progress flag on success", async () => {
      await expect(enableTunnel()).resolves.toMatchObject({
        success: true,
        tunnelUrl: DIRECT_URL,
        shortId: "abc123",
        publicUrl: "https://rabc123.relay.example",
      });

      expect(workerFetch).toHaveBeenCalledOnce();
      expect(updateSettings).toHaveBeenCalledWith({ tunnelEnabled: true, tunnelUrl: DIRECT_URL });
      expect(getTunnelService().spawnInProgress).toBe(false);
      // The third argument is the ownership guard. Two-argument mocks still run.
      expect(spawnQuickTunnel.mock.calls[0]).toHaveLength(3);
      expect(spawnQuickTunnel.mock.calls[0][2]()).toBe(true);
    });

    it("does not spawn or publish when disable wins during cloudflared ensure", async () => {
      const effects = [];
      const ensure = deferred();
      spawnQuickTunnel.mockImplementation(async (_port, _onUrl, stillOwns) => {
        await ensure.promise;
        if (stillOwns && stillOwns() === false) {
          effects.push("aborted");
          throw new Error("tunnel cancelled");
        }
        effects.push("spawn");
        return { tunnelUrl: DIRECT_URL };
      });

      const pending = enableTunnel();
      await waitUntil("ensure", () => spawnQuickTunnel.mock.calls.length === 1);
      expect(spawnQuickTunnel.mock.calls[0][2]()).toBe(true);
      const disabling = disableTunnel();
      ensure.resolve();

      await disabling;
      await expect(pending).rejects.toThrow(/tunnel cancelled/);
      expect(effects).toEqual(["aborted"]);
      expect(patches().filter((patch) => patch.tunnelEnabled === true)).toHaveLength(0);
      assertDisabledWins("tunnelEnabled");
      expect(getTunnelService().spawnInProgress).toBe(false);
    });

    it("keeps disable final when two enables overlap", async () => {
      const relays = [];
      workerFetch.mockImplementation(() => {
        const gate = deferred();
        relays.push(gate);
        return gate.promise;
      });

      const first = enableTunnel();
      await waitUntil("first relay registration", () => relays.length === 1);
      const second = enableTunnel();
      await waitUntil("second relay registration", () => relays.length === 2);
      await disableTunnel();

      for (const gate of relays) gate.resolve({ ok: true });
      const settled = await Promise.allSettled([first, second]);

      // Both generations are retired. Neither may publish enabled after disable.
      expect(settled.every((result) => result.status === "rejected")).toBe(true);
      expect(patches().filter((patch) => patch.tunnelEnabled === true)).toHaveLength(0);
      assertDisabledWins("tunnelEnabled");
      expect(getTunnelService().spawnInProgress).toBe(false);
    });

    it("does not publish enabled state when disable wins during relay registration", async () => {
      const relay = deferred();
      workerFetch.mockImplementation(() => relay.promise);

      const pending = enableTunnel();
      await waitUntil("relay registration", () => workerFetch.mock.calls.length === 1);
      await disableTunnel();
      relay.resolve({ ok: true });

      await expect(pending).rejects.toThrow(/tunnel cancelled/);
      expect(patches().filter((patch) => patch.tunnelEnabled === true)).toHaveLength(0);
      assertDisabledWins("tunnelEnabled");
    });

    it("drops a late URL callback that resolves after disable", async () => {
      const relay = deferred();
      let spawnSeen = false;
      workerFetch.mockImplementation(() => relay.promise);
      spawnQuickTunnel.mockImplementation(async (_port, onUrlUpdate) => {
        spawnSeen = true;
        await onUrlUpdate(LATE_URL);
        return { tunnelUrl: DIRECT_URL };
      });

      const pending = enableTunnel();
      await waitUntil("url callback", () => spawnSeen && workerFetch.mock.calls.length === 1);
      await disableTunnel();
      workerFetch.mockResolvedValue({ ok: true });
      relay.resolve({ ok: true });

      await expect(pending).rejects.toThrow(/tunnel cancelled/);
      expect(saveState.mock.calls.some((call) => call[0]?.tunnelUrl === LATE_URL)).toBe(false);
      expect(patches().filter((patch) => patch.tunnelEnabled === true)).toHaveLength(0);
      assertDisabledWins("tunnelEnabled");
    });

    it("lets the current enable keep the progress flag when an older finally runs", async () => {
      const relays = [];
      workerFetch.mockImplementation(() => {
        const gate = deferred();
        relays.push(gate);
        return gate.promise;
      });

      const first = enableTunnel();
      await waitUntil("first enable", () => relays.length === 1);
      const second = enableTunnel();
      await waitUntil("second enable", () => relays.length === 2);

      relays[0].resolve({ ok: true });
      await expect(first).rejects.toThrow(/tunnel cancelled/);

      // The retired finally must not clear the newer enable's in-progress flag.
      expect(getTunnelService().spawnInProgress).toBe(true);

      workerFetch.mockResolvedValue({ ok: true });
      relays[1].resolve({ ok: true });
      await expect(second).resolves.toMatchObject({ success: true, tunnelUrl: DIRECT_URL });
      expect(getTunnelService().spawnInProgress).toBe(false);
      expect(patches().filter((patch) => patch.tunnelEnabled === true)).toHaveLength(1);
    });

    // Healthy reuse keeps the original child. Its URL callback must follow the
    // enable that reused it, and stop after disable or replacement.
    async function enableThenReuse() {
      await expect(enableTunnel()).resolves.toMatchObject({ success: true, tunnelUrl: DIRECT_URL });
      const originalOnUrl = spawnQuickTunnel.mock.calls[0][1];
      isCloudflaredRunning.mockReturnValue(true);
      loadState.mockReturnValue({ shortId: "abc123", ownershipSecret: "ab".repeat(32), tunnelUrl: DIRECT_URL });
      const killsBefore = killCloudflared.mock.calls.length;
      await expect(enableTunnel()).resolves.toMatchObject({ success: true, tunnelUrl: DIRECT_URL, alreadyRunning: true });
      expect(spawnQuickTunnel).toHaveBeenCalledOnce();
      expect(killCloudflared.mock.calls.length).toBe(killsBefore);
      expect(getTunnelService().spawnInProgress).toBe(false);
      vi.clearAllMocks();
      workerFetch.mockResolvedValue({ ok: true });
      updateSettings.mockResolvedValue(undefined);
      return originalOnUrl;
    }

    function relayedUrls() {
      return workerFetch.mock.calls.map((call) => JSON.parse(call[1].body).tunnelUrl);
    }

    it("publishes a later URL update from the original child after a healthy reuse", async () => {
      const originalOnUrl = await enableThenReuse();

      await originalOnUrl(LATE_URL);

      expect(relayedUrls()).toEqual([LATE_URL]);
      expect(JSON.parse(workerFetch.mock.calls[0][1].body)).toMatchObject({
        shortId: "abc123",
        ownershipSecret: "ab".repeat(32),
      });
      expect(saveState).toHaveBeenCalledWith({ shortId: "abc123", tunnelUrl: LATE_URL });
      expect(patches()).toEqual([{ tunnelEnabled: true, tunnelUrl: LATE_URL }]);
      expect(spawnQuickTunnel).not.toHaveBeenCalled();
      expect(killCloudflared).not.toHaveBeenCalled();
    });

    it("refuses the reused child's URL callback after disable", async () => {
      const originalOnUrl = await enableThenReuse();
      await disableTunnel();
      const callsAtDisable = updateSettings.mock.calls.length;

      await originalOnUrl(LATE_URL);

      expect(workerFetch).not.toHaveBeenCalled();
      expect(saveState.mock.calls.some((call) => call[0]?.tunnelUrl === LATE_URL)).toBe(false);
      expect(updateSettings.mock.calls.length).toBe(callsAtDisable);
      assertDisabledWins("tunnelEnabled");
    });

    it("refuses the reused child's URL callback after a respawn replaces it", async () => {
      const originalOnUrl = await enableThenReuse();
      probeUrlAlive.mockResolvedValue(false);
      waitForCloudflareHealth.mockResolvedValue("https://rabc123.relay.example");
      spawnQuickTunnel.mockResolvedValue({ tunnelUrl: DIRECT_URL });
      await expect(enableTunnel()).resolves.toMatchObject({ success: true, tunnelUrl: DIRECT_URL });
      expect(spawnQuickTunnel).toHaveBeenCalledOnce();
      const replacementOnUrl = spawnQuickTunnel.mock.calls[0][1];
      vi.clearAllMocks();
      workerFetch.mockResolvedValue({ ok: true });
      updateSettings.mockResolvedValue(undefined);

      await originalOnUrl(LATE_URL);
      expect(workerFetch).not.toHaveBeenCalled();
      expect(saveState).not.toHaveBeenCalled();
      expect(updateSettings).not.toHaveBeenCalled();

      // The replacement child's callback still belongs to the live generation.
      await replacementOnUrl("https://replacement.example");
      expect(relayedUrls()).toEqual(["https://replacement.example"]);
      expect(patches()).toEqual([{ tunnelEnabled: true, tunnelUrl: "https://replacement.example" }]);
    });
  });

  describe("tailscale", () => {
    it("publishes enabled state and releases the progress flag on success", async () => {
      await expect(enableTailscale()).resolves.toMatchObject({ success: true, tunnelUrl: FUNNEL_URL });

      expect(updateSettings).toHaveBeenCalledWith({ tailscaleEnabled: true, tailscaleUrl: FUNNEL_URL });
      expect(getTailscaleService().spawnInProgress).toBe(false);
      // startFunnel stays a one-argument command. Ordering lives in the manager.
      expect(startFunnel.mock.calls[0]).toHaveLength(1);
    });

    it("does not publish when disable wins during an in-flight funnel command", async () => {
      const physical = [];
      const command = deferred();
      startFunnel.mockImplementation(() => {
        physical.push("start-issued");
        return command.promise.then((result) => {
          physical.push("start-applied");
          return result;
        });
      });
      stopFunnel.mockImplementation(() => {
        physical.push("stop");
      });

      const pending = enableTailscale();
      await waitUntil("funnel command", () => physical.includes("start-issued"));
      const disabling = disableTailscale();
      command.resolve({ tunnelUrl: FUNNEL_URL });

      await disabling;
      await expect(pending).rejects.toThrow(/tailscale cancelled/);
      expect(physical.indexOf("start-applied")).toBeLessThan(physical.lastIndexOf("stop"));
      expect(patches().filter((patch) => patch.tailscaleEnabled === true)).toHaveLength(0);
      assertDisabledWins("tailscaleEnabled");
      expect(getTailscaleService().spawnInProgress).toBe(false);
    });

    it("keeps disable final when two enables overlap", async () => {
      const daemons = [];
      startDaemonWithPassword.mockImplementation(() => {
        const gate = deferred();
        daemons.push(gate);
        return gate.promise;
      });

      const first = enableTailscale();
      await waitUntil("first daemon", () => daemons.length === 1);
      const second = enableTailscale();
      await waitUntil("second daemon", () => daemons.length === 2);
      await disableTailscale();
      const stopsAtDisable = stopFunnel.mock.calls.length;

      for (const gate of daemons) gate.resolve();
      const settled = await Promise.allSettled([first, second]);

      // Retired enables must not stop a funnel or publish enabled afterward.
      expect(settled.every((result) => result.status === "rejected")).toBe(true);
      expect(stopFunnel.mock.calls.length).toBe(stopsAtDisable);
      expect(patches().filter((patch) => patch.tailscaleEnabled === true)).toHaveLength(0);
      assertDisabledWins("tailscaleEnabled");
      expect(getTailscaleService().spawnInProgress).toBe(false);
    });

    it("does not publish enabled state when disable wins during the strict probe", async () => {
      let loginChecks = 0;
      const probe = deferred();
      isTailscaleLoggedInStrict.mockImplementation(() => {
        loginChecks += 1;
        if (loginChecks === 1) return Promise.resolve(true);
        return probe.promise;
      });

      const pending = enableTailscale();
      await waitUntil("strict probe", () => loginChecks >= 2);
      const stopsAtProbe = stopFunnel.mock.calls.length;
      await disableTailscale();
      probe.resolve(true);

      await expect(pending).rejects.toThrow(/tailscale cancelled/);
      expect(stopFunnel.mock.calls.length).toBe(stopsAtProbe + 1);
      expect(patches().filter((patch) => patch.tailscaleEnabled === true)).toHaveLength(0);
      assertDisabledWins("tailscaleEnabled");
    });

    it("lets the current enable keep the progress flag when an older finally runs", async () => {
      const daemons = [];
      startDaemonWithPassword.mockImplementation(() => {
        const gate = deferred();
        daemons.push(gate);
        return gate.promise;
      });

      const first = enableTailscale();
      await waitUntil("first enable", () => daemons.length === 1);
      const second = enableTailscale();
      await waitUntil("second enable", () => daemons.length === 2);

      daemons[0].resolve();
      await expect(first).rejects.toThrow(/tailscale cancelled/);
      expect(getTailscaleService().spawnInProgress).toBe(true);
      expect(stopFunnel).not.toHaveBeenCalled();

      daemons[1].resolve();
      await expect(second).resolves.toMatchObject({ success: true, tunnelUrl: FUNNEL_URL });
      expect(getTailscaleService().spawnInProgress).toBe(false);
      expect(patches().filter((patch) => patch.tailscaleEnabled === true)).toHaveLength(1);
    });
  });
});
