/**
 * #2034: whole cookie plus chunks, end to end and offline.
 *
 * `buildNextAuthSessionCookie` drops the unchunked NextAuth cookie as soon as any `.N` chunk is
 * present, so a whole cookie never covers for a broken chunk set. These cases run the shipped
 * extension capture against a fake browser profile, the real pairing and import route handlers,
 * an isolated SQLite data directory and the real `buildNextAuthSessionCookie`, and check that the
 * stored, effective cookie is the full intended session, or that nothing is sent at all.
 *
 * Every value is synthetic. Outbound `fetch` throws; the extension's one POST goes straight into
 * the import route handler. Offline limit: a missing final chunk with no higher index present
 * cannot be told apart from a complete set.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MESSAGES, confirmationFor, describePlan, prepareCapture, runCapture } from "../../extensions/provider-cookie-capture/capture.js";
import { MAX_COOKIES } from "../../extensions/provider-cookie-capture/providers.js";
import { buildNextAuthSessionCookie } from "../../src/lib/providers/webCookieAuth.js";
import { disposeLoadedRequestDetailsRepo } from "../utils/requestDetailsCleanup.js";

vi.mock("@/dashboardGuard", async (original) => ({
  ...(await original()), canAccessManagementApi: async () => true,
  canManageAccessConfig: async () => true, isOperatorRequest: async () => true,
}));
vi.mock("node-machine-id", () => ({ machineIdSync: () => "synthetic-whole-chunk-machine" }));

const DASHBOARD = "https://dashboard.example";
const ENDPOINT = `${DASHBOARD}/api/providers/cookie-import`;
const BASE = "__Secure-next-auth.session-token";
const ARENA = "arena-auth-prod-v1";
const WHOLE = "synthetic-whole-stale";
const OTHER = "synthetic-whole-other-account";
const PROXY = "http://proxy-whole.invalid:8080";
const NEXTAUTH = [
  ["chatgpt-web", "https://chatgpt.com", "chatgpt.com"],
  ["chatgpt-web-codex", "https://chatgpt.com", "chatgpt.com"],
  ["perplexity-web", "https://www.perplexity.ai", "www.perplexity.ai"],
];
const chunk = (index, base = BASE) => `${base}.${index}`;
const chunkNames = (count, base = BASE) => Array.from({ length: count }, (_, index) => chunk(index, base));
const piece = (index) => `synthetic-piece-${index}`;
const allReads = (base = BASE) => [base, ...chunkNames(MAX_COOKIES + 1, base)];
const SECRET_RE = /synthetic-(whole|piece|orphan)/;

let root, db, pairingRoute, importRoute, clearPairings, logs;
let secrets = [];

const request = (url, body, headers = {}) => new NextRequest(url, {
  method: "POST", headers: { "content-type": "application/json", host: new URL(url).host, origin: DASHBOARD, ...headers }, body: JSON.stringify(body),
});
async function mint(provider, target) {
  const response = await pairingRoute.POST(request(`${ENDPOINT}/pairing`, { provider, ...target }));
  const payload = await response.json();
  expect(response.status, payload.error).toBe(201);
  secrets.push(payload.pairing.token);
  return payload.pairing;
}
const submit = (pairing, cookies) => importRoute.POST(request(ENDPOINT, {
  provider: pairing.provider, origin: pairing.contract.origin, cookies,
  ...(pairing.action === "update" ? { connectionId: pairing.connectionId } : {}),
}, { [pairing.header]: pairing.token }));
const rows = (provider) => db.getProviderConnections(provider ? { provider } : {});
const apiKeyOf = async (id) => (await db.getProviderConnectionById(id)).apiKey;

/**
 * Real capture against a fake browser profile with one jar per cookie store.
 * Records every exact-name read; enumeration throws.
 */
