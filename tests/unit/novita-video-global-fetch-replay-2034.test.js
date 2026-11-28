// Global-fetch transport replay guard for the Novita video adapter
// (#2034). The adapter sends through the ambient `fetch`, which the real
// open-sse/utils/proxyFetch.js module replaces with its patchedFetch on import.
// Each test drives that installed global, never an injected transport: the
// physical fetch under proxyAwareFetch is a closed mock and each selected proxy
// is a fixture dispatcher, so there is no real proxy, socket or network, and
// every key is synthetic. A legacy (non-strict) proxy failure would otherwise
// be resent directly inside one fetch call, which for the billable task submit
// means a second paid video job.
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import patchedFetch, {
  __clearProxyDispatchersForTesting,
  __setOriginalFetchForTesting,
  __setProxyDispatcherForTesting,
} from "../../open-sse/utils/proxyFetch.js";
import {
  createNovitaVideoAdapter,
  novitaVideoAdapter,
} from "../../open-sse/services/providerParity/native-novita-video/index.js";

const ORIGIN = "https://api.novita.ai";
const SUBMIT_URL = `${ORIGIN}/v3/async/wan-t2v`;
const pollUrl = (id) => `${ORIGIN}/v3/async/task-result?task_id=${id}`;
const PROXY_A = "http://legacy-proxy-a.invalid:8080";
const PROXY_B = "http://legacy-proxy-b.invalid:8080";
const PROXY_S = "http://strict-proxy-s.invalid:8080";
const KEY_A = "novita-SYNTHETIC-key-a-0001";
const KEY_B = "novita-SYNTHETIC-key-b-0002";
const PROMPT = "a paper boat on a calm lake";
const OUT = "https://faas-output-video.example.com/out.mp4?sig=1";

const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });
const accepted = (id = "t-1") => json({ task_id: id });
const pending = (id = "t-1") => json({ task: { task_id: id, status: "TASK_STATUS_PROCESSING" } });
const done = (id = "t-1") => json({ task: { task_id: id, status: "TASK_STATUS_SUCCEED" }, videos: [{ video_url: OUT, video_type: "mp4" }] });
const transportError = (code, message = "fetch failed") =>
  Object.assign(new TypeError(message), { cause: Object.assign(new Error(`socket ${code}`), { code }) });
// A 2xx whose body fails after the headers arrived.
const brokenBody = () => new Response(new ReadableStream({
  start(controller) { controller.error(transportError("ECONNRESET", "terminated")); },
}), { status: 200, headers: { "content-type": "application/json" } });

// A selected connection: its own key and its own connection proxy.
const connection = (apiKey, proxyUrl, strictProxy = false) => ({
  apiKey,
  connectionId: `conn-${apiKey.slice(-4)}`,
  providerSpecificData: proxyUrl
    ? { proxyMode: "legacy", connectionProxyEnabled: true, connectionProxyUrl: proxyUrl, strictProxy }
    : { disableEnvProxy: true },
});
const CRED_A = connection(KEY_A, PROXY_A);
const CRED_B = connection(KEY_B, PROXY_B);
const CRED_STRICT = connection(KEY_A, PROXY_S, true);
const CRED_DIRECT = connection(KEY_A, null);

let dispatchers;
let sends;
let steps;
let restoreFetch;
let clock;

// The physical transport under proxyAwareFetch. A send with a fixture proxy
// dispatcher is that proxy's leg; any other dispatcher is the direct leg.
const legOf = (init) =>
  init?.dispatcher === dispatchers.a ? "proxy-a" :
    init?.dispatcher === dispatchers.b ? "proxy-b" :
      init?.dispatcher === dispatchers.s ? "proxy-s" : "direct";
