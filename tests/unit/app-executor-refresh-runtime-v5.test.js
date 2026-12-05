import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * App -> executor refresh runtime wiring (Codex / grok-cli).
 *
 * The credential manager already forwards `options` into the core refresh
 * functions, but the Codex and grok-cli executors and both of their reactive
 * 401/403 fallback callers (the translator `/send` route and the chat-core
 * provider dispatch) used to drop it, so a persisted Codex grant (needs the
 * app `claimCodexRefreshAttempt`) and every xAI refresh (needs the app
 * `refreshXaiAccessToken`) failed closed. These cases drive the REAL executor
 * `refreshCredentials` -> REAL `refreshProviderCredentials` -> REAL core
 * refresh functions, observing the manager call only through a pass-through
 * wrapper so options identity can be asserted.
 *
 * Everything is synthetic and inert: the OAuth token endpoint is a mocked
 * `proxyAwareFetch` that returns canned JSON, the app xAI service and the
 * durable Codex claim are stubbed at their own modules, the DB is stubbed, and
 * the TLS/correlation wrappers are identities. No network, no native TLS.
 */

const mocks = vi.hoisted(() => ({
  order: [],
  transport: vi.fn(),
  managerCalls: [],
  claimCodexRefreshAttempt: vi.fn(),
  xaiRefreshAccessToken: vi.fn(),
  getProviderConnections: vi.fn(),
  updateProviderConnection: vi.fn(),
  resolveConnectionProxyConfig: vi.fn(),
  executors: {},
}));

vi.mock("../../open-sse/utils/proxyFetch.js", async (importOriginal) => ({
  ...(await importOriginal()),
  proxyAwareFetch: (url, init, proxyOptions) => mocks.transport(url, init, proxyOptions),
}));

vi.mock("../../open-sse/services/oauthCredentialManager.js", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    // Pass-through observer: records the exact arguments, then runs the real manager.
    refreshProviderCredentials: (...args) => {
      mocks.managerCalls.push(args);
      return actual.refreshProviderCredentials(...args);
    },
  };
});

vi.mock("../../src/lib/db/repos/connectionsRepo.js", () => ({
  claimCodexRefreshAttempt: (...args) => mocks.claimCodexRefreshAttempt(...args),
}));

vi.mock("../../src/lib/oauth/services/xai.js", () => ({
  XaiService: class {
    async refreshAccessToken(refreshToken, proxyOptions) {
      return mocks.xaiRefreshAccessToken(refreshToken, proxyOptions);
    }
  },
}));

vi.mock("../../src/lib/localDb.js", () => ({
  getProviderConnections: (...args) => mocks.getProviderConnections(...args),
  updateProviderConnection: (...args) => mocks.updateProviderConnection(...args),
  getProviderConnectionById: vi.fn(async () => null),
  getSettings: vi.fn(async () => ({})),
}));

vi.mock("../../src/lib/network/connectionProxy.js", () => ({
  resolveConnectionProxyConfig: (...args) => mocks.resolveConnectionProxyConfig(...args),
}));

vi.mock("../../src/sse/utils/requestCorrelation.js", () => ({
  withRequestCorrelation: (handler) => handler,
}));

vi.mock("../../src/sse/services/tlsRuntime.js", () => ({
  runWithAppTlsRuntime: (_proxyOptions, fn) => fn(),
}));

vi.mock("../../src/sse/utils/logger.js", () => ({
  debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), formatRequestLine: vi.fn(),
}));

vi.mock("../../open-sse/index.js", () => ({
  getExecutor: (provider) => mocks.executors[provider],
}));

const { CodexExecutor } = await import("../../open-sse/executors/codex.js");
const { GrokCliExecutor } = await import("../../open-sse/executors/grok-cli.js");
const { dispatchProviderRequest } = await import("../../open-sse/handlers/chatCore/providerDispatch.js");
const { refreshRuntime, runtimeOptions } = await import("../../src/sse/services/tokenRefresh.js");
const { POST: translatorSend } = await import("../../src/app/api/translator/send/route.js");

const SELECTED_PROXY = Object.freeze({
  connectionProxyEnabled: true,
  connectionProxyUrl: "http://proxy.invalid:8080",
  connectionNoProxy: "localhost,.internal",
});

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const silentLog = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() };

