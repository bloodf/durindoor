import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Specialized OAuth executor refresh routing.
 *
 * The core credential manager and the core token-refresh module are mocked
 * partially, so both keep their real export surface: the durable proxy
 * resolver, the refresh validator, the service-account parser and the merge
 * helpers stay the genuine ones, and only the provider-reaching entrypoints
 * are stubbed. Everything here is synthetic and offline — no token endpoint is
 * contacted and no credential row is written.
 */

const mocks = vi.hoisted(() => ({
  refreshProviderCredentials: vi.fn(),
  refreshVertexToken: vi.fn(),
  refreshGoogleToken: vi.fn(),
  refreshCodebuddyToken: vi.fn(),
  credentialManager: null,
  tokenRefresh: null,
}));

// The core credential manager keeps its real export surface. The app/core
// boundary extraction (#2888) made the shared refresh coordinator
// (src/shared/services/providerCredentials.js) resolve the durable proxy route
// through `resolveCredentialProxyOptions` from this module, so the closed
// two-export factory mock left that binding undefined and the CodeBuddy case
// died with `No "resolveCredentialProxyOptions" export is defined on the
// ... mock` before it could assert anything.
//
// Spread the original module so every real export survives — the proxy
// resolver, the refresh validator, the constants and the merge helpers — and
// stub only `refreshProviderCredentials`: it is the one entrypoint that would
// reach a provider token endpoint and write rotated credentials.
vi.mock("../../open-sse/services/oauthCredentialManager.js", async (importOriginal) => {
  const actual = await importOriginal();
  mocks.credentialManager = actual;
  return {
    ...actual,
    refreshProviderCredentials: mocks.refreshProviderCredentials,
  };
});

// Same rule for the core token-refresh module: the provider-reaching token
// exchanges are stubbed, but `parseVertexSaJson` stays the real parser, so the
// Vertex case below runs the genuine service-account validation instead of a
// permissive stub that accepts any credential.
vi.mock("../../open-sse/services/tokenRefresh.js", async (importOriginal) => {
  const actual = await importOriginal();
  mocks.tokenRefresh = actual;
  return {
    ...actual,
    refreshVertexToken: mocks.refreshVertexToken,
    refreshGoogleToken: mocks.refreshGoogleToken,
    refreshCodebuddyToken: mocks.refreshCodebuddyToken,
  };
});

// File-wide offline boundary. The core transport module replaces
// `globalThis.fetch` with its own patched fetch when it loads, so the boundary
// is installed before any module import and stays in the call chain: the patch
// captures this boundary as its original transport, and a later re-patch keeps
// routing through it. Every provider token exchange is stubbed at its own
// module, and this proves nothing escaped through a lower-level transport
// either.
//
// The boundary fails closed. The call-through spy it replaces answered the
// request on the real transport and only reported the violation afterwards, so
// an unexpected provider exchange could still have left the process with the
// credential in it. Here the boundary throws before anything is sent, and the
// transport underneath it is never entered.
const OFFLINE_BOUNDARY_CODE = "ERR_DURINDOOR_TEST_OFFLINE_BOUNDARY";

// The transport underneath the boundary. It records a call that was forwarded
// past the boundary and fails closed itself, so the native transport stays
// unreachable from this file even if the boundary ever forwarded.
const forwardedCalls = [];
globalThis.fetch = (...args) => {
  forwardedCalls.push(args);
  const error = new Error("offline boundary: the transport underneath was reached");
  error.code = OFFLINE_BOUNDARY_CODE;
  throw error;
};

// The boundary itself: it blocks the request instead of answering it.
const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(() => {
  const error = new Error("offline boundary blocked an unexpected fetch");
  error.code = OFFLINE_BOUNDARY_CODE;
  throw error;
});

afterEach(() => {
  expect(fetchSpy).not.toHaveBeenCalled();
});

