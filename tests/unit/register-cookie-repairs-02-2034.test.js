/**
 * #2034 register-cookie-repairs-02: source-backed Z.ai Web and MaxAI session activation.
 *
 * Real: the registry entries, the extension capture core, the pairing, import, provider create,
 * Edit and connection-test routes, isolated SQLite with at-rest encryption, API-key admission,
 * account and proxy selection, the public OpenAI (`/v1/chat/completions`) and Anthropic
 * (`/v1/messages`) routes, chatCore, the zai-web and MaxAI executors, and the staged MaxAI
 * session normalizer and renewal helper. Mocked: management authority (a request marker), the
 * `chrome` namespace, the proxy reachability check and the outbound transport (`proxyAwareFetch`);
 * global fetch refuses every call. Every token, proof, key and signing value is synthetic.
 *
 * Nothing here shows that chat.z.ai or MaxAI accepts these requests, that the live Local Storage
 * item holds this token shape, or that a CAPTCHA proof is valid. The replies are fixtures.
 */
import "../translator/registerAll.js";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { disposeLoadedRequestDetailsRepo } from "../utils/requestDetailsCleanup.js";

const boundary = await vi.hoisted(async () => {
  const fs = await import("node:fs");
  const os = await import("node:os");
  const path = await import("node:path");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "register-cookie-repairs-02-"));
  const savedEnv = { ...process.env };
  fs.mkdirSync(path.join(root, "home"));
  Object.assign(process.env, { DATA_DIR: path.join(root, "data"), HOME: path.join(root, "home"), DURINDOOR_DATABASE_ENGINE: "sqlite" });
  for (const key of ["DURINDOOR_PG_URL", "DURINDOOR_PG_SSLMODE", "DURINDOOR_DATABASE_ENV_SOURCE_JSON"]) delete process.env[key];
  const realFetch = globalThis.fetch;
  const refuse = async (url) => { throw new Error(`closed boundary: unexpected global fetch ${url}`); };
  globalThis.fetch = refuse;
  return { root, savedEnv, realFetch, refuse, send: null };
});

vi.mock("node-machine-id", () => ({ machineIdSync: () => "synthetic-rcr02-machine" }));
vi.mock("open-sse/utils/proxyFetch.js", async (original) => ({ ...(await original()), proxyAwareFetch: (...args) => boundary.send(...args) }));
vi.mock("@/lib/network/proxyTest", () => ({ testProxyUrl: async () => ({ ok: true, status: 200 }) }));
vi.mock("@/dashboardGuard", async (original) => {
  const marked = async (request) => request?.headers?.get?.("x-test-operator") === "yes";
  return { ...(await original()), canAccessManagementApi: marked, canManageAccessConfig: marked, isOperatorRequest: marked, hasExactRequestOrigin: async () => true };
});

const DASHBOARD = "https://dashboard.example";
const ZAI = "https://chat.z.ai";
const ZAI_NEW_CHAT = `${ZAI}/api/v1/chats/new`;
const ZAI_COMPLETIONS = "/api/v2/chat/completions";
const MAXAI_CHAT = "https://api.maxai.me/gpt/cwc/chat";
const MAXAI_CONFIG = "https://api.maxai.me/models/get_config";
const MAXAI_REFRESH = "https://api.maxai.me/oauth/refresh_access_token";
const SIGNING = { hmacKey: "1a".repeat(32), aesKey: "2b".repeat(32), appVersion: "webpage_9.8.7", ctxKey: "3c".repeat(20) };
const PROXY_A = "http://proxy-alpha.invalid:8080";
const PROXY_B = "http://proxy-bravo.invalid:8080";

let api, db, clientKey, logs, secrets, calls, zaiCompletion, refreshReply;

const b64 = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
const now = () => Math.floor(Date.now() / 1000);
const remember = (value) => { secrets.add(value); return value; };
/** Unsigned synthetic Z.ai JWT shape; the executor reads only its `id` claim. */
const zaiToken = (label) => remember(`${b64({ alg: "none" })}.${b64({ id: `synthetic-zai-user-${label}` })}.synthetic-zai-sig-${label}`);
const proof = (label) => remember(`synthetic-zai-proof-${label}`);
/** Unsigned synthetic MaxAI JWT; `exp` is omitted when null. */
const maxaiJwt = (label, user, exp) => remember(`${b64({ alg: "none" })}.${b64({ sub: user, ...(exp === null ? null : { exp }) })}.synthetic-maxai-sig-${label}`);
function maxaiSession(label, { exp = now() + 86_400, refresh = true } = {}) {
  const userId = `synthetic-maxai-user-${label}`;
  const session = { accessToken: maxaiJwt(label, userId, exp), deviceId: `synthetic-maxai-device-${label}`, userId };
  if (refresh) session.refreshToken = remember(`synthetic-maxai-refresh-${label}`);
  return session;
}

// ---------- outbound fixtures ----------

