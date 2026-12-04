import { describe, it, expect, vi } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { createSettingsAdapter } = require("../../src/mitm/settingsAdapter.js");

describe("MITM settings adapter", () => {
  it("retains missing-hook defaults and private per-instance caches", async () => {
    const adapter = createSettingsAdapter();
    adapter.setCachedPassword("private-fixture");
    expect(await adapter.getInMemoryPassword()).toBe("private-fixture");
    expect(await createSettingsAdapter().getInMemoryPassword()).toBeNull();
    expect(await adapter.loadEncryptedPassword()).toBeNull();
    expect(await adapter.loadDnsToolState()).toEqual({});
    expect(await adapter.resolveMitmRouterBaseUrl()).toBe("http://localhost:20128");
    await adapter.saveMitmSettings(true);
    await adapter.clearEncryptedPassword();
    await adapter.saveDnsToolState("cursor", true);
    expect(adapter.getSettingsHook()).toBeNull();
    expect(adapter.getUpdateSettingsHook()).toBeNull();
  });

  it("does not retain manager dependencies across require-cache reloads", async () => {
    const first = createSettingsAdapter({ getCachedPassword: () => "first-fixture" });
    first.initDbHooks(async () => ({}), vi.fn());
    const modulePath = require.resolve("../../src/mitm/settingsAdapter.js");
    delete require.cache[modulePath];
    const second = require(modulePath).createSettingsAdapter({ getCachedPassword: () => "second-fixture" });
    expect(second.getSettingsHook()).toBeNull();
    expect(await second.getInMemoryPassword()).toBe("second-fixture");
    expect(await first.getInMemoryPassword()).toBe("first-fixture");
  });

  it("replaces injected hooks and exposes the current hooks for manager writes", async () => {
    const adapter = createSettingsAdapter();
    const firstRead = vi.fn(async () => ({}));
    const firstWrite = vi.fn();
    const read = vi.fn(async () => ({ dnsToolEnabled: { cursor: true } }));
    const write = vi.fn();
    adapter.initDbHooks(firstRead, firstWrite);
    adapter.initDbHooks(read, write);
    expect(adapter.getSettingsHook()).toBe(read);
    expect(adapter.getUpdateSettingsHook()).toBe(write);
    await adapter.saveMitmSettings(false);
    await adapter.saveDnsToolState("claude", true);
    expect(firstRead).not.toHaveBeenCalled();
    expect(firstWrite).not.toHaveBeenCalled();
    expect(write.mock.calls).toEqual([
      [{ mitmEnabled: false, mitmSudoEncrypted: null }],
      [{ dnsToolEnabled: { cursor: true, claude: true } }]
    ]);
    expect(await adapter.loadDnsToolState()).toEqual({ cursor: true });
  });

  it("uses live cache callbacks and never persists provided or cached passwords", async () => {
    const options = { getCachedPassword: () => "first-fixture", setCachedPassword: vi.fn() };
    const adapter = createSettingsAdapter(options);
    const write = vi.fn();
    adapter.initDbHooks(async () => ({ mitmSudoEncrypted: "legacy-fixture" }), write);
    expect(await adapter.getInMemoryPassword("provided-fixture")).toBe("provided-fixture");
    options.getCachedPassword = () => "second-fixture";
    expect(await adapter.getInMemoryPassword()).toBe("second-fixture");
    adapter.setCachedPassword("memory-fixture");
    expect(options.setCachedPassword).toHaveBeenCalledWith("memory-fixture");
    expect(write.mock.calls).toEqual([[{ mitmSudoEncrypted: null }], [{ mitmSudoEncrypted: null }]]);
  });

  it("fails closed when legacy purge has no writer or a failing writer", async () => {
    const err = vi.fn();
    const cache = vi.fn(() => "cached-fixture");
    const adapter = createSettingsAdapter({ err, getCachedPassword: cache });
    adapter.initDbHooks(async () => ({ mitmSudoEncrypted: "legacy-fixture" }), null);
    await expect(adapter.getInMemoryPassword("provided-fixture")).rejects.toThrow("Settings writer unavailable");
    const failure = new Error("private write failed");
    adapter.initDbHooks(async () => ({ mitmSudoEncrypted: "legacy-fixture" }), async () => { throw failure; });
    await expect(adapter.getInMemoryPassword()).rejects.toBe(failure);
    expect(cache).not.toHaveBeenCalled();
    expect(err).toHaveBeenCalledTimes(2);
  });

  it("propagates desired-state, clear, DNS and purge read errors with diagnostics", async () => {
    const err = vi.fn();
    const adapter = createSettingsAdapter({ err });
    const failure = new Error("fixture failure");
    adapter.initDbHooks(async () => ({}), async () => { throw failure; });
    await expect(adapter.saveMitmSettings(true)).rejects.toBe(failure);
    await expect(adapter.clearEncryptedPassword()).rejects.toBe(failure);
    await expect(adapter.saveDnsToolState("cursor", false)).rejects.toBe(failure);
    adapter.initDbHooks(async () => { throw failure; }, vi.fn());
    await expect(adapter.loadEncryptedPassword()).rejects.toBe(failure);
    await expect(adapter.saveDnsToolState("cursor", true)).rejects.toBe(failure);
    expect(await adapter.loadDnsToolState()).toEqual({});
    expect(err.mock.calls.map(([message]) => message)).toEqual([
      "Failed to save settings: fixture failure",
      "Failed to clear legacy stored sudo credential: fixture failure",
      "Failed to save DNS state: fixture failure",
      "Failed to purge legacy stored sudo credential: fixture failure",
      "Failed to save DNS state: fixture failure"
    ]);
  });

  it("merges absent DNS maps and requires both hooks for writes", async () => {
    const adapter = createSettingsAdapter();
    const write = vi.fn();
    adapter.initDbHooks(null, write);
    await adapter.saveDnsToolState("cursor", true);
    expect(write).not.toHaveBeenCalled();
    adapter.initDbHooks(async () => ({}), write);
    expect(await adapter.loadDnsToolState()).toEqual({});
    await adapter.saveDnsToolState("cursor", false);
    expect(write).toHaveBeenCalledWith({ dnsToolEnabled: { cursor: false } });
  });

  it.each([
    [" https://example.test/router/// ", "https://example.test/router"],
    ["http://localhost:20128/", "http://localhost:20128"],
    ["ftp://example.test", "http://localhost:20128"],
    ["javascript:fixture", "http://localhost:20128"],
    ["invalid", "http://localhost:20128"],
    ["", "http://localhost:20128"],
    [null, "http://localhost:20128"]
  ])("validates router URL %s", async (raw, expected) => {
    const adapter = createSettingsAdapter();
    adapter.initDbHooks(async () => ({ mitmRouterBaseUrl: raw }), null);
    expect(await adapter.resolveMitmRouterBaseUrl()).toBe(expected);
    adapter.initDbHooks(async () => { throw new Error("read failed"); }, null);
    expect(await adapter.resolveMitmRouterBaseUrl()).toBe("http://localhost:20128");
  });
});