describe("specialized OAuth executor refresh routing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.refreshProviderCredentials.mockResolvedValue({ accessToken: "rotated" });
    mocks.refreshVertexToken.mockResolvedValue({
      accessToken: "vertex-rotated",
      expiresAt: "2026-07-11T00:00:00.000Z",
    });
    mocks.refreshCodebuddyToken.mockResolvedValue({
      accessToken: "codebuddy-access",
      refreshToken: "codebuddy-refresh-rotated",
      expiresIn: 3600,
    });
  });

  // `forwardsOptions` marks the grok-cli override: it is the only one of the
  // three that accepts the core caller-options seam and forwards it unchanged
  // as the manager's fifth argument. The other two stop at the proxy context,
  // so their manager call stays a four-argument call.
  it.each([
    ["gemini-cli", async () => new (await import("../../open-sse/executors/gemini-cli.js")).GeminiCLIExecutor(), false],
    ["qwen", async () => new (await import("../../open-sse/executors/qwen.js")).QwenExecutor(), false],
    ["grok-cli", async () => new (await import("../../open-sse/executors/grok-cli.js")).GrokCliExecutor(), true],
  ])("passes the exact proxy context through the %s override", async (provider, createExecutor, forwardsOptions) => {
    const executor = await createExecutor();
    const credentials = { refreshToken: "refresh-token", providerSpecificData: {} };
    const proxyOptions = {
      connectionProxyEnabled: true,
      connectionProxyUrl: "http://proxy.example.test:8080",
      disableEnvProxy: true,
      strictProxy: true,
    };
    // The core caller-options seam, carrying the app-owned xAI exchange. It is
    // forwarded unchanged, so the caller's own callback stays reachable.
    const coreOptions = { runtime: { refreshXaiAccessToken: vi.fn() } };

    await executor.refreshCredentials(credentials, null, proxyOptions, ...(forwardsOptions ? [coreOptions] : []));

    const expectedArgs = forwardsOptions ?
    [provider, credentials, null, proxyOptions, coreOptions] :
    [provider, credentials, null, proxyOptions];
    expect(mocks.refreshProviderCredentials).toHaveBeenCalledWith(...expectedArgs);

    // The proxy context is forwarded by identity, not rebuilt, and the options
    // seam — when the executor takes one — is forwarded by identity too. A
    // rebuilt or dropped seam would fail closed on the provider exchange.
    const [call] = mocks.refreshProviderCredentials.mock.calls;
    expect(call[3]).toBe(proxyOptions);
    if (forwardsOptions) {
      expect(call[4]).toBe(coreOptions);
      expect(call[4].runtime.refreshXaiAccessToken).toBe(coreOptions.runtime.refreshXaiAccessToken);
    }
  });

  it("keeps the grok-cli options seam empty and fail-closed when the caller supplies none", async () => {
    const { GrokCliExecutor } = await import("../../open-sse/executors/grok-cli.js");
    const executor = new GrokCliExecutor();
    const credentials = { refreshToken: "refresh-token", providerSpecificData: {} };
    const proxyOptions = { disableEnvProxy: true, strictProxy: true };

    await executor.refreshCredentials(credentials, null, proxyOptions);

    // The fifth argument is the core caller-options seam, not a proxy option.
    // With no caller options it stays empty, so no xAI exchange callback is
    // reachable and the refresh fails closed.
    const [call] = mocks.refreshProviderCredentials.mock.calls;
    expect(call).toHaveLength(5);
    expect(call[3]).toBe(proxyOptions);
    expect(call[4]).toEqual({});
    expect(call[4].runtime).toBeUndefined();
  });

  it("passes the exact proxy context through Vertex service-account refresh", async () => {
    const { VertexExecutor } = await import("../../open-sse/executors/vertex.js");
    const executor = new VertexExecutor("vertex");
    // A real service-account document, so the real parser validates it and a
    // malformed credential cannot reach the token exchange.
    const serviceAccount = {
      type: "service_account",
      project_id: "vertex-project",
      private_key: "-----BEGIN PRIVATE KEY-----\nsynthetic-vertex-key\n-----END PRIVATE KEY-----\n",
      client_email: "vertex@example.test",
    };
    const credentials = { apiKey: JSON.stringify(serviceAccount) };
    const proxyOptions = { disableEnvProxy: true, strictProxy: false };

    const result = await executor.refreshCredentials(credentials, null, proxyOptions);

    expect(result).toEqual({
      accessToken: "vertex-rotated",
      expiresAt: "2026-07-11T00:00:00.000Z",
    });
    expect(mocks.refreshVertexToken).toHaveBeenCalledWith(
      serviceAccount,
      null,
      proxyOptions,
    );
  });

  it("routes the shared coordinator through the real CodeBuddy executor shape", async () => {
    const { CodeBuddyExecutor } = await import("../../open-sse/executors/codebuddy-cn.js");
    const { refreshAndUpdateCredentials } = await import("../../src/shared/services/providerCredentials.js");
    const executor = new CodeBuddyExecutor();
    const proxyOptions = { disableEnvProxy: true, strictProxy: true };
    const original = {
      id: "codebuddy-connection",
      provider: "codebuddy-cn",
      authType: "oauth",
      accessToken: "codebuddy-access-old",
      refreshToken: "codebuddy-refresh-old",
      providerSpecificData: {},
    };
    const updateProviderConnectionImpl = vi.fn().mockResolvedValue(undefined);

    const result = await refreshAndUpdateCredentials(original, true, proxyOptions, {
      getExecutorImpl: () => executor,
      updateProviderConnectionImpl,
      now: () => Date.parse("2026-07-10T00:00:00.000Z"),
      log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    });

    expect(mocks.refreshCodebuddyToken).toHaveBeenCalledWith(
      "codebuddy-refresh-old",
      expect.objectContaining({ info: expect.any(Function) }),
      proxyOptions,
    );
    expect(updateProviderConnectionImpl).toHaveBeenCalledWith(
      "codebuddy-connection",
      expect.objectContaining({
        accessToken: "codebuddy-access",
        refreshToken: "codebuddy-refresh-rotated",
        expiresIn: 3600,
      }),
      expect.objectContaining({ returnCommitResult: true }),
    );
    expect(result).toMatchObject({ refreshed: true, connection: { accessToken: "codebuddy-access" } });
  });
});

