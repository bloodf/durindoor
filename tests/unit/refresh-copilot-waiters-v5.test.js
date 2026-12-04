/**
 * Copilot waiter adoption through the shared refresh coordinator (V5, #2313 R2).
 *
 * Both real entrypoints run here: the request path
 * (refreshAndUpdateCredentials with the real GitHub / GHE Copilot executor) and
 * the proactive path (checkAndRefreshToken). The store is a private SQLite
 * DATA_DIR. Only the outbound fetch is replaced; it models an inert GitHub that
 * rotates single-use refresh tokens. Every row egresses through an `.invalid`
 * proxy whose dispatcher is a tagged stub, so nothing listens or connects.
 *
 * Contract:
 * - A caller waiting on the other entrypoint's flight reloads after the durable
 *   write and returns the stored credentials. It does not spend the refresh
 *   token or mint a second session for them.
 * - A reconnect, proxy move or deletion during the wait wins. The old flight's
 *   result is neither stored nor returned, and a waiter that still needs a
 *   session mints it with the new OAuth token over the new route.
 * - The flight owns the OAuth rotation. The proactive path's later Copilot
 *   session exchange is outside it; overlapping exchanges are settled by the
 *   guarded write, and the loser returns the stored session, not its own.
 * - Identical OAuth bytes never share a session across proxy routes.
 * - The proactive path renews a session inside TOKEN_EXPIRY_BUFFER_MS whichever
 *   entrypoint published it. The request path stores the expiry as ISO text;
 *   sign-in and the proactive path store epoch seconds.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { disposeLoadedRequestDetailsRepo } from "../utils/requestDetailsCleanup.js";

vi.mock("node-machine-id", () => ({ machineIdSync: () => "synthetic-copilot-waiter-machine-id" }));

const GITHUB_GRANT = "https://github.com/login/oauth/access_token";
const GITHUB_SESSION = "https://api.github.com/copilot_internal/v2/token";
const GHE = "https://tenant.enterprise.invalid";
const GHE_SESSION = `${GHE}/api/v3/copilot_internal/v2/token`;
const PROXY_A = "http://copilot-proxy-a.invalid:8080";
const PROXY_B = "http://copilot-proxy-b.invalid:8080";

const originalEnv = { DATA_DIR: process.env.DATA_DIR, HOME: process.env.HOME, DURINDOOR_DATABASE_ENGINE: process.env.DURINDOOR_DATABASE_ENGINE };
const quietLog = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };

let tempDir;
let api;

/** The inert upstream. */
const upstream = {
  grants: [],
  sessions: [],
  revokedAccess: new Set(),
  spent: new Set(),
  lifetimeSeconds: 3600,
  onGrant: null,
  onSession: null
};

async function fakeFetch(url, init = {}) {
  const target = String(url);
  const route = init.dispatcher?.proxyTag ?? null;
  if (target === GITHUB_GRANT) {
    const sent = new URLSearchParams(String(init.body)).get("refresh_token");
    upstream.grants.push({ sent, route });
    await upstream.onGrant?.(upstream.grants.length);
    if (upstream.spent.has(sent)) return Response.json({ error: "bad_refresh_token" }, { status: 400 });
    upstream.spent.add(sent);
    return Response.json({ access_token: `${sent}.access`, refresh_token: `${sent}.next`, expires_in: 28800 });
  }
  if (target === GITHUB_SESSION || target === GHE_SESSION) {
    const oauth = new Headers(init.headers).get("authorization").replace(/^token /, "");
    const call = { url: target, oauth, route };
    upstream.sessions.push(call);
    const number = upstream.sessions.length;
    await upstream.onSession?.(number);
    if (upstream.revokedAccess.has(oauth)) return Response.json({ message: "Bad credentials" }, { status: 401 });
    call.token = `session-${number}.${oauth}`;
    return Response.json({ token: call.token, expires_at: Math.floor(Date.now() / 1000) + upstream.lifetimeSeconds });
  }
  throw new Error(`unexpected outbound request ${target}`);
}

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}
const tick = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms));

/** Observe a promise without leaving its rejection unhandled while it is held. */
function track(promise) {
  const state = { settled: false };
  state.outcome = promise.then((value) => ({ value }), (error) => ({ error })).finally(() => { state.settled = true; });
  return state;
}

let sequence = 0;
async function seed({ provider = "github", proxy = PROXY_A, data = {}, ...extra } = {}) {
  sequence += 1;
  const label = `waiter${sequence}`;
  return api.createProviderConnection({
    provider,
    authType: "oauth",
    name: label,
    email: `${label}@fixture.invalid`,
    accessToken: `${label}-oauth`,
    refreshToken: `${label}-refresh`,
    expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
    testStatus: "active",
    isActive: true,
    providerSpecificData: {
      connectionProxyEnabled: true,
      connectionProxyUrl: proxy,
      copilotToken: `${label}-old-session`,
      copilotTokenExpiresAt: 1,
      ...data
    },
    ...extra
  });
}
const read = (id) => api.getProviderConnectionById(id);

