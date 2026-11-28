// Transport replay guard for the staged, unregistered Hyperbolic speech (TTS)
// adapter (#2034). Each test drives the adapter's default production transport,
// the real proxyAwareFetch, with every physical send captured by a mocked
// transport: no real proxy, socket or network, and every key is synthetic. The
// selected connection uses a legacy (best-effort, non-strict) proxy, where
// proxyAwareFetch would otherwise resend the JSON speech body directly after a
// proxy failure whose outcome is unknown.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  __clearProxyDispatchersForTesting,
  __setOriginalFetchForTesting,
  __setProxyDispatcherForTesting,
} from "../../open-sse/utils/proxyFetch.js";
import {
  HYPERBOLIC_TTS_MODELS,
  HYPERBOLIC_TTS_URL,
  createHyperbolicTtsAdapter,
  hyperbolicTtsAdapter,
} from "../../open-sse/services/providerParity/native-hyperbolic-tts/index.js";

const PROXY_A = "http://legacy-proxy-a.invalid:8080";
const PROXY_B = "http://legacy-proxy-b.invalid:8080";
const KEY_A = "hyp-SYNTHETIC-a-0001";
const KEY_B = "hyp-SYNTHETIC-b-0002";
const TEXT = "Hello there.";
const MP3 = Buffer.concat([Buffer.from("ID3"), Buffer.alloc(200, 7)]);

const json = (value, status = 200, headers = {}) =>
  new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json", ...headers } });
const speech = () => json({ audio: MP3.toString("base64") });
const transportError = (code, message = "fetch failed") =>
  Object.assign(new TypeError(message), { cause: Object.assign(new Error(`socket ${code}`), { code }) });
// A 2xx whose body fails after the headers arrived.
const brokenBody = () => new Response(new ReadableStream({
  start(controller) { controller.error(transportError("ECONNRESET", "terminated")); },
}), { status: 200, headers: { "content-type": "application/json" } });

