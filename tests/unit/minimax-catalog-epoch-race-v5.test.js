import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * MiniMax voice catalog async-schedule contract (#2814).
 *
 * Every await below is held open, then the caller, account or billing epoch
 * changes before it settles:
 * - an aborted caller gets 499, whatever the late result is, and nothing else
 *   is sent: no proxy-to-direct replay, no second account, no token refresh;
 * - a retired admission epoch gets 403 and releases no catalog; records of the
 *   newer epoch never upgrade the request;
 * - the admitted owner, connection and credential are the only ones used, and
 *   concurrent reads never answer for each other.
 *
 * Production code under test: the public list route, the shared catalog loader,
 * the voice policy, the file-backed owner store (temp DATA_DIR) and the real
 * `proxyAwareFetch`. Inert fixtures: the billing epoch read, the key/account
 * store, and the physical fetch under the transport. No listener, DB or network.
 */
const m = vi.hoisted(() => ({
  epoch: "e1", getEpoch: vi.fn(),
  keys: new Map(), scopes: new Map(), connections: vi.fn(), proxyPool: vi.fn(),
}));
vi.mock("@/lib/db/repos/usageRepo.js", () => ({ getBillingEpoch: m.getEpoch }));
vi.mock("@/lib/localDb", () => ({
  getSettings: async () => ({ requireApiKey: true, requireLogin: true }),
  getApiKeyByKey: async (secret) => m.keys.get(secret) ?? null,
  getApiKeyById: async (id) => [...m.keys.values()].find((key) => key.id === id) ?? null,
  validateApiKey: async (secret) => m.keys.get(secret)?.isActive === true,
  validateGatewayKey: async () => false,
  getApiKeyProviderConnectionIds: async (id) => m.scopes.get(id) ?? [],
  getProviderConnections: m.connections,
  getProxyPoolById: m.proxyPool,
}));

const {
  __clearProxyDispatchersForTesting, __setOriginalFetchForTesting, __setProxyDispatcherForTesting,
} = await import("../../open-sse/utils/proxyFetch.js");
const { loadMinimaxVoiceCatalog } = await import("../../src/sse/services/minimaxVoiceCatalog.js");
const { authorizeMinimaxVoices } = await import("../../src/sse/services/minimaxVoicePolicy.js");
const { createNativeResourceOwner } = await import("../../src/sse/services/nativeResourceOwners.js");
const { GET } = await import("../../src/app/api/v1/audio/voices/route.js");

const CATALOG_URL = "https://api.minimax.io/v1/get_voice";
const SECRET = "sk-upstream-secret";
const PROXY_URL = "http://proxy-user:proxy-pass@proxy.invalid:3128";
const keyA = { authorized: true, ownerId: "id-a", allowAllOwners: false };
const keyB = { authorized: true, ownerId: "id-b", allowAllOwners: false };

const credentialsFor = (connectionId, providerSpecificData = { disableEnvProxy: true }) => (
  { connectionId, apiKey: `${SECRET}-${connectionId}`, providerSpecificData }
);
const proxied = { connectionProxyEnabled: true, connectionProxyUrl: PROXY_URL, disableEnvProxy: true };
const catalogBody = (system = ["English_narrator"], custom = ["clone-a", "clone-b"]) => JSON.stringify({
  base_resp: { status_code: 0 },
  system_voice: system.map((voice_id) => ({ voice_id })),
  voice_cloning: custom.map((voice_id) => ({ voice_id })),
});
const ok = (body = catalogBody()) => new Response(body, { status: 200 });

const own = (voiceId, ownerId, connectionId = "conn-1") => createNativeResourceOwner({
  provider: "minimax", connectionId, resourceId: voiceId, ownerId, billingEpoch: m.epoch, usageEventId: `u-${voiceId}`,
});

/** A held await: `entered` resolves when production reaches it. */
function gate() {
  let reach, open, fail;
  const entered = new Promise((resolve) => { reach = resolve; });
  const opened = new Promise((resolve, reject) => { open = resolve; fail = reject; });
  return { entered, reach, opened, open, fail, wait: () => { reach(); return opened; } };
}

/** A 200 response whose headers are in and whose body is held until released. */
function heldBody() {
  const held = gate();
  const stream = new ReadableStream({
    async pull(controller) {
      try {
        controller.enqueue(new TextEncoder().encode(await held.wait()));
        controller.close();
      } catch (error) {
        controller.error(error);
      }
    },
  }, { highWaterMark: 0 });
  return { held, response: new Response(stream, { status: 200 }) };
}

/** Observe immediately so a rejection is never unhandled while a gate is shut. */
const outcome = (promise) => promise.then((value) => ({ value }), (error) => ({ error }));
async function expectRefusal(result, status) {
  const { value, error } = await result;
  expect(value).toBeUndefined();
  expect(error).toMatchObject({ status });
  expect(error.message).toBe(status === 499 ? "Request aborted" : "Stale or missing billing epoch");
}

let sends;
let answer;
let dataDir;
let restoreFetch;
const proxyDispatcher = {};
const sentAuthorization = () => sends.map((send) => send.authorization);
const sentRoutes = () => sends.map((send) => send.route);

beforeEach(async () => {
  dataDir = await mkdtemp(path.join(tmpdir(), "minimax-epoch-race-"));
  vi.stubEnv("DATA_DIR", dataDir);
  m.epoch = "e1";
  m.getEpoch.mockReset().mockImplementation(async () => m.epoch);
  m.keys.clear(); m.scopes.clear();
  m.keys.set("key-a", { id: "id-a", key: "key-a", isActive: true });
  m.connections.mockReset();
  m.proxyPool.mockReset().mockResolvedValue(null);
  sends = [];
  answer = () => ok();
  restoreFetch = __setOriginalFetchForTesting(async (url, init) => {
    const send = {
      url: String(url),
      authorization: new Headers(init.headers).get("authorization"),
      route: init.dispatcher === proxyDispatcher ? "proxy" : "direct",
      signal: init.signal,
    };
    sends.push(send);
    return answer(send);
  });
  __setProxyDispatcherForTesting(PROXY_URL, proxyDispatcher);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(async () => {
  restoreFetch();
  __clearProxyDispatchersForTesting();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await rm(dataDir, { recursive: true, force: true });
});

const SERVICES = [
  ["shared voice list loader", ({ credentials = credentialsFor("conn-1"), signal } = {}) => loadMinimaxVoiceCatalog({
    provider: "minimax", credentials, connectionId: "conn-1", owner: keyA, billingEpoch: "e1", signal,
  })],
  ["speech voice authorization", ({ credentials = credentialsFor("conn-1"), signal } = {}) => authorizeMinimaxVoices({
    provider: "minimax", credentials, connectionId: "conn-1", owner: keyA, billingEpoch: "e1", signal,
    voiceIds: ["English_narrator"],
  })],
];

describe.each(SERVICES)("%s with a delayed system catalog", (_name, run) => {
  const onlyAdmittedSend = (route = "direct") => {
    expect(sends.map(({ url }) => url)).toEqual([CATALOG_URL]);
    expect(sentAuthorization()).toEqual([`Bearer ${SECRET}-conn-1`]);
    expect(sentRoutes()).toEqual([route]);
  };

  it.each([
    ["successful catalog", (held) => held.open(ok())],
    ["upstream 401", (held) => held.open(new Response(JSON.stringify({ message: "expired" }), { status: 401 }))],
    ["transport error", (held) => held.fail(new Error("socket hang up"))],
  ])("answers 499 when a %s arrives after the caller aborted", async (_late, settle) => {
    const held = gate();
    const controller = new AbortController();
    answer = () => held.wait();
    const result = outcome(run({ signal: controller.signal }));
    await held.entered;
    controller.abort();
    settle(held);
    await expectRefusal(result, 499);
    expect(sends[0].signal.aborted).toBe(true);
    onlyAdmittedSend();
  });

  it.each([
    ["the body still completes", (held) => held.open(catalogBody())],
    ["the body read fails", (held) => held.fail(new DOMException("aborted", "AbortError"))],
  ])("answers 499 when the caller aborts mid-body and %s", async (_late, settle) => {
    const { held, response } = heldBody();
    const controller = new AbortController();
    answer = () => response;
    const result = outcome(run({ signal: controller.signal }));
    await held.entered;
    controller.abort();
    settle(held);
    await expectRefusal(result, 499);
    onlyAdmittedSend();
  });

  it("refuses a body that completes after the epoch was retired, even with new-epoch grants", async () => {
    const { held, response } = heldBody();
    answer = () => response;
    const result = outcome(run());
    await held.entered;
    m.epoch = "e2";
    await own("clone-a", "id-a");
    await own("English_narrator", "id-a");
    held.open(catalogBody());
    await expectRefusal(result, 403);
    onlyAdmittedSend();
  });

  it.each([
    ["the caller aborts", (controller) => controller.abort(), 499],
    ["the epoch is retired", () => { m.epoch = "e2"; }, 403],
  ])("sends nothing when %s during the admission epoch read", async (_change, change, status) => {
    const held = gate();
    const controller = new AbortController();
    m.getEpoch.mockImplementationOnce(async () => { await held.wait(); return m.epoch; });
    const result = outcome(run({ signal: controller.signal }));
    await held.entered;
    change(controller);
    held.open();
    await expectRefusal(result, status);
    expect(sends).toEqual([]);
  });

  it.each([
    ["an AbortError", () => new DOMException("aborted", "AbortError")],
    ["a plain network error", () => new Error(`ECONNRESET via ${PROXY_URL}`)],
  ])("does not replay an aborted proxied read directly after %s", async (_name, failure) => {
    const held = gate();
    const controller = new AbortController();
    answer = ({ route }) => (route === "proxy" ? held.wait() : ok());
    const result = outcome(run({ credentials: credentialsFor("conn-1", proxied), signal: controller.signal }));
    await held.entered;
    controller.abort();
    held.fail(failure());
    await expectRefusal(result, 499);
    onlyAdmittedSend("proxy");
  });

  // Control for the case above: this non-strict proxy fixture does replay when
  // the caller is still there. The replay may not change credential, and a
  // retired epoch still releases nothing.
  it("keeps the admitted credential on a direct replay and still refuses a retired epoch", async () => {
    const held = gate();
    answer = ({ route }) => (route === "proxy" ? held.wait() : ok());
    const credentials = credentialsFor("conn-1", proxied);
    const result = outcome(run({ credentials }));
    await held.entered;
    m.epoch = "e2";
    held.fail(new Error("ECONNRESET"));
    await expectRefusal(result, 403);
    expect(sentRoutes()).toEqual(["proxy", "direct"]);
    expect(sentAuthorization()).toEqual(Array(2).fill(`Bearer ${SECRET}-conn-1`));
  });
});

describe("concurrent catalog reads settling out of order", () => {
  const holdPerAccount = () => {
    const held = { "conn-1": gate(), "conn-2": gate() };
    answer = ({ authorization }) => held[authorization.slice(`Bearer ${SECRET}-`.length)].wait();
    return held;
  };

  it("filters each late list by its own admitted owner and connection", async () => {
    await own("clone-a", "id-a", "conn-1");
    await own("clone-b", "id-b", "conn-2");
    await own("b-on-first", "id-b", "conn-1");
    await own("a-on-second", "id-a", "conn-2");
    const held = holdPerAccount();
    const load = (connectionId, owner) => loadMinimaxVoiceCatalog({
      provider: "minimax", credentials: credentialsFor(connectionId), connectionId, owner, billingEpoch: "e1",
    });
    const first = load("conn-1", keyA);
    const second = load("conn-2", keyB);
    await Promise.all([held["conn-1"].entered, held["conn-2"].entered]);

    // Both upstream answers name every voice and claim the first caller owns them.
    const claimed = (connectionId, ownerId) => ok(JSON.stringify({
      system_voice: [{ voice_id: "English_narrator" }],
      voice_cloning: ["clone-a", "clone-b", "b-on-first", "a-on-second"]
        .map((voice_id) => ({ voice_id, ownerId, connectionId, billingEpoch: "e1" })),
    }));
    held["conn-2"].open(claimed("conn-2", "id-b"));
    const secondList = await second;
    held["conn-1"].open(claimed("conn-1", "id-a"));
    const firstList = await first;

    const custom = (list) => list.byLang.Custom.voices.map((voice) => voice.id);
    expect(custom(firstList)).toEqual(["clone-a"]);
    expect(custom(secondList)).toEqual(["clone-b"]);
    expect(sentAuthorization().sort()).toEqual([`Bearer ${SECRET}-conn-1`, `Bearer ${SECRET}-conn-2`]);
  });

  it("never authorizes a voice from another account's system catalog", async () => {
    const held = holdPerAccount();
    const authorize = (connectionId, owner) => authorizeMinimaxVoices({
      provider: "minimax", credentials: credentialsFor(connectionId), connectionId, owner, billingEpoch: "e1",
      voiceIds: ["second-account-only"],
    });
    const first = outcome(authorize("conn-1", keyA));
    const second = outcome(authorize("conn-2", keyB));
    await Promise.all([held["conn-1"].entered, held["conn-2"].entered]);

    held["conn-2"].open(ok(catalogBody(["second-account-only"])));
    expect((await second).value).toMatchObject({ systemVoiceIds: ["second-account-only"] });
    held["conn-1"].open(ok(catalogBody(["English_narrator"])));
    expect((await first).error).toMatchObject({ status: 403, code: "voice_owner_unknown" });
    expect(sends).toHaveLength(2);
  });
});

describe("public /v1/audio/voices while the account selection is delayed", () => {
  const row = (id, extra = {}) => ({ id, provider: "minimax", isActive: true, apiKey: `${SECRET}-${id}`, providerSpecificData: {}, ...extra });
  const list = (signal) => GET(new Request("http://gateway.example/api/v1/audio/voices?provider=minimax", {
    headers: { host: "gateway.example", authorization: "Bearer key-a" }, signal,
  }));

  it("keeps the admitted owner and credential when the account is changed behind a pending read", async () => {
    await own("clone-a", "id-a", "conn-1");
    await own("clone-b", "id-b", "conn-1");
    await own("a-on-second", "id-a", "conn-2");
    const rows = [row("conn-1"), row("conn-2")];
    m.connections.mockImplementation(async () => [...rows]);
    const held = gate();
    answer = () => held.wait();
    const pending = list();
    await held.entered;

    // Rotate and reorder the accounts, move the key's scope, and re-point the secret.
    rows[0].apiKey = `${SECRET}-rotated`;
    rows[0].providerSpecificData = proxied;
    rows.reverse();
    m.scopes.set("id-a", ["conn-2"]);
    m.keys.set("key-a", { id: "id-b", key: "key-a", isActive: true });
    held.open(ok(catalogBody(["English_narrator"], ["clone-a", "clone-b", "a-on-second"])));

    const response = await pending;
    expect(response.status).toBe(200);
    expect((await response.json()).data.map((voice) => voice.id).sort()).toEqual(["English_narrator", "clone-a"]);
    expect(sentAuthorization()).toEqual([`Bearer ${SECRET}-conn-1`]);
    expect(sentRoutes()).toEqual(["direct"]);
    expect(m.connections).toHaveBeenCalledTimes(1);
  });

  const holdAccountLookup = (held) => {
    m.connections.mockImplementation(async () => { await held.wait(); return [row("conn-1")]; });
  };
  const holdProxyPoolLookup = (held) => {
    m.connections.mockResolvedValue([row("conn-1", { providerSpecificData: { proxyPoolId: "pool-1" } })]);
    m.proxyPool.mockImplementation(async () => { await held.wait(); return { id: "pool-1", isActive: true, proxyUrl: PROXY_URL }; });
  };

  it.each([
    ["account lookup", "aborts", holdAccountLookup, (controller) => controller.abort(), 499, "Request aborted"],
    ["proxy pool lookup", "aborts", holdProxyPoolLookup, (controller) => controller.abort(), 499, "Request aborted"],
    ["proxy pool lookup", "loses its epoch", holdProxyPoolLookup, () => { m.epoch = "e2"; }, 403, "Stale or missing billing epoch"],
  ])("sends nothing when, during a pending %s, the request %s", async (_where, _what, hold, change, status, message) => {
    const held = gate();
    const controller = new AbortController();
    hold(held);
    const pending = list(controller.signal);
    await held.entered;
    change(controller);
    held.open();

    const response = await pending;
    expect(response.status).toBe(status);
    const text = await response.text();
    expect(text).not.toContain(SECRET);
    expect(text).not.toContain("proxy-pass");
    expect(JSON.parse(text).error.message).toBe(message);
    expect(sends).toEqual([]);
  });
});