async function requestRefresh(row, options = {}) {
  const proxyOptions = await api.resolveConnectionProxyConfig(row.providerSpecificData);
  return api.refreshAndUpdateCredentials(row, true, proxyOptions, { log: quietLog, reconcileDelays: [0], ...options });
}
const proactiveRefresh = (row, options = {}) =>
  api.checkAndRefreshToken(row.provider, { ...row, connectionId: row.id, _connection: row }, null, options);

/** A request-path writer whose durable write waits for `release`. */
function delayedWriter() {
  const gate = deferred();
  const write = vi.fn(async (...args) => {
    await gate.promise;
    return api.updateProviderConnection(...args);
  });
  return { write, release: gate.resolve };
}

beforeAll(async () => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "durindoor-copilot-waiters-"));
  process.env.DATA_DIR = path.join(tempDir, "data");
  process.env.HOME = path.join(tempDir, "home");
  process.env.DURINDOOR_DATABASE_ENGINE = "sqlite";
  fs.mkdirSync(process.env.HOME, { recursive: true });
  // The adapter lives on a global that outlives modules; never reuse another file's store.
  await global._dbAdapter?.instance?.close?.();
  delete global._dbAdapter;
  vi.resetModules();
  const localDb = await import("@/lib/localDb");
  await (await import("@/lib/db/index.js")).initDb();
  const proxyFetch = await import("../../open-sse/utils/proxyFetch.js");
  api = {
    ...localDb,
    ...(await import("../../src/shared/services/providerCredentials.js")),
    ...(await import("../../src/sse/services/tokenRefresh.js")),
    ...(await import("../../src/lib/network/connectionProxy.js")),
    gheRequestContext: (await import("../../src/lib/oauth/providerParity/copilot/gheConnection.js")).gheRequestContext,
    withSessionExpiry: (await import("../../open-sse/executors/gheBindingInput.js")).withSessionExpiry,
    coordinator: await import("../../open-sse/services/refreshCoordinator.js"),
    dedup: await import("../../open-sse/services/tokenRefresh/dedup.js"),
    proxyFetch,
    restore: proxyFetch.__setOriginalFetchForTesting(fakeFetch)
  };
}, 120_000);

