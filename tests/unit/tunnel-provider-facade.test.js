import { beforeEach, describe, expect, it, vi } from "vitest";

// getTunnelProvider() facade (#2291). Every module behind the tunnel index is a
// controlled fake, so no manager, binary, process, network or data directory is
// touched.

const { fakes, modules } = vi.hoisted(() => {
  const exportsByModule = {
    cloudflareManager: [
      "enableTunnel", "disableTunnel", "getTunnelStatus", "isTunnelManuallyDisabled",
      "isTunnelReconnecting", "getTunnelService", "setTunnelUnexpectedExitCallback",
    ],
    cloudflared: ["killCloudflared", "isCloudflaredRunning", "ensureCloudflared", "getDownloadStatus"],
    cloudflareHealth: ["probeUrlAlive"],
    tailscaleManager: [
      "enableTailscale", "disableTailscale", "getTailscaleStatus",
      "isTailscaleReconnecting", "getTailscaleService",
    ],
    tailscale: [
      "isTailscaleInstalled", "isTailscaleRunning", "isTailscaleRunningStrict", "isTailscaleLoggedIn",
      "isTailscaleLoggedInStrict", "isSystemDaemonRunning", "isDaemonAlive", "startFunnel",
      "getTailscaleBin", "installTailscale", "startLogin", "startDaemonWithPassword",
    ],
    tailscaleHealth: ["probeUrlAlive"],
    state: ["loadState", "generateShortId"],
    internetCheck: ["checkInternet"],
  };
  const built = Object.fromEntries(Object.entries(exportsByModule).map(([key, names]) => [
    key, Object.fromEntries(names.map((name) => [name, vi.fn()])),
  ]));
  built.tailscale.TAILSCALE_SOCKET = "/durindoor-test/tailscale.sock";
  return { fakes: built, modules: exportsByModule };
});

vi.mock("@/lib/tunnel/cloudflare/manager.js", () => fakes.cloudflareManager);
vi.mock("@/lib/tunnel/cloudflare/cloudflared.js", () => fakes.cloudflared);
vi.mock("@/lib/tunnel/cloudflare/healthCheck.js", () => fakes.cloudflareHealth);
vi.mock("@/lib/tunnel/tailscale/manager.js", () => fakes.tailscaleManager);
vi.mock("@/lib/tunnel/tailscale/tailscale.js", () => fakes.tailscale);
vi.mock("@/lib/tunnel/tailscale/healthCheck.js", () => fakes.tailscaleHealth);
vi.mock("@/lib/tunnel/shared/state.js", () => fakes.state);
vi.mock("@/lib/tunnel/shared/internetCheck.js", () => fakes.internetCheck);

import * as tunnel from "@/lib/tunnel";
import { cloudflareProvider } from "@/lib/tunnel/cloudflare/provider.js";
import { tailscaleProvider } from "@/lib/tunnel/tailscale/provider.js";

const PROVIDERS = [
  {
    id: "cloudflare",
    adapter: cloudflareProvider,
    manager: fakes.cloudflareManager,
    enable: "enableTunnel",
    disable: "disableTunnel",
    getStatus: "getTunnelStatus",
    getService: "getTunnelService",
    isReconnecting: "isTunnelReconnecting",
  },
  {
    id: "tailscale",
    adapter: tailscaleProvider,
    manager: fakes.tailscaleManager,
    enable: "enableTailscale",
    disable: "disableTailscale",
    getStatus: "getTailscaleStatus",
    getService: "getTailscaleService",
    isReconnecting: "isTailscaleReconnecting",
  },
];

function allFakes() {
  return Object.values(fakes).flatMap((module) => Object.values(module).filter((value) => vi.isMockFunction(value)));
}

function expectNoEffects() {
  for (const fake of allFakes()) expect(fake).not.toHaveBeenCalled();
}

beforeEach(() => {
  for (const fake of allFakes()) fake.mockReset();
});