async function capture(pairing, jars, { host, tabStore = "tab-store" } = {}) {
  const held = new Set();
  const reads = [];
  const keys = (q) => [...(q.permissions ?? []), ...(q.origins ?? [])];
  const origin = pairing.contract.origin;
  const fill = (c) => ({ domain: host, secure: true, ...c });
  const chrome = {
    tabs: { query: async () => [{ id: 7, url: `${origin}/` }], get: async () => ({ id: 7, url: `${origin}/` }) },
    permissions: {
      contains: async (q) => keys(q).every((k) => held.has(k)),
      request: async (q) => { keys(q).forEach((k) => held.add(k)); return true; },
      remove: async (q) => { keys(q).forEach((k) => held.delete(k)); return true; },
    },
    cookies: {
      getAllCookieStores: async () => Object.keys(jars).map((id) => ({ id, tabIds: id === tabStore ? [7] : [9] })),
      get: async ({ name, storeId, url }) => {
        expect(url).toBe(`${origin}/`);
        reads.push({ name, storeId });
        const found = (jars[storeId] ?? []).find((c) => c.name === name);
        return found ? { storeId, ...fill(found) } : null;
      },
      getAll: async () => { throw new Error("chunked families use exact-name reads only"); },
    },
  };
  const fetch = vi.fn(async (url, init) => importRoute.POST(new NextRequest(url, init)));
  const prepared = await prepareCapture({ chrome, text: JSON.stringify(pairing) });
  expect(prepared.ok).toBe(true);
  const result = await runCapture({ chrome, fetch, plan: prepared.plan, confirmed: confirmationFor(prepared.plan) });
  // Every grant is given back, and nothing the user sees carries a value or the secret.
  expect(held.size).toBe(0);
  expect(JSON.stringify([result, describePlan(prepared.plan)])).not.toMatch(SECRET_RE);
  expect(JSON.stringify(result)).not.toContain(pairing.token);
  expect(reads.every((q) => q.storeId === tabStore)).toBe(true);
  const sent = fetch.mock.calls.map(([, init]) => JSON.parse(init.body));
  return { result, fetch, sent, reads: reads.map((q) => q.name) };
}

const whole = (value = WHOLE, base = BASE) => ({ name: base, value });
const chunks = (indexes, base = BASE) => indexes.map((index) => ({ name: chunk(index, base), value: piece(index) }));
const header = (indexes, base = BASE) => indexes.map((index) => `${chunk(index, base)}=${piece(index)}`).join("; ");
const range = (count) => Array.from({ length: count }, (_, index) => index);

beforeEach(async () => {
  secrets = [];
  logs = ["log", "info", "warn", "error", "debug"].map((name) => vi.spyOn(console, name).mockImplementation(() => {}));
  root = fs.mkdtempSync(path.join(os.tmpdir(), "whole-chunk-integrity-"));
  vi.stubEnv("HOME", path.join(root, "home"));
  vi.stubEnv("DATA_DIR", path.join(root, "data"));
  vi.stubEnv("DURINDOOR_DATABASE_ENGINE", "sqlite");
  vi.stubEnv("BASE_URL", DASHBOARD);
  vi.stubEnv("DURINDOOR_WEB_LOGIN_ORIGIN", "https://login.example");
  fs.mkdirSync(process.env.HOME, { recursive: true });
  delete global._dbAdapter;
  vi.resetModules();
  db = await import("@/lib/db/index.js");
  pairingRoute = await import("../../src/app/api/providers/cookie-import/pairing/route.js");
  importRoute = await import("../../src/app/api/providers/cookie-import/route.js");
  ({ clearPairings } = await import("../../src/lib/providers/cookieImport/pairing.js"));
  clearPairings();
  vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("unexpected outbound network"); }));
});
afterEach(async () => {
  clearPairings?.();
  await disposeLoadedRequestDetailsRepo();
  await global._dbAdapter?.instance?.close?.();
  delete global._dbAdapter;
  // Redaction: no session value or pairing secret ever reaches a log line.
  const output = JSON.stringify(logs.flatMap((spy) => spy.mock.calls));
  expect(output).not.toMatch(SECRET_RE);
  for (const value of secrets) expect(output).not.toContain(value);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  fs.rmSync(root, { recursive: true, force: true });
});

describe.each(NEXTAUTH)("%s: whole cookie beside a broken chunk set", (provider, _origin, host) => {
  it.each([
    ["a hole at .1 (.0 + .2)", [0, 2], 3],
    ["a hole at .0 (.1 only)", [1], 2],
    ["a late chunk after a long hole (.0 + .15)", [0, 15], 16],
    ["seventeen chunks (.0..16)", range(MAX_COOKIES + 1), 17],
    ["the .16 sentinel alone", [MAX_COOKIES], 17],
  ])("refuses %s before any POST or storage write", async (_label, indexes, chunkReads) => {
    // The whole cookie is valid on its own, yet a stored chunk would replace it: never send partial chunks.
    const pairing = await mint(provider, { action: "create", name: "refused" });
    const { result, fetch, reads } = await capture(pairing, { "tab-store": [whole(), ...chunks(indexes)] }, { host });
    expect(result).toEqual({ ok: false, code: "incomplete_cookies", message: MESSAGES.incomplete_cookies });
    expect(fetch).not.toHaveBeenCalled();
    expect(globalThis.fetch).not.toHaveBeenCalled();
    // Bounded exact-name reads: the whole name, then canonical chunks up to the first anomaly.
    expect(reads).toEqual([BASE, ...chunkNames(chunkReads)]);
    expect(reads.length).toBeLessThanOrEqual(MAX_COOKIES + 2);
    expect(await rows()).toEqual([]);
    // The pairing was not spent, so the operator can retry after signing in again.
    expect((await submit(pairing, [whole()])).status).toBe(201);
  });
});