afterAll(async () => {
  api?.restore?.();
  api?.proxyFetch?.__clearProxyDispatchersForTesting();
  await global._dbAdapter?.instance?.close?.();
  delete global._dbAdapter;
  await disposeLoadedRequestDetailsRepo();
  if (tempDir) fs.rmSync(tempDir, { recursive: true, force: true });
  for (const [key, value] of Object.entries(originalEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

beforeEach(async () => {
  for (const connection of await api.getProviderConnections()) await api.deleteProviderConnection(connection.id);
  api.dedup.__clearRefreshDedupCacheForTesting();
  api.proxyFetch.__clearProxyDispatchersForTesting();
  for (const proxy of [PROXY_A, PROXY_B]) api.proxyFetch.__setProxyDispatcherForTesting(proxy, { proxyTag: proxy, close: async () => {} });
  upstream.grants.length = 0;
  upstream.sessions.length = 0;
  upstream.revokedAccess.clear();
  upstream.spent.clear();
  upstream.lifetimeSeconds = 3600;
  upstream.onGrant = null;
  upstream.onSession = null;
});

describe("Copilot waiter adoption", () => {
  it("a proactive waiter adopts the request owner's rotated pair and session after the delayed write", async () => {
    const row = await seed();
    upstream.revokedAccess.add(row.accessToken);
    const writer = delayedWriter();
    const owner = requestRefresh(row, { updateProviderConnectionImpl: writer.write });
    await vi.waitFor(() => expect(writer.write).toHaveBeenCalledTimes(1));

    const waiter = track(proactiveRefresh(row, { force: true }));
    await tick();
    expect(waiter.settled).toBe(false);
    expect(await read(row.id)).toMatchObject({ accessToken: row.accessToken, refreshToken: row.refreshToken });
    writer.release();

    const published = await owner;
    const session = upstream.sessions.at(-1).token;
    const rotated = { accessToken: `${row.refreshToken}.access`, refreshToken: `${row.refreshToken}.next` };
    expect(published).toMatchObject({ refreshed: true, connection: rotated });
    const { value } = await waiter.outcome;
    expect(value).toMatchObject({ ...rotated, copilotToken: session, providerSpecificData: { copilotToken: session } });
    expect(await read(row.id)).toMatchObject({ ...rotated, providerSpecificData: { copilotToken: session } });
    expect(upstream.grants).toEqual([{ sent: row.refreshToken, route: PROXY_A }]);
    expect(upstream.sessions.map((call) => call.oauth)).toEqual([row.accessToken, rotated.accessToken]);
    expect(api.coordinator.__getRefreshFlightCountForTesting()).toBe(0);
  });

  it("a request waiter adopts the proactive owner's rotation without presenting the refresh token again", async () => {
    const row = await seed({ expiresAt: new Date(Date.now() + 60_000).toISOString() });
    const grant = deferred();
    const session = deferred();
    upstream.onGrant = () => grant.promise;
    upstream.onSession = () => session.promise;
    const owner = proactiveRefresh(row, { force: true });
    await vi.waitFor(() => expect(upstream.grants).toHaveLength(1));

    const waiter = track(requestRefresh(row));
    await tick();
    expect(waiter.settled).toBe(false);
    expect(upstream.sessions).toEqual([]);
    grant.resolve();

    const rotated = { accessToken: `${row.refreshToken}.access`, refreshToken: `${row.refreshToken}.next` };
    expect((await waiter.outcome).value).toMatchObject({ refreshed: false, connection: { id: row.id, ...rotated } });
    session.resolve();
    await expect(owner).resolves.toMatchObject(rotated);
    expect(upstream.grants).toHaveLength(1);
    expect(upstream.sessions.map((call) => call.oauth)).toEqual([rotated.accessToken]);
  });

  it.each(["request", "proactive"])("when the %s exchange publishes first, the later one returns that stored session", async (first) => {
    const row = await seed();
    const held = deferred();
    upstream.onSession = (number) => (number === 1 ? held.promise : null);
    const run = {
      request: () => requestRefresh(row),
      proactive: () => proactiveRefresh(row)
    };
    const second = first === "request" ? "proactive" : "request";
    const late = track(run[second]());
    await vi.waitFor(() => expect(upstream.sessions).toHaveLength(1));
    await run[first]();
    const winner = upstream.sessions[1].token;
    expect((await read(row.id)).providerSpecificData.copilotToken).toBe(winner);
    held.resolve();

    const { value } = await late.outcome;
    const lateSession = upstream.sessions[0].token;
    if (second === "request") expect(value).toMatchObject({ refreshed: false, connection: { providerSpecificData: { copilotToken: winner } } });
    else expect(value).toMatchObject({ copilotToken: winner, providerSpecificData: { copilotToken: winner } });
    expect(JSON.stringify(value)).not.toContain(lateSession);
    expect((await read(row.id)).providerSpecificData.copilotToken).toBe(winner);
    expect(upstream.grants).toEqual([]);
  });

  it("a row rebound during the wait is re-exchanged with the new OAuth token over the new route", async () => {
    const row = await seed();
    const held = deferred();
    upstream.onSession = (number) => (number === 1 ? held.promise : null);
    const owner = track(requestRefresh(row));
    await vi.waitFor(() => expect(upstream.sessions).toHaveLength(1));
    const waiter = track(proactiveRefresh(row, { force: true }));
    await tick();
    expect(waiter.settled).toBe(false);
    await api.updateProviderConnection(row.id, {
      accessToken: "rebound-oauth",
      refreshToken: "rebound-refresh",
      providerSpecificData: { connectionProxyEnabled: true, connectionProxyUrl: PROXY_B, copilotToken: null, copilotTokenExpiresAt: null }
    });
    held.resolve();

    const published = (await owner.outcome).value;
    const adopted = (await waiter.outcome).value;
    const [stale, fresh] = upstream.sessions;
    const rebound = { accessToken: "rebound-oauth", refreshToken: "rebound-refresh" };
    expect(published).toMatchObject({ refreshed: false, connection: rebound });
    expect(adopted).toMatchObject({ ...rebound, copilotToken: fresh.token, providerSpecificData: { copilotToken: fresh.token, connectionProxyUrl: PROXY_B } });
    expect(await read(row.id)).toMatchObject({ ...rebound, providerSpecificData: { copilotToken: fresh.token, connectionProxyUrl: PROXY_B } });
    expect(upstream.sessions.map(({ oauth, route }) => ({ oauth, route }))).toEqual([
      { oauth: row.accessToken, route: PROXY_A },
      { oauth: "rebound-oauth", route: PROXY_B }
    ]);
    for (const result of [published, adopted]) expect(JSON.stringify(result)).not.toContain(stale.token);
    expect(upstream.grants).toEqual([]);
  });

  it("a row deleted during the wait yields no credentials to the owner or either waiter", async () => {
    const row = await seed();
    const held = deferred();
    upstream.onSession = () => held.promise;
    const owner = track(requestRefresh(row));
    await vi.waitFor(() => expect(upstream.sessions).toHaveLength(1));
    const otherRoute = { ...row, providerSpecificData: { ...row.providerSpecificData, connectionProxyUrl: PROXY_B } };
    const waiters = [track(proactiveRefresh(row, { force: true })), track(requestRefresh(otherRoute))];
    await tick();
    expect(waiters.map((waiter) => waiter.settled)).toEqual([false, false]);
    await api.deleteProviderConnection(row.id);
    held.resolve();

    for (const state of [owner, ...waiters]) {
      const outcome = await state.outcome;
      expect(outcome.value).toBeUndefined();
      expect(outcome.error).toMatchObject({ code: "PROVIDER_CONNECTION_NOT_FOUND" });
    }
    expect(await read(row.id)).toBeNull();
    expect(upstream.sessions).toHaveLength(1);
    expect(upstream.grants).toEqual([]);
  });

  it("two connections holding the same OAuth bytes get separate sessions per proxy route", async () => {
    const first = await seed({ proxy: PROXY_A, accessToken: "shared-oauth" });
    const second = await seed({ proxy: PROXY_B, accessToken: "shared-oauth" });
    const held = deferred();
    upstream.onSession = () => held.promise;
    const results = [proactiveRefresh(first), proactiveRefresh(second)];
    await vi.waitFor(() => expect(upstream.sessions).toHaveLength(2));
    held.resolve();

    const values = await Promise.all(results);
    for (const [index, [row, proxy]] of [[first, PROXY_A], [second, PROXY_B]].entries()) {
      const own = upstream.sessions.find((call) => call.route === proxy).token;
      expect(values[index].copilotToken).toBe(own);
      expect((await read(row.id)).providerSpecificData).toMatchObject({ copilotToken: own, connectionProxyUrl: proxy });
    }
    expect(values[0].copilotToken).not.toBe(values[1].copilotToken);
  });

  it("a proactive waiter adopts a GitHub Enterprise session without a second mint", async () => {
    const row = await seed({ provider: "ghe-copilot", data: { gheUrl: GHE, oauthClientId: "synthetic-ghe-client" } });
    const writer = delayedWriter();
    const owner = requestRefresh(row, { updateProviderConnectionImpl: writer.write });
    await vi.waitFor(() => expect(writer.write).toHaveBeenCalledTimes(1));
    const waiter = track(proactiveRefresh(row, { force: true }));
    await tick();
    expect(waiter.settled).toBe(false);
    writer.release();

    await expect(owner).resolves.toMatchObject({ refreshed: true });
    const { value } = await waiter.outcome;
    const session = upstream.sessions[0].token;
    expect(value).toMatchObject({ accessToken: row.accessToken, copilotToken: session, providerSpecificData: { copilotToken: session } });
    // What was adopted is accepted by the enterprise binding that dispatches it.
    expect(api.gheRequestContext(api.withSessionExpiry(value), await api.resolveConnectionProxyConfig(value.providerSpecificData)).token).toBe(session);
    expect(upstream.sessions.map(({ url, route }) => ({ url, route }))).toEqual([{ url: GHE_SESSION, route: PROXY_A }]);
    expect(upstream.grants).toEqual([]);
  });

  it.each(["epoch seconds", "request-path publication"])("renews an adopted session that is about to expire (%s)", async (writtenBy) => {
    const lifetimeSeconds = 60;
    const row = await seed({ data: writtenBy === "epoch seconds" ?
      { copilotToken: "short-session", copilotTokenExpiresAt: Math.floor(Date.now() / 1000) + lifetimeSeconds } : {} });
    let proactive;
    if (writtenBy === "request-path publication") {
      upstream.lifetimeSeconds = lifetimeSeconds;
      const writer = delayedWriter();
      const owner = requestRefresh(row, { updateProviderConnectionImpl: writer.write });
      await vi.waitFor(() => expect(writer.write).toHaveBeenCalledTimes(1));
      proactive = proactiveRefresh(row, { force: true });
      await tick();
      upstream.lifetimeSeconds = 3600;
      writer.release();
      await owner;
    } else {
      proactive = proactiveRefresh(row);
    }

    const value = await proactive;
    const renewed = upstream.sessions.at(-1)?.token;
    expect(upstream.sessions).toHaveLength(writtenBy === "request-path publication" ? 2 : 1);
    expect(value.providerSpecificData.copilotToken).toBe(renewed);
    expect((await read(row.id)).providerSpecificData.copilotToken).toBe(renewed);
    expect(upstream.grants).toEqual([]);
  });
});
