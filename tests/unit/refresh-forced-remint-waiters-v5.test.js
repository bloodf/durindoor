/**
 * Forced-remint waiters on the shared refresh coordinator (#2313 follow-up, R2).
 *
 * A forced remint is a proactive `checkAndRefreshToken(..., { force: true })`
 * whose sending credentials omit the access token they are replacing. Contract
 * when it arrives while another refresh owns the stored connection:
 *
 * - it never takes that flight's result, even a result-sharing request flight;
 *   it waits for the durable write, reloads the row and re-evaluates;
 * - a replaced refresh token supersedes it: it adopts the stored row and does
 *   not rotate again;
 * - an access-token-only change does not supersede it: it rotates once, with the
 *   access token still omitted and every other sending field (including the
 *   saved proxy route) taken from the reloaded row;
 * - that rotation is held to the same rules as any other: durably published,
 *   spent once across concurrent remints, and pinned as reauth_required when
 *   the grant is dead;
 * - a request caller that waited behind a remint and is cancelled or superseded
 *   while reloading never dispatches.
 *
 * The same CAS binding applies with no waiter at all: the owner of the flight
 * reloads the durable row before dispatch and binds only the omitted
 * access-token slot of its fingerprint to it. Every other slot stays the
 * caller's, so a concurrent refresh-token winner still refuses the write; a row
 * that is gone fails closed before any provider call.
 *
 * The proactive Copilot session check reads the stored expiry in the format it
 * was written: legacy Unix seconds (number or digit text) or the ISO instant
 * the request path publishes. Anything else counts as missing and renews.
 * refresh-copilot-waiters-v5.test.js owns the waiter adoption cases; only the
 * format boundary is pinned here.
 *
 * refresh-coordinator-2313.test.js covers waiters that still present their
 * access token, and request-waiter abort and deadline while the flight runs;
 * those cases are not repeated here.
 *
 * Data is synthetic and stored in a private SQLite DATA_DIR. Provider calls are
 * mocked (proactive) or injected (request), and global fetch is closed.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ refreshProviderCredentials: vi.fn(), refreshCopilotToken: vi.fn() }));

vi.mock("../../open-sse/services/oauthCredentialManager.js", async (importOriginal) => ({
  ...(await importOriginal()),
  refreshProviderCredentials: mocks.refreshProviderCredentials
}));

vi.mock("../../open-sse/services/tokenRefresh.js", async (importOriginal) => ({
  ...(await importOriginal()),
  refreshCopilotToken: mocks.refreshCopilotToken
}));

const originalDataDir = process.env.DATA_DIR;
const originalSpacing = process.env.CODEX_REFRESH_SPACING_MS;
const closedFetch = vi.fn(async () => { throw new Error("transport is closed in this test"); });
const quietLog = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
let dataDir;
let repo;
let localDb;
let request;
let proactive;
let coordinator;

beforeAll(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "forced-remint-waiters-"));
  process.env.DATA_DIR = dataDir;
  process.env.CODEX_REFRESH_SPACING_MS = "0";
  vi.resetModules();
  repo = await import("../../src/lib/db/repos/connectionsRepo.js");
  localDb = await import("../../src/lib/localDb.js");
  request = await import("../../src/shared/services/providerCredentials.js");
  proactive = await import("../../src/sse/services/tokenRefresh.js");
  coordinator = await import("../../open-sse/services/refreshCoordinator.js");
});

afterAll(() => {
  if (originalSpacing === undefined) delete process.env.CODEX_REFRESH_SPACING_MS;
  else process.env.CODEX_REFRESH_SPACING_MS = originalSpacing;
  if (originalDataDir === undefined) delete process.env.DATA_DIR;
  else process.env.DATA_DIR = originalDataDir;
  fs.rmSync(dataDir, { recursive: true, force: true });
});

beforeEach(() => {
  mocks.refreshProviderCredentials.mockReset();
  mocks.refreshCopilotToken.mockReset();
  closedFetch.mockClear();
  vi.stubGlobal("fetch", closedFetch);
});

afterEach(() => {
  vi.unstubAllGlobals();
  expect(closedFetch).not.toHaveBeenCalled();
});

const tick = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms));
const stored = (id) => repo.getProviderConnectionById(id);

function deferred() {
  let resolve;
  const promise = new Promise((res) => { resolve = res; });
  return { promise, resolve };
}

let sequence = 0;
function createConnection(provider = "claude", extra = {}) {
  sequence += 1;
  return repo.createProviderConnection({
    provider,
    authType: "oauth",
    email: `remint${sequence}@example.invalid`,
    accessToken: "A0",
    refreshToken: "R0",
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
    ...extra
  });
}

/** The credential shape account selection hands out, minus the rejected access token. */
function forcedRemint(connection) {
  return proactive.checkAndRefreshToken(
    connection.provider,
    { ...connection, connectionId: connection.id, accessToken: null, _connection: connection },
    null,
    { force: true }
  );
}

