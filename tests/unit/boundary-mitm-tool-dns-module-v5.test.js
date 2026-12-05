/**
 * #2287 tool DNS / certificate trust boundary. Runs the production factory with
 * the real start gate, root-CA lock wrapper and settings adapter. DNS, trust,
 * sudo, lock sockets and the DB are in-memory ports; only a temp file is read.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const require = createRequire(import.meta.url);
const { createToolDnsLifecycle } = require("../../src/mitm/toolDnsLifecycle.js");
const { createSettingsAdapter } = require("../../src/mitm/settingsAdapter.js");
const { createStartGate } = require("../../src/mitm/startLock.js");
const { withRootCALock } = require("../../src/mitm/serverBootstrap.js");

const dirs = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function deferred() {
  let resolve;
  const promise = new Promise((res) => { resolve = res; });
  return { promise, resolve };
}

function fixture({
  settings = { dnsToolEnabled: { copilot: true } },
  running = true,
  cached = null,
  rootCA = true,
  platform = "linux",
  sudoAvailable = true,
  passwordRequired = true,
  verified = true,
  overrides = {},
} = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tool-dns-"));
  dirs.push(dir);
  const certPath = path.join(dir, "rootCA.crt");
  if (rootCA) fs.writeFileSync(certPath, "synthetic certificate");

  const events = [];
  const db = { settings: structuredClone(settings) };
  const cache = { password: cached };
  const getSettings = vi.fn(async () => structuredClone(db.settings));
  const updateSettings = vi.fn(async (patch) => {
    events.push(["db", patch]);
    db.settings = { ...db.settings, ...patch };
  });
  const adapter = createSettingsAdapter({
    getCachedPassword: () => cache.password,
    setCachedPassword: (password) => { cache.password = password; },
  });
  adapter.initDbHooks(getSettings, updateSettings);

  const startGate = createStartGate({
    acquire: async () => { events.push(["gate:acquire"]); return {}; },
    release: async () => { events.push(["gate:release"]); },
  });
  const rootCALock = {
    acquire: async () => { events.push(["ca:acquire"]); return {}; },
    release: async () => { events.push(["ca:release"]); },
  };

  const ports = {
    startGate,
    getMitmStatus: vi.fn(async () => { events.push(["status"]); return { running }; }),
    getInMemoryPassword: vi.fn(async (provided) => {
      events.push(["password"]);
      return adapter.getInMemoryPassword(provided);
    }),
    addDNSEntry: vi.fn(async (tool, password) => { events.push(["dns:add", tool, password]); }),
    removeDNSEntry: vi.fn(async (tool, password) => { events.push(["dns:remove", tool, password]); }),
    saveDnsToolState: vi.fn(adapter.saveDnsToolState),
    withRootCALock: vi.fn((operation) => withRootCALock(operation, rootCALock)),
    fs,
    path,
    MITM_DIR: dir,
    IS_WIN: platform === "win32",
    IS_MAC: platform === "darwin",
    isSudoAvailable: vi.fn(() => sudoAvailable),
    isSudoPasswordRequired: vi.fn(() => passwordRequired),
    installCert: vi.fn(async (password, file) => { events.push(["cert:install", password, file]); }),
    checkCertInstalled: vi.fn(async (file) => { events.push(["cert:check", file]); return verified; }),
    setCachedPassword: vi.fn((password) => { events.push(["password:cache", password]); cache.password = password; }),
    log: vi.fn(),
    ...overrides,
  };
  const names = () => events.map(([name]) => name);
  return {
    ...createToolDnsLifecycle(ports),
    ports, events, names, db, cache, certPath, rootCALock, getSettings, updateSettings,
  };
}

describe("createToolDnsLifecycle", () => {
  it("exposes only the three routines and calls no port while being built", () => {
    const f = fixture();
    expect(Object.keys(createToolDnsLifecycle(f.ports))).toEqual(["enableToolDNS", "disableToolDNS", "trustCert"]);
    expect(f.events).toEqual([]);
    expect(f.getSettings).not.toHaveBeenCalled();
  });

  describe("enableToolDNS", () => {
    it("checks the server, maps DNS, then persists the desired state under the gate", async () => {
      const f = fixture();
      await expect(f.enableToolDNS("antigravity", "typed")).resolves.toEqual({ success: true });
      expect(f.names()).toEqual(["gate:acquire", "status", "password", "dns:add", "db", "gate:release"]);
      expect(f.ports.addDNSEntry).toHaveBeenCalledWith("antigravity", "typed");
      expect(f.db.settings.dnsToolEnabled).toEqual({ copilot: true, antigravity: true });
      expect(f.cache.password).toBeNull();
    });

    it("falls back to the live cached password", async () => {
      const f = fixture();
      f.cache.password = "cached-later";
      await f.enableToolDNS("antigravity");
      expect(f.ports.addDNSEntry).toHaveBeenCalledWith("antigravity", "cached-later");
    });

    it("refuses while the server is stopped without reading a credential or mutating", async () => {
      const f = fixture({ running: false });
      await expect(f.enableToolDNS("antigravity", "typed"))
        .rejects.toThrow("MITM server is not running. Start the server first.");
      expect(f.names()).toEqual(["gate:acquire", "status", "gate:release"]);
    });

    it("leaves desired state alone when the DNS port refuses the tool", async () => {
      const refusal = new Error("Unknown tool: nope");
      const f = fixture({ overrides: { addDNSEntry: vi.fn(async () => { throw refusal; }) } });
      await expect(f.enableToolDNS("nope", "typed")).rejects.toBe(refusal);
      expect(f.ports.saveDnsToolState).not.toHaveBeenCalled();
      expect(f.ports.removeDNSEntry).not.toHaveBeenCalled();
      expect(f.updateSettings).not.toHaveBeenCalled();
    });

    it("rejects before any DNS change when the legacy credential purge fails", async () => {
      const failure = new Error("purge denied");
      const f = fixture({ settings: { mitmSudoEncrypted: "legacy" } });
      f.updateSettings.mockRejectedValueOnce(failure);
      await expect(f.enableToolDNS("antigravity", "typed")).rejects.toBe(failure);
      expect(f.ports.addDNSEntry).not.toHaveBeenCalled();
      expect(f.ports.saveDnsToolState).not.toHaveBeenCalled();
    });

    it("removes the new mapping and rethrows when persistence fails", async () => {
      const failure = new Error("db write failed");
      const f = fixture();
      f.updateSettings.mockRejectedValueOnce(failure);
      await expect(f.enableToolDNS("antigravity", "typed")).rejects.toBe(failure);
      expect(f.ports.removeDNSEntry).toHaveBeenCalledWith("antigravity", "typed");
      expect(f.names()).toEqual(["gate:acquire", "status", "password", "dns:add", "dns:remove", "gate:release"]);
      expect(failure).not.toHaveProperty("rollbackError");
    });

    it("keeps the persistence error primary when the rollback also fails", async () => {
      const failure = new Error("db write failed");
      const rollback = new Error("hosts denied");
      const f = fixture({ overrides: { removeDNSEntry: vi.fn(async () => { throw rollback; }) } });
      f.updateSettings.mockRejectedValueOnce(failure);
      await expect(f.enableToolDNS("antigravity", "typed")).rejects.toBe(failure);
      expect(failure.rollbackError).toBe(rollback);
    });
  });

  describe("disableToolDNS", () => {
    it("unmaps then persists without requiring a running server", async () => {
      const f = fixture({ running: false, cached: "cached" });
      await expect(f.disableToolDNS("copilot")).resolves.toEqual({ success: true });
      expect(f.names()).toEqual(["gate:acquire", "password", "dns:remove", "db", "gate:release"]);
      expect(f.ports.removeDNSEntry).toHaveBeenCalledWith("copilot", "cached");
      expect(f.ports.getMitmStatus).not.toHaveBeenCalled();
      expect(f.db.settings.dnsToolEnabled).toEqual({ copilot: false });
    });

    it("leaves desired state alone when the DNS port fails", async () => {
      const refusal = new Error("Unknown tool: nope");
      const f = fixture({ overrides: { removeDNSEntry: vi.fn(async () => { throw refusal; }) } });
      await expect(f.disableToolDNS("nope", "typed")).rejects.toBe(refusal);
      expect(f.ports.saveDnsToolState).not.toHaveBeenCalled();
      expect(f.ports.addDNSEntry).not.toHaveBeenCalled();
    });

    it("restores the mapping and rethrows when persistence fails", async () => {
      const failure = new Error("db write failed");
      const f = fixture();
      f.updateSettings.mockRejectedValueOnce(failure);
      await expect(f.disableToolDNS("copilot", "typed")).rejects.toBe(failure);
      expect(f.ports.addDNSEntry).toHaveBeenCalledWith("copilot", "typed");
      expect(f.names()).toEqual(["gate:acquire", "password", "dns:remove", "dns:add", "gate:release"]);
      expect(f.db.settings.dnsToolEnabled).toEqual({ copilot: true });
      expect(failure).not.toHaveProperty("rollbackError");
    });

    it("keeps the persistence error primary when restoring also fails", async () => {
      const failure = new Error("db write failed");
      const rollback = new Error("hosts denied");
      const f = fixture({ overrides: { addDNSEntry: vi.fn(async () => { throw rollback; }) } });
      f.updateSettings.mockRejectedValueOnce(failure);
      await expect(f.disableToolDNS("copilot", "typed")).rejects.toBe(failure);
      expect(failure.rollbackError).toBe(rollback);
    });
  });

  it("waits for the running lifecycle operation instead of overlapping it", async () => {
    const held = deferred();
    const f = fixture({ overrides: { addDNSEntry: vi.fn(() => held.promise) } });
    const enabling = f.enableToolDNS("antigravity", "typed");
    await vi.waitFor(() => expect(f.ports.addDNSEntry).toHaveBeenCalled());
    const disabling = f.disableToolDNS("antigravity", "typed");
    const trusting = f.trustCert("typed");
    await new Promise((resolve) => setImmediate(resolve));
    expect(f.ports.removeDNSEntry).not.toHaveBeenCalled();
    expect(f.ports.withRootCALock).not.toHaveBeenCalled();
    held.resolve();
    await Promise.all([enabling, disabling, trusting]);
    expect(f.db.settings.dnsToolEnabled.antigravity).toBe(false);
    expect(f.ports.installCert).toHaveBeenCalledTimes(1);
  });

  describe("trustCert", () => {
    it("installs under both locks and caches the password only afterwards", async () => {
      const f = fixture();
      await expect(f.trustCert("typed")).resolves.toBeUndefined();
      expect(f.names()).toEqual([
        "gate:acquire", "ca:acquire", "password", "cert:install", "password:cache", "ca:release", "gate:release",
      ]);
      expect(f.ports.installCert).toHaveBeenCalledWith("typed", f.certPath);
      expect(f.cache.password).toBe("typed");
      expect(f.ports.checkCertInstalled).not.toHaveBeenCalled();
      expect(f.updateSettings).not.toHaveBeenCalled();
    });

    it("refuses a missing Root CA before reading a credential or installing", async () => {
      const f = fixture({ rootCA: false });
      await expect(f.trustCert("typed")).rejects.toThrow("Root CA not found. Start server first to generate it.");
      expect(f.names()).toEqual(["gate:acquire", "ca:acquire", "ca:release", "gate:release"]);
    });

    it("refuses when a required sudo password is absent", async () => {
      const f = fixture();
      await expect(f.trustCert()).rejects.toThrow("Sudo password required to trust certificate");
      expect(f.ports.installCert).not.toHaveBeenCalled();
      expect(f.ports.setCachedPassword).not.toHaveBeenCalled();
    });

    it("installs without caching when no password is needed", async () => {
      const f = fixture({ passwordRequired: false });
      await f.trustCert();
      expect(f.ports.installCert).toHaveBeenCalledWith(null, f.certPath);
      expect(f.ports.setCachedPassword).not.toHaveBeenCalled();
    });

    it.each(["win32", "darwin"])("stays on the privileged path on %s without a sudo binary", async (platform) => {
      const f = fixture({ platform, sudoAvailable: false, passwordRequired: false });
      await f.trustCert("typed");
      expect(f.ports.isSudoAvailable).not.toHaveBeenCalled();
      expect(f.ports.installCert).toHaveBeenCalledWith("typed", f.certPath);
      expect(f.ports.checkCertInstalled).not.toHaveBeenCalled();
      expect(f.cache.password).toBe("typed");
    });

    it.each([true, false])("uses user trust without sudo and never caches (verified=%s)", async (verified) => {
      const f = fixture({ sudoAvailable: false, verified });
      await expect(f.trustCert("typed")).resolves.toBeUndefined();
      expect(f.names()).toEqual([
        "gate:acquire", "ca:acquire", "password", "cert:install", "cert:check", "ca:release", "gate:release",
      ]);
      expect(f.ports.installCert).toHaveBeenCalledWith(null, f.certPath);
      expect(f.ports.checkCertInstalled).toHaveBeenCalledWith(f.certPath);
      expect(f.ports.isSudoPasswordRequired).not.toHaveBeenCalled();
      expect(f.ports.setCachedPassword).not.toHaveBeenCalled();
      expect(f.ports.log.mock.calls).toEqual(verified ? [] : [[
        `🔐 Cert: system trust unavailable and no verifiable NSS database exists. Use file: ${f.certPath}`,
      ]]);
    });

    it.each([true, false])("propagates an install failure and releases both locks (sudo=%s)", async (sudoAvailable) => {
      const failure = new Error("install refused");
      const f = fixture({ sudoAvailable, overrides: { installCert: vi.fn(async () => { throw failure; }) } });
      await expect(f.trustCert("typed")).rejects.toBe(failure);
      expect(f.ports.setCachedPassword).not.toHaveBeenCalled();
      expect(f.ports.checkCertInstalled).not.toHaveBeenCalled();
      expect(f.names().slice(-2)).toEqual(["ca:release", "gate:release"]);
    });

    it("propagates a verification failure", async () => {
      const failure = new Error("check failed");
      const f = fixture({
        sudoAvailable: false,
        overrides: { checkCertInstalled: vi.fn(async () => { throw failure; }) },
      });
      await expect(f.trustCert("typed")).rejects.toBe(failure);
      expect(f.ports.log).not.toHaveBeenCalled();
    });

    it("rejects before installing when the legacy credential purge fails", async () => {
      const failure = new Error("purge denied");
      const f = fixture({ settings: { mitmSudoEncrypted: "legacy" } });
      f.updateSettings.mockRejectedValueOnce(failure);
      await expect(f.trustCert("typed")).rejects.toBe(failure);
      expect(f.ports.installCert).not.toHaveBeenCalled();
    });

    it("surfaces a Root CA lock release failure", async () => {
      const failure = new Error("release failed");
      const f = fixture();
      f.rootCALock.release = async () => { throw failure; };
      await expect(f.trustCert("typed")).rejects.toBe(failure);
      expect(f.names().at(-1)).toBe("gate:release");
    });
  });
});
