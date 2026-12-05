import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Any import of the app data-dir module from the core or the adapter is a
// regression: it resolves DATA_DIR at module load.
const appDataDirLoaded = vi.hoisted(() => vi.fn());
vi.mock("../../src/lib/dataDir.js", () => {
  appDataDirLoaded();
  return { getDataDir: () => "/must-not-be-used", DATA_DIR: "/must-not-be-used" };
});

const resolveDataDir = vi.hoisted(() => vi.fn(() => "/synthetic-app-data"));
vi.mock("../../src/lib/updater/dataDir.cjs", () => ({ default: { resolveDataDir } }));

const tlsCtorOptions = vi.hoisted(() => []);
const tlsControl = vi.hoisted(() => ({ failNextStart: false }));
vi.mock("tls-client-node", () => ({
  TLSClient: class {
    constructor(options) {
      this.options = options;
      this.stopped = false;
      tlsCtorOptions.push(options);
    }
    async start() {
      if (tlsControl.failNextStart) {
        tlsControl.failNextStart = false;
        throw new Error("start failed");
      }
    }
    stop() {
      this.stopped = true;
    }
  },
}));

const connectResolver = vi.hoisted(() => vi.fn(() => null));
vi.mock("../../open-sse/utils/proxyFetch.js", async (importOriginal) => ({
  ...(await importOriginal()),
  resolveConnectProxyForRequest: connectResolver,
}));

import {
  buildNativeTlsClientOptions,
  resolveTlsClientDownloadDir,
} from "../../open-sse/services/tlsClientDownloadDir.js";
import {
  createGetClient,
  resolveProxyUrl,
  runWithTlsProxyOptions,
} from "../../open-sse/services/tlsClientBase.js";
import { runWithAppTlsRuntime, tlsRuntime } from "../../src/sse/services/tlsRuntime.js";

const PATH_ENV = "DURINDOOR_TLS_NATIVE_LIBRARY_PATH";
const METHOD_ENV = "DURINDOOR_INSTALL_METHOD";

let root;
const at = (name) => join(root, name);
const download = (dir) => ({ runtimeMode: "native", downloadDir: join(dir, "tls-client", "bin") });

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "tls-runtime-port-"));
  writeFileSync(at("lib.so"), "not a shared library");
  writeFileSync(at("unreadable.so"), "x");
  chmodSync(at("unreadable.so"), 0o000);
  mkdirSync(at("dir"));
  symlinkSync(at("lib.so"), at("link.so"));
  symlinkSync(at("gone.so"), at("dangling.so"));
});

afterAll(() => rmSync(root, { recursive: true, force: true }));

beforeEach(() => {
  vi.stubEnv(PATH_ENV, undefined);
  vi.stubEnv(METHOD_ENV, undefined);
  tlsCtorOptions.length = 0;
  tlsControl.failNextStart = false;
  resolveDataDir.mockClear();
  connectResolver.mockReset();
  connectResolver.mockImplementation(() => null);
});

afterEach(() => vi.unstubAllEnvs());

describe("resolveTlsClientDownloadDir", () => {
  it("joins the callback's directory and calls it once per resolution", () => {
    const getDataDir = vi.fn(() => "/synthetic-a");
    expect(resolveTlsClientDownloadDir({ getDataDir })).toBe(join("/synthetic-a", "tls-client", "bin"));
    expect(getDataDir).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["no runtime", undefined],
    ["an empty runtime", {}],
    ["a non-function callback", { getDataDir: "/synthetic-a" }],
  ])("refuses %s instead of falling back to the app", (_, runtime) => {
    expect(() => resolveTlsClientDownloadDir(runtime)).toThrow(TypeError);
  });

  it.each([
    ["a promise", () => Promise.resolve("/synthetic-a")],
    ["an empty string", () => ""],
    ["undefined", () => undefined],
  ])("rejects a callback that returns %s", (_, getDataDir) => {
    expect(() => resolveTlsClientDownloadDir({ getDataDir })).toThrow(/non-empty directory path/);
  });
});