function requestRefresh(connection, executor, options = {}) {
  return request.refreshAndUpdateCredentials(connection, true, null, {
    getExecutorImpl: () => executor,
    log: quietLog,
    reconcileDelays: [0],
    ...options
  });
}

/**
 * A result-sharing request flight that already has its provider answer but whose
 * durable write is held until `publish()`.
 */
async function heldRequestPublication(connection, answer, { beforeWrite = async () => {} } = {}) {
  const gate = deferred();
  const executor = { needsRefresh: () => true, refreshCredentials: vi.fn(async () => answer) };
  const write = vi.fn(async (...args) => {
    await gate.promise;
    await beforeWrite();
    return localDb.updateProviderConnection(...args);
  });
  const owner = requestRefresh(connection, executor, { updateProviderConnectionImpl: write });
  await vi.waitFor(() => expect(write).toHaveBeenCalledTimes(1));
  return { owner, executor, publish: gate.resolve };
}

describe("forced remint behind a result-sharing request flight", () => {
  it.each([
    { name: "the write lands", external: null, winner: { accessToken: "A1", refreshToken: "R1" } },
    {
      name: "the write loses to an external rotation",
      external: { accessToken: "A-external", refreshToken: "R-external" },
      winner: { accessToken: "A-external", refreshToken: "R-external" }
    }
  ])("waits for publication and adopts only the stored rotation when $name", async ({ external, winner }) => {
    const connection = await createConnection();
    const held = await heldRequestPublication(
      connection,
      { accessToken: "A1", refreshToken: "R1", expiresIn: 3600 },
      { beforeWrite: async () => { if (external) await repo.updateProviderConnection(connection.id, external); } }
    );

    let settled = false;
    const waiter = forcedRemint(connection).finally(() => { settled = true; });
    await tick();
    // The raw provider answer exists, but nothing is durable yet.
    expect(settled).toBe(false);
    expect(mocks.refreshProviderCredentials).not.toHaveBeenCalled();
    expect(await stored(connection.id)).toMatchObject({ accessToken: "A0", refreshToken: "R0" });
    held.publish();

    await held.owner;
    const adopted = await waiter;
    const row = await stored(connection.id);
    expect(row).toMatchObject(winner);
    expect(adopted).toMatchObject({ ...winner, connectionId: connection.id });
    expect(adopted._connection).toEqual(row);
    expect(held.executor.refreshCredentials).toHaveBeenCalledTimes(1);
    expect(mocks.refreshProviderCredentials).not.toHaveBeenCalled();
    expect(coordinator.__getRefreshFlightCountForTesting()).toBe(0);
  });

  it.each([
    { provider: "claude", route: null },
    { provider: "claude", route: "http://replaced-route.invalid" },
    { provider: "codex", route: null }
  ])("$provider (replaced route: $route): rotates exactly once after an access-token-only publication and stores it", async ({ provider, route }) => {
    const connection = await createConnection(provider);
    const held = await heldRequestPublication(connection, { accessToken: "A-unrotated", expiresIn: 3600 });
    const network = deferred();
    // R0 is single-use: any second presentation is answered as a dead grant.
    mocks.refreshProviderCredentials
      .mockImplementationOnce(() => network.promise)
      .mockImplementation(async () => ({ error: "invalid_grant" }));

    const remints = [forcedRemint(connection), forcedRemint(connection)].map((remint) =>
      remint.then(
        (value) => ({ accessToken: value.accessToken, refreshToken: value.refreshToken }),
        (error) => ({ error: error.code })
      ));
    if (route) {
      await repo.updateProviderConnection(connection.id, {
        providerSpecificData: { connectionProxyEnabled: true, connectionProxyUrl: route }
      });
    }
    await tick();
    expect(mocks.refreshProviderCredentials).not.toHaveBeenCalled();
    held.publish();
    await held.owner;
    await vi.waitFor(() => expect(mocks.refreshProviderCredentials).toHaveBeenCalled());
    const published = await stored(connection.id);
    expect(published).toMatchObject({ accessToken: "A-unrotated", refreshToken: "R0" });

    const [, sending, , proxyOptions] = mocks.refreshProviderCredentials.mock.calls[0];
    expect(sending.accessToken).toBeNull();
    expect(sending.refreshToken).toBe("R0");
    expect(sending._connection).toEqual(published);
    if (route) expect(proxyOptions).toMatchObject({ connectionProxyEnabled: true, connectionProxyUrl: route });
    network.resolve({ accessToken: "A2", refreshToken: "R2", expiresIn: 3600 });

    const outcomes = await Promise.all(remints);
    const row = await stored(connection.id);
    expect({
      stored: { accessToken: row.accessToken, refreshToken: row.refreshToken },
      dispatches: mocks.refreshProviderCredentials.mock.calls.length,
      outcomes
    }).toEqual({
      stored: { accessToken: "A2", refreshToken: "R2" },
      dispatches: 1,
      outcomes: [
        { accessToken: "A2", refreshToken: "R2" },
        { accessToken: "A2", refreshToken: "R2" }
      ]
    });
    expect(coordinator.__getRefreshFlightCountForTesting()).toBe(0);
  });

  it("pins reauth_required when the grant is dead on the remint's own rotation after the wait", async () => {
    const connection = await createConnection();
    const held = await heldRequestPublication(connection, { accessToken: "A-unrotated", expiresIn: 3600 });
    mocks.refreshProviderCredentials.mockResolvedValue({ error: "invalid_grant" });
    const outcome = forcedRemint(connection).then(() => null, (error) => error.code);
    await tick();
    held.publish();
    await held.owner;

    expect(await outcome).toBe("PROVIDER_REAUTH_REQUIRED");
    expect(mocks.refreshProviderCredentials).toHaveBeenCalledTimes(1);
    expect(await stored(connection.id)).toMatchObject({
      accessToken: "A-unrotated",
      refreshToken: "R0",
      testStatus: "reauth_required",
      errorCode: "REAUTH"
    });
  });
});

