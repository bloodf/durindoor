// A 503 on the billable job submit of the staged, unregistered Gladia
// transcription adapter is uncertain accepted work (#2034). Nothing proves a
// 503 was refused before Gladia took the job, so it keeps status 503 and a
// bounded Retry-After but carries an unknown-cost accepted job, and the
// account loop must not send the same audio from another account. The free
// upload and the free result reads keep their unmarked behavior.
//
// Closed mocks only: every physical send under the real proxyAwareFetch goes
// to a mocked transport, an unexpected send fails, and every key is synthetic.
//
// The route tests run the real /v1/audio/transcriptions handler, account loop
// and accepted-job usage recorder. Gladia is not registered, so these tests
// stand in for registration: a `gladia` provider entry and the handleSttCore
// branch described in the module's registration.json. Account selection,
// account health and ledger persistence are mocks. Passing here says nothing
// about Gladia's live service or billing.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const PROVIDER = vi.hoisted(() => "gladia");
const state = vi.hoisted(() => ({ adapter: null, accounts: [] }));
const authMocks = vi.hoisted(() => ({
  getProviderCredentialsWithQuotaPreflight: vi.fn(async (_provider, excluded) =>
    state.accounts.find((account) => !excluded.has(account.connectionId)) ?? null),
  // Always offers fallback: only the accepted job may stop the loop.
  markAccountUnavailable: vi.fn(async () => ({ shouldFallback: true, cooldownMs: 0 })),
  clearAccountError: vi.fn(async () => {}),
}));
const saveRequestUsage = vi.hoisted(() => vi.fn(async () => true));

vi.mock("@/lib/localDb", () => ({
  saveRequestUsage,
  getSettings: async () => ({}),
  getApiKeyByKey: async () => null,
  getApiKeyById: async () => null,
  getApiKeyUsageTotals: async () => null,
  getComboForModel: async () => null,
  getCustomModels: async () => [],
  getSyncedModelCatalog: async () => null,
  getProviderNodes: async () => [],
}));
vi.mock("@/sse/services/auth.js", () => ({
  resolveClientApiKey: async () => ({ apiKey: "client-SYNTHETIC-key", auth: { ok: true, apiKeyId: "client-key-id" } }),
  hasValidCliToken: async () => false,
  extractApiKey: () => "client-SYNTHETIC-key",
  getNoAuthProviderCredentials: vi.fn(async () => null),
  ...authMocks,
}));
vi.mock("@/sse/services/model.js", () => ({
  getModelInfo: async (value) => { const [provider, ...model] = value.split("/"); return { provider, model: model.join("/") }; },
}));
vi.mock("@/sse/services/apiKeyPolicy.js", async (original) => ({ ...await original(), enforceApiKeyModelPolicy: async () => null }));
vi.mock("@/sse/services/mediaRoutes.js", () => ({
  wantsDefaultRoute: () => false, resolveMediaRoute: vi.fn(), defaultRouteComboOptions: () => ({}), supportsTranslation: () => true,
}));
vi.mock("@/shared/constants/providers", async (original) => {
  const actual = await original();
  return { ...actual, AI_PROVIDERS: { ...actual.AI_PROVIDERS, [PROVIDER]: { serviceKinds: ["stt"], sttConfig: { authType: "apikey" } } } };
});
vi.mock("open-sse/handlers/sttCore.js", () => ({
  handleSttCore: ({ provider, model, formData, kind, credentials, signal }) => {
    if (provider !== PROVIDER) throw new Error(`Unexpected provider: ${provider}`);
    return state.adapter.transcribe({ model, formData, credentials, kind, signal });
  },
}));

const {
  __clearProxyDispatchersForTesting, __setOriginalFetchForTesting, __setProxyDispatcherForTesting,
} = await import("../../open-sse/utils/proxyFetch.js");
const { GLADIA_PRE_RECORDED_URL, GLADIA_UPLOAD_URL, createGladiaSttAdapter } =
  await import("../../open-sse/services/providerParity/native-gladia-stt/index.js");
const { refusal } = await import("../../open-sse/services/providerParity/native-gladia-stt/http.js");
const { ACCEPTED_JOB_HEADER } = await import("../../open-sse/services/combo.js");
const { MAX_RATE_LIMIT_COOLDOWN_MS } = await import("../../open-sse/config/errorConfig.js");
const { handleStt } = await import("@/sse/handlers/stt.js");

