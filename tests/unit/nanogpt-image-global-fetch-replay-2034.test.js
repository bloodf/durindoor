// NanoGPT image: real global-fetch transport boundary (#2034).
//
// The staged adapter's default transport is `globalThis.fetch`. Importing
// open-sse/utils/proxyFetch.js installs its patchedFetch there, and
// patchedFetch hands the init (minus proxyOptions) to proxyAwareFetch, which
// honours a top-level `noTransportReplay`. These tests exercise that real
// install path: the adapter is the module default instance (or the factory
// without `fetchImpl`), and only proxyFetch's captured originalFetch is
// replaced, so each call to `wire` is one physical send. No proxy, socket or
// vendor is reached; every key and proxy host is synthetic.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import patchedFetch, { __setOriginalFetchForTesting } from "../../open-sse/utils/proxyFetch.js";
import {
  runQuotaBearingProviderRequest, runWithProviderAttemptContext,
} from "../../open-sse/services/providerAttemptContext.js";
import {
  createNanoGptImageAdapter, discoverNanoGptModels, nanoGptImageAdapter,
} from "../../open-sse/services/providerParity/native-nanogpt-image/index.js";
import { isString } from "../../src/shared/utils/typeChecks.js";

const ENDPOINT = "https://nano-gpt.com/api/v1/images/generations";
const MODELS = "https://nano-gpt.com/api/v1/models";
const KEY_A = "ng-SYNTHETIC-replay-key-a";
const KEY_B = "ng-SYNTHETIC-replay-key-b";
const PROXY_A = "http://proxy-a.invalid:3128";
const PROXY_B = "http://proxy-b.invalid:3128";
const PROMPT = "a silver gate in a green forest";
const PNG_B64 = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(24, 7)]).toString("base64");
const ENV_PROXY_KEYS = ["HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "NO_PROXY", "http_proxy", "https_proxy", "all_proxy", "no_proxy"];

const legacy = (apiKey, proxyUrl) => ({
  apiKey, providerSpecificData: { connectionProxyEnabled: true, connectionProxyUrl: proxyUrl },
});
const strict = (apiKey, proxyUrl) => ({
  apiKey, providerSpecificData: { connectionProxyEnabled: true, connectionProxyUrl: proxyUrl, strictProxy: true },
});
const direct = (apiKey) => ({ apiKey });

const json = (value, status = 200) =>
  new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });
const imageAnswer = () => json({ created: 7, data: [{ b64_json: PNG_B64 }], usage: { total_tokens: 3 } });
const socketError = (code) => Object.assign(new TypeError("fetch failed"), { cause: Object.assign(new Error(`socket ${code}`), { code }) });

let sends;
let steps;
let restoreOriginal;
const savedEnv = {};
const wire = vi.fn(async (url, init) => {
  sends.push({
    url: String(url),
    method: init?.method,
    route: init?.dispatcher?.constructor?.name ?? "none",
    dispatcher: init?.dispatcher,
    authorization: init?.headers?.Authorization,
    keys: Object.keys(init ?? {}),
    body: isString(init?.body) ? JSON.parse(init.body) : undefined,
  });
  const step = steps.shift();
  if (!step) throw new Error(`Unexpected physical send: ${url}`);
  return step(String(url), init);
});
const serve = (...answers) => { steps = answers; };
const fail = (code) => () => { throw socketError(code); };
const ok = (answer = imageAnswer) => () => answer();
const hang = () => (_url, init) => new Promise((_, reject) => {
  init.signal.addEventListener("abort", () => reject(init.signal.reason), { once: true });
});

/** Run as the image core would: one attempt context, quota-bearing submit, counting dispatch receipts. */
async function inAttempt(fn, { quotaBearing = true } = {}) {
  let receipts = 0;
  const value = await runWithProviderAttemptContext(() => Date.now(), () => (
    quotaBearing ? runQuotaBearingProviderRequest(fn) : fn()
  ), {
    beginQuotaDispatch: async () => {
      receipts += 1;
      return { tracked: false, release: async () => {}, settle: async () => ({ changed: true }) };
    },
  });
  return { value, receipts };
}
const generate = (credentials, { adapter = nanoGptImageAdapter, signal, body = {} } = {}) =>
  adapter.generate({ model: "qwen-image", body: { prompt: PROMPT, ...body }, credentials, signal });

