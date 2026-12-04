// Review 3: POST /v1/audio/speech?response_format=wav with a grok-cli model
// used to submit and return mp3. The route never passed the named format to
// the Grok CLI adapter, and the adapter ignored it. These cases drive the real
// route handler, the real media account loop, the real token-refresh check,
// the real core and the real Grok adapter over an inert transport that fails
// on any request it was not told to expect. Only admission, settings, model
// lookup, account selection and the usage ledger are module fixtures. Every
// token is synthetic; no network, DNS or provider is contacted.
import { Buffer } from "node:buffer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fixtures = vi.hoisted(() => ({
  getProviderCredentialsWithQuotaPreflight: vi.fn(),
  markAccountUnavailable: vi.fn(async () => ({ shouldFallback: true })),
  recordAcceptedJobUsage: vi.fn(async () => {}),
  recordApiKeyUsageForResponse: vi.fn(async (_key, response) => response),
  checkAndRefreshToken: vi.fn(),
}));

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
// The real refresh check, observed: it renews only an expiring token.
vi.mock("../../src/sse/services/tokenRefresh.js", async (importOriginal) => {
  const actual = await importOriginal();
  fixtures.checkAndRefreshToken.mockImplementation(actual.checkAndRefreshToken);
  return { ...actual, checkAndRefreshToken: fixtures.checkAndRefreshToken };
});

import { __setOriginalFetchForTesting } from "../../open-sse/utils/proxyFetch.js";
import { handleTts } from "../../src/sse/handlers/tts.js";

const TEXT = "Speak, friend, and enter.";
const ACCESS_TOKEN = "synthetic-grok-access-token";
const REFRESH_TOKEN = "synthetic-grok-refresh-token";
const MP3 = Buffer.concat([Buffer.from("ID3"), Buffer.alloc(256, 7)]);
const WAV = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4, 0), Buffer.from("WAVE"), Buffer.alloc(256, 3)]);
const ACCOUNT = {
  connectionId: "synthetic-grok-cli",
  connectionName: "synthetic",
  accessToken: ACCESS_TOKEN,
  refreshToken: REFRESH_TOKEN,
  expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
  providerSpecificData: { disableEnvProxy: true },
};

let sends;
let steps;
let restoreFetch;

const audio = (bytes, type) => new Response(bytes, { status: 200, headers: { "content-type": type } });
const speech = (query = "", body = {}) => new Request(`http://localhost/v1/audio/speech${query}`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ model: "grok-cli/grok-tts", input: TEXT, ...body }),
});

beforeEach(() => {
  sends = [];
  steps = [];
  restoreFetch = __setOriginalFetchForTesting(vi.fn(async (url, init) => {
    sends.push({ url: String(url), init });
    const step = steps.shift();
    if (!step) throw new Error(`Unexpected request: ${url}`);
    return step;
  }));
  for (const fixture of Object.values(fixtures)) fixture.mockClear();
  fixtures.getProviderCredentialsWithQuotaPreflight.mockImplementation(async (_provider, excluded) =>
    (excluded?.has(ACCOUNT.connectionId) ? null : { ...ACCOUNT }));
  for (const method of ["debug", "log", "info", "warn", "error"]) vi.spyOn(console, method).mockImplementation(() => {});
});

afterEach(() => {
  restoreFetch();
  vi.restoreAllMocks();
});

function expectSingleGrokSend() {
  expect(sends).toHaveLength(1);
  expect(sends[0].url).toBe("https://api.x.ai/v1/tts");
  expect(sends[0].init.headers.Authorization ?? sends[0].init.headers.authorization).toBe(`Bearer ${ACCESS_TOKEN}`);
  return JSON.parse(sends[0].init.body);
}

async function expectNoRefresh() {
  // The refresh check ran on the unexpired token and handed it back unchanged.
  expect(fixtures.checkAndRefreshToken).toHaveBeenCalledTimes(1);
  for (const call of fixtures.checkAndRefreshToken.mock.results) {
    const creds = await call.value;
    expect(creds.accessToken).toBe(ACCESS_TOKEN);
    expect(creds.refreshToken).toBe(REFRESH_TOKEN);
  }
}

describe("fix-review3: Grok CLI speech honours the requested response_format", () => {
  it("submits and answers wav for ?response_format=wav through the route", async () => {
    steps = [audio(WAV, "audio/wav")];
    const response = await handleTts(speech("?response_format=wav"));

    expect(response.status).toBe(200);
    expect(Buffer.from(await response.arrayBuffer()).equals(WAV)).toBe(true);
    const payload = expectSingleGrokSend();
    expect(payload.output_format.codec).toBe("wav");
    expect(payload).toMatchObject({ text: TEXT, voice_id: "eve", language: "auto" });
    await expectNoRefresh();
    expect(fixtures.markAccountUnavailable).not.toHaveBeenCalled();
  });

  it("still uses the body response_format when there is no query", async () => {
    steps = [audio(WAV, "audio/wav")];
    const response = await handleTts(speech("", { response_format: "wav" }));

    expect(response.status).toBe(200);
    expect(Buffer.from(await response.arrayBuffer()).equals(WAV)).toBe(true);
    expect(expectSingleGrokSend().output_format.codec).toBe("wav");
  });

  it("refuses ?response_format=flac with 400, no upstream request and no token refresh", async () => {
    const response = await handleTts(speech("?response_format=flac"));

    expect(response.status).toBe(400);
    expect((await response.json()).error.message).toContain("mp3, wav, pcm, mulaw, alaw");
    expect(sends).toHaveLength(0);
    await expectNoRefresh();
    expect(fixtures.recordApiKeyUsageForResponse).not.toHaveBeenCalled();
    expect(fixtures.recordAcceptedJobUsage).not.toHaveBeenCalled();
  });

  it("keeps mp3 as the default when no format is named", async () => {
    steps = [audio(MP3, "audio/mpeg")];
    const response = await handleTts(speech());

    expect(response.status).toBe(200);
    expect(Buffer.from(await response.arrayBuffer()).equals(MP3)).toBe(true);
    expect(expectSingleGrokSend().output_format.codec).toBe("mp3");
  });
});
