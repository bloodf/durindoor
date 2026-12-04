// SYNTX speech is mp3 only (#2034). `?response_format=` must reach the existing
// adapter validator through the real /v1/audio/speech handler, so an
// unsupported named format is refused before anything is sent.
//
// SYNTX speech is STAGED UNREGISTERED in this tree. The activation seam here is
// mocked: AI_PROVIDERS gains a credentialed `syntx` TTS entry and the TTS
// adapter lookup returns createSyntxTtsAdapter() over an inert transport.
// Admission, settings, model lookup, account selection/health and the usage
// ledger are module fixtures; the handler, core, media account loop, error
// classifier and SYNTX adapter are real. This is NOT evidence of public
// registration, of compatibility with the live service, or of qualification of
// the joined registration source. No network, DNS, database or real credential.
import { Buffer } from "node:buffer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fixtures = vi.hoisted(() => ({
  getProviderCredentialsWithQuotaPreflight: vi.fn(),
  markAccountUnavailable: vi.fn(),
  recordAcceptedJobUsage: vi.fn(async () => {}),
  recordApiKeyUsageForResponse: vi.fn(async (_key, response) => response),
  synthesizeCalls: [],
  adapter: null,
}));

vi.mock("@/shared/constants/providers", async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, AI_PROVIDERS: { ...actual.AI_PROVIDERS, syntx: { id: "syntx", serviceKinds: ["tts"] } } };
});
vi.mock("../../open-sse/handlers/ttsProviders/index.js", async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, getTtsAdapter: (provider) => (provider === "syntx" ? fixtures.adapter : actual.getTtsAdapter(provider)) };
});
vi.mock("@/lib/localDb", () => ({
  getSettings: vi.fn(async () => ({ requireApiKey: false })),
  getApiKeyByKey: vi.fn(async () => null),
  getComboForModel: vi.fn(async () => null),
}));
vi.mock("@/lib/db/repos/usageRepo.js", () => ({ getBillingEpoch: vi.fn(async () => 1) }));
vi.mock("../../src/sse/services/model.js", () => ({
  getModelInfo: vi.fn(async (modelStr) => {
    const [provider, ...rest] = String(modelStr).split("/");
    return { provider, model: rest.join("/") };
  }),
  getComboModels: vi.fn(async () => null),
  getComboCanonicalName: vi.fn(async () => null),
}));
vi.mock("../../src/sse/handlers/modelKind.js", () => ({ modelKindError: vi.fn(async () => null) }));
vi.mock("../../src/sse/services/auth.js", () => ({
  getNoAuthProviderCredentials: vi.fn(),
  getProviderCredentialsWithQuotaPreflight: fixtures.getProviderCredentialsWithQuotaPreflight,
  markAccountUnavailable: fixtures.markAccountUnavailable,
  resolveClientApiKey: vi.fn(async () => ({ apiKey: null, auth: { ok: true } })),
}));
vi.mock("../../src/sse/services/apiKeyPolicy.js", () => ({
  enforceApiKeyModelPolicy: vi.fn(async () => null),
  recordAcceptedJobUsage: fixtures.recordAcceptedJobUsage,
  recordApiKeyUsageForResponse: fixtures.recordApiKeyUsageForResponse,
}));
vi.mock("../../src/sse/services/tokenRefresh.js", () => ({
  checkAndRefreshToken: vi.fn(async (_provider, credentials) => credentials),
  updateProviderCredentials: vi.fn(),
}));

import { createSyntxTtsAdapter } from "../../open-sse/services/providerParity/native-syntx-media/adapters.js";
import { checkFallbackError } from "../../open-sse/services/accountFallback.js";
import { handleTts } from "../../src/sse/handlers/tts.js";

const MODEL = "elevenlabs/eleven_multilingual_v2";
const TEXT = "Hello from the gate.";
const MEDIA_URL = "https://cdn.syntx-fixture.example/speech.bin";
const MP3 = Buffer.concat([Buffer.from("ID3"), Buffer.alloc(200, 7)]);
const WAV = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WAVE"), Buffer.alloc(200, 1)]);
// Synthetic JWT-shaped values; they sign nothing.
const account = (name) => ({
  connectionId: `conn-${name}`,
  connectionName: `Account ${name}`,
  accessToken: `eyJzeW50aGV0aWM.${name}.signature`,
  providerSpecificData: {},
});
const ACCOUNT_A = account("a");
const ACCOUNT_B = account("b");

let sends;
let downloads;
let audio;

const json = (payload) => new Response(JSON.stringify(payload), { status: 200, headers: { "content-type": "application/json" } });

/** Inert SYNTX API: chat create, one generate, one finished poll. */
const apiFetch = async (url, init, credentials) => {
  sends.push({ url: String(url), method: init.method, authorization: init.headers.authorization, credentials });
  const { pathname } = new URL(url);
  if (pathname === "/api/v1/chats") return json({ uuid: "chat-fixture-1" });
  if (pathname === "/api/v1/audio/generate") return json({});
  if (pathname === "/api/v1/chats/chat-fixture-1/messages") {
    return json({ messages: [{ author_id: -1, message_object: [{ object_type: "audio", object_url: MEDIA_URL, completed: true }] }] });
  }
  throw new Error(`Unexpected send: ${url}`);
};

