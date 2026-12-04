/**
 * durindoor#2313: request-path (refreshAndUpdateCredentials) and proactive
 * (checkAndRefreshToken) refreshes of one stored connection share one flight
 * owner (open-sse/services/refreshCoordinator.js).
 *
 * A caller arriving while the other entrypoint owns the connection must not
 * present the same refresh token a second time. It waits for the owner's
 * durable publication, reloads the row and uses the published winner. Raw
 * provider results are never shared across entrypoints, so each keeps its own
 * validation profile, guarded publication and result shape.
 *
 * Every provider call is mocked; the store is a private SQLite DATA_DIR.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ refreshProviderCredentials: vi.fn() }));

vi.mock("../../open-sse/services/oauthCredentialManager.js", async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, refreshProviderCredentials: mocks.refreshProviderCredentials };
});

const originalDataDir = process.env.DATA_DIR;
let dataDir;
let repo;
let request;
let proactive;
let coordinator;
let serializer;

beforeAll(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "refresh-coordinator-2313-"));
  process.env.DATA_DIR = dataDir;
  vi.resetModules();
  repo = await import("../../src/lib/db/repos/connectionsRepo.js");
  request = await import("../../src/shared/services/providerCredentials.js");
  proactive = await import("../../src/sse/services/tokenRefresh.js");
  coordinator = await import("../../open-sse/services/refreshCoordinator.js");
  serializer = await import("../../open-sse/services/refreshSerializer.js");
});

afterAll(() => {
  delete process.env.CODEX_REFRESH_SPACING_MS;
  if (originalDataDir === undefined) delete process.env.DATA_DIR;
  else process.env.DATA_DIR = originalDataDir;
  fs.rmSync(dataDir, { recursive: true, force: true });
});

beforeEach(() => {
  mocks.refreshProviderCredentials.mockReset();
  process.env.CODEX_REFRESH_SPACING_MS = "0";
});

const quietLog = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
const tick = (ms = 15) => new Promise((resolve) => setTimeout(resolve, ms));

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

let sequence = 0;
async function createConnection(provider = "claude") {
  sequence += 1;
  return repo.createProviderConnection({
    provider,
    authType: "oauth",
    email: `coord${sequence}@example.com`,
    accessToken: `A0-${sequence}`,
    refreshToken: `R0-${sequence}`,
    expiresAt: new Date(Date.now() + 60_000).toISOString()
  });
}

function requestExecutor(...results) {
  const refreshCredentials = vi.fn();
  for (const result of results) refreshCredentials.mockImplementationOnce(isFunction(result) ? result : async () => result);
  return { needsRefresh: vi.fn(() => true), refreshCredentials };
}

function isFunction(value) {
  return typeof value === "function";
}

function requestRefresh(connection, executor, proxyOptions = null, options = {}) {
  return request.refreshAndUpdateCredentials(connection, true, proxyOptions, {
    getExecutorImpl: () => executor,
    log: quietLog,
    reconcileDelays: [0],
    ...options
  });
}

function proactiveRefresh(connection) {
  return proactive.checkAndRefreshToken(connection.provider, { ...connection }, null, { force: true });
}

describe("refresh coordinator identity", () => {
  it("keys by connection, credential epoch and effective proxy route without raw secrets", () => {
    const context = { accessToken: "secret-access", refreshToken: "secret-refresh" };
    const base = { provider: "claude", connectionId: "conn-distinct-id", refreshContext: context, proxyOptions: { connectionProxyUrl: "http://user:pw@proxy.invalid" } };
    const identity = coordinator.refreshFlightIdentity(base);
    const serialized = JSON.stringify(identity);
    for (const raw of ["secret-access", "secret-refresh", "proxy.invalid", "user:pw", "conn-distinct-id"]) expect(serialized).not.toContain(raw);

    const newerEpoch = coordinator.refreshFlightIdentity({ ...base, refreshContext: { ...context, refreshToken: "secret-refresh-2" } });
    const otherProxy = coordinator.refreshFlightIdentity({ ...base, proxyOptions: { connectionProxyUrl: "http://other.invalid" } });
    const otherConnection = coordinator.refreshFlightIdentity({ ...base, connectionId: "conn-other-id" });
    expect(newerEpoch.connectionKey).toBe(identity.connectionKey);
    expect(otherProxy.connectionKey).toBe(identity.connectionKey);
    expect(newerEpoch.key).not.toBe(identity.key);
    expect(otherProxy.key).not.toBe(identity.key);
    expect(otherConnection.connectionKey).not.toBe(identity.connectionKey);
    expect(coordinator.refreshFlightIdentity({ ...base, connectionId: null })).toBeNull();
  });

  it("joins only an exact same-kind sharing flight and keeps no settled result", async () => {
    const identity = coordinator.refreshFlightIdentity({ provider: "claude", connectionId: "unit-join", refreshContext: { r: 1 }, proxyOptions: null });
    const gate = deferred();
    const start = vi.fn(async () => gate.promise);
    const owner = await coordinator.claimRefreshFlight(identity, { kind: "request", shareResults: true, start, reevaluate: vi.fn() });
    expect(owner.joined).toBe(false);
    expect(coordinator.findJoinableRefreshFlight(identity, "request")).toBe(owner.flight);
    expect(coordinator.findJoinableRefreshFlight(identity, "proactive")).toBeNull();
    const joiner = await coordinator.claimRefreshFlight(identity, { kind: "request", shareResults: true, start, reevaluate: vi.fn() });
    expect(joiner).toMatchObject({ joined: true, flight: owner.flight });

    const reevaluate = vi.fn(async () => "reloaded");
    const otherKind = coordinator.claimRefreshFlight(identity, { kind: "proactive", start, reevaluate });
    await tick();
    expect(reevaluate).not.toHaveBeenCalled();
    gate.resolve("owner-result");
    await expect(otherKind).resolves.toEqual({ value: "reloaded" });
    expect(start).toHaveBeenCalledTimes(1);

    // No settled replay: the next claim starts a fresh flight.
    const next = await coordinator.claimRefreshFlight(identity, { kind: "request", shareResults: true, start: async () => "fresh", reevaluate: vi.fn() });
    expect(next.joined).toBe(false);
    await expect(next.flight.operation).resolves.toBe("fresh");
  });
});

describe("cross-entrypoint arrival orders", () => {
  it("request first: the proactive caller waits for publication and adopts the winner without a second rotation", async () => {
    const connection = await createConnection();
    const network = deferred();
    const executor = requestExecutor(() => network.promise);
    const owner = requestRefresh(connection, executor);
    await vi.waitFor(() => expect(executor.refreshCredentials).toHaveBeenCalledTimes(1));

    let proactiveSettled = false;
    const waiter = proactiveRefresh(connection).finally(() => { proactiveSettled = true; });
    await tick();
    expect(proactiveSettled).toBe(false);
    network.resolve({ accessToken: "A1", refreshToken: "R1", expiresIn: 3600 });

    await expect(owner).resolves.toMatchObject({ refreshed: true, connection: { accessToken: "A1", refreshToken: "R1" } });
    await expect(waiter).resolves.toMatchObject({ accessToken: "A1", refreshToken: "R1" });
    expect(mocks.refreshProviderCredentials).not.toHaveBeenCalled();
    expect(await repo.getProviderConnectionById(connection.id)).toMatchObject({ accessToken: "A1", refreshToken: "R1" });
  });

  for (const replacement of ["deleted", "provider", "issuer", "route"]) {
    it(`re-evaluates a ${replacement} replacement before a waiting proactive caller can dispatch`, async () => {
      const connection = await createConnection();
      const gate = deferred();
      // Hold publication without a provider call, so all dispatches below are
      // attributable to the waiting caller rather than the existing owner.
      const owner = await coordinator.claimRefreshFlight(coordinator.refreshFlightIdentity({
        provider: connection.provider, connectionId: connection.id,
        refreshContext: {}, proxyOptions: null
      }), { kind: "request", start: () => gate.promise, reevaluate: vi.fn() });
      mocks.refreshProviderCredentials.mockResolvedValue({ accessToken: "A-current", refreshToken: "R-current", expiresIn: 3600 });
      const waiter = proactiveRefresh({ ...connection, _connection: connection });
      // Attach the rejection assertion before releasing the publication gate.
      const outcome = waiter.then(value => ({ value }), error => ({ error }));
      expect(mocks.refreshProviderCredentials).not.toHaveBeenCalled();
      if (replacement === "deleted") await repo.deleteProviderConnection(connection.id);
      else if (replacement === "provider") {
        // The normal update API rejects provider rebinding. Model an external
        // row replacement directly in this test's disposable database.
        const { getAdapter } = await import("../../src/lib/db/driver.js");
        (await getAdapter()).run("UPDATE providerConnections SET provider = ? WHERE id = ?", ["qwen", connection.id]);
      } else await repo.updateProviderConnection(connection.id, { providerSpecificData: replacement === "issuer" ?
          { tokenEndpoint: "https://replacement.invalid/token", clientId: "replacement-client" } :
          { connectionProxyEnabled: true, connectionProxyUrl: "http://saved-route.invalid" } });
      const current = await repo.getProviderConnectionById(connection.id);
      gate.resolve();
      await owner.flight.operation;
      const result = await outcome;
      if (replacement === "deleted" || replacement === "provider") {
        expect(result.error).toMatchObject({ code: "PROVIDER_CONNECTION_NOT_FOUND" });
        expect(mocks.refreshProviderCredentials).not.toHaveBeenCalled();
        expect(await repo.getProviderConnectionById(connection.id)).toEqual(current);
      } else if (replacement === "issuer") {
        expect(result.error).toBeUndefined();
        expect(result.value).toMatchObject({ accessToken: connection.accessToken,
          refreshToken: connection.refreshToken, providerSpecificData: current.providerSpecificData,
          _connection: current });
        expect(mocks.refreshProviderCredentials).not.toHaveBeenCalled();
        expect(await repo.getProviderConnectionById(connection.id)).toEqual(current);
      } else {
        expect(result.error).toBeUndefined();
        expect(mocks.refreshProviderCredentials).toHaveBeenCalledTimes(1);
        const [provider, sending, , route] = mocks.refreshProviderCredentials.mock.calls[0];
        expect(provider).toBe(connection.provider);
        expect(sending._connection).toEqual(current);
        expect(sending.providerSpecificData).toEqual(current.providerSpecificData);
        expect(route).toMatchObject({ connectionProxyEnabled: true, connectionProxyUrl: "http://saved-route.invalid" });
        expect(result.value).toMatchObject({ accessToken: "A-current", refreshToken: "R-current" });
        expect(await repo.getProviderConnectionById(connection.id)).toMatchObject({
          accessToken: "A-current", refreshToken: "R-current", providerSpecificData: current.providerSpecificData
        });
      }
      expect(coordinator.__getRefreshFlightCountForTesting()).toBe(0);
    });
  }

  it("proactive first: the request caller waits for publication and returns the stored winner", async () => {
    const connection = await createConnection();
    const network = deferred();
    mocks.refreshProviderCredentials.mockImplementationOnce(() => network.promise);
    const owner = proactiveRefresh(connection);
    await vi.waitFor(() => expect(mocks.refreshProviderCredentials).toHaveBeenCalledTimes(1));

    const executor = requestExecutor({ accessToken: "never", refreshToken: "never" });
    const waiter = requestRefresh(connection, executor);
    await tick();
    network.resolve({ accessToken: "A1", refreshToken: "R1", expiresIn: 3600 });

    await expect(owner).resolves.toMatchObject({ accessToken: "A1", refreshToken: "R1" });
    await expect(waiter).resolves.toMatchObject({ refreshed: false, connection: { accessToken: "A1", refreshToken: "R1" } });
    expect(executor.refreshCredentials).not.toHaveBeenCalled();
  });

  it("waits for delayed durable publication, not just the provider response", async () => {
    const connection = await createConnection();
    const writeGate = deferred();
    const localDb = await import("../../src/lib/localDb.js");
    const updateProviderConnectionImpl = vi.fn(async (...args) => {
      await writeGate.promise;
      return localDb.updateProviderConnection(...args);
    });
    const executor = requestExecutor({ accessToken: "A1", refreshToken: "R1", expiresIn: 3600 });
    const owner = requestRefresh(connection, executor, null, { updateProviderConnectionImpl });
    await vi.waitFor(() => expect(updateProviderConnectionImpl).toHaveBeenCalledTimes(1));

    let proactiveSettled = false;
    const waiter = proactiveRefresh(connection).finally(() => { proactiveSettled = true; });
    await tick(30);
    // The provider already answered; the write is still pending.
    expect(proactiveSettled).toBe(false);
    expect(mocks.refreshProviderCredentials).not.toHaveBeenCalled();
    writeGate.resolve();

    await expect(owner).resolves.toMatchObject({ refreshed: true });
    await expect(waiter).resolves.toMatchObject({ accessToken: "A1", refreshToken: "R1" });
    expect(mocks.refreshProviderCredentials).not.toHaveBeenCalled();
  });

  /**
   * Composition of #2876 (shared guarded persistence) and #2313 (shared flight).
   * The request owner reads each refresh secret exactly once before its guarded
   * commit, and the waiting proactive caller adopts only what that commit
   * durably published: same secret, bound to the reloaded row, and with no
   * second provider rotation. A double read would split the validated value
   * from the stored one, and the waiter would adopt the unvalidated secret.
   */
  it("adopts the single-read secret the request owner durably published, bound to the reloaded row", async () => {
    const connection = await createConnection();
    const network = deferred();
    const executor = requestExecutor(() => network.promise);
    const owner = requestRefresh(connection, executor);
    await vi.waitFor(() => expect(executor.refreshCredentials).toHaveBeenCalledTimes(1));

    const waiter = proactiveRefresh({ ...connection, _connection: connection });
    await tick();
    expect(mocks.refreshProviderCredentials).not.toHaveBeenCalled();

    let refreshTokenReads = 0;
    const result = { accessToken: "A-once", expiresIn: 3600 };
    Object.defineProperty(result, "refreshToken", {
      enumerable: true,
      get: () => (++refreshTokenReads === 1 ? "R-once" : "R-unvalidated\u0000")
    });
    network.resolve(result);

    await expect(owner).resolves.toMatchObject({ refreshed: true, connection: { accessToken: "A-once", refreshToken: "R-once" } });
    const adopted = await waiter;
    const stored = await repo.getProviderConnectionById(connection.id);
    expect(refreshTokenReads).toBe(1);
    expect(stored).toMatchObject({ provider: connection.provider, accessToken: "A-once", refreshToken: "R-once" });
    expect(adopted).toMatchObject({ connectionId: connection.id, accessToken: "A-once", refreshToken: "R-once" });
    expect(adopted._connection).toEqual(stored);
    expect(mocks.refreshProviderCredentials).not.toHaveBeenCalled();
    expect(coordinator.__getRefreshFlightCountForTesting()).toBe(0);
  });

  it("never hands a request-rejected raw result to the proactive profile", async () => {
    const connection = await createConnection();
    const network = deferred();
    const executor = requestExecutor(() => network.promise);
    const owner = requestRefresh(connection, executor);
    await vi.waitFor(() => expect(executor.refreshCredentials).toHaveBeenCalledTimes(1));
    mocks.refreshProviderCredentials.mockImplementationOnce(async () => ({ accessToken: "A2", refreshToken: "R2", expiresIn: 3600 }));
    const waiter = proactiveRefresh(connection);
    await tick();

    // Whole-result request profile rejects this result and writes nothing.
    network.resolve({ accessToken: "A-bad", refreshToken: "R-bad", expiresIn: -5 });
    await expect(owner).rejects.toMatchObject({ code: "PROVIDER_REFRESH_RESULT_MALFORMED" });

    // The proactive caller re-evaluates the unchanged row and refreshes under its own profile.
    await expect(waiter).resolves.toMatchObject({ accessToken: "A2", refreshToken: "R2" });
    expect(mocks.refreshProviderCredentials).toHaveBeenCalledTimes(1);
    expect(await repo.getProviderConnectionById(connection.id)).toMatchObject({ accessToken: "A2", refreshToken: "R2" });
  });

  it("returns the CAS winner to both entrypoints when an external write lands mid-flight", async () => {
    const connection = await createConnection();
    const gate = deferred();
    mocks.refreshProviderCredentials.mockImplementationOnce(async () => {
      await gate.promise;
      await repo.updateProviderConnection(connection.id, { accessToken: "A-win", refreshToken: "R-win" });
      return { accessToken: "A-late", refreshToken: "R-late", expiresIn: 3600 };
    });
    const owner = proactiveRefresh(connection);
    await vi.waitFor(() => expect(mocks.refreshProviderCredentials).toHaveBeenCalledTimes(1));
    const executor = requestExecutor({ accessToken: "never" });
    const waiter = requestRefresh(connection, executor);
    gate.resolve();

    await expect(owner).resolves.toMatchObject({ accessToken: "A-win", refreshToken: "R-win" });
    await expect(waiter).resolves.toMatchObject({ refreshed: false, connection: { accessToken: "A-win", refreshToken: "R-win" } });
    expect(executor.refreshCredentials).not.toHaveBeenCalled();
    expect(await repo.getProviderConnectionById(connection.id)).toMatchObject({ accessToken: "A-win", refreshToken: "R-win" });
  });
});