// Regression for the app/core boundary extraction (#2888): the shared refresh
// coordinator resolves the durable proxy route through
// `resolveCredentialProxyOptions` from the core credential manager, so the
// closed two-export factory mock of that module left the binding undefined and
// the CodeBuddy case above died before it could assert anything. The seam must
// stay faithful: the real export shape, the real validators and the real
// constants survive, only the provider-reaching entrypoints are stubbed, and
// nothing reaches the network.
describe("faithful credential-manager boundary", () => {
  it("keeps the real export shape, the real validators and only the provider-reaching stubs", async () => {
    const manager = await import("../../open-sse/services/oauthCredentialManager.js");
    const tokenRefresh = await import("../../open-sse/services/tokenRefresh.js");

    // The mocked seam hands out the genuine exports, by identity.
    expect(manager.resolveCredentialProxyOptions).toBe(mocks.credentialManager.resolveCredentialProxyOptions);
    expect(manager.shouldRefreshCredentials).toBe(mocks.credentialManager.shouldRefreshCredentials);
    expect(manager.mergeRefreshedCredentials).toBe(mocks.credentialManager.mergeRefreshedCredentials);
    expect(manager.CODEX_MAX_REFRESH_AGE_MS).toBe(mocks.credentialManager.CODEX_MAX_REFRESH_AGE_MS);
    expect(tokenRefresh.parseVertexSaJson).toBe(mocks.tokenRefresh.parseVertexSaJson);

    // The proxy resolver stays the real one and keeps its mandatory
    // semantics: a stored `direct` mode still overrides the request-local
    // options, so a caller cannot weaken the durable direct contract.
    expect(vi.isMockFunction(manager.resolveCredentialProxyOptions)).toBe(false);
    const direct = manager.resolveCredentialProxyOptions({
      providerSpecificData: {
        oauthProxy: { mode: "direct" },
        connectionProxyEnabled: true,
        connectionProxyUrl: "http://stale-proxy.example.test:8080",
      },
    }, {
      connectionProxyEnabled: true,
      connectionProxyUrl: "http://proxy.example.test:8080",
      strictProxy: true,
    });
    expect(direct.proxyMode).toBe("direct");
    expect(direct.connectionProxyEnabled).toBe(false);
    expect(direct.connectionProxyUrl).toBe("");
    expect(direct.disableEnvProxy).toBe(true);
    expect(direct.strictProxy).toBe(false);

    // The refresh validator stays real: an expiring credential is due, a
    // long-lived one is not.
    expect(vi.isMockFunction(manager.shouldRefreshCredentials)).toBe(false);
    expect(manager.shouldRefreshCredentials("gemini-cli", { expiresAt: Date.now() + 60_000 })).toBe(true);
    expect(manager.shouldRefreshCredentials("gemini-cli", { expiresAt: Date.now() + 3 * 60 * 60 * 1000 })).toBe(false);

    // The service-account parser stays real: a malformed credential is
    // rejected before any token exchange.
    expect(vi.isMockFunction(tokenRefresh.parseVertexSaJson)).toBe(false);
    expect(tokenRefresh.parseVertexSaJson("not-a-service-account")).toBeNull();

    // Only the provider-reaching entrypoints are stubbed, so this suite still
    // performs no durable credential write and no external call — the
    // file-wide offline fetch boundary above proves the latter.
    expect(manager.refreshProviderCredentials).toBe(mocks.refreshProviderCredentials);
    expect(vi.isMockFunction(manager.refreshProviderCredentials)).toBe(true);
    expect(vi.isMockFunction(tokenRefresh.refreshVertexToken)).toBe(true);
    expect(vi.isMockFunction(tokenRefresh.refreshGoogleToken)).toBe(true);
    expect(vi.isMockFunction(tokenRefresh.refreshCodebuddyToken)).toBe(true);
  });
});

