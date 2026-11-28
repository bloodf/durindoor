// Transport replay guard for the staged, unregistered DeepInfra embedding and
// rerank service (#2034). Each test drives the service's default production
// transport, the real proxyAwareFetch, with every physical send captured by a
// mocked transport: no real proxy, socket or network. The selected connection
// uses a legacy (best-effort, non-strict) proxy, where proxyAwareFetch would
// otherwise resend the JSON POST directly after a proxy failure whose outcome
// is unknown. Free GET model discovery keeps its ordinary transport policy.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  __clearProxyDispatchersForTesting,
  __setOriginalFetchForTesting,
  __setProxyDispatcherForTesting,
} from "../../open-sse/utils/proxyFetch.js";
import {
  DEEPINFRA_MODELS_URL,
  discoverDeepinfraModels,
  embeddingConfig,
  handleDeepinfraNative,
  rerankConfig,
} from "../../open-sse/services/providerParity/native-deepinfra-embedding-rerank/index.js";

const PROXY_A = "http://legacy-proxy-a.invalid:8080";
const PROXY_B = "http://legacy-proxy-b.invalid:8080";
const KEY_A = "sk-SYNTHETIC-selected-a-0001";
const KEY_B = "sk-SYNTHETIC-selected-b-0002";
const EMBED_MODEL = "Qwen/Qwen3-Embedding-8B";
const RERANK_MODEL = "Qwen/Qwen3-Reranker-8B";

const json = (value, status = 200) =>
  new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });
const vectors = () => json({ data: [{ index: 0, embedding: [0.5, -0.2] }], usage: { prompt_tokens: 3, total_tokens: 3 } });
const scores = () => json({ scores: [0.1, 0.9] });
const catalog = () => json({ data: [{ id: EMBED_MODEL }, { id: RERANK_MODEL }] });
const transportError = (code, message = "fetch failed") =>
  Object.assign(new TypeError(message), { cause: Object.assign(new Error(`socket ${code}`), { code }) });
// A 2xx whose body fails after the headers arrived.
const brokenBody = () => new Response(new ReadableStream({
  start(controller) { controller.error(transportError("ECONNRESET", "terminated")); },
}), { status: 200, headers: { "content-type": "application/json" } });

// A selected connection: its own key and a legacy, non-strict connection proxy.
const connection = ({ id = "conn-a", key = KEY_A, proxy = PROXY_A } = {}) => ({
  id,
  apiKey: key,
  providerSpecificData: proxy
    ? { proxyMode: "legacy", connectionProxyEnabled: true, connectionProxyUrl: proxy, strictProxy: false }
    : { disableEnvProxy: true },
});

const KINDS = [
  {
    kind: "embedding",
    url: embeddingConfig.baseUrl,
    model: EMBED_MODEL,
    body: { input: "hello" },
    wire: { model: EMBED_MODEL, input: "hello" },
    answer: vectors,
    usage: { prompt_tokens: 3, total_tokens: 3 },
  },
  {
    kind: "rerank",
    url: `${rerankConfig.baseUrl}/${RERANK_MODEL}`,
    model: RERANK_MODEL,
    body: { query: "q", documents: ["one", { text: "two" }], top_n: 1 },
    wire: { queries: ["q"], documents: ["one", "two"] },
    answer: scores,
    usage: undefined,
  },
];

let dispatchers;
let sends;
let steps;
let restoreFetch;

