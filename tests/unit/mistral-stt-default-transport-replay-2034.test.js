// Transport replay guard for the staged, unregistered Mistral transcription
// adapter (#2034). Each test drives the adapter's default production
// transport, the real proxyAwareFetch, with every physical send captured by a
// mocked transport: no real proxy, socket or network. The selected connection
// uses a legacy (best-effort, non-strict) proxy, where proxyAwareFetch would
// otherwise resend the multipart body directly after a proxy failure whose
// outcome is unknown. The body is a FormData holding a Blob file part, which
// proxyAwareFetch's body-shape check treats as replayable.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  __clearProxyDispatchersForTesting,
  __setOriginalFetchForTesting,
  __setProxyDispatcherForTesting,
} from "../../open-sse/utils/proxyFetch.js";
import {
  MISTRAL_STT_MODELS,
  MISTRAL_TRANSCRIPTION_URL,
  createMistralSttAdapter,
  mistralSttAdapter,
} from "../../open-sse/services/providerParity/native-mistral-stt/index.js";

const PROXY_A = "http://legacy-proxy-a.invalid:8080";
const PROXY_B = "http://legacy-proxy-b.invalid:8080";
const KEY_A = "SYNTHETIC-mistral-key-a-0001";
const KEY_B = "SYNTHETIC-mistral-key-b-0002";
const MODEL = "voxtral-mini-latest";
const WAV = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WAVE"), Buffer.alloc(32, 1)]);

const json = (value, status = 200, headers = {}) =>
  new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json", ...headers } });
const answer = (text = "hello world") => json({
  model: MODEL, text, language: "en", segments: [],
  usage: { prompt_audio_seconds: 3, prompt_tokens: 4, total_tokens: 40, completion_tokens: 36 },
});
const transportError = (code, message = "fetch failed") =>
  Object.assign(new TypeError(message), { cause: Object.assign(new Error(`socket ${code}`), { code }) });
// A 2xx whose body fails after the headers arrived.
const brokenBody = () => new Response(new ReadableStream({
  start(controller) { controller.error(transportError("ECONNRESET", "terminated")); },
}), { status: 200, headers: { "content-type": "application/json" } });

// The selected connection: its own key and a legacy, non-strict connection proxy.
const connection = (apiKey, proxyUrl) => ({
  apiKey,
  connectionId: `conn-${apiKey.slice(-4)}`,
  providerSpecificData: proxyUrl
    ? { proxyMode: "legacy", connectionProxyEnabled: true, connectionProxyUrl: proxyUrl, strictProxy: false }
    : { disableEnvProxy: true },
});
const CRED_A = connection(KEY_A, PROXY_A);
const CRED_B = connection(KEY_B, PROXY_B);

function upload(file = new File([WAV], "clip.wav", { type: "audio/wav" })) {
  const fd = new FormData();
  fd.append("model", MODEL);
  fd.append("language", "en");
  fd.append("file", file);
  return fd;
}

let dispatchers;
let sends;
let steps;
let restoreFetch;