const zaiAnswer = () => new Response('data: {"data":{"phase":"answer","delta_content":"synthetic zai answer"}}\n\ndata: [DONE]\n\n', { headers: { "content-type": "text/event-stream" } });
const maxaiAnswer = () => new Response(`data: ${JSON.stringify({ text: "synthetic maxai answer" })}\n\ndata: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } });

async function outbound(url, init = {}, route) {
  const target = new URL(String(url));
  const headers = new Headers(init.headers);
  const call = { url: String(url), target, init, route, bearer: headers.get("authorization")?.replace(/^Bearer /, "") ?? null, headers };
  calls.push(call);
  if (String(url) === ZAI_NEW_CHAT) return Response.json({ id: "synthetic-chat" });
  if (target.origin === ZAI && target.pathname === ZAI_COMPLETIONS) return zaiCompletion(call);
  if (String(url) === MAXAI_REFRESH) return refreshReply(call);
  if (String(url) === MAXAI_CHAT) return maxaiAnswer();
  if (String(url) === MAXAI_CONFIG) return Response.json({});
  throw new Error(`closed boundary: unexpected ${url}`);
}
const zaiCalls = () => calls.filter((call) => call.target.origin === ZAI);
const zaiCompletionCalls = () => calls.filter((call) => call.target.pathname === ZAI_COMPLETIONS);
const urls = () => calls.map((call) => call.url.split("?")[0]);

/** Open the CryptoJS "Salted__" X-Authorization envelope with OpenSSL itself. */
const openSignature = (headers) => JSON.parse(execFileSync("openssl",
  ["enc", "-d", "-aes-256-cbc", "-md", "md5", "-base64", "-A", "-pass", `pass:${SIGNING.aesKey}`],
  { input: headers.get("x-authorization"), stdio: ["pipe", "pipe", "ignore"] }).toString("utf8"));

// ---------- routes ----------

const dashboard = (url, { method = "POST", body, operator = true, headers = {} } = {}) => new api.NextRequest(`${DASHBOARD}${url}`, {
  method,
  headers: { "content-type": "application/json", origin: DASHBOARD, ...(operator ? { "x-test-operator": "yes" } : null), ...headers },
  body: body === undefined ? undefined : JSON.stringify(body),
});
const params = (id) => ({ params: Promise.resolve({ id }) });
const createConnection = (body) => api.providers.POST(dashboard("/api/providers", { body }));
const edit = (id, body) => api.provider.PUT(dashboard(`/api/providers/${id}`, { method: "PUT", body }), params(id));
const detail = (id) => api.provider.GET(dashboard(`/api/providers/${id}`, { method: "GET" }), params(id));
const list = () => api.providers.GET(dashboard("/api/providers", { method: "GET" }));
const stored = (id) => api.localDb.getProviderConnectionById(id);

async function pairing(provider, target) {
  const response = await api.pair(dashboard("/api/providers/cookie-import/pairing", { body: { provider, ...target } }));
  expect(response.status).toBe(201);
  const { pairing: minted } = await response.json();
  remember(minted.token);
  return minted;
}
const submitImport = (minted, body) => api.importCookies(dashboard("/api/providers/cookie-import", { body, operator: false, headers: { [minted.header]: minted.token } }));
const fieldsOf = (target) => (target.action === "create" ? { name: target.name } : { connectionId: target.connectionId });
async function importZaiToken(value, target) {
  const minted = await pairing("zai-web", target);
  return submitImport(minted, { provider: "zai-web", origin: ZAI, localStorage: { token: value }, ...fieldsOf(target) });
}
async function zaiAccount(name, value) {
  const response = await importZaiToken(value, { action: "create", name });
  expect(response.status).toBe(201);
  return (await response.json()).connection;
}
async function bindPool(id, proxyUrl) {
  const pool = await api.pools.createProxyPool({ name: `synthetic-${id}`, proxyUrl, strictProxy: true });
  const row = await stored(id);
  await api.localDb.updateProviderConnection(id, { providerSpecificData: { ...row.providerSpecificData, proxyPoolId: pool.id } });
  return pool.id;
}

/** Public gateway call with the admitted client key, optionally pinned to one connection. */
async function gateway(route, body, { connectionId, signal } = {}) {
  const response = await api[route](new Request(`http://gateway.invalid/v1/${route === "chat" ? "chat/completions" : "messages"}`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${clientKey}`, ...(connectionId ? { "x-connection-id": connectionId } : null) },
    body: JSON.stringify(body),
    signal,
  }));
  const text = await response.text();
  // Let fire-and-forget usage bookkeeping finish before the next step reads or clears rows.
  await new Promise((resolve) => setTimeout(resolve, 40));
  return { status: response.status, text };
}
const openaiBody = (model, extra = {}) => ({ model, stream: false, messages: [{ role: "user", content: "synthetic prompt" }], ...extra });
const anthropicBody = (model, extra = {}) => ({ model, max_tokens: 64, stream: false, messages: [{ role: "user", content: "synthetic prompt" }], ...extra });

// ---------- extension ----------

function browser({ pageStorage = {}, jar = [] } = {}) {
  const tab = { id: 7, url: `${ZAI}/` };
  const granted = new Set();
  const asked = ({ permissions = [], origins = [] }) => [...permissions, ...origins];
  return {
    tabs: { query: vi.fn(async () => [tab]), get: vi.fn(async () => tab) },
    permissions: {
      contains: vi.fn(async (query) => asked(query).every((item) => granted.has(item))),
      request: vi.fn(async (query) => { for (const item of asked(query)) granted.add(item); return true; }),
      remove: vi.fn(async (query) => { for (const item of asked(query)) granted.delete(item); return true; }),
    },
    cookies: {
      getAllCookieStores: vi.fn(async () => [{ id: "store-tab", tabIds: [tab.id] }]),
      get: vi.fn(async ({ name }) => jar.find((cookie) => cookie.name === name) ?? null),
      getAll: vi.fn(async () => { throw new Error("must not enumerate cookies"); }),
    },
    scripting: { executeScript: vi.fn(async () => [{ frameId: 0, result: pageStorage }]) },
  };
}
async function capture(minted, chrome) {
  const send = vi.fn((url, init) => api.importCookies(new api.NextRequest(url, { method: init.method, headers: { ...init.headers, origin: "chrome-extension://synthetic" }, body: init.body })));
  const prepared = await api.prepareCapture({ chrome, text: JSON.stringify({ pairing: minted }) });
  if (!prepared.ok) return { prepared, send };
  const result = await api.runCapture({ chrome, fetch: send, plan: prepared.plan, confirmed: api.confirmationFor(prepared.plan) });
  return { prepared, result, send };
}

