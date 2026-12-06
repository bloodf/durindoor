/**
 * durindoor#2313: one connection's refresh is de-duplicated by one layer with
 * one documented lock order (see the "Refresh lock order" block in
 * open-sse/services/tokenRefresh/dedup.js).
 *
 * The request path claims a refresh flight in open-sse/services/refreshCoordinator.js
 * and publishes that ownership to everything nested inside it. The credential
 * lock (oauthCredentialManager.withCredentialRefreshLock) and the token dedup
 * (tokenRefresh/dedup.js) must therefore delegate instead of de-duplicating the
 * same refresh a second time under a different key, while standalone callers
 * with no flight keep their own dedup.
 *
 * The executor below composes the real lower layers around a counting upstream,
 * so a second layer would show up as a second upstream call or as a populated
 * lock/dedup snapshot. Every provider call is mocked; the store is a private
 * SQLite DATA_DIR.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const originalDataDir = process.env.DATA_DIR;
let dataDir;
let repo;
let request;
let manager;
let dedup;
let coordinator;
let serializer;

beforeAll(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "refresh-lock-layers-2313-"));
  process.env.DATA_DIR = dataDir;
  vi.resetModules();
  repo = await import("../../src/lib/db/repos/connectionsRepo.js");
  request = await import("../../src/shared/services/providerCredentials.js");
  manager = await import("../../open-sse/services/oauthCredentialManager.js");
  dedup = await import("../../open-sse/services/tokenRefresh/dedup.js");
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
  // No settle gap between sibling refreshes in the same rotation group.
  process.env.CODEX_REFRESH_SPACING_MS = "0";
  manager.__clearCredentialRefreshLocksForTesting();
  dedup.__clearRefreshDedupCacheForTesting();
});

afterEach(() => {
  manager.__clearCredentialRefreshLocksForTesting();
  dedup.__clearRefreshDedupCacheForTesting();
});

const quietLog = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
const tick = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));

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
    email: `layers${sequence}@example.com`,
    accessToken: `A0-${sequence}`,
    refreshToken: `R0-${sequence}`,
    expiresAt: new Date(Date.now() + 60_000).toISOString()
  });
}

/**
 * Executor that refreshes through the real layers below the flight: the
 * credential lock, then the token dedup, then one counting upstream exchange.
 * Executors name their own provider when they enter the lower layers, and
 * `dedupRefresh` invokes its operation with no arguments.
 */
function layeredExecutor(upstream, provider = "claude") {
  return {
    needsRefresh: () => true,
    refreshCredentials: (credentials, log, proxyOptions) => manager.withCredentialRefreshLock(
      provider,
      credentials,
      () => dedup.dedupRefresh(provider, credentials.refreshToken, () => upstream(credentials), log, proxyOptions),
      proxyOptions
    )
  };
}

function requestRefresh(connection, executor, proxyOptions = null, options = {}) {
  return request.refreshAndUpdateCredentials(connection, true, proxyOptions, {
    getExecutorImpl: () => executor,
    log: quietLog,
    reconcileDelays: [0],
    ...options
  });
}

/** Reject if `operation` has not settled within the budget: a deadlock must fail, not hang. */
async function within(operation, budgetMs = 5000) {
  let timer = null;
  const expired = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error("refresh deadlocked")), budgetMs);
  });
  try {
    return await Promise.race([operation, expired]);
  } finally {
    clearTimeout(timer);
  }
}