describe("buildNativeTlsClientOptions", () => {
  it.each([undefined, "", "npm", "other"])("downloads into the callback dir for install method %j", (method) => {
    vi.stubEnv(METHOD_ENV, method);
    const getDataDir = vi.fn(() => "/synthetic-b");
    expect(buildNativeTlsClientOptions({ getDataDir })).toStrictEqual(download("/synthetic-b"));
    expect(getDataDir).toHaveBeenCalledTimes(1);
  });

  it("requires the callback only in download mode", () => {
    expect(() => buildNativeTlsClientOptions()).toThrow(/getDataDir/);
    expect(() => buildNativeTlsClientOptions({})).toThrow(/getDataDir/);
  });

  it.each(["lib.so", "link.so"])("uses native override %s and never calls the callback", (name) => {
    const getDataDir = vi.fn(() => "/synthetic-b");
    for (const method of [undefined, "npm", "nix"]) {
      vi.stubEnv(METHOD_ENV, method);
      vi.stubEnv(PATH_ENV, at(name));
      expect(buildNativeTlsClientOptions({ getDataDir })).toStrictEqual({
        runtimeMode: "native",
        nativeLibraryPath: at(name),
      });
      // No callback at all is also fine when the library is explicit.
      expect(buildNativeTlsClientOptions()).toStrictEqual({ runtimeMode: "native", nativeLibraryPath: at(name) });
    }
    expect(getDataDir).not.toHaveBeenCalled();
  });

  it.each([
    ["empty", () => ""],
    ["relative", () => "lib.so"],
    ["missing", () => at("gone.so")],
    ["a dangling symlink", () => at("dangling.so")],
    ["a directory", () => at("dir")],
    ["unreadable", () => at("unreadable.so")],
  ])("rejects a %s library path before resolving the callback", (_, value) => {
    vi.stubEnv(PATH_ENV, value());
    const getDataDir = vi.fn(() => "/synthetic-b");
    expect(() => buildNativeTlsClientOptions({ getDataDir })).toThrow(PATH_ENV);
    // Without a callback the library-path error still wins over the missing-callback error.
    expect(() => buildNativeTlsClientOptions()).toThrow(PATH_ENV);
    expect(getDataDir).not.toHaveBeenCalled();
  });

  it("reports the missing Nix library before resolving the callback", () => {
    vi.stubEnv(METHOD_ENV, "nix");
    const getDataDir = vi.fn(() => "/synthetic-b");
    expect(() => buildNativeTlsClientOptions({ getDataDir })).toThrow(`${PATH_ENV} is required`);
    expect(() => buildNativeTlsClientOptions()).toThrow(`${PATH_ENV} is required`);
    expect(getDataDir).not.toHaveBeenCalled();
  });
});

