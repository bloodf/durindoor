// A 503 on the billable Hyperbolic speech submit is uncertain accepted work
// (#2034, #2689). The adapter stays staged and unregistered.
//
// Closed network: the physical fetch under the real proxyAwareFetch is replaced,
// proxy dispatchers are fixtures, and every key is synthetic. The account-loop
// block drives the real /v1/audio/speech handler, account selection, account
// health marking and usage ledger on a private temporary DATA_DIR. Because the
// provider is not registered, that block wires it in for this file only: it adds
// the adapter to TTS_ADAPTERS, adds the `tts` service kind to the in-memory
// provider entry and stubs the model-kind check. Nothing here says anything
// about the live service or a real proxy.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { disposeLoadedRequestDetailsRepo } from "../utils/requestDetailsCleanup.js";
import { closeAdapterWithin } from "./helpers/closeAdapterWithin.js";

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "durindoor-hyp-503-"));
const originalDataDir = process.env.DATA_DIR;
process.env.DATA_DIR = tempDir;

vi.mock("../../src/sse/handlers/modelKind.js", () => ({ modelKindError: async () => null }));

const { __clearProxyDispatchersForTesting, __setOriginalFetchForTesting, __setProxyDispatcherForTesting } =
  await import("../../open-sse/utils/proxyFetch.js");
const { HYPERBOLIC_TTS_URL, createHyperbolicTtsAdapter } =
  await import("../../open-sse/services/providerParity/native-hyperbolic-tts/index.js");
const { TTS_ADAPTERS } = await import("../../open-sse/handlers/ttsProviders/index.js");
const { AI_PROVIDERS } = await import("@/shared/constants/providers");
const stagedKinds = AI_PROVIDERS.hyperbolic.serviceKinds;
// Must precede the handler import, which reads the credentialed TTS providers once.
AI_PROVIDERS.hyperbolic.serviceKinds = [...(stagedKinds ?? ["llm"]), "tts"];
const db = await import("@/lib/localDb");
const { getAdapter } = await import("@/lib/db/driver.js");
const { handleTts } = await import("../../src/sse/handlers/tts.js");

const PROXY_A = "http://legacy-proxy-a.invalid:8080";
const PROXY_B = "http://legacy-proxy-b.invalid:8080";
const KEY_A = "hyp-SYNTHETIC-a-0001";
const KEY_B = "hyp-SYNTHETIC-b-0002";
const MP3 = Buffer.concat([Buffer.from("ID3"), Buffer.alloc(200, 7)]);
const DAY_MS = 24 * 60 * 60 * 1000;

const legacyProxy = (url) => ({ proxyMode: "legacy", connectionProxyEnabled: true, connectionProxyUrl: url, strictProxy: false });
const CRED_A = { apiKey: KEY_A, connectionId: "conn-a", providerSpecificData: legacyProxy(PROXY_A) };

const speech = () => new Response(JSON.stringify({ audio: MP3.toString("base64") }), { status: 200, headers: { "content-type": "application/json" } });
const leakyBody = JSON.stringify({ error: { message: `upstream echo ${KEY_A} at /srv/app/index.js:44` } });
const refusedWith = (status, headers = {}) => new Response(leakyBody, { status, headers: { "content-type": "application/json", ...headers } });
/** An error answer whose body never finishes; records why it was cancelled. */
function stalledRefusal(status, { onRead } = {}) {
  const cancelled = [];
  const body = new ReadableStream({
    start(controller) { controller.enqueue(new TextEncoder().encode(leakyBody.slice(0, 20))); },
    pull() { onRead?.(); },
    cancel(reason) { cancelled.push(reason); },
  });
  return { response: new Response(body, { status, headers: { "retry-after": "3" } }), cancelled };
}
const brokenRefusal = (status) => new Response(new ReadableStream({
  start(controller) { controller.error(Object.assign(new TypeError("terminated"), { cause: { code: "ECONNRESET" } })); },
}), { status, headers: { "retry-after": "3" } });

let dispatchers;
let sends;
let steps;
let restoreFetch;

// The physical transport. A fixture proxy dispatcher is that proxy's leg; anything else is direct.
const physical = async (url, init) => {
  const leg = Object.entries(dispatchers).find(([, d]) => init?.dispatcher === d)?.[0] ?? "direct";
  sends.push({ url: String(url), leg, authorization: init.headers?.Authorization });
  const step = steps.shift();
  if (!step) throw new Error(`Unexpected physical send: ${url}`);
  return typeof step === "function" ? step() : step;
};
// A second answer is always queued behind the first, so a resend would be consumed.
const serve = (...list) => { steps = list; };
// Let any late fallback show up.
const settle = () => new Promise((resolve) => setTimeout(resolve, 30));
const legs = () => sends.map((s) => s.leg);

