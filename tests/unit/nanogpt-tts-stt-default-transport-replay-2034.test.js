// Transport replay guard for the staged, unregistered NanoGPT speech (TTS, JSON
// POST) and transcription (STT, multipart FormData POST) adapters (#2034).
// Each test drives the adapters' default production transport, the real
// proxyAwareFetch, with every physical send captured by a mocked transport: no
// real proxy, socket or network, and every key is synthetic. The selected
// connection uses a legacy (best-effort, non-strict) proxy, where
// proxyAwareFetch would otherwise resend the billable body directly after a
// proxy failure whose outcome is unknown.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  __clearProxyDispatchersForTesting,
  __setOriginalFetchForTesting,
  __setProxyDispatcherForTesting,
  proxyAwareFetch,
} from "../../open-sse/utils/proxyFetch.js";
import {
  NANOGPT_SPEECH_URL,
  NANOGPT_STT_MODELS,
  NANOGPT_TRANSCRIPTION_URL,
  NANOGPT_TTS_MODELS,
  createNanogptDocumentedSttAdapter,
  createNanogptDocumentedTtsAdapter,
  createNanogptSttAdapter,
  createNanogptTtsAdapter,
  nanogptDocumentedSttAdapter,
  nanogptDocumentedTtsAdapter,
  nanogptSttAdapter,
  nanogptTtsAdapter,
} from "../../open-sse/services/providerParity/native-nanogpt-tts-stt/index.js";

const PROXY_A = "http://legacy-proxy-a.invalid:8080";
const PROXY_B = "http://legacy-proxy-b.invalid:8080";
const KEY_A = "sk-nano-SYNTHETIC-a-0001";
const KEY_B = "sk-nano-SYNTHETIC-b-0002";
const MP3 = Buffer.concat([Buffer.from("ID3"), Buffer.alloc(200, 7)]);
const WAV = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WAVE"), Buffer.alloc(64, 1)]);

const audio = () => new Response(MP3, { status: 200, headers: { "content-type": "audio/mpeg" } });
const json = (value, status = 200) =>
  new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });
const transcript = () => json({ text: "hello there", usage: { type: "duration", seconds: 2 } });
const transportError = (code, message = "fetch failed") =>
  Object.assign(new TypeError(message), { cause: Object.assign(new Error(`socket ${code}`), { code }) });
// A 2xx whose body fails after the headers arrived.
const brokenBody = (type) => () => new Response(new ReadableStream({
  start(controller) { controller.error(transportError("ECONNRESET", "terminated")); },
}), { status: 200, headers: { "content-type": type } });

// A connection: its own key and either a legacy, non-strict connection proxy or none.
const connection = (key, proxyUrl) => ({
  apiKey: key,
  providerSpecificData: proxyUrl
    ? { proxyMode: "legacy", connectionProxyEnabled: true, connectionProxyUrl: proxyUrl, strictProxy: false }
    : { disableEnvProxy: true },
});
const CRED_A = connection(KEY_A, PROXY_A);

let dispatchers;
let sends;
let steps;
let restoreFetch;