describe("request caller behind a forced remint that published nothing", () => {
  it.each([
    { name: "aborted", expected: { name: "AbortError" } },
    { name: "superseded", expected: { code: "PROVIDER_CREDENTIAL_REFRESH_SUPERSEDED" } }
  ])("does not dispatch when $name while reloading the row", async ({ name, expected }) => {
    const connection = await createConnection();
    const network = deferred();
    mocks.refreshProviderCredentials.mockImplementationOnce(() => network.promise);
    const remint = forcedRemint(connection);
    await vi.waitFor(() => expect(mocks.refreshProviderCredentials).toHaveBeenCalledTimes(1));

    const controller = new AbortController();
    let current = true;
    // The flight has settled and the caller passed its wait; it loses its right
    // to proceed only while the row is being reloaded.
    const reload = vi.fn(async (id) => {
      const row = await stored(id);
      if (name === "aborted") controller.abort();
      else current = false;
      return row;
    });
    const executor = { needsRefresh: () => true, refreshCredentials: vi.fn() };
    const waiting = requestRefresh(connection, executor, {
      getProviderConnectionByIdImpl: reload,
      signal: controller.signal,
      shouldCommit: () => current
    });
    const rejection = expect(waiting).rejects.toMatchObject(expected);
    await tick();
    expect(reload).not.toHaveBeenCalled();
    network.resolve(null);

    await remint;
    await rejection;
    expect(reload).toHaveBeenCalledTimes(1);
    expect(executor.refreshCredentials).not.toHaveBeenCalled();
    expect(mocks.refreshProviderCredentials).toHaveBeenCalledTimes(1);
    expect(await stored(connection.id)).toMatchObject({ accessToken: "A0", refreshToken: "R0" });
    expect(coordinator.__getRefreshFlightCountForTesting()).toBe(0);
  });
});

