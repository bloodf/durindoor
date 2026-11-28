// Transport replay guard for the staged, unregistered Gladia transcription
// adapter (#2034). Each test drives the adapter's default production
// transport, the real proxyAwareFetch, with every physical send captured by a
// mocked transport: no real proxy, socket or network. The selected connection
// uses a legacy (best-effort, non-strict) proxy, where proxyAwareFetch would
// otherwise resend a body directly after a proxy failure whose outcome is
// unknown. Gladia's three steps are kept apart: the free multipart upload, the
// billable JSON job create, and the free result-poll GET. Every key is
// synthetic. Wire shapes follow OmniRoute c71f0065 (MIT,
// open-sse/handlers/audioTranscription.ts handleGladiaTranscription).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  __clearProxyDispatchersForTesting,
  __setOriginalFetchForTesting,
  __setProxyDispatcherForTesting,
} from "../../open-sse/utils/proxyFetch.js";
import {
  GLADIA_PRE_RECORDED_URL,
  GLADIA_UPLOAD_URL,
  createGladiaSttAdapter,
  gladiaSttAdapter,
} from "../../open-sse/services/providerParity/native-gladia-stt/index.js";

const PROXY_A = "http://legacy-proxy-a.invalid:8080";
const PROXY_B = "http://legacy-proxy-b.invalid:8080";
const KEY_A = "gladia-SYNTHETIC-a-0001";
const KEY_B = "gladia-SYNTHETIC-b-0002";
const AUDIO_URL = "https://api.gladia.io/file/audio-1";
const POLL_URL = `${GLADIA_PRE_RECORDED_URL}/job-1`;

const json = (value, status = 200) =>
  new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });
const transportError = (code, message = "fetch failed") =>
  Object.assign(new TypeError(message), { cause: Object.assign(new Error(`socket ${code}`), { code }) });
// A 2xx whose body fails after the headers arrived.
const brokenBody = () => new Response(new ReadableStream({
  start(controller) { controller.error(transportError("ECONNRESET", "terminated")); },
}), { status: 200, headers: { "content-type": "application/json" } });

const uploaded = () => json({ audio_url: AUDIO_URL, audio_metadata: { audio_duration: 3 } });
const created = () => json({ id: "job-1", result_url: POLL_URL });
const done = (text = "gladia result") => json({ id: "job-1", status: "done", result: { transcription: { full_transcript: text } } });

// A connection: its own key and a legacy, non-strict connection proxy (or none).
const connection = (key, proxyUrl) => ({
  apiKey: key,
  providerSpecificData: proxyUrl
    ? { proxyMode: "legacy", connectionProxyEnabled: true, connectionProxyUrl: proxyUrl, strictProxy: false }
    : { disableEnvProxy: true },
});
const CRED_A = connection(KEY_A, PROXY_A);
const CRED_B = connection(KEY_B, PROXY_B);
const CRED_DIRECT = connection(KEY_A, null);

let dispatchers;
let sends;
let steps;
let restoreFetch;

const legOf = (init) => {
  for (const [name, dispatcher] of Object.entries(dispatchers)) if (init?.dispatcher === dispatcher) return name;
  return "direct";
};
const stepOf = (url) => (url === GLADIA_UPLOAD_URL ? "upload" : url === GLADIA_PRE_RECORDED_URL ? "create" : url === POLL_URL ? "poll" : url);

