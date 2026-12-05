import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * App -> video proxy core refresh runtime wiring.
 *
 * `open-sse/handlers/videoCore.js` is app-free, so its 401/403 branch can only
 * reach the app-owned refresh callbacks (Antigravity lease exchange, Codex
 * refresh claim, xAI token exchange) through the explicit `runtime` option it
 * forwards as `options.runtime` into `refreshTokenByProvider`. These cases drive
 * the real app video handlers (`/v1/videos` creation and poll) into the real core
 * with the app adapter's frozen `refreshRuntime`, so a regression that drops the
 * seam fails here instead of silently degrading to "no callback, no exchange".
 *
 * Everything is synthetic: the upstream transport is mocked at the shared proxy
 * boundary, the app-owned xAI exchange is stubbed at its own module, the durable
 * write behind `persist` is stubbed, and a stubbed global `fetch` throws, so no
 * request can leave the process and no browser or live service is involved.
 */

const mocks = vi.hoisted(() => ({
  transport: vi.fn(),
  select: vi.fn(),
  markAccountUnavailable: vi.fn(),
  clearAccountError: vi.fn(),
  persist: vi.fn(),
  xaiRefreshAccessToken: vi.fn(),
  createMediaJob: vi.fn(),
  getMediaJob: vi.fn(),
  finishMediaJob: vi.fn(),
  getProviderConnectionById: vi.fn(),
  recordAcceptedJobUsage: vi.fn(),
  order: [],
  calls: [],
  refreshCalls: [],
  persistCalls: [],
  script: [],
  localDb: () => ({
    getSettings: async () => ({}),
    getApiKeyByKey: vi.fn(),
    getApiKeyById: vi.fn(),
    getProviderConnectionById: mocks.getProviderConnectionById,
    getProviderConnections: async () => [],
    getApiKeyProviderConnectionIds: async () => [],
    updateProviderConnection: vi.fn(async () => true),
    recordProviderConnectionFallbackState: vi.fn(),
    getComboByName: async () => null,
    getProxyPools: async () => [],
    getProxyPoolById: async () => null,
    getModelAliases: async () => ({}),
    getProviderNodes: async () => [],
    validateApiKey: vi.fn(),
    getApiKeyUsageTotals: async () => ({})
  })
}));

vi.mock("../../src/sse/utils/logger.js", () => ({
  debug: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn()
}));

vi.mock("@/lib/localDb", () => mocks.localDb());
vi.mock("../../src/lib/localDb.js", () => mocks.localDb());

vi.mock("../../src/lib/network/connectionProxy.js", () => ({
  resolveConnectionProxyConfig: vi.fn(async () => null)
}));

vi.mock("../../src/lib/oauth/services/xai.js", () => ({
  XaiService: class {
    async refreshAccessToken(refreshToken, proxyOptions) {
      return mocks.xaiRefreshAccessToken(refreshToken, proxyOptions);
    }
  }
}));

vi.mock("@/lib/db/repos/mediaJobsRepo.js", () => ({
  createMediaJob: mocks.createMediaJob,
  getMediaJob: mocks.getMediaJob,
  finishMediaJob: mocks.finishMediaJob
}));

vi.mock("@/lib/db/repos/reportQueriesRepo.js", () => ({ assertVideoBillingEpoch: vi.fn() }));

vi.mock("@/lib/db/repos/usageRepo.js", () => ({
  retractAcceptedUsage: vi.fn(),
  getBillingEpoch: async () => null
}));

vi.mock("@/sse/services/admission.js", () => ({
  admit: async () => ({ settings: {}, apiKey: "synthetic-caller", auth: { apiKeyId: "synthetic-key" } })
}));

vi.mock("@/sse/services/apiKeyPolicy.js", () => ({
  enforceApiKeyModelPolicy: vi.fn(async () => null),
  recordAcceptedJobUsage: mocks.recordAcceptedJobUsage,
  recordApiKeyUsage: vi.fn(),
  recordApiKeyUsageForResponse: vi.fn()
}));

vi.mock("@/sse/services/auth.js", () => ({
  getProviderCredentialsWithQuotaPreflight: mocks.select,
  markAccountUnavailable: mocks.markAccountUnavailable,
  clearAccountError: mocks.clearAccountError
}));

vi.mock("@/sse/services/model.js", () => ({
  getModelInfo: async (id) => {
    const [provider, ...rest] = String(id).split("/");
    return { provider, model: rest.join("/") };
  }
}));

vi.mock("@/sse/services/mediaTransport.js", () => ({
  mediaEndpointSupport: () => ({ supported: true })
}));

