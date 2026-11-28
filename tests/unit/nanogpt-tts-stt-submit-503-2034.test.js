// A 503 answer to a billable submit of the staged, unregistered NanoGPT speech
// (TTS) and transcription (STT) adapters (#2034). Nothing shows NanoGPT did no
// work before a 503, so it keeps status 503 and a bounded Retry-After and
// carries an unknown-cost accepted job. These two POSTs are the module's only
// requests: it has no upload, poll, result or discovery call.
//
// The adapters run on their default transport, the real proxyAwareFetch, with
// every physical send captured by a mocked fetch; account fallback runs the
// real runMediaAccounts with selection, account health and the receipt writer
// stubbed. No socket, network or live account is used, and every key is
// synthetic. Passing here says nothing about the live service. See
// internal/docs/port-reports/2034-nanogpt-tts-stt-submit-503.md.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const markAccountUnavailable = vi.fn(async () => ({ shouldFallback: true, cooldownMs: 0 }));
vi.mock("../../src/sse/services/auth.js", () => ({
  markAccountUnavailable: (...args) => markAccountUnavailable(...args),
  getProviderCredentialsWithQuotaPreflight: vi.fn(async () => null),
}));

const { __clearProxyDispatchersForTesting, __setOriginalFetchForTesting, __setProxyDispatcherForTesting } =
  await import("../../open-sse/utils/proxyFetch.js");
const {
  NANOGPT_SPEECH_URL, NANOGPT_TRANSCRIPTION_URL, createNanogptSttAdapter, createNanogptTtsAdapter,
  nanogptDocumentedSttAdapter, nanogptDocumentedTtsAdapter, nanogptSttAdapter, nanogptTtsAdapter,
} = await import("../../open-sse/services/providerParity/native-nanogpt-tts-stt/index.js");
const { runMediaAccounts } = await import("../../src/sse/handlers/media/pipeline.js");

const PROXY_A = "http://legacy-proxy-a.invalid:8080";
const PROXY_B = "http://legacy-proxy-b.invalid:8080";
const KEY_A = "sk-nano-SYNTHETIC-503-a-0001";
const KEY_B = "sk-nano-SYNTHETIC-503-b-0002";
const SECRET_TEXT = "secret-upstream-detail /srv/worker.js:12";
const SEVEN_DAYS_S = 7 * 24 * 60 * 60;
const WAV = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WAVE"), Buffer.alloc(64, 1)]);

// A connection with its own key and its own legacy (best-effort) proxy, where
// proxyAwareFetch is allowed to fall back to a direct send; or no proxy.
const connection = (connectionId, apiKey, proxyUrl) => ({
  connectionId,
  apiKey,
  providerSpecificData: proxyUrl
    ? { proxyMode: "legacy", connectionProxyEnabled: true, connectionProxyUrl: proxyUrl, strictProxy: false }
    : { disableEnvProxy: true },
});
const CRED_A = connection("acct-a", KEY_A, PROXY_A);
const CRED_B = connection("acct-b", KEY_B, PROXY_B);

const answer = (status, body, headers = {}) => () => new Response(body, { status, headers });
const jsonAnswer = (status, headers = {}) =>
  answer(status, JSON.stringify({ error: { message: `${SECRET_TEXT} ${KEY_A}` } }), { "content-type": "application/json", ...headers });

/** 503 bodies. None may change the outcome or reach the result. */
const BODIES_503 = {
  absent: (headers) => answer(503, null, headers),
  empty: (headers) => answer(503, "", headers),
  "JSON error echoing the key": (headers) => jsonAnswer(503, headers),
  "malformed JSON": (headers) => answer(503, `{"error": "unterminated ${SECRET_TEXT} ${KEY_A}`, { "content-type": "application/json", ...headers }),
  HTML: (headers) => answer(503, `<html><body>${SECRET_TEXT} ${KEY_A}</body></html>`, { "content-type": "text/html", ...headers }),
  oversized: (headers) => answer(503, `${SECRET_TEXT} ${KEY_A} ${"x".repeat(256 * 1024)}`, headers),
};