// ---------- leak scan ----------

function expectNoSecretLeak(...extra) {
  const output = logs.map((spy) => spy.mock.calls.map((args) => args.map((arg) => (arg instanceof Error ? `${arg.message} ${arg.stack}` : JSON.stringify(arg))).join(" ")).join("\n")).join("\n");
  const tables = db.all("SELECT name FROM sqlite_master WHERE type = 'table'");
  const dump = JSON.stringify(tables.map(({ name }) => db.all(`SELECT * FROM "${name}"`)));
  for (const secret of secrets) {
    expect(output).not.toContain(secret);
    expect(dump).not.toContain(secret);
    for (const text of extra) expect(text).not.toContain(secret);
  }
  return { output, dump };
}

beforeAll(async () => {
  api = {
    localDb: await import("@/lib/localDb"),
    pools: await import("@/lib/db/repos/proxyPoolsRepo.js"),
    keys: await import("@/lib/db/repos/apiKeysRepo.js"),
    settings: await import("@/lib/db/repos/settingsRepo.js"),
    pairings: await import("@/lib/providers/cookieImport/pairing.js"),
    pair: (await import("@/app/api/providers/cookie-import/pairing/route.js")).POST,
    importCookies: (await import("@/app/api/providers/cookie-import/route.js")).POST,
    providers: await import("@/app/api/providers/route.js"),
    provider: await import("@/app/api/providers/[id]/route.js"),
    test: (await import("@/app/api/providers/[id]/test/route.js")).POST,
    chat: (await import("@/app/api/v1/chat/completions/route.js")).POST,
    messages: (await import("@/app/api/v1/messages/route.js")).POST,
    NextRequest: (await import("next/server")).NextRequest,
    MaxaiExecutor: (await import("../../open-sse/executors/maxai.js")).MaxaiExecutor,
    ...(await import("../../extensions/provider-cookie-capture/capture.js")),
  };
  await (await import("@/lib/db/index.js")).initDb();
  db = await (await import("@/lib/db/driver.js")).getAdapter();
  await api.settings.updateSettings({ requireApiKey: true });
  clientKey = (await api.keys.createApiKey("synthetic admitted client", "synthetic-rcr02-machine")).key;
}, 120_000);

vi.setConfig({ testTimeout: 60_000 });

beforeEach(async () => {
  for (const connection of await api.localDb.getProviderConnections()) await api.localDb.deleteProviderConnection(connection.id);
  api.pairings.clearPairings();
  vi.stubEnv("BASE_URL", DASHBOARD);
  vi.stubEnv("NEXT_PUBLIC_BASE_URL", "");
  secrets = new Set();
  calls = [];
  zaiCompletion = zaiAnswer;
  refreshReply = () => { throw new Error("closed boundary: no renewal expected"); };
  boundary.send = outbound;
  vi.stubGlobal("fetch", boundary.refuse);
  logs = ["log", "info", "warn", "error", "debug"].map((method) => vi.spyOn(console, method).mockImplementation(() => {}));
});

