import { beforeEach, describe, expect, it, vi } from "vitest";

const manager = vi.hoisted(() => ({
  enableTailscale: vi.fn(),
  disableTailscale: vi.fn(),
  getTailscaleStatus: vi.fn(),
  getTailscaleService: vi.fn(),
  isTailscaleReconnecting: vi.fn(),
}));

vi.mock("@/lib/tunnel/tailscale/manager.js", () => manager);

import { tailscaleProvider } from "@/lib/tunnel/tailscale/provider.js";

describe("Tailscale provider", () => {
  beforeEach(() => vi.clearAllMocks());

  it("binds without invoking manager operations", async () => {
    vi.resetModules();
    const { tailscaleProvider: provider } = await import("@/lib/tunnel/tailscale/provider.js");
    expect(provider.providerId).toBe("tailscale");
    for (const operation of Object.values(manager)) expect(operation).not.toHaveBeenCalled();
  });

  it("passes ports and unsuccessful enable results through unchanged", async () => {
    const login = { success: false, needsLogin: true, authUrl: "https://login.example" };
    const funnel = { success: false, funnelNotEnabled: true, enableUrl: "https://enable.example" };
    manager.enableTailscale.mockResolvedValueOnce(login).mockResolvedValueOnce(funnel);
    expect(await tailscaleProvider.enable()).toBe(login);
    expect(await tailscaleProvider.enable(4321)).toBe(funnel);
    expect(manager.enableTailscale.mock.calls).toEqual([[undefined], [4321]]);
  });

  it("passes disable results and operation errors through unchanged", async () => {
    const result = { success: true };
    const error = new Error("manager failure");
    manager.disableTailscale.mockResolvedValueOnce(result).mockRejectedValueOnce(error);
    expect(await tailscaleProvider.disable()).toBe(result);
    await expect(tailscaleProvider.disable()).rejects.toBe(error);
    manager.enableTailscale.mockRejectedValueOnce(error);
    await expect(tailscaleProvider.enable()).rejects.toBe(error);
  });

  it("uses manager status fields and preserves the original details", async () => {
    const status = { enabled: false, running: false, tunnelUrl: "", systemTailscale: { running: true, tunnelUrl: "https://external.example" } };
    manager.getTailscaleStatus.mockResolvedValue(status);
    const actual = await tailscaleProvider.getStatus();
    expect(actual).toEqual({ providerId: "tailscale", enabled: false, running: false, tunnelUrl: "", details: status });
    expect(actual.details).toBe(status);
  });

  it("returns the live service and delegates reconnection on every call", () => {
    const service = { spawnInProgress: false };
    manager.getTailscaleService.mockReturnValue(service);
    manager.isTailscaleReconnecting.mockImplementation(() => service.spawnInProgress);
    expect(tailscaleProvider.getService()).toBe(service);
    expect(tailscaleProvider.isReconnecting()).toBe(false);
    service.spawnInProgress = true;
    expect(tailscaleProvider.getService()).toBe(service);
    expect(tailscaleProvider.isReconnecting()).toBe(true);
    expect(manager.isTailscaleReconnecting).toHaveBeenCalledTimes(2);
  });
});
