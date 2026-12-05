/**
 * Translator send route — app-boundary TLS runtime wiring (#2255/#2314).
 *
 * `open-sse` never imports the app data directory: a browser-TLS client
 * (chatgpt-web, lmarena) resolves its native download directory only from a
 * `getDataDir` callback the host puts in the request's TLS scope, and such an
 * executor opens its own `runWithTlsProxyOptions` scope passing no callback of
 * its own — it inherits the enclosing one. The translator send route dispatches
 * `executor.execute` itself, so it is an app boundary and must open that scope
 * around the whole lifecycle: first dispatch, credential refresh, and the single
 * reactive retry.
 *
 * These tests drive the real route with a real nested TLS scope and a mocked
 * native client. Everything is inert: the updater data-dir policy is mocked, the
 * directory is never created, `tls-client-node` is mocked so no native library is
 * downloaded, and any real network call fails the test.
 */
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The app modules under test may load this module, which resolves DATA_DIR at
// module load. Mocking it keeps this test from touching a real data directory;
// the TLS callback itself must come from the updater policy below, never here.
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

const localDb = vi.hoisted(() => ({
  getProviderConnections: vi.fn(),
  updateProviderConnection: vi.fn(),
}));
vi.mock("@/lib/localDb.js", () => localDb);

const resolveConnectionProxyConfig = vi.hoisted(() => vi.fn());
vi.mock("@/lib/network/connectionProxy.js", () => ({ resolveConnectionProxyConfig }));

const refreshAntigravityConnection = vi.hoisted(() => vi.fn());
vi.mock("@/shared/services/providerCredentials.js", () => ({ refreshAntigravityConnection }));

// The executor is stubbed at the boundary but behaves like a real browser-TLS
// executor: it opens its own nested proxy scope and passes no runtime callback.
const executor = vi.hoisted(() => ({ execute: null, refreshCredentials: null }));
vi.mock("open-sse/index.js", () => ({
  getExecutor: () => ({
    execute: (input) => executor.execute(input),
    refreshCredentials: (...args) => executor.refreshCredentials(...args),
  }),
}));

import {
  createGetClient,
  resolveProxyUrl,
  runWithTlsProxyOptions,
} from "../../open-sse/services/tlsClientBase.js";
import { POST } from "../../src/app/api/translator/send/route.js";

const PATH_ENV = "DURINDOOR_TLS_NATIVE_LIBRARY_PATH";
const METHOD_ENV = "DURINDOOR_INSTALL_METHOD";
const appBin = join("/synthetic-app-data", "tls-client", "bin");
const TARGET = "https://chatgpt.com/backend-api/conversation";
const SELECTED_PROXY_URL = "http://proxy.test:8080";
const REFRESHED_ACCESS_TOKEN = "refreshed-access-token";
const REFRESHED_REFRESH_TOKEN = "refreshed-refresh-token";
const SSE_BODY = "data: {\"delta\":\"hi\"}\n\ndata: [DONE]\n\n";

const CONNECTION = {
  id: "connection-1",
  provider: "chatgpt-web",
  apiKey: "stored-api-key",
  accessToken: "stored-access-token",
  refreshToken: "stored-refresh-token",
  idToken: "stored-id-token",
  lastRefreshAt: "2026-01-01T00:00:00.000Z",
  projectId: "project-1",
  providerSpecificData: { sessionToken: "stored-session" },
  isActive: true,
};

const REQUEST_BODY = { messages: [{ role: "user", content: "hello" }], stream: true };
const post = (payload) => new Request("http://localhost/api/translator/send", {
  method: "POST",
  body: JSON.stringify(payload),
});
const sendRequest = () => post({ provider: "chatgpt-web", model: "gpt-6", body: REQUEST_BODY });

let fetchSpy;
let attempts;
let refreshCalls;
let nestedScopes;
let boundaryScopes;
let upstreamResponses;
let clients;

/** The scoped callback must be the app binding's: updater policy + hosted predicate. */
function expectAppBindingUsed() {
  const [isHosted] = resolveDataDir.mock.calls[0];
  expect(typeof isHosted).toBe("function");
  expect(isHosted("local")).toBe(false);
  expect(isHosted("hosted")).toBe(true);
}

/** A fresh client per attempt, so each attempt initializes a native client. */
function clientFor(key) {
  if (!clients.has(key)) {
    clients.set(key, createGetClient({ providerName: `translator-send-${key}` }));
  }
  return clients.get(key);
}

