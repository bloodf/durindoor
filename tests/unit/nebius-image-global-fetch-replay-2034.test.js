// Global-fetch transport replay guard for the staged Nebius image adapter (#2034).
// The adapter's default transport is `globalThis.fetch`, not a direct
// proxyAwareFetch import. Importing open-sse/utils/proxyFetch.js runs its real
// init path, which installs patchedFetch as globalThis.fetch; patchedFetch
// lifts `proxyOptions` out of the init and calls proxyAwareFetch. Each physical
// send is captured by a mocked original fetch and fixture proxy dispatchers: no
// real proxy, socket or network, and every key is synthetic. Passing here says
// nothing about the live Nebius service.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import patchedFetch, {
  __clearProxyDispatchersForTesting,
  __setOriginalFetchForTesting,
  __setProxyDispatcherForTesting,
} from "../../open-sse/utils/proxyFetch.js";
import {
  NEBIUS_IMAGE_FALLBACK_URL,
  NEBIUS_IMAGE_URL,
  NEBIUS_MODELS_URL,
  createNebiusImageAdapter,
  discoverNebiusModels,
  nebiusImageAdapter,
} from "../../open-sse/services/providerParity/native-nebius-image/index.js";

const PROXY_A = "http://legacy-proxy-a.invalid:8080";
const PROXY_B = "http://legacy-proxy-b.invalid:8080";
const KEY_A = "nb-SYNTHETIC-global-a-0001";
const KEY_B = "nb-SYNTHETIC-global-b-0002";
const MODEL = "black-forest-labs/flux-schnell";
const PROMPT = "a silver gate in a green forest";
const IMAGE_URL = "https://cdn.nebius.example/img/a.png";
const PATCH_MARK = Symbol.for("durindoor.proxyFetch.patched");

const json = (value, status = 200) =>
  new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });
const answer = () => json({ created: 77, data: [{ url: IMAGE_URL }], usage: { total_tokens: 4 } });
const transportError = (code, message = "fetch failed") =>
  Object.assign(new TypeError(message), { cause: Object.assign(new Error(`socket ${code}`), { code }) });
// A 2xx whose body fails after the headers arrived.
const brokenBody = () => new Response(new ReadableStream({
  start(controller) { controller.error(transportError("ECONNRESET", "terminated")); },
}), { status: 200, headers: { "content-type": "application/json" } });

// A connection with its own key and, by default, a legacy non-strict connection proxy.
const connection = (apiKey = KEY_A, proxyUrl = PROXY_A, extra = {}) => ({
  apiKey,
  providerSpecificData: proxyUrl
    ? { proxyMode: "legacy", connectionProxyEnabled: true, connectionProxyUrl: proxyUrl, strictProxy: false, ...extra }
    : { disableEnvProxy: true, ...extra },
});

let dispatchers;
let sends;
let steps;
let restoreFetch;

