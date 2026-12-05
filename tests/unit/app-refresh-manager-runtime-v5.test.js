import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * App -> manager -> core refresh runtime wiring.
 *
 * `open-sse/services/oauthCredentialManager.js` is app-free: it can only reach
 * the Antigravity lease exchange, the Codex refresh claim and the xAI token
 * exchange through the `options.runtime` callbacks owned by the app adapter in
 * `src/sse/services/tokenRefresh.js`. These cases drive the real manager and
 * the real core dispatch with that adapter's frozen `runtimeOptions`, so a
 * regression that drops the options seam fails here instead of silently
 * degrading to "no callback, no exchange".
 *
 * Every app-owned callback is stubbed at its own module boundary and no
 * transport may open: a stubbed `fetch` throws, so any accidental live request
 * fails the test rather than reaching a provider.
 */

const mocks = vi.hoisted(() => ({
  claimCodexRefreshAttempt: vi.fn(),
  exchangeAntigravityRefresh: vi.fn(),
  xaiRefreshAccessToken: vi.fn(),
  getProviderConnectionById: vi.fn(),
  updateProviderConnection: vi.fn(),
  resolveConnectionProxyConfig: vi.fn(),
}));

vi.mock("../../src/lib/localDb.js", () => ({
  getProviderConnectionById: mocks.getProviderConnectionById,
  updateProviderConnection: mocks.updateProviderConnection,
  getSettings: vi.fn(),
}));

vi.mock("../../src/lib/network/connectionProxy.js", () => ({
  resolveConnectionProxyConfig: mocks.resolveConnectionProxyConfig,
}));

vi.mock("../../src/sse/utils/logger.js", () => ({
  debug: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
}));

vi.mock("../../src/lib/oauth/services/xai.js", () => ({
  XaiService: class {
    async refreshAccessToken(refreshToken, proxyOptions) {
      return mocks.xaiRefreshAccessToken(refreshToken, proxyOptions);
    }
  },
}));

vi.mock("../../src/lib/db/repos/connectionsRepo.js", () => ({
  claimCodexRefreshAttempt: mocks.claimCodexRefreshAttempt,
}));

vi.mock("../../src/lib/antigravity/refreshProtocol.js", () => ({
  exchangeAntigravityRefresh: mocks.exchangeAntigravityRefresh,
}));

// Spy on the manager while keeping its real implementation, so the proactive
// path's call arguments are observable and the core refresh still runs.
vi.mock("../../open-sse/services/oauthCredentialManager.js", async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, refreshProviderCredentials: vi.fn(actual.refreshProviderCredentials) };
});

const log = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
let fetchSpy;
let refreshProviderCredentials;
let runtimeOptions;
let refreshRuntime;
let checkAndRefreshToken;
let clearLocks;
let clearDedup;