const PROXY_A = "http://legacy-proxy-a.invalid:8080";
const PROXY_B = "http://legacy-proxy-b.invalid:8080";
const KEY_A = "gladia-SYNTHETIC-503-a-0001";
const KEY_B = "gladia-SYNTHETIC-503-b-0002";
const AUDIO_URL = "https://api.gladia.io/file/audio-503";
const POLL_URL = `${GLADIA_PRE_RECORDED_URL}/job-503`;
const SECRET_TEXT = "secret-upstream-detail /srv/worker.js:12";

// A connection with its own key and a legacy, non-strict proxy (or none).
const connection = (apiKey, connectionId, proxyUrl) => ({
  apiKey, connectionId, connectionName: connectionId,
  providerSpecificData: proxyUrl
    ? { proxyMode: "legacy", connectionProxyEnabled: true, connectionProxyUrl: proxyUrl, strictProxy: false }
    : { disableEnvProxy: true },
});
const CRED_A = connection(KEY_A, "gladia-a", PROXY_A);
const CRED_B = connection(KEY_B, "gladia-b", PROXY_B);
const CRED_DIRECT = connection(KEY_A, "gladia-direct", null);

const json = (value, status = 200, headers = {}) =>
  new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json", ...headers } });
const uploaded = () => json({ audio_url: AUDIO_URL });
const created = () => json({ id: "job-503", result_url: POLL_URL });
const done = () => json({ id: "job-503", status: "done", result: { transcription: { full_transcript: "recovered text" } } });
const leaky = (status, headers = {}) => json({ message: `${SECRET_TEXT} ${KEY_A}` }, status, headers);

/** Shapes of a 503 body. None is proof that no work was done. */
const BODIES = {
  absent: (headers) => new Response(null, { status: 503, headers }),
  empty: (headers) => new Response("", { status: 503, headers }),
  json: (headers) => leaky(503, headers),
  html: (headers) => new Response(`<html>503 ${SECRET_TEXT} ${KEY_A}</html>`, { status: 503, headers: { "content-type": "text/html", ...headers } }),
  oversized: (headers) => new Response(`${SECRET_TEXT} ${"x".repeat(256 * 1024)}`, { status: 503, headers }),
  // A job named by a refused answer is neither polled nor trusted.
  "job-naming": (headers) => json({ id: "job-503", result_url: POLL_URL, message: SECRET_TEXT }, 503, headers),
};

/** A 503 whose body starts and never ends. `onCancel` sees the adapter let go of it. */
const stalled503 = (onCancel = () => {}) => new Response(new ReadableStream({
  start(controller) { controller.enqueue(new TextEncoder().encode(`{"message":"${SECRET_TEXT}`)); },
  cancel: onCancel,
}), { status: 503, headers: { "content-type": "application/json", "retry-after": "5" } });

let dispatchers;
let sends;
let steps;
let restoreFetch;
let logged;

const stepOf = (url) => (url === GLADIA_UPLOAD_URL ? "upload" : url === GLADIA_PRE_RECORDED_URL ? "create" : url === POLL_URL ? "poll" : url);
const transport = async (url, init) => {
  const leg = Object.entries(dispatchers).find(([, dispatcher]) => init?.dispatcher === dispatcher)?.[0] ?? "direct";
  sends.push({ step: stepOf(String(url)), leg, init });
  const step = steps.shift();
  if (!step) throw new Error(`Unexpected physical send: ${url}`);
  return typeof step === "function" ? step(String(url), init) : step;
};
const serve = (...list) => { steps = list; };
/** What a second account, or a direct resend, would need to succeed. Left unused when nothing is replayed. */
const replayBait = () => [uploaded(), created(), done()];
const trace = () => sends.map((send) => `${send.step}:${send.leg}`);
// Lets any late resend show up before the trace is read.
const settle = () => new Promise((resolve) => setTimeout(resolve, 30));