beforeEach(() => {
  vi.stubEnv(PATH_ENV, undefined);
  vi.stubEnv(METHOD_ENV, undefined);
  tlsCtorOptions.length = 0;
  resolveDataDir.mockClear();
  connectResolver.mockReset();
  // The TLS transport resolves the connection's proxy from the ambient scope.
  connectResolver.mockImplementation(() => ({
    source: "connection",
    proxyUrl: SELECTED_PROXY_URL,
    strict: true,
  }));
  localDb.getProviderConnections.mockReset();
  localDb.getProviderConnections.mockResolvedValue([CONNECTION]);
  localDb.updateProviderConnection.mockReset();
  localDb.updateProviderConnection.mockResolvedValue(true);
  resolveConnectionProxyConfig.mockReset();
  resolveConnectionProxyConfig.mockResolvedValue({
    connectionProxyEnabled: true,
    connectionProxyUrl: SELECTED_PROXY_URL,
    connectionNoProxy: "localhost",
    vercelRelayUrl: "",
    strictProxy: true,
    disableEnvProxy: false,
  });
  refreshAntigravityConnection.mockReset();
  fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(() => {
    throw new Error("no real network in this test");
  });

  attempts = [];
  refreshCalls = [];
  nestedScopes = [];
  boundaryScopes = [];
  clients = new Map();
  upstreamResponses = [
    new Response("upstream rejected", { status: 401 }),
    new Response(SSE_BODY, { status: 200 }),
  ];

  executor.execute = async (input) => {
    const index = attempts.length;
    attempts.push({
      model: input.model,
      body: input.body,
      stream: input.stream,
      credentials: input.credentials,
      proxyOptions: input.proxyOptions,
      signal: input.signal,
      accessToken: input.credentials?.accessToken,
    });
    // Mirrors open-sse/executors/chatgpt-web/executor.js:56 — the executor's own
    // scope replaces the proxy options and passes no `getDataDir` callback.
    return runWithTlsProxyOptions(input.proxyOptions ?? null, async () => {
      const before = connectResolver.mock.calls.length;
      const proxyUrl = resolveProxyUrl(TARGET);
      nestedScopes.push({
        index,
        proxyOptions: connectResolver.mock.calls[before][1],
        proxyUrl,
      });
      await clientFor(index)();
      return { response: upstreamResponses[index] };
    });
  };

  executor.refreshCredentials = async (credentials, logger, proxyOptions) => {
    refreshCalls.push({ credentials, logger, proxyOptions });
    // The route calls this directly, so the ambient scope is the boundary's own.
    const before = connectResolver.mock.calls.length;
    const proxyUrl = resolveProxyUrl(TARGET);
    boundaryScopes.push({ proxyOptions: connectResolver.mock.calls[before][1], proxyUrl });
    await clientFor("refresh")();
    return {
      accessToken: REFRESHED_ACCESS_TOKEN,
      refreshToken: REFRESHED_REFRESH_TOKEN,
      expiresIn: 3600,
    };
  };
});

afterEach(() => {
  for (const getClient of clients.values()) getClient.resetClientCache();
  vi.unstubAllEnvs();
  fetchSpy.mockRestore();
});

