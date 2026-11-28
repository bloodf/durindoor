// Global-fetch transport replay guard for the staged, unregistered Hyperbolic
// image adapter (#2034). The adapter's default transport is the ambient
// `globalThis.fetch`. Importing open-sse/utils/proxyFetch.js installs its
// patchedFetch there; patchedFetch lifts `proxyOptions` out of the init and
// calls the real proxyAwareFetch. These tests go through that real path: no
// fetchImpl is injected into the adapter under test. Only the physical send
// under proxyAwareFetch is mocked, with fixture proxy dispatchers. There is no
// real proxy, socket or network, and every key is synthetic. A legacy
// (non-strict) connection proxy would otherwise resend the JSON submit
// directly after a proxy failure whose outcome is unknown.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import patchedFetch, {
  __clearProxyDispatchersForTesting,
  __setOriginalFetchForTesting,
  __setProxyDispatcherForTesting,
} from "../../open-sse/utils/proxyFetch.js";
import {
  HYPERBOLIC_IMAGE_MODELS,
  HYPERBOLIC_IMAGE_URL,
  createHyperbolicImageAdapter,
  hyperbolicImageAdapter,
} from "../../open-sse/services/providerParity/native-hyperbolic-image/index.js";

const PROXY_A = "http://legacy-proxy-a.invalid:8080";
const PROXY_B = "http://legacy-proxy-b.invalid:8080";
const KEY_A = "hyp-SYNTHETIC-img-a-0001";
const KEY_B = "hyp-SYNTHETIC-img-b-0002";
const PROMPT = "a silver gate in a green forest";
const PNG_B64 = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40, 7)]).toString("base64");
const WIRE_BODY = JSON.stringify({ model_name: "SDXL1.0-base", prompt: PROMPT, height: 1024, width: 1024, backend: "auto" });

const json = (value, status = 200, headers = {}) =>
  new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json", ...headers } });
const image = () => json({ images: [{ image: PNG_B64 }] });
const transportError = (code, message = "fetch failed") =>
  Object.assign(new TypeError(message), { cause: Object.assign(new Error(`socket ${code}`), { code }) });
// A 2xx whose body fails after the headers arrived.
const brokenBody = () => new Response(new ReadableStream({
  start(controller) { controller.error(transportError("ECONNRESET", "terminated")); },
}), { status: 200, headers: { "content-type": "application/json" } });

