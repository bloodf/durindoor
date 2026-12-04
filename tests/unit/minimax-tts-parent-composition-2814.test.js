/**
 * Parent composition of /v1/audio/speech after merging main (#2882) into the
 * shared MiniMax voice ownership branch (#2814).
 *
 * Both parents changed `src/sse/handlers/tts.js`: main added Grok CLI to the
 * named-format set (its codec is the client's named container), and the
 * ownership branch added SYNTX to that set plus the MiniMax dispatch guard.
 * The resolved handler keeps the union. These cases pin the composed contract:
 *
 * - Grok CLI: an explicit `?response_format=` reaches the real Grok adapter as
 *   its codec, even over a conflicting body value, and an unsupported codec is
 *   refused before any send.
 * - SYNTX: an explicit `?response_format=` reaches the real SYNTX validator;
 *   mp3 is accepted, anything else is refused before any send.
 * - MiniMax: another key's recorded voice is still refused before any send,
 *   with no cooldown, next account or usage.
 *
 * Every case asserts the selected account, the admission billing epoch, one
 * account selection (no fallback, no replay) and no usage on refusal.
 *
 * Real: the app handler (admission/core), media account loop, ttsCore, token
 * refresh check, resource ownership, MiniMax voice policy and adapter, Grok CLI
 * adapter and SYNTX adapter (createSyntxTtsAdapter from the joined source).
 * Fixtures: client-key admission, account selection/health, usage ledger,
 * model lookup, owner-record reads, billing epoch, and inert transports.
 * SYNTX is staged unregistered here, so its activation seam (AI_PROVIDERS entry
 * and adapter lookup) is a fixture. Nothing reaches a network, DB or provider;
 * this is not evidence of live compatibility with any service.
 */
import { Buffer } from "node:buffer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  epoch: vi.fn(),
  readOwner: vi.fn(),
  resolveClientApiKey: vi.fn(),
  selectCredentials: vi.fn(),
  markAccountUnavailable: vi.fn(),
  recordUsage: vi.fn(),
  recordAccepted: vi.fn(),
  checkAndRefreshToken: vi.fn(),
  syntxCalls: [],
  syntxAdapter: null,
}));

vi.mock("@/shared/constants/providers", async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, AI_PROVIDERS: { ...actual.AI_PROVIDERS, syntx: { id: "syntx", serviceKinds: ["tts"] } } };
});
vi.mock("../../open-sse/handlers/ttsProviders/index.js", async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, getTtsAdapter: (provider) => (provider === "syntx" ? m.syntxAdapter : actual.getTtsAdapter(provider)) };
});
vi.mock("@/lib/db/repos/usageRepo.js", async (importOriginal) => ({ ...(await importOriginal()), getBillingEpoch: m.epoch }));
vi.mock("../../src/sse/services/nativeResourceOwners.js", async (importOriginal) => ({
  ...(await importOriginal()),
  readNativeResourceOwner: m.readOwner,
  createNativeResourceOwner: () => { throw new Error("speech route must never create owners"); },
}));
vi.mock("@/lib/localDb", async (importOriginal) => ({
  ...(await importOriginal()),
  getSettings: async () => ({ requireApiKey: false, comboStrategies: {} }),
  getApiKeyByKey: async () => null,
  getComboForModel: async () => null,
}));
vi.mock("../../src/sse/services/auth.js", async (importOriginal) => ({
  ...(await importOriginal()),
  resolveClientApiKey: m.resolveClientApiKey,
  getProviderCredentialsWithQuotaPreflight: m.selectCredentials,
  markAccountUnavailable: m.markAccountUnavailable,
}));
vi.mock("../../src/sse/services/apiKeyPolicy.js", async (importOriginal) => ({
  ...(await importOriginal()),
  enforceApiKeyModelPolicy: async () => null,
  recordApiKeyUsageForResponse: m.recordUsage,
  recordAcceptedJobUsage: m.recordAccepted,
}));
vi.mock("../../src/sse/handlers/modelKind.js", () => ({ modelKindError: async () => null }));
vi.mock("../../src/sse/services/model.js", async (importOriginal) => ({
  ...(await importOriginal()),
  getModelInfo: async (modelStr) => {
    const index = modelStr.indexOf("/");
    return index > 0 ? { provider: modelStr.slice(0, index), model: modelStr.slice(index + 1) } : { provider: null, model: modelStr };
  },
  getComboModels: async () => null,
  getComboCanonicalName: async () => null,
}));
// The real refresh check, observed: it renews only an expiring token.
vi.mock("../../src/sse/services/tokenRefresh.js", async (importOriginal) => {
  const actual = await importOriginal();
  m.checkAndRefreshToken.mockImplementation(actual.checkAndRefreshToken);
  return { ...actual, checkAndRefreshToken: m.checkAndRefreshToken };
});