const fastWait = async (_ms, signal) => { if (signal?.aborted) throw signal.reason; };
// No fetchImpl: the adapter's default transport, proxyAwareFetch.
const adapter = (extra = {}) => createGladiaSttAdapter({ wait: fastWait, ...extra });
const audio = () => new File([Buffer.from("RIFFfakeaudio")], "clip.wav", { type: "audio/wav" });
const transcribe = (stt, { credentials = CRED_A, signal } = {}) => {
  const formData = new FormData();
  formData.append("file", audio());
  return stt.transcribe({ model: "solaria-1", formData, credentials, kind: "transcription", signal });
};
const route = (signal) => {
  const body = new FormData();
  body.set("model", `${PROVIDER}/solaria-1`);
  body.set("file", audio());
  return handleStt(new Request("http://localhost/v1/audio/transcriptions", { method: "POST", body, signal }));
};

const expectNoLeak = (value) => {
  const text = JSON.stringify(value);
  for (const secret of [KEY_A, KEY_B, "secret-upstream-detail", "/srv/worker.js"]) expect(text).not.toContain(secret);
};

const expectSubmitUnknown = (result) => {
  expect(result).toMatchObject({ success: false, status: 503 });
  expect(result.local).toBeUndefined();
  expect(result.quotaExhausted).toBeUndefined();
  expect(result.accounting).toBeUndefined();
  expect(result.usageValue).toBeUndefined();
  expect(result.acceptedJob).toMatchObject({
    modality: "stt", tokens: {}, nativeUnits: {}, cost: null, costStatus: "unknown", costSource: "accepted-job",
  });
  expect(result.acceptedJob.meta).toEqual({ jobState: "submit-unknown" });
  expect(result.response.status).toBe(503);
};

beforeEach(() => {
  sends = [];
  steps = [];
  logged = [];
  vi.clearAllMocks();
  state.adapter = adapter();
  state.accounts = [CRED_A, CRED_B];
  dispatchers = { proxyA: { dispatch: vi.fn() }, proxyB: { dispatch: vi.fn() } };
  restoreFetch = __setOriginalFetchForTesting(transport);
  __setProxyDispatcherForTesting(PROXY_A, dispatchers.proxyA);
  __setProxyDispatcherForTesting(PROXY_B, dispatchers.proxyB);
  for (const method of ["log", "info", "debug", "warn", "error"]) {
    vi.spyOn(console, method).mockImplementation((...args) => { logged.push(args.map(String).join(" ")); });
  }
});

afterEach(() => {
  restoreFetch();
  __clearProxyDispatchersForTesting();
  vi.restoreAllMocks();
});