beforeEach(() => {
  sends = [];
  steps = [];
  dispatchers = { "proxy-a": { dispatch: vi.fn() }, "proxy-b": { dispatch: vi.fn() } };
  restoreFetch = __setOriginalFetchForTesting(physical);
  __setProxyDispatcherForTesting(PROXY_A, dispatchers["proxy-a"]);
  __setProxyDispatcherForTesting(PROXY_B, dispatchers["proxy-b"]);
  for (const method of ["debug", "log", "warn", "error"]) vi.spyOn(console, method).mockImplementation(() => {});
});

afterEach(() => {
  restoreFetch();
  __clearProxyDispatchersForTesting();
  vi.restoreAllMocks();
});

afterAll(async () => {
  AI_PROVIDERS.hyperbolic.serviceKinds = stagedKinds;
  try {
    await disposeLoadedRequestDetailsRepo();
    await closeAdapterWithin(globalThis._dbAdapter, tempDir);
  } finally {
    if (originalDataDir === undefined) delete process.env.DATA_DIR;
    else process.env.DATA_DIR = originalDataDir;
  }
  fs.rmSync(tempDir, { recursive: true, force: true });
});

const synth = (options = {}, credentials = CRED_A) =>
  createHyperbolicTtsAdapter().synthesize("Hello there.", "melo-tts", credentials, "mp3", options);

const expectNoLeak = (text) => {
  for (const secret of [KEY_A, KEY_B, "upstream echo", "/srv/app"]) expect(text).not.toContain(secret);
};

const expectUncertain503 = async (result) => {
  expect(result).toMatchObject({ success: false, status: 503 });
  expect(result.response.status).toBe(503);
  expect(result.accounting).toBeUndefined();
  expect(result.base64).toBeUndefined();
  expect(result.acceptedJob).toMatchObject({
    modality: "tts", cost: null, costStatus: "unknown", costSource: "accepted-job", meta: { jobState: "submit-unknown" },
  });
  expect(result.acceptedJob.tokens).toEqual({});
  expectNoLeak(JSON.stringify(result) + await result.response.clone().text());
};

describe("Hyperbolic speech submit 503 through the default transport", () => {
  it("sends once through the proxy and keeps the native status and Retry-After on an unknown-cost job", async () => {
    serve(refusedWith(503, { "retry-after": "3" }), speech());
    const before = Date.now();
    const result = await synth();
    await settle();
    expect(sends).toEqual([{ url: HYPERBOLIC_TTS_URL, leg: "proxy-a", authorization: `Bearer ${KEY_A}` }]);
    await expectUncertain503(result);
    expect(result.resetsAtMs).toBeGreaterThanOrEqual(before + 3_000);
    expect(result.resetsAtMs).toBeLessThanOrEqual(Date.now() + 3_000);
    expect(result.rateLimitEvidence).toMatchObject({ source: "retry_after" });
    expect(result.response.headers.get("retry-after")).toBe("3");
  });

  it("marks a 503 on a connection without a proxy", async () => {
    serve(refusedWith(503), speech());
    const result = await synth({}, { apiKey: KEY_A, providerSpecificData: { disableEnvProxy: true } });
    await settle();
    expect(legs()).toEqual(["direct"]);
    await expectUncertain503(result);
  });

  it("keeps an HTTP-date Retry-After inside the cooldown bound", async () => {
    const at = new Date(Math.floor(Date.now() / 1000) * 1000 + 60_000);
    serve(refusedWith(503, { "retry-after": at.toUTCString() }));
    const result = await synth();
    await expectUncertain503(result);
    expect(result.resetsAtMs).toBe(at.getTime());
  });

  it.each([
    ["no Retry-After", {}],
    ["a negative delay", { "retry-after": "-30" }],
    ["unreadable text", { "retry-after": `soon ${KEY_A}` }],
    ["a delay past seven days", { "retry-after": String(8 * DAY_MS / 1000) }],
    ["a past date", { "retry-after": "Thu, 01 Jan 1970 00:00:00 GMT" }],
  ])("drops %s but still records the job", async (_label, headers) => {
    serve(refusedWith(503, headers), speech());
    const result = await synth();
    await settle();
    expect(legs()).toEqual(["proxy-a"]);
    await expectUncertain503(result);
    expect(result.resetsAtMs).toBeUndefined();
    expect(result.rateLimitEvidence).toBeUndefined();
    expect(result.response.headers.get("retry-after")).toBeNull();
  });

  it("stops draining a stalled 503 body and does not send again", async () => {
    const stalled = stalledRefusal(503);
    serve(stalled.response, speech());
    const result = await synth();
    await settle();
    expect(legs()).toEqual(["proxy-a"]);
    expect(stalled.cancelled).toEqual(["provider error body timeout"]);
    await expectUncertain503(result);
    expect(result.response.headers.get("retry-after")).toBe("3");
  });

  it("records the job when the caller cancels during the 503 body, without a second send", async () => {
    const controller = new AbortController();
    const stalled = stalledRefusal(503, { onRead: () => setTimeout(() => controller.abort(), 5) });
    serve(stalled.response, speech());
    const result = await synth({ signal: controller.signal });
    await settle();
    expect(legs()).toEqual(["proxy-a"]);
    expect(stalled.cancelled).toEqual(["provider error body aborted"]);
    await expectUncertain503(result);
  });

  it("records the job when the 503 body fails mid-read, without a second send", async () => {
    serve(brokenRefusal(503), speech());
    const result = await synth();
    await settle();
    expect(legs()).toEqual(["proxy-a"]);
    await expectUncertain503(result);
  });

  it.each([429, 400, 401, 402, 403, 422])("leaves a %i refusal without accepted work", async (status) => {
    serve(refusedWith(status, { "retry-after": "7" }), speech());
    const result = await synth();
    await settle();
    expect(legs()).toEqual(["proxy-a"]);
    expect(result.status).toBe(status);
    expect(result.acceptedJob).toBeUndefined();
    expect(result.response.headers.get("retry-after")).toBe(status === 429 ? "7" : null);
    expectNoLeak(JSON.stringify(result) + await result.response.clone().text());
  });
});