// The physical transport under proxyAwareFetch. A send with a fixture proxy
// dispatcher is that proxy's leg; any other dispatcher is the direct leg.
const legOf = (init) => Object.entries(dispatchers).find(([, d]) => d === init?.dispatcher)?.[0] ?? "direct";
const transport = vi.fn(async (url, init) => {
  sends.push({ url: String(url), init, leg: legOf(init) });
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
  dispatchers = { "proxy-a": { dispatch: vi.fn() }, "proxy-b": { dispatch: vi.fn() } };
  restoreFetch = __setOriginalFetchForTesting(transport);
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

const expectUnknownCost = (result, jobState) => {
  expect(result.success).not.toBe(true);
  expect(result.base64).toBeUndefined();
  expect(result.accounting).toBeUndefined();
  expect(result.acceptedJob).toMatchObject({ costSource: "accepted-job", cost: null, costStatus: "unknown", meta: { jobState } });
};

const sttForm = (extra = {}) => {
  const form = new FormData();
  form.append("model", "whisper-1");
  form.append("file", new File([WAV], "clip.wav", { type: "audio/wav" }));
  for (const [name, value] of Object.entries(extra)) form.append(name, value);
  return form;
};

const MODALITIES = [
  {
    name: "TTS JSON speech",
    url: NANOGPT_SPEECH_URL,
    create: createNanogptTtsAdapter,
    production: [nanogptTtsAdapter, nanogptDocumentedTtsAdapter],
    models: NANOGPT_TTS_MODELS,
    call: (adapter, { credentials = CRED_A, signal } = {}) => adapter.synthesize("Hello there.", "tts-1", credentials, "mp3", { signal }),
    answer: audio,
    broken: brokenBody("audio/mpeg"),
    succeeded: (result) => expect(result.base64).toBe(MP3.toString("base64")),
    wire: (send) => {
      expect(new Headers(send.init.headers).get("content-type")).toBe("application/json");
      expect(typeof send.init.body).toBe("string");
      expect(JSON.parse(send.init.body)).toEqual({ model: "tts-1", input: "Hello there.", voice: "alloy", response_format: "mp3", speed: 1 });
    },
  },
  {
    name: "STT multipart transcription",
    url: NANOGPT_TRANSCRIPTION_URL,
    create: createNanogptSttAdapter,
    production: [nanogptSttAdapter, nanogptDocumentedSttAdapter],
    models: NANOGPT_STT_MODELS,
    call: (adapter, { credentials = CRED_A, signal } = {}) =>
      adapter.transcribe({ model: "whisper-1", formData: sttForm(), credentials, kind: "transcription", signal }),
    answer: transcript,
    broken: brokenBody("application/json"),
    succeeded: async (result) => {
      expect(result.success).toBe(true);
      expect(await result.response.json()).toMatchObject({ text: "hello there" });
      expect(result.usageValue).toEqual({ usage: { type: "duration", seconds: 2 } });
    },
    wire: async (send) => {
      // Multipart: no JSON content type set by the adapter; the body is FormData.
      expect(new Headers(send.init.headers).has("content-type")).toBe(false);
      expect(send.init.body).toBeInstanceOf(FormData);
      expect(send.init.body.get("model")).toBe("whisper-1");
      const file = send.init.body.get("file");
      expect(file.name).toBe("clip.wav");
      expect(Buffer.from(await file.arrayBuffer()).equals(WAV)).toBe(true);
    },
  },
];

describe("proxyAwareFetch body replay guard (control: no flag)", () => {
  // Verifies, rather than assumes, which body shapes the shared guard already
  // protects. Neither shape these adapters send is caught by it.
  it.each([
    ["a JSON string", () => JSON.stringify({ model: "tts-1", input: "x" })],
    ["a multipart FormData", () => sttForm()],
  ])("resends %s directly after an uncertain proxy failure", async (_label, body) => {
    serve(reject(transportError("ECONNRESET")), audio());
    await proxyAwareFetch(NANOGPT_SPEECH_URL, { method: "POST", body: body(), redirect: "manual" },
      { connectionProxyEnabled: true, connectionProxyUrl: PROXY_A, strictProxy: false });
    expect(sends.map((s) => s.leg)).toEqual(["proxy-a", "direct"]);
  });
});

describe.each(MODALITIES)("$name default transport", (m) => {
  it("sends once through the selected proxy with unchanged URL, key, body and redirect policy", async () => {
    for (const adapter of m.production) {
      sends = [];
      serve(m.answer());
      const result = await m.call(adapter);
      await m.succeeded(result);
      expect(result.acceptedJob).toBeUndefined();
      expect(sends).toHaveLength(1);
      const [send] = sends;
      expect(send.leg).toBe("proxy-a");
      expect(send.url).toBe(m.url);
      expect(send.init.method).toBe("POST");
      expect(send.init.redirect).toBe("manual");
      expect(new Headers(send.init.headers).get("authorization")).toBe(`Bearer ${KEY_A}`);
      expect(send.init.signal).toBeInstanceOf(AbortSignal);
      await m.wire(send);
      // The guard is consumed by proxyAwareFetch and never reaches the wire.
      expect(send.init).not.toHaveProperty("noTransportReplay");
      expect(send.init).not.toHaveProperty("directFetch");
    }
  });

  it("sends once directly when the connection has no proxy", async () => {
    serve(m.answer());
    const result = await m.call(m.create(), { credentials: connection(KEY_A, null) });
    await m.succeeded(result);
    expect(sends.map((s) => s.leg)).toEqual(["direct"]);
  });

  it("keeps each selected connection's key and proxy: A through proxy A, B through proxy B, B unproxied direct", async () => {
    const adapter = m.create();
    serve(m.answer(), m.answer(), m.answer());
    await m.succeeded(await m.call(adapter, { credentials: CRED_A }));
    await m.succeeded(await m.call(adapter, { credentials: connection(KEY_B, PROXY_B) }));
    await m.succeeded(await m.call(adapter, { credentials: connection(KEY_B, null) }));
    expect(sends.map((s) => [s.leg, new Headers(s.init.headers).get("authorization")])).toEqual([
      ["proxy-a", `Bearer ${KEY_A}`],
      ["proxy-b", `Bearer ${KEY_B}`],
      ["direct", `Bearer ${KEY_B}`],
    ]);
  });

  it("an uncertain failure on connection B never resends on B or reaches A's proxy", async () => {
    serve(reject(transportError("ECONNRESET")), m.answer());
    const result = await m.call(m.create(), { credentials: connection(KEY_B, PROXY_B) });
    await settle();
    expect(sends.map((s) => [s.leg, new Headers(s.init.headers).get("authorization")])).toEqual([["proxy-b", `Bearer ${KEY_B}`]]);
    expectUnknownCost(result, "submit-unknown");
  });

  it.each([
    ["a reset after the proxy accepted the POST", "ECONNRESET"],
    ["a closed proxy socket", "UND_ERR_SOCKET"],
    ["a request-body write failure", "EPIPE"],
    ["an undici headers timeout", "UND_ERR_HEADERS_TIMEOUT"],
  ])("does not resend directly after %s", async (_label, code) => {
    // The direct answer is queued so a replay would be visible as a success.
    serve(reject(transportError(code)), m.answer());
    const result = await m.call(m.create());
    await settle();
    expect(sends.map((s) => s.leg)).toEqual(["proxy-a"]);
    expect(steps).toHaveLength(1);
    expectUnknownCost(result, "submit-unknown");
    expect(result.status).toBe(502);
  });

  it("does not resend after the deadline while the proxy send is in flight", async () => {
    serve(hang(), m.answer());
    const result = await m.call(m.create({ timeoutMs: 25 }));
    await settle();
    expect(sends.map((s) => s.leg)).toEqual(["proxy-a"]);
    expectUnknownCost(result, "submit-unknown");
    expect(result.status).toBe(504);
  });

  it("does not resend after the caller aborts an in-flight proxy send", async () => {
    const controller = new AbortController();
    serve((url, init) => { setTimeout(() => controller.abort(), 1); return hang()(url, init); }, m.answer());
    const result = await m.call(m.create(), { signal: controller.signal });
    await settle();
    expect(sends.map((s) => s.leg)).toEqual(["proxy-a"]);
    expectUnknownCost(result, "submit-unknown");
    expect(result.status).toBe(499);
  });

  it("sends nothing when the caller aborted before the send", async () => {
    const controller = new AbortController();
    controller.abort();
    serve(m.answer());
    const result = await m.call(m.create(), { signal: controller.signal });
    await settle();
    expect(sends).toHaveLength(0);
    expect(result.status).toBe(499);
    expect(result.local).toBe(true);
    expect(result.acceptedJob).toBeUndefined();
  });

  it("sends once when the proxied 2xx body fails mid-read", async () => {
    serve(m.broken, m.answer());
    const result = await m.call(m.create());
    await settle();
    expect(sends.map((s) => s.leg)).toEqual(["proxy-a"]);
    expectUnknownCost(result, "accepted");
  });

  it("keeps a proven-unsent proxy failure free of accepted work and does not send again", async () => {
    serve(reject(transportError("ECONNREFUSED", "connect ECONNREFUSED")), m.answer());
    const result = await m.call(m.create());
    await settle();
    expect(sends.map((s) => s.leg)).toEqual(["proxy-a"]);
    expect(result.success).not.toBe(true);
    expect(result.status).toBe(502);
    expect(result.acceptedJob).toBeUndefined();
  });

  it("keeps a proven-unsent direct failure free of accepted work", async () => {
    serve(reject(transportError("ENOTFOUND", "getaddrinfo ENOTFOUND")));
    const result = await m.call(m.create(), { credentials: connection(KEY_A, null) });
    expect(sends.map((s) => s.leg)).toEqual(["direct"]);
    expect(result.status).toBe(502);
    expect(result.acceptedJob).toBeUndefined();
  });

  it("keeps the 503 refusal free of accepted work and the 500 refusal unknown, each sent once", async () => {
    serve(json({ error: { message: "busy" } }, 503), json({ error: { message: "boom" } }, 500));
    const unavailable = await m.call(m.create());
    const failed = await m.call(m.create());
    await settle();
    expect(sends.map((s) => s.leg)).toEqual(["proxy-a", "proxy-a"]);
    expect(unavailable.status).toBe(503);
    expect(unavailable.acceptedJob).toBeUndefined();
    expectUnknownCost(failed, "submit-unknown");
  });

  it("keeps static model discovery: no send without a submit", async () => {
    const adapter = m.create();
    expect(adapter.models).toBe(m.models);
    expect(adapter).not.toHaveProperty("listModels");
    expect(adapter).not.toHaveProperty("discoverModels");
    await settle();
    expect(sends).toHaveLength(0);
  });

  it("leaves the injected fetchImpl contract unchanged: no guard flag, proxy options passed", async () => {
    const fetchImpl = vi.fn(async () => m.answer());
    const result = await m.call(m.create({ fetchImpl }));
    await m.succeeded(result);
    expect(sends).toHaveLength(0);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init, proxyOptions] = fetchImpl.mock.calls[0];
    expect(url).toBe(m.url);
    expect(init).not.toHaveProperty("noTransportReplay");
    expect(init.redirect).toBe("manual");
    expect(proxyOptions).toMatchObject({ connectionProxyEnabled: true, connectionProxyUrl: PROXY_A });
  });
});

describe("request body failures before submit", () => {
  it("refuses an oversized speech request without a send", async () => {
    const result = await createNanogptTtsAdapter().synthesize("x".repeat(300 * 1024), "tts-1", CRED_A, "mp3", {});
    expect(result.status).toBe(400);
    expect(result.local).toBe(true);
    expect(sends).toHaveLength(0);
  });

  it("sends nothing when the uploaded file cannot be read", async () => {
    const file = new File([WAV], "clip.wav", { type: "audio/wav" });
    Object.defineProperty(file, "arrayBuffer", { value: () => Promise.reject(new Error("upload read failed")) });
    const form = new FormData();
    form.append("model", "whisper-1");
    form.append("file", file);
    const formData = { get: (name) => (name === "file" ? file : form.get(name)), getAll: (name) => form.getAll(name) };
    await expect(createNanogptDocumentedSttAdapter().transcribe({ model: "whisper-1", formData, credentials: CRED_A, kind: "transcription" }))
      .rejects.toThrow("upload read failed");
    await settle();
    expect(sends).toHaveLength(0);
  });

  it("refuses an empty upload without a send", async () => {
    const form = new FormData();
    form.append("model", "whisper-1");
    form.append("file", new File([], "clip.wav", { type: "audio/wav" }));
    const result = await createNanogptSttAdapter().transcribe({ model: "whisper-1", formData: form, credentials: CRED_A, kind: "transcription" });
    expect(result.status).toBe(400);
    expect(result.local).toBe(true);
    expect(sends).toHaveLength(0);
  });
});