describe("runWithTlsProxyOptions runtime scope", () => {
  it("initializes a client with the scoped callback and caches it until reset", async () => {
    const getDataDir = vi.fn(() => "/synthetic-scope");
    const getClient = createGetClient({ providerName: "scope-init", tlsProfile: "chrome_131" });

    const first = await runWithTlsProxyOptions(null, () => getClient(), { getDataDir });
    expect(tlsCtorOptions).toStrictEqual([{ ...download("/synthetic-scope"), clientIdentifier: "chrome_131" }]);

    // The cached client is reused, so a different scope's callback is not consulted.
    const otherDataDir = vi.fn(() => "/synthetic-other");
    const again = await runWithTlsProxyOptions(null, () => getClient(), { getDataDir: otherDataDir });
    expect(again).toBe(first);
    expect(otherDataDir).not.toHaveBeenCalled();
    expect(getDataDir).toHaveBeenCalledTimes(1);

    // A reset drops the client; the next initialization reads the caller's scope.
    getClient.resetClientCache();
    expect(first.stopped).toBe(true);
    const fresh = await runWithTlsProxyOptions(null, () => getClient(), { getDataDir: otherDataDir });
    expect(fresh).not.toBe(first);
    expect(fresh.options).toStrictEqual({ ...download("/synthetic-other"), clientIdentifier: "chrome_131" });
    getClient.resetClientCache();
  });

  it("re-reads the scope after a failed start", async () => {
    const getClient = createGetClient({ providerName: "scope-retry" });
    tlsControl.failNextStart = true;
    await expect(
      runWithTlsProxyOptions(null, () => getClient(), { getDataDir: () => "/synthetic-fail" })
    ).rejects.toThrow("start failed");
    const client = await runWithTlsProxyOptions(null, () => getClient(), { getDataDir: () => "/synthetic-retry" });
    expect(client.options).toStrictEqual(download("/synthetic-retry"));
    getClient.resetClientCache();
  });

  it("fails initialization without a scoped callback and recovers once one is supplied", async () => {
    const getClient = createGetClient({ providerName: "scope-missing" });
    await expect(getClient()).rejects.toThrow(/getDataDir/);
    await expect(runWithTlsProxyOptions({ strictProxy: false }, () => getClient())).rejects.toThrow(/getDataDir/);
    expect(tlsCtorOptions).toHaveLength(0);
    const client = await runWithTlsProxyOptions(null, () => getClient(), { getDataDir: () => "/synthetic-late" });
    expect(client.options).toStrictEqual(download("/synthetic-late"));
    getClient.resetClientCache();
  });

  it("does not consult the callback when the native library is explicit", async () => {
    vi.stubEnv(PATH_ENV, at("lib.so"));
    const getDataDir = vi.fn(() => "/synthetic-native");
    const getClient = createGetClient({ providerName: "scope-native" });
    const client = await runWithTlsProxyOptions(null, () => getClient(), { getDataDir });
    expect(client.options).toStrictEqual({ runtimeMode: "native", nativeLibraryPath: at("lib.so") });
    expect(getDataDir).not.toHaveBeenCalled();
    getClient.resetClientCache();
  });

  it("inherits the outer callback in nested scopes and isolates overrides", async () => {
    const outer = () => "/synthetic-outer";
    const inner = () => "/synthetic-inner";
    const seen = [];
    const probe = async (label) => {
      const getClient = createGetClient({ providerName: label });
      const client = await getClient();
      seen.push([label, client.options.downloadDir]);
      getClient.resetClientCache();
    };

    await runWithTlsProxyOptions(null, async () => {
      await probe("outer-before");
      await runWithTlsProxyOptions({ any: 1 }, () => probe("nested-inherit"));
      await runWithTlsProxyOptions(null, () => probe("nested-override"), { getDataDir: inner });
      await runWithTlsProxyOptions(null, () => runWithTlsProxyOptions(null, () => probe("deep-inherit")), {
        getDataDir: inner,
      });
      await probe("outer-after");
    }, { getDataDir: outer });

    // Overlapping sibling scopes do not leak into each other. Sibling A enters
    // first and waits until B has finished inside its own live scope. (Client
    // starts are staggered because vitest's mocker races concurrent dynamic
    // imports of a mocked module.)
    let releaseA;
    const bDone = new Promise((resolve) => {
      releaseA = resolve;
    });
    await Promise.all([
      runWithTlsProxyOptions(null, async () => {
        await bDone;
        await probe("sibling-a");
      }, { getDataDir: () => "/synthetic-a" }),
      runWithTlsProxyOptions(null, async () => {
        await probe("sibling-b");
        releaseA();
      }, { getDataDir: () => "/synthetic-b" }),
    ]);

    const bin = (dir) => join(dir, "tls-client", "bin");
    expect(Object.fromEntries(seen)).toStrictEqual({
      "outer-before": bin("/synthetic-outer"),
      "nested-inherit": bin("/synthetic-outer"),
      "nested-override": bin("/synthetic-inner"),
      "deep-inherit": bin("/synthetic-inner"),
      "outer-after": bin("/synthetic-outer"),
      "sibling-a": bin("/synthetic-a"),
      "sibling-b": bin("/synthetic-b"),
    });
  });

  it("rejects a non-function runtime callback before running fn", () => {
    const fn = vi.fn();
    expect(() => runWithTlsProxyOptions(null, fn, { getDataDir: "/synthetic" })).toThrow(TypeError);
    expect(fn).not.toHaveBeenCalled();
  });

  it("keeps proxy semantics: outside is undefined, scopes replace, null stays null, runtime is not leaked", () => {
    resolveProxyUrl("https://example.test/");
    expect(connectResolver).toHaveBeenLastCalledWith("https://example.test/", undefined);

    const outerOpts = { strictProxy: false, marker: "outer" };
    const innerOpts = { marker: "inner" };
    runWithTlsProxyOptions(outerOpts, () => {
      resolveProxyUrl("https://example.test/");
      expect(connectResolver).toHaveBeenLastCalledWith("https://example.test/", outerOpts);
      runWithTlsProxyOptions(innerOpts, () => {
        resolveProxyUrl("https://example.test/");
        expect(connectResolver).toHaveBeenLastCalledWith("https://example.test/", innerOpts);
      });
      runWithTlsProxyOptions(undefined, () => {
        resolveProxyUrl("https://example.test/");
        expect(connectResolver).toHaveBeenLastCalledWith("https://example.test/", null);
      }, { getDataDir: () => "/synthetic" });
    }, { getDataDir: () => "/synthetic" });

    // A per-call proxy still wins without consulting the resolver.
    connectResolver.mockClear();
    expect(runWithTlsProxyOptions(outerOpts, () => resolveProxyUrl("https://example.test/", "http://per-call:1")))
      .toBe("http://per-call:1");
    expect(connectResolver).not.toHaveBeenCalled();

    // Fail-closed behavior is unchanged inside a runtime scope.
    connectResolver.mockImplementation(() => ({ strict: true, proxyUrl: null }));
    expect(() =>
      runWithTlsProxyOptions({ strictProxy: true }, () => resolveProxyUrl("https://example.test/"), {
        getDataDir: () => "/synthetic",
      })
    ).toThrow(/strictProxy=true/);
  });
});