let seq = 0;
const unique = (prefix) => `${prefix}-${++seq}-${Math.random().toString(36).slice(2)}`;

function codexTokenEndpoint(nextRefresh) {
  mocks.transport.mockImplementation(async (url, init, proxyOptions) => {
    mocks.order.push(["exchange", url, proxyOptions]);
    return json({ access_token: unique("codex-at"), refresh_token: nextRefresh, expires_in: 3600 });
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.order.length = 0;
  mocks.managerCalls.length = 0;
  mocks.transport.mockImplementation(async () => { throw new Error("unexpected transport call"); });
  mocks.claimCodexRefreshAttempt.mockImplementation(async (...args) => {
    mocks.order.push(["claim", ...args]);
    return true;
  });
  mocks.xaiRefreshAccessToken.mockImplementation(async (refreshToken, proxyOptions) => {
    mocks.order.push(["xai", refreshToken, proxyOptions]);
    return { access_token: `xai-at-for-${refreshToken}`, refresh_token: `${refreshToken}-next`, expires_in: 1800, id_token: "xai-id" };
  });
});

describe("Codex executor refreshCredentials", () => {
  it("forwards the options object unchanged and claims the persisted grant before the exchange", async () => {
    const executor = new CodexExecutor();
    const refreshToken = unique("codex-rt");
    const nextRefresh = unique("codex-rt-next");
    codexTokenEndpoint(nextRefresh);
    const options = { runtime: { claimCodexRefreshAttempt: (...args) => mocks.claimCodexRefreshAttempt(...args) } };
    const credentials = { id: unique("conn"), accessToken: "old", refreshToken, providerSpecificData: {} };

    const refreshed = await executor.refreshCredentials(credentials, silentLog, SELECTED_PROXY, options);

    expect(mocks.managerCalls).toHaveLength(1);
    const [provider, passedCreds, , passedProxy, passedOptions] = mocks.managerCalls[0];
    expect(provider).toBe("codex");
    expect(passedCreds).toBe(credentials);
    expect(passedProxy).toBe(SELECTED_PROXY);
    expect(passedOptions).toBe(options);
    expect(mocks.order.map(([step]) => step)).toEqual(["claim", "exchange"]);
    expect(mocks.order[0][1]).toBe(credentials.id);
    expect(mocks.order[0][2]).toBe(refreshToken);
    // The selected route reaches the token endpoint transport.
    expect(mocks.order[1][2]).toMatchObject(SELECTED_PROXY);
    expect(refreshed.refreshToken).toBe(nextRefresh);
    expect(refreshed.accessToken).toMatch(/^codex-at-/);
  });

  it("fails closed with no exchange when the claim callback is missing", async () => {
    const executor = new CodexExecutor();
    const credentials = { id: unique("conn"), refreshToken: unique("codex-rt"), providerSpecificData: {} };

    expect(await executor.refreshCredentials(credentials, silentLog, SELECTED_PROXY)).toBeNull();
    expect(mocks.managerCalls[0][4]).toEqual({});
    expect(await executor.refreshCredentials(credentials, silentLog, SELECTED_PROXY, { runtime: {} })).toBeNull();
    expect(mocks.transport).not.toHaveBeenCalled();
  });

  it("does not exchange when the durable claim is refused", async () => {
    mocks.claimCodexRefreshAttempt.mockResolvedValue(false);
    const executor = new CodexExecutor();
    const credentials = { id: unique("conn"), refreshToken: unique("codex-rt"), providerSpecificData: {} };

    expect(await executor.refreshCredentials(credentials, silentLog, SELECTED_PROXY, runtimeOptions)).toBeNull();
    expect(mocks.claimCodexRefreshAttempt).toHaveBeenCalledOnce();
    expect(mocks.transport).not.toHaveBeenCalled();
  });
});

describe("grok-cli executor refreshCredentials", () => {
  it("forwards options unchanged, keeps the selected proxy and maps the raw xAI tokens", async () => {
    const executor = new GrokCliExecutor();
    const refreshToken = unique("xai-rt");
    const options = { runtime: { refreshXaiAccessToken: (...args) => mocks.xaiRefreshAccessToken(...args) } };

    const refreshed = await executor.refreshCredentials({ refreshToken, providerSpecificData: {} }, silentLog, SELECTED_PROXY, options);

    const [provider, , , passedProxy, passedOptions] = mocks.managerCalls[0];
    expect(provider).toBe("grok-cli");
    expect(passedProxy).toBe(SELECTED_PROXY);
    expect(passedOptions).toBe(options);
    expect(mocks.xaiRefreshAccessToken).toHaveBeenCalledOnce();
    expect(mocks.xaiRefreshAccessToken.mock.calls[0][0]).toBe(refreshToken);
    expect(mocks.xaiRefreshAccessToken.mock.calls[0][1]).toMatchObject(SELECTED_PROXY);
    expect(refreshed).toMatchObject({
      accessToken: `xai-at-for-${refreshToken}`,
      refreshToken: `${refreshToken}-next`,
      idToken: "xai-id",
      expiresIn: 1800,
    });
  });

  it("keeps the no-proxy call shape (null route) while still forwarding options", async () => {
    const executor = new GrokCliExecutor();
    const options = { runtime: refreshRuntime };

    await executor.refreshCredentials({ refreshToken: unique("xai-rt"), providerSpecificData: {} }, silentLog, null, options);
    await executor.refreshCredentials({ refreshToken: unique("xai-rt"), providerSpecificData: {} }, silentLog, undefined, options);

    expect(mocks.managerCalls.map((args) => args[3])).toEqual([null, null]);
    expect(mocks.managerCalls.map((args) => args[4])).toEqual([options, options]);
    expect(mocks.xaiRefreshAccessToken).toHaveBeenCalledTimes(2);
  });

  it("fails closed without the xAI callback", async () => {
    const executor = new GrokCliExecutor();
    expect(await executor.refreshCredentials({ refreshToken: unique("xai-rt") }, silentLog, SELECTED_PROXY)).toBeNull();
    expect(await executor.refreshCredentials({ refreshToken: unique("xai-rt") }, silentLog, SELECTED_PROXY, { runtime: {} })).toBeNull();
    expect(mocks.xaiRefreshAccessToken).not.toHaveBeenCalled();
  });
});

describe("translator /send reactive refresh", () => {
  function stage(provider, connection) {
    const executor = provider === "codex" ? new CodexExecutor() : new GrokCliExecutor();
    const seen = [];
    executor.execute = vi.fn(async ({ credentials, proxyOptions }) => {
      seen.push({ accessToken: credentials.accessToken, proxyOptions });
      mocks.order.push(["execute", credentials.accessToken]);
      return { response: seen.length === 1 ? new Response("no", { status: 401 }) : new Response("data: ok\n\n", { status: 200 }) };
    });
    mocks.executors[provider] = executor;
    mocks.getProviderConnections.mockResolvedValue([connection]);
    mocks.resolveConnectionProxyConfig.mockResolvedValue({ ...SELECTED_PROXY });
    mocks.updateProviderConnection.mockImplementation(async (id, data, opts) => {
      mocks.order.push(["persist", id, data, opts]);
      return opts?.returnCommitResult ? { applied: true, connection: { id } } : { id };
    });
    return { executor, seen };
  }

  const send = (provider) => translatorSend(new Request("http://local/api/translator/send", {
    method: "POST",
    body: JSON.stringify({ provider, model: "m", body: { input: [], stream: true } }),
  }));

  it("Codex: passes the app runtime options, claims before the exchange, persists under the guard, then retries", async () => {
    const refreshToken = unique("codex-rt");
    const nextRefresh = unique("codex-rt-next");
    codexTokenEndpoint(nextRefresh);
    const connection = { id: unique("conn"), provider: "codex", accessToken: "stale", refreshToken, providerSpecificData: {} };
    const { seen } = stage("codex", connection);

    const res = await send("codex");

    expect(res.status).toBe(200);
    expect(mocks.managerCalls).toHaveLength(1);
    expect(mocks.managerCalls[0][4]).toBe(runtimeOptions);
    expect(mocks.managerCalls[0][3]).toMatchObject(SELECTED_PROXY);
    expect(mocks.order.map(([step]) => step)).toEqual(["execute", "claim", "exchange", "persist", "execute"]);
    expect(mocks.order[1][1]).toBe(connection.id);
    const [, persistedId, persistedData, persistOpts] = mocks.order[3];
    expect(persistedId).toBe(connection.id);
    expect(persistedData.refreshToken).toBe(nextRefresh);
    expect(persistOpts).toMatchObject({ returnCommitResult: true });
    expect(persistOpts.expectedRefreshContext).toBeDefined();
    expect(seen[1].accessToken).toBe(persistedData.accessToken);
    expect(seen[1].proxyOptions).toMatchObject(SELECTED_PROXY);
  });

  it("grok-cli: reaches the app xAI exchange with the selected proxy and retries with the mapped token", async () => {
    const refreshToken = unique("xai-rt");
    const connection = { id: unique("conn"), provider: "grok-cli", accessToken: "stale", refreshToken, providerSpecificData: {} };
    const { seen } = stage("grok-cli", connection);

    const res = await send("grok-cli");

    expect(res.status).toBe(200);
    expect(mocks.managerCalls[0][4]).toBe(runtimeOptions);
    expect(mocks.xaiRefreshAccessToken.mock.calls[0][0]).toBe(refreshToken);
    expect(mocks.xaiRefreshAccessToken.mock.calls[0][1]).toMatchObject(SELECTED_PROXY);
    expect(mocks.order.map(([step]) => step)).toEqual(["execute", "xai", "persist", "execute"]);
    expect(seen[1].accessToken).toBe(`xai-at-for-${refreshToken}`);
  });
});

describe("chat-core provider dispatch executor fallback", () => {
  function context({ executor, runtime, refreshCredentials, onCredentialsRefreshed, credentials }) {
    const noop = () => {};
    return {
      runtime: { appendRequestLog: async () => {}, saveRequestDetail: async () => {}, saveRequestUsage: async () => true, ...runtime },
      log: { warn: vi.fn(), info: vi.fn(), debug: vi.fn(), line: vi.fn(), errorLine: vi.fn() },
      reqTag: "[t]", routingPolicy: null, body: { model: "m", input: [] }, stream: false,
      finalFormat: "openai-responses", targetFormat: "openai-responses",
      translatedBody: { model: "m", input: "hi" }, provider: executor instanceof CodexExecutor ? "codex" : "grok-cli",
      connectionId: credentials.id, cleanModel: "m", cleanUpstreamModel: "m", requestedModel: "m", credentials,
      apiKey: null, apiKeyId: null, billingEpoch: 1, comboId: null, comboName: null, comboNoLog: false,
      clientRawRequest: {}, clientTool: null, passthrough: false, claudeCacheTtl: undefined, sessionSeed: "s",
      executor, proxyOptions: SELECTED_PROXY, requestContext: {}, requestStartTime: Date.now(),
      accountFailoverAvailable: false, onProviderAttempt: undefined, onCredentialsRefreshed, refreshCredentials,
      quotaReservation: null, quotaReservationActive: false, globalConcurrentRequests: 0, concurrencyLimit: 0,
      pendingRequest: { setReleaseConcurrencySlots: noop, isProviderRequestFinished: () => false },
      activeSessionRequestId: "r", providerSignal: null, streamController: { handleError: noop },
      reqLogger: { logTargetRequest: noop }, pxpipeSummary: null, cookieUnknownProvider: false,
      selectedCookieOutcome: false, finishProviderRequest: noop, finishActiveDashboardSession: noop,
      finishTimeline: noop, settleQuota: async () => {},
      createErrorResult: (status, error) => ({ success: false, status, error }),
      quotaUnavailable: (reason) => ({ success: false, status: 503, error: reason }),
      recordCookieUnknown: async () => {}, requestAbortError: (r) => r, cancelResponseBody: async () => {},
      getToolNameMap: () => undefined, setToolNameMap: noop, getCookieAccepted: () => false,
      setCookieAccepted: noop, setSelectedAccepted: noop, bindRecordMinimaxUnknown: noop,
    };
  }

  function scripted(executor) {
    const seen = [];
    executor.execute = vi.fn(async ({ credentials, proxyOptions }) => {
      seen.push({ accessToken: credentials.accessToken, proxyOptions });
      mocks.order.push(["execute", credentials.accessToken]);
      return {
        response: seen.length === 1 ? new Response("{\"error\":\"unauthorized\"}", { status: 401 }) : new Response("{}", { status: 200 }),
        url: "https://upstream.invalid", headers: {}, transformedBody: {},
      };
    });
    return seen;
  }

  it("Codex: passes { runtime: runtime.refreshRuntime } and persists before the retry", async () => {
    const executor = new CodexExecutor();
    const seen = scripted(executor);
    const nextRefresh = unique("codex-rt-next");
    codexTokenEndpoint(nextRefresh);
    const credentials = { id: unique("conn"), accessToken: "stale", refreshToken: unique("codex-rt"), providerSpecificData: {} };
    const onCredentialsRefreshed = vi.fn(async (refreshed) => { mocks.order.push(["persist", refreshed.refreshToken]); });

    await dispatchProviderRequest(context({ executor, runtime: { refreshRuntime }, onCredentialsRefreshed, credentials }));

    expect(mocks.managerCalls).toHaveLength(1);
    expect(mocks.managerCalls[0][3]).toBe(SELECTED_PROXY);
    expect(mocks.managerCalls[0][4]).toEqual({ runtime: refreshRuntime });
    expect(mocks.managerCalls[0][4].runtime).toBe(refreshRuntime);
    expect(mocks.order.map(([step]) => step)).toEqual(["execute", "claim", "exchange", "persist", "execute"]);
    expect(mocks.order[3][1]).toBe(nextRefresh);
    expect(seen[1].accessToken).toBe(credentials.accessToken);
    expect(seen[1].accessToken).not.toBe("stale");
    expect(seen[1].proxyOptions).toBe(SELECTED_PROXY);
  });

  it("grok-cli: reaches the app xAI exchange through the bound runtime", async () => {
    const executor = new GrokCliExecutor();
    const seen = scripted(executor);
    const refreshToken = unique("xai-rt");
    const credentials = { id: unique("conn"), accessToken: "stale", refreshToken, providerSpecificData: {} };

    await dispatchProviderRequest(context({ executor, runtime: { refreshRuntime }, credentials }));

    expect(mocks.managerCalls[0][4].runtime).toBe(refreshRuntime);
    expect(mocks.xaiRefreshAccessToken.mock.calls[0][1]).toMatchObject(SELECTED_PROXY);
    expect(seen.map((s) => s.accessToken)).toEqual(["stale", `xai-at-for-${refreshToken}`]);
  });

  it("fails closed when the host runtime binds no refresh runtime", async () => {
    const executor = new CodexExecutor();
    const seen = scripted(executor);
    const credentials = { id: unique("conn"), accessToken: "stale", refreshToken: unique("codex-rt"), providerSpecificData: {} };

    await dispatchProviderRequest(context({ executor, runtime: {}, credentials }));

    expect(mocks.managerCalls[0][4]).toEqual({ runtime: undefined });
    expect(mocks.claimCodexRefreshAttempt).not.toHaveBeenCalled();
    expect(mocks.transport).not.toHaveBeenCalled();
    expect(seen).toHaveLength(1);
  });

  it("prefers a caller refresh callback: executor fallback never runs, retry uses its credentials", async () => {
    const executor = new CodexExecutor();
    const seen = scripted(executor);
    const executorRefresh = vi.spyOn(executor, "refreshCredentials");
    const refreshCredentials = vi.fn(async () => {
      mocks.order.push(["custom-refresh"]);
      return { accessToken: "custom-at" };
    });
    const credentials = { id: unique("conn"), accessToken: "stale", refreshToken: unique("codex-rt"), providerSpecificData: {} };

    await dispatchProviderRequest(context({ executor, runtime: { refreshRuntime }, refreshCredentials, credentials }));

    expect(refreshCredentials).toHaveBeenCalledExactlyOnceWith({ signal: null, force: true });
    expect(executorRefresh).not.toHaveBeenCalled();
    expect(mocks.managerCalls).toHaveLength(0);
    expect(mocks.order.map(([step]) => step)).toEqual(["execute", "custom-refresh", "execute"]);
    expect(seen[1].accessToken).toBe("custom-at");
  });
});
