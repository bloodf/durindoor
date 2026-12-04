// register-wave3-uc-signin: the opt-in UC (uncensored.com) consumer sign-in
// flow, registered behind the four authenticated dashboard routes.
//
// The flow must be reachable only while DURINDOOR_UC_CONSUMER_SIGNIN=1 and a
// per-call `consent: true`; otherwise every route answers `disabled` (403)
// before any request leaves the process. Closed mocks only: the Clerk front end
// is a synthetic transport that fails the test on an unexpected request, every
// email, code, cookie, session id and JWT is synthetic, and no account, mailbox,
// browser or network is involved. Passing here says nothing about the live
// service.
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ rows: new Map(), operator: true, created: 0 }));

// Keep the sign-in ordering fixture behind every existing entry, using the
// real composed registration from the generated index.
vi.mock("../../open-sse/providers/registry/index.js", async (original) => {
  const actual = await original();
  const { default: uc } = await import("../../open-sse/providers/registry/uc.js");
  return { ...actual, default: [...actual.default.filter((entry) => entry.id !== uc.id), uc] };
});

// Dashboard session auth: the routes ask both gates, and an application API key
// never passes the operator gate.
vi.mock("@/dashboardGuard", () => ({
  canAccessManagementApi: vi.fn(async () => m.operator),
  isOperatorRequest: vi.fn(async () => m.operator),
  hasExactRequestOrigin: vi.fn(() => true),
}));

const deepMerge = (base, patch) => {
  const out = { ...(base ?? {}) };
  for (const [key, value] of Object.entries(patch ?? {})) {
    out[key] = value && typeof value === "object" && !Array.isArray(value) ? deepMerge(out[key], value) : value;
  }
  return out;
};

vi.mock("@/lib/localDb", () => ({
  getProviderConnections: vi.fn(async ({ provider } = {}) =>
    [...m.rows.values()].filter((row) => !provider || row.provider === provider).map((row) => ({ ...row, providerSpecificData: deepMerge({}, row.providerSpecificData) }))),
  getProviderConnectionById: vi.fn(async (id) => m.rows.get(id) ?? null),
  createProviderConnection: vi.fn(async (data) => {
    const row = { id: `conn-${++m.created}`, updatedAt: new Date().toISOString(), ...data };
    m.rows.set(row.id, row);
    return { ...row };
  }),
  updateProviderConnection: vi.fn(async (id, patch) => {
    const row = m.rows.get(id);
    if (!row) return null;
    const next = { ...row, ...patch, updatedAt: new Date().toISOString() };
    if (patch.providerSpecificData) next.providerSpecificData = deepMerge(row.providerSpecificData, patch.providerSpecificData);
    m.rows.set(id, next);
    return { ...next };
  }),
  // The real writer swaps top-level keys only; a nested jar is replaced whole.
  compareAndSwapProviderSpecificData: vi.fn(async (id, expected, next) => {
    const row = m.rows.get(id);
    if (!row) return { applied: false, current: null };
    const psd = row.providerSpecificData ?? {};
    if (Object.entries(expected).some(([field, value]) => (psd[field] ?? null) !== (value ?? null))) return { applied: false, current: row };
    const merged = { ...row, providerSpecificData: { ...psd, ...next }, updatedAt: new Date().toISOString() };
    m.rows.set(id, merged);
    return { applied: true, current: merged };
  }),
}));

import REGISTRY from "../../open-sse/providers/registry/index.js";
import ucEntry from "../../open-sse/providers/registry/uc.js";
import { UC_CHAT_REGISTRY_MODELS } from "../../open-sse/services/providerParity/native-uc-chat/catalog.js";
import { UC_TTS_MODELS } from "../../open-sse/services/providerParity/native-uc-tts/config.js";
import { UC_SIGNIN_METADATA_KEYS } from "../../open-sse/services/providerParity/native-uc-signin/index.js";
import { POST as cancel } from "../../src/app/api/providers/uc/signin/cancel/route.js";
import { POST as start } from "../../src/app/api/providers/uc/signin/start/route.js";
import { POST as verify } from "../../src/app/api/providers/uc/signin/verify/route.js";
import { POST as importCookies } from "../../src/app/api/providers/uc/cookies/import/route.js";