vi.mock("@/sse/services/mediaRoutes.js", () => ({
  wantsDefaultRoute: () => false,
  resolveMediaRoute: vi.fn(),
  defaultRouteComboOptions: () => ({}),
  listMediaRouteCandidates: async () => [{ id: "xai/grok-imagine-video" }],
  providerOfModelId: (id) => String(id).split("/")[0],
  supportsVideoJobs: () => true
}));

// Registration and model policy have their own tests: keep this at the handler's
// admitted-model boundary while running its real refresh/persist/dispatch path.
vi.mock("@/sse/handlers/media/pipeline.js", async (original) => ({
  ...(await original()),
  resolveTypedMediaModel: async (_request, id) => {
    const [provider, model] = String(id).split("/");
    return { provider, model };
  }
}));

// The app adapter stays real — its frozen `refreshRuntime` is the binding under
// test — while the durable write behind `persist` is observed instead of run.
vi.mock("../../src/sse/services/tokenRefresh.js", async (original) => ({
  ...(await original()),
  updateProviderCredentials: mocks.persist
}));

// Spy on core refresh while keeping its real implementation, so the options the
// core forwards are observable and the real provider dispatch still runs.
vi.mock("open-sse/services/tokenRefresh.js", async (original) => {
  const actual = await original();
  return { ...actual, refreshTokenByProvider: vi.fn(actual.refreshTokenByProvider) };
});

// No transport may open: any accidental live request fails the test.
vi.mock("open-sse/utils/proxyFetch.js", () => ({ proxyAwareFetch: mocks.transport }));

const CONNECTION_ID = "xai-video-connection";
const STALE_ACCESS_TOKEN = "synthetic-stale-access-token";
const REFRESHED_ACCESS_TOKEN = "synthetic-refreshed-access-token";
const ROTATED_REFRESH_TOKEN = "synthetic-rotated-refresh-token";

function oauthCredentials(refreshToken) {
  return {
    id: CONNECTION_ID,
    connectionId: CONNECTION_ID,
    provider: "xai",
    authType: "oauth",
    accessToken: STALE_ACCESS_TOKEN,
    refreshToken,
    // Far outside the proactive lead, so the only refresh under test is the
    // reactive 401/403 branch in the video proxy core.
    expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
    providerSpecificData: {}
  };
}

/** One scripted upstream answer; `wasCancelled` proves the pre-retry body cancel. */
function upstreamEntry(body, status = 200) {
  let cancelled = false;
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(JSON.stringify(body)));
      controller.close();
    },
    cancel() {
      cancelled = true;
    }
  });
  return {
    response: new Response(stream, { status, headers: { "content-type": "application/json" } }),
    wasCancelled: () => cancelled
  };
}

function createRequest() {
  return new Request("http://local/v1/videos/generations", {
    method: "POST",
    headers: { "content-type": "application/json", "idempotency-key": "synthetic-idempotency-1" },
    body: JSON.stringify({ model: "xai/grok-imagine-video", prompt: "synthetic prompt" })
  });
}

function pollRequest(headers = { "x-connection-id": CONNECTION_ID }) {
  return new Request("http://local/v1/videos/vid-synthetic-1", { headers });
}

let handleVideoCreate;
let handleVideoGet;
let handleVideoProxyCore;
let refreshRuntime;
let coreRefresh;
let clearDedup;
let fetchSpy;

