// #2770: a client abort must stop the speech account loop.
//
// The speech route forwards the caller's AbortSignal to the core, so an
// upstream speech request is cancelled when the caller disconnects. The core
// reports that cancellation as an ordinary upstream failure (a bad gateway).
// The shared account loop only knew about the abort when the route handed it
// the signal: without it the cancelled account was cooled down, the loop fell
// through to a second credential and a second speech request was sent to a
// provider the caller no longer listens to.
//
// These regressions drive the real public TTS handler and the real shared
// media pipeline. Auth, settings, the core, account health, billing and the
// network are inert stubs, so no database, provider, endpoint, DNS or real
// credential is contacted.
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  core: vi.fn(),
  select: vi.fn(),
  mark: vi.fn(),
  usage: vi.fn(),
  acceptedJob: vi.fn(),
}));

// Settings and the local database.
vi.mock("@/lib/localDb", () => ({
  getSettings: vi.fn(async () => ({})),
  getApiKeyByKey: vi.fn(async () => null),
  getComboForModel: vi.fn(async () => null),
  getCombos: vi.fn(async () => []),
  getCustomModels: vi.fn(async () => []),
  getSyncedModelCatalog: vi.fn(async () => null),
  getProviderNodes: vi.fn(async () => []),
}));

// Authentication, credential selection and account health.
vi.mock("@/sse/services/auth.js", () => ({
  resolveClientApiKey: vi.fn(async () => ({ apiKey: null, auth: { ok: true, apiKeyId: null, billingEpoch: null } })),
  getProviderCredentialsWithQuotaPreflight: m.select,
  getNoAuthProviderCredentials: vi.fn(async () => null),
  markAccountUnavailable: m.mark,
  clearAccountError: vi.fn(),
}));

vi.mock("@/sse/services/model.js", () => ({
  getModelInfo: vi.fn(async (id) => {
    const [provider, ...rest] = String(id).split("/");
    return { provider, model: rest.join("/") };
  }),
  getComboModels: vi.fn(async () => null),
  getComboCanonicalName: vi.fn(async () => null),
}));

vi.mock("@/sse/services/tokenRefresh.js", () => ({
  checkAndRefreshToken: vi.fn(async (_provider, credentials) => credentials),
  updateProviderCredentials: vi.fn(),
}));

// Billing and key policy.
vi.mock("@/sse/services/apiKeyPolicy.js", () => ({
  enforceApiKeyModelPolicy: vi.fn(async () => null),
  recordApiKeyUsage: vi.fn(),
  recordApiKeyUsageForResponse: m.usage,
  recordAcceptedJobUsage: m.acceptedJob,
}));

vi.mock("@/sse/utils/requestCorrelation.js", () => ({
  captureRequestBillingEpoch: vi.fn(async () => {}),
  getRequestId: () => "tts-route-abort",
  withRequestCorrelation: (handler) => handler,
}));

vi.mock("@/sse/services/mediaRoutes.js", () => ({
  wantsDefaultRoute: () => false,
  resolveMediaRoute: vi.fn(),
  defaultRouteComboOptions: () => ({}),
}));

vi.mock("open-sse/services/comboRoutingPolicy.js", () => ({ getComboRoutingPolicy: vi.fn(async () => null) }));

// The speech core.
vi.mock("open-sse/handlers/ttsCore.js", () => ({ handleTtsCore: m.core }));

// The network: any physical send fails loudly instead of reaching a provider.
vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("Unexpected network request"); }));

const { handleTts } = await import("@/sse/handlers/tts.js");

// A credentialed speech provider: its account lives in the shared account loop.
const MODEL = "elevenlabs/eleven_v4";

function speechRequest({ controller, model = MODEL, input = "hello from the gate" } = {}) {
  return new Request("http://localhost/v1/audio/speech?response_format=mp3", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ model, input }),
    signal: controller?.signal,
  });
}

/**
 * A core that stays pending until the test releases it. A later attempt — the
 * fallback the loop must not take — answers at once, so the loop always ends.
 */
function deferCore(result) {
  let release = null;
  let first = true;
  m.core.mockImplementation(() => {
    if (!first) return Promise.resolve(result);
    first = false;
    return new Promise((resolve) => { release = resolve; });
  });
  return (value) => release(value);
}

beforeEach(() => {
  vi.clearAllMocks();
  // A bounded account list: two accounts, then the pool is exhausted. The loop
  // can never spin on the same account forever.
  m.select.mockImplementation(async (_provider, excluded) => {
    if (excluded.size >= 2) return { allRateLimited: true, lastError: "exhausted" };
    return { connectionId: `account-${excluded.size + 1}`, apiKey: "provider-key" };
  });
  m.mark.mockResolvedValue({ shouldFallback: true });
  m.core.mockResolvedValue({ success: false, status: 502, error: "upstream failure" });
  m.usage.mockImplementation(async (_key, response) => response);
  m.acceptedJob.mockResolvedValue(undefined);
});

