// Transport replay guard for the deAPI native embeddings adapter (#2034).
// Every test drives the adapter's default production transport, the real
// proxyAwareFetch, with each physical send captured by a mocked transport and
// mocked proxy dispatchers: no real proxy, socket or network, and every key is
// synthetic. The selected connection uses a legacy (best-effort, non-strict)
// proxy, where proxyAwareFetch would otherwise resend the billable JSON POST
// directly after a proxy failure whose outcome is unknown.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  __clearProxyDispatchersForTesting,
  __setOriginalFetchForTesting,
  __setProxyDispatcherForTesting,
} from "../../open-sse/utils/proxyFetch.js";
import {
  DEAPI_EMBEDDINGS_URL,
  DEAPI_EMBEDDING_MODELS,
  buildDeapiEmbeddingRequest,
  createDeapiEmbeddingAdapter,
  deapiEmbeddingAdapter,
} from "../../open-sse/services/providerParity/native-deapi-embedding/index.js";

const PROXY_A = "http://legacy-proxy-a.invalid:8080";
const PROXY_B = "http://legacy-proxy-b.invalid:8080";
const KEY_A = "sk-dp-SYNTHETIC-a-0001";
const KEY_B = "sk-dp-SYNTHETIC-b-0002";
const MODEL = "Bge_M3_FP16";
const TEXT = "the quick brown fox";
const BODY = { model: `deapi/${MODEL}`, input: TEXT };

const vec = (seed) => Array.from({ length: 1024 }, (_, i) => ((i + seed) % 7) / 8);
const json = (value, status = 200) =>
  new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });
const answer = (count = 1) => json({
  object: "list",
  data: Array.from({ length: count }, (_, i) => ({ object: "embedding", index: i, embedding: vec(i) })),
  usage: { prompt_tokens: 5 * count, total_tokens: 5 * count },
});
const transportError = (code, message = "fetch failed") =>
  Object.assign(new TypeError(message), { cause: Object.assign(new Error(`socket ${code}`), { code }) });
// A 2xx whose body fails after the headers arrived.
const brokenBody = () => new Response(new ReadableStream({
  start(controller) { controller.error(transportError("ECONNRESET", "terminated")); },
}), { status: 200, headers: { "content-type": "application/json" } });