// The physical transport under proxyAwareFetch. A send with a fixture proxy
// dispatcher is that proxy's leg; any other dispatcher is the direct leg.
const transport = vi.fn(async (url, init) => {
  const leg = init?.dispatcher === dispatchers.a ? "proxy-a" : init?.dispatcher === dispatchers.b ? "proxy-b" : "direct";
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
// Let any late fallback that proxyAwareFetch might start after the service returned show up.
const settle = () => new Promise((resolve) => setTimeout(resolve, 30));
const legs = () => sends.map((s) => s.leg);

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

const expectUnknownCost = (result, jobState) => {
  expect(result.success).not.toBe(true);
  expect(result.accounting).toBeUndefined();
  expect(result.acceptedJob).toMatchObject({ costSource: "accepted-job", cost: null, costStatus: "unknown", meta: { jobState } });
  expect(result.acceptedJob.tokens).toEqual({});
};

describe.each(KINDS)("DeepInfra $kind default transport", (k) => {
  const submit = ({ credentials = connection(), signal, timeoutMs } = {}) => handleDeepinfraNative({
    kind: k.kind, body: k.body, modelInfo: { provider: "deepinfra", model: k.model }, credentials, signal, timeoutMs,
  });

  it("sends once through the selected proxy with unchanged URL, headers, body and redirect policy", async () => {
    serve(k.answer());
    const result = await submit();
    expect(result.success).toBe(true);
    if (k.usage) expect(result.accounting.tokens).toMatchObject(k.usage);
    expect(result.accounting.meta.connectionId).toBe("conn-a");
    expect(sends).toHaveLength(1);
    const [send] = sends;
    expect(send.leg).toBe("proxy-a");
    expect(send.url).toBe(k.url);
    expect(send.init.method).toBe("POST");
    expect(send.init.redirect).toBe("manual");
    expect(new Headers(send.init.headers).get("authorization")).toBe(`Bearer ${KEY_A}`);
    expect(JSON.parse(send.init.body)).toEqual(k.wire);
    expect(send.init.signal).toBeInstanceOf(AbortSignal);
    // The guard is consumed by proxyAwareFetch and never reaches the wire.
    expect(send.init).not.toHaveProperty("noTransportReplay");
    expect(send.init).not.toHaveProperty("directFetch");
  });

  it("sends once directly when the connection has no proxy", async () => {
    serve(k.answer());
    const result = await submit({ credentials: connection({ proxy: null }) });
    expect(result.success).toBe(true);
    expect(legs()).toEqual(["direct"]);
  });

  it.each([
    ["a reset after the proxy accepted the POST", "ECONNRESET"],
    ["a closed proxy socket", "UND_ERR_SOCKET"],
    ["a request-body write failure", "EPIPE"],
    ["an undici headers timeout", "UND_ERR_HEADERS_TIMEOUT"],
  ])("does not resend directly after %s", async (_label, code) => {
    // The direct answer is queued so a replay would be visible as a success.
    serve(reject(transportError(code)), k.answer());
    const result = await submit();
    await settle();
    expect(legs()).toEqual(["proxy-a"]);
    expect(steps).toHaveLength(1);
    expectUnknownCost(result, "submit-unknown");
    expect(result.acceptedJob.meta.connectionId).toBe("conn-a");
  });

  it("does not resend after the call deadline while the proxy send is in flight", async () => {
    serve(hang(), k.answer());
    const result = await submit({ timeoutMs: 25 });
    await settle();
    expect(legs()).toEqual(["proxy-a"]);
    expect(result.status).toBe(504);
    expectUnknownCost(result, "submit-unknown");
  });

  it("does not resend after the caller aborts an in-flight proxy send", async () => {
    const controller = new AbortController();
    serve((url, init) => { setTimeout(() => controller.abort(), 1); return hang()(url, init); }, k.answer());
    const result = await submit({ signal: controller.signal });
    await settle();
    expect(legs()).toEqual(["proxy-a"]);
    expect(result.status).toBe(499);
    expectUnknownCost(result, "submit-unknown");
  });

  it("does not send a pre-aborted request", async () => {
    const controller = new AbortController();
    controller.abort();
    serve(k.answer());
    const result = await submit({ signal: controller.signal });
    expect(result.status).toBe(499);
    expect(result.acceptedJob).toBeUndefined();
    expect(sends).toHaveLength(0);
  });

  it("sends once when the proxied 2xx body fails mid-read", async () => {
    serve(brokenBody, k.answer());
    const result = await submit();
    await settle();
    expect(legs()).toEqual(["proxy-a"]);
    expectUnknownCost(result, "completed-unread");
  });

  it("keeps a proven-unsent proxy failure free of accepted work and does not send again", async () => {
    serve(reject(transportError("ECONNREFUSED", "connect ECONNREFUSED")), k.answer());
    const result = await submit();
    await settle();
    expect(legs()).toEqual(["proxy-a"]);
    expect(result.success).not.toBe(true);
    expect(result.status).toBe(502);
    expect(result.acceptedJob).toBeUndefined();
  });

  it("keeps a proven-unsent direct failure free of accepted work", async () => {
    serve(reject(transportError("ENOTFOUND", "getaddrinfo ENOTFOUND")));
    const result = await submit({ credentials: connection({ proxy: null }) });
    expect(legs()).toEqual(["direct"]);
    expect(result.acceptedJob).toBeUndefined();
  });

  it("keeps the selected A/B key and proxy isolated across a lost send", async () => {
    serve(reject(transportError("ECONNRESET")), k.answer());
    const lost = await submit({ credentials: connection() });
    const ok = await submit({ credentials: connection({ id: "conn-b", key: KEY_B, proxy: PROXY_B }) });
    await settle();
    expect(legs()).toEqual(["proxy-a", "proxy-b"]);
    expect(sends.map((s) => new Headers(s.init.headers).get("authorization"))).toEqual([`Bearer ${KEY_A}`, `Bearer ${KEY_B}`]);
    expectUnknownCost(lost, "submit-unknown");
    expect(lost.acceptedJob.meta.connectionId).toBe("conn-a");
    expect(ok.success).toBe(true);
    expect(ok.accounting.meta.connectionId).toBe("conn-b");
  });
});

describe("DeepInfra free model discovery (GET) keeps its transport policy", () => {
  it("reads the catalog once through the selected proxy", async () => {
    serve(catalog());
    const result = await discoverDeepinfraModels({ credentials: connection() });
    expect(result.success).toBe(true);
    expect(legs()).toEqual(["proxy-a"]);
    expect(sends[0].url).toBe(DEEPINFRA_MODELS_URL);
    expect(sends[0].init.method).toBe("GET");
    expect(sends[0].init).not.toHaveProperty("body");
  });

  it("still falls back directly after a proxy failure, with no accepted-work accounting", async () => {
    serve(reject(transportError("ECONNRESET")), catalog());
    const result = await discoverDeepinfraModels({ credentials: connection() });
    expect(legs()).toEqual(["proxy-a", "direct"]);
    expect(result.success).toBe(true);
    expect(result.models.map((m) => m.id)).toEqual([EMBED_MODEL, RERANK_MODEL]);
  });

  it("reports a failed read without accepted-work accounting", async () => {
    serve(reject(transportError("ECONNRESET")));
    const result = await discoverDeepinfraModels({ credentials: connection({ proxy: null }) });
    expect(legs()).toEqual(["direct"]);
    expect(result.success).not.toBe(true);
    expect(result.acceptedJob).toBeUndefined();
  });
});

describe("injected fetchImpl contract", () => {
  it("receives the unchanged init and selected proxy options, with no transport flag", async () => {
    const fetchImpl = vi.fn(async () => vectors());
    const result = await handleDeepinfraNative({
      kind: "embedding", body: { input: "hello" }, modelInfo: { provider: "deepinfra", model: EMBED_MODEL },
      credentials: connection(), fetchImpl,
    });
    expect(result.success).toBe(true);
    expect(sends).toHaveLength(0);
    const [url, init, proxyOptions] = fetchImpl.mock.calls[0];
    expect(url).toBe(embeddingConfig.baseUrl);
    expect(Object.keys(init).sort()).toEqual(["body", "headers", "method", "redirect", "signal"]);
    expect(proxyOptions).toMatchObject({ connectionProxyEnabled: true, connectionProxyUrl: PROXY_A, strictProxy: false });
  });
});