describe("Gladia job submit 503: uncertain accepted work", () => {
  it.each(Object.entries(BODIES))("with a body that is %s: one send, native 503, unknown cost, nothing quoted", async (_name, make) => {
    serve(uploaded(), make({ "retry-after": "30" }), ...replayBait());
    const before = Date.now();
    const result = await transcribe(adapter());
    await settle();
    expect(trace()).toEqual(["upload:proxyA", "create:proxyA"]);
    expectSubmitUnknown(result);
    expect(result.resetsAtMs).toBeGreaterThanOrEqual(before + 30_000);
    expect(result.resetsAtMs).toBeLessThanOrEqual(Date.now() + 30_000);
    expect(Number(result.response.headers.get("retry-after"))).toBeGreaterThanOrEqual(29);
    expect(Number(result.response.headers.get("retry-after"))).toBeLessThanOrEqual(30);
    expectNoLeak([result, await result.response.text(), logged]);
  });

  it("sends once on a connection without a proxy", async () => {
    serve(uploaded(), leaky(503), ...replayBait());
    const result = await transcribe(adapter(), { credentials: CRED_DIRECT });
    await settle();
    expect(trace()).toEqual(["upload:direct", "create:direct"]);
    expectSubmitUnknown(result);
  });

  it("keeps an HTTP-date Retry-After", async () => {
    const at = Math.floor((Date.now() + 120_000) / 1000) * 1000;
    serve(uploaded(), BODIES.absent({ "retry-after": new Date(at).toUTCString() }));
    const result = await transcribe(adapter());
    expectSubmitUnknown(result);
    expect(result.resetsAtMs).toBe(at);
    expect(result.rateLimitEvidence).toMatchObject({ source: "retry_after", resetAtMs: at });
  });

  it("keeps a Retry-After at the seven-day bound", async () => {
    const seconds = MAX_RATE_LIMIT_COOLDOWN_MS / 1000;
    serve(uploaded(), BODIES.absent({ "retry-after": String(seconds) }));
    const result = await transcribe(adapter());
    expectSubmitUnknown(result);
    expect(result.resetsAtMs).toBeLessThanOrEqual(Date.now() + MAX_RATE_LIMIT_COOLDOWN_MS);
    expect(Number(result.response.headers.get("retry-after"))).toBeGreaterThanOrEqual(seconds - 1);
  });

  it.each([
    ["no value", undefined],
    ["one second past the seven-day bound", String(MAX_RATE_LIMIT_COOLDOWN_MS / 1000 + 1)],
    ["a huge value", "999999999999999999"],
    ["a negative number", "-3000"],
    ["a date in the past", "Wed, 21 Oct 2015 07:28:00 GMT"],
    ["free text", `soon ${SECRET_TEXT}`],
  ])("drops a Retry-After with %s and stays an accepted job", async (_name, value) => {
    serve(uploaded(), BODIES.absent(value === undefined ? {} : { "retry-after": value }));
    const result = await transcribe(adapter());
    expectSubmitUnknown(result);
    expect(result.resetsAtMs ?? null).toBeNull();
    expect(result.rateLimitEvidence).toBeUndefined();
    expect(result.response.headers.get("retry-after")).toBeNull();
    expectNoLeak(result);
  });

  it("bounds a stalled 503 body and sends nothing more", async () => {
    const cancelled = vi.fn();
    serve(uploaded(), stalled503(cancelled), ...replayBait());
    const result = await transcribe(adapter());
    await settle();
    expect(trace()).toEqual(["upload:proxyA", "create:proxyA"]);
    expectSubmitUnknown(result);
    expect(cancelled).toHaveBeenCalled();
    expectNoLeak([result, logged]);
  });

  it("stays an accepted job when the caller aborts while the 503 body stalls", async () => {
    const controller = new AbortController();
    serve(uploaded(), () => { setTimeout(() => controller.abort(), 10); return stalled503(); }, ...replayBait());
    const result = await transcribe(adapter(), { signal: controller.signal });
    await settle();
    expect(trace()).toEqual(["upload:proxyA", "create:proxyA"]);
    expectSubmitUnknown(result);
    expectNoLeak([result, logged]);
  });

  it("stays an accepted job when the submit deadline passes while the 503 body stalls", async () => {
    serve(uploaded(), stalled503(), ...replayBait());
    const result = await transcribe(adapter({ callTimeoutMs: 25 }));
    await settle();
    expect(trace()).toEqual(["upload:proxyA", "create:proxyA"]);
    expectSubmitUnknown(result);
  });
});

describe("Gladia answers that are not an uncertain submit stay unmarked or unchanged", () => {
  it("keeps a plain submit 429 free of accepted work", async () => {
    serve(uploaded(), leaky(429, { "retry-after": "30" }));
    const result = await transcribe(adapter());
    expect(result).toMatchObject({ success: false, status: 429 });
    expect(result.acceptedJob).toBeUndefined();
    expect(result.resetsAtMs).toBeGreaterThan(Date.now());
    expectNoLeak(result);
  });

  it("keeps a free upload 503 free of accepted work, sent once and never submitted", async () => {
    serve(leaky(503, { "retry-after": "30" }), ...replayBait());
    const result = await transcribe(adapter());
    await settle();
    expect(trace()).toEqual(["upload:proxyA"]);
    expect(result).toMatchObject({ success: false, status: 503 });
    expect(result.acceptedJob).toBeUndefined();
    expect(result.resetsAtMs).toBeGreaterThan(Date.now());
    expectNoLeak(result);
  });

  it("gives a nonbillable 503 refusal no accepted-job marker", () => {
    const result = refusal(503, { modality: "stt", label: "read", billable: false, retryAfter: "30" });
    expect(result).toMatchObject({ success: false, status: 503 });
    expect(result.acceptedJob).toBeUndefined();
  });

  it("keeps reading the result past a 503 and reports a plain success", async () => {
    serve(uploaded(), created(), leaky(503), done());
    const result = await transcribe(adapter());
    expect(trace()).toEqual(["upload:proxyA", "create:proxyA", "poll:proxyA", "poll:proxyA"]);
    expect(result.success).toBe(true);
    expect(result.acceptedJob).toBeUndefined();
    expect(await result.response.json()).toEqual({ text: "recovered text" });
  });

  it("keeps the created job's own tracking when result reads answer 503 until the window closes", async () => {
    let clock = 0;
    const stt = adapter({ now: () => clock, pollWindowMs: 40, wait: async () => { clock += 20; } });
    serve(uploaded(), created(), leaky(503), leaky(503));
    const result = await transcribe(stt);
    expect(sends.filter((send) => send.step === "create")).toHaveLength(1);
    expect(result).toMatchObject({ success: false, status: 504 });
    expect(result.acceptedJob.meta).toEqual({ jobState: "poll-timeout", jobId: "job-503" });
    expectNoLeak(result);
  });
});

