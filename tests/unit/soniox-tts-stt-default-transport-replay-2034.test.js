// Transport replay guard for the staged, unregistered Soniox speech (TTS) and
// asynchronous transcription (STT) adapters (#2034). Each test drives the
// adapters' default production transport, the real proxyAwareFetch, with every
// physical send captured by a mocked transport: no real proxy, socket or
// network, and every key is synthetic. The selected connection uses a legacy
// (best-effort, non-strict) proxy, where proxyAwareFetch would otherwise resend
// a replayable body directly after a proxy failure whose outcome is unknown.
//
// Billable sends: the TTS JSON POST and the STT JSON job create. The STT file
// upload (stores audio, bills nothing) and the status/transcript GETs (reads)
// keep the ordinary proxy-to-direct fallback.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  __clearProxyDispatchersForTesting,
  __setOriginalFetchForTesting,
  __setProxyDispatcherForTesting,
} from "../../open-sse/utils/proxyFetch.js";
import {
  SONIOX_FILES_URL,
  SONIOX_STT_MODELS,
  SONIOX_TRANSCRIPTIONS_URL,
  SONIOX_TTS_MODELS,
  SONIOX_TTS_URL,
  createSonioxSttAdapter,
  createSonioxTtsAdapter,
  sonioxSttAdapter,
  sonioxTtsAdapter,
} from "../../open-sse/services/providerParity/native-soniox-tts-stt/index.js";

const PROXY_A = "http://legacy-proxy-a.invalid:8080";
const PROXY_B = "http://legacy-proxy-b.invalid:8080";
const KEY_A = "soniox-SYNTHETIC-replay-a-0001";
const KEY_B = "soniox-SYNTHETIC-replay-b-0002";
const MP3 = Buffer.concat([Buffer.from("ID3"), Buffer.alloc(200, 7)]);
const TEXT = "Hello there.";
const STATUS_URL = `${SONIOX_TRANSCRIPTIONS_URL}/job-1`;
const TRANSCRIPT_URL = `${STATUS_URL}/transcript`;

const audio = () => new Response(MP3, { status: 200, headers: { "content-type": "audio/mpeg" } });
const json = (value, status = 200) =>
  new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });
const transportError = (code, message = "fetch failed") =>
  Object.assign(new TypeError(message), { cause: Object.assign(new Error(`socket ${code}`), { code }) });
// A 2xx whose body fails after the headers arrived.
const brokenBody = (type) => () => new Response(new ReadableStream({
  start(controller) { controller.error(transportError("ECONNRESET", "terminated")); },
}), { status: 200, headers: { "content-type": type } });

// A connection: its own key and either a legacy, non-strict connection proxy or none.
const connection = (apiKey, proxyUrl) => ({
  apiKey,
  providerSpecificData: proxyUrl
    ? { proxyMode: "legacy", connectionProxyEnabled: true, connectionProxyUrl: proxyUrl, strictProxy: false }
    : { disableEnvProxy: true },
});
const CRED_A = connection(KEY_A, PROXY_A);
const CRED_B = connection(KEY_B, PROXY_B);
const DIRECT_A = connection(KEY_A, null);

let dispatchers;
let sends;
let steps;
let restoreFetch;

// The physical transport under proxyAwareFetch. A send with a fixture proxy
// dispatcher is that proxy's leg; any other dispatcher is the direct leg.
const legOf = (init) => {
  if (init?.dispatcher === dispatchers.a) return "proxy-a";
  if (init?.dispatcher === dispatchers.b) return "proxy-b";
  return "direct";
};
const physical = vi.fn(async (url, init) => {
  sends.push({ url: String(url), init, leg: legOf(init), auth: new Headers(init?.headers).get("authorization") });
  const step = steps.shift();
  if (!step) throw new Error(`Unexpected physical send: ${url}`);
  return typeof step === "function" ? step(String(url), init) : step;
});
const serve = (...list) => { steps = list; };
const reject = (error) => () => Promise.reject(error);
// A stalled socket that settles only on abort.
const hang = () => (_url, init) => new Promise((_, rejectSend) => {
  init.signal.addEventListener("abort", () => rejectSend(init.signal.reason), { once: true });
});
// Let any late fallback that proxyAwareFetch might start after the adapter returned show up.
const settle = () => new Promise((resolve) => setTimeout(resolve, 30));
const legs = () => sends.map((s) => s.leg);
const route = () => sends.map((s) => [s.leg, s.init.method, s.url]);

