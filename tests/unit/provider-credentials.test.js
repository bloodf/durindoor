import { afterEach, describe, expect, it, vi } from "vitest";
import { refreshAndUpdateCredentials } from "../../src/shared/services/providerCredentials.js";
import { buildRefreshCommitGuard } from "../../src/shared/services/credentialRefreshPersistence.js";
import { rotationGroupFor } from "../../open-sse/services/refreshSerializer.js";
import { providerRefreshContext } from "../../src/shared/utils/providerCredentialContext.js";

const NOW = Date.parse("2026-01-01T00:00:00.000Z");

function connection(overrides = {}) {
  return {
    id: "conn-1",
    provider: "github",
    updatedAt: "2025-12-31T23:59:00.000Z",
    apiKey: "top-api-original",
    accessToken: "access-original",
    refreshToken: "refresh-original",
    idToken: "id-original",
    expiresAt: "2026-01-01T01:00:00.000Z",
    providerSpecificData: {
      accountId: "account-original",
      copilotToken: "copilot-original",
      keep: "unchanged",
      apiKey: "nested-api-original",
      api_key: "nested-api-underscore-original",
    },
    ...overrides,
  };
}

function dependencies(executor) {
  return {
    getExecutorImpl: vi.fn(() => executor),
    getProviderConnectionByIdImpl: vi.fn().mockResolvedValue(connection()),
    updateProviderConnectionImpl: vi.fn().mockResolvedValue(undefined),
    now: () => NOW,
    log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    reconcileDelays: [0],
  };
}