// A connection with its own key and, by default, a legacy non-strict connection proxy.
const connection = (apiKey = KEY_A, proxyUrl = PROXY_A) => ({
  apiKey,
  providerSpecificData: proxyUrl
    ? { proxyMode: "legacy", connectionProxyEnabled: true, connectionProxyUrl: proxyUrl, strictProxy: false }
    : { disableEnvProxy: true },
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

const embed = (adapter, { credentials = connection(), signal, body = BODY } = {}) =>
  adapter.embed({ model: MODEL, body, credentials, signal });

const expectUnknownCost = (result, jobState) => {
  expect(result.success).not.toBe(true);
  expect(result.accounting).toBeUndefined();
  expect(result.acceptedJob).toMatchObject({ costSource: "accepted-job", cost: null, costStatus: "unknown", meta: { jobState } });
  expect(result.acceptedJob.tokens).toEqual({});
};

describe("deAPI embeddings default transport", () => {
  it("sends once through the selected proxy with unchanged host, body, headers and redirect policy", async () => {
    serve(answer());
    const result = await embed(deapiEmbeddingAdapter);
    expect(result.success).toBe(true);
    expect(result.accounting.tokens).toMatchObject({ prompt_tokens: 5, total_tokens: 5 });
    expect(result.acceptedJob).toBeUndefined();
    expect(sends).toHaveLength(1);
    const [send] = sends;
    expect(send.leg).toBe(PROXY_A);
    expect(send.url).toBe(DEAPI_EMBEDDINGS_URL);
    expect(send.init.method).toBe("POST");
    expect(send.init.redirect).toBe("manual");
    expect(new Headers(send.init.headers).get("authorization")).toBe(`Bearer ${KEY_A}`);
    expect(JSON.parse(send.init.body)).toEqual(buildDeapiEmbeddingRequest(MODEL, BODY).upstream);
    expect(send.init.signal).toBeInstanceOf(AbortSignal);
    // The guard is consumed by proxyAwareFetch and never reaches the wire.
    expect(send.init).not.toHaveProperty("noTransportReplay");
    expect(send.init).not.toHaveProperty("directFetch");
  });

  it("sends once directly when the connection has no proxy", async () => {
    serve(answer(2));
    const result = await embed(createDeapiEmbeddingAdapter(), {
      credentials: connection(KEY_A, null), body: { ...BODY, input: [TEXT, "jumps over"] },
    });
    expect(result.success).toBe(true);
    expect(legs()).toEqual(["direct"]);
    expect(result.accounting.nativeUnits).toEqual({ inputs: 2 });
  });

  it("keeps each selected connection's key on its own proxy", async () => {
    serve(answer(), answer());
    const adapter = createDeapiEmbeddingAdapter();
    expect((await embed(adapter, { credentials: connection(KEY_A, PROXY_A) })).success).toBe(true);
    expect((await embed(adapter, { credentials: connection(KEY_B, PROXY_B) })).success).toBe(true);
    expect(sends.map((s) => [s.leg, new Headers(s.init.headers).get("authorization")]))
      .toEqual([[PROXY_A, `Bearer ${KEY_A}`], [PROXY_B, `Bearer ${KEY_B}`]]);
    expect(JSON.stringify(sends[0].init.headers)).not.toContain(KEY_B);
    expect(JSON.stringify(sends[1].init.headers)).not.toContain(KEY_A);
  });

  it("does not move connection B's failed send to the direct leg or to connection A's proxy", async () => {
    serve(reject(transportError("ECONNRESET")), answer());
    const result = await embed(createDeapiEmbeddingAdapter(), { credentials: connection(KEY_B, PROXY_B) });
    await settle();
    expect(legs()).toEqual([PROXY_B]);
    expect(new Headers(sends[0].init.headers).get("authorization")).toBe(`Bearer ${KEY_B}`);
    expectUnknownCost(result, "submit-unknown");
  });

  it.each([
    ["a reset after the proxy accepted the POST", "ECONNRESET"],
    ["a closed proxy socket", "UND_ERR_SOCKET"],
    ["a request-body write failure", "EPIPE"],
    ["an undici headers timeout", "UND_ERR_HEADERS_TIMEOUT"],
  ])("does not resend directly after %s", async (_label, code) => {
    // The direct answer is queued so a replay would be visible as a success.
    serve(reject(transportError(code)), answer());
    const result = await embed(createDeapiEmbeddingAdapter());
    await settle();
    expect(legs()).toEqual([PROXY_A]);
    expect(steps).toHaveLength(1);
    expectUnknownCost(result, "submit-unknown");
    expect(result.status).toBe(502);
  });

  it("does not resend after the call deadline while the proxy send is in flight", async () => {
    serve(hang(), answer());
    const result = await embed(createDeapiEmbeddingAdapter({ timeoutMs: 25 }));
    await settle();
    expect(legs()).toEqual([PROXY_A]);
    expectUnknownCost(result, "submit-unknown");
    expect(result.status).toBe(504);
  });

  it("does not resend after the caller aborts an in-flight proxy send", async () => {
    const controller = new AbortController();
    serve((url, init) => { setTimeout(() => controller.abort(), 1); return hang()(url, init); }, answer());
    const result = await embed(createDeapiEmbeddingAdapter(), { signal: controller.signal });
    await settle();
    expect(legs()).toEqual([PROXY_A]);
    expectUnknownCost(result, "submit-unknown");
    expect(result.status).toBe(499);
  });

  it("sends once when the proxied 2xx body fails mid-read", async () => {
    serve(brokenBody, answer());
    const result = await embed(createDeapiEmbeddingAdapter());
    await settle();
    expect(legs()).toEqual([PROXY_A]);
    expectUnknownCost(result, "completed-unusable");
  });

  it("sends once and keeps a proxied 5xx as unknown-cost accepted work", async () => {
    serve(json({ error: { message: "upstream" } }, 503), answer());
    const result = await embed(createDeapiEmbeddingAdapter());
    await settle();
    expect(legs()).toEqual([PROXY_A]);
    expectUnknownCost(result, "submit-unknown");
  });

  it("keeps a proven-unsent proxy failure free of accepted work and does not send again", async () => {
    serve(reject(transportError("ECONNREFUSED", "connect ECONNREFUSED")), answer());
    const result = await embed(createDeapiEmbeddingAdapter());
    await settle();
    expect(legs()).toEqual([PROXY_A]);
    expect(result.success).not.toBe(true);
    expect(result.status).toBe(502);
    expect(result.acceptedJob).toBeUndefined();
  });

  it("keeps a proven-unsent direct failure free of accepted work", async () => {
    serve(reject(transportError("ENOTFOUND", "getaddrinfo ENOTFOUND")));
    const result = await embed(createDeapiEmbeddingAdapter(), { credentials: connection(KEY_A, null) });
    expect(legs()).toEqual(["direct"]);
    expect(result.acceptedJob).toBeUndefined();
  });

  it("sends nothing when the caller aborted before the send", async () => {
    const controller = new AbortController();
    controller.abort();
    const result = await embed(createDeapiEmbeddingAdapter(), { signal: controller.signal });
    await settle();
    expect(sends).toHaveLength(0);
    expect(result.status).toBe(499);
    expect(result.acceptedJob).toBeUndefined();
  });

  it("sends nothing for a refused request body", async () => {
    const result = await embed(createDeapiEmbeddingAdapter(), { body: { ...BODY, input_type: "query" } });
    await settle();
    expect(sends).toHaveLength(0);
    expect(result.status).toBe(400);
    expect(result.acceptedJob).toBeUndefined();
  });

  it("keeps static model discovery: no send without an embed call", async () => {
    const adapter = createDeapiEmbeddingAdapter();
    expect(adapter.models).toBe(DEAPI_EMBEDDING_MODELS);
    expect(adapter.buildUrl()).toBe(DEAPI_EMBEDDINGS_URL);
    expect(adapter).not.toHaveProperty("listModels");
    expect(adapter).not.toHaveProperty("discoverModels");
    await settle();
    expect(sends).toHaveLength(0);
  });

  it("leaves an injected fetch's init unchanged", async () => {
    const injected = vi.fn(async () => answer());
    const result = await embed(createDeapiEmbeddingAdapter({ fetch: injected }));
    expect(result.success).toBe(true);
    expect(injected).toHaveBeenCalledTimes(1);
    const [url, init] = injected.mock.calls[0];
    expect(url).toBe(DEAPI_EMBEDDINGS_URL);
    expect(Object.keys(init).sort()).toEqual(["body", "headers", "method", "redirect", "signal"]);
    expect(sends).toHaveLength(0);
  });
});