afterEach(() => {
  for (const spy of logs) spy.mockRestore();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

afterAll(async () => {
  await disposeLoadedRequestDetailsRepo();
  await global._dbAdapter?.instance?.close?.();
  delete global._dbAdapter;
  globalThis.fetch = boundary.realFetch;
  for (const key of Object.keys(process.env)) if (!(key in boundary.savedEnv)) delete process.env[key];
  Object.assign(process.env, boundary.savedEnv);
  fs.rmSync(boundary.root, { recursive: true, force: true });
});

// ======================================================================================
// Z.ai Web
// ======================================================================================

describe("Z.ai Web: the Local Storage token through capture, storage and the public routes", () => {
  it("captures only the token item into encrypted storage, and both OpenAI modes dispatch it on its own proxy with the supplied proof", async () => {
    const value = zaiToken("capture");
    const cookieCopy = zaiToken("cookie-copy");
    const minted = await pairing("zai-web", { action: "create", name: "captured" });
    expect(minted.contract).toEqual({ origin: ZAI, cookieNames: [], cookiePrefixes: [], localStorageKeys: ["token"] });
    const chrome = browser({ pageStorage: { token: value }, jar: [{ name: "token", value: cookieCopy, domain: "chat.z.ai", secure: true }] });
    const { result, send } = await capture(minted, chrome);
    expect(result).toMatchObject({ ok: true, action: "create", cookieCount: 0, localStorageCount: 1 });
    expect(chrome.cookies.get).not.toHaveBeenCalled();
    expect(JSON.parse(send.mock.calls[0][1].body)).toEqual({ provider: "zai-web", origin: ZAI, localStorage: { token: value } });

    const { id } = result.connection;
    const row = await stored(id);
    expect(row).toMatchObject({ provider: "zai-web", authType: "cookie", providerSpecificData: { token: value } });
    expect(row.apiKey || null).toBeNull();
    const poolId = await bindPool(id, PROXY_A);

    for (const stream of [false, true]) {
      calls = [];
      const supplied = proof(`openai-${stream}`);
      const response = await gateway("chat", openaiBody("zw/glm-5.3", { stream, captcha_verify_param: supplied }), { connectionId: id });
      expect(response.status).toBe(200);
      expect(response.text).toContain("synthetic zai answer");
      if (stream) expect(response.text).toContain("[DONE]");
      expect(urls()).toEqual([ZAI_NEW_CHAT, `${ZAI}${ZAI_COMPLETIONS}`]);
      for (const call of calls) {
        expect(call.bearer).toBe(value);
        expect(call.route).toMatchObject({ connectionProxyEnabled: true, connectionProxyUrl: PROXY_A, connectionProxyPoolId: poolId, strictProxy: true });
        expect(call.init.redirect).toBe("manual");
      }
      const [completion] = zaiCompletionCalls();
      expect(JSON.parse(completion.init.body).captcha_verify_param).toBe(supplied);
      expect(completion.url).not.toContain(supplied);
      expect(calls[0].init.body).not.toContain(supplied);
      expect(completion.url).not.toContain(cookieCopy);
    }
    const listed = await (await list()).text();
    expect(listed).toContain(id);
    expectNoSecretLeak(listed, await (await detail(id)).text());
  });

  it("serves Anthropic Messages from a stored proof that responses hide and the database encrypts", async () => {
    const value = zaiToken("messages");
    const connection = await zaiAccount("messages", value);
    const storedProof = proof("stored");
    const saved = await edit(connection.id, { providerSpecificData: { captchaVerifyParam: storedProof } });
    expect(saved.status).toBe(200);
    const echoed = await saved.text();
    // Masked or omitted on a later edit, the stored proof is kept.
    expect((await edit(connection.id, { providerSpecificData: { captchaVerifyParam: "***" } })).status).toBe(200);
    expect((await stored(connection.id)).providerSpecificData.captchaVerifyParam).toBe(storedProof);

    const response = await gateway("messages", anthropicBody("zw/glm-5.3"), { connectionId: connection.id });
    expect(response.status).toBe(200);
    expect(JSON.parse(response.text).content[0].text).toContain("synthetic zai answer");
    const [completion] = zaiCompletionCalls();
    expect(completion.bearer).toBe(value);
    expect(JSON.parse(completion.init.body).captcha_verify_param).toBe(storedProof);
    expectNoSecretLeak(echoed, response.text, await (await detail(connection.id)).text(), await (await list()).text());
  });

  it("keeps two imported accounts on their own token, proxy and proof, pinned in either order", async () => {
    const a = { value: zaiToken("iso-a") };
    const b = { value: zaiToken("iso-b") };
    a.id = (await zaiAccount("a", a.value)).id;
    b.id = (await zaiAccount("b", b.value)).id;
    await bindPool(a.id, PROXY_A);
    await bindPool(b.id, PROXY_B);
    a.proxy = PROXY_A;
    b.proxy = PROXY_B;
    for (const [turn, account] of [b, a, b].entries()) {
      calls = [];
      const supplied = proof(`iso-${turn}`);
      expect((await gateway("chat", openaiBody("zw/glm-5.3", { captcha_verify_param: supplied }), { connectionId: account.id })).status).toBe(200);
      expect(calls.map((call) => [call.bearer, call.route.connectionProxyUrl])).toEqual([[account.value, account.proxy], [account.value, account.proxy]]);
      expect(JSON.parse(zaiCompletionCalls()[0].init.body).captcha_verify_param).toBe(supplied);
    }
    expectNoSecretLeak();
  });

  it("re-imports another token on the same id and proxy and drops the stored proof; the same token keeps it", async () => {
    const first = zaiToken("before");
    const connection = await zaiAccount("rotating", first);
    const poolId = await bindPool(connection.id, PROXY_A);
    const storedProof = proof("for-first");
    await edit(connection.id, { providerSpecificData: { captcha_verify_param: storedProof } });

    // The same token again keeps the proof that was issued with it.
    expect((await importZaiToken(first, { action: "update", connectionId: connection.id })).status).toBe(200);
    expect((await stored(connection.id)).providerSpecificData.captcha_verify_param).toBe(storedProof);

    const second = zaiToken("after");
    const replaced = await importZaiToken(second, { action: "update", connectionId: connection.id });
    expect(replaced.status).toBe(200);
    const row = await stored(connection.id);
    expect(row.providerSpecificData).toMatchObject({ token: second, proxyPoolId: poolId, captcha_verify_param: null });
    expect(row.apiKey || null).toBeNull();

    // No proof was carried to the new token, so the next request needs a fresh one.
    const refused = await gateway("messages", anthropicBody("zw/glm-5.3"), { connectionId: connection.id });
    expect(refused.status).toBe(400);
    expect(refused.text).toContain("zai_proof_required");
    expect(calls).toEqual([]);
    const supplied = proof("for-second");
    expect((await gateway("chat", openaiBody("zw/glm-5.3", { captcha_verify_param: supplied }), { connectionId: connection.id })).status).toBe(200);
    expect(calls.map((call) => call.bearer)).toEqual([second, second]);
    expectNoSecretLeak();
  });

  it("an Edit that pastes a new token keeps both stored copies on it and drops the old proof; an unusable paste writes nothing", async () => {
    const first = zaiToken("edit-first");
    const connection = await zaiAccount("edited", first);
    await edit(connection.id, { providerSpecificData: { zaiCaptchaVerifyParam: proof("edit-old") } });
    const before = await stored(connection.id);

    const unusable = await edit(connection.id, { apiKey: "theme=dark; other=value" });
    expect(unusable.status).toBe(400);
    expect(await stored(connection.id)).toEqual(before);

    const second = zaiToken("edit-second");
    const pasted = await edit(connection.id, { apiKey: `token=${second}` });
    expect(pasted.status).toBe(200);
    const row = await stored(connection.id);
    expect(row.apiKey).toBe(`token=${second}`);
    expect(row.providerSpecificData).toMatchObject({ token: second, zaiCaptchaVerifyParam: null });
    const supplied = proof("edit-new");
    expect((await gateway("chat", openaiBody("zw/glm-5.3", { captcha_verify_param: supplied }), { connectionId: connection.id })).status).toBe(200);
    expect(calls.map((call) => call.bearer)).toEqual([second, second]);
    expectNoSecretLeak(await pasted.text());
  });

  it("refuses a request without a proof on both public routes, buffered and streamed, before any Z.ai request", async () => {
    const connection = await zaiAccount("no-proof", zaiToken("no-proof"));
    for (const [route, body] of [["chat", openaiBody("zw/glm-5.3")], ["chat", openaiBody("zw/glm-5.3", { stream: true })], ["messages", anthropicBody("zw/glm-5.3")], ["messages", anthropicBody("zw/glm-5.3", { stream: true })]]) {
      const response = await gateway(route, body, { connectionId: connection.id });
      expect(response.status).toBe(400);
      expect(response.text).toContain("zai_proof_required");
    }
    expect(calls).toEqual([]);
    expect((await stored(connection.id)).testStatus).not.toBe("unavailable");
    expectNoSecretLeak();
  });

  it.each([
    ["a token cookie", (value) => ({ cookies: [{ name: "token", value, secure: true }] }), "Cookie name is not approved for this provider"],
    ["an unknown storage key", (value) => ({ localStorage: { token: value, captcha_verify_param: "synthetic-smuggled" } }), "localStorage key is not approved for this provider"],
    ["a renamed storage key", (value) => ({ localStorage: { accessToken: value } }), "localStorage key is not approved for this provider"],
  ])("refuses %s at the import route and stores nothing", async (_label, fields, error) => {
    const value = zaiToken("refused");
    const minted = await pairing("zai-web", { action: "create", name: "refused" });
    const response = await submitImport(minted, { provider: "zai-web", origin: ZAI, name: "refused", ...fields(value) });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error });
    expect(await api.localDb.getProviderConnections({ provider: "zai-web" })).toEqual([]);
    expectNoSecretLeak();
  });

  it("ignores any other body field, so an import cannot add metadata or a second credential", async () => {
    const value = zaiToken("smuggle");
    const minted = await pairing("zai-web", { action: "create", name: "smuggle" });
    const response = await submitImport(minted, { provider: "zai-web", origin: ZAI, name: "smuggle", localStorage: { token: value },
      apiKey: "token=synthetic-other", providerSpecificData: { captchaVerifyParam: "synthetic-smuggled-proof", proxyPoolId: "synthetic-pool" } });
    expect(response.status).toBe(201);
    const row = await stored((await response.json()).connection.id);
    expect(row.apiKey || null).toBeNull();
    expect(row.providerSpecificData.token).toBe(value);
    expect(Object.keys(row.providerSpecificData).filter((key) => /captcha|proxyPool/i.test(key))).toEqual([]);
  });

  it.each([
    ["an HTML page", () => new Response("<html>synthetic sign-in</html>", { headers: { "content-type": "text/html" } }), 502],
    ["a malformed event stream", () => new Response("data: {not json\n\n", { headers: { "content-type": "text/event-stream" } }), 502],
    ["a redirect", () => new Response(null, { status: 302, headers: { location: "https://chat.z.ai/auth" } }), 401],
    ["an explicit denial", () => new Response("synthetic denial", { status: 403 }), 403],
  ])("ends %s after the completion send as a terminal failure with one completion and no secret", async (_label, reply, status) => {
    const value = zaiToken("terminal");
    const connection = await zaiAccount("terminal", value);
    zaiCompletion = reply;
    const response = await gateway("chat", openaiBody("zw/glm-5.3", { captcha_verify_param: proof("terminal") }), { connectionId: connection.id });
    expect(response.status).toBe(status);
    expect(response.text).not.toContain("synthetic");
    expect(zaiCompletionCalls()).toHaveLength(1);
    expect(zaiCalls()).toHaveLength(2);
    expectNoSecretLeak(response.text);
  });
});