const { __setOriginalFetchForTesting } = await import("../../open-sse/utils/proxyFetch.js");
const { createSyntxTtsAdapter } = await import("../../open-sse/services/providerParity/native-syntx-media/adapters.js");
const { checkFallbackError } = await import("../../open-sse/services/accountFallback.js");
const { handleTts } = await import("../../src/sse/handlers/tts.js");

const TEXT = "Speak, friend, and enter.";
const GROK_TTS = "https://api.x.ai/v1/tts";
const T2A = "https://api.minimax.io/v1/t2a_v2";
const GET_VOICE = "https://api.minimax.io/v1/get_voice";
const SYNTX_MEDIA = "https://cdn.syntx-fixture.example/speech.bin";
const CLONED = "cloned-voice-of-key-a";
const MP3 = Buffer.concat([Buffer.from("ID3"), Buffer.alloc(200, 7)]);
const WAV = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WAVE"), Buffer.alloc(200, 3)]);

// Synthetic credentials; they authenticate nothing.
const ACCOUNTS = {
  "grok-cli": [{
    connectionId: "conn-grok-a",
    connectionName: "Grok A",
    accessToken: "synthetic-grok-access-token",
    refreshToken: "synthetic-grok-refresh-token",
    expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
    providerSpecificData: { disableEnvProxy: true },
  }, { connectionId: "conn-grok-b", connectionName: "Grok B", accessToken: "synthetic-grok-b", providerSpecificData: { disableEnvProxy: true } }],
  syntx: [
    { connectionId: "conn-syntx-a", connectionName: "SYNTX A", accessToken: "eyJzeW50aGV0aWM.a.signature", providerSpecificData: {} },
    { connectionId: "conn-syntx-b", connectionName: "SYNTX B", accessToken: "eyJzeW50aGV0aWM.b.signature", providerSpecificData: {} },
  ],
  minimax: [
    { connectionId: "conn-mm-a", connectionName: "MiniMax A", apiKey: "mm-SYNTHETIC-account-a-0001", providerSpecificData: { disableEnvProxy: true } },
    { connectionId: "conn-mm-b", connectionName: "MiniMax B", apiKey: "mm-SYNTHETIC-account-b-0002", providerSpecificData: { disableEnvProxy: true } },
  ],
};
const PRINCIPALS = {
  "key-a": { ok: true, reason: null, stored: true, apiKeyId: "key-a" },
  "key-b": { ok: true, reason: null, stored: true, apiKeyId: "key-b" },
};

let sends;
let grokAnswer;
let syntxSends;
let syntxDownloads;
let owners;
let restoreFetch;

const json = (payload, status = 200) => new Response(JSON.stringify(payload), { status, headers: { "content-type": "application/json" } });

// Physical transport under the real proxyAwareFetch (Grok CLI and MiniMax).
const physical = async (url, init) => {
  const href = String(url);
  sends.push({ url: href, init, authorization: new Headers(init?.headers).get("authorization") });
  if (href === GROK_TTS && grokAnswer) {
    const answer = grokAnswer;
    grokAnswer = null;
    return answer;
  }
  throw new Error(`Unexpected physical send: ${href}`);
};

// Inert SYNTX API for the injected adapter: chat create, generate, finished poll.
const syntxApi = async (url, init, credentials) => {
  syntxSends.push({ url: String(url), method: init.method, authorization: init.headers.authorization, credentials });
  const { pathname } = new URL(url);
  if (pathname === "/api/v1/chats") return json({ uuid: "chat-fixture-1" });
  if (pathname === "/api/v1/audio/generate") return json({});
  if (pathname === "/api/v1/chats/chat-fixture-1/messages") {
    return json({ messages: [{ author_id: -1, message_object: [{ object_type: "audio", object_url: SYNTX_MEDIA, completed: true }] }] });
  }
  throw new Error(`Unexpected SYNTX send: ${url}`);
};