describe.each(NEXTAUTH)("%s: complete sessions store the full effective cookie", (provider, _origin, host) => {
  it("keeps a whole-only session and still checks every canonical chunk name", async () => {
    const { result, sent, reads } = await capture(await mint(provider, { action: "create", name: "whole" }), { "tab-store": [whole()] }, { host });
    expect(result).toMatchObject({ ok: true, action: "create", cookieCount: 1 });
    expect(reads).toEqual(allReads());
    expect(sent[0].cookies.map((c) => c.name)).toEqual([BASE]);
    const apiKey = await apiKeyOf(result.connection.id);
    expect(apiKey).toBe(`${BASE}=${WHOLE}`);
    expect(buildNextAuthSessionCookie(apiKey)).toBe(`${BASE}=${WHOLE}`);
  });

  it("sends a stale whole cookie with its two contiguous chunks; the chunks are the effective session", async () => {
    const { result, sent, reads } = await capture(await mint(provider, { action: "create", name: "both" }), { "tab-store": [whole(), ...chunks([1, 0])] }, { host });
    expect(result).toMatchObject({ ok: true, cookieCount: 3 });
    expect(reads).toEqual(allReads());
    expect(sent[0].cookies.map((c) => c.name)).toEqual([BASE, ...chunkNames(2)]);
    const apiKey = await apiKeyOf(result.connection.id);
    expect(apiKey).toBe(header([0, 1]));
    expect(buildNextAuthSessionCookie(apiKey)).toBe(header([0, 1]));
    expect(buildNextAuthSessionCookie(apiKey)).not.toContain(WHOLE);
  });

  it("does not truncate sixteen chunks beside a whole cookie: the superseded whole copy is left out", async () => {
    const { result, sent, reads } = await capture(await mint(provider, { action: "create", name: "sixteen" }), { "tab-store": [whole(), ...chunks(range(MAX_COOKIES))] }, { host });
    expect(result).toMatchObject({ ok: true, cookieCount: MAX_COOKIES });
    expect(reads).toEqual(allReads());
    expect(sent).toHaveLength(1);
    expect(sent[0].cookies.map((c) => c.name)).toEqual(chunkNames(MAX_COOKIES));
    const apiKey = await apiKeyOf(result.connection.id);
    // Exactly what the real NextAuth builder would produce from the browser's whole jar.
    const browserJar = [`${BASE}=${WHOLE}`, header(range(MAX_COOKIES))].join("; ");
    expect(buildNextAuthSessionCookie(apiKey)).toBe(buildNextAuthSessionCookie(browserJar));
    expect(buildNextAuthSessionCookie(apiKey)).toBe(header(range(MAX_COOKIES)));
  });

  it("refuses sixteen chunks that do not fit the 32 KiB body even without the whole copy", async () => {
    const big = range(MAX_COOKIES).map((index) => ({ name: chunk(index), value: `synthetic-piece-${"x".repeat(2100)}` }));
    const { result, fetch } = await capture(await mint(provider, { action: "create", name: "large" }), { "tab-store": [whole(), ...big] }, { host });
    expect(result.ok).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
    expect(await rows()).toEqual([]);
  });
});

describe("cookie metadata is still checked beside a whole cookie", () => {
  const pairWeb = () => mint("chatgpt-web", { action: "create", name: "meta" });

  it("treats an insecure or foreign chunk as absent, so a later chunk is a hole", async () => {
    for (const bad of [{ secure: false }, { domain: "auth.openai.com" }]) {
      const jar = [whole(), ...chunks([0]), { name: chunk(1), value: piece(1), ...bad }, ...chunks([2])];
      const { result, fetch } = await capture(await pairWeb(), { "tab-store": jar }, { host: "chatgpt.com" });
      expect(result).toMatchObject({ ok: false, code: "incomplete_cookies" });
      expect(fetch).not.toHaveBeenCalled();
    }
    expect(await rows()).toEqual([]);
  });

  it("keeps the whole cookie alone when its only chunk is insecure", async () => {
    const jar = [whole(), { name: chunk(0), value: piece(0), secure: false }];
    const { result, sent } = await capture(await pairWeb(), { "tab-store": jar }, { host: "chatgpt.com" });
    expect(result).toMatchObject({ ok: true, cookieCount: 1 });
    expect(sent[0].cookies.map((c) => c.name)).toEqual([BASE]);
    expect(buildNextAuthSessionCookie(await apiKeyOf(result.connection.id))).toBe(`${BASE}=${WHOLE}`);
  });

  it("lets the server refuse an expired chunk without storing anything", async () => {
    const jar = [whole(), ...chunks([0]), { name: chunk(1), value: piece(1), expirationDate: 1 }];
    const { result, fetch } = await capture(await pairWeb(), { "tab-store": jar }, { host: "chatgpt.com" });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ ok: false, code: "rejected" });
    expect(await rows()).toEqual([]);
  });
});