describe("provider credential refresh service", () => {
  // Several cases opt out of the sibling settle gap. Restore it centrally so a
  // failed assertion cannot leak "0" into later tests and mask a spacing
  // regression.
  afterEach(() => {
    delete process.env.CODEX_REFRESH_SPACING_MS;
  });

  it("returns the original connection without a write when refresh is unnecessary", async () => {
    const executor = { needsRefresh: vi.fn(() => false), refreshCredentials: vi.fn() };
    const deps = dependencies(executor);
    const original = connection();

    const result = await refreshAndUpdateCredentials(original, false, { strictProxy: true }, deps);

    expect(result).toEqual({ connection: original, refreshed: false });
    expect(executor.refreshCredentials).not.toHaveBeenCalled();
    expect(deps.updateProviderConnectionImpl).not.toHaveBeenCalled();
  });

  it("passes the full legacy credential contract and proxy policy to the executor", async () => {
    const executor = {
      needsRefresh: vi.fn(() => true),
      refreshCredentials: vi.fn().mockResolvedValue({ accessToken: "access-new", expiresIn: 60 }),
    };
    const deps = dependencies(executor);
    const original = connection({ lastRefreshAt: "2025-12-31T23:00:00.000Z" });
    const proxyOptions = { strictProxy: true, connectionProxyUrl: "http://proxy.invalid" };

    const result = await refreshAndUpdateCredentials(original, false, proxyOptions, deps);

    expect(executor.needsRefresh).toHaveBeenCalledWith(expect.objectContaining({
      accessToken: "access-original",
      refreshToken: "refresh-original",
      idToken: "id-original",
      connectionId: "conn-1",
      copilotToken: "copilot-original",
    }));
    expect(executor.refreshCredentials).toHaveBeenCalledWith(
      expect.any(Object),
      expect.objectContaining({ info: expect.any(Function), warn: expect.any(Function), error: expect.any(Function) }),
      proxyOptions,
    );
    expect(deps.updateProviderConnectionImpl).toHaveBeenCalledWith("conn-1", {
      accessToken: "access-new",
      expiresAt: "2026-01-01T00:01:00.000Z",
      expiresIn: 60,
      updatedAt: "2026-01-01T00:00:00.000Z",
    }, {
      expectedRefreshContext: providerRefreshContext(original),
      returnCommitResult: true,
    });
    expect(result.connection).toMatchObject({
      accessToken: "access-new",
      refreshToken: "refresh-original",
      idToken: "id-original",
    });
  });

  it("preserves all stored secret bytes unless the provider explicitly replaces them", async () => {
    const executor = {
      needsRefresh: vi.fn(() => true),
      refreshCredentials: vi.fn().mockResolvedValue({
        accessToken: "access-original",
        refreshToken: null,
        idToken: undefined,
        providerSpecificData: {
          profileArn: "arn:aws:codewhisperer:us-east-1:123456789012:profile/test",
          apiKey: "nested-api-rewritten",
          api_key: "nested-api-underscore-rewritten",
        },
        copilotTokenExpiresAt: "2026-01-02T00:00:00.000Z",
      }),
    };
    const deps = dependencies(executor);
    const original = connection();

    const result = await refreshAndUpdateCredentials(original, false, null, deps);

    const update = deps.updateProviderConnectionImpl.mock.calls[0][1];
    expect(update.accessToken).toBe("access-original");
    expect(update).not.toHaveProperty("refreshToken");
    expect(update).not.toHaveProperty("idToken");
    expect(update.providerSpecificData).toEqual({
      profileArn: "arn:aws:codewhisperer:us-east-1:123456789012:profile/test",
      copilotTokenExpiresAt: "2026-01-02T00:00:00.000Z",
    });
    expect(result.connection).toMatchObject({
      accessToken: "access-original",
      refreshToken: "refresh-original",
      idToken: "id-original",
      apiKey: "top-api-original",
    });
  });

  it("force refresh bypasses needsRefresh", async () => {
    const executor = {
      needsRefresh: vi.fn(() => false),
      refreshCredentials: vi.fn().mockResolvedValue({ accessToken: "forced" }),
    };
    const deps = dependencies(executor);

    await refreshAndUpdateCredentials(connection(), true, null, deps);

    expect(executor.needsRefresh).not.toHaveBeenCalled();
    expect(executor.refreshCredentials).toHaveBeenCalledTimes(1);
  });

  it("falls back to a still-present access token, but fails closed without one", async () => {
    const executor = { needsRefresh: vi.fn(() => true), refreshCredentials: vi.fn().mockResolvedValue(null) };
    const deps = dependencies(executor);
    const original = connection();

    await expect(refreshAndUpdateCredentials(original, false, null, deps)).resolves.toEqual({
      connection: original,
      refreshed: false,
    });
    await expect(refreshAndUpdateCredentials(connection({ accessToken: null }), false, null, deps))
      .rejects.toThrow("Please re-authorize");
    expect(deps.updateProviderConnectionImpl).not.toHaveBeenCalled();
  });

  it("redacts arbitrary hostile executor log bodies", async () => {
    const canary = "opaquecredentialcanary987654321";
    const executor = {
      needsRefresh: vi.fn(() => true),
      refreshCredentials: vi.fn(async (_credentials, log) => {
        log.error("TOKEN", `upstream body ${canary}`);
        return null;
      }),
    };
    const deps = dependencies(executor);

    await refreshAndUpdateCredentials(connection(), false, null, deps);

    expect(deps.log.error).toHaveBeenCalled();
    expect(JSON.stringify(deps.log.error.mock.calls)).not.toContain(canary);
    expect(JSON.stringify(deps.log.error.mock.calls)).toContain("[redacted]");
  });

  it("captures CAS context before a hostile executor mutates its credential argument", async () => {
    const original = connection({
      provider: "kiro",
      providerSpecificData: {
        authMethod: "external_idp",
        client_id: "client-before",
        token_endpoint: "https://login.microsoftonline.com/tenant/oauth2/v2.0/token",
        scopes: ["scope.before", "offline_access"],
      },
    });
    const before = structuredClone(original);
    const executor = {
      needsRefresh: vi.fn(() => true),
      refreshCredentials: vi.fn(async (credentials) => {
        credentials.providerSpecificData.client_id = "client-mutated";
        credentials.providerSpecificData.scopes.push("scope.mutated");
        return { accessToken: "access-new" };
      }),
    };
    const deps = dependencies(executor);

    await refreshAndUpdateCredentials(original, false, null, deps);

    expect(original).toEqual(before);
    expect(deps.updateProviderConnectionImpl).toHaveBeenCalledWith(
      "conn-1",
      expect.objectContaining({ accessToken: "access-new" }),
      {
        expectedRefreshContext: providerRefreshContext(before),
        returnCommitResult: true,
      },
    );
  });

  it("does no work for a pre-aborted caller", async () => {
    const executor = {
      needsRefresh: vi.fn(() => true),
      refreshCredentials: vi.fn(),
    };
    const deps = dependencies(executor);
    const controller = new AbortController();
    controller.abort();

    await expect(refreshAndUpdateCredentials(connection(), false, null, {
      ...deps,
      signal: controller.signal,
    })).rejects.toMatchObject({ name: "AbortError" });
    expect(executor.refreshCredentials).not.toHaveBeenCalled();
    expect(deps.updateProviderConnectionImpl).not.toHaveBeenCalled();
  });

  it("detaches cancelled or superseded callers but durably writes an issued rotation", async () => {
    let resolveRefresh;
    const executor = {
      needsRefresh: vi.fn(() => true),
      refreshCredentials: vi.fn(() => new Promise((resolve) => { resolveRefresh = resolve; })),
    };
    const deps = dependencies(executor);
    const controller = new AbortController();
    const pending = refreshAndUpdateCredentials(connection(), false, null, { ...deps, signal: controller.signal });
    await vi.waitFor(() => expect(executor.refreshCredentials).toHaveBeenCalledTimes(1));
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    resolveRefresh({ accessToken: "late-token", refreshToken: "rotated-after-abort" });
    await vi.waitFor(() => expect(deps.updateProviderConnectionImpl).toHaveBeenCalledTimes(1));
    expect(deps.updateProviderConnectionImpl.mock.calls[0][1]).toMatchObject({
      accessToken: "late-token",
      refreshToken: "rotated-after-abort",
    });

    const current = { value: true };
    const secondExecutor = {
      needsRefresh: vi.fn(() => true),
      refreshCredentials: vi.fn(async () => {
        current.value = false;
        return { accessToken: "superseded-token" };
      }),
    };
    const secondDeps = dependencies(secondExecutor);
    await expect(refreshAndUpdateCredentials(connection(), false, null, {
      ...secondDeps,
      shouldCommit: () => current.value,
    })).rejects.toMatchObject({ code: "PROVIDER_CREDENTIAL_REFRESH_SUPERSEDED" });
    expect(secondDeps.updateProviderConnectionImpl).toHaveBeenCalledTimes(1);
  });

  it("coordinates concurrent force and normal refresh callers by connection", async () => {
    let resolveRefresh;
    const executor = {
      needsRefresh: vi.fn(() => true),
      refreshCredentials: vi.fn(() => new Promise((resolve) => { resolveRefresh = resolve; })),
    };
    const deps = dependencies(executor);
    deps.updateProviderConnectionImpl.mockResolvedValue({
      applied: true,
      connection: connection({ accessToken: "shared-new", refreshToken: "shared-rotated" }),
    });

    const first = refreshAndUpdateCredentials(connection(), false, null, deps);
    await vi.waitFor(() => expect(executor.refreshCredentials).toHaveBeenCalledTimes(1));
    const second = refreshAndUpdateCredentials(connection(), true, null, deps);
    resolveRefresh({ accessToken: "shared-new", refreshToken: "shared-rotated" });

    await expect(Promise.all([first, second])).resolves.toEqual([
      expect.objectContaining({ refreshed: true, connection: expect.objectContaining({ accessToken: "shared-new" }) }),
      expect.objectContaining({ refreshed: true, connection: expect.objectContaining({ accessToken: "shared-new" }) }),
    ]);
    expect(executor.refreshCredentials).toHaveBeenCalledTimes(1);
    expect(deps.updateProviderConnectionImpl).toHaveBeenCalledTimes(1);
  });

  it("times out detached callers without duplicating or abandoning the issued rotation", async () => {
    let resolveRefresh;
    const executor = {
      needsRefresh: vi.fn(() => true),
      refreshCredentials: vi.fn(() => new Promise((resolve) => { resolveRefresh = resolve; })),
    };
    const deps = dependencies(executor);
    const options = { ...deps, callerTimeoutMs: 5 };

    await expect(refreshAndUpdateCredentials(connection(), false, null, options)).rejects.toMatchObject({
      name: "TimeoutError",
      code: "PROVIDER_CREDENTIAL_REFRESH_TIMEOUT",
    });
    await expect(refreshAndUpdateCredentials(connection(), true, null, options)).rejects.toMatchObject({
      name: "TimeoutError",
      code: "PROVIDER_CREDENTIAL_REFRESH_TIMEOUT",
    });
    expect(executor.refreshCredentials).toHaveBeenCalledTimes(1);
    expect(deps.updateProviderConnectionImpl).not.toHaveBeenCalled();

    resolveRefresh({ accessToken: "late-access", refreshToken: "late-refresh" });
    await vi.waitFor(() => expect(deps.updateProviderConnectionImpl).toHaveBeenCalledTimes(1));
    expect(deps.updateProviderConnectionImpl.mock.calls[0][1]).toMatchObject({
      accessToken: "late-access",
      refreshToken: "late-refresh",
    });
  });

  it.each(["invalid_grant", "unrecoverable_refresh_error"])(
    "pins a durable reauth_required state and throws for %s",
    async (errorCode) => {
      const executor = {
        needsRefresh: vi.fn(() => true),
        refreshCredentials: vi.fn().mockResolvedValue({ error: errorCode, code: "provider-detail" }),
      };
      const deps = dependencies(executor);

      await expect(refreshAndUpdateCredentials(connection(), false, null, deps)).rejects.toMatchObject({
        code: "PROVIDER_REAUTH_REQUIRED",
        message: "Failed to refresh credentials. Please re-authorize the connection.",
      });
      // The refresh token is genuinely dead (no concurrent winner rotated it),
      // so a durable reauth_required state is pinned before the throw. Tokens are
      // preserved (never present in the patch) and isActive is left untouched.
      expect(deps.updateProviderConnectionImpl).toHaveBeenCalledTimes(1);
      const [id, patch, opts] = deps.updateProviderConnectionImpl.mock.calls[0];
      expect(id).toBe("conn-1");
      expect(patch).toMatchObject({
        testStatus: "reauth_required",
        errorCode: "REAUTH",
        lastError: "OAuth session expired. Reconnect this account.",
      });
      expect(patch).toHaveProperty("lastErrorAt");
      expect(patch).not.toHaveProperty("accessToken");
      expect(patch).not.toHaveProperty("refreshToken");
      expect(patch).not.toHaveProperty("isActive");
      expect(opts).toMatchObject({ expectedRefreshContext: expect.any(Object) });
    },
  );

  it("recovers the repository credential winner after a concurrent invalid_grant", async () => {
    const executor = {
      needsRefresh: vi.fn(() => true),
      refreshCredentials: vi.fn().mockResolvedValue({ error: "invalid_grant" }),
    };
    const deps = dependencies(executor);
    const winner = connection({ accessToken: "winner-access", refreshToken: "winner-refresh" });
    deps.getProviderConnectionByIdImpl
      .mockResolvedValueOnce(connection())
      .mockResolvedValueOnce(winner);

    await expect(refreshAndUpdateCredentials(connection(), false, null, {
      ...deps,
      reconcileDelays: [0, 0],
    })).resolves.toEqual({ connection: winner, refreshed: false });
    expect(deps.updateProviderConnectionImpl).not.toHaveBeenCalled();
  });

  it("reconciles an invalid_grant when a supported issuer alias changed concurrently", async () => {
    const original = connection({
      provider: "kiro",
      providerSpecificData: {
        authMethod: "external_idp",
        client_id: "client-original",
        token_endpoint: "https://login.microsoftonline.com/tenant/oauth2/v2.0/token",
        scopes: ["scope.original"],
      },
    });
    const winner = connection({
      provider: "kiro",
      providerSpecificData: {
        ...original.providerSpecificData,
        token_endpoint: "https://login.microsoftonline.com/new-tenant/oauth2/v2.0/token",
      },
    });
    const executor = {
      needsRefresh: vi.fn(() => true),
      refreshCredentials: vi.fn().mockResolvedValue({ error: "invalid_grant" }),
    };
    const deps = dependencies(executor);
    deps.getProviderConnectionByIdImpl.mockResolvedValue(winner);

    await expect(refreshAndUpdateCredentials(original, false, null, deps)).resolves.toEqual({
      connection: winner,
      refreshed: false,
    });
    expect(deps.updateProviderConnectionImpl).not.toHaveBeenCalled();
  });

  it("does not write an unrecognized refresh result", async () => {
    const executor = {
      needsRefresh: vi.fn(() => true),
      refreshCredentials: vi.fn().mockResolvedValue({ error: "temporary_provider_failure", detail: "opaque" }),
    };
    const deps = dependencies(executor);
    const original = connection();

    await expect(refreshAndUpdateCredentials(original, false, null, deps)).resolves.toEqual({
      connection: original,
      refreshed: false,
    });
    expect(deps.updateProviderConnectionImpl).not.toHaveBeenCalled();
  });

  it.each([
    ["object access token", { accessToken: { value: "new" } }],
    ["array refresh token", { accessToken: "access-new", refreshToken: ["refresh-new"] }],
    ["numeric Copilot token", { accessToken: "access-new", copilotToken: 123 }],
    ["object client ID", { accessToken: "access-new", providerSpecificData: { clientId: { value: "client" } } }],
    ["insecure token endpoint", { accessToken: "access-new", providerSpecificData: { tokenEndpoint: "http://login.example/token" } }],
    ["invalid expiry", { accessToken: "access-new", expiresIn: { seconds: 60 } }],
    ["boolean expiry", { accessToken: "access-new", expiresIn: true }],
    ["array expiry", { accessToken: "access-new", expiresIn: [3600] }],
    ["missing access token", { refreshToken: "refresh-rotated", expiresIn: 3600 }],
    ["huge absolute expiry", { accessToken: "access-new", expiresAt: 1e300 }],
    ["huge relative expiry", { accessToken: "access-new", expiresIn: 1e300 }],
    ["huge Copilot expiry", { accessToken: "access-new", copilotTokenExpiresAt: 1e300 }],
  ])("rejects a mixed refresh patch containing a malformed %s without a partial write", async (_label, refreshResult) => {
    const executor = {
      needsRefresh: vi.fn(() => true),
      refreshCredentials: vi.fn().mockResolvedValue(refreshResult),
    };
    const deps = dependencies(executor);

    await expect(refreshAndUpdateCredentials(connection(), false, null, deps)).rejects.toMatchObject({
      code: "PROVIDER_REFRESH_RESULT_MALFORMED",
    });
    expect(deps.updateProviderConnectionImpl).not.toHaveBeenCalled();
  });

  it("uses the current credential winner when compare-and-swap rejects a stale rotation", async () => {
    const executor = {
      needsRefresh: vi.fn(() => true),
      refreshCredentials: vi.fn().mockResolvedValue({ accessToken: "losing-access", refreshToken: "losing-refresh" }),
    };
    const deps = dependencies(executor);
    const winner = connection({ accessToken: "winner-access", refreshToken: "winner-refresh" });
    deps.updateProviderConnectionImpl.mockResolvedValue({ applied: false, connection: winner });

    await expect(refreshAndUpdateCredentials(connection(), false, null, deps)).resolves.toEqual({
      connection: winner,
      refreshed: false,
    });
  });

  it("reports deletion during the atomic write without mutating the input", async () => {
    const executor = {
      needsRefresh: vi.fn(() => true),
      refreshCredentials: vi.fn().mockResolvedValue({ accessToken: "new-token" }),
    };
    const deps = dependencies(executor);
    deps.updateProviderConnectionImpl.mockResolvedValue(null);
    const original = connection();
    const before = structuredClone(original);

    await expect(refreshAndUpdateCredentials(original, false, null, deps)).rejects.toMatchObject({
      code: "PROVIDER_CONNECTION_NOT_FOUND",
    });
    expect(original).toEqual(before);
  });

  it("propagates database rejection without mutating the input object", async () => {
    const executor = {
      needsRefresh: vi.fn(() => true),
      refreshCredentials: vi.fn().mockResolvedValue({ accessToken: "new-token" }),
    };
    const deps = dependencies(executor);
    deps.updateProviderConnectionImpl.mockRejectedValue(new Error("database unavailable"));
    const original = connection();
    const before = structuredClone(original);

    await expect(refreshAndUpdateCredentials(original, false, null, deps)).rejects.toThrow("database unavailable");
    expect(original).toEqual(before);
  });

  it("serializes concurrent refreshes for sibling providers in the same rotation group", async () => {
    // Codex and OpenAI share one Auth0 client_id: sibling refreshes must
    // never overlap or the whole refresh_token family is revoked.
    expect(rotationGroupFor("codex")).toBe("openai-auth0");
    expect(rotationGroupFor("openai")).toBe("openai-auth0");

    // Opt out of the inter-sibling settle gap so this test stays fast.
    process.env.CODEX_REFRESH_SPACING_MS = "0";
    try {
    let active = 0;
    let maxActive = 0;
    const executor = {
      needsRefresh: vi.fn(() => true),
      refreshCredentials: vi.fn(async () => {
        active += 1;
        maxActive = Math.max(maxActive, active);
        await new Promise((resolve) => setTimeout(resolve, 25));
        active -= 1;
        return { accessToken: `access-${crypto.randomUUID()}` };
      }),
    };

    await Promise.all([
      refreshAndUpdateCredentials(
        connection({ id: "conn-codex", provider: "codex" }),
        false,
        null,
        dependencies(executor),
      ),
      refreshAndUpdateCredentials(
        connection({ id: "conn-openai", provider: "openai" }),
        false,
        null,
        dependencies(executor),
      ),
    ]);

    expect(executor.refreshCredentials).toHaveBeenCalledTimes(2);
    expect(maxActive).toBe(1);
    } finally {
      delete process.env.CODEX_REFRESH_SPACING_MS;
    }
  });

  it("runs refreshes concurrently for providers in different rotation groups", async () => {
    expect(rotationGroupFor("codex")).not.toBe(rotationGroupFor("claude"));

    let releaseClaude;
    let markClaudeStarted;
    const claudeGate = new Promise((resolve) => { releaseClaude = resolve; });
    const claudeStarted = new Promise((resolve) => { markClaudeStarted = resolve; });
    const claudeExecutor = {
      needsRefresh: vi.fn(() => true),
      refreshCredentials: vi.fn(async () => {
        markClaudeStarted();
        await claudeGate;
        return { accessToken: "access-claude" };
      }),
    };
    const codexExecutor = {
      needsRefresh: vi.fn(() => true),
      refreshCredentials: vi.fn(async () => ({ accessToken: "access-codex" })),
    };

    const claudeRefresh = refreshAndUpdateCredentials(
      connection({ id: "conn-claude", provider: "claude" }),
      false,
      null,
      dependencies(claudeExecutor),
    );
    // Wait until the claude refresh is actually inside its executor.
    await claudeStarted;

    const codexRefresh = refreshAndUpdateCredentials(
      connection({ id: "conn-codex", provider: "codex" }),
      false,
      null,
      dependencies(codexExecutor),
    );

    // Codex completes without waiting for the blocked claude lane.
    await expect(codexRefresh).resolves.toMatchObject({ refreshed: true });
    releaseClaude();
    await expect(claudeRefresh).resolves.toMatchObject({ refreshed: true });
    expect(claudeExecutor.refreshCredentials).toHaveBeenCalledTimes(1);
    expect(codexExecutor.refreshCredentials).toHaveBeenCalledTimes(1);
  });

  it("does not charge rotation-lane queue time against the caller timeout", async () => {
    // Two Codex accounts share the openai-auth0 lane. The first holds it while
    // the second waits its turn. With the budget armed at call time, the queued
    // sibling times out having never reached the network — the observed
    // "Credential refresh failed: Provider credential refresh timed out".
    process.env.CODEX_REFRESH_SPACING_MS = "0";
    let releaseFirst;
    const firstExecutor = {
      needsRefresh: vi.fn(() => true),
      refreshCredentials: vi.fn(
        () => new Promise((resolve) => {
          releaseFirst = () => resolve({ accessToken: "access-first", expiresIn: 60 });
        }),
      ),
    };
    const secondExecutor = {
      needsRefresh: vi.fn(() => true),
      refreshCredentials: vi.fn().mockResolvedValue({ accessToken: "access-second", expiresIn: 60 }),
    };

    const first = refreshAndUpdateCredentials(
      connection({ id: "conn-codex-a", provider: "codex" }),
      false,
      null,
      dependencies(firstExecutor),
    );
    const second = refreshAndUpdateCredentials(
      connection({ id: "conn-codex-b", provider: "codex" }),
      false,
      null,
      { ...dependencies(secondExecutor), callerTimeoutMs: 40 },
    );

    // Hold the lane well past the queued sibling's 40ms budget.
    await new Promise((resolve) => setTimeout(resolve, 120));
    expect(secondExecutor.refreshCredentials).not.toHaveBeenCalled();

    releaseFirst();
    await expect(first).resolves.toMatchObject({ refreshed: true });
    // The queued sibling survives: its budget covers the refresh, not the wait.
    await expect(second).resolves.toMatchObject({ refreshed: true });
    expect(secondExecutor.refreshCredentials).toHaveBeenCalledTimes(1);
  });

  it("lets a same-connection joiner inherit the queued owner's lane clock", async () => {
    // A second quota subscriber for the SAME connection piggybacks on the
    // in-flight refresh via credentialRefreshInflight. If its budget armed at
    // call time it would expire while the owner is still queued behind a
    // sibling, so duplicate requests would time out even after the owner path
    // was fixed.
    process.env.CODEX_REFRESH_SPACING_MS = "0";
    let releaseBlocker;
    const blockerExecutor = {
      needsRefresh: vi.fn(() => true),
      refreshCredentials: vi.fn(
        () => new Promise((resolve) => {
          releaseBlocker = () => resolve({ accessToken: "access-blocker", expiresIn: 60 });
        }),
      ),
    };
    const ownerExecutor = {
      needsRefresh: vi.fn(() => true),
      refreshCredentials: vi.fn().mockResolvedValue({ accessToken: "access-owner", expiresIn: 60 }),
    };

    // Sibling connection takes the shared openai-auth0 lane and holds it.
    const blocker = refreshAndUpdateCredentials(
      connection({ id: "conn-codex-blocker", provider: "codex" }),
      false,
      null,
      dependencies(blockerExecutor),
    );
    await new Promise((resolve) => setTimeout(resolve, 10));

    // Owner queues behind the blocker; the joiner attaches to the very same
    // connection while the owner is still waiting its turn.
    const ownerConnection = connection({ id: "conn-codex-owner", provider: "codex" });
    const owner = refreshAndUpdateCredentials(ownerConnection, false, null, {
      ...dependencies(ownerExecutor),
      callerTimeoutMs: 40,
    });
    const joiner = refreshAndUpdateCredentials(ownerConnection, false, null, {
      ...dependencies(ownerExecutor),
      callerTimeoutMs: 40,
    });

    // Hold the lane far past both 40ms budgets.
    await new Promise((resolve) => setTimeout(resolve, 120));
    expect(ownerExecutor.refreshCredentials).not.toHaveBeenCalled();

    releaseBlocker();
    await expect(blocker).resolves.toMatchObject({ refreshed: true });
    await expect(owner).resolves.toMatchObject({ refreshed: true });
    await expect(joiner).resolves.toMatchObject({ refreshed: true });
    // The joiner shared the owner's refresh instead of issuing its own.
    expect(ownerExecutor.refreshCredentials).toHaveBeenCalledTimes(1);
  });

  it("still enforces the caller timeout once the lane is held", async () => {
    // Guard against over-correcting: a genuinely slow refresh must still fail.
    const executor = {
      needsRefresh: vi.fn(() => true),
      refreshCredentials: vi.fn(() => new Promise(() => {})),
    };

    await expect(
      refreshAndUpdateCredentials(connection({ id: "conn-slow", provider: "github" }), false, null, {
        ...dependencies(executor),
        callerTimeoutMs: 30,
      }),
    ).rejects.toMatchObject({ code: "PROVIDER_CREDENTIAL_REFRESH_TIMEOUT" });
  });
});