describe("flight isolation", () => {
  it("does not join a flight for an older credential epoch of the same connection", async () => {
    const connection = await createConnection();
    const network = deferred();
    const executor = requestExecutor(() => network.promise, { accessToken: "A10", refreshToken: "R10", expiresIn: 3600 });
    const stale = requestRefresh(connection, executor);
    await vi.waitFor(() => expect(executor.refreshCredentials).toHaveBeenCalledTimes(1));

    await repo.updateProviderConnection(connection.id, { accessToken: "A9", refreshToken: "R9" });
    const newer = await repo.getProviderConnectionById(connection.id);
    const current = requestRefresh(newer, executor);
    await tick();
    expect(executor.refreshCredentials).toHaveBeenCalledTimes(1);
    network.resolve({ accessToken: "A1", refreshToken: "R1", expiresIn: 3600 });

    // The stale flight loses its CAS and reports the stored winner.
    await expect(stale).resolves.toMatchObject({ refreshed: false, connection: { refreshToken: "R9" } });
    // The newer caller refreshed its own epoch instead of inheriting the stale result.
    await expect(current).resolves.toMatchObject({ refreshed: true, connection: { accessToken: "A10", refreshToken: "R10" } });
    expect(executor.refreshCredentials).toHaveBeenCalledTimes(2);
    expect(executor.refreshCredentials.mock.calls[1][0]).toMatchObject({ refreshToken: "R9" });
  });

  it("shares a result only with the same proxy route; another route waits and reloads", async () => {
    const connection = await createConnection();
    const network = deferred();
    const executor = requestExecutor(() => network.promise);
    const routeA = { connectionProxyEnabled: true, connectionProxyUrl: "http://route-a.invalid" };
    const routeB = { connectionProxyEnabled: true, connectionProxyUrl: "http://route-b.invalid" };
    const owner = requestRefresh(connection, executor, routeA);
    const joiner = requestRefresh(connection, executor, { ...routeA });
    const otherRoute = requestRefresh(connection, executor, routeB);
    await vi.waitFor(() => expect(executor.refreshCredentials).toHaveBeenCalledTimes(1));
    expect(executor.refreshCredentials.mock.calls[0][2]).toBe(routeA);
    network.resolve({ accessToken: "A1", refreshToken: "R1", expiresIn: 3600 });

    const [ownerResult, joinerResult, otherResult] = await Promise.all([owner, joiner, otherRoute]);
    expect(ownerResult).toMatchObject({ refreshed: true, connection: { accessToken: "A1" } });
    expect(joinerResult).toBe(ownerResult);
    expect(otherResult).not.toBe(ownerResult);
    expect(otherResult).toMatchObject({ refreshed: false, connection: { accessToken: "A1", refreshToken: "R1" } });
    expect(executor.refreshCredentials).toHaveBeenCalledTimes(1);
  });

  it("keeps different connections independent and bound to their own results", async () => {
    const first = await createConnection("github");
    const second = await createConnection("github");
    const firstNetwork = deferred();
    const secondNetwork = deferred();
    const firstExecutor = requestExecutor(() => firstNetwork.promise);
    const secondExecutor = requestExecutor(() => secondNetwork.promise);
    const firstResult = requestRefresh(first, firstExecutor);
    const secondResult = requestRefresh(second, secondExecutor);
    // Neither waits on the other.
    await vi.waitFor(() => {
      expect(firstExecutor.refreshCredentials).toHaveBeenCalledTimes(1);
      expect(secondExecutor.refreshCredentials).toHaveBeenCalledTimes(1);
    });
    secondNetwork.resolve({ accessToken: "A-second", refreshToken: "R-second", expiresIn: 3600 });
    firstNetwork.resolve({ accessToken: "A-first", refreshToken: "R-first", expiresIn: 3600 });
    await expect(firstResult).resolves.toMatchObject({ refreshed: true, connection: { id: first.id, accessToken: "A-first" } });
    await expect(secondResult).resolves.toMatchObject({ refreshed: true, connection: { id: second.id, accessToken: "A-second" } });
  });
});

