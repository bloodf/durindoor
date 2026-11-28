// Global-fetch transport replay guard for the staged, unregistered MiniMax
// video adapter (#2034). The adapter has no injectable transport: every request
// is an ambient `fetch(url, { ..., proxyOptions })` call. In the app that name is
// the patched global installed by `open-sse/utils/proxyFetch.js` (imported for
// its side effect by `open-sse/index.js`), which strips `proxyOptions` and calls
// proxyAwareFetch. This suite installs that shim through its real module import
// and replaces only the physical transport below it (`originalFetch`) and the
// per-proxy dispatchers: no real proxy, socket or network. Each test drives the
// billable `POST /v1/video_generation` submit apart from the free status query
// and file lookup GETs. Every key is synthetic. Wire shapes follow OmniRoute
// c71f0065 (MIT, open-sse/handlers/videoGeneration/minimaxHandler.ts).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  MINIMAX_VIDEO_CREATE_URL,
  createMinimaxVideoAdapter,
  minimaxFileUrl,
  minimaxQueryUrl,
} from "../../open-sse/services/providerParity/native-minimax-video/index.js";
// Real import path: evaluating this module installs globalThis.fetch.
import patchedFetch, {
  __clearProxyDispatchersForTesting,
  __setOriginalFetchForTesting,
  __setProxyDispatcherForTesting,
} from "../../open-sse/utils/proxyFetch.js";

const PATCH = Symbol.for("durindoor.proxyFetch.patched");
const PROXY_A = "http://legacy-proxy-a.invalid:8080";
const PROXY_B = "http://legacy-proxy-b.invalid:8080";
const KEY_A = "minimax-SYNTHETIC-a-0001";
const KEY_B = "minimax-SYNTHETIC-b-0002";
const MODEL = "MiniMax-Hailuo-2.3";
const DOWNLOAD = "https://cdn.minimax.example/video-1.mp4";

const json = (value, status = 200) =>
  new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });
const transportError = (code, message = "fetch failed") =>
  Object.assign(new TypeError(message), { cause: Object.assign(new Error(`socket ${code}`), { code }) });
// A 2xx whose body fails after the headers arrived.
const brokenBody = () => new Response(new ReadableStream({
  start(controller) { controller.error(transportError("ECONNRESET", "terminated")); },
}), { status: 200, headers: { "content-type": "application/json" } });

const ok = { base_resp: { status_code: 0, status_msg: "success" } };
const submitted = (taskId = "task-1") => json({ task_id: taskId, ...ok });
const succeeded = (taskId = "task-1", fileId = "file-1") => json({ task_id: taskId, status: "Success", file_id: fileId, ...ok });
const processing = (taskId = "task-1") => json({ task_id: taskId, status: "Processing", ...ok });
const file = (fileId = "file-1", url = DOWNLOAD) => json({ file: { file_id: fileId, download_url: url }, ...ok });

// A connection: its own key and a legacy (best-effort) or strict connection proxy, or none.
const connection = (key, proxyUrl, strictProxy = false) => ({
  apiKey: key,
  providerSpecificData: proxyUrl
    ? { proxyMode: "legacy", connectionProxyEnabled: true, connectionProxyUrl: proxyUrl, strictProxy, disableEnvProxy: true }
    : { disableEnvProxy: true },
});
const CRED_A = connection(KEY_A, PROXY_A);
const CRED_B = connection(KEY_B, PROXY_B);
const CRED_DIRECT = connection(KEY_A, null);
const CRED_STRICT = connection(KEY_A, PROXY_A, true);

let dispatchers;
let sends;
let steps;
let restoreFetch;

const legOf = (init) => {
  for (const [name, dispatcher] of Object.entries(dispatchers)) if (init?.dispatcher === dispatcher) return name;
  return "direct";
};
const stepOf = (url) => {
  if (url === MINIMAX_VIDEO_CREATE_URL) return "submit";
  if (url.startsWith(minimaxQueryUrl(""))) return "query";
  if (url.startsWith(minimaxFileUrl(""))) return "file";
  return url;
};

// The physical transport under the patched global. A send with a fixture proxy
// dispatcher is that proxy's leg; any other dispatcher is the direct leg.
const transport = vi.fn(async (url, init) => {
  const href = String(url);
  sends.push({ url: href, step: stepOf(href), init, leg: legOf(init), auth: new Headers(init?.headers).get("authorization") });
  const step = steps.shift();
  if (!step) throw new Error(`Unexpected physical send: ${href}`);
  return typeof step === "function" ? step(href, init) : step;
});
const serve = (...list) => { steps = list; };
const reject = (error) => () => Promise.reject(error);
// A stalled socket that settles only on abort.
const hang = () => (_url, init) => new Promise((_, rejectSend) => {
  init.signal.addEventListener("abort", () => rejectSend(init.signal.reason), { once: true });
});
// Let any late fallback the shim might start after the adapter returned show up.
const settle = () => new Promise((resolve) => setTimeout(resolve, 30));
const trace = () => sends.map((s) => `${s.step}:${s.leg}`);
const submits = () => sends.filter((s) => s.step === "submit");

