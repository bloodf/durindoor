/**
 * App-boundary wiring of the TLS runtime port (#2255/#2314).
 *
 * `open-sse` never imports the app data directory: a TLS client resolves its
 * native download directory only from a `getDataDir` callback that the host
 * puts in the request's TLS scope. These tests prove the two app entrypoints
 * that can initialize a TLS client outside an executor scope — the chat
 * boundary (`handleAppChatCore`) and the Arena session check in
 * `probeRegistryProvider` — open that scope.
 *
 * Everything here is synthetic: the updater data-dir policy is mocked, the
 * directory is never created, `tls-client-node` is mocked so no native library
 * is downloaded, and any real network call fails the test.
 */
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The app modules under test (db paths, secrets, …) load this module, which
// resolves DATA_DIR at module load. Mocking it keeps this test from touching a
// real data directory; the TLS callback itself must come from the updater
// policy below, never from here.
vi.mock("../../src/lib/dataDir.js", () => ({
  getDataDir: () => "/must-not-be-used",
  DATA_DIR: "/must-not-be-used",
}));

const resolveDataDir = vi.hoisted(() => vi.fn(() => "/synthetic-app-data"));
vi.mock("../../src/lib/updater/dataDir.cjs", () => ({ default: { resolveDataDir } }));

const tlsCtorOptions = vi.hoisted(() => []);
vi.mock("tls-client-node", () => ({
  TLSClient: class {
    constructor(options) {
      this.options = options;
      this.stopped = false;
      tlsCtorOptions.push(options);
    }
    async start() {}
    stop() {
      this.stopped = true;
    }
    async request() {
      throw new Error("no real network in this test");
    }
  },
}));

const connectResolver = vi.hoisted(() => vi.fn(() => null));
vi.mock("../../open-sse/utils/proxyFetch.js", async (importOriginal) => ({
  ...(await importOriginal()),
  resolveConnectProxyForRequest: connectResolver,
}));

// Chat core is stubbed with a body that behaves like an executor: it opens its
// own proxy scope and passes no callback of its own.
const core = vi.hoisted(() => ({ chat: vi.fn() }));
vi.mock("open-sse/handlers/chatCore.js", () => ({ handleChatCore: core.chat }));

const signature = vi.hoisted(() => ({ install: vi.fn() }));
vi.mock("../../src/sse/services/thoughtSignaturePersistence.js", () => ({
  installAppThoughtSignaturePersistence: signature.install,
}));

import {
  createGetClient,
  resolveProxyUrl,
  runWithTlsProxyOptions,
} from "../../open-sse/services/tlsClientBase.js";
import { chatCoreRuntime, handleAppChatCore } from "../../src/sse/services/chatCoreRuntime.js";
import { probeRegistryProvider } from "../../src/lib/providerProbe.js";

const PATH_ENV = "DURINDOOR_TLS_NATIVE_LIBRARY_PATH";
const METHOD_ENV = "DURINDOOR_INSTALL_METHOD";
const appBin = join("/synthetic-app-data", "tls-client", "bin");
const bin = (dir) => join(dir, "tls-client", "bin");

let fetchSpy;

/** The scoped callback must be the app binding's: updater policy + hosted predicate. */
function expectAppBindingUsed() {
  const [isHosted] = resolveDataDir.mock.calls[0];
  expect(typeof isHosted).toBe("function");
  expect(isHosted("local")).toBe(false);
  expect(isHosted("hosted")).toBe(true);
}

