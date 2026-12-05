// register-wave3-uc-tts: the opt-in UC consumer speech adapter through
// TTS_ADAPTERS and handleTtsCore. Closed mocks only: the Clerk mint is a mocked
// fetch, the speech socket is a synthetic class, every credential is synthetic.
// Generated registry indexing is a later unit.
//
// Boundary under test: the route contract declared in ./registration.json
// ("pass `requestedResponseFormat` for uc so a named container other than mp3 is
// refused before the mint") is asserted through the public app entry
// (src/sse/handlers/tts.js -> handleTts), not through the source text of the
// route's named-format provider set. That set is an internal detail whose
// inline spelling and member order change whenever a provider joins it, while
// the contract is the behaviour a client can observe: a client-named container
// reaches the UC adapter and is refused before the mint. Only admission,
// settings, model lookup, account selection and the usage ledger are module
// fixtures; every credential and token is synthetic and no network, DNS or
// provider is contacted.
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// App-entry fixtures: admission, settings, model lookup, account selection and
// the usage ledger. The core, the adapter and the route itself stay real.
const fixtures = vi.hoisted(() => ({
  getProviderCredentialsWithQuotaPreflight: vi.fn(),
  markAccountUnavailable: vi.fn(async () => ({ shouldFallback: false, cooldownMs: 0 })),
  recordAcceptedJobUsage: vi.fn(async () => {}),
  recordApiKeyUsageForResponse: vi.fn(async (_key, response) => response),
}));

vi.mock("@/lib/localDb", () => ({
  getSettings: vi.fn(async () => ({ requireApiKey: false })),
  getApiKeyByKey: vi.fn(async () => null),
  getComboForModel: vi.fn(async () => null),
}));
vi.mock("@/lib/db/repos/usageRepo.js", () => ({ getBillingEpoch: vi.fn(async () => 1) }));
vi.mock("../../src/sse/services/model.js", async () => {
  const { default: REGISTRY } = await import("../../open-sse/providers/registry/index.js");
  // The real model service resolves a registry alias to its provider id, so a
  // client may address UC speech as "uc/jade" or as "ucn/jade".
  const aliasToProviderId = new Map();
  for (const entry of REGISTRY) {
    aliasToProviderId.set(entry.id, entry.id);
    if (entry.alias) aliasToProviderId.set(entry.alias, entry.id);
  }
  return {
    getModelInfo: vi.fn(async (modelStr) => {
      const [prefix, ...rest] = String(modelStr).split("/");
      return { provider: aliasToProviderId.get(prefix) || prefix, model: rest.join("/") };
    }),
    getComboModels: vi.fn(async () => null),
    getComboCanonicalName: vi.fn(async () => null),
  };
});
vi.mock("../../src/sse/handlers/modelKind.js", () => ({ modelKindError: vi.fn(async () => null) }));
vi.mock("../../src/sse/services/auth.js", () => ({
  getNoAuthProviderCredentials: vi.fn(async () => null),
  getProviderCredentialsWithQuotaPreflight: fixtures.getProviderCredentialsWithQuotaPreflight,
  markAccountUnavailable: fixtures.markAccountUnavailable,
  resolveClientApiKey: vi.fn(async () => ({ apiKey: null, auth: { ok: true } })),
}));
vi.mock("../../src/sse/services/apiKeyPolicy.js", () => ({
  enforceApiKeyModelPolicy: vi.fn(async () => null),
  recordAcceptedJobUsage: fixtures.recordAcceptedJobUsage,
  recordApiKeyUsageForResponse: fixtures.recordApiKeyUsageForResponse,
}));

import { getTtsAdapter } from "../../open-sse/handlers/ttsProviders/index.js";
import { handleTtsCore } from "../../open-sse/handlers/ttsCore.js";
import uc from "../../open-sse/providers/registry/uc.js";
import { UC_CHAT_REGISTRY_MODELS } from "../../open-sse/services/providerParity/native-uc-chat/index.js";
import { __setUcTtsWebSocketForTesting, ucTtsAdapter } from "../../open-sse/services/providerParity/native-uc-tts/index.js";
import { handleTts } from "../../src/sse/handlers/tts.js";