describe("store, account and update isolation", () => {
  it("never falls back to another store's complete session when the tab's own set is broken", async () => {
    const jars = {
      "other-store": [whole(OTHER), ...chunks([0, 1])],
      "tab-store": [whole(), ...chunks([0, 2])],
    };
    const { result, fetch } = await capture(await mint("chatgpt-web", { action: "create", name: "tab" }), jars, { host: "chatgpt.com" });
    expect(result).toMatchObject({ ok: false, code: "incomplete_cookies" });
    expect(fetch).not.toHaveBeenCalled();
    expect(await rows()).toEqual([]);
  });

  it("updates only the paired connection, keeps its proxy, and leaves the sibling account alone", async () => {
    const first = await capture(await mint("chatgpt-web", { action: "create", name: "Account A" }), { "tab-store": [whole(OTHER)] }, { host: "chatgpt.com" });
    const second = await capture(await mint("chatgpt-web", { action: "create", name: "Account B" }), { "tab-store": [whole(), ...chunks([0, 1])] }, { host: "chatgpt.com" });
    const [a, b] = [first.result.connection.id, second.result.connection.id];
    const pool = await db.createProxyPool({ name: "Synthetic B", proxyUrl: PROXY, strictProxy: true });
    await db.updateProviderConnection(b, { proxyPoolId: pool.id, priority: 1 });

    // A broken update is refused and leaves the stored session as it was.
    const broken = await capture(await mint("chatgpt-web", { action: "update", connectionId: b }), { "tab-store": [whole(), ...chunks([0, 2])] }, { host: "chatgpt.com" });
    expect(broken.result).toMatchObject({ ok: false, code: "incomplete_cookies" });
    expect(await apiKeyOf(b)).toBe(header([0, 1]));

    const updated = await capture(await mint("chatgpt-web", { action: "update", connectionId: b }), { "tab-store": [whole(), ...chunks(range(MAX_COOKIES))] }, { host: "chatgpt.com" });
    expect(updated.result).toMatchObject({ ok: true, action: "update", cookieCount: MAX_COOKIES });
    expect(updated.sent[0].connectionId).toBe(b);
    const stored = await db.getProviderConnectionById(b);
    expect(buildNextAuthSessionCookie(stored.apiKey)).toBe(header(range(MAX_COOKIES)));
    expect(stored).toMatchObject({ name: "Account B", proxyPoolId: pool.id, priority: 1 });
    expect(await apiKeyOf(a)).toBe(`${BASE}=${OTHER}`);
    expect(await rows("chatgpt-web")).toHaveLength(2);
  });
});

describe("Arena keeps its first-gap chunk reading, without truncation at the ceiling", () => {
  const capArena = async (name, jar) => capture(await mint("lmarena", { action: "create", name }), { "tab-store": jar }, { host: "arena.ai" });

  it("sends sixteen contiguous chunks beside the whole cookie and checks the .16 sentinel", async () => {
    const { result, sent, reads } = await capArena("sixteen", [whole(WHOLE, ARENA), ...chunks(range(MAX_COOKIES), ARENA)]);
    expect(result).toMatchObject({ ok: true, cookieCount: MAX_COOKIES });
    expect(reads).toEqual(allReads(ARENA));
    expect(sent[0].cookies.map((c) => c.name)).toEqual(chunkNames(MAX_COOKIES, ARENA));
    expect(await apiKeyOf(result.connection.id)).toBe(header(range(MAX_COOKIES), ARENA));
  });

  it("refuses seventeen contiguous chunks beside the whole cookie", async () => {
    const { result, fetch } = await capArena("seventeen", [whole(WHOLE, ARENA), ...chunks(range(MAX_COOKIES + 1), ARENA)]);
    expect(result).toMatchObject({ ok: false, code: "incomplete_cookies" });
    expect(fetch).not.toHaveBeenCalled();
    expect(await rows()).toEqual([]);
  });

  it("still stops at the first gap beside the whole cookie", async () => {
    const jar = [whole(WHOLE, ARENA), ...chunks([0, 1], ARENA), { name: chunk(3, ARENA), value: "synthetic-orphan" }];
    const { result, sent, reads } = await capArena("gap", jar);
    expect(result).toMatchObject({ ok: true, cookieCount: 3 });
    expect(reads).toEqual([ARENA, ...chunkNames(3, ARENA)]);
    expect(JSON.stringify(sent)).not.toContain("synthetic-orphan");
    expect(await apiKeyOf(result.connection.id)).toBe(header([0, 1], ARENA));
  });
});