beforeAll(() => {
  for (const key of ENV_PROXY_KEYS) { savedEnv[key] = process.env[key]; delete process.env[key]; }
  restoreOriginal = __setOriginalFetchForTesting(wire);
});
afterAll(() => {
  restoreOriginal?.();
  for (const key of ENV_PROXY_KEYS) if (savedEnv[key] !== undefined) process.env[key] = savedEnv[key];
});
beforeEach(() => {
  sends = [];
  steps = [];
  wire.mockClear();
});

describe("runtime install path", () => {
  it("routes the module default transport through the installed patchedFetch", async () => {
    expect(globalThis.fetch).toBe(patchedFetch);
    serve(ok());
    const result = await generate(direct(KEY_A));
    expect(result.success).toBe(true);
    expect(sends).toHaveLength(1);
    expect(sends[0]).toMatchObject({ url: ENDPOINT, method: "POST", route: "Agent", authorization: `Bearer ${KEY_A}` });
    // proxyAwareFetch consumed the transport-only flags; the wire never sees them.
    expect(sends[0].keys).not.toContain("noTransportReplay");
    expect(sends[0].keys).not.toContain("proxyOptions");
  });

  it("honours the selected connection proxy, legacy and strict", async () => {
    serve(ok(), ok(), ok());
    expect((await generate(legacy(KEY_A, PROXY_A))).success).toBe(true);
    expect((await generate(strict(KEY_A, PROXY_A))).success).toBe(true);
    expect((await generate(direct(KEY_A))).success).toBe(true);
    expect(sends.map((s) => s.route)).toEqual(["ProxyAgent", "ProxyAgent", "Agent"]);
    expect(sends[0].dispatcher).toBe(sends[1].dispatcher);
  });
});

describe("billable submit is sent at most once", () => {
  for (const code of ["ECONNRESET", "EPIPE", "UND_ERR_SOCKET"]) {
    it(`legacy proxy ${code} after send: no direct resend, uncertain marker, one receipt`, async () => {
      serve(fail(code), ok());
      const { value: result, receipts } = await inAttempt(() => generate(legacy(KEY_A, PROXY_A)));
      expect(sends).toHaveLength(1);
      expect(sends[0]).toMatchObject({ method: "POST", route: "ProxyAgent" });
      expect(steps).toHaveLength(1);
      expect(receipts).toBe(1);
      expect(result.success).not.toBe(true);
      expect(result.status).toBe(502);
      expect(result.accounting).toBeUndefined();
      expect(result.acceptedJob).toMatchObject({ cost: null, costSource: "accepted-job", meta: { jobState: "submit-unknown" } });
      expect(result.acceptedJob.nativeUnits).toEqual({});
    });
  }

  it("legacy proxy deadline: one send, 504 with uncertain marker", async () => {
    serve(hang(), ok());
    const adapter = createNanoGptImageAdapter({ submitTimeoutMs: 20 });
    const { value: result, receipts } = await inAttempt(() => generate(legacy(KEY_A, PROXY_A), { adapter }));
    expect(sends).toHaveLength(1);
    expect(receipts).toBe(1);
    expect(result.status).toBe(504);
    expect(result.acceptedJob).toMatchObject({ cost: null, meta: { jobState: "submit-unknown" } });
  });

  it("strict proxy reset: one send, uncertain marker", async () => {
    serve(fail("ECONNRESET"), ok());
    const result = await generate(strict(KEY_A, PROXY_A));
    expect(sends).toHaveLength(1);
    expect(result.status).toBe(502);
    expect(result.acceptedJob?.meta?.jobState).toBe("submit-unknown");
  });

  it("direct reset: one send, uncertain marker", async () => {
    serve(fail("ECONNRESET"), ok());
    const result = await generate(direct(KEY_A));
    expect(sends).toHaveLength(1);
    expect(sends[0].route).toBe("Agent");
    expect(result.acceptedJob?.meta?.jobState).toBe("submit-unknown");
  });
});

describe("proven-unsent stays distinct from uncertain", () => {
  for (const [label, credentials, route] of [
    ["legacy proxy", legacy(KEY_A, PROXY_A), "ProxyAgent"],
    ["strict proxy", strict(KEY_A, PROXY_A), "ProxyAgent"],
    ["direct", direct(KEY_A), "Agent"],
  ]) {
    it(`${label} ECONNREFUSED: 502 without acceptedJob, no second route`, async () => {
      serve(fail("ECONNREFUSED"), ok());
      const result = await generate(credentials);
      expect(sends).toHaveLength(1);
      expect(sends[0].route).toBe(route);
      expect(result.status).toBe(502);
      expect(result.error).toContain("could not connect");
      expect(result.acceptedJob).toBeUndefined();
    });
  }
});