/** A 503 whose body starts and never ends; `cancel` records that it was released. */
function stalled503(cancel = vi.fn()) {
  const step = () => new Response(new ReadableStream({
    start(controller) { controller.enqueue(new TextEncoder().encode(`{"error":"${SECRET_TEXT} ${KEY_A}`)); },
    cancel,
  }), { status: 503, headers: { "content-type": "application/json", "retry-after": "5" } });
  return { step, cancel };
}

let dispatchers;
let sends;
let steps;
let restoreFetch;

const legOf = (init) => Object.entries(dispatchers).find(([, d]) => d === init?.dispatcher)?.[0] ?? "direct";
const sentLegs = () => sends.map((s) => [s.leg, new Headers(s.init.headers).get("authorization")]);
const serve = (...list) => { steps = list; };
// Let any fallback send started after the adapter returned show up.
const settle = () => new Promise((resolve) => setTimeout(resolve, 30));

beforeEach(() => {
  sends = [];
  steps = [];
  markAccountUnavailable.mockClear();
  dispatchers = { "proxy-a": { dispatch: vi.fn() }, "proxy-b": { dispatch: vi.fn() } };
  restoreFetch = __setOriginalFetchForTesting(async (url, init) => {
    sends.push({ url: String(url), init, leg: legOf(init) });
    const step = steps.shift();
    if (!step) throw new Error(`Unexpected physical send: ${url}`);
    return step(url, init);
  });
  __setProxyDispatcherForTesting(PROXY_A, dispatchers["proxy-a"]);
  __setProxyDispatcherForTesting(PROXY_B, dispatchers["proxy-b"]);
  vi.spyOn(console, "debug").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  restoreFetch();
  __clearProxyDispatchersForTesting();
  vi.restoreAllMocks();
});

const sttForm = () => {
  const form = new FormData();
  form.append("model", "whisper-1");
  form.append("file", new File([WAV], "clip.wav", { type: "audio/wav" }));
  return form;
};

const MODALITIES = [
  {
    modality: "tts",
    url: NANOGPT_SPEECH_URL,
    create: createNanogptTtsAdapter,
    production: { "original": nanogptTtsAdapter, "documented": nanogptDocumentedTtsAdapter },
    call: (adapter, { credentials = CRED_A, signal } = {}) => adapter.synthesize("Hello there.", "tts-1", credentials, "mp3", { signal }),
  },
  {
    modality: "stt",
    url: NANOGPT_TRANSCRIPTION_URL,
    create: createNanogptSttAdapter,
    production: { "original": nanogptSttAdapter, "documented": nanogptDocumentedSttAdapter },
    call: (adapter, { credentials = CRED_A, signal } = {}) =>
      adapter.transcribe({ model: "whisper-1", formData: sttForm(), credentials, kind: "transcription", signal }),
  },
];

const unknownJob = (modality) => ({
  modality, cost: null, costStatus: "unknown", costSource: "accepted-job", meta: { jobState: "submit-unknown" },
});

const expectRedacted = (value) => {
  const text = JSON.stringify(value);
  for (const secret of [KEY_A, KEY_B, "secret-upstream-detail", "/srv/worker.js"]) expect(text).not.toContain(secret);
};

const expectUncertain503 = (result, modality) => {
  expect(result).toMatchObject({ success: false, status: 503 });
  expect(result.local).toBeUndefined();
  expect(result.quotaExhausted).toBeUndefined();
  expect(result.accounting).toBeUndefined();
  expect(result.acceptedJob).toMatchObject(unknownJob(modality));
  expectRedacted(result);
};

/**
 * The account loop around one adapter. `onAccountFailure` follows the rule in
 * src/sse/handlers/tts.js and stt.js: a result with an accepted job is recorded
 * on the account that sent it and ends the loop.
 */
async function runAccounts(m, adapter) {
  const accounts = [CRED_A, CRED_B];
  const receipts = [];
  const results = [];
  const selected = [];
  const response = await runMediaAccounts({
    provider: "nanogpt",
    model: "m",
    selectCredentials: async (excluded) => {
      const next = accounts.find((account) => !excluded.has(account.connectionId)) ?? null;
      if (next) selected.push(next.connectionId);
      return next;
    },
    runAttempt: async (credentials) => {
      const result = await m.call(adapter, { credentials });
      results.push(result);
      return { result };
    },
    onAccountFailure: (result, credentials) => {
      if (!result.acceptedJob) return null;
      receipts.push({ ...result.acceptedJob, connectionId: credentials.connectionId });
      return new Response(null, { status: result.status });
    },
    buildExhaustedResponse: (_credentials, { lastStatus }) => new Response(null, { status: lastStatus }),
    buildFailureResponse: (result) => new Response(null, { status: result.status }),
  });
  await settle();
  return { response, receipts, results, selected };
}