describe("tunnel index facade", () => {
  it("keeps every legacy export bound to its source and adds only getTunnelProvider", () => {
    const legacy = {
      ...fakes.cloudflareManager,
      ...fakes.cloudflared,
      probeCloudflareAlive: fakes.cloudflareHealth.probeUrlAlive,
      ...fakes.tailscaleManager,
      ...fakes.tailscale,
      probeTailscaleAlive: fakes.tailscaleHealth.probeUrlAlive,
      ...fakes.state,
      ...fakes.internetCheck,
    };
    const constants = [
      "RESTART_COOLDOWN_MS", "NETWORK_SETTLE_MS", "WATCHDOG_INTERVAL_MS",
      "NETWORK_CHECK_INTERVAL_MS", "VIRTUAL_IFACE_REGEX",
    ];

    expect(Object.keys(tunnel).sort()).toEqual([...Object.keys(legacy), ...constants, "getTunnelProvider"].sort());
    for (const [name, value] of Object.entries(legacy)) expect(tunnel[name], name).toBe(value);
    for (const name of constants) expect(tunnel[name], name).toBeDefined();
  });

  it.each(PROVIDERS)("returns the $id adapter without calling any operation", ({ id, adapter }) => {
    const provider = tunnel.getTunnelProvider(id);

    expect(provider).toBe(adapter);
    expect(provider.providerId).toBe(id);
    expect(tunnel.getTunnelProvider(id)).toBe(provider);
    expectNoEffects();
  });

  it.each([undefined, null, "", "ngrok", "Cloudflare", "toString", "__proto__", "constructor"])(
    "refuses unknown provider id %j before any effect",
    (id) => {
      expect(() => tunnel.getTunnelProvider(id)).toThrow(TypeError);
      expect(() => tunnel.getTunnelProvider(id)).toThrow(/Unknown tunnel provider/);
      expectNoEffects();
    },
  );

  it.each(PROVIDERS)("passes $id enable and disable results and errors through unchanged", async (entry) => {
    const { id, manager } = entry;
    const provider = tunnel.getTunnelProvider(id);
    const enabled = { success: false, needsLogin: true };
    const disabled = { success: true };
    manager[entry.enable].mockResolvedValueOnce(enabled);
    manager[entry.disable].mockResolvedValueOnce(disabled);

    await expect(provider.enable(5354)).resolves.toBe(enabled);
    await expect(provider.disable()).resolves.toBe(disabled);
    expect(manager[entry.enable].mock.calls).toEqual([[5354]]);
    expect(manager[entry.disable].mock.calls).toEqual([[]]);

    const enableError = new Error("enable failed");
    const disableError = new Error("disable failed");
    manager[entry.enable].mockRejectedValueOnce(enableError);
    manager[entry.disable].mockRejectedValueOnce(disableError);
    await expect(provider.enable()).rejects.toBe(enableError);
    await expect(provider.disable()).rejects.toBe(disableError);
    expect(manager[entry.enable].mock.calls[1]).toEqual([undefined]);
  });

  it.each(PROVIDERS)("reads the live $id service and reconnecting flag", (entry) => {
    const { id, manager } = entry;
    const provider = tunnel.getTunnelProvider(id);
    const service = { cancelToken: { cancelled: false }, lastRestartAt: 0 };
    manager[entry.getService].mockReturnValue(service);
    manager[entry.isReconnecting].mockReturnValueOnce(false).mockReturnValueOnce(true);

    expect(provider.getService()).toBe(service);
    service.lastRestartAt = 42;
    expect(provider.getService().lastRestartAt).toBe(42);
    expect(provider.isReconnecting()).toBe(false);
    expect(provider.isReconnecting()).toBe(true);
    expect(manager[entry.enable]).not.toHaveBeenCalled();
  });

  it.each(PROVIDERS)("reports $id status from manager fields without inferring ownership", async (entry) => {
    const { id, manager } = entry;
    const details = {
      enabled: false,
      running: false,
      tunnelUrl: "",
      externalTunnel: true,
      systemTailscale: true,
    };
    const snapshot = structuredClone(details);
    manager[entry.getStatus].mockResolvedValueOnce(details);

    const status = await tunnel.getTunnelProvider(id).getStatus();

    expect(status).toEqual({ providerId: id, enabled: false, running: false, tunnelUrl: "", details });
    expect(status.details).toBe(details);
    expect(details).toEqual(snapshot);
    expect(manager[entry.enable]).not.toHaveBeenCalled();
    expect(manager[entry.disable]).not.toHaveBeenCalled();
  });

  it.each(
    PROVIDERS.flatMap(({ id, enable, disable, getStatus, getService, isReconnecting }) => {
      const key = `${id}Manager`;
      return Object.entries({ enable, disable, getStatus, getService, isReconnecting })
        .map(([method, name]) => ({ id, key, method, name }));
    }),
  )("refuses to load when the $id manager has no $method()", async ({ id, key, method, name }) => {
    // Mutate the hoisted fake export in place instead of queueing vi.doMock()
    // across iterations: Vitest's BareModuleMocker resolves consecutive mock
    // registrations in parallel via Promise.all, so a slow finally restore can
    // overwrite the next case's missing-export mock under CI load.
    const original = fakes[key][name];
    fakes[key][name] = undefined;
    vi.resetModules();
    try {
      await expect(import("@/lib/tunnel")).rejects.toThrow(`Tunnel provider "${id}" is missing ${method}()`);
      expect(modules[key]).toContain(name);
      expectNoEffects();
      expect(original).not.toHaveBeenCalled();
    } finally {
      fakes[key][name] = original;
      vi.resetModules();
    }
  });
});