// The physical transport under proxyAwareFetch. A send with a fixture proxy
// dispatcher is that proxy's leg; any other dispatcher is the direct leg.
const legOf = (dispatcher) => {
  if (dispatcher === dispatchers.a) return "proxy-a";
  if (dispatcher === dispatchers.b) return "proxy-b";
  return "direct";
};
const transport = vi.fn(async (url, init) => {
  sends.push({ url: String(url), init, leg: legOf(init?.dispatcher) });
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

const transcribe = (adapter, { credentials = CRED_A, signal, formData = upload() } = {}) =>
  adapter.transcribe({ model: MODEL, formData, credentials, signal });

const expectUnknownCost = (result, jobState) => {
  expect(result.success).not.toBe(true);
  expect(result.accounting).toBeUndefined();
  expect(result.usageValue).toBeUndefined();
  expect(result.acceptedJob).toMatchObject({ costSource: "accepted-job", cost: null, costStatus: "unknown", meta: { jobState } });
  expect(result.acceptedJob.tokens).toEqual({});
};

describe("Mistral STT default transport", () => {
  it("sends one multipart POST with a Blob file part through the selected proxy", async () => {
    serve(answer());
    const result = await transcribe(mistralSttAdapter);
    expect(result.success).toBe(true);
    expect(result.usageValue).toEqual({ usage: { prompt_audio_seconds: 3, prompt_tokens: 4, total_tokens: 40, completion_tokens: 36 } });
    expect(result.nativeUnits).toEqual({ audioSeconds: 3 });
    expect(sends).toHaveLength(1);
    const [send] = sends;
    expect(send.leg).toBe("proxy-a");
    expect(send.url).toBe(MISTRAL_TRANSCRIPTION_URL);
    expect(send.init.method).toBe("POST");
    expect(send.init.redirect).toBe("manual");
    expect(new Headers(send.init.headers).get("authorization")).toBe(`Bearer ${KEY_A}`);
    expect(JSON.stringify(send.init.headers)).not.toContain(KEY_B);
    expect(send.init.signal).toBeInstanceOf(AbortSignal);
    // The body that reaches the physical send is the FormData with a Blob file part.
    expect(send.init.body).toBeInstanceOf(FormData);
    const file = send.init.body.get("file");
    expect(file).toBeInstanceOf(Blob);
    expect(file.name).toBe("clip.wav");
    expect(file.type).toBe("audio/wav");
    expect(Buffer.from(await file.arrayBuffer()).equals(WAV)).toBe(true);
    expect([...send.init.body.keys()]).toEqual(["model", "language", "file"]);
    // The guard is consumed by proxyAwareFetch and never reaches the wire.
    expect(send.init).not.toHaveProperty("noTransportReplay");
    expect(send.init).not.toHaveProperty("directFetch");
  });

  it("sends once directly when the connection has no proxy", async () => {
    serve(answer());
    const result = await transcribe(createMistralSttAdapter(), { credentials: connection(KEY_A, null) });
    expect(result.success).toBe(true);
    expect(sends.map((s) => s.leg)).toEqual(["direct"]);
  });

  it.each([
    ["a reset after the proxy accepted the POST", "ECONNRESET"],
    ["a closed proxy socket", "UND_ERR_SOCKET"],
    ["a request-body write failure", "EPIPE"],
    ["an undici headers timeout", "UND_ERR_HEADERS_TIMEOUT"],
  ])("does not resend directly after %s", async (_label, code) => {
    // The direct answer is queued so a replay would be visible as a success.
    serve(reject(transportError(code)), answer());
    const result = await transcribe(createMistralSttAdapter());
    await settle();
    expect(sends.map((s) => s.leg)).toEqual(["proxy-a"]);
    expect(steps).toHaveLength(1);
    expectUnknownCost(result, "submit-unknown");
    expect(result.status).toBe(502);
  });

  it("does not resend after the call deadline while the proxy send is in flight", async () => {
    serve(hang(), answer());
    const result = await transcribe(createMistralSttAdapter({ timeoutMs: 25 }));
    await settle();
    expect(sends.map((s) => s.leg)).toEqual(["proxy-a"]);
    expectUnknownCost(result, "submit-unknown");
    expect(result.status).toBe(504);
  });

  it("does not resend after the caller aborts an in-flight proxy send", async () => {
    const controller = new AbortController();
    serve((url, init) => { setTimeout(() => controller.abort(), 1); return hang()(url, init); }, answer());
    const result = await transcribe(createMistralSttAdapter(), { signal: controller.signal });
    await settle();
    expect(sends.map((s) => s.leg)).toEqual(["proxy-a"]);
    expectUnknownCost(result, "submit-unknown");
    expect(result.status).toBe(499);
  });

  it("sends nothing when the caller aborted before the send", async () => {
    const controller = new AbortController();
    controller.abort();
    serve(answer());
    const result = await transcribe(createMistralSttAdapter(), { signal: controller.signal });
    await settle();
    expect(sends).toHaveLength(0);
    expect(result.status).toBe(499);
    expect(result.acceptedJob).toBeUndefined();
  });

  it("sends once when the proxied 2xx transcript body fails mid-read", async () => {
    serve(brokenBody, answer());
    const result = await transcribe(createMistralSttAdapter());
    await settle();
    expect(sends.map((s) => s.leg)).toEqual(["proxy-a"]);
    expectUnknownCost(result, "accepted");
  });

  it("keeps a proxied 503 as unknown cost with its status and does not resend", async () => {
    serve(json({ object: "error", message: "busy" }, 503, { "retry-after": "7" }), answer());
    const result = await transcribe(createMistralSttAdapter());
    await settle();
    expect(sends.map((s) => s.leg)).toEqual(["proxy-a"]);
    expectUnknownCost(result, "submit-unknown");
    expect(result.status).toBe(503);
  });

  it("keeps a proven-unsent proxy failure free of accepted work and does not send again", async () => {
    serve(reject(transportError("ECONNREFUSED", "connect ECONNREFUSED")), answer());
    const result = await transcribe(createMistralSttAdapter());
    await settle();
    expect(sends.map((s) => s.leg)).toEqual(["proxy-a"]);
    expect(result.success).not.toBe(true);
    expect(result.status).toBe(502);
    expect(result.acceptedJob).toBeUndefined();
    expect(result.accounting).toBeUndefined();
  });

  it("keeps a proven-unsent direct failure free of accepted work", async () => {
    serve(reject(transportError("ENOTFOUND", "getaddrinfo ENOTFOUND")));
    const result = await transcribe(createMistralSttAdapter(), { credentials: connection(KEY_A, null) });
    expect(sends.map((s) => s.leg)).toEqual(["direct"]);
    expect(result.status).toBe(502);
    expect(result.acceptedJob).toBeUndefined();
  });

  it("keeps connection A's failure on A and connection B's request on B", async () => {
    serve(reject(transportError("ECONNRESET")), answer("from b"));
    const adapter = createMistralSttAdapter();
    const failed = await transcribe(adapter, { credentials: CRED_A });
    await settle();
    expectUnknownCost(failed, "submit-unknown");
    const passed = await transcribe(adapter, { credentials: CRED_B });
    expect(passed.success).toBe(true);
    expect(JSON.parse(await passed.response.text()).text).toBe("from b");
    expect(sends.map((s) => [s.leg, new Headers(s.init.headers).get("authorization")]))
      .toEqual([["proxy-a", `Bearer ${KEY_A}`], ["proxy-b", `Bearer ${KEY_B}`]]);
    expect(JSON.stringify(failed)).not.toContain(KEY_A);
  });

  it("refuses bad uploads and keyless connections before any send", async () => {
    const adapter = createMistralSttAdapter();
    const empty = await transcribe(adapter, { formData: upload(new File([], "empty.wav", { type: "audio/wav" })) });
    expect(empty).toMatchObject({ status: 400, local: true });
    const missing = new FormData();
    missing.append("model", MODEL);
    expect(await transcribe(adapter, { formData: missing })).toMatchObject({ status: 400, local: true });
    expect(await transcribe(adapter, { credentials: { providerSpecificData: CRED_A.providerSpecificData } })).toMatchObject({ status: 401 });
    await settle();
    expect(sends).toHaveLength(0);
  });

  it("keeps static model discovery: no send without a transcribe call", async () => {
    const adapter = createMistralSttAdapter();
    expect(adapter.models).toBe(MISTRAL_STT_MODELS);
    expect(adapter).not.toHaveProperty("listModels");
    expect(adapter).not.toHaveProperty("discoverModels");
    await settle();
    expect(sends).toHaveLength(0);
  });
});

describe("Mistral STT injected transport contract", () => {
  it("passes an injected fetchImpl the unchanged init and the selected proxy options", async () => {
    const fetchImpl = vi.fn(async () => answer());
    const result = await transcribe(createMistralSttAdapter({ fetchImpl }));
    expect(result.success).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init, proxyOptions] = fetchImpl.mock.calls[0];
    expect(url).toBe(MISTRAL_TRANSCRIPTION_URL);
    expect(Object.keys(init).sort()).toEqual(["body", "headers", "method", "redirect", "signal"]);
    expect(proxyOptions).toMatchObject({ connectionProxyEnabled: true, connectionProxyUrl: PROXY_A, strictProxy: false });
    expect(sends).toHaveLength(0);
  });
});