beforeEach(() => {
  sends = [];
  steps = [];
  physical.mockClear();
  dispatchers = { a: { dispatch: vi.fn() }, b: { dispatch: vi.fn() } };
  restoreFetch = __setOriginalFetchForTesting(physical);
  __setProxyDispatcherForTesting(PROXY_A, dispatchers.a);
  __setProxyDispatcherForTesting(PROXY_B, dispatchers.b);
  vi.spyOn(console, "debug").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  restoreFetch();
  __clearProxyDispatchersForTesting();
  vi.restoreAllMocks();
});

const expectUnknownCost = (result, jobState) => {
  expect(result.success).not.toBe(true);
  expect(result.base64).toBeUndefined();
  expect(result.accounting).toBeUndefined();
  expect(result.acceptedJob).toMatchObject({ costSource: "accepted-job", cost: null, costStatus: "unknown", meta: { jobState } });
  expect(result.acceptedJob.tokens).toEqual({});
};
const expectNoReceipt = (result, status) => {
  expect(result.success).not.toBe(true);
  expect(result.status).toBe(status);
  expect(result.accounting).toBeUndefined();
  expect(result.acceptedJob).toBeUndefined();
};

const UNCERTAIN = [
  ["a reset after the proxy accepted the POST", "ECONNRESET"],
  ["a closed proxy socket", "UND_ERR_SOCKET"],
  ["a request-body write failure", "EPIPE"],
  ["an undici headers timeout", "UND_ERR_HEADERS_TIMEOUT"],
];