describe("selected key, account and proxy isolation", () => {
  it("keeps each connection's key on its own proxy pool", async () => {
    serve(ok(), ok(), fail("ECONNRESET"));
    await generate(strict(KEY_A, PROXY_A));
    await generate(legacy(KEY_B, PROXY_B));
    const failed = await generate(legacy(KEY_B, PROXY_B));
    expect(sends.map((s) => s.authorization)).toEqual([`Bearer ${KEY_A}`, `Bearer ${KEY_B}`, `Bearer ${KEY_B}`]);
    expect(sends[0].dispatcher).not.toBe(sends[1].dispatcher);
    expect(sends.every((s) => s.route === "ProxyAgent")).toBe(true);
    expect(JSON.stringify(failed)).not.toContain(KEY_B);
    expect(sends).toHaveLength(3);
  });
});

describe("normal success, aborts and failed 2xx bodies", () => {
  it("normal proxied success records returned units once", async () => {
    serve(ok());
    const { value: result, receipts } = await inAttempt(() => generate(legacy(KEY_A, PROXY_A)));
    expect(receipts).toBe(1);
    expect(result.success).toBe(true);
    expect(result.acceptedJob).toBeUndefined();
    expect(result.accounting.nativeUnits.images).toBe(1);
    expect(sends).toHaveLength(1);
    expect(sends[0].body).toEqual({ model: "qwen-image", prompt: PROMPT });
  });

  it("pre-send abort: nothing sent, no marker", async () => {
    const controller = new AbortController();
    controller.abort(new Error("caller left"));
    serve(ok());
    const result = await generate(legacy(KEY_A, PROXY_A), { signal: controller.signal });
    expect(sends).toHaveLength(0);
    expect(result.status).toBe(499);
    expect(result.acceptedJob).toBeUndefined();
  });

  it("in-flight abort on the proxied send: one send, uncertain marker, no fallback", async () => {
    const controller = new AbortController();
    serve((url, init) => { setTimeout(() => controller.abort(new Error("caller left")), 5); return hang()(url, init); }, ok());
    const result = await generate(legacy(KEY_A, PROXY_A), { signal: controller.signal });
    expect(sends).toHaveLength(1);
    expect(result.status).toBe(499);
    expect(result.acceptedJob?.meta?.jobState).toBe("submit-unknown");
  });

  it("2xx without a usable image: accepted marker, never resent", async () => {
    serve(() => json({ created: 1, data: [] }), ok());
    const result = await generate(legacy(KEY_A, PROXY_A));
    expect(sends).toHaveLength(1);
    expect(result.status).toBe(502);
    expect(result.acceptedJob).toMatchObject({ cost: null, meta: { jobState: "accepted" } });
  });

  it("2xx with an unreadable body: accepted marker, never resent", async () => {
    serve(() => new Response("{not json", { status: 200 }), ok());
    const result = await generate(legacy(KEY_A, PROXY_A));
    expect(sends).toHaveLength(1);
    expect(result.acceptedJob?.meta?.jobState).toBe("accepted");
  });
});

describe("free reads never resubmit", () => {
  it("discovery GET takes no submit receipt and never posts", async () => {
    serve(() => json({ data: [{ id: "qwen-image" }] }));
    const { value, receipts } = await inAttempt(() => discoverNanoGptModels({
      apiKey: KEY_A, proxyOptions: { connectionProxyEnabled: true, connectionProxyUrl: PROXY_A },
    }), { quotaBearing: false });
    expect(value).toEqual({ ok: true, models: ["qwen-image"] });
    expect(receipts).toBe(0);
    expect(sends.map((s) => [s.method, s.url])).toEqual([["GET", MODELS]]);
  });

  it("a returned image URL is never fetched after the single submit", async () => {
    serve(() => json({ data: [{ url: "https://cdn.nanogpt.example/a.png" }] }));
    const result = await generate(legacy(KEY_A, PROXY_A));
    expect(result.success).toBe(true);
    expect(sends.map((s) => s.method)).toEqual(["POST"]);
  });
});

describe("injected transport contract", () => {
  it("an injected fetchImpl receives the same init keys as before", async () => {
    const seen = [];
    const adapter = createNanoGptImageAdapter({ fetchImpl: async (_url, init) => { seen.push(Object.keys(init).sort()); return imageAnswer(); } });
    expect((await generate(direct(KEY_A), { adapter })).success).toBe(true);
    expect(seen).toEqual([["body", "headers", "method", "proxyOptions", "redirect", "signal"]]);
    expect(sends).toHaveLength(0);
  });
});