// The physical transport under proxyAwareFetch. A send with a fixture proxy
// dispatcher is that proxy's leg; any other dispatcher is the direct leg.
const transport = vi.fn(async (url, init) => {
  sends.push({ url: String(url), step: stepOf(String(url)), init, leg: legOf(init) });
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
const trace = () => sends.map((s) => `${s.step}:${s.leg}`);

const fastWait = async (_ms, signal) => { if (signal?.aborted) throw signal.reason; };
// No fetchImpl: the adapter's default transport, proxyAwareFetch.
const adapter = (extra = {}) => createGladiaSttAdapter({ wait: fastWait, ...extra });

function form(file = new File([Buffer.from("RIFFfakeaudio")], "clip.wav", { type: "audio/wav" })) {
  const fd = new FormData();
  fd.append("file", file);
  return fd;
}
const transcribe = (stt, { credentials = CRED_A, signal } = {}) =>
  stt.transcribe({ model: "solaria-1", formData: form(), credentials, kind: "transcription", signal });

beforeEach(() => {
  sends = [];
  steps = [];
  transport.mockClear();
  dispatchers = { proxyA: { dispatch: vi.fn() }, proxyB: { dispatch: vi.fn() } };
  restoreFetch = __setOriginalFetchForTesting(transport);
  __setProxyDispatcherForTesting(PROXY_A, dispatchers.proxyA);
  __setProxyDispatcherForTesting(PROXY_B, dispatchers.proxyB);
  vi.spyOn(console, "debug").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  restoreFetch();
  __clearProxyDispatchersForTesting();
  vi.restoreAllMocks();
});

const expectUnknownCost = (result, jobState = "submit-unknown") => {
  expect(result.success).not.toBe(true);
  expect(result.accounting).toBeUndefined();
  expect(result.usageValue).toBeUndefined();
  expect(result.acceptedJob).toMatchObject({ costSource: "accepted-job", cost: null, costStatus: "unknown", meta: { jobState } });
};

describe("Gladia default transport: normal success", () => {
  it("uploads, creates and polls once each through the selected proxy with unchanged wire shape", async () => {
    serve(uploaded(), created(), done());
    const result = await transcribe(adapter());
    expect(result.success).toBe(true);
    expect(await result.response.json()).toEqual({ text: "gladia result" });
    expect(result.acceptedJob).toBeUndefined();
    expect(trace()).toEqual(["upload:proxyA", "create:proxyA", "poll:proxyA"]);
    const [upload, create, poll] = sends;
    for (const send of sends) {
      expect(send.init.redirect).toBe("manual");
      expect(new Headers(send.init.headers).get("x-gladia-key")).toBe(KEY_A);
      expect(JSON.stringify(send.init.headers)).not.toContain(KEY_B);
      expect(send.init.signal).toBeInstanceOf(AbortSignal);
      // The guard is consumed by proxyAwareFetch and never reaches the wire.
      expect(send.init).not.toHaveProperty("noTransportReplay");
      expect(send.init).not.toHaveProperty("directFetch");
    }
    expect(upload.init.method).toBe("POST");
    expect(upload.init.body).toBeInstanceOf(FormData);
    expect(create.init.method).toBe("POST");
    expect(new Headers(create.init.headers).get("content-type")).toBe("application/json");
    expect(JSON.parse(create.init.body)).toEqual({ audio_url: AUDIO_URL, model: "solaria-1" });
    expect(poll.init.method).toBe("GET");
    expect(poll.init.body).toBeUndefined();
  });

  it("sends once directly per step when the connection has no proxy", async () => {
    serve(uploaded(), created(), done());
    const result = await transcribe(adapter(), { credentials: CRED_DIRECT });
    expect(result.success).toBe(true);
    expect(trace()).toEqual(["upload:direct", "create:direct", "poll:direct"]);
  });

  it("the exported default instance uses the same default transport", async () => {
    expect(gladiaSttAdapter.provider).toBe("gladia");
    // Fail at the upload so the default instance's real 2 s poll wait never runs.
    serve(json({ message: "nope" }, 401));
    const result = await transcribe(gladiaSttAdapter);
    expect(result.status).toBe(401);
    expect(trace()).toEqual(["upload:proxyA"]);
  });
});

describe("Gladia billable job create: no direct replay", () => {
  it.each([
    ["a reset after the proxy accepted the POST", "ECONNRESET"],
    ["a closed proxy socket", "UND_ERR_SOCKET"],
    ["a request-body write failure", "EPIPE"],
    ["an undici headers timeout", "UND_ERR_HEADERS_TIMEOUT"],
  ])("does not resend the job create directly after %s", async (_label, code) => {
    // A direct answer is queued so a replay would be visible as a send and a success.
    serve(uploaded(), reject(transportError(code)), created(), done());
    const result = await transcribe(adapter());
    await settle();
    expect(trace()).toEqual(["upload:proxyA", "create:proxyA"]);
    expect(steps).toHaveLength(2);
    expectUnknownCost(result);
    expect(result.status).toBe(502);
  });

  it("does not resend after the call deadline while the proxied create is in flight", async () => {
    serve(uploaded(), hang(), created(), done());
    const result = await transcribe(adapter({ callTimeoutMs: 25 }));
    await settle();
    expect(trace()).toEqual(["upload:proxyA", "create:proxyA"]);
    expectUnknownCost(result);
    expect(result.status).toBe(504);
  });

  it("does not resend after the caller aborts an in-flight proxied create", async () => {
    const controller = new AbortController();
    serve(uploaded(), (url, init) => { setTimeout(() => controller.abort(), 1); return hang()(url, init); }, created(), done());
    const result = await transcribe(adapter(), { signal: controller.signal });
    await settle();
    expect(trace()).toEqual(["upload:proxyA", "create:proxyA"]);
    expectUnknownCost(result);
    expect(result.status).toBe(499);
  });

  it("sends the create once when its proxied 2xx body fails mid-read", async () => {
    serve(uploaded(), brokenBody, created(), done());
    const result = await transcribe(adapter());
    await settle();
    expect(trace()).toEqual(["upload:proxyA", "create:proxyA"]);
    expectUnknownCost(result, "accepted");
  });

  it("keeps a proven-unsent proxied create free of accepted work and does not send again", async () => {
    serve(uploaded(), reject(transportError("ECONNREFUSED", "connect ECONNREFUSED")), created(), done());
    const result = await transcribe(adapter());
    await settle();
    expect(trace()).toEqual(["upload:proxyA", "create:proxyA"]);
    expect(result.success).not.toBe(true);
    expect(result.status).toBe(502);
    expect(result.acceptedJob).toBeUndefined();
  });

  it("keeps a proven-unsent direct create free of accepted work", async () => {
    serve(uploaded(), reject(transportError("ENOTFOUND", "getaddrinfo ENOTFOUND")));
    const result = await transcribe(adapter(), { credentials: CRED_DIRECT });
    expect(trace()).toEqual(["upload:direct", "create:direct"]);
    expect(result.status).toBe(502);
    expect(result.acceptedJob).toBeUndefined();
  });

  it("keeps selected connections A and B isolated: each key on its own proxy, no cross replay", async () => {
    serve(uploaded(), reject(transportError("ECONNRESET")), created(), done());
    const failed = await transcribe(adapter(), { credentials: CRED_A });
    await settle();
    expectUnknownCost(failed);
    expect(trace()).toEqual(["upload:proxyA", "create:proxyA"]);
    sends = [];
    serve(uploaded(), created(), done());
    const ok = await transcribe(adapter(), { credentials: CRED_B });
    expect(ok.success).toBe(true);
    expect(trace()).toEqual(["upload:proxyB", "create:proxyB", "poll:proxyB"]);
    for (const send of sends) {
      expect(new Headers(send.init.headers).get("x-gladia-key")).toBe(KEY_B);
      expect(JSON.stringify(send.init.headers)).not.toContain(KEY_A);
    }
  });
});

describe("Gladia free steps keep their existing transport behavior", () => {
  it("a proxy reset on the free upload keeps the ordinary direct fallback and carries no acceptedJob", async () => {
    // FormData is not a stream shape, so proxyAwareFetch may resend the free upload directly.
    serve(reject(transportError("ECONNRESET")), uploaded(), created(), done());
    const result = await transcribe(adapter());
    expect(result.success).toBe(true);
    expect(trace()).toEqual(["upload:proxyA", "upload:direct", "create:proxyA", "poll:proxyA"]);
  });

  it("an uncertain free upload failure with nothing behind it carries no acceptedJob", async () => {
    serve(reject(transportError("ECONNRESET")), reject(transportError("ECONNRESET")));
    const result = await transcribe(adapter());
    await settle();
    expect(trace()).toEqual(["upload:proxyA", "upload:direct"]);
    expect(result.success).not.toBe(true);
    expect(result.status).toBe(502);
    expect(result.acceptedJob).toBeUndefined();
  });

  it("an upload body failure carries no acceptedJob and never reaches the job create", async () => {
    serve(brokenBody);
    const result = await transcribe(adapter());
    await settle();
    expect(trace()).toEqual(["upload:proxyA"]);
    expect(result.status).toBe(502);
    expect(result.acceptedJob).toBeUndefined();
  });

  it("a proxy reset on a result poll keeps the ordinary direct fallback for the free GET", async () => {
    serve(uploaded(), created(), reject(transportError("ECONNRESET")), done());
    const result = await transcribe(adapter());
    expect(result.success).toBe(true);
    expect(trace()).toEqual(["upload:proxyA", "create:proxyA", "poll:proxyA", "poll:direct"]);
  });

  it("never re-creates the job while polling", async () => {
    serve(uploaded(), created(), json({ status: "processing" }), json({ status: "queued" }), done());
    const result = await transcribe(adapter());
    expect(result.success).toBe(true);
    expect(sends.filter((s) => s.step === "create")).toHaveLength(1);
  });
});

describe("Gladia injected transport contract is unchanged", () => {
  it("an injected fetchImpl receives the same init, without the replay guard", async () => {
    const calls = [];
    const answers = [uploaded(), created(), done()];
    const fetchImpl = vi.fn(async (url, init, proxyOptions) => {
      calls.push({ url: String(url), init, proxyOptions });
      return answers.shift();
    });
    const result = await transcribe(adapter({ fetchImpl }));
    expect(result.success).toBe(true);
    expect(calls.map((c) => c.url)).toEqual([GLADIA_UPLOAD_URL, GLADIA_PRE_RECORDED_URL, POLL_URL]);
    for (const call of calls) {
      expect(Object.keys(call.init).sort()).toEqual(
        call.init.method === "GET" ? ["headers", "method", "redirect", "signal"] : ["body", "headers", "method", "redirect", "signal"],
      );
    }
    expect(sends).toHaveLength(0);
  });
});