// A selected connection: its own key and a connection proxy (legacy unless strict), or none.
const connection = (apiKey, proxyUrl, { strict = false } = {}) => ({
  apiKey,
  connectionId: `conn-${apiKey.slice(-4)}`,
  providerSpecificData: proxyUrl
    ? { proxyMode: "legacy", connectionProxyEnabled: true, connectionProxyUrl: proxyUrl, strictProxy: strict }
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
const generate = (adapter, { cred = CRED_A, signal } = {}) =>
  adapter.generate({ model: "SDXL1.0-base", body: { prompt: PROMPT }, credentials: cred, signal });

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
  expect(result.success).toBe(false);
  expect(result.response.ok).toBe(false);
  expect(result.accounting).toBeUndefined();
  expect(result.acceptedJob).toMatchObject({ costSource: "accepted-job", cost: null, costStatus: "unknown", meta: { jobState } });
  expect(result.acceptedJob.tokens).toEqual({});
};

describe("Hyperbolic image default transport (patched global fetch)", () => {
  it("runs on the patched global fetch installed by the proxyFetch import", () => {
    expect(globalThis.fetch).toBe(patchedFetch);
  });

  it("sends once through the selected proxy with the unchanged body, key, host and redirect policy", async () => {
    serve(image());
    const result = await generate(hyperbolicImageAdapter);
    expect(result.success).toBe(true);
    const payload = await result.response.clone().json();
    expect(payload.data).toEqual([{ b64_json: PNG_B64, revised_prompt: PROMPT }]);
    expect(result.accounting).toMatchObject({ cost: null, costStatus: "unknown" });
    expect(result.acceptedJob).toBeUndefined();
    await settle();
    expect(sends).toHaveLength(1);
    const [send] = sends;
    expect(send.leg).toBe("proxy-a");
    expect(send.url).toBe(HYPERBOLIC_IMAGE_URL);
    expect(send.init.method).toBe("POST");
    expect(send.init.redirect).toBe("manual");
    expect(send.init.headers).toEqual({ "Content-Type": "application/json", Authorization: `Bearer ${KEY_A}` });
    expect(send.init.body).toBe(WIRE_BODY);
    expect(send.init.signal).toBeInstanceOf(AbortSignal);
    // patchedFetch and proxyAwareFetch consume these; none reaches the wire.
    expect(send.init).not.toHaveProperty("proxyOptions");
    expect(send.init).not.toHaveProperty("noTransportReplay");
    expect(send.init).not.toHaveProperty("directFetch");
  });

  it("sends once directly when the connection has no proxy", async () => {
    serve(image());
    const result = await generate(createHyperbolicImageAdapter(), { cred: connection(KEY_A, null) });
    expect(result.success).toBe(true);
    expect(legs()).toEqual(["direct"]);
  });

  it("keeps each selected connection's key on its own proxy", async () => {
    serve(image(), image());
    const adapter = createHyperbolicImageAdapter();
    await generate(adapter, { cred: connection(KEY_A, PROXY_A) });
    await generate(adapter, { cred: connection(KEY_B, PROXY_B) });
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
  ])("does not resend directly after %s on a legacy proxy", async (_label, code) => {
    // The direct answer is queued so a replay would be visible as a success.
    serve(reject(transportError(code)), image());
    const result = await generate(createHyperbolicImageAdapter());
    await settle();
    expect(legs()).toEqual(["proxy-a"]);
    expect(steps).toHaveLength(1);
    expectUnknownCost(result, "submit-unknown");
    expect(result.status).toBe(502);
  });

  it("keeps a strict proxy failure on the proxy leg with an unknown outcome", async () => {
    serve(reject(transportError("ECONNRESET")), image());
    const result = await generate(createHyperbolicImageAdapter(), { cred: connection(KEY_A, PROXY_A, { strict: true }) });
    await settle();
    expect(legs()).toEqual(["proxy-a"]);
    expectUnknownCost(result, "submit-unknown");
    expect(result.status).toBe(502);
  });

  it("does not resend after the submit deadline while the proxy send is in flight", async () => {
    serve(hang(), image());
    const result = await generate(createHyperbolicImageAdapter({ submitTimeoutMs: 25 }));
    await settle();
    expect(legs()).toEqual(["proxy-a"]);
    expectUnknownCost(result, "submit-unknown");
    expect(result.status).toBe(504);
  });

  it("does not resend after the caller aborts an in-flight proxy send", async () => {
    const controller = new AbortController();
    serve((url, init) => { setTimeout(() => controller.abort(), 1); return hang()(url, init); }, image());
    const result = await generate(createHyperbolicImageAdapter(), { signal: controller.signal });
    await settle();
    expect(legs()).toEqual(["proxy-a"]);
    expectUnknownCost(result, "submit-unknown");
    expect(result.status).toBe(499);
  });

  it("does not send when the caller already left", async () => {
    const controller = new AbortController();
    controller.abort();
    const result = await generate(createHyperbolicImageAdapter(), { signal: controller.signal });
    await settle();
    expect(sends).toHaveLength(0);
    expect(result.status).toBe(499);
    expect(result.acceptedJob).toBeUndefined();
  });

  it("sends once when the proxied 2xx body fails mid-read and records the lost result", async () => {
    serve(brokenBody, image());
    const result = await generate(createHyperbolicImageAdapter());
    await settle();
    expect(legs()).toEqual(["proxy-a"]);
    expectUnknownCost(result, "accepted");
  });

  it("keeps a proven-unsent proxy failure free of accepted work and does not send again", async () => {
    serve(reject(transportError("ECONNREFUSED", "connect ECONNREFUSED")), image());
    const result = await generate(createHyperbolicImageAdapter());
    await settle();
    expect(legs()).toEqual(["proxy-a"]);
    expect(result.status).toBe(502);
    expect(result.acceptedJob).toBeUndefined();
  });

  it("keeps a proven-unsent direct failure free of accepted work", async () => {
    serve(reject(transportError("ENOTFOUND", "getaddrinfo ENOTFOUND")));
    const result = await generate(createHyperbolicImageAdapter(), { cred: connection(KEY_A, null) });
    expect(legs()).toEqual(["direct"]);
    expect(result.status).toBe(502);
    expect(result.acceptedJob).toBeUndefined();
  });

  it("sends once on a proxied 500 and a proxied 503, both unknown outcomes", async () => {
    serve(json({ error: "x" }, 500), json({ error: "x" }, 503, { "retry-after": "3" }), image());
    const adapter = createHyperbolicImageAdapter();
    const failed = await generate(adapter);
    const busy = await generate(adapter);
    await settle();
    expect(legs()).toEqual(["proxy-a", "proxy-a"]);
    expectUnknownCost(failed, "submit-unknown");
    expectUnknownCost(busy, "submit-unknown");
  });

  it("has no free discovery, status, result or download request: one submit, no follow-up send", async () => {
    const adapter = createHyperbolicImageAdapter();
    expect(adapter.models).toBe(HYPERBOLIC_IMAGE_MODELS);
    for (const name of ["listModels", "discoverModels", "status", "poll", "getResult", "download", "cancel"]) {
      expect(adapter).not.toHaveProperty(name);
    }
    await settle();
    expect(sends).toHaveLength(0);
    // The result carries the image inline: reading it never touches the transport.
    serve(image());
    const result = await generate(adapter);
    await result.response.clone().json();
    await result.response.text();
    await settle();
    expect(legs()).toEqual(["proxy-a"]);
    expect(sends.every((s) => s.init.method === "POST" && s.url === HYPERBOLIC_IMAGE_URL)).toBe(true);
  });
});

describe("Hyperbolic image injected transport", () => {
  it("passes the same init to an injected fetch, without the replay guard", async () => {
    const fetchImpl = vi.fn(async () => image());
    await generate(createHyperbolicImageAdapter({ fetchImpl }));
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe(HYPERBOLIC_IMAGE_URL);
    expect(Object.keys(init).sort()).toEqual(["body", "headers", "method", "proxyOptions", "redirect", "signal"]);
    expect(init.proxyOptions).toMatchObject({ connectionProxyEnabled: true, connectionProxyUrl: PROXY_A });
    expect(sends).toHaveLength(0);
  });
});
