import { describe, expect, it, vi } from "vitest";
import { assertTunnelProvider, createTunnelProvider } from "@/lib/tunnel/shared/providerContract.js";

// Every manager operation here is an inert fake. The contract module imports no
// manager, so no daemon, process, network, HOME or DATA_DIR is involved.

const METHODS = ["enable", "disable", "getStatus", "getService", "isReconnecting"];

function fakeOperations(overrides = {}) {
  return {
    providerId: "fake",
    enable: vi.fn(),
    disable: vi.fn(),
    getStatus: vi.fn(),
    getService: vi.fn(),
    isReconnecting: vi.fn(),
    ...overrides,
  };
}

function expectNoCalls(operations) {
  for (const name of METHODS) {
    if (vi.isMockFunction(operations[name])) expect(operations[name]).not.toHaveBeenCalled();
  }
}

describe("tunnel provider contract", () => {
  it("exposes the common interface without calling any operation", () => {
    const operations = fakeOperations();
    const provider = createTunnelProvider(operations);

    expect(Object.keys(provider).sort()).toEqual(["providerId", ...METHODS].sort());
    expect(provider.providerId).toBe("fake");
    expect(assertTunnelProvider(provider)).toBe(provider);
    expectNoCalls(operations);
  });

  it.each([undefined, null, "cloudflare", [], () => {}])("refuses a missing provider: %s", (value) => {
    expect(() => createTunnelProvider(value)).toThrow(TypeError);
    expect(() => assertTunnelProvider(value)).toThrow("Tunnel provider is missing");
  });

  it.each([undefined, "", 7])("refuses provider id %s before any effect", (providerId) => {
    const operations = fakeOperations({ providerId });

    expect(() => createTunnelProvider(operations)).toThrow("missing providerId");
    expectNoCalls(operations);
  });

  it.each(METHODS)("refuses a missing or non-function %s before any effect", (name) => {
    for (const value of [undefined, null, true]) {
      const operations = fakeOperations({ [name]: value });

      expect(() => createTunnelProvider(operations)).toThrow(TypeError);
      expect(() => assertTunnelProvider(operations)).toThrow(`is missing ${name}()`);
      expectNoCalls(operations);
    }
  });

  it("passes the port to enable and returns its result unchanged", async () => {
    const result = { success: false, needsLogin: true, authUrl: "https://login.invalid" };
    const pending = Promise.resolve(result);
    const operations = fakeOperations({ enable: vi.fn(() => pending) });
    const provider = createTunnelProvider(operations);

    const returned = provider.enable(4321);

    expect(returned).toBe(pending);
    expect(await returned).toBe(result);
    expect(operations.enable.mock.calls).toEqual([[4321]]);
  });

  it("leaves an omitted port to the manager default", () => {
    const enable = vi.fn((localPort = 20128) => localPort);
    const provider = createTunnelProvider(fakeOperations({ enable }));

    expect(provider.enable()).toBe(20128);
  });

  it("returns the disable result unchanged and passes it no arguments", async () => {
    const result = { success: true };
    const pending = Promise.resolve(result);
    const operations = fakeOperations({ disable: vi.fn(() => pending) });
    const provider = createTunnelProvider(operations);

    const returned = provider.disable("ignored");

    expect(returned).toBe(pending);
    expect(await returned).toBe(result);
    expect(operations.disable.mock.calls).toEqual([[]]);
  });

  it.each(["enable", "disable", "getStatus"])("passes a rejected %s error through unchanged", async (name) => {
    const error = new Error("manager failed");
    const provider = createTunnelProvider(fakeOperations({ [name]: vi.fn(() => Promise.reject(error)) }));

    await expect(provider[name](1)).rejects.toBe(error);
  });

  it.each(["enable", "disable", "getService", "isReconnecting"])("passes a thrown %s error through unchanged", (name) => {
    const error = new Error("manager threw");
    const provider = createTunnelProvider(fakeOperations({
      [name]: vi.fn(() => { throw error; }),
    }));

    let caught;
    try {
      provider[name](1);
    } catch (e) {
      caught = e;
    }
    expect(caught).toBe(error);
  });

  it("returns the same live service object", () => {
    const service = { spawnInProgress: false, activeLocalPort: null };
    const provider = createTunnelProvider(fakeOperations({ getService: () => service }));

    const first = provider.getService();
    service.activeLocalPort = 4321;

    expect(first).toBe(service);
    expect(provider.getService()).toBe(service);
    expect(first.activeLocalPort).toBe(4321);
  });

  it("reads the reconnecting flag on every call", () => {
    const service = { spawnInProgress: false };
    const provider = createTunnelProvider(fakeOperations({ isReconnecting: () => service.spawnInProgress }));

    expect(provider.isReconnecting()).toBe(false);
    service.spawnInProgress = true;
    expect(provider.isReconnecting()).toBe(true);
    service.spawnInProgress = false;
    expect(provider.isReconnecting()).toBe(false);
  });

  it.each([
    ["cloudflare", {
      enabled: true,
      settingsEnabled: true,
      tunnelUrl: "https://direct.invalid",
      shortId: "abc123",
      publicUrl: "https://rabc123.invalid",
      running: true,
      externalTunnel: null,
      allUrls: ["https://rabc123.invalid", "https://direct.invalid"],
    }],
    // An external cloudflared is not the app's tunnel.
    ["cloudflare", {
      enabled: false,
      settingsEnabled: true,
      tunnelUrl: "",
      shortId: "",
      publicUrl: "",
      running: false,
      externalTunnel: { running: true, tunnelUrl: "https://external.invalid" },
      allUrls: ["https://external.invalid"],
    }],
    // A system Tailscale daemon is not the app's funnel.
    ["tailscale", {
      enabled: false,
      settingsEnabled: false,
      tunnelUrl: "",
      running: false,
      loggedIn: false,
      systemTailscale: { running: true, tunnelUrl: "https://system.invalid" },
    }],
    // Running while disabled is reported as the manager reports it.
    ["tailscale", {
      enabled: false,
      settingsEnabled: false,
      tunnelUrl: "https://funnel.invalid",
      running: true,
      loggedIn: true,
      systemTailscale: null,
    }],
  ])("copies the common %s status fields and keeps details untouched", async (providerId, details) => {
    const snapshot = structuredClone(details);
    Object.freeze(details);
    const operations = fakeOperations({ providerId, getStatus: vi.fn(async () => details) });
    const provider = createTunnelProvider(operations);

    const status = await provider.getStatus();

    expect(status).toStrictEqual({
      providerId,
      enabled: snapshot.enabled,
      running: snapshot.running,
      tunnelUrl: snapshot.tunnelUrl,
      details,
    });
    expect(status.details).toBe(details);
    expect(details).toStrictEqual(snapshot);
    expect(operations.enable).not.toHaveBeenCalled();
    expect(operations.disable).not.toHaveBeenCalled();
  });

  it("reads a fresh status on every call", async () => {
    const getStatus = vi.fn()
      .mockResolvedValueOnce({ enabled: false, running: false, tunnelUrl: "" })
      .mockResolvedValueOnce({ enabled: true, running: true, tunnelUrl: "https://new.invalid" });
    const provider = createTunnelProvider(fakeOperations({ getStatus }));

    expect((await provider.getStatus()).running).toBe(false);
    expect((await provider.getStatus()).tunnelUrl).toBe("https://new.invalid");
    expect(getStatus).toHaveBeenCalledTimes(2);
  });
});