describe("app TLS runtime adapter", () => {
  it("loads without importing the app DATA_DIR module or resolving the directory", () => {
    expect(appDataDirLoaded).not.toHaveBeenCalled();
    expect(resolveDataDir).not.toHaveBeenCalled();
    expect(Object.isFrozen(tlsRuntime)).toBe(true);
  });

  it("resolves the data dir lazily through the updater policy with the hosted predicate", () => {
    expect(tlsRuntime.getDataDir()).toBe("/synthetic-app-data");
    expect(resolveDataDir).toHaveBeenCalledTimes(1);
    const [isHosted] = resolveDataDir.mock.calls[0];
    expect(typeof isHosted).toBe("function");
    expect(isHosted("local")).toBe(false);
    expect(isHosted("hosted")).toBe(true);
    expect(appDataDirLoaded).not.toHaveBeenCalled();
  });

  it("scopes TLS client initialization to the app callback", async () => {
    const getClient = createGetClient({ providerName: "app-adapter" });
    const proxyOptions = { marker: "app" };
    const client = await runWithAppTlsRuntime(proxyOptions, () => {
      resolveProxyUrl("https://example.test/");
      return getClient();
    });
    expect(connectResolver).toHaveBeenLastCalledWith("https://example.test/", proxyOptions);
    expect(client.options).toStrictEqual(download("/synthetic-app-data"));
    expect(resolveDataDir).toHaveBeenCalledTimes(1);
    getClient.resetClientCache();
  });
});