describe("caller abort, lane deadline and settle cleanup", () => {
  it("detaches pre- and mid-wait aborted request callers while the owner still publishes", async () => {
    const connection = await createConnection();
    const network = deferred();
    mocks.refreshProviderCredentials.mockImplementationOnce(() => network.promise);
    const owner = proactiveRefresh(connection);
    await vi.waitFor(() => expect(mocks.refreshProviderCredentials).toHaveBeenCalledTimes(1));
    const executor = requestExecutor({ accessToken: "never" });

    await expect(requestRefresh(connection, executor, null, { signal: AbortSignal.abort() })).rejects.toMatchObject({ name: "AbortError" });
    const controller = new AbortController();
    const waiting = requestRefresh(connection, executor, null, { signal: controller.signal });
    await tick();
    controller.abort();
    await expect(waiting).rejects.toMatchObject({ name: "AbortError" });

    network.resolve({ accessToken: "A1", refreshToken: "R1", expiresIn: 3600 });
    await expect(owner).resolves.toMatchObject({ accessToken: "A1" });
    expect(await repo.getProviderConnectionById(connection.id)).toMatchObject({ accessToken: "A1", refreshToken: "R1" });
    expect(executor.refreshCredentials).not.toHaveBeenCalled();
  });

  it("removes every abort listener it adds while waiting on another flight", async () => {
    const connection = await createConnection();
    const network = deferred();
    mocks.refreshProviderCredentials.mockImplementationOnce(() => network.promise);
    const owner = proactiveRefresh(connection);
    await vi.waitFor(() => expect(mocks.refreshProviderCredentials).toHaveBeenCalledTimes(1));
    const signal = { aborted: false, addEventListener: vi.fn(), removeEventListener: vi.fn() };
    const waiting = requestRefresh(connection, requestExecutor(), null, { signal });
    await tick();
    network.resolve({ accessToken: "A1", refreshToken: "R1", expiresIn: 3600 });
    await owner;
    await expect(waiting).resolves.toMatchObject({ refreshed: false });
    expect(signal.addEventListener.mock.calls.length).toBeGreaterThan(0);
    expect(signal.removeEventListener.mock.calls.map((call) => call[1])).toEqual(signal.addEventListener.mock.calls.map((call) => call[1]));
  });

  it("starts a waiting request's deadline when the owner acquires the rotation lane", async () => {
    // A sibling Claude connection holds the shared anthropic-oauth lane.
    const sibling = await createConnection();
    const siblingNetwork = deferred();
    const siblingExecutor = requestExecutor(() => siblingNetwork.promise);
    const siblingRefresh = requestRefresh(sibling, siblingExecutor);
    await vi.waitFor(() => expect(siblingExecutor.refreshCredentials).toHaveBeenCalledTimes(1));

    // The proactive owner queues behind it in the physical lane.
    const connection = await createConnection();
    mocks.refreshProviderCredentials.mockImplementationOnce((provider) =>
      serializer.serializeRefresh(provider, async () => ({ accessToken: "A1", refreshToken: "R1", expiresIn: 3600 })));
    const owner = proactiveRefresh(connection);
    await vi.waitFor(() => expect(mocks.refreshProviderCredentials).toHaveBeenCalledTimes(1));
    const waiter = requestRefresh(connection, requestExecutor(), null, { callerTimeoutMs: 40 });

    await tick(120);
    siblingNetwork.resolve({ accessToken: "A-sibling", refreshToken: "R-sibling", expiresIn: 3600 });
    await expect(siblingRefresh).resolves.toMatchObject({ refreshed: true });
    await expect(owner).resolves.toMatchObject({ accessToken: "A1" });
    await expect(waiter).resolves.toMatchObject({ refreshed: false, connection: { accessToken: "A1" } });
  });

  it("still times out a waiting request once the owner holds the lane", async () => {
    const connection = await createConnection();
    const hang = deferred();
    mocks.refreshProviderCredentials.mockImplementationOnce((provider) => serializer.serializeRefresh(provider, () => hang.promise));
    const owner = proactiveRefresh(connection);
    await vi.waitFor(() => expect(mocks.refreshProviderCredentials).toHaveBeenCalledTimes(1));
    const executor = requestExecutor();

    await expect(requestRefresh(connection, executor, null, { callerTimeoutMs: 30 })).rejects.toMatchObject({
      code: "PROVIDER_CREDENTIAL_REFRESH_TIMEOUT"
    });
    expect(executor.refreshCredentials).not.toHaveBeenCalled();
    hang.resolve({ accessToken: "A1", refreshToken: "R1", expiresIn: 3600 });
    await expect(owner).resolves.toMatchObject({ accessToken: "A1" });
  });

  it("releases a failed flight so the next caller retries, and drains publication on shutdown", async () => {
    const connection = await createConnection();
    mocks.refreshProviderCredentials.mockImplementationOnce(async () => ({ error: "invalid_grant" }));
    await expect(proactiveRefresh(connection)).rejects.toMatchObject({ code: "PROVIDER_REAUTH_REQUIRED" });
    expect(coordinator.__getRefreshFlightCountForTesting()).toBe(0);

    const network = deferred();
    mocks.refreshProviderCredentials.mockImplementationOnce(() => network.promise);
    const retry = proactiveRefresh(connection);
    await vi.waitFor(() => expect(mocks.refreshProviderCredentials).toHaveBeenCalledTimes(2));
    expect(coordinator.__getRefreshFlightCountForTesting()).toBe(1);
    await expect(serializer.drainRefreshPersistence({ timeoutMs: 20 })).resolves.toMatchObject({ drained: false });

    network.resolve({ accessToken: "A1", refreshToken: "R1", expiresIn: 3600 });
    await expect(serializer.drainRefreshPersistence({ timeoutMs: 1000 })).resolves.toEqual({ drained: true, pending: 0 });
    // Drained means the durable write already landed.
    expect(await repo.getProviderConnectionById(connection.id)).toMatchObject({ accessToken: "A1", refreshToken: "R1" });
    await expect(retry).resolves.toMatchObject({ accessToken: "A1" });
    expect(coordinator.__getRefreshFlightCountForTesting()).toBe(0);

    const executor = requestExecutor(async () => { throw new Error("network down"); }, { accessToken: "A2", refreshToken: "R2", expiresIn: 3600 });
    const fresh = await repo.getProviderConnectionById(connection.id);
    await expect(requestRefresh(fresh, executor)).rejects.toThrow("network down");
    await expect(requestRefresh(fresh, executor)).resolves.toMatchObject({ refreshed: true, connection: { accessToken: "A2" } });
    expect(executor.refreshCredentials).toHaveBeenCalledTimes(2);
  });
});