beforeEach(() => {
  sends = [];
  grokAnswer = null;
  syntxSends = [];
  syntxDownloads = [];
  owners = new Map();
  m.syntxCalls.length = 0;
  m.epoch.mockReset().mockResolvedValue("e1");
  m.readOwner.mockReset().mockImplementation(async (provider, connectionId, resourceId) => owners.get(`${provider}|${connectionId}|${resourceId}`) ?? null);
  m.resolveClientApiKey.mockReset().mockImplementation(async (request) => {
    const principal = (request.headers.get("authorization") || "").replace(/^Bearer /, "");
    const auth = PRINCIPALS[principal];
    if (!auth) return { apiKey: null, auth: { ok: false, reason: "invalid", billingEpoch: "e1" } };
    // The admission epoch is stamped once here and never refreshed.
    return { apiKey: principal, auth: { ...auth, billingEpoch: "e1" } };
  });
  m.selectCredentials.mockReset().mockImplementation(async (provider, excluded) =>
    (ACCOUNTS[provider] || []).filter((account) => !excluded.has(account.connectionId)).map((account) => ({ ...account }))[0] || null);
  // The real classifier decides whether the loop may move to the next account.
  m.markAccountUnavailable.mockReset().mockImplementation(async (_id, status, error, provider, model) =>
    checkFallbackError(status, error, 0, provider, null, null, model));
  m.recordUsage.mockReset().mockImplementation(async (_apiKey, response) => response);
  m.recordAccepted.mockReset().mockResolvedValue(undefined);
  m.checkAndRefreshToken.mockClear();
  const realSyntx = createSyntxTtsAdapter({
    fetchImpl: syntxApi,
    wait: async () => {},
    download: {
      lookup: async () => [{ address: "93.184.216.34", family: 4 }],
      fetchImpl: async (url, init) => {
        syntxDownloads.push({ url: String(url), headers: init.headers });
        return new Response(MP3, { status: 200 });
      },
    },
  });
  m.syntxAdapter = { ...realSyntx, synthesize: (...args) => { m.syntxCalls.push(args); return realSyntx.synthesize(...args); } };
  // Unexpected sends throw; the SYNTX adapter only gets its injected transports.
  restoreFetch = __setOriginalFetchForTesting(physical);
  for (const method of ["debug", "log", "info", "warn", "error"]) vi.spyOn(console, method).mockImplementation(() => {});
});

afterEach(() => {
  restoreFetch();
  vi.restoreAllMocks();
});

