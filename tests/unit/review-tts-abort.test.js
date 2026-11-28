// #2770: the speech adapters must forward the caller's AbortSignal to the
// transport. The OpenAI, OpenAI-compatible and xAI speech adapters used to
// leave the signal inside the provider body options, so it was serialized into
// the provider JSON body (an AbortSignal stringifies to `{}`) and never
// reached the fetch init: a cancelled client request could not cancel the
// upstream speech request.
//
// These regressions drive the real core and the real adapters over an inert
// transport with dummy credentials. No provider, DNS, endpoint, database or
// real credential is contacted.
import { Buffer } from "node:buffer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  __clearProxyDispatchersForTesting,
  __setOriginalFetchForTesting,
  __setProxyDispatcherForTesting,
} from "../../open-sse/utils/proxyFetch.js";
import { handleTtsCore } from "../../open-sse/handlers/ttsCore.js";

const TEXT = "Hello from the gate.";
const KEY = "sk-dummy-speech-key";
const PROXY_URL = "http://speech-proxy.invalid:8080";
const AUDIO = Buffer.concat([Buffer.from("ID3"), Buffer.alloc(256, 7)]);

// The three speech formats that carry a caller abort signal: the OpenAI
// adapter, the generic OpenAI-compatible format and the generic xAI format.
const FORMATS = [
  {
    label: "OpenAI speech adapter",
    provider: "openai",
    model: "gpt-4o-mini-tts/alloy",
    url: "https://api.openai.com/v1/audio/speech",
    payload: { model: "gpt-4o-mini-tts", voice: "alloy", input: TEXT },
  },
  {
    label: "OpenAI-compatible speech adapter",
    provider: "together",
    model: "cartesia/sonic-3",
    url: "https://api.together.ai/v1/audio/speech",
    payload: { model: "cartesia/sonic-3", input: TEXT, voice: "alloy", response_format: "mp3", speed: 1 },
  },
  {
    label: "xAI speech adapter",
    provider: "xai",
    model: "tts",
    language: "en",
    url: "https://api.x.ai/v1/tts",
    payload: { text: TEXT, voice_id: "eve", language: "en" },
  },
];

const audioResponse = () => new Response(AUDIO, { status: 200, headers: { "content-type": "audio/mpeg" } });
const jsonResponse = (value, status = 200) =>
  new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });

let sends = [];
let steps = [];
let transport;
let restoreFetch;

const serve = (...list) => { steps = list; };
const settle = () => new Promise((resolve) => setTimeout(resolve, 10));

beforeEach(() => {
  sends = [];
  steps = [];
  // The inert transport under proxyAwareFetch: it records every physical send
  // and answers from a queue. No socket, DNS lookup or endpoint is contacted.
  transport = vi.fn(async (url, init) => {
    sends.push({ url: String(url), init });
    const step = steps.shift();
    if (!step) throw new Error(`Unexpected physical send: ${url}`);
    return typeof step === "function" ? step(String(url), init) : step;
  });
  restoreFetch = __setOriginalFetchForTesting(transport);
});

afterEach(() => {
  restoreFetch();
  __clearProxyDispatchersForTesting();
  vi.restoreAllMocks();
});

// A dummy credential set. The ambient environment proxy is disabled so the
// route is deterministic; the connection proxy is covered by its own case.
const credentials = (providerSpecificData = { disableEnvProxy: true }) => ({ apiKey: KEY, providerSpecificData });

const request = (format, extra = {}) => ({
  provider: format.provider,
  model: format.model,
  input: TEXT,
  credentials: credentials(),
  responseFormat: "mp3",
  ...(format.language ? { language: format.language } : null),
  ...extra,
});