const fastWait = async (_ms, signal) => { if (signal?.aborted) throw signal.reason; };
// No transport option exists: the adapter always calls the ambient fetch.
const adapter = (extra = {}) => createMinimaxVideoAdapter({ wait: fastWait, ...extra });
const generate = (video, { credentials = CRED_A, signal, body = {} } = {}) =>
  video.generate({ model: MODEL, body: { prompt: "a stone gate in a forest", ...body }, credentials, signal });

beforeEach(() => {
  sends = [];
  steps = [];
  transport.mockClear();
  dispatchers = { proxyA: { dispatch: vi.fn() }, proxyB: { dispatch: vi.fn() } };
  restoreFetch = __setOriginalFetchForTesting(transport);
  __setProxyDispatcherForTesting(PROXY_A, dispatchers.proxyA);
  __setProxyDispatcherForTesting(PROXY_B, dispatchers.proxyB);
  vi.spyOn(console, "debug").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  restoreFetch();
  __clearProxyDispatchersForTesting();
  vi.restoreAllMocks();
});

const expectUnknownCost = (result, jobState = "submit-unknown") => {
  expect(result.success).not.toBe(true);
  expect(result.accounting).toBeUndefined();
  expect(result.usageValue).toBeUndefined();
  expect(result.acceptedJob).toMatchObject({ costSource: "accepted-job", cost: null, costStatus: "unknown", meta: { jobState } });
};
const expectNoReceipt = (result) => {
  expect(result.success).not.toBe(true);
  expect(result.accounting).toBeUndefined();
  expect(result.acceptedJob).toBeUndefined();
};
const expectSuccess = async (result) => {
  expect(result.success).toBe(true);
  expect(result.acceptedJob).toBeUndefined();
  expect(result.accounting).toMatchObject({ nativeUnits: { videos: 1 }, meta: { jobId: "task-1", fileId: "file-1" } });
  expect(await result.response.json()).toMatchObject({ data: [{ url: DOWNLOAD, format: "mp4" }] });
};

describe("MiniMax video: the real patched global fetch is the transport", () => {
  it("the shim is installed through its import and the adapter reaches it", async () => {
    expect(globalThis.fetch).toBe(patchedFetch);
    expect(globalThis.fetch[PATCH]).toBe(true);
    serve(submitted(), succeeded(), file());
    await expectSuccess(await generate(adapter()));
    // Only the shim reads proxyOptions; plain fetch would have ignored them and gone direct.
    expect(trace()).toEqual(["submit:proxyA", "query:proxyA", "file:proxyA"]);
    expect(sends[0].init).not.toHaveProperty("proxyOptions");
    expect(sends[0].init).not.toHaveProperty("noTransportReplay");
    expect(sends[0].init.method).toBe("POST");
    expect(JSON.parse(sends[0].init.body)).toEqual({ model: MODEL, prompt: "a stone gate in a forest" });
    expect(sends.every((s) => s.auth === `Bearer ${KEY_A}`)).toBe(true);
    expect(sends.every((s) => s.init.redirect === "manual")).toBe(true);
  });

  it("a direct (no proxy) connection succeeds over the direct leg", async () => {
    serve(submitted(), processing(), succeeded(), file());
    await expectSuccess(await generate(adapter(), { credentials: CRED_DIRECT }));
    expect(trace()).toEqual(["submit:direct", "query:direct", "query:direct", "file:direct"]);
  });
});

describe("MiniMax video: the billable submit is sent once", () => {
  for (const code of ["ECONNRESET", "EPIPE", "UND_ERR_SOCKET", "UND_ERR_HEADERS_TIMEOUT"]) {
    it(`a legacy proxy ${code} after send is not resent directly`, async () => {
      // A direct resend would be accepted and complete the job.
      serve(reject(transportError(code)), submitted(), succeeded(), file());
      const result = await generate(adapter());
      await settle();
      expect(trace()).toEqual(["submit:proxyA"]);
      expect(steps).toHaveLength(3);
      expect(result.status).toBe(502);
      expectUnknownCost(result);
    });
  }

  it("the submit deadline stops a stalled proxy send without a resend", async () => {
    serve(hang(), submitted(), succeeded(), file());
    const result = await generate(adapter({ submitTimeoutMs: 20 }));
    await settle();
    expect(trace()).toEqual(["submit:proxyA"]);
    expect(result.status).toBe(504);
    expectUnknownCost(result);
  });

  it("a caller abort while the submit is in flight is not resent", async () => {
    const controller = new AbortController();
    serve((url, init) => { setTimeout(() => controller.abort(), 5); return hang()(url, init); }, submitted());
    const result = await generate(adapter(), { signal: controller.signal });
    await settle();
    expect(trace()).toEqual(["submit:proxyA"]);
    expect(result.status).toBe(499);
    expectUnknownCost(result);
  });

  it("a caller abort before the submit sends nothing and leaves no receipt", async () => {
    const controller = new AbortController();
    controller.abort();
    serve(submitted());
    const result = await generate(adapter(), { signal: controller.signal });
    await settle();
    expect(sends).toHaveLength(0);
    expect(result.status).toBe(499);
    expectNoReceipt(result);
  });

  it("a 2xx submit whose body fails mid-read is one send with an unknown outcome", async () => {
    serve(brokenBody(), submitted(), succeeded(), file());
    const result = await generate(adapter());
    await settle();
    expect(trace()).toEqual(["submit:proxyA"]);
    // Headers arrived, so MiniMax answered the submit: classified as accepted.
    expectUnknownCost(result, "accepted");
  });

  it("a strict proxy ECONNRESET fails closed with an unknown outcome", async () => {
    serve(reject(transportError("ECONNRESET")), submitted());
    const result = await generate(adapter(), { credentials: CRED_STRICT });
    await settle();
    expect(trace()).toEqual(["submit:proxyA"]);
    expectUnknownCost(result);
  });
});