describe("Gladia submit 503 at the transcription route's account loop", () => {
  const selections = () => authMocks.getProviderCredentialsWithQuotaPreflight.mock.calls.length;
  const receipts = () => saveRequestUsage.mock.calls.map(([receipt]) => receipt);
  const unknownReceipt = {
    provider: PROVIDER, model: "solaria-1", connectionId: "gladia-a", apiKeyId: "client-key-id",
    endpoint: "/v1/audio/transcriptions", modality: "stt", status: "accepted",
    tokens: {}, nativeUnits: {}, cost: null, costStatus: "unknown", costSource: "accepted-job",
    meta: { jobState: "submit-unknown" },
  };

  it("sends no audio from a second account and records one unknown-cost receipt on the selected one", async () => {
    serve(uploaded(), leaky(503, { "retry-after": "30" }), ...replayBait());
    const response = await route();
    await settle();
    expect(trace()).toEqual(["upload:proxyA", "create:proxyA"]);
    for (const send of sends) expect(new Headers(send.init.headers).get("x-gladia-key")).toBe(KEY_A);
    expect(selections()).toBe(1);
    expect(authMocks.markAccountUnavailable).toHaveBeenCalledTimes(1);
    expect(authMocks.markAccountUnavailable.mock.calls[0].slice(0, 2)).toEqual(["gladia-a", 503]);
    expect(response.status).toBe(503);
    expect(Number(response.headers.get("retry-after"))).toBeGreaterThanOrEqual(29);
    expect(Number(response.headers.get("retry-after"))).toBeLessThanOrEqual(30);
    // Tells a combo not to send the same audio to another model.
    expect(response.headers.get(ACCEPTED_JOB_HEADER)).toBe("1");
    expect(receipts()).toHaveLength(1);
    expect(receipts()[0]).toMatchObject(unknownReceipt);
    expectNoLeak([receipts(), await response.text(), authMocks.markAccountUnavailable.mock.calls.map((call) => call.slice(0, 5)), logged]);
  });

  it("records the receipt once and sends nothing more when the caller leaves while the 503 body stalls", async () => {
    const controller = new AbortController();
    serve(uploaded(), () => { setTimeout(() => controller.abort(), 10); return stalled503(); }, ...replayBait());
    const response = await route(controller.signal);
    await settle();
    expect(trace()).toEqual(["upload:proxyA", "create:proxyA"]);
    expect(selections()).toBe(1);
    expect(authMocks.markAccountUnavailable).not.toHaveBeenCalled();
    expect(response.status).toBe(503);
    expect(response.headers.get(ACCEPTED_JOB_HEADER)).toBe("1");
    expect(receipts()).toHaveLength(1);
    expect(receipts()[0]).toMatchObject(unknownReceipt);
    expectNoLeak([receipts(), logged]);
  });

  it.each([
    ["a plain submit 429", () => [uploaded(), leaky(429)], ["upload:proxyA", "create:proxyA"]],
    ["a free upload 503", () => [leaky(503)], ["upload:proxyA"]],
  ])("still moves to the next account after %s, with no accepted receipt", async (_name, first, firstTrace) => {
    serve(...first(), ...replayBait());
    const response = await route();
    expect(trace()).toEqual([...firstTrace, "upload:proxyB", "create:proxyB", "poll:proxyB"]);
    expect(selections()).toBe(2);
    expect(response.status).toBe(200);
    expect(response.headers.get(ACCEPTED_JOB_HEADER)).toBeNull();
    expect(receipts()).toHaveLength(1);
    expect(receipts()[0]).toMatchObject({ connectionId: "gladia-b" });
    expect(receipts()[0].status).not.toBe("accepted");
  });
});