describe.each(FORMATS)("$label abort signal", (format) => {
  it("forwards the caller's abort signal to the transport and never serializes it", async () => {
    const controller = new AbortController();
    serve(audioResponse());

    const result = await handleTtsCore(request(format, { signal: controller.signal }));

    expect(result.success).toBe(true);
    expect(sends).toHaveLength(1);
    const [send] = sends;
    expect(send.url).toBe(format.url);
    expect(send.init.method).toBe("POST");
    // The identical signal instance reaches the transport.
    expect(send.init.signal).toBe(controller.signal);
    const payload = JSON.parse(send.init.body);
    expect(payload).toMatchObject(format.payload);
    // The signal is never serialized into the provider JSON body.
    expect(Object.keys(payload)).not.toContain("signal");
  });

  it("cancels a pending upstream request when the client aborts", async () => {
    const controller = new AbortController();
    let aborted = false;
    serve((_url, init) => new Promise((resolve, reject) => {
      const signal = init?.signal;
      if (!signal) {
        // The defect: no signal reached the transport, so the upstream speech
        // request could never be cancelled. Settle it here so the assertion
        // below reports the missing signal instead of hanging.
        resolve(audioResponse());
        return;
      }
      signal.addEventListener("abort", () => {
        aborted = true;
        reject(signal.reason ?? new DOMException("Provider request aborted", "AbortError"));
      }, { once: true });
    }));

    const pending = handleTtsCore(request(format, { signal: controller.signal }));
    await settle();

    expect(sends).toHaveLength(1);
    expect(sends[0].init.signal).toBe(controller.signal);

    controller.abort(new Error("client disconnected"));
    const result = await pending;

    expect(aborted).toBe(true);
    // A cancelled request is an upstream failure, never a billed success.
    expect(result.success).toBe(false);
    expect(result.status).toBe(502);
  });

  it("synthesizes successfully and returns the provider audio", async () => {
    const controller = new AbortController();
    serve(audioResponse());

    const result = await handleTtsCore(request(format, { signal: controller.signal }));

    expect(result.success).toBe(true);
    expect(Buffer.from(await result.response.arrayBuffer()).equals(AUDIO)).toBe(true);
    // Accounting still counts the trimmed input characters.
    expect(result.accounting.nativeUnits.characters).toBe(TEXT.length);
  });

  it("keeps the connection proxy routing selected by the credential", async () => {
    const dispatcher = { dispatch: vi.fn() };
    __setProxyDispatcherForTesting(PROXY_URL, dispatcher);
    serve(audioResponse());

    const result = await handleTtsCore(request(format, {
      signal: new AbortController().signal,
      credentials: credentials({ connectionProxyEnabled: true, connectionProxyUrl: PROXY_URL }),
    }));

    expect(result.success).toBe(true);
    expect(sends).toHaveLength(1);
    // The connection proxy still routes the physical send.
    expect(sends[0].init.dispatcher).toBe(dispatcher);
  });
});

describe("OpenAI speech adapter payload and response contracts", () => {
  const format = FORMATS[0];

  it("returns base64 audio and the requested format for a JSON envelope", async () => {
    serve(audioResponse());
    const result = await handleTtsCore(request(format, {
      signal: new AbortController().signal,
      responseFormat: "json",
      response_format: "wav",
    }));

    expect(result.success).toBe(true);
    const body = await result.response.json();
    expect(body.format).toBe("wav");
    expect(Buffer.from(body.audio, "base64").equals(AUDIO)).toBe(true);
  });

  it("keeps the provider payload fields the caller asked for", async () => {
    serve(audioResponse());
    await handleTtsCore(request(format, {
      signal: new AbortController().signal,
      speed: 1.25,
      response_format: "wav",
    }));

    const payload = JSON.parse(sends[0].init.body);
    expect(payload).toMatchObject({ model: "gpt-4o-mini-tts", voice: "alloy", input: TEXT, speed: 1.25, response_format: "wav" });
  });

  it("still rejects a 200 JSON body as an upstream error", async () => {
    serve(jsonResponse({ error: { message: "not audio" } }));
    const result = await handleTtsCore(request(format, { signal: new AbortController().signal }));

    expect(result.success).toBe(false);
    expect(result.status).toBe(502);
  });

  it("still surfaces an upstream failure with its provider message", async () => {
    serve(jsonResponse({ error: { message: "invalid voice" } }, 400));
    const result = await handleTtsCore(request(format, { signal: new AbortController().signal }));

    expect(result.success).toBe(false);
    // The adapter raises a plain error, so the core keeps its bad-gateway mapping.
    expect(result.status).toBe(502);
    expect(result.error).toBe("invalid voice");
  });
});

describe("OpenAI-compatible speech adapter payload and response contracts", () => {
  const format = FORMATS[1];

  it("keeps the provider payload fields the caller asked for", async () => {
    serve(audioResponse());
    await handleTtsCore(request(format, {
      signal: new AbortController().signal,
      speed: 1.25,
    }));

    const payload = JSON.parse(sends[0].init.body);
    expect(payload).toMatchObject({ model: "cartesia/sonic-3", input: TEXT, voice: "alloy", response_format: "mp3", speed: 1.25 });
  });

  it("still rejects a 200 JSON body as an upstream error on the JSON envelope", async () => {
    serve(jsonResponse({ error: { message: "not audio" } }));
    const result = await handleTtsCore(request(format, {
      signal: new AbortController().signal,
      responseFormat: "json",
    }));

    expect(result.success).toBe(false);
    expect(result.status).toBe(502);
    expect(result.error).toBe("not audio");
  });
});

describe("xAI speech adapter payload contracts", () => {
  const format = FORMATS[2];

  it("keeps the provider payload fields the caller asked for", async () => {
    serve(audioResponse());
    await handleTtsCore(request(format, {
      signal: new AbortController().signal,
      speed: 1.25,
    }));

    const payload = JSON.parse(sends[0].init.body);
    expect(payload).toMatchObject({ text: TEXT, voice_id: "eve", language: "en", speed: 1.25 });
  });

  it("still requires a language", async () => {
    serve(audioResponse());
    const result = await handleTtsCore(request(format, {
      signal: new AbortController().signal,
      language: undefined,
    }));

    expect(result.success).toBe(false);
    expect(result.error).toContain("language");
    expect(sends).toHaveLength(0);
  });
});
