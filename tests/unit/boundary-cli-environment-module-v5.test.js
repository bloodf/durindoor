import { createRequire } from "node:module";
import { describe, expect, it, vi } from "vitest";

/**
 * Every effect port below is a fake: no interface is enumerated, no host file
 * is read and no command or browser is started.
 */
const require = createRequire(import.meta.url);
const modulePath = require.resolve("../../cli/src/cli/launcherEnvironment.js");
const { createLauncherEnvironment } = require(modulePath);

function setup({ interfaces = () => ({}), env = {}, platform = "linux", files = {} } = {}) {
  const ports = {
    os: { networkInterfaces: vi.fn(interfaces) },
    fs: {
      existsSync: vi.fn((file) => Object.hasOwn(files, file)),
      readFileSync: vi.fn((file) => files[file]),
    },
    process: { env, platform },
    exec: vi.fn(),
    console: { log: vi.fn() },
  };
  return { ports, api: createLauncherEnvironment(ports) };
}

const ipv4 = (address, internal = false) => ({ family: "IPv4", internal, address });

describe("launcher environment module shape", () => {
  it("is a dependency-free CommonJS module with one export", () => {
    expect(Object.keys(require(modulePath))).toEqual(["createLauncherEnvironment"]);
    expect(require.cache[modulePath].children).toEqual([]);
  });

  it("touches no port while the factory is created", () => {
    const { ports, api } = setup();
    expect(Object.keys(api)).toEqual(["getLanIp", "isRestrictedEnvironment", "openBrowser"]);
    for (const effect of [ports.os.networkInterfaces, ports.fs.existsSync, ports.fs.readFileSync, ports.exec, ports.console.log]) {
      expect(effect).not.toHaveBeenCalled();
    }
  });
});

describe("getLanIp", () => {
  const lanIp = (interfaces) => setup({ interfaces }).api.getLanIp();

  it("returns the first external IPv4 in interface and address order", () => {
    expect(lanIp(() => ({
      lo: [ipv4("127.0.0.1", true)],
      zz0: [{ family: "IPv6", internal: false, address: "fe80::1" }, ipv4("10.0.0.5"), ipv4("10.0.0.6")],
      aa0: [ipv4("192.168.1.2")],
    }))).toBe("10.0.0.5");
  });

  it("skips empty entries and matches only the string family", () => {
    expect(lanIp(() => ({ a: undefined, b: null, c: [{ family: 4, internal: false, address: "10.0.0.9" }], d: [ipv4("10.0.0.7")] }))).toBe("10.0.0.7");
  });

  it("returns null when enumeration works but finds no external IPv4", () => {
    expect(lanIp(() => ({}))).toBeNull();
    expect(lanIp(() => ({ lo: [ipv4("127.0.0.1", true)] }))).toBeNull();
  });

  it("returns undefined, not null, when enumeration fails", () => {
    expect(lanIp(() => { throw new Error("uv_interface_addresses failed"); })).toBeUndefined();
    expect(lanIp(() => undefined)).toBeUndefined();
  });

  it("calls networkInterfaces on the os port and re-reads it each time", () => {
    let current = ipv4("10.0.0.1");
    const os = { networkInterfaces() { expect(this).toBe(os); return { en0: [current] }; } };
    const { getLanIp } = createLauncherEnvironment({ ...setup().ports, os });
    expect(getLanIp()).toBe("10.0.0.1");
    current = ipv4("10.0.0.2");
    expect(getLanIp()).toBe("10.0.0.2");
  });
});

describe("isRestrictedEnvironment", () => {
  const detect = (options) => setup(options).api.isRestrictedEnvironment();

  it("reports Codespaces from either variable without reading files", () => {
    for (const env of [{ CODESPACES: "true" }, { GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN: "app.github.dev" }]) {
      const { ports, api } = setup({ env, files: { "/.dockerenv": "" } });
      expect(api.isRestrictedEnvironment()).toBe("GitHub Codespaces");
      expect(ports.fs.existsSync).not.toHaveBeenCalled();
    }
  });

  it("ignores other CODESPACES values and an empty forwarding domain", () => {
    expect(detect({ env: { CODESPACES: "1", GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN: "" } })).toBeNull();
  });

  it("reports Docker from the marker file without reading cgroup", () => {
    const { ports, api } = setup({ files: { "/.dockerenv": "" } });
    expect(api.isRestrictedEnvironment()).toBe("Docker");
    expect(ports.fs.existsSync.mock.calls).toEqual([["/.dockerenv"]]);
    expect(ports.fs.readFileSync).not.toHaveBeenCalled();
  });

  it("reports Docker only when cgroup names it", () => {
    const { ports, api } = setup({ files: { "/proc/1/cgroup": "12:cpu:/docker/abc" } });
    expect(api.isRestrictedEnvironment()).toBe("Docker");
    expect(ports.fs.readFileSync.mock.calls).toEqual([["/proc/1/cgroup", "utf8"]]);
    expect(detect({ files: { "/proc/1/cgroup": "0::/init.scope" } })).toBeNull();
  });

  it("returns null without reading a missing cgroup file", () => {
    const { ports, api } = setup();
    expect(api.isRestrictedEnvironment()).toBeNull();
    expect(ports.fs.readFileSync).not.toHaveBeenCalled();
  });

  it("lets a cgroup read failure reach the caller", () => {
    const { ports, api } = setup({ files: { "/proc/1/cgroup": "" } });
    const failure = new Error("EACCES");
    ports.fs.readFileSync.mockImplementation(() => { throw failure; });
    expect(() => api.isRestrictedEnvironment()).toThrow(failure);
  });

  it("observes environment changes made after creation", () => {
    const { ports, api } = setup();
    expect(api.isRestrictedEnvironment()).toBeNull();
    ports.process.env = { CODESPACES: "true" };
    expect(api.isRestrictedEnvironment()).toBe("GitHub Codespaces");
  });
});

describe("openBrowser", () => {
  const url = "http://localhost:20128/dashboard";

  it.each([
    ["darwin", `open "${url}"`],
    ["win32", `start "" "${url}"`],
    ["linux", `xdg-open "${url}"`],
    ["freebsd", `xdg-open "${url}"`],
  ])("runs one %s command line with hidden windows", (platform, command) => {
    const { ports, api } = setup({ platform });
    expect(api.openBrowser(url)).toBeUndefined();
    expect(ports.exec.mock.calls).toEqual([[command, { windowsHide: true }, expect.any(Function)]]);
    expect(ports.console.log).not.toHaveBeenCalled();
  });

  it("reads the platform at call time", () => {
    const { ports, api } = setup({ platform: "linux" });
    ports.process.platform = "darwin";
    api.openBrowser(url);
    expect(ports.exec.mock.calls[0][0]).toBe(`open "${url}"`);
  });

  it("prints the manual URL only when the command reports an error", () => {
    const { ports, api } = setup();
    api.openBrowser(url);
    const done = ports.exec.mock.calls[0][2];
    done(null);
    expect(ports.console.log).not.toHaveBeenCalled();
    done(new Error("xdg-open: not found"));
    expect(ports.console.log.mock.calls).toEqual([[`Open browser manually: ${url}`]]);
  });

  it("does not swallow a synchronous exec failure", () => {
    const { ports, api } = setup();
    const failure = new Error("spawn EMFILE");
    ports.exec.mockImplementation(() => { throw failure; });
    expect(() => api.openBrowser(url)).toThrow(failure);
    expect(ports.console.log).not.toHaveBeenCalled();
  });
});