const REGISTRATION = JSON.parse(readFileSync(new URL(
  "../../open-sse/services/providerParity/native-uc-signin/registration.json", import.meta.url), "utf8"));

const CLERK = "https://clerk.uncensored.com";
const ENV_KEY = "DURINDOOR_UC_CONSUMER_SIGNIN";
const EMAIL = "synthetic.user@example.test";
const CODE = "424242";

const A = { uid: "0a1b2c3d-0000-4000-8000-00000000000a", sid: "sess_SYNTHa", sia: "sia_SYNTHa", idn: "idn_SYNTHa", client: "SYNTHETIC-client-aaaa", rotated: "SYNTHETIC-client-a2" };
const B = { uid: "0a1b2c3d-0000-4000-8000-00000000000b", sid: "sess_SYNTHb", sia: "sia_SYNTHb", idn: "idn_SYNTHb", client: "SYNTHETIC-client-bbbb" };

let clock = 1_800_000_000_000;
const b64url = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
const jwtFor = (account, extra = {}) => `${b64url({ alg: "RS256" })}.${b64url({ uid: account.uid, sid: account.sid, exp: Math.floor(clock / 1000) + 60, ...extra })}.SYNTHETICsig`;

const reply = (status, body, cookies = []) =>
  new Response(body === undefined ? "" : JSON.stringify(body), { status, headers: new Headers([["content-type", "application/json"], ...cookies.map((c) => ["set-cookie", c])]) });

/** Synthetic Clerk transport: anything not in `routes` fails the test. */
function transport(routes) {
  const calls = [];
  const fetchImpl = vi.fn(async (url, init) => {
    const { pathname } = new URL(url);
    calls.push({ url, path: pathname, init, form: Object.fromEntries(new URLSearchParams(init.body ?? "")) });
    const handler = routes[`${init.method} ${pathname}`];
    if (!handler) throw new Error(`unexpected request ${init.method} ${pathname}`);
    return handler({ form: calls.at(-1).form, init });
  });
  return { fetchImpl, calls };
}

const signInRoutes = (account, overrides = {}) => ({
  "POST /v1/client/sign_ins": () => reply(200, {
    response: { object: "sign_in_attempt", id: account.sia, status: "needs_first_factor", supported_first_factors: [{ strategy: "password" }, { strategy: "email_code", email_address_id: account.idn }] },
    client: { id: "client_SYNTH" },
  }, [`__client=${account.client}; Path=/; Domain=.uncensored.com; HttpOnly; Secure`, "__client_uat=0; Path=/; Domain=uncensored.com"]),
  [`POST /v1/client/sign_ins/${account.sia}/prepare_first_factor`]: () => reply(200, { response: { id: account.sia, status: "needs_first_factor", first_factor_verification: { status: "unverified", strategy: "email_code" } } }),
  [`POST /v1/client/sign_ins/${account.sia}/attempt_first_factor`]: ({ form }) => form.code === CODE
    ? reply(200, { response: { id: account.sia, status: "complete", created_session_id: account.sid }, client: { sessions: [{ id: account.sid, user: { id: account.uid } }] } }, [`__client=${account.client}; Path=/; Domain=.uncensored.com; HttpOnly; Secure`, "__client_uat=1800000000; Path=/; Domain=uncensored.com"])
    : reply(422, { errors: [{ code: "form_code_incorrect", message: `bad code ${form.code}` }] }),
  [`POST /v1/client/sessions/${account.sid}/tokens`]: () => reply(200, { object: "token", jwt: jwtFor(account) }),
  ...overrides,
});

const mintRoutes = (account, answer = () => reply(200, { object: "token", jwt: jwtFor(account) })) => ({
  [`POST /v1/client/sessions/${account.sid}/tokens`]: answer,
});

const call = async (handler, body) => {
  const response = await handler(new Request("http://dashboard.test/api/providers/uc", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body ?? {}),
  }));
  return { status: response.status, body: await response.json(), headers: response.headers };
};

const secrets = (account) => [account.client, account.rotated, account.sid, account.sia, account.idn, account.uid, EMAIL, CODE, "uai_"];
const expectNoSecrets = (value, account = A) => {
  const text = JSON.stringify(value);
  for (const secret of secrets(account)) expect(text).not.toContain(secret);
};

