// Transport replay guard for the staged, unregistered Rev AI transcription
// adapter (#2034). Each test drives the adapter's default production
// transport, the real proxyAwareFetch, with every physical send captured by a
// mocked transport: no real proxy, socket or network, and every key is
// synthetic. The selected connection uses a legacy (best-effort, non-strict)
// proxy, where proxyAwareFetch would otherwise resend the multipart job submit
// directly after a proxy failure whose outcome is unknown: a FormData body is
// not one of the stream shapes its own body guard refuses to replay.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  __clearProxyDispatchersForTesting,
  __setOriginalFetchForTesting,
  __setProxyDispatcherForTesting,
} from "../../open-sse/utils/proxyFetch.js";
import {
  REVAI_JOBS_URL,
  REVAI_STT_MODELS,
  createRevaiSttAdapter,
  revaiSttAdapter,
} from "../../open-sse/services/providerParity/native-revai-stt/index.js";

const PROXY_A = "http://legacy-proxy-a.invalid:8080";
const PROXY_B = "http://legacy-proxy-b.invalid:8080";
const KEY_A = "revai-SYNTHETIC-a-0001";
const KEY_B = "revai-SYNTHETIC-b-0002";

const json = (value, status = 200) =>
  new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });
const plain = (text) => new Response(text, { status: 200, headers: { "content-type": "text/plain" } });
const transportError = (code, message = "fetch failed") =>
  Object.assign(new TypeError(message), { cause: Object.assign(new Error(`socket ${code}`), { code }) });
// A 2xx whose body fails after the headers arrived.
const brokenBody = () => new Response(new ReadableStream({
  start(controller) { controller.error(transportError("ECONNRESET", "terminated")); },
}), { status: 200, headers: { "content-type": "application/json" } });

const submitted = (id = "job1") => json({ id, status: "in_progress" });
const transcribed = (id = "job1") => json({ id, status: "transcribed", duration_seconds: 4 });
/** Submit, one settled poll, transcript: a replayed submit would surface as this success. */
const happy = (id = "job1", text = "hello from rev ai") => [submitted(id), transcribed(id), plain(text)];

// A selected connection: its own key and, by default, a legacy non-strict connection proxy.
const connection = (apiKey, proxyUrl) => ({
  apiKey,
  providerSpecificData: proxyUrl
    ? { proxyMode: "legacy", connectionProxyEnabled: true, connectionProxyUrl: proxyUrl, strictProxy: false }
    : { disableEnvProxy: true },
});
const selected = (proxied = true) => connection(KEY_A, proxied ? PROXY_A : null);

const form = () => {
  const fd = new FormData();
  fd.append("file", new File([Buffer.from("RIFFfakeaudio")], "clip.wav", { type: "audio/wav" }));
  return fd;
};

let dispatchers;
let sends;
let steps;
let restoreFetch;

// The physical transport under proxyAwareFetch. A send with a fixture proxy
// dispatcher is that proxy's leg; any other dispatcher is the direct leg.
const transport = vi.fn(async (url, init) => {
  const leg = init?.dispatcher === dispatchers.a ? "proxyA" : init?.dispatcher === dispatchers.b ? "proxyB" : "direct";
  sends.push({ url: String(url), init, leg, method: init?.method ?? "GET" });
  const step = steps.shift();
  if (!step) throw new Error(`Unexpected physical send: ${url}`);
  return typeof step === "function" ? step(String(url), init) : step;
});
const serve = (...list) => { steps = list.flat(); };
const reject = (error) => () => Promise.reject(error);
// A stalled socket that settles only on abort.
const hang = () => (_url, init) => new Promise((_, rejectSend) => {
  init.signal.addEventListener("abort", () => rejectSend(init.signal.reason), { once: true });
});
// Let any late fallback that proxyAwareFetch might start after the adapter returned show up.
const settle = () => new Promise((resolve) => setTimeout(resolve, 30));
const fastWait = async (_ms, signal) => { if (signal?.aborted) throw signal.reason; };
const adapter = (extra = {}) => createRevaiSttAdapter({ wait: fastWait, totalTimeoutMs: 2_000, ...extra });
const legs = () => sends.map((s) => `${s.method} ${s.leg}`);