beforeEach(() => {
  sends = [];
  downloads = [];
  audio = MP3;
  fixtures.synthesizeCalls.length = 0;
  const real = createSyntxTtsAdapter({
    fetchImpl: apiFetch,
    wait: async () => {},
    download: {
      lookup: async () => [{ address: "93.184.216.34", family: 4 }],
      fetchImpl: async (url, init) => {
        downloads.push({ url: String(url), headers: init.headers });
        return new Response(audio, { status: 200 });
      },
    },
  });
  fixtures.adapter = {
    ...real,
    synthesize: (...args) => {
      fixtures.synthesizeCalls.push(args);
      return real.synthesize(...args);
    },
  };
  fixtures.getProviderCredentialsWithQuotaPreflight.mockImplementation(async (_provider, excluded) =>
    [ACCOUNT_A, ACCOUNT_B].find((candidate) => !excluded.has(candidate.connectionId)) || null);
  // The real classifier decides whether the loop may move to the next account.
  fixtures.markAccountUnavailable.mockImplementation(async (_id, status, error, provider, model) =>
    checkFallbackError(status, error, 0, provider, null, null, model));
  // Nothing may escape the injected transports.
  vi.stubGlobal("fetch", vi.fn(async (url) => { throw new Error(`Network is closed: ${url}`); }));
  for (const method of ["debug", "log", "warn", "error"]) vi.spyOn(console, method).mockImplementation(() => {});
});

afterEach(() => {
  expect(globalThis.fetch).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

async function speak({ query, bodyFormat } = {}) {
  const request = new Request(`http://localhost/v1/audio/speech${query === undefined ? "" : `?response_format=${query}`}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ model: `syntx/${MODEL}`, input: TEXT, ...(bodyFormat && { response_format: bodyFormat }) }),
    signal: new AbortController().signal,
  });
  const response = await handleTts(request);
  return { request, response };
}

/** The selected connection and the caller's signal reached the real adapter once. */
function expectBinding(request, requested) {
  expect(fixtures.synthesizeCalls).toHaveLength(1);
  const [text, model, credentials, , options] = fixtures.synthesizeCalls[0];
  expect([text, model]).toEqual([TEXT, MODEL]);
  expect(credentials).toBe(ACCOUNT_A);
  expect(options.signal).toBe(request.signal);
  expect(options.requestedResponseFormat).toBe(requested);
}

describe("SYNTX speech named response_format at the /v1/audio/speech handler (mocked activation)", () => {
  it.each([
    ["query mp3", { query: "mp3" }, "mp3"],
    ["body mp3", { bodyFormat: "mp3" }, "mp3"],
    ["query mp3 over a conflicting body wav", { query: "mp3", bodyFormat: "wav" }, "mp3"],
    ["no named format", {}, null],
  ])("succeeds with %s", async (_label, input, requested) => {
    const { request, response } = await speak(input);

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("audio/mp3");
    expect(Buffer.from(await response.arrayBuffer()).equals(MP3)).toBe(true);
    expectBinding(request, requested);
    expect(sends.map((send) => [send.method, new URL(send.url).pathname])).toEqual([
      ["POST", "/api/v1/chats"],
      ["POST", "/api/v1/audio/generate"],
      ["GET", "/api/v1/chats/chat-fixture-1/messages"],
    ]);
    for (const send of sends) {
      expect(send.authorization).toBe(`Bearer ${ACCOUNT_A.accessToken}`);
      expect(send.credentials).toBe(ACCOUNT_A);
    }
    expect(downloads).toEqual([{ url: MEDIA_URL, headers: { accept: "*/*" } }]);
    expect(fixtures.markAccountUnavailable).not.toHaveBeenCalled();
    expect(fixtures.recordApiKeyUsageForResponse).toHaveBeenCalledTimes(1);
    expect(fixtures.recordApiKeyUsageForResponse.mock.calls[0][2]).toMatchObject({ provider: "syntx", connectionId: ACCOUNT_A.connectionId });
  });

  it.each([
    ["query wav", { query: "wav" }, "wav"],
    ["query opus", { query: "opus" }, "opus"],
    // The route's base64 JSON envelope is a named format SYNTX does not list.
    ["query json", { query: "json" }, "json"],
    ["query wav over a conflicting body mp3", { query: "wav", bodyFormat: "mp3" }, "wav"],
    ["body wav", { bodyFormat: "wav" }, "wav"],
  ])("refuses %s with 400 before any send", async (_label, input, requested) => {
    const { request, response } = await speak(input);

    expect(response.status).toBe(400);
    expect((await response.json()).error.message).toContain("SYNTX speech returns mp3 audio");
    expectBinding(request, requested);
    expect(sends).toEqual([]);
    expect(downloads).toEqual([]);
    expect(response.headers.get("x-durindoor-accepted-job")).toBeNull();
    expect(fixtures.recordAcceptedJobUsage).not.toHaveBeenCalled();
    expect(fixtures.recordApiKeyUsageForResponse).not.toHaveBeenCalled();
    // Request-scoped: the classifier keeps the loop on the first account.
    expect(fixtures.getProviderCredentialsWithQuotaPreflight).toHaveBeenCalledTimes(1);
  });

  it("records one accepted job, without replay, when query mp3 is answered with another container", async () => {
    audio = WAV;
    const { request, response } = await speak({ query: "mp3" });

    expect(response.status).toBe(502);
    expect(response.headers.get("x-durindoor-accepted-job")).toBe("1");
    expectBinding(request, "mp3");
    expect(sends.filter((send) => new URL(send.url).pathname === "/api/v1/audio/generate")).toHaveLength(1);
    expect(fixtures.recordAcceptedJobUsage).toHaveBeenCalledTimes(1);
    expect(fixtures.recordAcceptedJobUsage.mock.calls[0][1]).toMatchObject({ provider: "syntx", connectionId: ACCOUNT_A.connectionId });
    expect(fixtures.getProviderCredentialsWithQuotaPreflight).toHaveBeenCalledTimes(1);
  });
});