// ── TTS: one billable JSON POST ──────────────────────────────────────────
describe("Soniox TTS default transport", () => {
  const speak = (adapter, { credentials = CRED_A, signal, options = {} } = {}) =>
    adapter.synthesize(TEXT, "tts-rt-v2", credentials, "mp3", { signal, ...options });

  it("sends once through the selected proxy with unchanged body, headers and redirect policy", async () => {
    serve(audio());
    const result = await speak(sonioxTtsAdapter);
    expect(result.format).toBe("mp3");
    expect(Buffer.from(result.base64, "base64").equals(MP3)).toBe(true);
    expect(result.accounting).toMatchObject({ state: "complete", modality: "tts", costSource: "unavailable" });
    expect(result.acceptedJob).toBeUndefined();
    expect(route()).toEqual([["proxy-a", "POST", SONIOX_TTS_URL]]);
    const [send] = sends;
    expect(send.init.redirect).toBe("manual");
    expect(send.auth).toBe(`Bearer ${KEY_A}`);
    expect(new Headers(send.init.headers).get("content-type")).toBe("application/json");
    expect(JSON.parse(send.init.body)).toEqual({ text: TEXT, model: "tts-rt-v2", language: "en", voice: "Adrian", audio_format: "mp3" });
    expect(send.init.signal).toBeInstanceOf(AbortSignal);
    // The guard is consumed by proxyAwareFetch and never reaches the wire.
    expect(send.init).not.toHaveProperty("noTransportReplay");
    expect(send.init).not.toHaveProperty("directFetch");
  });

  it("sends once directly when the connection has no proxy", async () => {
    serve(audio());
    const result = await speak(createSonioxTtsAdapter(), { credentials: DIRECT_A });
    expect(result.format).toBe("mp3");
    expect(legs()).toEqual(["direct"]);
  });

  it.each(UNCERTAIN)("does not resend directly after %s", async (_label, code) => {
    // The direct answer is queued so a replay would be visible as a success.
    serve(reject(transportError(code)), audio());
    const result = await speak(createSonioxTtsAdapter());
    await settle();
    expect(legs()).toEqual(["proxy-a"]);
    expect(steps).toHaveLength(1);
    expectUnknownCost(result, "submit-unknown");
    expect(result.status).toBe(502);
  });

  it("does not resend after the deadline while the proxy send is in flight", async () => {
    serve(hang(), audio());
    const result = await speak(createSonioxTtsAdapter({ timeoutMs: 25 }));
    await settle();
    expect(legs()).toEqual(["proxy-a"]);
    expectUnknownCost(result, "submit-unknown");
    expect(result.status).toBe(504);
  });

  it("does not resend after the caller aborts an in-flight proxy send", async () => {
    const controller = new AbortController();
    serve((url, init) => { setTimeout(() => controller.abort(), 1); return hang()(url, init); }, audio());
    const result = await speak(createSonioxTtsAdapter(), { signal: controller.signal });
    await settle();
    expect(legs()).toEqual(["proxy-a"]);
    expectUnknownCost(result, "submit-unknown");
    expect(result.status).toBe(499);
  });

  it("sends once when the proxied audio body fails mid-read", async () => {
    serve(brokenBody("audio/mpeg"), audio());
    const result = await speak(createSonioxTtsAdapter());
    await settle();
    expect(legs()).toEqual(["proxy-a"]);
    expectUnknownCost(result, "accepted");
  });

  it("keeps a proven-unsent proxy failure free of accepted work and does not send again", async () => {
    serve(reject(transportError("ECONNREFUSED", "connect ECONNREFUSED")), audio());
    const result = await speak(createSonioxTtsAdapter());
    await settle();
    expect(legs()).toEqual(["proxy-a"]);
    expectNoReceipt(result, 502);
  });

  it("keeps a proven-unsent direct failure free of accepted work", async () => {
    serve(reject(transportError("ENOTFOUND", "getaddrinfo ENOTFOUND")));
    const result = await speak(createSonioxTtsAdapter(), { credentials: DIRECT_A });
    expect(legs()).toEqual(["direct"]);
    expectNoReceipt(result, 502);
  });

  it("sends nothing for an abort before the send or an invalid request", async () => {
    const controller = new AbortController();
    controller.abort();
    const aborted = await speak(createSonioxTtsAdapter(), { signal: controller.signal });
    expect(aborted).toMatchObject({ status: 499, local: true });
    expect(aborted.acceptedJob).toBeUndefined();
    const invalid = await speak(createSonioxTtsAdapter(), { options: { speed: 2 } });
    expect(invalid).toMatchObject({ status: 400, local: true });
    await settle();
    expect(sends).toHaveLength(0);
  });

  it("keeps the selected key and proxy per connection: A's failure never reaches B or direct", async () => {
    serve(reject(transportError("ECONNRESET")), audio());
    const adapter = createSonioxTtsAdapter();
    const failed = await speak(adapter, { credentials: CRED_A });
    const ok = await speak(adapter, { credentials: CRED_B });
    await settle();
    expect(sends.map((s) => [s.leg, s.auth])).toEqual([["proxy-a", `Bearer ${KEY_A}`], ["proxy-b", `Bearer ${KEY_B}`]]);
    expectUnknownCost(failed, "submit-unknown");
    expect(ok.format).toBe("mp3");
    expect(JSON.stringify(failed)).not.toContain(KEY_B);
  });

  it("keeps static model metadata: no send without a synthesize call", async () => {
    const adapter = createSonioxTtsAdapter();
    expect(adapter.models).toBe(SONIOX_TTS_MODELS);
    await settle();
    expect(sends).toHaveLength(0);
  });
});

// ── STT: free upload, billable JSON job create, free reads ───────────────
// Yields a macrotask so a polling loop can never starve the event loop.
const fastWait = (_ms, signal) => new Promise((resolve, rejectWait) => setTimeout(() => (signal?.aborted ? rejectWait(signal.reason) : resolve()), 0));
// A short total deadline bounds any run whose queued answers ran out.
const stt = (extra = {}) => createSonioxSttAdapter({ wait: fastWait, totalTimeoutMs: 2_000, ...extra });
const form = () => {
  const fd = new FormData();
  fd.append("file", new File([Buffer.from("RIFFfakeaudio")], "clip.wav", { type: "audio/wav" }));
  return fd;
};
const transcribe = (adapter, { credentials = CRED_A, signal } = {}) =>
  adapter.transcribe({ model: "stt-async-v5", formData: form(), credentials, kind: "transcription", signal });