beforeEach(async () => {
  vi.clearAllMocks();
  mocks.order.length = 0;
  mocks.calls.length = 0;
  mocks.refreshCalls.length = 0;
  mocks.persistCalls.length = 0;
  mocks.script.length = 0;

  fetchSpy = vi.fn(() => {
    throw new Error("live transport attempted");
  });
  vi.stubGlobal("fetch", fetchSpy);

  mocks.transport.mockImplementation(async (url, init, proxyOptions) => {
    const next = mocks.script.shift();
    if (!next) throw new Error(`unexpected upstream call: ${url}`);
    mocks.calls.push({ url: String(url), init, proxyOptions });
    mocks.order.push("transport");
    return next.response;
  });
  mocks.xaiRefreshAccessToken.mockImplementation(async (refreshToken, proxyOptions) => {
    mocks.order.push("refresh");
    mocks.refreshCalls.push({ refreshToken, proxyOptions });
    return {
      access_token: REFRESHED_ACCESS_TOKEN,
      refresh_token: ROTATED_REFRESH_TOKEN,
      expires_in: 900,
      id_token: "synthetic-id-token"
    };
  });
  mocks.persist.mockImplementation(async (connectionId, updates) => {
    mocks.order.push("persist");
    mocks.persistCalls.push({ connectionId, updates });
    return true;
  });
  mocks.select.mockImplementation(async () => oauthCredentials("synthetic-refresh-token-create"));
  mocks.getProviderConnectionById.mockImplementation(async (id) =>
    id === CONNECTION_ID ? { id, provider: "xai" } : null);
  mocks.createMediaJob.mockResolvedValue(undefined);
  mocks.recordAcceptedJobUsage.mockResolvedValue(undefined);
  mocks.getMediaJob.mockResolvedValue({
    provider: "xai",
    model: "grok-imagine-video",
    connectionId: CONNECTION_ID,
    resourceId: "vid-synthetic-1",
    apiKeyId: "synthetic-key",
    usageEventId: "video:synthetic-poll",
    billingEpoch: null,
    terminal: null
  });
  mocks.finishMediaJob.mockResolvedValue({});

  ({ __clearRefreshDedupCacheForTesting: clearDedup } =
    await import("open-sse/services/tokenRefresh/dedup.js"));
  clearDedup();

  ({ handleVideoCreate, handleVideoGet } = await import("../../src/sse/handlers/video.js"));
  ({ handleVideoProxyCore } = await import("../../open-sse/handlers/videoCore.js"));
  ({ refreshRuntime } = await import("../../src/sse/services/tokenRefresh.js"));
  ({ refreshTokenByProvider: coreRefresh } = await import("open-sse/services/tokenRefresh.js"));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("app refresh runtime reaches the video proxy core 401/403 branch", () => {
  it("forwards the app adapter's frozen runtime from job creation and retries once", async () => {
    const rejected = upstreamEntry({ error: { message: "token expired" } }, 401);
    const accepted = upstreamEntry({ request_id: "vid-synthetic-1", status: "pending" });
    mocks.script.push(rejected, accepted);

    const response = await handleVideoCreate(createRequest(), "generations");

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ request_id: "vid-synthetic-1", status: "pending" });
    expect(response.headers.get("x-9router-connection-id")).toBe(CONNECTION_ID);

    // The core refresh received the app adapter's own frozen binding, forwarded
    // as `options.runtime` — never through the body, credentials or wire.
    expect(Object.isFrozen(refreshRuntime)).toBe(true);
    expect(coreRefresh).toHaveBeenCalledTimes(1);
    const [provider, credentials, , , refreshOptions] = coreRefresh.mock.calls[0];
    expect(provider).toBe("xai");
    expect(credentials).not.toHaveProperty("runtime");
    expect(refreshOptions.runtime).toBe(refreshRuntime);

    // The app-owned callback ran exactly once, with the presented refresh token
    // and the same fixed egress contract both attempts used.
    expect(mocks.xaiRefreshAccessToken).toHaveBeenCalledTimes(1);
    expect(mocks.refreshCalls[0].refreshToken).toBe("synthetic-refresh-token-create");
    expect(mocks.calls).toHaveLength(2);
    expect(mocks.calls[0].proxyOptions).toBe(mocks.calls[1].proxyOptions);
    expect(mocks.refreshCalls[0].proxyOptions).toBe(mocks.calls[0].proxyOptions);

    // Refresh once, persist once, retry once — in that order.
    expect(mocks.order).toEqual(["transport", "refresh", "persist", "transport"]);
    expect(mocks.persistCalls).toHaveLength(1);
    expect(mocks.persistCalls[0].connectionId).toBe(CONNECTION_ID);
    expect(mocks.persistCalls[0].updates).toMatchObject({
      accessToken: REFRESHED_ACCESS_TOKEN,
      refreshToken: ROTATED_REFRESH_TOKEN
    });
    // The rejected attempt's body is released before the retry is sent.
    expect(rejected.wasCancelled()).toBe(true);

    // The retry carries the rotated token, the same body and the same idempotency key.
    expect(mocks.calls[0].url).toBe("https://api.x.ai/v1/videos/generations");
    expect(mocks.calls[1].url).toBe("https://api.x.ai/v1/videos/generations");
    expect(mocks.calls[0].init.headers.Authorization).toBe(`Bearer ${STALE_ACCESS_TOKEN}`);
    expect(mocks.calls[1].init.headers.Authorization).toBe(`Bearer ${REFRESHED_ACCESS_TOKEN}`);
    expect(mocks.calls[1].init.headers["Idempotency-Key"]).toBe("synthetic-idempotency-1");
    expect(mocks.calls[0].init.body).toBe(mocks.calls[1].init.body);
    expect(JSON.parse(mocks.calls[1].init.body)).toEqual({ model: "grok-imagine-video", prompt: "synthetic prompt" });

    // One accepted job, one accepted-usage row: the refresh retry never double-bills.
    expect(mocks.createMediaJob).toHaveBeenCalledTimes(1);
    expect(mocks.recordAcceptedJobUsage).toHaveBeenCalledTimes(1);
    expect(mocks.markAccountUnavailable).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("forwards the same runtime from a job poll and retries once", async () => {
    const rejected = upstreamEntry({ error: { message: "forbidden" } }, 403);
    const pending = upstreamEntry({ request_id: "vid-synthetic-1", status: "pending" });
    mocks.script.push(rejected, pending);
    mocks.select.mockImplementation(async () => oauthCredentials("synthetic-refresh-token-poll"));

    const response = await handleVideoGet(pollRequest(), "vid-synthetic-1");

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ request_id: "vid-synthetic-1", status: "pending" });
    expect(response.headers.get("x-9router-connection-id")).toBe(CONNECTION_ID);

    expect(coreRefresh).toHaveBeenCalledTimes(1);
    expect(coreRefresh.mock.calls[0][4].runtime).toBe(refreshRuntime);
    expect(mocks.xaiRefreshAccessToken).toHaveBeenCalledTimes(1);
    expect(mocks.refreshCalls[0].refreshToken).toBe("synthetic-refresh-token-poll");
    expect(mocks.order).toEqual(["transport", "refresh", "persist", "transport"]);
    expect(mocks.persistCalls).toHaveLength(1);
    expect(rejected.wasCancelled()).toBe(true);

    expect(mocks.calls).toHaveLength(2);
    expect(mocks.calls[0].url).toBe("https://api.x.ai/v1/videos/vid-synthetic-1");
    expect(mocks.calls[0].init.method).toBe("GET");
    expect(mocks.calls[1].init.headers.Authorization).toBe(`Bearer ${REFRESHED_ACCESS_TOKEN}`);
    // A pending poll settles nothing: no terminal write, no replayed evidence.
    expect(mocks.finishMediaJob).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("retries once and only once when the refreshed credential is refused again", async () => {
    const first = upstreamEntry({ error: { message: "expired" } }, 401);
    const second = upstreamEntry({ error: { message: "still expired" } }, 401);
    mocks.script.push(first, second);
    const credentials = oauthCredentials("synthetic-refresh-token-core-retry");
    const onCredentialsRefreshed = vi.fn(async () => {});

    const result = await handleVideoProxyCore({
      provider: "xai",
      action: "generations",
      rawBody: JSON.stringify({ model: "grok-imagine-video", prompt: "synthetic prompt" }),
      contentType: "application/json",
      idempotencyKey: "synthetic-idempotency-core",
      credentials,
      runtime: refreshRuntime,
      onCredentialsRefreshed
    });

    expect(result.success).toBe(false);
    expect(result.status).toBe(401);
    expect(coreRefresh).toHaveBeenCalledTimes(1);
    expect(coreRefresh.mock.calls[0][4].runtime).toBe(refreshRuntime);
    expect(mocks.xaiRefreshAccessToken).toHaveBeenCalledTimes(1);
    expect(onCredentialsRefreshed).toHaveBeenCalledTimes(1);
    expect(mocks.calls).toHaveLength(2);
    expect(mocks.order).toEqual(["transport", "refresh", "transport"]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("fails closed without a runtime: no callback, no retry, no persistence", async () => {
    mocks.script.push(upstreamEntry({ error: { message: "expired" } }, 401));
    const credentials = oauthCredentials("synthetic-refresh-token-unwired");
    const onCredentialsRefreshed = vi.fn(async () => {});

    const result = await handleVideoProxyCore({
      provider: "xai",
      action: "generations",
      rawBody: JSON.stringify({ model: "grok-imagine-video", prompt: "synthetic prompt" }),
      contentType: "application/json",
      credentials,
      onCredentialsRefreshed
    });

    expect(result.success).toBe(false);
    expect(result.status).toBe(401);
    // Core has no hidden app fallback: without the explicit runtime the refresh
    // refuses and the billable creation is never re-sent.
    expect(mocks.xaiRefreshAccessToken).not.toHaveBeenCalled();
    expect(onCredentialsRefreshed).not.toHaveBeenCalled();
    expect(mocks.calls).toHaveLength(1);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("keeps the poll ownership binding closed before any upstream work", async () => {
    const response = await handleVideoGet(pollRequest({}), "vid-synthetic-1");

    expect(response.status).toBe(403);
    expect(mocks.calls).toHaveLength(0);
    expect(mocks.xaiRefreshAccessToken).not.toHaveBeenCalled();
    expect(coreRefresh).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