describe("Hyperbolic speech 503 at the /v1/audio/speech account loop (test-local wiring)", () => {
  let accountA;
  let accountB;
  let ledger;

  beforeEach(async () => {
    TTS_ADAPTERS.hyperbolic = { adapter: createHyperbolicTtsAdapter() };
    ledger = await getAdapter();
    ledger.run("DELETE FROM usageHistory");
    ledger.run("DELETE FROM providerConnections");
    const account = (name, apiKey, priority, proxy) => db.createProviderConnection({
      provider: "hyperbolic", authType: "apikey", name, apiKey, priority, providerSpecificData: legacyProxy(proxy),
    });
    accountA = await account("Account A", KEY_A, 1, PROXY_A);
    accountB = await account("Account B", KEY_B, 2, PROXY_B);
  });

  afterEach(() => {
    delete TTS_ADAPTERS.hyperbolic;
  });

  const request = (signal) => new Request("http://localhost/v1/audio/speech", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ model: "hyperbolic/melo-tts", input: "Hello there." }),
    signal,
  });
  const receipts = () => ledger.all("SELECT * FROM usageHistory ORDER BY id");
  const expectOneReceiptOnA = (rows) => {
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ provider: "hyperbolic", model: "melo-tts", connectionId: accountA.id, status: "accepted", endpoint: "/v1/audio/speech" });
    expect(JSON.parse(rows[0].meta)).toMatchObject({ jobState: "submit-unknown", costStatus: "unknown", costSource: "accepted-job" });
    expectNoLeak(JSON.stringify(rows));
  };

  it("sends a 503 submit once, never to the next account, with one unknown-cost receipt on the selected one", async () => {
    serve(refusedWith(503, { "retry-after": "3" }), speech());
    const response = await handleTts(request());
    await settle();
    expect(sends).toEqual([{ url: HYPERBOLIC_TTS_URL, leg: "proxy-a", authorization: `Bearer ${KEY_A}` }]);
    expect(response.status).toBe(503);
    expect(response.headers.get("retry-after")).toBe("3");
    expect(response.headers.get("x-durindoor-accepted-job")).toBe("1");
    expectNoLeak(await response.text());
    expectOneReceiptOnA(receipts());
  });

  it("keeps one send and one receipt when the caller cancels during the 503 body", async () => {
    const controller = new AbortController();
    const stalled = stalledRefusal(503, { onRead: () => setTimeout(() => controller.abort(), 5) });
    serve(stalled.response, speech());
    const response = await handleTts(request(controller.signal));
    await settle();
    expect(legs()).toEqual(["proxy-a"]);
    expect(response.status).toBe(503);
    expect(response.headers.get("x-durindoor-accepted-job")).toBe("1");
    expectOneReceiptOnA(receipts());
  });

  // Control: the same loop does move on after a plain refusal.
  it("still fails over to the next account on a 429, with no accepted-job receipt", async () => {
    serve(refusedWith(429, { "retry-after": "3" }), speech());
    const response = await handleTts(request());
    expect(response.status).toBe(200);
    expect(Buffer.from(await response.arrayBuffer()).equals(MP3)).toBe(true);
    await settle();
    expect(sends.map((s) => [s.leg, s.authorization])).toEqual([["proxy-a", `Bearer ${KEY_A}`], ["proxy-b", `Bearer ${KEY_B}`]]);
    expect(response.headers.get("x-durindoor-accepted-job")).toBeNull();
    expect(receipts().map((row) => [row.connectionId, row.status])).toEqual([[accountB.id, "ok"]]);
  });
});