beforeEach(() => {
  sends = [];
  steps = [];
  transport.mockClear();
  dispatchers = { a: { dispatch: vi.fn() }, b: { dispatch: vi.fn() } };
  restoreFetch = __setOriginalFetchForTesting(transport);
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

const transcribe = (stt, { credentials = selected(), signal } = {}) =>
  stt.transcribe({ model: "machine", formData: form(), credentials, signal });

const expectUnknownCost = (result, jobState) => {
  expect(result.success).not.toBe(true);
  expect(result.accounting).toBeUndefined();
  expect(result.usageValue).toBeUndefined();
  expect(result.acceptedJob).toMatchObject({ costSource: "accepted-job", cost: null, meta: { jobState } });
};

describe("Rev AI default transport: job submit", () => {
  it("submits the multipart job once through the selected proxy, then reads status and transcript", async () => {
    serve(happy());
    const result = await transcribe(revaiSttAdapter);
    expect(result.success).toBe(true);
    expect(result.accounting.meta).toMatchObject({ model: "machine", jobId: "job1" });
    expect(await result.response.json()).toEqual({ text: "hello from rev ai" });
    expect(legs()).toEqual(["POST proxyA", "GET proxyA", "GET proxyA"]);
    const [submit, poll, read] = sends;
    expect(submit.url).toBe(REVAI_JOBS_URL);
    expect(poll.url).toBe(`${REVAI_JOBS_URL}/job1`);
    expect(read.url).toBe(`${REVAI_JOBS_URL}/job1/transcript`);
    expect(submit.init.body).toBeInstanceOf(FormData);
    expect(submit.init.body.get("options")).toBe(JSON.stringify({ transcriber: "machine" }));
    expect(submit.init.body.get("media")).toBeInstanceOf(Blob);
    for (const send of sends) {
      expect(send.init.redirect).toBe("manual");
      expect(new Headers(send.init.headers).get("authorization")).toBe(`Bearer ${KEY_A}`);
      expect(send.init.signal).toBeInstanceOf(AbortSignal);
      // The guard is consumed by proxyAwareFetch and never reaches the wire.
      expect(send.init).not.toHaveProperty("noTransportReplay");
      expect(send.init).not.toHaveProperty("directFetch");
    }
  });

  it("submits once directly when the connection has no proxy", async () => {
    serve(happy());
    const result = await transcribe(adapter(), { credentials: selected(false) });
    expect(result.success).toBe(true);
    expect(legs()).toEqual(["POST direct", "GET direct", "GET direct"]);
  });

  it.each([
    ["a reset after the proxy accepted the POST", "ECONNRESET"],
    ["a closed proxy socket", "UND_ERR_SOCKET"],
    ["a request-body write failure", "EPIPE"],
    ["an undici headers timeout", "UND_ERR_HEADERS_TIMEOUT"],
  ])("does not resend the multipart submit directly after %s", async (_label, code) => {
    // A full direct success is queued so a replay would be visible as a success.
    serve(reject(transportError(code)), happy());
    const result = await transcribe(adapter());
    await settle();
    expect(legs()).toEqual(["POST proxyA"]);
    expect(steps).toHaveLength(3);
    expectUnknownCost(result, "submit-unknown");
    expect(result.status).toBe(502);
  });

  it("does not resend after the call deadline while the proxied submit is in flight", async () => {
    serve(hang(), happy());
    const result = await transcribe(adapter({ callTimeoutMs: 25 }));
    await settle();
    expect(legs()).toEqual(["POST proxyA"]);
    expectUnknownCost(result, "submit-unknown");
    expect(result.status).toBe(504);
  });

  it("does not resend after the caller aborts an in-flight proxied submit", async () => {
    const controller = new AbortController();
    serve((url, init) => { setTimeout(() => controller.abort(), 1); return hang()(url, init); }, happy());
    const result = await transcribe(adapter(), { signal: controller.signal });
    await settle();
    expect(legs()).toEqual(["POST proxyA"]);
    expectUnknownCost(result, "submit-unknown");
    expect(result.status).toBe(499);
  });

  it("sends nothing when the caller aborted before the submit", async () => {
    const controller = new AbortController();
    controller.abort();
    serve(happy());
    const result = await transcribe(adapter(), { signal: controller.signal });
    await settle();
    expect(sends).toHaveLength(0);
    expect(result.status).toBe(499);
    expect(result.acceptedJob).toBeUndefined();
  });

  it("submits once when the proxied 2xx job body fails mid-read", async () => {
    serve(brokenBody, happy());
    const result = await transcribe(adapter());
    await settle();
    expect(legs()).toEqual(["POST proxyA"]);
    expectUnknownCost(result, "accepted");
  });

  it("keeps a proven-unsent proxy failure free of accepted work and does not submit again", async () => {
    serve(reject(transportError("ECONNREFUSED", "connect ECONNREFUSED")), happy());
    const result = await transcribe(adapter());
    await settle();
    expect(legs()).toEqual(["POST proxyA"]);
    expect(result.success).not.toBe(true);
    expect(result.status).toBe(502);
    expect(result.acceptedJob).toBeUndefined();
  });

  it("keeps a proven-unsent direct failure free of accepted work", async () => {
    serve(reject(transportError("ENOTFOUND", "getaddrinfo ENOTFOUND")));
    const result = await transcribe(adapter(), { credentials: selected(false) });
    expect(legs()).toEqual(["POST direct"]);
    expect(result.status).toBe(502);
    expect(result.acceptedJob).toBeUndefined();
  });

  it("keeps each selected connection on its own key and proxy", async () => {
    const stt = adapter();
    serve(reject(transportError("ECONNRESET")), happy("jobB"));
    const failedA = await transcribe(stt, { credentials: connection(KEY_A, PROXY_A) });
    await settle();
    expectUnknownCost(failedA, "submit-unknown");
    expect(legs()).toEqual(["POST proxyA"]);
    serve(happy("jobB"));
    const okB = await transcribe(stt, { credentials: connection(KEY_B, PROXY_B) });
    expect(okB.success).toBe(true);
    expect(legs()).toEqual(["POST proxyA", "POST proxyB", "GET proxyB", "GET proxyB"]);
    expect(new Headers(sends[0].init.headers).get("authorization")).toBe(`Bearer ${KEY_A}`);
    for (const send of sends.slice(1)) {
      expect(new Headers(send.init.headers).get("authorization")).toBe(`Bearer ${KEY_B}`);
      expect(JSON.stringify(send.init.headers)).not.toContain(KEY_A);
    }
  });
});

describe("Rev AI default transport: status and transcript reads stay replayable", () => {
  it("lets a status read fall back directly after a proxy reset, without resubmitting", async () => {
    serve(submitted(), reject(transportError("ECONNRESET")), transcribed(), plain("ok"));
    const result = await transcribe(adapter());
    expect(result.success).toBe(true);
    expect(legs()).toEqual(["POST proxyA", "GET proxyA", "GET direct", "GET proxyA"]);
    expect(sends.filter((s) => s.method === "POST")).toHaveLength(1);
  });

  it("lets the transcript read fall back directly after a proxy reset, without resubmitting", async () => {
    serve(submitted(), transcribed(), reject(transportError("ECONNRESET")), plain("ok"));
    const result = await transcribe(adapter());
    expect(result.success).toBe(true);
    expect(await result.response.json()).toEqual({ text: "ok" });
    expect(legs()).toEqual(["POST proxyA", "GET proxyA", "GET proxyA", "GET direct"]);
  });
});

describe("Rev AI injected transport contract", () => {
  it("hands an injected fetchImpl the same init, with no transport guard", async () => {
    const calls = [];
    const queue = happy();
    const fetchImpl = vi.fn(async (url, init, proxyOptions) => {
      calls.push({ url: String(url), init, proxyOptions });
      return queue.shift();
    });
    const result = await createRevaiSttAdapter({ fetchImpl, wait: fastWait }).transcribe({
      model: "machine", formData: form(), credentials: selected(),
    });
    expect(result.success).toBe(true);
    expect(calls).toHaveLength(3);
    for (const call of calls) {
      expect(Object.keys(call.init).sort()).toEqual(
        call.init.method === "POST" ? ["body", "headers", "method", "redirect", "signal"] : ["headers", "method", "redirect", "signal"],
      );
    }
    expect(sends).toHaveLength(0);
  });

  it("keeps static model discovery: no send without a transcribe call", async () => {
    const stt = adapter();
    expect(stt.models).toBe(REVAI_STT_MODELS);
    expect(stt).not.toHaveProperty("listModels");
    await settle();
    expect(sends).toHaveLength(0);
  });
});