// The physical transport under proxyAwareFetch. A send with a fixture proxy
// dispatcher is that proxy's leg; any other dispatcher is the direct leg.
const transport = vi.fn(async (url, init) => {
  const proxy = Object.entries(dispatchers).find(([, d]) => init?.dispatcher === d)?.[0];
  sends.push({ url: String(url), init, leg: proxy ?? "direct" });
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
const posts = () => sends.filter((s) => s.init?.method === "POST");

beforeEach(() => {
  sends = [];
  steps = [];
  transport.mockClear();
  dispatchers = { [PROXY_A]: { dispatch: vi.fn() }, [PROXY_B]: { dispatch: vi.fn() } };
  restoreFetch = __setOriginalFetchForTesting(transport);
  for (const [url, dispatcher] of Object.entries(dispatchers)) __setProxyDispatcherForTesting(url, dispatcher);
  vi.spyOn(console, "debug").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  restoreFetch();
  __clearProxyDispatchersForTesting();
  vi.restoreAllMocks();
});

const generate = (adapter, { credentials = connection(), signal, body = { prompt: PROMPT } } = {}) =>
  adapter.generate({ model: MODEL, body, credentials, signal });

const expectUnknownCost = (result, jobState) => {
  expect(result.success).not.toBe(true);
  expect(result.accounting).toBeUndefined();
  expect(result.response?.ok).not.toBe(true);
  expect(result.acceptedJob).toMatchObject({ costSource: "accepted-job", cost: null, meta: { jobState } });
};

describe("Nebius image default transport is the patched global fetch", () => {
  it("is bound at call time to the patchedFetch that proxyFetch.js installed", () => {
    expect(globalThis.fetch).toBe(patchedFetch);
    expect(globalThis.fetch[PATCH_MARK]).toBe(true);
  });

  it("sends once through the selected proxy with unchanged host, body, headers and redirect policy", async () => {
    serve(answer());
    const result = await generate(nebiusImageAdapter);
    expect(result.success).toBe(true);
    expect(result.acceptedJob).toBeUndefined();
    expect(await result.response.clone().json()).toEqual({ created: 77, data: [{ url: IMAGE_URL }] });
    expect(sends).toHaveLength(1);
    const [send] = sends;
    expect(send.leg).toBe(PROXY_A);
    expect(send.url).toBe(NEBIUS_IMAGE_URL);
    expect(send.init.method).toBe("POST");
    expect(send.init.redirect).toBe("manual");
    expect(send.init.headers).toEqual({ "Content-Type": "application/json", Authorization: `Bearer ${KEY_A}` });
    expect(JSON.parse(send.init.body)).toEqual({ model: MODEL, prompt: PROMPT });
    expect(send.init.signal).toBeInstanceOf(AbortSignal);
    // patchedFetch lifts proxyOptions and proxyAwareFetch consumes the guard; neither reaches the wire.
    expect(send.init).not.toHaveProperty("proxyOptions");
    expect(send.init).not.toHaveProperty("noTransportReplay");
    // The result URL is returned, never fetched.
    await settle();
    expect(sends).toHaveLength(1);
  });

  it("sends once directly when the connection has no proxy", async () => {
    serve(answer());
    const result = await generate(createNebiusImageAdapter(), { credentials: connection(KEY_A, null) });
    expect(result.success).toBe(true);
    expect(legs()).toEqual(["direct"]);
  });

  it("keeps each selected connection's key on its own proxy", async () => {
    serve(answer(), answer());
    const adapter = createNebiusImageAdapter();
    expect((await generate(adapter, { credentials: connection(KEY_A, PROXY_A) })).success).toBe(true);
    expect((await generate(adapter, { credentials: connection(KEY_B, PROXY_B) })).success).toBe(true);
    expect(sends.map((s) => [s.leg, s.init.headers.Authorization]))
      .toEqual([[PROXY_A, `Bearer ${KEY_A}`], [PROXY_B, `Bearer ${KEY_B}`]]);
  });

  it("does not move connection B's failed send to the direct leg or to connection A's proxy", async () => {
    serve(reject(transportError("ECONNRESET")), answer());
    const result = await generate(createNebiusImageAdapter(), { credentials: connection(KEY_B, PROXY_B) });
    await settle();
    expect(legs()).toEqual([PROXY_B]);
    expect(sends[0].init.headers.Authorization).toBe(`Bearer ${KEY_B}`);
    expectUnknownCost(result, "submit-unknown");
  });

  it.each([
    ["a reset after the proxy accepted the POST", "ECONNRESET"],
    ["a closed proxy socket", "UND_ERR_SOCKET"],
    ["a request-body write failure", "EPIPE"],
    ["an undici headers timeout", "UND_ERR_HEADERS_TIMEOUT"],
  ])("legacy proxy: does not resend directly after %s", async (_label, code) => {
    // The direct answer is queued so a replay would be visible as a success.
    serve(reject(transportError(code)), answer());
    const result = await generate(createNebiusImageAdapter());
    await settle();
    expect(legs()).toEqual([PROXY_A]);
    expect(steps).toHaveLength(1);
    expectUnknownCost(result, "submit-unknown");
    expect(result.status).toBe(502);
  });

  it("strict proxy: fails closed after a reset with one send and no direct leg", async () => {
    serve(reject(transportError("ECONNRESET")), answer());
    const result = await generate(createNebiusImageAdapter(), { credentials: connection(KEY_A, PROXY_A, { strictProxy: true }) });
    await settle();
    expect(legs()).toEqual([PROXY_A]);
    expect(result.success).not.toBe(true);
    expect(result.accounting).toBeUndefined();
  });

  it("does not resend after the submit deadline while the proxy send is in flight", async () => {
    serve(hang(), answer());
    const result = await generate(createNebiusImageAdapter({ submitTimeoutMs: 25 }));
    await settle();
    expect(legs()).toEqual([PROXY_A]);
    expectUnknownCost(result, "submit-unknown");
    expect(result.status).toBe(504);
  });

  it("does not resend after the caller aborts an in-flight proxy send", async () => {
    const controller = new AbortController();
    serve((url, init) => { setTimeout(() => controller.abort(), 1); return hang()(url, init); }, answer());
    const result = await generate(createNebiusImageAdapter(), { signal: controller.signal });
    await settle();
    expect(legs()).toEqual([PROXY_A]);
    expectUnknownCost(result, "submit-unknown");
    expect(result.status).toBe(499);
  });

  it("sends nothing when the caller aborted before the send", async () => {
    const controller = new AbortController();
    controller.abort();
    const result = await generate(createNebiusImageAdapter(), { signal: controller.signal });
    await settle();
    expect(sends).toHaveLength(0);
    expect(result.status).toBe(499);
    expect(result.acceptedJob).toBeUndefined();
  });

  it("sends once when the proxied 2xx body fails mid-read", async () => {
    serve(brokenBody, answer());
    const result = await generate(createNebiusImageAdapter());
    await settle();
    expect(legs()).toEqual([PROXY_A]);
    expectUnknownCost(result, "accepted");
  });

  it("sends once when a proxied 2xx carries no usable image", async () => {
    serve(json({ created: 1, data: [{ revised_prompt: "x" }] }), answer());
    const result = await generate(createNebiusImageAdapter());
    await settle();
    expect(legs()).toEqual([PROXY_A]);
    expectUnknownCost(result, "accepted");
    expect(result.status).toBe(502);
  });

  it("sends once and keeps a proxied 503 as unknown-cost accepted work (no fallback host)", async () => {
    serve(json({ error: { message: "upstream" } }, 503), answer());
    const result = await generate(createNebiusImageAdapter());
    await settle();
    expect(sends.map((s) => [s.leg, s.url])).toEqual([[PROXY_A, NEBIUS_IMAGE_URL]]);
    expectUnknownCost(result, "submit-unknown");
  });

  it("tries the fallback host once after a primary 404, on the same proxy and key", async () => {
    serve(json({ error: "gone" }, 404), answer());
    const result = await generate(createNebiusImageAdapter());
    await settle();
    expect(result.success).toBe(true);
    expect(sends.map((s) => [s.leg, s.url, s.init.headers.Authorization]))
      .toEqual([[PROXY_A, NEBIUS_IMAGE_URL, `Bearer ${KEY_A}`], [PROXY_A, NEBIUS_IMAGE_FALLBACK_URL, `Bearer ${KEY_A}`]]);
  });

  it("keeps a proven-unsent proxy failure free of accepted work and does not send again", async () => {
    serve(reject(transportError("ECONNREFUSED", "connect ECONNREFUSED")), answer());
    const result = await generate(createNebiusImageAdapter());
    await settle();
    expect(legs()).toEqual([PROXY_A]);
    expect(result.success).not.toBe(true);
    expect(result.status).toBe(502);
    expect(result.acceptedJob).toBeUndefined();
  });

  it("keeps a proven-unsent direct failure free of accepted work", async () => {
    serve(reject(transportError("ENOTFOUND", "getaddrinfo ENOTFOUND")));
    const result = await generate(createNebiusImageAdapter(), { credentials: connection(KEY_A, null) });
    expect(legs()).toEqual(["direct"]);
    expect(result.status).toBe(502);
    expect(result.acceptedJob).toBeUndefined();
  });

  it("sends nothing for a refused request body", async () => {
    const result = await generate(createNebiusImageAdapter(), { body: { prompt: PROMPT, image: "x" } });
    await settle();
    expect(sends).toHaveLength(0);
    expect(result.status).toBe(400);
  });
});

describe("Nebius free reads through the patched global fetch", () => {
  it("model discovery is one GET on the selected proxy and never submits a job", async () => {
    serve(json({ data: [{ id: MODEL }] }));
    const proxyOptions = { connectionProxyEnabled: true, connectionProxyUrl: PROXY_B, strictProxy: false };
    const result = await discoverNebiusModels({ apiKey: KEY_B, proxyOptions });
    await settle();
    expect(result).toEqual({ ok: true, models: [MODEL] });
    expect(sends.map((s) => [s.leg, s.url, s.init.method])).toEqual([[PROXY_B, NEBIUS_MODELS_URL, "GET"]]);
    expect(sends[0].init.headers.Authorization).toBe(`Bearer ${KEY_B}`);
  });

  it("a failed discovery read never reaches the image submit endpoint", async () => {
    serve(reject(transportError("ECONNRESET")), json({ data: [] }));
    const proxyOptions = { connectionProxyEnabled: true, connectionProxyUrl: PROXY_A, strictProxy: false };
    await discoverNebiusModels({ apiKey: KEY_A, proxyOptions });
    await settle();
    expect(posts()).toHaveLength(0);
    expect(sends.every((s) => s.url === NEBIUS_MODELS_URL && s.init.method === "GET")).toBe(true);
  });
});

describe("injected fetch contract", () => {
  it("leaves an injected fetch's init unchanged and bypasses the global transport", async () => {
    const injected = vi.fn(async () => answer());
    const result = await generate(createNebiusImageAdapter({ fetchImpl: injected }));
    expect(result.success).toBe(true);
    expect(injected).toHaveBeenCalledTimes(1);
    const [url, init] = injected.mock.calls[0];
    expect(url).toBe(NEBIUS_IMAGE_URL);
    expect(Object.keys(init).sort()).toEqual(["body", "headers", "method", "proxyOptions", "redirect", "signal"]);
    expect(sends).toHaveLength(0);
  });
});