/**
 * Request-path profile seen through the shared credential-refresh service.
 *
 * src/shared/services/credentialRefreshPersistence.js owns the limits, the
 * secret and time predicates, the durable reauth marker and the guarded commit
 * primitive for BOTH refresh callers. Sharing must not flatten this caller's
 * profile: one malformed field still rejects a whole provider result before
 * request or proactive dispatch and before any write, and the only guard it
 * composes is the CAS fingerprint. The deliberate counterpart — the legacy
 * direct writer filtering malformed fields instead of rejecting — is pinned in
 * refresh-persist-guard-2313.test.js.
 */
describe("request-path profile through the shared credential-refresh service", () => {
  afterEach(() => {
    delete process.env.CODEX_REFRESH_SPACING_MS;
  });

  it("commits through the shared guarded writer with the CAS fingerprint as its only guard", async () => {
    const executor = {
      needsRefresh: vi.fn(() => true),
      refreshCredentials: vi.fn().mockResolvedValue({ accessToken: "access-new", refreshToken: "refresh-new" }),
    };
    const deps = dependencies(executor);
    const original = connection();

    await refreshAndUpdateCredentials(original, false, null, deps);

    const [id, updates, options] = deps.updateProviderConnectionImpl.mock.calls[0];
    expect(id).toBe("conn-1");
    // The request path passes the fingerprint alone: the repository already
    // treats expectedRefreshContext as implying refreshRotation, so the shared
    // guard must add neither a rotation flag nor a presented-token comparison.
    expect(options).toEqual({
      expectedRefreshContext: providerRefreshContext(original),
      returnCommitResult: true,
    });
    expect(buildRefreshCommitGuard(updates, { expectedRefreshContext: providerRefreshContext(original) }))
      .toEqual({ expectedRefreshContext: providerRefreshContext(original) });
  });

  it("rejects a whole result for one malformed field and writes no valid field beside it", async () => {
    const executor = {
      needsRefresh: vi.fn(() => true),
      refreshCredentials: vi.fn().mockResolvedValue({
        accessToken: "access-new",
        refreshToken: "refresh-new",
        // A rotated secret next to an unusable lifetime. This profile rejects
        // the whole result rather than filtering the bad field out, so no
        // partially rotated row is ever written.
        expiresIn: "soon",
      }),
    };
    const deps = dependencies(executor);

    await expect(refreshAndUpdateCredentials(connection(), false, null, deps)).rejects.toMatchObject({
      code: "PROVIDER_REFRESH_RESULT_MALFORMED",
    });
    expect(deps.updateProviderConnectionImpl).not.toHaveBeenCalled();
  });

  it("commits and returns the exact secret it validated when the result exposes accessors", async () => {
    // Each secret getter hands out a safe value on its first read and a
    // header-injecting value afterwards. Validation and the committed value
    // must come from one read, so the CRLF payload can never be stored or
    // returned.
    const reads = { accessToken: 0, refreshToken: 0 };
    const shifting = (field, safe) => ({
      enumerable: true,
      get() {
        reads[field] += 1;
        return reads[field] === 1 ? safe : `${safe}\r\nX-Injected: 1`;
      },
    });
    const result = Object.defineProperties({}, {
      accessToken: shifting("accessToken", "access-validated"),
      refreshToken: shifting("refreshToken", "refresh-validated"),
    });
    const executor = {
      needsRefresh: vi.fn(() => true),
      refreshCredentials: vi.fn().mockResolvedValue(result),
    };
    const deps = dependencies(executor);
    deps.updateProviderConnectionImpl.mockImplementation(async (_id, updates) => ({
      applied: true,
      connection: connection(updates),
    }));

    const outcome = await refreshAndUpdateCredentials(connection(), false, null, deps);

    expect(reads).toEqual({ accessToken: 1, refreshToken: 1 });
    const [, updates] = deps.updateProviderConnectionImpl.mock.calls[0];
    expect(updates).toMatchObject({ accessToken: "access-validated", refreshToken: "refresh-validated" });
    expect(outcome.refreshed).toBe(true);
    expect(outcome.connection).toMatchObject({ accessToken: "access-validated", refreshToken: "refresh-validated" });
    expect(JSON.stringify([updates, outcome])).not.toMatch(/[\r\n]|X-Injected/);
  });

  it("reports a refused shared commit as the stored winner, not as a refresh", async () => {
    const executor = {
      needsRefresh: vi.fn(() => true),
      refreshCredentials: vi.fn().mockResolvedValue({ accessToken: "losing-access", refreshToken: "losing-refresh" }),
    };
    const deps = dependencies(executor);
    const winner = connection({ accessToken: "winner-access", refreshToken: "winner-refresh" });
    deps.updateProviderConnectionImpl.mockResolvedValue({ applied: false, connection: winner });

    await expect(refreshAndUpdateCredentials(connection(), false, null, deps)).resolves.toEqual({
      connection: winner,
      refreshed: false,
    });
    // The shared writer asked for a commit result, so a refused compare-and-swap
    // stays distinguishable from a write that landed.
    expect(deps.updateProviderConnectionImpl.mock.calls[0][2]).toMatchObject({ returnCommitResult: true });
  });

  it("pins the reauth marker through the shared durable writer and stays best-effort", async () => {
    const executor = {
      needsRefresh: vi.fn(() => true),
      refreshCredentials: vi.fn().mockResolvedValue({ error: "invalid_grant" }),
    };
    const deps = dependencies(executor);
    deps.updateProviderConnectionImpl.mockRejectedValue(new Error("database unavailable"));

    // A failed pin must never mask the reauth signal.
    await expect(refreshAndUpdateCredentials(connection(), false, null, deps)).rejects.toMatchObject({
      code: "PROVIDER_REAUTH_REQUIRED",
    });
    expect(deps.updateProviderConnectionImpl).toHaveBeenCalledTimes(1);
    const [id, patch, options] = deps.updateProviderConnectionImpl.mock.calls[0];
    expect(id).toBe("conn-1");
    expect(patch).toEqual({
      testStatus: "reauth_required",
      lastError: "OAuth session expired. Reconnect this account.",
      errorCode: "REAUTH",
      lastErrorAt: new Date(NOW).toISOString(),
    });
    expect(options).toEqual({ expectedRefreshContext: providerRefreshContext(connection()) });
  });
});