describe("MiniMax video: proven-unsent submits carry no receipt", () => {
  it("a legacy proxy ECONNREFUSED is proven unsent and is not sent directly", async () => {
    serve(reject(transportError("ECONNREFUSED")), submitted(), succeeded(), file());
    const result = await generate(adapter());
    await settle();
    expect(trace()).toEqual(["submit:proxyA"]);
    expect(result.status).toBe(502);
    expectNoReceipt(result);
  });

  it("a strict proxy ECONNREFUSED keeps its proven-unsent code", async () => {
    serve(reject(transportError("ECONNREFUSED")), submitted());
    const result = await generate(adapter(), { credentials: CRED_STRICT });
    await settle();
    expect(trace()).toEqual(["submit:proxyA"]);
    expectNoReceipt(result);
  });

  it("a direct ENOTFOUND is proven unsent", async () => {
    serve(reject(transportError("ENOTFOUND")), submitted());
    const result = await generate(adapter(), { credentials: CRED_DIRECT });
    await settle();
    expect(trace()).toEqual(["submit:direct"]);
    expectNoReceipt(result);
  });
});

describe("MiniMax video: free GETs never resubmit", () => {
  it("a status query lost on the proxy may be read again directly; the job is not resubmitted", async () => {
    serve(submitted(), reject(transportError("ECONNRESET")), succeeded(), file());
    await expectSuccess(await generate(adapter()));
    await settle();
    expect(trace()).toEqual(["submit:proxyA", "query:proxyA", "query:direct", "file:proxyA"]);
    expect(submits()).toHaveLength(1);
  });

  it("a file lookup lost on the proxy may be read again directly; the job is not resubmitted", async () => {
    serve(submitted(), succeeded(), reject(transportError("EPIPE")), file());
    await expectSuccess(await generate(adapter()));
    await settle();
    expect(trace()).toEqual(["submit:proxyA", "query:proxyA", "file:proxyA", "file:direct"]);
    expect(submits()).toHaveLength(1);
  });

  it("a status query lost on both legs ends with the accepted job, without a second submit", async () => {
    serve(submitted(), reject(transportError("ECONNRESET")), reject(transportError("ECONNRESET")), submitted());
    const result = await generate(adapter());
    await settle();
    expect(trace()).toEqual(["submit:proxyA", "query:proxyA", "query:direct"]);
    expect(submits()).toHaveLength(1);
    expectUnknownCost(result, "accepted");
    expect(result.acceptedJob.meta.jobId).toBe("task-1");
  });
});

describe("MiniMax video: selected key, account and proxy stay isolated", () => {
  it("concurrent connections keep their own key and proxy; a failed one is not resent", async () => {
    const answers = {
      proxyA: [reject(transportError("ECONNRESET"))],
      proxyB: [submitted(), succeeded(), file()],
      direct: [submitted(), succeeded(), file()],
    };
    serve();
    transport.mockImplementation(async (url, init) => {
      const href = String(url);
      const leg = legOf(init);
      sends.push({ url: href, step: stepOf(href), init, leg, auth: new Headers(init?.headers).get("authorization") });
      const step = answers[leg].shift();
      if (!step) throw new Error(`Unexpected physical send: ${href}`);
      return typeof step === "function" ? step(href, init) : step;
    });
    const video = adapter();
    const [a, b] = await Promise.all([generate(video, { credentials: CRED_A }), generate(video, { credentials: CRED_B })]);
    await settle();
    expectUnknownCost(a);
    await expectSuccess(b);
    expect(sends.filter((s) => s.leg === "direct")).toHaveLength(0);
    expect(sends.filter((s) => s.leg === "proxyA").map((s) => s.auth)).toEqual([`Bearer ${KEY_A}`]);
    expect(sends.filter((s) => s.leg === "proxyB").every((s) => s.auth === `Bearer ${KEY_B}`)).toBe(true);
    expect(submits()).toHaveLength(2);
  });
});