// A selected connection: its own key and a legacy, non-strict connection proxy (or none).
const connection = (apiKey, proxyUrl) => ({
  apiKey,
  connectionId: `conn-${apiKey.slice(-4)}`,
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
const physical = vi.fn(async (url, init) => {
  const leg = Object.entries(dispatchers).find(([, d]) => init?.dispatcher === d)?.[0] ?? "direct";
  sends.push({ url: String(url), init, leg });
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
const synth = (adapter, { cred = CRED_A, ...options } = {}) => adapter.synthesize(TEXT, "melo-tts", cred, "mp3", options);

beforeEach(() => {
  sends = [];
  steps = [];
  physical.mockClear();
  dispatchers = { "proxy-a": { dispatch: vi.fn() }, "proxy-b": { dispatch: vi.fn() } };
  restoreFetch = __setOriginalFetchForTesting(physical);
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
  expect(result.base64).toBeUndefined();
  expect(result.accounting).toBeUndefined();
  expect(result.acceptedJob).toMatchObject({ costSource: "accepted-job", cost: null, costStatus: "unknown", meta: { jobState } });
  expect(result.acceptedJob.tokens).toEqual({});
};

describe("Hyperbolic speech default transport", () => {
  it("sends once through the selected proxy with the unchanged body, key, host and redirect policy", async () => {
    serve(speech());
    const result = await synth(hyperbolicTtsAdapter);
    expect(Buffer.from(result.base64, "base64").equals(MP3)).toBe(true);
    expect(result.format).toBe("mp3");
    expect(result.accounting).toMatchObject({ cost: null, costStatus: "unknown" });
    expect(result.acceptedJob).toBeUndefined();
    expect(sends).toHaveLength(1);
    const [send] = sends;
    expect(send.leg).toBe("proxy-a");
    expect(send.url).toBe(HYPERBOLIC_TTS_URL);
    expect(send.init.method).toBe("POST");
    expect(send.init.redirect).toBe("manual");
    expect(send.init.headers).toEqual({ "Content-Type": "application/json", Authorization: `Bearer ${KEY_A}` });
    expect(send.init.body).toBe(JSON.stringify({ text: TEXT }));
    expect(send.init.signal).toBeInstanceOf(AbortSignal);
    // The guard is consumed by proxyAwareFetch and never reaches the wire.
    expect(send.init).not.toHaveProperty("noTransportReplay");
    expect(send.init).not.toHaveProperty("directFetch");
  });

  it("sends once directly when the connection has no proxy", async () => {
    serve(speech());
    const result = await synth(createHyperbolicTtsAdapter(), { cred: connection(KEY_A, null) });
    expect(result.format).toBe("mp3");
    expect(legs()).toEqual(["direct"]);
  });

  it("keeps each selected connection's key on its own proxy", async () => {
    serve(speech(), speech());
    const adapter = createHyperbolicTtsAdapter();
    await synth(adapter, { cred: connection(KEY_A, PROXY_A) });
    await synth(adapter, { cred: connection(KEY_B, PROXY_B) });
    expect(sends.map((s) => [s.leg, s.init.headers.Authorization])).toEqual([
      ["proxy-a", `Bearer ${KEY_A}`],
      ["proxy-b", `Bearer ${KEY_B}`],
    ]);
  });

  it.each([
    ["a reset after the proxy accepted the POST", "ECONNRESET"],
    ["a closed proxy socket", "UND_ERR_SOCKET"],
    ["a request-body write failure", "EPIPE"],
    ["an undici headers timeout", "UND_ERR_HEADERS_TIMEOUT"],
  ])("does not resend directly after %s", async (_label, code) => {
    // The direct answer is queued so a replay would be visible as a success.
    serve(reject(transportError(code)), speech());
    const result = await synth(createHyperbolicTtsAdapter());
    await settle();
    expect(legs()).toEqual(["proxy-a"]);
    expect(steps).toHaveLength(1);
    expectUnknownCost(result, "submit-unknown");
    expect(result.status).toBe(502);
  });

  it("does not resend after the deadline while the proxy send is in flight", async () => {
    serve(hang(), speech());
    const result = await synth(createHyperbolicTtsAdapter({ timeoutMs: 25 }));
    await settle();
    expect(legs()).toEqual(["proxy-a"]);
    expectUnknownCost(result, "submit-unknown");
    expect(result.status).toBe(504);
  });

  it("does not resend after the caller aborts an in-flight proxy send", async () => {
    const controller = new AbortController();
    serve((url, init) => { setTimeout(() => controller.abort(), 1); return hang()(url, init); }, speech());
    const result = await synth(createHyperbolicTtsAdapter(), { signal: controller.signal });
    await settle();
    expect(legs()).toEqual(["proxy-a"]);
    expectUnknownCost(result, "submit-unknown");
    expect(result.status).toBe(499);
  });

  it("does not send when the caller already left", async () => {
    const controller = new AbortController();
    controller.abort();
    const result = await synth(createHyperbolicTtsAdapter(), { signal: controller.signal });
    await settle();
    expect(sends).toHaveLength(0);
    expect(result.acceptedJob).toBeUndefined();
    expect(result.local).toBe(true);
  });

  it("sends once when the proxied 2xx body fails mid-read and records the lost result", async () => {
    serve(brokenBody, speech());
    const result = await synth(createHyperbolicTtsAdapter());
    await settle();
    expect(legs()).toEqual(["proxy-a"]);
    expectUnknownCost(result, "accepted");
  });

  it("keeps a proven-unsent proxy failure free of accepted work and does not send again", async () => {
    serve(reject(transportError("ECONNREFUSED", "connect ECONNREFUSED")), speech());
    const result = await synth(createHyperbolicTtsAdapter());
    await settle();
    expect(legs()).toEqual(["proxy-a"]);
    expect(result.status).toBe(502);
    expect(result.acceptedJob).toBeUndefined();
  });

  it("keeps a proven-unsent direct failure free of accepted work", async () => {
    serve(reject(transportError("ENOTFOUND", "getaddrinfo ENOTFOUND")));
    const result = await synth(createHyperbolicTtsAdapter(), { cred: connection(KEY_A, null) });
    expect(legs()).toEqual(["direct"]);
    expect(result.acceptedJob).toBeUndefined();
  });

  it("sends once on a proxied 500 and a proxied 503 with unknown outcomes", async () => {
    serve(json({ error: "x" }, 500), json({ error: "x" }, 503, { "retry-after": "3" }), speech());
    const adapter = createHyperbolicTtsAdapter();
    const failed = await synth(adapter);
    const busy = await synth(adapter);
    await settle();
    expect(legs()).toEqual(["proxy-a", "proxy-a"]);
    expectUnknownCost(failed, "submit-unknown");
    expect(busy.status).toBe(503);
    expect(busy.acceptedJob).toMatchObject({ cost: null, costStatus: "unknown", meta: { jobState: "submit-unknown" } });
  });

  it("keeps static model discovery: no send without a synthesize call", async () => {
    const adapter = createHyperbolicTtsAdapter();
    expect(adapter.models).toBe(HYPERBOLIC_TTS_MODELS);
    expect(adapter).not.toHaveProperty("listModels");
    expect(adapter).not.toHaveProperty("discoverModels");
    await settle();
    expect(sends).toHaveLength(0);
  });
});

describe("Hyperbolic speech injected transport", () => {
  it("passes the same init to an injected fetch, without the replay guard", async () => {
    const fetchImpl = vi.fn(async () => speech());
    await synth(createHyperbolicTtsAdapter({ fetchImpl }));
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init, proxyOptions] = fetchImpl.mock.calls[0];
    expect(url).toBe(HYPERBOLIC_TTS_URL);
    expect(Object.keys(init).sort()).toEqual(["body", "headers", "method", "redirect", "signal"]);
    expect(proxyOptions).toBeTypeOf("object");
    expect(sends).toHaveLength(0);
  });
});