// ======================================================================================
// MaxAI
// ======================================================================================

async function maxaiAccount(name, session, { proxy = PROXY_A } = {}) {
  const response = await createConnection({ provider: "maxai", name, apiKey: JSON.stringify(session) });
  const text = await response.text();
  expect(response.status, text).toBe(201);
  const { id } = JSON.parse(text).connection;
  const row = await stored(id);
  // Site-global signing constants, saved so no web-app bundle is fetched.
  await api.localDb.updateProviderConnection(id, { providerSpecificData: { ...row.providerSpecificData, maxaiSigningConstants: SIGNING } });
  if (proxy) expect((await edit(id, { connectionProxyEnabled: true, connectionProxyUrl: proxy })).status).toBe(200);
  return { id, text };
}
const maxaiChats = () => calls.filter((call) => call.url === MAXAI_CHAT);
const refreshCalls = () => calls.filter((call) => call.url === MAXAI_REFRESH);
const renewedTo = (token) => () => Response.json({ data: { access_token: token } });

describe("MaxAI: a pasted source session through the dashboard connection model", () => {
  it("creates one connection with encrypted token columns and identifiers only in metadata, and nothing secret is echoed", async () => {
    const session = maxaiSession("create");
    const response = await createConnection({ provider: "maxai", name: "session", apiKey: JSON.stringify({ ...session, extra: "synthetic-ignored", password: "synthetic-ignored-password" }) });
    expect(response.status).toBe(201);
    const echoed = await response.text();
    const { id } = JSON.parse(echoed).connection;
    const row = await stored(id);
    expect(row).toMatchObject({ provider: "maxai", authType: "cookie", apiKey: session.accessToken, accessToken: session.accessToken, refreshToken: session.refreshToken });
    expect(Date.parse(row.expiresAt) / 1000).toBe(JSON.parse(Buffer.from(session.accessToken.split(".")[1], "base64url")).exp);
    expect(row.providerSpecificData).toMatchObject({ deviceId: session.deviceId, userId: session.userId });
    // No secret under metadata, and nothing from the pasted object beyond the tuple.
    expect(Object.keys(row.providerSpecificData).filter((key) => /token|refresh|password|extra|cookie/i.test(key))).toEqual([]);
    expect(JSON.stringify(row)).not.toContain("synthetic-ignored");
    expectNoSecretLeak(echoed, await (await list()).text(), await (await detail(id)).text());
  });

  it.each([
    ["a session without deviceId", () => { const { deviceId: _d, ...rest } = maxaiSession("partial"); return { apiKey: JSON.stringify(rest) }; }],
    ["a userId that is not the token's subject", () => ({ apiKey: JSON.stringify({ ...maxaiSession("mixed"), userId: "synthetic-other-user" }) })],
    ["two different access-token aliases", () => { const s = maxaiSession("alias"); return { apiKey: JSON.stringify({ ...s, access_token: `${s.accessToken}x` }) }; }],
    ["a refresh token issued to another user", () => ({ apiKey: JSON.stringify({ ...maxaiSession("refresh-user"), refreshToken: maxaiJwt("refresh-other", "synthetic-other-user", now() + 60) }) })],
    ["a Cookie field inside the session", () => ({ apiKey: JSON.stringify({ ...maxaiSession("cookie"), cookie: "access_token=synthetic" }) })],
    ["a tuple member smuggled in metadata", () => ({ apiKey: JSON.stringify(maxaiSession("smuggle")), providerSpecificData: { maxaiRefreshToken: "synthetic-smuggled-refresh" } })],
    ["a device ID smuggled in metadata", () => ({ apiKey: JSON.stringify(maxaiSession("smuggle-device")), providerSpecificData: { deviceId: "synthetic-other-device" } })],
    ["malformed JSON", () => ({ apiKey: "{\"accessToken\":" })],
  ])("refuses %s before anything is stored", async (_label, fields) => {
    const response = await createConnection({ provider: "maxai", name: "refused", ...fields() });
    expect(response.status).toBe(400);
    const text = await response.text();
    expect(await api.localDb.getProviderConnections({ provider: "maxai" })).toEqual([]);
    expect(calls).toEqual([]);
    expectNoSecretLeak(text);
  });

  it("dispatches buffered and streamed OpenAI and Anthropic requests as the selected account on its proxy, with no renewal", async () => {
    const a = maxaiSession("dispatch-a");
    const b = maxaiSession("dispatch-b");
    const idA = (await maxaiAccount("a", a, { proxy: PROXY_A })).id;
    const idB = (await maxaiAccount("b", b, { proxy: PROXY_B })).id;
    for (const [route, body, id, session, proxy] of [
      ["chat", openaiBody("maxai/gpt-5.6"), idB, b, PROXY_B],
      ["chat", openaiBody("maxai/gpt-5.6", { stream: true }), idA, a, PROXY_A],
      ["messages", anthropicBody("maxai/gpt-5.6"), idA, a, PROXY_A],
      ["messages", anthropicBody("maxai/gpt-5.6", { stream: true }), idB, b, PROXY_B],
    ]) {
      calls = [];
      const response = await gateway(route, body, { connectionId: id });
      expect(response.status).toBe(200);
      expect(response.text).toContain("synthetic maxai answer");
      expect(urls()).toEqual([MAXAI_CHAT]);
      const [chat] = calls;
      expect(chat.bearer).toBe(session.accessToken);
      expect(chat.route).toMatchObject({ connectionProxyEnabled: true, connectionProxyUrl: proxy });
      expect(openSignature(chat.headers).d).toBe(session.deviceId);
    }
    expectNoSecretLeak();
  });

  it("renews a near-expiry session once on the selected proxy, saves it by compare-and-swap, then sends chat with the new token", async () => {
    const a = maxaiSession("renew-a", { exp: now() + 600 });
    const b = maxaiSession("renew-b", { exp: now() + 600 });
    const idA = (await maxaiAccount("a", a, { proxy: PROXY_A })).id;
    const idB = (await maxaiAccount("b", b, { proxy: PROXY_B })).id;
    const untouched = await stored(idB);
    const fresh = maxaiJwt("renewed-a", a.userId, now() + 86_400);
    refreshReply = renewedTo(fresh);

    const response = await gateway("chat", openaiBody("maxai/gpt-5.6"), { connectionId: idA });
    expect(response.status).toBe(200);
    expect(urls()).toEqual([MAXAI_REFRESH, MAXAI_CHAT]);
    const [refresh, chat] = calls;
    expect(refresh.init).toMatchObject({ method: "POST", body: '{"app":"maxai_webapp"}', redirect: "manual", noTransportReplay: true });
    expect(refresh.bearer).toBe(a.refreshToken);
    expect(refresh.route).toEqual({ connectionProxyEnabled: true, connectionProxyUrl: PROXY_A, strictProxy: true, disableEnvProxy: true });
    expect(openSignature(refresh.headers).d).toBe(a.deviceId);
    expect(chat.bearer).toBe(fresh);
    expect(chat.route).toMatchObject({ connectionProxyUrl: PROXY_A });
    expect(openSignature(chat.headers).d).toBe(a.deviceId);

    const row = await stored(idA);
    expect(row).toMatchObject({ apiKey: fresh, accessToken: fresh, refreshToken: a.refreshToken, providerSpecificData: { deviceId: a.deviceId, userId: a.userId } });
    expect(Date.parse(row.expiresAt) / 1000).toBe(JSON.parse(Buffer.from(fresh.split(".")[1], "base64url")).exp);
    expect(await stored(idB)).toEqual(untouched);

    // The renewed token is far from expiry: the next request does not renew again.
    calls = [];
    expect((await gateway("messages", anthropicBody("maxai/gpt-5.6", { stream: true }), { connectionId: idA })).status).toBe(200);
    expect(urls()).toEqual([MAXAI_CHAT]);
    expect(calls[0].bearer).toBe(fresh);
    expectNoSecretLeak(response.text);
  });

  it("never renews a token that states no expiry, and never renews a legacy Cookie header connection", async () => {
    const unknown = maxaiSession("no-exp", { exp: null });
    const { id } = await maxaiAccount("unknown", unknown);
    expect((await stored(id)).expiresAt ?? null).toBeNull();
    expect((await gateway("chat", openaiBody("maxai/gpt-5.6"), { connectionId: id })).status).toBe(200);
    expect(urls()).toEqual([MAXAI_CHAT]);

    const legacy = maxaiSession("legacy", { exp: now() + 60 });
    const header = `access_token=${legacy.accessToken}; device_id=${legacy.deviceId}; user_id=${legacy.userId}`;
    const created = await createConnection({ provider: "maxai", name: "legacy", apiKey: header });
    expect(created.status).toBe(201);
    const legacyId = (await created.json()).connection.id;
    const row = await stored(legacyId);
    await api.localDb.updateProviderConnection(legacyId, { providerSpecificData: { ...row.providerSpecificData, maxaiSigningConstants: SIGNING } });
    calls = [];
    expect((await gateway("chat", openaiBody("maxai/gpt-5.6"), { connectionId: legacyId })).status).toBe(200);
    expect(urls()).toEqual([MAXAI_CHAT]);
    expect(calls[0].bearer).toBe(legacy.accessToken);
    expectNoSecretLeak();
  });

  it.each([
    ["a refused renewal", () => new Response("synthetic refusal", { status: 401 })],
    ["an HTML page", () => new Response("<html>synthetic</html>", { status: 200, headers: { "content-type": "text/html" } })],
    ["malformed JSON", () => new Response("{not json", { status: 200 })],
    ["a redirect", () => new Response(null, { status: 302, headers: { location: "https://www.maxai.co/login" } })],
    ["conflicting token aliases", () => Response.json({ data: { access_token: "synthetic-x" }, access_token: "synthetic-y" })],
    ["a token for another user", () => Response.json({ data: { access_token: maxaiJwt("other-user", "synthetic-other-user", now() + 86_400) } })],
    ["a transport failure", () => { throw new Error("synthetic socket failure"); }],
  ])("stops an expired session before chat when renewal returns %s", async (_label, reply) => {
    const session = maxaiSession("expired", { exp: now() - 60 });
    const { id } = await maxaiAccount("expired", session);
    const before = await stored(id);
    refreshReply = reply;
    const response = await gateway("chat", openaiBody("maxai/gpt-5.6"), { connectionId: id });
    expect(response.status).toBe(401);
    expect(response.text).toContain("could not be renewed");
    expect(urls()).toEqual([MAXAI_REFRESH]);
    expect(maxaiChats()).toEqual([]);
    const after = await stored(id);
    expect([after.apiKey, after.accessToken, after.refreshToken, after.expiresAt]).toEqual([before.apiKey, before.accessToken, before.refreshToken, before.expiresAt]);
    expectNoSecretLeak(response.text);
  });

  it("sends a still-valid session with its current token when renewal fails", async () => {
    const session = maxaiSession("still-valid", { exp: now() + 600 });
    const { id } = await maxaiAccount("valid", session);
    refreshReply = () => new Response("synthetic refusal", { status: 401 });
    expect((await gateway("chat", openaiBody("maxai/gpt-5.6"), { connectionId: id })).status).toBe(200);
    expect(urls()).toEqual([MAXAI_REFRESH, MAXAI_CHAT]);
    expect(maxaiChats()[0].bearer).toBe(session.accessToken);
    expect((await stored(id)).accessToken).toBe(session.accessToken);
    expectNoSecretLeak();
  });

  it.each([
    ["a reconnect with another session", async (id) => expect((await edit(id, { apiKey: JSON.stringify(maxaiSession("reconnected")) })).status).toBe(200),
      (row) => expect(row.accessToken).toContain("synthetic-maxai-sig-reconnected")],
    ["a proxy change", async (id) => expect((await edit(id, { connectionProxyEnabled: true, connectionProxyUrl: PROXY_B })).status).toBe(200),
      (row) => expect(row.providerSpecificData.connectionProxyUrl).toBe(PROXY_B)],
    ["a disable", async (id) => expect((await edit(id, { isActive: false })).status).toBe(200),
      (row) => expect(row.isActive).toBe(false)],
    ["a deletion", async (id) => api.localDb.deleteProviderConnection(id), (row) => expect(row).toBeNull()],
  ])("lets %s made during renewal win: the renewed token is discarded and no chat is sent", async (_label, concurrent, check) => {
    const session = maxaiSession("race", { exp: now() + 600 });
    const { id } = await maxaiAccount("race", session);
    const fresh = maxaiJwt("race-renewed", session.userId, now() + 86_400);
    refreshReply = async () => { await concurrent(id); return renewedTo(fresh)(); };
    const response = await gateway("chat", openaiBody("maxai/gpt-5.6"), { connectionId: id });
    expect(response.status).not.toBe(200);
    expect(refreshCalls()).toHaveLength(1);
    expect(maxaiChats()).toEqual([]);
    const row = await stored(id);
    check(row ?? null);
    if (row) expect([row.apiKey, row.accessToken]).not.toContain(fresh);
    expectNoSecretLeak(response.text);
  });

  it.each([
    ["a no-proxy list", async (id) => { const row = await stored(id); await api.localDb.updateProviderConnection(id, { providerSpecificData: { ...row.providerSpecificData, connectionNoProxy: "api.maxai.me" } }); }],
    ["an environment proxy the direct route could fall back to", async () => { vi.stubEnv("HTTPS_PROXY", "http://env-proxy.invalid:3128"); }],
  ])("renews nothing over a route it cannot reproduce (%s): an expired session fails before any send", async (_label, configure) => {
    const session = maxaiSession("route", { exp: now() - 60 });
    const { id } = await maxaiAccount("route", session, { proxy: null });
    await configure(id);
    const response = await gateway("chat", openaiBody("maxai/gpt-5.6"), { connectionId: id });
    expect(response.status).toBe(401);
    expect(calls).toEqual([]);
    expectNoSecretLeak(response.text);
  });

  it("stops at caller cancellation during renewal: no chat, nothing saved", async () => {
    const session = maxaiSession("abort", { exp: now() + 600 });
    const { id } = await maxaiAccount("abort", session);
    const controller = new AbortController();
    refreshReply = (call) => new Promise((_, reject) => {
      controller.abort();
      call.init.signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true });
      if (call.init.signal.aborted) reject(new DOMException("aborted", "AbortError"));
    });
    const onCredentialsRefreshed = vi.fn(async () => true);
    const credentials = { connectionId: id, apiKey: session.accessToken, accessToken: session.accessToken, refreshToken: session.refreshToken,
      providerSpecificData: { deviceId: session.deviceId, userId: session.userId, maxaiSigningConstants: SIGNING } };
    const executor = new api.MaxaiExecutor();
    await expect(executor.execute({ model: "gpt-5.6", body: openaiBody("gpt-5.6"), stream: false, credentials, signal: controller.signal, proxyOptions: {}, onCredentialsRefreshed }))
      .rejects.toMatchObject({ name: "AbortError" });
    expect(refreshCalls()).toHaveLength(1);
    expect(maxaiChats()).toEqual([]);
    expect(onCredentialsRefreshed).not.toHaveBeenCalled();
    expect((await stored(id)).accessToken).toBe(session.accessToken);
  });

  it("without a persistence hook an executor renews nothing, and refuses an expired session before any send", async () => {
    const session = maxaiSession("no-hook", { exp: now() - 60 });
    const credentials = { apiKey: session.accessToken, accessToken: session.accessToken, refreshToken: session.refreshToken,
      providerSpecificData: { deviceId: session.deviceId, userId: session.userId, maxaiSigningConstants: SIGNING } };
    const result = await new api.MaxaiExecutor().execute({ model: "gpt-5.6", body: openaiBody("gpt-5.6"), stream: false, credentials, proxyOptions: {} });
    expect(result.response.status).toBe(401);
    expect(calls).toEqual([]);
  });

  it("an Edit that pastes a session replaces the whole tuple and clears legacy members; a weaker paste writes nothing", async () => {
    const legacy = maxaiSession("legacy-edit", { refresh: false });
    const row = await api.localDb.createProviderConnection({
      provider: "maxai", authType: "cookie", name: "legacy", apiKey: `access_token=${legacy.accessToken}; device_id=${legacy.deviceId}`,
      providerSpecificData: { maxaiAccessToken: legacy.accessToken, maxaiDeviceId: legacy.deviceId, maxaiUserId: legacy.userId, maxaiSigningConstants: SIGNING },
    });
    const next = maxaiSession("edit-next");
    const pasted = await edit(row.id, { apiKey: JSON.stringify(next) });
    expect(pasted.status).toBe(200);
    const after = await stored(row.id);
    expect(after).toMatchObject({ apiKey: next.accessToken, accessToken: next.accessToken, refreshToken: next.refreshToken,
      providerSpecificData: { deviceId: next.deviceId, userId: next.userId, maxaiAccessToken: null, maxaiDeviceId: null, maxaiUserId: null } });
    expect((await gateway("chat", openaiBody("maxai/gpt-5.6"), { connectionId: row.id })).status).toBe(200);
    expect(maxaiChats()[0].bearer).toBe(next.accessToken);
    expect(openSignature(maxaiChats()[0].headers).d).toBe(next.deviceId);

    const kept = await stored(row.id);
    // A session without a refresh token cannot replace one that has it: the column cannot be cleared.
    const weaker = await edit(row.id, { apiKey: JSON.stringify(maxaiSession("edit-weaker", { refresh: false })) });
    expect(weaker.status).toBe(400);
    // A device ID beside the pasted session that differs from the stored one is a second copy.
    const smuggled = await edit(row.id, { apiKey: JSON.stringify(maxaiSession("edit-smuggled")), providerSpecificData: { deviceId: "synthetic-other-device" } });
    expect(smuggled.status).toBe(400);
    // The Edit dialog echoing the stored identifiers back is not a second copy.
    const echoed = await edit(row.id, { apiKey: JSON.stringify({ ...maxaiSession("edit-echo") }), providerSpecificData: { deviceId: kept.providerSpecificData.deviceId } });
    expect(echoed.status).toBe(200);
    expect((await stored(row.id)).accessToken).toContain("synthetic-maxai-sig-edit-echo");
    expectNoSecretLeak(await pasted.text());
  });

  it("Test Connection probes a session-imported row with its stored tuple and never renews", async () => {
    const session = maxaiSession("probe", { exp: now() + 600 });
    const { id } = await maxaiAccount("probe", session, { proxy: null });
    const response = await api.test(dashboard(`/api/providers/${id}/test`, { body: {} }), params(id));
    expect(response.status).toBe(200);
    const text = await response.text();
    expect(JSON.parse(text)).toMatchObject({ valid: true });
    expect(urls()).toEqual([MAXAI_CONFIG]);
    expect(calls[0].bearer).toBe(session.accessToken);
    expect(openSignature(calls[0].headers).d).toBe(session.deviceId);
    expectNoSecretLeak(text);
  });
});