describe("translator send TLS runtime boundary", () => {
  it("gives the first send and the reactive retry the lazy app directory", async () => {
    // Lazy: importing and calling the route resolves nothing up front.
    expect(resolveDataDir).not.toHaveBeenCalled();

    const response = await POST(sendRequest());

    // The retry's stream is what the route returns, with its own headers.
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/event-stream");
    expect(response.headers.get("cache-control")).toBe("no-cache");
    expect(response.headers.get("connection")).toBe("keep-alive");
    expect(response.headers.get("x-request-id")).toMatch(/^[0-9a-f-]{36}$/i);
    expect(await response.text()).toBe(SSE_BODY);

    // Retry-once: one refresh, one commit, exactly two dispatches.
    expect(attempts).toHaveLength(2);
    expect(refreshCalls).toHaveLength(1);
    expect(localDb.updateProviderConnection).toHaveBeenCalledTimes(1);
    expect(localDb.updateProviderConnection).toHaveBeenCalledWith("connection-1", {
      accessToken: REFRESHED_ACCESS_TOKEN,
      refreshToken: REFRESHED_REFRESH_TOKEN,
      expiresIn: 3600,
      expiresAt: expect.any(String),
    });
    expect(attempts[0].accessToken).toBe("stored-access-token");
    expect(attempts[1].accessToken).toBe(REFRESHED_ACCESS_TOKEN);
    expect(refreshCalls[0].credentials).toBe(attempts[0].credentials);
    expect(refreshCalls[0].proxyOptions).toBe(attempts[0].proxyOptions);

    // Each dispatch opened a real nested scope that inherited the boundary's
    // callback, so all three client initializations resolved the app directory.
    expect(tlsCtorOptions).toStrictEqual([
      { runtimeMode: "native", downloadDir: appBin },
      { runtimeMode: "native", downloadDir: appBin },
      { runtimeMode: "native", downloadDir: appBin },
    ]);
    expect(resolveDataDir).toHaveBeenCalledTimes(3);
    expectAppBindingUsed();

    // The selected proxy policy still reaches every TLS transport resolution:
    // nested scopes get the executor's own options, the refresh gets the
    // boundary's, and both are the route's resolved object.
    const routeProxyOptions = attempts[0].proxyOptions;
    expect(routeProxyOptions).toEqual({
      connectionProxyEnabled: true,
      connectionProxyUrl: SELECTED_PROXY_URL,
      connectionNoProxy: "localhost",
      vercelRelayUrl: "",
      strictProxy: true,
      disableEnvProxy: false,
    });
    expect(attempts[1].proxyOptions).toBe(routeProxyOptions);
    expect(nestedScopes.map((scope) => scope.index)).toStrictEqual([0, 1]);
    for (const scope of [...nestedScopes, ...boundaryScopes]) {
      expect(scope.proxyOptions).toBe(routeProxyOptions);
      expect(scope.proxyUrl).toBe(SELECTED_PROXY_URL);
    }

    // No callback travels on the credentials, body, proxy options or wire, and
    // the request body and abort contract are untouched.
    for (const attempt of attempts) {
      expect(attempt.model).toBe("gpt-6");
      expect(attempt.stream).toBe(true);
      expect(attempt.signal).toBeUndefined();
      expect(attempt.body).toEqual(REQUEST_BODY);
      expect(attempt.credentials).toMatchObject({
        apiKey: "stored-api-key",
        connectionId: "connection-1",
        projectId: "project-1",
        providerSpecificData: { sessionToken: "stored-session", ...routeProxyOptions },
      });
      expect(attempt.credentials).not.toHaveProperty("getDataDir");
      expect(attempt.proxyOptions).not.toHaveProperty("getDataDir");
      expect(attempt.body).not.toHaveProperty("getDataDir");
      expect(JSON.stringify({
        credentials: attempt.credentials,
        proxyOptions: attempt.proxyOptions,
        body: attempt.body,
      })).not.toContain("getDataDir");
    }

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("keeps the scope through the failing retry, status and body cancellation", async () => {
    upstreamResponses = [
      new Response("upstream rejected", { status: 401 }),
      new Response("still broken", { status: 502 }),
    ];
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const response = await POST(sendRequest());

    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({
      success: false,
      error: "Provider error: 502",
      details: "Upstream provider returned HTTP 502",
    });
    expect(attempts).toHaveLength(2);
    expect(upstreamResponses[1].bodyUsed).toBe(true);
    // Both dispatches still initialized their native client inside the scope.
    expect(tlsCtorOptions).toStrictEqual([
      { runtimeMode: "native", downloadDir: appBin },
      { runtimeMode: "native", downloadDir: appBin },
      { runtimeMode: "native", downloadDir: appBin },
    ]);
    expect(resolveDataDir).toHaveBeenCalledTimes(3);
    expectAppBindingUsed();
    expect(fetchSpy).not.toHaveBeenCalled();
    consoleSpy.mockRestore();
  });

  it("keeps route validation and never opens a TLS scope for a rejected request", async () => {
    let response = await POST(post({
      provider: "systemone-compatible-demo",
      model: "fixture",
      body: { messages: [] },
    }));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      success: false,
      error: "Provider systemone-compatible-demo does not serve chat requests",
    });

    response = await POST(post({ provider: "chatgpt-web", model: "gpt-6" }));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      success: false,
      error: "provider, model, and body required",
    });

    localDb.getProviderConnections.mockResolvedValue([
      { id: "connection-2", provider: "chatgpt-web", isActive: false },
    ]);
    response = await POST(sendRequest());
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      success: false,
      error: "No active connection for provider: chatgpt-web",
    });

    expect(attempts).toHaveLength(0);
    expect(refreshCalls).toHaveLength(0);
    expect(resolveDataDir).not.toHaveBeenCalled();
    expect(tlsCtorOptions).toStrictEqual([]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