describe("forced remint that owns the flight (no waiter)", () => {
  it("codex: publishes its own rotation instead of losing it to a null access-token fingerprint", async () => {
    const connection = await createConnection("codex");
    mocks.refreshProviderCredentials.mockResolvedValueOnce({ accessToken: "A2", refreshToken: "R2", expiresIn: 3600 });

    const value = await forcedRemint(connection);

    const [, sending] = mocks.refreshProviderCredentials.mock.calls[0];
    expect(sending.accessToken).toBeNull();
    expect(mocks.refreshProviderCredentials).toHaveBeenCalledTimes(1);
    expect(await stored(connection.id)).toMatchObject({ accessToken: "A2", refreshToken: "R2" });
    expect(value).toMatchObject({ accessToken: "A2", refreshToken: "R2" });
    expect(coordinator.__getRefreshFlightCountForTesting()).toBe(0);
  });

  it("codex: a refresh-token winner that lands during the call still refuses the write", async () => {
    const connection = await createConnection("codex");
    const network = deferred();
    mocks.refreshProviderCredentials.mockImplementationOnce(() => network.promise);
    const remint = forcedRemint(connection);
    await vi.waitFor(() => expect(mocks.refreshProviderCredentials).toHaveBeenCalledTimes(1));
    await repo.updateProviderConnection(connection.id, { accessToken: "A-external", refreshToken: "R-external" });
    network.resolve({ accessToken: "A2", refreshToken: "R2", expiresIn: 3600 });

    const value = await remint;
    expect(await stored(connection.id)).toMatchObject({ accessToken: "A-external", refreshToken: "R-external" });
    expect(value).toMatchObject({ accessToken: "A-external", refreshToken: "R-external" });
  });

  it.each(["claude", "codex"])("%s: pins reauth_required on a dead grant", async (provider) => {
    const connection = await createConnection(provider);
    mocks.refreshProviderCredentials.mockResolvedValueOnce({ error: "invalid_grant" });

    await expect(forcedRemint(connection)).rejects.toMatchObject({ code: "PROVIDER_REAUTH_REQUIRED" });
    expect(await stored(connection.id)).toMatchObject({
      accessToken: "A0",
      refreshToken: "R0",
      testStatus: "reauth_required",
      errorCode: "REAUTH"
    });
  });

  it("a dead grant does not pin reauth_required over a refresh-token winner", async () => {
    const connection = await createConnection();
    const network = deferred();
    mocks.refreshProviderCredentials.mockImplementationOnce(() => network.promise);
    const remint = forcedRemint(connection).then(() => null, (error) => error.code);
    await vi.waitFor(() => expect(mocks.refreshProviderCredentials).toHaveBeenCalledTimes(1));
    await repo.updateProviderConnection(connection.id, { accessToken: "A-external", refreshToken: "R-external" });
    network.resolve({ error: "invalid_grant" });

    expect(await remint).toBe("PROVIDER_REAUTH_REQUIRED");
    const row = await stored(connection.id);
    expect(row).toMatchObject({ accessToken: "A-external", refreshToken: "R-external" });
    expect(row.testStatus).not.toBe("reauth_required");
  });

  it("fails closed without dispatch when the stored row is gone", async () => {
    const connection = await createConnection();
    await repo.deleteProviderConnection(connection.id);

    await expect(forcedRemint(connection)).rejects.toMatchObject({ code: "PROVIDER_CONNECTION_NOT_FOUND" });
    expect(mocks.refreshProviderCredentials).not.toHaveBeenCalled();
    expect(coordinator.__getRefreshFlightCountForTesting()).toBe(0);
  });
});