const physical = vi.fn(async (url, init) => {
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
const legs = () => sends.map((s) => s.leg);
const posts = () => sends.filter((s) => s.init.method === "POST");

const polling = (extra = {}) => ({
  pollIntervalMs: 1_000,
  timeoutMs: 100_000,
  wait: async (ms, signal) => {
    signal?.throwIfAborted();
    clock += ms;
  },
  now: () => clock,
  ...extra,
});
const generate = (adapter, { credentials = CRED_A, signal } = {}) =>
  adapter.generate({ model: "wan-t2v", body: { prompt: PROMPT }, credentials, signal });
const video = (opts = {}, extra = {}) => generate(createNovitaVideoAdapter(polling(extra)), opts);

const expectUnknownCost = (result, jobState) => {
  expect(result.success).not.toBe(true);
  expect(result.accounting).toBeUndefined();
  expect(result.acceptedJob).toMatchObject({ costSource: "accepted-job", cost: null, costStatus: "unknown", meta: { jobState } });
  expect(result.acceptedJob.nativeUnits).toEqual({});
};

beforeEach(() => {
  sends = [];
  steps = [];
  clock = 1_000_000;
  physical.mockClear();
  dispatchers = { a: { dispatch: vi.fn() }, b: { dispatch: vi.fn() }, s: { dispatch: vi.fn() } };
  restoreFetch = __setOriginalFetchForTesting(physical);
  __setProxyDispatcherForTesting(PROXY_A, dispatchers.a);
  __setProxyDispatcherForTesting(PROXY_B, dispatchers.b);
  __setProxyDispatcherForTesting(PROXY_S, dispatchers.s);
  vi.spyOn(console, "debug").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  restoreFetch();
  __clearProxyDispatchersForTesting();
  vi.restoreAllMocks();
});

describe("Novita video ambient fetch is the installed proxy shim", () => {
  it("routes through the patchedFetch that proxyFetch.js installs on import", () => {
    expect(globalThis.fetch).toBe(patchedFetch);
    // The app entry imports the shim before anything else.
    const entry = readFileSync(new URL("../../open-sse/index.js", import.meta.url), "utf8");
    expect(entry.split("\n").find((line) => line.startsWith("import "))).toBe('import "./utils/proxyFetch.js";');
    // The module has no transport of its own: its one send is the ambient fetch.
    const http = readFileSync(new URL("../../open-sse/services/providerParity/native-novita-video/http.js", import.meta.url), "utf8");
    expect(http).toMatch(/const pending = fetch\(url, \{ \.\.\.init, signal: fetchSignal \}\);/);
    expect(http).not.toMatch(/proxyAwareFetch|fetchImpl/);
  });
});

describe("Novita video billable submit through the global fetch", () => {
  it("submits once through the selected legacy proxy and polls on the same route", async () => {
    serve(accepted(), pending(), done());
    const result = await generate(createNovitaVideoAdapter(polling()));
    expect(result.success).toBe(true);
    expect(await result.response.clone().json()).toMatchObject({ data: [{ url: OUT, format: "mp4" }] });
    expect(result.accounting).toMatchObject({ nativeUnits: { videos: 1 }, cost: null, meta: { jobId: "t-1" } });
    expect(result.acceptedJob).toBeUndefined();
    expect(legs()).toEqual(["proxy-a", "proxy-a", "proxy-a"]);
    const [submit, poll] = sends;
    expect(submit.url).toBe(SUBMIT_URL);
    expect(submit.init.method).toBe("POST");
    expect(submit.init.redirect).toBe("manual");
    expect(submit.init.headers).toEqual({ Authorization: `Bearer ${KEY_A}`, "Content-Type": "application/json" });
    expect(JSON.parse(submit.init.body)).toEqual({ prompt: PROMPT });
    expect(submit.init.signal).toBeInstanceOf(AbortSignal);
    // Both transport options are consumed by the shim and never reach the wire.
    expect(submit.init).not.toHaveProperty("noTransportReplay");
    expect(submit.init).not.toHaveProperty("proxyOptions");
    expect(poll.url).toBe(pollUrl("t-1"));
    expect(poll.init.method).toBe("GET");
    expect(poll.init.headers).toEqual({ Authorization: `Bearer ${KEY_A}` });
    // The result URL is returned, never downloaded.
    expect(sends.some((s) => s.url === OUT)).toBe(false);
  });

  it("submits once directly when the connection has no proxy", async () => {
    serve(accepted(), done());
    const result = await video({ credentials: CRED_DIRECT });
    expect(result.success).toBe(true);
    expect(legs()).toEqual(["direct", "direct"]);
  });

  it("submits once through a strict proxy", async () => {
    serve(accepted(), done());
    const result = await video({ credentials: CRED_STRICT });
    expect(result.success).toBe(true);
    expect(legs()).toEqual(["proxy-s", "proxy-s"]);
  });

  it("uses the default adapter instance with the same single-submit route", async () => {
    // The default instance waits the source poll interval, so only the submit is observed here.
    const controller = new AbortController();
    serve((url, init) => { setTimeout(() => controller.abort(), 0); return Promise.resolve(accepted()); });
    const result = await generate(novitaVideoAdapter, { signal: controller.signal });
    await settle();
    expect(legs()).toEqual(["proxy-a"]);
    expectUnknownCost(result, "accepted");
  });

  it.each([
    ["a reset after the proxy accepted the POST", "ECONNRESET"],
    ["a closed proxy socket", "UND_ERR_SOCKET"],
    ["a request-body write failure", "EPIPE"],
    ["an undici headers timeout", "UND_ERR_HEADERS_TIMEOUT"],
  ])("does not resend directly after %s on a legacy proxy", async (_label, code) => {
    serve(reject(transportError(code)), accepted("t-2"), done("t-2"));
    const result = await video();
    await settle();
    expect(legs()).toEqual(["proxy-a"]);
    expect(result.status).toBe(502);
    expectUnknownCost(result, "submit-unknown");
  });

  it("keeps a proven-unsent proxy refusal unbilled and does not resend it", async () => {
    serve(reject(transportError("ECONNREFUSED")), accepted("t-2"), done("t-2"));
    const result = await video();
    await settle();
    expect(legs()).toEqual(["proxy-a"]);
    expect(result.status).toBe(502);
    expect(result.acceptedJob).toBeUndefined();
    expect(result.accounting).toBeUndefined();
  });

  it("separates strict-proxy reset (unknown) from strict-proxy refusal (unsent), each sent once", async () => {
    serve(reject(transportError("ECONNRESET")));
    const reset = await video({ credentials: CRED_STRICT });
    serve(reject(transportError("ECONNREFUSED")));
    const refused = await video({ credentials: CRED_STRICT });
    await settle();
    expect(legs()).toEqual(["proxy-s", "proxy-s"]);
    expectUnknownCost(reset, "submit-unknown");
    expect(refused.status).toBe(502);
    expect(refused.acceptedJob).toBeUndefined();
  });

  it("classifies direct-leg failures once: ENOTFOUND unsent, ECONNRESET unknown", async () => {
    serve(reject(transportError("ENOTFOUND")));
    const unsent = await video({ credentials: CRED_DIRECT });
    serve(reject(transportError("ECONNRESET")));
    const reset = await video({ credentials: CRED_DIRECT });
    await settle();
    expect(legs()).toEqual(["direct", "direct"]);
    expect(unsent.acceptedJob).toBeUndefined();
    expectUnknownCost(reset, "submit-unknown");
  });

  it("ends a submit that passes its deadline once, as unknown cost", async () => {
    serve(hang(), accepted("t-2"));
    const result = await video({}, { submitTimeoutMs: 20 });
    await settle();
    expect(legs()).toEqual(["proxy-a"]);
    expect(result.status).toBe(504);
    expectUnknownCost(result, "submit-unknown");
  });

  it("ends an in-flight caller abort once, as unknown cost", async () => {
    const controller = new AbortController();
    serve((url, init) => { setTimeout(() => controller.abort(), 5); return hang()(url, init); }, accepted("t-2"));
    const result = await video({ signal: controller.signal });
    await settle();
    expect(legs()).toEqual(["proxy-a"]);
    expect(result.status).toBe(499);
    expectUnknownCost(result, "submit-unknown");
  });

  it("sends nothing when the caller aborted before the send", async () => {
    const controller = new AbortController();
    controller.abort();
    const result = await video({ signal: controller.signal });
    await settle();
    expect(sends).toHaveLength(0);
    expect(result.status).toBe(499);
    expect(result.acceptedJob).toBeUndefined();
  });

  it("keeps a 2xx submit whose body fails as accepted work without a resend", async () => {
    serve(brokenBody(), accepted("t-2"));
    const result = await video();
    await settle();
    expect(legs()).toEqual(["proxy-a"]);
    expect(result.status).toBe(502);
    expectUnknownCost(result, "accepted");
  });

  it("keeps a 503 submit answer as unknown cost without a resend", async () => {
    serve(json({ reason: "BUSY" }, 503), accepted("t-2"));
    const result = await video();
    await settle();
    expect(legs()).toEqual(["proxy-a"]);
    expect(result.status).toBe(502);
    expectUnknownCost(result, "submit-unknown");
  });

  it("isolates selected connections: A's reset stays on A's proxy, B submits once with B's key and proxy", async () => {
    serve(reject(transportError("ECONNRESET")), accepted("tb"), done("tb"));
    const a = await video({ credentials: CRED_A });
    const b = await video({ credentials: CRED_B });
    await settle();
    expect(legs()).toEqual(["proxy-a", "proxy-b", "proxy-b"]);
    expectUnknownCost(a, "submit-unknown");
    expect(b.success).toBe(true);
    expect(sends[0].init.headers.Authorization).toBe(`Bearer ${KEY_A}`);
    for (const send of sends.slice(1)) expect(send.init.headers.Authorization).toBe(`Bearer ${KEY_B}`);
    expect(posts()).toHaveLength(2);
  });
});

describe("Novita video free status reads keep their transport behavior", () => {
  it("lets a legacy proxy status GET fall back directly without resubmitting the task", async () => {
    serve(accepted(), reject(transportError("ECONNRESET")), done());
    const result = await video();
    await settle();
    expect(result.success).toBe(true);
    expect(legs()).toEqual(["proxy-a", "proxy-a", "direct"]);
    expect(posts()).toHaveLength(1);
    expect(sends.slice(1).every((s) => s.init.method === "GET" && s.url === pollUrl("t-1"))).toBe(true);
  });

  it("retries a 503 status answer as a GET only", async () => {
    serve(accepted(), json({}, 503), done());
    const result = await video();
    expect(result.success).toBe(true);
    expect(posts()).toHaveLength(1);
    expect(sends.map((s) => s.init.method)).toEqual(["POST", "GET", "GET"]);
  });

  it("keeps an unreadable status answer as accepted work without a new submit", async () => {
    serve(accepted(), brokenBody());
    const result = await video();
    await settle();
    expect(posts()).toHaveLength(1);
    expect(sends).toHaveLength(2);
    expectUnknownCost(result, "accepted");
  });
});