describe.each(MODALITIES)("NanoGPT $modality submit answered 503", (m) => {
  it.each(["original", "documented"])("the %s default adapter sends once through the proxy and reports unknown accepted work", async (variant) => {
    // A second answer is queued so a replay would be consumed and visible.
    serve(jsonAnswer(503, { "retry-after": "5" }), jsonAnswer(503));
    const before = Date.now();
    const result = await m.call(m.production[variant]);
    await settle();
    expect(sentLegs()).toEqual([["proxy-a", `Bearer ${KEY_A}`]]);
    expect(sends[0].url).toBe(m.url);
    expect(sends[0].init).toMatchObject({ method: "POST", redirect: "manual" });
    expect(steps).toHaveLength(1);
    expectUncertain503(result, m.modality);
    expect(result.resetsAtMs).toBeGreaterThanOrEqual(before + 5_000);
    expect(result.resetsAtMs).toBeLessThanOrEqual(Date.now() + 5_000);
  });

  it("sends once directly when the connection has no proxy", async () => {
    serve(jsonAnswer(503), jsonAnswer(503));
    const result = await m.call(m.create(), { credentials: connection("acct-a", KEY_A, null) });
    await settle();
    expect(sentLegs()).toEqual([["direct", `Bearer ${KEY_A}`]]);
    expectUncertain503(result, m.modality);
  });

  it.each(Object.entries(BODIES_503))("keeps the same outcome for a %s body and quotes none of it", async (_name, body) => {
    serve(body({ "retry-after": "5" }), body({}));
    const result = await m.call(m.create());
    await settle();
    expect(sends.map((s) => s.leg)).toEqual(["proxy-a"]);
    expectUncertain503(result, m.modality);
    expect(result.resetsAtMs).toBeGreaterThan(Date.now());
  });

  it("keeps an HTTP-date Retry-After", async () => {
    const at = Math.floor(Date.now() / 1000) * 1000 + 60_000;
    serve(answer(503, null, { "retry-after": new Date(at).toUTCString() }));
    const result = await m.call(m.create());
    expectUncertain503(result, m.modality);
    expect(result.resetsAtMs).toBe(at);
  });

  it("keeps a Retry-After at the seven-day bound", async () => {
    serve(answer(503, null, { "retry-after": String(SEVEN_DAYS_S) }));
    const result = await m.call(m.create());
    expectUncertain503(result, m.modality);
    expect(result.resetsAtMs).toBeGreaterThan(Date.now() + (SEVEN_DAYS_S - 60) * 1000);
    expect(result.resetsAtMs).toBeLessThanOrEqual(Date.now() + SEVEN_DAYS_S * 1000);
  });

  it.each([
    ["missing", null],
    ["past the seven-day bound", String(SEVEN_DAYS_S + 1)],
    ["a huge number", "99999999999999999999"],
    ["a date years ahead", "Fri, 01 Jan 2100 00:00:00 GMT"],
    ["a past date", "Mon, 01 Jan 2001 00:00:00 GMT"],
    ["zero", "0"],
    ["negative", "-30"],
    ["not a time", `${SECRET_TEXT}`],
  ])("sets no reset when Retry-After is %s, and still reports the accepted job", async (_name, value) => {
    serve(answer(503, null, value === null ? {} : { "retry-after": value }));
    const result = await m.call(m.create());
    expectUncertain503(result, m.modality);
    expect(result.resetsAtMs ?? null).toBeNull();
  });

  it("stays one send when the caller cancels while the 503 body stalls", async () => {
    const controller = new AbortController();
    const { step, cancel } = stalled503();
    serve((...args) => { setTimeout(() => controller.abort(), 10); return step(...args); }, jsonAnswer(503));
    const result = await m.call(m.create(), { signal: controller.signal });
    await settle();
    expect(controller.signal.aborted).toBe(true);
    expect(sends.map((s) => s.leg)).toEqual(["proxy-a"]);
    expectUncertain503(result, m.modality);
    expect(result.resetsAtMs).toBeGreaterThan(Date.now());
    expect(cancel).toHaveBeenCalled();
  });

  it("bounds a stalled 503 body, releases it and sends once", async () => {
    const { step, cancel } = stalled503();
    serve(step, jsonAnswer(503));
    const result = await m.call(m.create());
    await settle();
    expect(sends.map((s) => s.leg)).toEqual(["proxy-a"]);
    expectUncertain503(result, m.modality);
    expect(cancel).toHaveBeenCalled();
  });

  it.each(["original", "documented"])("the account loop records one unknown-cost receipt on the first account (%s adapter)", async (variant) => {
    serve(jsonAnswer(503, { "retry-after": "5" }), jsonAnswer(503));
    const run = await runAccounts(m, m.production[variant]);
    expect(run.response.status).toBe(503);
    expect(sentLegs()).toEqual([["proxy-a", `Bearer ${KEY_A}`]]);
    expect(run.selected).toEqual(["acct-a"]);
    expect(run.receipts).toHaveLength(1);
    expect(run.receipts[0]).toMatchObject({ ...unknownJob(m.modality), connectionId: "acct-a" });
    expect(markAccountUnavailable).toHaveBeenCalledTimes(1);
    expect(markAccountUnavailable.mock.calls[0].slice(0, 2)).toEqual(["acct-a", 503]);
    // The health call's options carry the dispatched credential by design; only its error text is checked.
    expectRedacted({ receipts: run.receipts, results: run.results, healthError: markAccountUnavailable.mock.calls[0][2] });
  });

  it("the account loop puts the receipt on the account that got the 503, after a 429 moved to it", async () => {
    serve(jsonAnswer(429, { "retry-after": "5" }), jsonAnswer(503), jsonAnswer(503));
    const run = await runAccounts(m, m.create());
    expect(run.response.status).toBe(503);
    expect(sentLegs()).toEqual([["proxy-a", `Bearer ${KEY_A}`], ["proxy-b", `Bearer ${KEY_B}`]]);
    expect(run.results.map((r) => [r.status, Boolean(r.acceptedJob)])).toEqual([[429, false], [503, true]]);
    expect(run.receipts).toHaveLength(1);
    expect(run.receipts[0]).toMatchObject({ ...unknownJob(m.modality), connectionId: "acct-b" });
  });

  it("leaves a 429 plain: bounded Retry-After, no accepted job, the next account is tried", async () => {
    serve(jsonAnswer(429, { "retry-after": "7" }), jsonAnswer(429));
    const run = await runAccounts(m, m.create());
    expect(sends.map((s) => s.leg)).toEqual(["proxy-a", "proxy-b"]);
    expect(run.selected).toEqual(["acct-a", "acct-b"]);
    expect(run.receipts).toEqual([]);
    expect(run.results.map((r) => r.status)).toEqual([429, 429]);
    for (const result of run.results) expect(result.acceptedJob).toBeUndefined();
    expect(run.results[0].resetsAtMs).toBeGreaterThan(Date.now());
    expect(run.results[0].resetsAtMs).toBeLessThanOrEqual(Date.now() + 7_000);
    expectRedacted(run.results);
  });

  it.each([400, 401, 402, 403, 404])("leaves a %i refusal free of accepted work", async (status) => {
    serve(jsonAnswer(status));
    const result = await m.call(m.create());
    expect(result).toMatchObject({ success: false, status });
    expect(result.acceptedJob).toBeUndefined();
    expectRedacted(result);
  });

  it("adds no accepted job where nothing is sent", async () => {
    const adapter = m.create();
    const controller = new AbortController();
    controller.abort();
    const aborted = await m.call(adapter, { signal: controller.signal });
    const keyless = await m.call(adapter, { credentials: connection("acct-a", "", null) });
    await settle();
    expect(sends).toHaveLength(0);
    expect(aborted).toMatchObject({ status: 499, local: true });
    expect(keyless.status).toBe(401);
    expect(aborted.acceptedJob).toBeUndefined();
    expect(keyless.acceptedJob).toBeUndefined();
  });
});