describe("proactive Copilot session expiry format", () => {
  const nowSeconds = () => Math.floor(Date.now() / 1000);
  it.each([
    { name: "ISO instant about to expire", expiry: () => new Date(Date.now() + 30_000).toISOString(), renews: true },
    { name: "ISO instant an hour away", expiry: () => new Date(Date.now() + 3_600_000).toISOString(), renews: false },
    { name: "legacy epoch seconds an hour away", expiry: () => nowSeconds() + 3600, renews: false },
    { name: "legacy epoch-seconds text an hour away", expiry: () => String(nowSeconds() + 3600), renews: false },
    { name: "unparseable text", expiry: () => "next tuesday", renews: true }
  ])("$name: renews=$renews", async ({ expiry, renews }) => {
    const copilotTokenExpiresAt = expiry();
    const connection = await createConnection("github", {
      expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      providerSpecificData: { copilotToken: "S0", copilotTokenExpiresAt }
    });
    expect(connection.providerSpecificData.copilotTokenExpiresAt).toBe(copilotTokenExpiresAt);
    const renewedExpiry = nowSeconds() + 1800;
    mocks.refreshCopilotToken.mockResolvedValue({ token: "S1", expiresAt: renewedExpiry });

    const value = await proactive.checkAndRefreshToken(
      "github", { ...connection, connectionId: connection.id, _connection: connection }, null);

    expect(mocks.refreshProviderCredentials).not.toHaveBeenCalled();
    expect(mocks.refreshCopilotToken).toHaveBeenCalledTimes(renews ? 1 : 0);
    const row = await stored(connection.id);
    expect(row.providerSpecificData).toMatchObject(renews ?
      { copilotToken: "S1", copilotTokenExpiresAt: renewedExpiry } :
      { copilotToken: "S0", copilotTokenExpiresAt });
    expect(value.providerSpecificData.copilotToken).toBe(renews ? "S1" : "S0");
  });
});

describe("forced remint without a caller connection snapshot", () => {
  it.each(["rotation", "dead grant"])("binds %s to the canonical durable row", async (result) => {
    const connection = await createConnection("codex");
    mocks.refreshProviderCredentials.mockResolvedValue(result === "rotation" ?
      { accessToken: "A2", refreshToken: "R2", expiresIn: 3600 } : { error: "invalid_grant" });
    const remint = proactive.checkAndRefreshToken("codex",
      { ...connection, connectionId: connection.id, accessToken: null }, null, { force: true });
    if (result === "rotation") await expect(remint).resolves.toMatchObject({ accessToken: "A2", refreshToken: "R2" });
    else await expect(remint).rejects.toMatchObject({ code: "PROVIDER_REAUTH_REQUIRED" });
    expect(mocks.refreshProviderCredentials).toHaveBeenCalledTimes(1);
    const sending = mocks.refreshProviderCredentials.mock.calls[0][1];
    expect(sending.accessToken).toBeNull();
    expect(await stored(connection.id)).toMatchObject(result === "rotation" ?
      { accessToken: "A2", refreshToken: "R2" } : { testStatus: "reauth_required", errorCode: "REAUTH" });
  });
});