const REGISTRATION = JSON.parse(readFileSync(new URL(
  "../../open-sse/services/providerParity/native-uc-tts/registration.json", import.meta.url), "utf8"));

const b64url = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
const UID = "0a1b2c3d-0000-4000-8000-00000000000a";
const SID = "sess_SYNTHETICaaaa";
const COOKIE = "SYNTHETIC-client-cookie-aaaa";
const JWT = `${b64url({ alg: "RS256" })}.${b64url({ uid: UID, sid: "a", exp: 9_999_999_999 })}.SYNTHETICsig`;
const credentials = { connectionId: "synthetic-uc", providerSpecificData: { ucClientCookie: COOKIE, ucSid: SID, ucUid: UID } };
const ACCOUNT = { ...credentials, connectionName: "synthetic-uc" };
const MP3 = Buffer.concat([Buffer.from("ID3"), Buffer.alloc(200, 7)]);

let fetchCalls;
let sockets;
let restoreSocket;

function serveFetch(...responses) {
  vi.stubGlobal("fetch", vi.fn(async (url, init) => {
    fetchCalls.push({ url: String(url), init });
    const next = responses.shift();
    if (!next) throw new Error(`Unexpected request: ${url}`);
    return next;
  }));
}
const minted = () => new Response(JSON.stringify({ object: "token", jwt: JWT }), { status: 200, headers: { "content-type": "application/json" } });

function socketClass(script) {
  return class Socket {
    constructor(url, options) {
      this.url = url;
      this.options = options;
      this.sent = [];
      this.listeners = {};
      sockets.push(this);
      queueMicrotask(() => script?.(this));
    }
    on(event, handler) { this.listeners[event] = handler; }
    send(data) { this.sent.push(JSON.parse(data)); }
    close() {}
    terminate() {}
  };
}
const answers = (...frames) => (socket) => {
  socket.onopen?.();
  for (const frame of frames) socket.onmessage?.({ data: frame });
  socket.onclose?.({ code: 1000 });
};

/** A public speech request against the app entry, addressed by provider alias or id. */
const speech = (model, query = "") => new Request(`http://localhost/v1/audio/speech${query}`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ model, input: "hello" }),
});