describe("one dedup owner per connection", () => {
  it("runs one upstream refresh for two concurrent refreshes of one connection", async () => {
    const connection = await createConnection();
    const network = deferred();
    const upstream = vi.fn(() => network.promise);
    const executor = layeredExecutor(upstream);

    const first = requestRefresh(connection, executor);
    const second = requestRefresh(connection, executor);
    await vi.waitFor(() => expect(upstream).toHaveBeenCalledTimes(1));
    network.resolve({ accessToken: "A1", refreshToken: "R1", expiresIn: 3600 });

    const [firstResult, secondResult] = await within(Promise.all([first, second]));
    expect(upstream).toHaveBeenCalledTimes(1);
    expect(firstResult).toMatchObject({ refreshed: true, connection: { accessToken: "A1", refreshToken: "R1" } });
    // The joiner receives the owner's published result, not a second rotation.
    expect(secondResult).toMatchObject({ connection: { accessToken: "A1", refreshToken: "R1" } });
    expect(await repo.getProviderConnectionById(connection.id)).toMatchObject({ accessToken: "A1", refreshToken: "R1" });
  });

  it("leaves no second or third dedup layer below the flight", async () => {
    const connection = await createConnection();
    const network = deferred();
    const upstream = vi.fn(() => network.promise);
    const executor = layeredExecutor(upstream);

    const first = requestRefresh(connection, executor);
    const second = requestRefresh(connection, executor);
    await vi.waitFor(() => expect(upstream).toHaveBeenCalledTimes(1));
    try {
      // While the flight owns the connection, neither lower layer holds an entry.
      expect(manager.__getCredentialRefreshLockSnapshotForTesting().size).toBe(0);
      expect(dedup.__getRefreshDedupCacheSnapshotForTesting().size).toBe(0);
      expect(coordinator.__getRefreshFlightCountForTesting()).toBe(1);
    } finally {
      // Never leave the lane held for the next test.
      network.resolve({ accessToken: "A1", refreshToken: "R1", expiresIn: 3600 });
      await within(Promise.allSettled([first, second]));
    }
    expect(manager.__getCredentialRefreshLockSnapshotForTesting().size).toBe(0);
    expect(dedup.__getRefreshDedupCacheSnapshotForTesting().size).toBe(0);
    expect(coordinator.__getRefreshFlightCountForTesting()).toBe(0);
  });

  it("still refreshes independent connections", async () => {
    const first = await createConnection();
    const second = await createConnection();
    const upstream = vi.fn(async (credentials) => ({
      accessToken: `${credentials.refreshToken}-new`,
      refreshToken: `${credentials.refreshToken}-rotated`,
      expiresIn: 3600
    }));
    const executor = layeredExecutor(upstream);

    const [firstResult, secondResult] = await within(Promise.all([
      requestRefresh(first, executor),
      requestRefresh(second, executor)
    ]));
    expect(upstream).toHaveBeenCalledTimes(2);
    expect(firstResult).toMatchObject({ refreshed: true, connection: { accessToken: `${first.refreshToken}-new` } });
    expect(secondResult).toMatchObject({ refreshed: true, connection: { accessToken: `${second.refreshToken}-new` } });
  });

  it("does not deadlock when a nested lane call sits inside the flight's own lane", async () => {
    // The request path wraps the executor in the rotation-group lane; an
    // executor that takes the lane again for the same group must pass straight
    // through (durindoor#951) instead of queueing behind its own outer lane.
    const connection = await createConnection("codex");
    const upstream = vi.fn(async (credentials) => {
      await tick(5);
      return { accessToken: `${credentials.refreshToken}-new`, expiresIn: 3600 };
    });
    const executor = {
      needsRefresh: () => true,
      refreshCredentials: (credentials, log, proxyOptions) => serializer.serializeRefresh(
        connection.provider,
        () => manager.withCredentialRefreshLock(
          connection.provider,
          credentials,
          () => dedup.dedupRefresh(connection.provider, credentials.refreshToken, () => upstream(credentials), log, proxyOptions),
          proxyOptions
        )
      )
    };

    const [firstResult, secondResult] = await within(Promise.all([
      requestRefresh(connection, executor),
      requestRefresh(connection, executor)
    ]));
    expect(firstResult).toMatchObject({ refreshed: true, connection: { accessToken: `${connection.refreshToken}-new` } });
    expect(secondResult).toMatchObject({ connection: { accessToken: `${connection.refreshToken}-new` } });
    expect(upstream).toHaveBeenCalledTimes(1);
  });
});

describe("standalone callers keep their own dedup", () => {
  it("de-duplicates a credential lock with no owning flight", async () => {
    const network = deferred();
    const upstream = vi.fn(() => network.promise);
    const credentials = { connectionId: "standalone-connection", refreshToken: "R-standalone" };
    const first = manager.withCredentialRefreshLock("claude", credentials, () => upstream(), null);
    const second = manager.withCredentialRefreshLock("claude", credentials, () => upstream(), null);
    await vi.waitFor(() => expect(upstream).toHaveBeenCalledTimes(1));
    expect(manager.__getCredentialRefreshLockSnapshotForTesting().size).toBe(1);
    network.resolve({ accessToken: "A-standalone" });

    await within(Promise.all([first, second]));
    expect(upstream).toHaveBeenCalledTimes(1);
    expect(manager.__getCredentialRefreshLockSnapshotForTesting().size).toBe(0);
  });

  it("de-duplicates a token exchange with no owning flight", async () => {
    const network = deferred();
    const upstream = vi.fn(() => network.promise);
    const first = dedup.dedupRefresh("claude", "R-token", upstream, quietLog, null);
    const second = dedup.dedupRefresh("claude", "R-token", upstream, quietLog, null);
    await vi.waitFor(() => expect(upstream).toHaveBeenCalledTimes(1));
    expect(dedup.__getRefreshDedupCacheSnapshotForTesting().size).toBe(1);
    network.resolve({ accessToken: "A-token" });

    await within(Promise.all([first, second]));
    expect(upstream).toHaveBeenCalledTimes(1);
  });
});