const uploaded = () => json({ id: "file-1" });
const created = () => json({ id: "job-1", status: "queued" });
const completed = () => json({ status: "completed" });
const transcript = () => json({ text: "soniox result", tokens: [{ text: "soniox result", start_ms: 0, end_ms: 1500 }] });
const JOB_BODY = { model: "stt-async-v5", file_id: "file-1", enable_language_identification: true };

describe("Soniox STT default transport", () => {
  it("runs upload, create, poll and transcript once each through the selected proxy", async () => {
    serve(uploaded(), created(), completed(), transcript());
    const result = await transcribe(sonioxSttAdapter);
    expect(result.success).toBe(true);
    expect(await result.response.json()).toEqual({ text: "soniox result" });
    expect(result.accounting).toMatchObject({ state: "complete", modality: "stt", meta: { jobId: "job-1" } });
    expect(result.acceptedJob).toBeUndefined();
    expect(route()).toEqual([
      ["proxy-a", "POST", SONIOX_FILES_URL],
      ["proxy-a", "POST", SONIOX_TRANSCRIPTIONS_URL],
      ["proxy-a", "GET", STATUS_URL],
      ["proxy-a", "GET", TRANSCRIPT_URL],
    ]);
    for (const send of sends) {
      expect(send.auth).toBe(`Bearer ${KEY_A}`);
      expect(send.init.redirect).toBe("manual");
      expect(send.init).not.toHaveProperty("noTransportReplay");
    }
    const create = sends[1];
    expect(new Headers(create.init.headers).get("content-type")).toBe("application/json");
    expect(JSON.parse(create.init.body)).toEqual(JOB_BODY);
  });

  it("runs every step once directly when the connection has no proxy", async () => {
    serve(uploaded(), created(), completed(), transcript());
    const result = await transcribe(stt(), { credentials: DIRECT_A });
    expect(result.success).toBe(true);
    expect(legs()).toEqual(["direct", "direct", "direct", "direct"]);
  });

  it.each(UNCERTAIN)("does not resend the job create directly after %s", async (_label, code) => {
    // A direct create answer is queued so a replay would be visible.
    serve(uploaded(), reject(transportError(code)), created(), completed(), transcript());
    const result = await transcribe(stt());
    await settle();
    expect(route()).toEqual([["proxy-a", "POST", SONIOX_FILES_URL], ["proxy-a", "POST", SONIOX_TRANSCRIPTIONS_URL]]);
    expect(steps).toHaveLength(3);
    expectUnknownCost(result, "submit-unknown");
    expect(result.status).toBe(502);
  });

  it("does not resend the job create after the call deadline while the proxy send is in flight", async () => {
    serve(uploaded(), hang(), created());
    const result = await transcribe(stt({ callTimeoutMs: 25 }));
    await settle();
    expect(legs()).toEqual(["proxy-a", "proxy-a"]);
    expectUnknownCost(result, "submit-unknown");
    expect(result.status).toBe(504);
  });

  it("does not resend the job create after the caller aborts it in flight", async () => {
    const controller = new AbortController();
    serve(uploaded(), (url, init) => { setTimeout(() => controller.abort(), 1); return hang()(url, init); }, created());
    const result = await transcribe(stt(), { signal: controller.signal });
    await settle();
    expect(legs()).toEqual(["proxy-a", "proxy-a"]);
    expectUnknownCost(result, "submit-unknown");
    expect(result.status).toBe(499);
  });

  it("sends the job create once when its proxied 2xx body fails mid-read", async () => {
    serve(uploaded(), brokenBody("application/json"), created());
    const result = await transcribe(stt());
    await settle();
    expect(legs()).toEqual(["proxy-a", "proxy-a"]);
    expectUnknownCost(result, "accepted");
  });

  it("keeps a proven-unsent job create free of accepted work and does not send it again", async () => {
    serve(uploaded(), reject(transportError("ECONNREFUSED", "connect ECONNREFUSED")), created());
    const result = await transcribe(stt());
    await settle();
    expect(legs()).toEqual(["proxy-a", "proxy-a"]);
    expectNoReceipt(result, 502);
  });

  it("keeps a proven-unsent direct job create free of accepted work", async () => {
    serve(uploaded(), reject(transportError("ENOTFOUND", "getaddrinfo ENOTFOUND")));
    const result = await transcribe(stt(), { credentials: DIRECT_A });
    expect(legs()).toEqual(["direct", "direct"]);
    expectNoReceipt(result, 502);
  });

  it("sends nothing for an abort before the upload", async () => {
    const controller = new AbortController();
    controller.abort();
    const result = await transcribe(stt(), { signal: controller.signal });
    await settle();
    expect(result).toMatchObject({ status: 499, local: true });
    expect(result.acceptedJob).toBeUndefined();
    expect(sends).toHaveLength(0);
  });

  it("keeps the selected key and proxy per connection: A's create failure never reaches B or direct", async () => {
    serve(uploaded(), reject(transportError("ECONNRESET")), uploaded(), created(), completed(), transcript());
    const adapter = stt();
    const failed = await transcribe(adapter, { credentials: CRED_A });
    const ok = await transcribe(adapter, { credentials: CRED_B });
    await settle();
    expect(sends.map((s) => [s.leg, s.auth])).toEqual([
      ["proxy-a", `Bearer ${KEY_A}`], ["proxy-a", `Bearer ${KEY_A}`],
      ["proxy-b", `Bearer ${KEY_B}`], ["proxy-b", `Bearer ${KEY_B}`], ["proxy-b", `Bearer ${KEY_B}`], ["proxy-b", `Bearer ${KEY_B}`],
    ]);
    expectUnknownCost(failed, "submit-unknown");
    expect(ok.success).toBe(true);
  });

  it("keeps the free file upload's existing proxy-to-direct fallback, without accepted-job accounting", async () => {
    serve(reject(transportError("ECONNRESET")), uploaded(), created(), completed(), transcript());
    const result = await transcribe(stt());
    expect(result.success).toBe(true);
    expect(route()).toEqual([
      ["proxy-a", "POST", SONIOX_FILES_URL],
      ["direct", "POST", SONIOX_FILES_URL],
      ["proxy-a", "POST", SONIOX_TRANSCRIPTIONS_URL],
      ["proxy-a", "GET", STATUS_URL],
      ["proxy-a", "GET", TRANSCRIPT_URL],
    ]);
  });

  it("keeps a failed free upload free of accepted-job accounting", async () => {
    serve(reject(transportError("ECONNRESET")), reject(transportError("ECONNRESET")));
    const result = await transcribe(stt());
    await settle();
    expect(route()).toEqual([["proxy-a", "POST", SONIOX_FILES_URL], ["direct", "POST", SONIOX_FILES_URL]]);
    expectNoReceipt(result, 502);
  });

  it("keeps the status and transcript reads' existing proxy-to-direct fallback", async () => {
    serve(uploaded(), created(), reject(transportError("ECONNRESET")), completed(), reject(transportError("ECONNRESET")), transcript());
    const result = await transcribe(stt());
    expect(result.success).toBe(true);
    expect(route()).toEqual([
      ["proxy-a", "POST", SONIOX_FILES_URL],
      ["proxy-a", "POST", SONIOX_TRANSCRIPTIONS_URL],
      ["proxy-a", "GET", STATUS_URL],
      ["direct", "GET", STATUS_URL],
      ["proxy-a", "GET", TRANSCRIPT_URL],
      ["direct", "GET", TRANSCRIPT_URL],
    ]);
  });

  it("keeps static model metadata: no send without a transcribe call", async () => {
    const adapter = stt();
    expect(adapter.models).toBe(SONIOX_STT_MODELS);
    await settle();
    expect(sends).toHaveLength(0);
  });
});
