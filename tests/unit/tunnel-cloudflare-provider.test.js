import { beforeEach, describe, expect, it, vi } from "vitest";

const manager = vi.hoisted(() => ({
  enableTunnel: vi.fn(),
  disableTunnel: vi.fn(),
  getTunnelStatus: vi.fn(),
  getTunnelService: vi.fn(),
  isTunnelReconnecting: vi.fn(),
}));
vi.mock("@/lib/tunnel/cloudflare/manager.js", () => manager);

import * as binding from "@/lib/tunnel/cloudflare/provider.js";

const provider = binding.cloudflareProvider;

describe("Cloudflare tunnel provider binding", () => {
  it("binds without effects and retains the legacy exports", () => {
    expect(provider.providerId).toBe("cloudflare");
    for (const [name, operation] of Object.entries(manager)) {
      expect(operation).not.toHaveBeenCalled();
      expect(binding[name]).toBe(operation);
    }
  });

  describe("delegation", () => {
    beforeEach(() => vi.resetAllMocks());

    it("forwards explicit and omitted ports and preserves enable results", async () => {
      const result = { success: true, alreadyRunning: true };
      const pending = Promise.resolve(result);
      manager.enableTunnel.mockImplementation((port = 20128) => port === 20128 ? pending : result);
      expect(provider.enable(4321)).toBe(result);
      expect(provider.enable()).toBe(pending);
      expect(await pending).toBe(result);
      expect(manager.enableTunnel.mock.calls).toEqual([[4321], [undefined]]);
    });

    it("forwards disable without arguments and preserves its result", () => {
      const result = Promise.resolve({ success: true });
      manager.disableTunnel.mockReturnValue(result);
      expect(provider.disable("ignored")).toBe(result);
      expect(manager.disableTunnel.mock.calls).toEqual([[]]);
    });

    it.each([
      ["enable", "enableTunnel"], ["disable", "disableTunnel"],
      ["getService", "getTunnelService"], ["isReconnecting", "isTunnelReconnecting"],
    ])("passes synchronous %s errors through", (method, name) => {
      const error = new Error(name);
      manager[name].mockImplementation(() => { throw error; });
      try { provider[method](); } catch (caught) { expect(caught).toBe(error); return; }
      throw new Error("expected manager error");
    });

    it.each([["enable", "enableTunnel"], ["disable", "disableTunnel"], ["getStatus", "getTunnelStatus"]])(
      "passes rejected %s errors through", async (method, name) => {
        const error = new Error(name);
        manager[name].mockRejectedValue(error);
        await expect(provider[method]()).rejects.toBe(error);
      },
    );

    it("reads the live service and reconnecting state each time", () => {
      const service = { spawnInProgress: false };
      manager.getTunnelService.mockReturnValue(service);
      manager.isTunnelReconnecting.mockImplementation(() => service.spawnInProgress);
      expect(provider.getService()).toBe(service);
      expect(provider.isReconnecting()).toBe(false);
      service.spawnInProgress = true;
      expect(provider.getService()).toBe(service);
      expect(provider.isReconnecting()).toBe(true);
      expect(manager.getTunnelService.mock.calls).toEqual([[], []]);
      expect(manager.isTunnelReconnecting.mock.calls).toEqual([[], []]);
    });

    it("reads current status and preserves external metadata without claiming ownership", async () => {
      const external = Object.freeze({ enabled: false, running: false, tunnelUrl: "", externalTunnel: { running: true, tunnelUrl: "https://external.invalid" } });
      const current = { enabled: true, running: true, tunnelUrl: "https://direct.invalid" };
      manager.getTunnelStatus.mockResolvedValueOnce(external).mockResolvedValueOnce(current);
      const externalStatus = await provider.getStatus();
      expect(externalStatus).toStrictEqual({ providerId: "cloudflare", enabled: false, running: false, tunnelUrl: "", details: external });
      expect(externalStatus.details).toBe(external);
      const status = await provider.getStatus();
      expect(status).toStrictEqual({ providerId: "cloudflare", enabled: true, running: true, tunnelUrl: current.tunnelUrl, details: current });
      expect(status.details).toBe(current);
      expect(manager.getTunnelStatus.mock.calls).toEqual([[], []]);
      expect(manager.enableTunnel).not.toHaveBeenCalled();
      expect(manager.disableTunnel).not.toHaveBeenCalled();
    });
  });
});