beforeEach(async () => {
  vi.clearAllMocks();
  fetchSpy = vi.fn(() => {
    throw new Error("live transport attempted");
  });
  vi.stubGlobal("fetch", fetchSpy);

  ({ refreshProviderCredentials, __clearCredentialRefreshLocksForTesting: clearLocks } =
    await import("../../open-sse/services/oauthCredentialManager.js"));
  ({ __clearRefreshDedupCacheForTesting: clearDedup } =
    await import("../../open-sse/services/tokenRefresh/dedup.js"));
  ({ runtimeOptions, refreshRuntime, checkAndRefreshToken } =
    await import("../../src/sse/services/tokenRefresh.js"));

  clearLocks();
  clearDedup();
  mocks.updateProviderConnection.mockImplementation(async (_id, _updates, options) =>
    options?.returnCommitResult ? { applied: true } : true);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("app refresh runtime reaches core through the credential manager", () => {
  it("exposes one immutable runtime binding owned by the app adapter", () => {
    expect(Object.isFrozen(refreshRuntime)).toBe(true);
    expect(Object.isFrozen(runtimeOptions)).toBe(true);
    expect(runtimeOptions.runtime).toBe(refreshRuntime);
    expect(Object.keys(refreshRuntime).sort()).toEqual([
      "claimCodexRefreshAttempt",
      "exchangeAntigravityRefresh",
      "refreshXaiAccessToken",
    ]);
  });

  it("reaches the xAI token exchange callback and merges its rotated fields", async () => {
    mocks.xaiRefreshAccessToken.mockResolvedValue({
      access_token: "xai-access",
      refresh_token: "xai-refresh-rotated",
      expires_in: 900,
      id_token: "xai-id-token",
    });

    const merged = await refreshProviderCredentials(
      "xai",
      { id: "conn-xai", connectionId: "conn-xai", refreshToken: "xai-refresh-1", providerSpecificData: {} },
      log,
      null,
      runtimeOptions
    );

    expect(mocks.xaiRefreshAccessToken).toHaveBeenCalledTimes(1);
    expect(mocks.xaiRefreshAccessToken.mock.calls[0][0]).toBe("xai-refresh-1");
    expect(merged).toMatchObject({
      accessToken: "xai-access",
      refreshToken: "xai-refresh-rotated",
      idToken: "xai-id-token",
      expiresIn: 900,
    });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("reaches the Codex claim callback and short-circuits before any exchange when it refuses", async () => {
    mocks.claimCodexRefreshAttempt.mockResolvedValue(false);

    const result = await refreshProviderCredentials(
      "codex",
      { id: "conn-codex", connectionId: "conn-codex", refreshToken: "codex-refresh-1", providerSpecificData: {} },
      log,
      null,
      runtimeOptions
    );

    // Claim-before-exchange: the durable claim is recorded first and a refusal
    // ends the refresh without spending the single-use grant.
    expect(mocks.claimCodexRefreshAttempt).toHaveBeenCalledTimes(1);
    expect(mocks.claimCodexRefreshAttempt.mock.calls[0][0]).toBe("conn-codex");
    expect(mocks.claimCodexRefreshAttempt.mock.calls[0][1]).toBe("codex-refresh-1");
    expect(result).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("reaches the Antigravity lease callback with a fenced dispatch it never has to run", async () => {
    mocks.exchangeAntigravityRefresh.mockImplementation(async ({ connectionId, credentials, dispatch }) => {
      expect(typeof dispatch).toBe("function");
      return {
        accessToken: "ag-access",
        refreshToken: "ag-refresh-rotated",
        expiresIn: 3600,
        rotationCommitted: true,
      };
    });

    const merged = await refreshProviderCredentials(
      "antigravity",
      { id: "conn-ag", connectionId: "conn-ag", refreshToken: "ag-refresh-1", providerSpecificData: {} },
      log,
      null,
      runtimeOptions
    );

    expect(mocks.exchangeAntigravityRefresh).toHaveBeenCalledTimes(1);
    const args = mocks.exchangeAntigravityRefresh.mock.calls[0][0];
    expect(args.connectionId).toBe("conn-ag");
    expect(args.credentials).toMatchObject({
      provider: "antigravity",
      id: "conn-ag",
      refreshToken: "ag-refresh-1",
    });
    expect(merged).toMatchObject({
      accessToken: "ag-access",
      refreshToken: "ag-refresh-rotated",
      rotationCommitted: true,
    });
    // The lease owner dispatched nothing here, so no transport was opened.
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("fails closed without the runtime and opens no transport", async () => {
    const xai = await refreshProviderCredentials(
      "xai",
      { id: "conn-unwired", connectionId: "conn-unwired", refreshToken: "xai-refresh-unwired", providerSpecificData: {} },
      log
    );
    const antigravity = await refreshProviderCredentials(
      "antigravity",
      { id: "conn-unwired-ag", connectionId: "conn-unwired-ag", refreshToken: "ag-refresh-unwired", providerSpecificData: {} },
      log
    );

    expect(xai).toBeNull();
    expect(antigravity).not.toHaveProperty("accessToken");
    expect(mocks.xaiRefreshAccessToken).not.toHaveBeenCalled();
    expect(mocks.exchangeAntigravityRefresh).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("short-circuits a failing xAI exchange without retrying transport", async () => {
    mocks.xaiRefreshAccessToken.mockRejectedValue(new Error("xAI token refresh failed (HTTP 502)"));

    const result = await refreshProviderCredentials(
      "xai",
      { id: "conn-xai-fail", connectionId: "conn-xai-fail", refreshToken: "xai-refresh-fail", providerSpecificData: {} },
      log,
      null,
      runtimeOptions
    );

    expect(mocks.xaiRefreshAccessToken).toHaveBeenCalledTimes(1);
    expect(result).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("passes the same runtime binding from the app proactive path to the manager", async () => {
    mocks.xaiRefreshAccessToken.mockResolvedValue({ access_token: "proactive-access", expires_in: 900 });
    mocks.getProviderConnectionById.mockResolvedValue({
      id: "conn-proactive",
      provider: "xai",
      accessToken: "stale-access",
      refreshToken: "proactive-refresh",
      providerSpecificData: {},
    });

    const credentials = {
      id: "conn-proactive",
      connectionId: "conn-proactive",
      provider: "xai",
      accessToken: "stale-access",
      refreshToken: "proactive-refresh",
      expiresAt: new Date(Date.now() - 60_000).toISOString(),
      providerSpecificData: {},
    };

    const refreshed = await checkAndRefreshToken("xai", credentials);

    expect(refreshProviderCredentials).toHaveBeenCalledTimes(1);
    const call = refreshProviderCredentials.mock.calls[0];
    expect(call[0]).toBe("xai");
    expect(call[4]).toBe(runtimeOptions);
    expect(mocks.xaiRefreshAccessToken).toHaveBeenCalledTimes(1);
    expect(refreshed.accessToken).toBe("proactive-access");
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