beforeEach(() => {
  vi.stubEnv(PATH_ENV, undefined);
  vi.stubEnv(METHOD_ENV, undefined);
  tlsCtorOptions.length = 0;
  resolveDataDir.mockClear();
  connectResolver.mockReset();
  connectResolver.mockImplementation(() => null);
  core.chat.mockReset();
  signature.install.mockReset();
  fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(() => {
    throw new Error("no real network in this test");
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  fetchSpy.mockRestore();
});

describe("handleAppChatCore TLS runtime boundary", () => {
  it("gives a nested executor client the lazy app directory and keeps the runtime override authoritative", async () => {
    const getClient = createGetClient({ providerName: "app-boundary" });
    const proxyOptions = { marker: "connection" };
    const seen = {};
    let chatResult;

    core.chat.mockImplementation(async () => {
      // Still at the app boundary: no executor scope, so no proxy options.
      resolveProxyUrl("https://example.test/");
      seen.boundary = connectResolver.mock.calls.at(-1)[1];
      // Executor-style nested scope: it replaces the proxy options and passes
      // no callback, so it must inherit the boundary's.
      const client = await runWithTlsProxyOptions(proxyOptions, async () => {
        resolveProxyUrl("https://example.test/");
        seen.nested = connectResolver.mock.calls.at(-1)[1];
        return getClient();
      });
      chatResult = { success: true, marker: "chat-core-result", client };
      return chatResult;
    });

    // Lazy: importing and calling the boundary resolves nothing up front.
    expect(resolveDataDir).not.toHaveBeenCalled();

    const returned = await handleAppChatCore({ body: { model: "synthetic" }, runtime: { foreign: true } });

    // Thought-signature persistence is installed before chat core runs.
    expect(signature.install).toHaveBeenCalledTimes(1);
    expect(signature.install.mock.invocationCallOrder[0]).toBeLessThan(core.chat.mock.invocationCallOrder[0]);
    // The app runtime stays authoritative over any caller-supplied one.
    const [passed] = core.chat.mock.calls[0];
    expect(passed.runtime).toBe(chatCoreRuntime);
    expect(passed.body).toEqual({ model: "synthetic" });
    // The boundary's return value is chat core's own.
    expect(returned).toBe(chatResult);

    expect(seen.boundary).toBeNull();
    expect(seen.nested).toBe(proxyOptions);
    expect(returned.client.options).toStrictEqual({ runtimeMode: "native", downloadDir: appBin });
    expect(tlsCtorOptions).toStrictEqual([{ runtimeMode: "native", downloadDir: appBin }]);
    expect(resolveDataDir).toHaveBeenCalledTimes(1);
    expectAppBindingUsed();
    expect(fetchSpy).not.toHaveBeenCalled();
    getClient.resetClientCache();
  });

  it("isolates overlapping requests: proxy options and an inner override never cross scopes", async () => {
    const clients = {
      a: createGetClient({ providerName: "app-concurrent-a" }),
      b: createGetClient({ providerName: "app-concurrent-b" }),
      inner: createGetClient({ providerName: "app-concurrent-inner" }),
    };
    const proxyOptions = { a: { marker: "a" }, b: { marker: "b" } };
    const seen = {};
    let releaseA;
    const gate = new Promise((resolve) => {
      releaseA = resolve;
    });

    core.chat.mockImplementation(async (options) => {
      const label = options.body.label;
      // Request A stays inside its own live scope while B runs to completion.
      if (label === "a") await gate;
      const client = await runWithTlsProxyOptions(proxyOptions[label], async () => {
        resolveProxyUrl("https://example.test/");
        seen[label] = connectResolver.mock.calls.at(-1)[1];
        if (label === "b") {
          // An explicit callback inside one request must not escape that request.
          await runWithTlsProxyOptions(proxyOptions.b, () => clients.inner(), {
            getDataDir: () => "/synthetic-inner",
          });
        }
        return clients[label]();
      });
      return { client };
    });

    const pendingA = handleAppChatCore({ body: { label: "a" } });
    const pendingB = handleAppChatCore({ body: { label: "b" } });
    const b = await pendingB;
    releaseA();
    const a = await pendingA;

    expect(seen.a).toBe(proxyOptions.a);
    expect(seen.b).toBe(proxyOptions.b);
    expect(a.client.options.downloadDir).toBe(appBin);
    expect(b.client.options.downloadDir).toBe(appBin);
    // B's inner override, then B, then A — each initialization read its own scope.
    expect(tlsCtorOptions.map((options) => options.downloadDir)).toStrictEqual([
      bin("/synthetic-inner"),
      appBin,
      appBin,
    ]);
    expect(resolveDataDir).toHaveBeenCalledTimes(2);
    expectAppBindingUsed();
    expect(fetchSpy).not.toHaveBeenCalled();
    for (const getClient of Object.values(clients)) getClient.resetClientCache();
  });
});

describe("providerProbe lmarena validation entry", () => {
  it("runs the Arena session check inside the app TLS runtime scope", async () => {
    const getClient = createGetClient({ providerName: "lmarena-probe" });
    let clientOptions = null;
    let boundaryProxyOptions;
    const fetcher = vi.fn(async () => {
      // No callback of its own: only the app-boundary scope can supply one.
      resolveProxyUrl("https://arena.ai/");
      boundaryProxyOptions = connectResolver.mock.calls.at(-1)[1];
      const client = await getClient();
      clientOptions = client.options;
      getClient.resetClientCache();
      return { status: 405, headers: new Headers(), body: "{}" };
    });

    expect(resolveDataDir).not.toHaveBeenCalled();

    const result = await probeRegistryProvider("lmarena", "arena-auth-prod-v1=fixture", fetcher, {});

    expect(result).toEqual({ valid: true, status: 405 });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(clientOptions).toStrictEqual({ runtimeMode: "native", downloadDir: appBin });
    // The probe scope carries no proxy options of its own; routing stays with
    // the caller's transport.
    expect(boundaryProxyOptions).toBeNull();
    expect(resolveDataDir).toHaveBeenCalledTimes(1);
    expectAppBindingUsed();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