const rows = () => [...m.rows.values()];

beforeEach(() => {
  m.rows = new Map();
  m.created = 0;
  m.operator = true;
  clock = 1_800_000_000_000;
  delete process.env[ENV_KEY];
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete process.env[ENV_KEY];
});

describe("registration identity", () => {
  it("registers uc (alias ucn) behind every existing entry and leaves uc-direct unchanged", () => {
    const entries = REGISTRY.filter((entry) => entry.id === "uc");
    expect(entries).toHaveLength(1);
    expect(REGISTRY.at(-1).id).toBe("uc");
    expect(entries[0]).toMatchObject({ id: "uc", alias: "ucn", category: "webCookie", authType: "cookie", transport: { executor: "uc" } });
    expect(entries[0].serviceKinds).toEqual(["llm", "tts"]);
    expect(entries[0].models).toHaveLength(20);
    expect(entries[0].models).toEqual([
      ...UC_CHAT_REGISTRY_MODELS,
      ...UC_TTS_MODELS.map(({ id, name }) => ({ id, name, kind: "tts" })),
    ]);
    expect(entries[0].display.website).toBe("https://uncensored.com");
    // The metered REST gateway is a different backend and is untouched.
    expect(REGISTRY.find((entry) => entry.id === "uc-direct")).toMatchObject({
      alias: "ucd",
      category: "apikey",
      transport: { baseUrl: "https://api.uncensored.com/api/v1/chat/completions" },
      // register-wave3-uc-video-image adds its native media kinds behind llm.
      serviceKinds: ["llm", "image", "video"],
    });
  });

  it("keeps the entry importable without a Node built-in, as the client bundle requires", () => {
    const source = readFileSync(new URL("../../open-sse/providers/registry/uc.js", import.meta.url), "utf8");
    expect(source).not.toMatch(/from "node:/);
    expect(ucEntry.id).toBe("uc");
  });

  it("marks the module registered and keeps the four dashboard routes it names", () => {
    expect(REGISTRATION).toMatchObject({ status: "registered", registeredBy: "register-wave3-uc-signin" });
    expect(REGISTRATION.dashboardFlow.routes.map((entry) => entry.route)).toEqual([
      "POST /api/providers/uc/signin/start",
      "POST /api/providers/uc/signin/verify",
      "POST /api/providers/uc/signin/cancel",
      "POST /api/providers/uc/cookies/import",
    ]);
    for (const handler of [start, verify, cancel, importCookies]) expect(handler).toBeTypeOf("function");
  });
});

describe("opt-in guard", () => {
  it("answers disabled (403) on every route and makes no request while the env is off", async () => {
    const t = transport(signInRoutes(A));
    vi.stubGlobal("fetch", t.fetchImpl);
    for (const value of [undefined, "0", "true", "yes", ""]) {
      if (value === undefined) delete process.env[ENV_KEY];
      else process.env[ENV_KEY] = value;
      for (const [handler, body] of [
        [start, { email: EMAIL, consent: true }],
        [verify, { flowId: "00000000-0000-4000-8000-000000000000", code: CODE }],
        [cancel, { flowId: "00000000-0000-4000-8000-000000000000" }],
        [importCookies, { consent: true, fields: { ucClientCookie: A.client, ucSid: A.sid, ucUid: A.uid, ucCookies: { __client: A.client } } }],
      ]) {
        const answer = await call(handler, body);
        expect(answer.status).toBe(403);
        expect(answer.body).toEqual({ error: "UC consumer sign-in is not enabled", kind: "disabled" });
        expect(answer.headers.get("cache-control")).toBe("no-store");
        expectNoSecrets(answer.body);
      }
    }
    expect(t.fetchImpl).not.toHaveBeenCalled();
    expect(rows()).toHaveLength(0);
  });

  it("needs consent: true on start and import, and makes no request without it", async () => {
    process.env[ENV_KEY] = "1";
    const t = transport(signInRoutes(A));
    vi.stubGlobal("fetch", t.fetchImpl);
    for (const consent of [undefined, false, "true", 1]) {
      expect(await call(start, { email: EMAIL, consent })).toMatchObject({ status: 400, body: { kind: "consent_required" } });
      expect(await call(importCookies, { consent, fields: { ucClientCookie: A.client, ucSid: A.sid, ucUid: A.uid, ucCookies: { __client: A.client } } }))
        .toMatchObject({ status: 400, body: { kind: "consent_required" } });
    }
    expect(t.fetchImpl).not.toHaveBeenCalled();
    expect(rows()).toHaveLength(0);
  });

  it("refuses a caller without a dashboard session on every route", async () => {
    process.env[ENV_KEY] = "1";
    m.operator = false;
    const t = transport(signInRoutes(A));
    vi.stubGlobal("fetch", t.fetchImpl);
    for (const [handler, body] of [
      [start, { email: EMAIL, consent: true }],
      [verify, { flowId: "00000000-0000-4000-8000-000000000000", code: CODE }],
      [cancel, { flowId: "00000000-0000-4000-8000-000000000000" }],
      [importCookies, { consent: true, fields: {} }],
    ]) {
      expect(await call(handler, body)).toMatchObject({ status: 403, body: { error: "Operator access required" } });
    }
    expect(t.fetchImpl).not.toHaveBeenCalled();
  });

  it("refuses a malformed or oversized body without a request", async () => {
    process.env[ENV_KEY] = "1";
    const t = transport(signInRoutes(A));
    vi.stubGlobal("fetch", t.fetchImpl);
    for (const raw of ["{not json", "[]", "null", JSON.stringify({ email: EMAIL, consent: true, padding: "x".repeat(70 * 1024) })]) {
      const response = await start(new Request("http://dashboard.test/api/providers/uc/signin/start", { method: "POST", headers: { "content-type": "application/json" }, body: raw }));
      expect(response.status).toBe(400);
      expect((await response.json()).kind).toBe("invalid_input");
    }
    expect(t.fetchImpl).not.toHaveBeenCalled();
  });
});

describe("email-code sign-in through the dashboard", () => {
  it("starts, verifies and creates the connection, answering the flow and the connection id only", async () => {
    process.env[ENV_KEY] = "1";
    const t = transport(signInRoutes(A));
    vi.stubGlobal("fetch", t.fetchImpl);

    const started = await call(start, { email: ` ${EMAIL} `, consent: true });
    expect(started.status).toBe(200);
    expect(Object.keys(started.body).sort()).toEqual(["attemptsLeft", "expiresAt", "flowId", "state"]);
    expect(started.body).toMatchObject({ state: "code_sent", attemptsLeft: 5 });
    expect(started.body.flowId).toMatch(/^[0-9a-f-]{36}$/);
    expectNoSecrets(started.body);
    // Two Clerk calls so far: create the sign-in and prepare the email factor.
    expect(t.calls.map((entry) => entry.path)).toEqual(["/v1/client/sign_ins", `/v1/client/sign_ins/${A.sia}/prepare_first_factor`]);
    expect(t.calls[0].form).toEqual({ locale: "en-CA", identifier: EMAIL });
    expect(t.calls[0].url.startsWith(CLERK)).toBe(true);

    const done = await call(verify, { flowId: started.body.flowId, code: CODE });
    expect(done.status).toBe(200);
    expect(done.body).toEqual({ connectionId: expect.any(String) });
    expectNoSecrets(done.body);

    expect(rows()).toHaveLength(1);
    const [row] = rows();
    expect(row).toMatchObject({ id: done.body.connectionId, provider: "uc", authType: "cookie", isActive: true, testStatus: "active" });
    expect(Object.keys(row.providerSpecificData).sort()).toEqual([...UC_SIGNIN_METADATA_KEYS].sort());
    expect(row.providerSpecificData).toEqual({
      ucClientCookie: A.client,
      ucSid: A.sid,
      ucUid: A.uid,
      ucCookies: { __client: A.client, __client_uat: "1800000000" },
      ucAuthSource: "email-code",
      ucSignedInAt: expect.any(String),
    });
    // The attempt and the proof mint, and nothing else.
    expect(t.calls.map((entry) => entry.path)).toEqual([
      "/v1/client/sign_ins",
      `/v1/client/sign_ins/${A.sia}/prepare_first_factor`,
      `/v1/client/sign_ins/${A.sia}/attempt_first_factor`,
      `/v1/client/sessions/${A.sid}/tokens`,
    ]);
    expect(t.calls[2].form).toEqual({ strategy: "email_code", code: CODE });
    expect(t.calls[3].init.body).toBe("");
  });

  it("keeps a wrong code usable, answers no secret, and never saves before the code is accepted", async () => {
    process.env[ENV_KEY] = "1";
    const t = transport(signInRoutes(A));
    vi.stubGlobal("fetch", t.fetchImpl);
    const { body: started } = await call(start, { email: EMAIL, consent: true });
    const wrong = await call(verify, { flowId: started.flowId, code: "111111" });
    expect(wrong).toMatchObject({ status: 400, body: { kind: "code_incorrect", attemptsLeft: 4 } });
    expectNoSecrets(wrong.body);
    expect(rows()).toHaveLength(0);
    const done = await call(verify, { flowId: started.flowId, code: CODE });
    expect(done.status).toBe(200);
    expect(rows()).toHaveLength(1);
  });

  it("ends a flow on cancel and answers unknown_flow afterwards", async () => {
    process.env[ENV_KEY] = "1";
    const t = transport(signInRoutes(A));
    vi.stubGlobal("fetch", t.fetchImpl);
    const { body: started } = await call(start, { email: EMAIL, consent: true });
    expect(await call(cancel, { flowId: started.flowId })).toMatchObject({ status: 200, body: { cancelled: true } });
    expect(await call(cancel, { flowId: started.flowId })).toMatchObject({ status: 404, body: { kind: "unknown_flow" } });
    expect(await call(verify, { flowId: started.flowId, code: CODE })).toMatchObject({ status: 404, body: { kind: "unknown_flow" } });
    expect(t.calls).toHaveLength(2);
    expect(rows()).toHaveLength(0);
  });

  it("answers needs_operator on a challenge and never saves a connection", async () => {
    process.env[ENV_KEY] = "1";
    const t = transport(signInRoutes(A, { "POST /v1/client/sign_ins": () => reply(403, { errors: [{ code: "requires_captcha" }] }) }));
    vi.stubGlobal("fetch", t.fetchImpl);
    const answer = await call(start, { email: EMAIL, consent: true });
    expect(answer).toMatchObject({ status: 409, body: { kind: "needs_operator" } });
    expectNoSecrets(answer.body);
    expect(t.calls).toHaveLength(1);
    expect(rows()).toHaveLength(0);
  });

  it("gives a second account its own connection and replaces a known account's credential", async () => {
    process.env[ENV_KEY] = "1";
    const t = transport({
      ...signInRoutes(B),
      ...signInRoutes(A, {
        "POST /v1/client/sign_ins": ({ form }) => (form.identifier === EMAIL ? signInRoutes(A)["POST /v1/client/sign_ins"]() : signInRoutes(B)["POST /v1/client/sign_ins"]()),
        [`POST /v1/client/sessions/${A.sid}/tokens`]: () => reply(200, { object: "token", jwt: jwtFor(A) }, [`__client=${A.rotated}; Domain=.uncensored.com`]),
      }),
    });
    vi.stubGlobal("fetch", t.fetchImpl);
    const a = await call(start, { email: EMAIL, consent: true });
    const b = await call(start, { email: "other.synthetic@example.test", consent: true });
    const doneB = await call(verify, { flowId: b.body.flowId, code: CODE });
    const doneA = await call(verify, { flowId: a.body.flowId, code: CODE });
    expect(doneA.body.connectionId).not.toBe(doneB.body.connectionId);
    expect(rows()).toHaveLength(2);

    // The same account signs in again: one row, and the rotated jar replaces the
    // stored one instead of merging the dropped cookie back in.
    const again = await call(start, { email: EMAIL, consent: true });
    const redone = await call(verify, { flowId: again.body.flowId, code: CODE });
    expect(redone.body.connectionId).toBe(doneA.body.connectionId);
    expect(rows()).toHaveLength(2);
    const stored = rows().find((row) => row.id === doneA.body.connectionId);
    expect(stored.providerSpecificData).toMatchObject({ ucUid: A.uid, ucClientCookie: A.rotated });
    expect(stored.providerSpecificData.ucCookies).toEqual({ __client: A.rotated, __client_uat: "1800000000" });
    expect(rows().find((row) => row.id === doneB.body.connectionId).providerSpecificData).toMatchObject({ ucUid: B.uid, ucClientCookie: B.client });
  });
});

describe("cookie import through the dashboard", () => {
  it("proves a pasted session with one mint and saves canonical metadata", async () => {
    process.env[ENV_KEY] = "1";
    const t = transport(mintRoutes(A));
    vi.stubGlobal("fetch", t.fetchImpl);
    const answer = await call(importCookies, {
      consent: true,
      fields: { clientCookie: `"${A.client}"`, sid: A.sid, uid: A.uid, cookies: { __cf_bm: { value: "SYNTHETIC-cf" } }, apiKey: "uai_sk_live_SYNTHETIC" },
    });
    expect(answer.status).toBe(200);
    expect(answer.body).toEqual({ connectionId: expect.any(String) });
    expectNoSecrets(answer.body);
    expect(t.calls).toHaveLength(1);
    expect(t.calls[0].path).toBe(`/v1/client/sessions/${A.sid}/tokens`);
    expect(t.calls[0].init.headers.Cookie).toContain(`__client=${A.client}`);
    const [row] = rows();
    expect(row).toMatchObject({ provider: "uc", authType: "cookie" });
    expect(row.providerSpecificData).toEqual({
      ucClientCookie: A.client,
      ucSid: A.sid,
      ucUid: A.uid,
      ucCookies: { __cf_bm: "SYNTHETIC-cf", __client: A.client },
      ucAuthSource: "cookie-import",
      ucSignedInAt: expect.any(String),
    });
    // A uc-direct key is never read and never stored.
    expect(JSON.stringify(row)).not.toContain("uai_");
  });

  it("refuses a pasted credential that names another account, and saves nothing", async () => {
    process.env[ENV_KEY] = "1";
    const t = transport(mintRoutes(A, () => reply(200, { object: "token", jwt: jwtFor(B) })));
    vi.stubGlobal("fetch", t.fetchImpl);
    const answer = await call(importCookies, { consent: true, fields: { ucClientCookie: A.client, ucSid: A.sid, ucUid: A.uid, ucCookies: { __client: A.client } } });
    expect(answer).toMatchObject({ status: 409, body: { kind: "identity" } });
    expectNoSecrets(answer.body);
    expect(rows()).toHaveLength(0);
  });

  it("marks the stored connection of a dead pasted session as needing a new sign-in", async () => {
    process.env[ENV_KEY] = "1";
    const good = transport(mintRoutes(A));
    vi.stubGlobal("fetch", good.fetchImpl);
    const { body: saved } = await call(importCookies, { consent: true, fields: { ucClientCookie: A.client, ucSid: A.sid, ucUid: A.uid, ucCookies: { __client: A.client } } });
    expect(saved.connectionId).toBeTruthy();

    const dead = transport(mintRoutes(A, () => reply(401, { errors: [{ code: "authentication_invalid" }] })));
    vi.stubGlobal("fetch", dead.fetchImpl);
    const answer = await call(importCookies, { consent: true, fields: { ucClientCookie: A.client, ucSid: A.sid, ucUid: A.uid, ucCookies: { __client: A.client } } });
    expect(answer).toMatchObject({ status: 401, body: { kind: "reauth" } });
    expectNoSecrets(answer.body);
    const [row] = rows();
    expect(row).toMatchObject({ id: saved.connectionId, testStatus: "reauth_required", isActive: false, errorCode: "REAUTH" });
    expect(row.lastError).toBe("UC session ended; sign in again");
    expect(rows()).toHaveLength(1);
  });

  it("refuses an incomplete paste before any request", async () => {
    process.env[ENV_KEY] = "1";
    const t = transport(mintRoutes(A));
    vi.stubGlobal("fetch", t.fetchImpl);
    for (const fields of [undefined, {}, { apiKey: "uai_sk_live_SYNTHETIC" }, { ucSid: A.sid, ucUid: A.uid }]) {
      expect(await call(importCookies, { consent: true, fields })).toMatchObject({ status: 400, body: { kind: "invalid_credential" } });
    }
    expect(t.fetchImpl).not.toHaveBeenCalled();
    expect(rows()).toHaveLength(0);
  });
});