// The offline boundary is the only door out of this file, so it is asserted
// directly: an unexpected fetch fails closed on the boundary and is never
// forwarded to the transport underneath. The call-through spy this replaced
// answered the request on the real transport and only reported the violation
// afterwards.
describe("offline fetch boundary", () => {
  it("blocks an unexpected fetch through the transport without forwarding it to the network", async () => {
    const { default: patchedFetch } = await import("../../open-sse/utils/proxyFetch.js");
    const PATCH_MARK = Symbol.for("durindoor.proxyFetch.patched");

    // The import order is intact: the transport patch still sits above the
    // boundary, so the boundary stays in the chain as the original transport.
    expect(globalThis.fetch).toBe(patchedFetch);
    expect(globalThis.fetch[PATCH_MARK]).toBe(true);

    // An unexpected fetch through the patched transport fails closed: the
    // boundary throws its own error instead of answering a request.
    await expect(globalThis.fetch("https://oauth.example.test/token", { method: "POST" }))
      .rejects.toThrow(/offline boundary/i);

    // The boundary caught the attempt, and the transport underneath it was
    // never entered, so no request could have reached the network.
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy).toHaveBeenCalledWith(
      "https://oauth.example.test/token",
      expect.objectContaining({ method: "POST" }),
    );
    expect(forwardedCalls).toHaveLength(0);

    // The deliberate probe is not an unexpected fetch, so the file-wide
    // negative invariant keeps holding for the rest of the file.
    fetchSpy.mockClear();
  });
});