const speak = (principal, body, { query = "", controller = new AbortController() } = {}) => {
  const request = new Request(`http://localhost/v1/audio/speech${query}`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${principal}` },
    body: JSON.stringify({ input: TEXT, ...body }),
    signal: controller.signal,
  });
  return { request, controller, response: handleTts(request) };
};

/** One account selection: nothing fell back to another account or replayed. */
function expectSingleSelection(provider) {
  expect(m.selectCredentials.mock.calls.map(([selected]) => selected)).toEqual([provider]);
  expect(m.recordAccepted).not.toHaveBeenCalled();
}

/** A request-scoped 400 is classified once, on the selected account, as no-fallback. */
async function expectRequestScopedRefusal(connectionId) {
  expect(m.markAccountUnavailable).toHaveBeenCalledTimes(1);
  expect(m.markAccountUnavailable.mock.calls[0].slice(0, 2)).toEqual([connectionId, 400]);
  expect((await m.markAccountUnavailable.mock.results[0].value).shouldFallback).toBe(false);
}

/** Success usage is bound to the selected account and the admission epoch. */
function expectUsageOn(connectionId, provider) {
  expect(m.recordUsage).toHaveBeenCalledTimes(1);
  expect(m.recordUsage.mock.calls[0][2]).toMatchObject({ provider, connectionId, apiKeyId: "key-a", billingEpoch: "e1" });
}

describe("Grok CLI: explicit query format reaches the real codec handling", () => {
  it("uses ?response_format=wav as the codec over a conflicting body mp3, on the selected account", async () => {
    grokAnswer = new Response(WAV, { status: 200, headers: { "content-type": "audio/wav" } });
    const { controller, response: pending } = speak("key-a", { model: "grok-cli/grok-tts", response_format: "mp3" }, { query: "?response_format=wav" });
    const response = await pending;

    expect(response.status).toBe(200);
    expect(Buffer.from(await response.arrayBuffer()).equals(WAV)).toBe(true);
    expect(sends.map((send) => send.url)).toEqual([GROK_TTS]);
    expect(sends[0].authorization).toBe("Bearer synthetic-grok-access-token");
    expect(JSON.parse(sends[0].init.body).output_format.codec).toBe("wav");
    // The caller's cancellation is wired into the one send.
    expect(sends[0].init.signal.aborted).toBe(false);
    controller.abort();
    expect(sends[0].init.signal.aborted).toBe(true);
    // The real refresh check saw the selected, unexpired account and kept its token.
    expect(m.checkAndRefreshToken).toHaveBeenCalledTimes(1);
    expect(m.checkAndRefreshToken.mock.calls[0][1].connectionId).toBe("conn-grok-a");
    expectSingleSelection("grok-cli");
    expect(m.markAccountUnavailable).not.toHaveBeenCalled();
    expectUsageOn("conn-grok-a", "grok-cli");
  });

  it("refuses ?response_format=flac with 400 before any send, over a supported body format", async () => {
    const { response: pending } = speak("key-a", { model: "grok-cli/grok-tts", response_format: "mp3" }, { query: "?response_format=flac" });
    const response = await pending;

    expect(response.status).toBe(400);
    expect((await response.json()).error.message).toContain("mp3, wav, pcm, mulaw, alaw");
    expect(sends).toEqual([]);
    expectSingleSelection("grok-cli");
    await expectRequestScopedRefusal("conn-grok-a");
    expect(m.recordUsage).not.toHaveBeenCalled();
  });
});

describe("SYNTX: explicit query format reaches the real adapter validator", () => {
  const MODEL = "elevenlabs/eleven_multilingual_v2";

  it("accepts ?response_format=mp3 over a conflicting body wav, on the selected account and signal", async () => {
    const { request, response: pending } = speak("key-a", { model: `syntx/${MODEL}`, response_format: "wav" }, { query: "?response_format=mp3" });
    const response = await pending;

    expect(response.status).toBe(200);
    expect(Buffer.from(await response.arrayBuffer()).equals(MP3)).toBe(true);
    expect(m.syntxCalls).toHaveLength(1);
    const [text, model, credentials, , options] = m.syntxCalls[0];
    expect([text, model, credentials.connectionId]).toEqual([TEXT, MODEL, "conn-syntx-a"]);
    expect(options.requestedResponseFormat).toBe("mp3");
    expect(options.signal).toBe(request.signal);
    expect(syntxSends.map((send) => new URL(send.url).pathname)).toEqual(["/api/v1/chats", "/api/v1/audio/generate", "/api/v1/chats/chat-fixture-1/messages"]);
    for (const send of syntxSends) expect(send.credentials.connectionId).toBe("conn-syntx-a");
    expect(syntxDownloads.map((download) => download.url)).toEqual([SYNTX_MEDIA]);
    expectSingleSelection("syntx");
    expect(m.markAccountUnavailable).not.toHaveBeenCalled();
    expectUsageOn("conn-syntx-a", "syntx");
  });

  it("refuses ?response_format=wav with 400 before any send, over a supported body mp3", async () => {
    const { response: pending } = speak("key-a", { model: `syntx/${MODEL}`, response_format: "mp3" }, { query: "?response_format=wav" });
    const response = await pending;

    expect(response.status).toBe(400);
    expect((await response.json()).error.message).toContain("SYNTX speech returns mp3 audio");
    expect(m.syntxCalls).toHaveLength(1);
    expect(m.syntxCalls[0][4].requestedResponseFormat).toBe("wav");
    expect(syntxSends).toEqual([]);
    expect(syntxDownloads).toEqual([]);
    expect(response.headers.get("x-durindoor-accepted-job")).toBeNull();
    expectSingleSelection("syntx");
    await expectRequestScopedRefusal("conn-syntx-a");
    expect(m.recordUsage).not.toHaveBeenCalled();
  });
});

describe("MiniMax: shared voice ownership still refuses before any send", () => {
  it("refuses another key's recorded voice with 403 on the selected connection, terminal and unsent", async () => {
    owners.set(`minimax|conn-mm-a|${CLONED}`, { ownerId: "key-a", provider: "minimax", connectionId: "conn-mm-a", resourceId: CLONED, billingEpoch: "e1", usageEventId: "u-1" });
    const { response: pending } = speak("key-b", { model: "minimax/speech-2.8-hd", voice: CLONED }, { query: "?response_format=mp3" });
    const response = await pending;

    expect(response.status).toBe(403);
    const text = await response.text();
    for (const account of ACCOUNTS.minimax) expect(text).not.toContain(account.apiKey);
    // A recorded foreign voice fails before the catalog read and the speech send.
    expect(sends.filter((send) => send.url === T2A || send.url === GET_VOICE)).toEqual([]);
    expect(sends).toEqual([]);
    expect(m.readOwner).toHaveBeenCalledWith("minimax", "conn-mm-a", CLONED);
    expectSingleSelection("minimax");
    // Terminal local denial: no health marking (cooldown) at all.
    expect(m.markAccountUnavailable).not.toHaveBeenCalled();
    expect(m.recordUsage).not.toHaveBeenCalled();
  });
});