beforeEach(() => {
  fetchCalls = [];
  sockets = [];
  serveFetch();
  restoreSocket = __setUcTtsWebSocketForTesting(socketClass(null));
  fixtures.getProviderCredentialsWithQuotaPreflight.mockImplementation(async (_provider, excluded) =>
    (excluded?.has(ACCOUNT.connectionId) ? null : { ...ACCOUNT }));
});
afterEach(() => {
  restoreSocket();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("register-wave3-uc-tts", () => {
  it("registers speech behind the chat rows and answers 403 with no mint or socket while disabled", async () => {
    expect(REGISTRATION.status).toBe("registered");
    expect(REGISTRATION.registeredBy).toBe("register-wave3-uc-tts");
    expect(getTtsAdapter("uc")).toBe(ucTtsAdapter);
    expect(getTtsAdapter("ucn")).toBe(ucTtsAdapter);
    expect(uc.serviceKinds).toEqual(["llm", "tts"]);
    expect(uc.models.slice(0, UC_CHAT_REGISTRY_MODELS.length)).toEqual(UC_CHAT_REGISTRY_MODELS);
    expect(uc.models.at(-1)).toEqual({ id: "jade", name: "UC Voice (Jade)", kind: "tts" });

    for (const value of [undefined, "0", "true"]) {
      if (value === undefined) vi.stubEnv("DURINDOOR_UC_CONSUMER_SIGNIN", undefined);
      else vi.stubEnv("DURINDOOR_UC_CONSUMER_SIGNIN", value);
      const result = await handleTtsCore({ provider: "uc", model: "jade", input: "hello", credentials });
      expect(result.success).toBe(false);
      expect(result.status).toBe(403);
      expect((await result.response.json()).error.message).toBe("UC speech is not enabled");
    }
    expect(fetchCalls).toEqual([]);
    expect(sockets).toEqual([]);
  });

  it("answers 403 through the route with no mint and no socket while the opt-in is off", async () => {
    vi.stubEnv("DURINDOOR_UC_CONSUMER_SIGNIN", undefined);
    const response = await handleTts(speech("uc/jade"));
    expect(response.status).toBe(403);
    expect((await response.json()).error.message).toBe("UC speech is not enabled");
    // The opt-in is refused before any credential is used: no Clerk mint, no socket.
    expect(fetchCalls).toEqual([]);
    expect(sockets).toEqual([]);
  });

  // Regression guard for the route contract in ./registration.json: the client's
  // named container must reach the UC adapter, which answers mp3 only and
  // refuses any other container before the mint. If the route stopped forwarding
  // the named format, the adapter would accept the request and start a mint
  // instead of answering 400 — so the empty fetch log is the discriminator.
  it.each(["uc/jade", "ucn/jade"])("refuses a client-named container for %s through the route before the mint", async (model) => {
    vi.stubEnv("DURINDOOR_UC_CONSUMER_SIGNIN", "1");
    const response = await handleTts(speech(model, "?response_format=wav"));
    expect(response.status).toBe(400);
    expect((await response.json()).error.message).toContain("mp3 audio only");
    expect(fetchCalls).toEqual([]);
    expect(sockets).toEqual([]);
  });

  it("synthesizes one mocked mp3 through handleTtsCore with input-character accounting", async () => {
    vi.stubEnv("DURINDOOR_UC_CONSUMER_SIGNIN", "1");
    serveFetch(minted());
    restoreSocket();
    restoreSocket = __setUcTtsWebSocketForTesting(socketClass(answers(
      JSON.stringify({ type: "usage_update", usage_percent: 3, threshold_crossed: false }),
      JSON.stringify({ data: MP3.toString("base64") }),
    )));
    const result = await handleTtsCore({ provider: "ucn", model: "jade", input: "hello there", credentials, requestedResponseFormat: "mp3" });
    expect(result.success).toBe(true);
    expect(Buffer.from(await result.response.arrayBuffer())).toEqual(MP3);
    expect(result.accounting.nativeUnits.characters).toBe(11);
    expect(fetchCalls).toHaveLength(1);
    expect(fetchCalls[0].url).toBe(`https://clerk.uncensored.com/v1/client/sessions/${SID}/tokens?_clerk_js_version=5.127.1`);
    expect(fetchCalls[0].init.redirect).toBe("manual");
    expect(sockets).toHaveLength(1);
    expect(sockets[0].url).toBe(`wss://tts-stream.chatuncensored.ai/${UID}?token=${encodeURIComponent(JWT)}`);
    expect(sockets[0].options.headers).toEqual({ Origin: "https://uncensored.com" });
    expect(sockets[0].sent).toHaveLength(1);
    expect(sockets[0].sent[0]).toMatchObject({ message_type: "start", text: "hello there", model: "jade", voice: "jade", token: JWT });
  });

  it("maps an upstream mint refusal to 401 without echoing the body or opening a socket", async () => {
    vi.stubEnv("DURINDOOR_UC_CONSUMER_SIGNIN", "1");
    serveFetch(new Response(JSON.stringify({ errors: [{ message: `upstream echo ${COOKIE}` }] }), { status: 401 }));
    const result = await handleTtsCore({ provider: "uc", model: "jade", input: "hello", credentials });
    expect(result.status).toBe(401);
    expect(result.acceptedJob).toBeUndefined();
    const text = await result.response.text();
    expect(text).not.toContain(COOKIE);
    expect(text).not.toContain("upstream echo");
    expect(sockets).toEqual([]);
  });

  it.each([
    ["oversize input", { input: "x".repeat(4097) }],
    ["a named container other than mp3", { requestedResponseFormat: "wav" }],
  ])("refuses %s with 400 before the mint", async (_label, overrides) => {
    vi.stubEnv("DURINDOOR_UC_CONSUMER_SIGNIN", "1");
    const result = await handleTtsCore({ provider: "uc", model: "jade", input: "hello", credentials, ...overrides });
    expect(result.status).toBe(400);
    expect(fetchCalls).toEqual([]);
    expect(sockets).toEqual([]);
  });
});