describe("speech route: client abort", () => {
  it("answers 499 when the deferred core reports the abort, without cooling the account or trying a second credential", async () => {
    const controller = new AbortController();
    const release = deferCore({ success: false, status: 502, error: "This operation was aborted" });
    const request = speechRequest({ controller });
    const pending = handleTts(request);
    await vi.waitFor(() => expect(m.core).toHaveBeenCalledTimes(1));

    // The caller disconnects while the upstream speech request is in flight.
    controller.abort();
    // The cancelled upstream request surfaces as an ordinary upstream failure.
    release({ success: false, status: 502, error: "This operation was aborted" });

    const response = await pending;
    expect(response.status).toBe(499);
    // The cancelled account is not cooled down.
    expect(m.mark).not.toHaveBeenCalled();
    // The loop never falls through to a second credential.
    expect(m.select).toHaveBeenCalledTimes(1);
    expect(m.core).toHaveBeenCalledTimes(1);
    // A cancelled request is never billed.
    expect(m.usage).not.toHaveBeenCalled();
    expect(m.acceptedJob).not.toHaveBeenCalled();
  });

  it("answers 499 for a request that is already aborted, before any credential or core call", async () => {
    const controller = new AbortController();
    controller.abort();

    const response = await handleTts(speechRequest({ controller }));

    expect(response.status).toBe(499);
    expect(m.select).not.toHaveBeenCalled();
    expect(m.core).not.toHaveBeenCalled();
    expect(m.mark).not.toHaveBeenCalled();
    expect(m.usage).not.toHaveBeenCalled();
    expect(m.acceptedJob).not.toHaveBeenCalled();
  });

  it("hands the caller's signal to the core and bills a request that stays connected", async () => {
    const controller = new AbortController();
    m.core.mockResolvedValue({
      success: true,
      audioBuffered: true,
      response: new Response("audio-bytes", { status: 200 }),
      accounting: { nativeUnits: { characters: 5 } },
    });
    const request = speechRequest({ controller });

    const response = await handleTts(request);

    expect(response.status).toBe(200);
    expect(await response.text()).toBe("audio-bytes");
    expect(m.core.mock.calls[0][0].signal).toBe(request.signal);
    expect(m.select).toHaveBeenCalledTimes(1);
    expect(m.mark).not.toHaveBeenCalled();
    expect(m.usage).toHaveBeenCalledTimes(1);
    expect(m.acceptedJob).not.toHaveBeenCalled();
  });

  it("keeps an accepted job billable when the caller disconnects mid-flight", async () => {
    const controller = new AbortController();
    const release = deferCore({
      success: false,
      status: 502,
      error: "This operation was aborted",
      acceptedJob: { id: "job-1", state: "accepted" },
      response: Response.json({ id: "job-1" }, { status: 200 }),
    });
    const pending = handleTts(speechRequest({ controller }));
    await vi.waitFor(() => expect(m.core).toHaveBeenCalledTimes(1));

    controller.abort();
    release({
      success: false,
      status: 502,
      error: "This operation was aborted",
      acceptedJob: { id: "job-1", state: "accepted" },
      response: Response.json({ id: "job-1" }, { status: 200 }),
    });

    const response = await pending;
    // The provider already accepted the job, so its answer reaches the caller.
    expect(response.status).toBe(200);
    expect(m.acceptedJob).toHaveBeenCalledTimes(1);
    expect(m.usage).not.toHaveBeenCalled();
    expect(m.mark).not.toHaveBeenCalled();
    expect(m.select).toHaveBeenCalledTimes(1);
  });

  it("still cools the account down and falls back when the provider fails without an abort", async () => {
    const controller = new AbortController();
    m.core
      .mockResolvedValueOnce({ success: false, status: 502, error: "upstream failure" })
      .mockResolvedValueOnce({
        success: true,
        audioBuffered: true,
        response: new Response("audio-bytes", { status: 200 }),
        accounting: {},
      });

    const response = await handleTts(speechRequest({ controller }));

    expect(response.status).toBe(200);
    expect(m.mark).toHaveBeenCalledTimes(1);
    expect(m.core).toHaveBeenCalledTimes(2);
    expect(m.select).toHaveBeenCalledTimes(2);
    expect(m.usage).toHaveBeenCalledTimes(1);
  });

  it("keeps the provider error mapping for a failure that is not an abort", async () => {
    const controller = new AbortController();
    m.core.mockResolvedValue({ success: false, status: 502, error: "upstream failure" });
    m.mark.mockResolvedValue({ shouldFallback: false });

    const response = await handleTts(speechRequest({ controller }));

    expect(response.status).toBe(502);
    expect((await response.json()).error.message).toBe("upstream failure");
    expect(m.mark).toHaveBeenCalledTimes(1);
    expect(m.core).toHaveBeenCalledTimes(1);
    expect(m.usage).not.toHaveBeenCalled();
  });
});
