// A 503 answer to the billable Rev AI job submit is uncertain accepted work
// (#2034): Rev AI may have taken the job, so the same audio must not be sent
// again, on this account or the next one.
//
// The staged adapter runs on its default production transport, the real
// proxyAwareFetch, over a mocked physical fetch: no socket, proxy or live API,
// and every key is synthetic. Rev AI is not registered, so the account-loop
// cases substitute four seams: model resolution, the model-kind check, a
// `rev-ai` provider row, and the handleSttCore branch that
// ../../open-sse/services/providerParity/native-revai-stt/registration.json
// describes. Account selection and storage are synthetic. handleStt,
// runMediaAccounts, the account-health writer and the accepted-job recorder are
// real. Passing proves nothing about the live service, its billing, real account
// selection, or a registration that has not been written.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ rows: new Map(), selections: [], healthWrites: [], save: null }));

vi.mock("@/dashboardGuard", () => ({
  isOperatorRequest: vi.fn(async () => true),
  canManageAccessConfig: vi.fn(async () => true),
}));
vi.mock("@/lib/localDb", () => {
  const apply = (id, patch) => Object.assign(m.rows.get(id) ?? {}, patch);
  return {
    getSettings: vi.fn(async () => ({})),
    getApiKeyByKey: vi.fn(async () => null),
    getApiKeyById: vi.fn(async () => null),
    getApiKeyUsageTotals: vi.fn(async () => ({})),
    getComboForModel: vi.fn(async () => null),
    getProviderConnections: vi.fn(async () => [...m.rows.values()].map((row) => ({ ...row }))),
    getProviderConnectionById: vi.fn(async (id) => m.rows.get(id) ?? null),
    getApiKeyProviderConnectionIds: vi.fn(async () => []),
    getProxyPoolById: vi.fn(async () => null),
    saveRequestUsage: (...args) => m.save(...args),
    updateProviderConnection: vi.fn(async (id, patch, options = {}) => {
      m.healthWrites.push({ id, patch });
      const connection = apply(id, patch);
      return options.returnCommitResult ? { applied: true, connection } : connection;
    }),
    recordProviderConnectionFallbackState: vi.fn(async (id, state) => {
      m.healthWrites.push({ id, patch: state });
      return { applied: true, connection: apply(id, { errorCode: state.status }) };
    }),
  };
});
vi.mock("@/shared/services/providerRateLimitEvidence", () => ({
  recordProviderRateLimitEvidence: vi.fn(async () => {}),
  clearProviderRateLimitEvidence: vi.fn(async () => {}),
}));
vi.mock("@/lib/webhooks/index.js", () => ({ notifyWebhookEvent: vi.fn() }));
vi.mock("../../src/sse/services/auth.js", async () => {
  // The real account-health writer, behind substituted credential selection.
  const real = await import("../../src/sse/services/auth/accountErrors.js");
  return {
    // The first account not yet excluded by the loop.
    getProviderCredentialsWithQuotaPreflight: vi.fn(async (_provider, excluded) => {
      const row = [...m.rows.values()].find((candidate) => !excluded.has(candidate.id));
      m.selections.push(row?.id ?? null);
      return row ? { ...row, connectionId: row.id, connectionName: row.id } : null;
    }),
    getNoAuthProviderCredentials: vi.fn(),
    markAccountUnavailable: real.markAccountUnavailable,
    clearAccountError: vi.fn(async () => {}),
    resolveClientApiKey: vi.fn(async () => ({ apiKey: "caller-key", auth: { ok: true, apiKeyId: "caller-id", billingEpoch: null } })),
    extractApiKey: vi.fn(),
    hasValidCliToken: vi.fn(async () => true),
  };
});
vi.mock("../../src/sse/services/tokenRefresh.js", () => ({ checkAndRefreshToken: vi.fn(async (_provider, credentials) => credentials) }));
vi.mock("../../src/sse/utils/logger.js", () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(), request: vi.fn() }));
vi.mock("../../src/sse/services/model.js", () => ({ getModelInfo: vi.fn(async () => ({ provider: "rev-ai", model: "machine" })) }));
vi.mock("../../src/sse/handlers/modelKind.js", () => ({ modelKindError: vi.fn(async () => null) }));
vi.mock("../../src/sse/services/mediaRoutes.js", () => ({
  wantsDefaultRoute: () => false,
  resolveMediaRoute: vi.fn(),
  defaultRouteComboOptions: () => ({}),
  supportsTranslation: () => false,
}));
// The staged definition, seen by this test only, so handleStt takes its
// credentialed account loop. No catalog or registry file changes.
vi.mock("@/shared/constants/providers", async (original) => {
  const actual = await original();
  const { REVAI_PROVIDER_DEFINITION } = await import("../../open-sse/services/providerParity/native-revai-stt/config.js");
  return { ...actual, AI_PROVIDERS: { ...actual.AI_PROVIDERS, "rev-ai": REVAI_PROVIDER_DEFINITION } };
});
// The planned `rev-ai` branch of handleSttCore, calling the real default adapter.
vi.mock("../../open-sse/handlers/sttCore.js", async () => {
  const { revaiSttAdapter } = await import("../../open-sse/services/providerParity/native-revai-stt/index.js");
  return {
    handleSttCore: ({ model, formData, credentials, kind, signal }) =>
      revaiSttAdapter.transcribe({ model, formData, credentials, kind, signal }),
  };
});

import {
  __clearProxyDispatchersForTesting,
  __setOriginalFetchForTesting,
  __setProxyDispatcherForTesting,
} from "../../open-sse/utils/proxyFetch.js";
import { REVAI_JOBS_URL, createRevaiSttAdapter, revaiSttAdapter } from "../../open-sse/services/providerParity/native-revai-stt/index.js";
import { refusal, sendOnce } from "../../open-sse/services/providerParity/native-revai-stt/http.js";
import { gladiaSttAdapter } from "../../open-sse/services/providerParity/native-gladia-stt/index.js";
import { ACCEPTED_JOB_HEADER } from "../../open-sse/services/combo.js";
import { handleStt } from "../../src/sse/handlers/stt.js";

const PROXY_A = "http://legacy-proxy-a.invalid:8080";
const PROXY_B = "http://legacy-proxy-b.invalid:8080";
const KEY_A = "revai-SYNTHETIC-a-0001";
const KEY_B = "revai-SYNTHETIC-b-0002";
const ECHO = "upstream echo private-body-text";
const MAX_RETRY_SECONDS = 7 * 24 * 60 * 60;

// A legacy, non-strict connection proxy: the route that allows a direct fallback.
const account = (id, apiKey, connectionProxyUrl) => ({
  id, provider: "rev-ai", apiKey,
  providerSpecificData: { proxyMode: "legacy", connectionProxyEnabled: true, connectionProxyUrl, strictProxy: false },
});
const credentialsA = () => account("revai-a", KEY_A, PROXY_A);

const json = (value, status = 200, headers = {}) =>
  new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json", ...headers } });
const plain = (text) => new Response(text, { status: 200, headers: { "content-type": "text/plain" } });
// A refusal whose body repeats the key and private text.
const leaky = (status, headers = {}) => json({ title: ECHO, detail: `${KEY_A} ${PROXY_A}` }, status, headers);
const unavailable = (retryAfter) => leaky(503, retryAfter === undefined ? {} : { "retry-after": retryAfter });
/** A 503 whose body never ends. `read` resolves when it is first pulled. */
function stalled503() {
  let started;
  const read = new Promise((resolve) => { started = resolve; });
  const cancel = vi.fn();
  const body = new ReadableStream({
    start(controller) { controller.enqueue(new TextEncoder().encode(ECHO)); },
    pull() { started(); return new Promise(() => {}); },
    cancel,
  });
  return { response: new Response(body, { status: 503, headers: { "retry-after": "30" } }), read, cancel };
}
const broken503 = () => new Response(new ReadableStream({
  start(controller) { controller.error(new Error(`${ECHO} ${KEY_A}`)); },
}), { status: 503, headers: { "retry-after": "30" } });
const happy = (id = "job1") => [
  json({ id, status: "in_progress" }), json({ id, status: "transcribed", duration_seconds: 4 }), plain("hello from rev ai"),
];

let dispatchers;
let sends;
let steps;
let restoreFetch;

const transport = vi.fn(async (url, init) => {
  const leg = init?.dispatcher === dispatchers.a ? "proxyA" : init?.dispatcher === dispatchers.b ? "proxyB" : "direct";
  sends.push({ url: String(url), init, leg, method: init?.method ?? "GET" });
  const step = steps.shift();
  if (!step) throw new Error(`Unexpected physical send: ${url}`);
  return step;
});
const serve = (...list) => { steps = list.flat(); };
// Lets a late fallback or second send show up after the caller already has its answer.
const settle = () => new Promise((resolve) => setTimeout(resolve, 30));
const legs = () => sends.map((send) => `${send.method} ${send.leg}`);
const fastWait = async (_ms, signal) => { if (signal?.aborted) throw signal.reason; };

const form = () => {
  const data = new FormData();
  data.append("model", "rev-ai/machine");
  data.append("file", new File([Buffer.from("RIFFfakeaudio")], "clip.wav", { type: "audio/wav" }));
  return data;
};
const transcribe = ({ signal, adapter = revaiSttAdapter } = {}) =>
  adapter.transcribe({ model: "machine", formData: form(), credentials: credentialsA(), signal });
const route = (signal) => handleStt(new Request("http://localhost/v1/audio/transcriptions", { method: "POST", body: form(), signal }));

function expectNoLeak(...values) {
  const text = JSON.stringify(values);
  for (const secret of [KEY_A, KEY_B, PROXY_A, PROXY_B, ECHO]) expect(text).not.toContain(secret);
}
async function expectSubmitUnknown(result) {
  expect(result).toMatchObject({ success: false, status: 503 });
  expect(result.local).toBeUndefined();
  expect(result.accounting).toBeUndefined();
  expect(result.usageValue).toBeUndefined();
  expect(result.response.status).toBe(503);
  expect(result.acceptedJob).toMatchObject({ modality: "stt", cost: null, costStatus: "unknown", costSource: "accepted-job" });
  expect(result.acceptedJob.meta).toEqual({ jobState: "submit-unknown" });
  expectNoLeak(result, await result.response.clone().text());
}

beforeEach(() => {
  sends = [];
  steps = [];
  m.selections = [];
  m.healthWrites = [];
  m.rows = new Map([credentialsA(), account("revai-b", KEY_B, PROXY_B)].map((row) => [row.id, row]));
  m.save = vi.fn(async () => true);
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

describe("Rev AI submit 503: adapter on its default transport", () => {
  it("keeps status 503 and Retry-After, marks unknown accepted work and sends once", async () => {
    serve(unavailable("30"), happy());
    const before = Date.now();
    const result = await transcribe();
    await settle();
    await expectSubmitUnknown(result);
    expect(result.response.headers.get("retry-after")).toBe("30");
    expect(result.resetsAtMs).toBeGreaterThanOrEqual(before + 30_000);
    expect(result.resetsAtMs).toBeLessThanOrEqual(Date.now() + 30_000);
    expect(result.rateLimitEvidence).toMatchObject({ source: "retry_after", resetAtMs: result.resetsAtMs });
    expect(legs()).toEqual(["POST proxyA"]);
    expect(sends[0].url).toBe(REVAI_JOBS_URL);
    expect(steps).toHaveLength(3);
  });

  it("keeps an HTTP-date Retry-After", async () => {
    const at = Math.floor(Date.now() / 1000) * 1000 + 120_000;
    serve(unavailable(new Date(at).toUTCString()));
    const result = await transcribe();
    await expectSubmitUnknown(result);
    expect(result.resetsAtMs).toBe(at);
    expect(result.response.headers.get("retry-after")).toMatch(/^(119|120)$/);
  });

  it("keeps a Retry-After at the seven day bound", async () => {
    serve(unavailable(String(MAX_RETRY_SECONDS)));
    const result = await transcribe();
    await expectSubmitUnknown(result);
    expect(result.response.headers.get("retry-after")).toBe(String(MAX_RETRY_SECONDS));
  });

  it.each([
    ["a missing value", undefined],
    ["one past the seven day bound", String(MAX_RETRY_SECONDS + 1)],
    ["a huge number", "999999999999"],
    ["a negative number", "-30"],
    ["a past date", "Wed, 21 Oct 2015 07:28:00 GMT"],
    ["free text", `${ECHO} ${KEY_A}`],
    ["an oversized value", "9".repeat(4096)],
  ])("drops %s from Retry-After and still marks the submit", async (_label, value) => {
    serve(unavailable(value), happy());
    const result = await transcribe();
    await settle();
    await expectSubmitUnknown(result);
    expect(result.resetsAtMs).toBeUndefined();
    expect(result.rateLimitEvidence).toBeUndefined();
    expect(result.response.headers.get("retry-after")).toBeNull();
    expect(legs()).toEqual(["POST proxyA"]);
  });

  it("sends once when the caller cancels while the 503 body is stalled", async () => {
    const stalled = stalled503();
    serve(stalled.response, happy());
    const controller = new AbortController();
    const pending = transcribe({ signal: controller.signal });
    await stalled.read;
    controller.abort();
    const result = await pending;
    await settle();
    await expectSubmitUnknown(result);
    expect(result.response.headers.get("retry-after")).toBe("30");
    expect(stalled.cancel).toHaveBeenCalled();
    expect(legs()).toEqual(["POST proxyA"]);
  });

  it("sends once when the 503 body stays stalled past the drain bound", async () => {
    const stalled = stalled503();
    serve(stalled.response, happy());
    const result = await transcribe();
    await settle();
    await expectSubmitUnknown(result);
    expect(stalled.cancel).toHaveBeenCalled();
    expect(legs()).toEqual(["POST proxyA"]);
  });

  it("sends once when the 503 body fails mid-read", async () => {
    serve(broken503(), happy());
    const result = await transcribe();
    await settle();
    await expectSubmitUnknown(result);
    expect(legs()).toEqual(["POST proxyA"]);
  });
});

describe("Rev AI submit 503: unmarked refusals and free reads", () => {
  it("leaves a plain submit 429 unmarked", async () => {
    serve(leaky(429, { "retry-after": "30" }));
    const result = await transcribe();
    expect(result).toMatchObject({ success: false, status: 429 });
    expect(result.response.headers.get("retry-after")).toBe("30");
    expect(result.acceptedJob).toBeUndefined();
    expectNoLeak(result, await result.response.clone().text());
  });

  it("leaves a nonbillable 503 unmarked", async () => {
    expect(refusal(503, { modality: "stt", label: "read", billable: false, retryAfter: "30" }).acceptedJob).toBeUndefined();
    serve(unavailable("30"));
    const sent = await sendOnce(REVAI_JOBS_URL, { method: "GET", headers: {} },
      { modality: "stt", label: "read", credentials: credentialsA(), timeoutMs: 1_000, billable: false });
    expect(sent.failure).toMatchObject({ success: false, status: 503 });
    expect(sent.failure.acceptedJob).toBeUndefined();
    expect(legs()).toEqual(["GET proxyA"]);
  });

  it("repeats a status read after 503 without resubmitting or marking the result", async () => {
    const [submit, ...reads] = happy();
    serve(submit, unavailable("30"), reads);
    const result = await transcribe({ adapter: createRevaiSttAdapter({ wait: fastWait }) });
    expect(result.success).toBe(true);
    expect(result.acceptedJob).toBeUndefined();
    expect(legs()).toEqual(["POST proxyA", "GET proxyA", "GET proxyA", "GET proxyA"]);
  });

  it("keeps the created job's tracking, not submit-unknown, after a transcript 503", async () => {
    const [submit, status] = happy();
    serve(submit, status, unavailable("30"));
    const result = await transcribe({ adapter: createRevaiSttAdapter({ wait: fastWait }) });
    expect(result).toMatchObject({ success: false, status: 503 });
    expect(result.response.headers.get("retry-after")).toBe("30");
    expect(result.acceptedJob.meta).toEqual({ jobState: "accepted", jobId: "job1" });
    expect(sends.filter((send) => send.method === "POST")).toHaveLength(1);
    expectNoLeak(result, await result.response.clone().text());
  });

  // Control from the sibling staged adapter, unchanged here: its upload is free.
  it("leaves a Gladia upload 503 unmarked", async () => {
    serve(unavailable("30"));
    const result = await gladiaSttAdapter.transcribe({ model: "solaria-1", formData: form(), credentials: credentialsA() });
    await settle();
    expect(result).toMatchObject({ success: false, status: 503 });
    expect(result.acceptedJob).toBeUndefined();
    expect(legs()).toEqual(["POST proxyA"]);
    expect(sends[0].url).toBe("https://api.gladia.io/v2/upload");
  });
});

describe("Rev AI submit 503: STT account loop", () => {
  function expectOneUnknownReceipt() {
    expect(m.save).toHaveBeenCalledTimes(1);
    const [row] = m.save.mock.calls[0];
    expect(row).toMatchObject({
      status: "accepted", provider: "rev-ai", model: "machine", connectionId: "revai-a", modality: "stt",
      endpoint: "/v1/audio/transcriptions", apiKeyId: "caller-id", cost: null, costStatus: "unknown",
      costSource: "accepted-job", tokens: {}, nativeUnits: {},
    });
    expect(row.meta).toEqual({ jobState: "submit-unknown" });
  }
  async function expectNoReplay(response) {
    await settle();
    expect(response.status).toBe(503);
    expect(response.headers.get(ACCEPTED_JOB_HEADER)).toBe("1");
    expect(response.headers.get("retry-after")).toBe("30");
    expect(m.selections).toEqual(["revai-a"]);
    expect(legs()).toEqual(["POST proxyA"]);
    expectOneUnknownReceipt();
    expect(m.healthWrites.every((write) => write.id === "revai-a")).toBe(true);
    expectNoLeak(await response.clone().text(), m.save.mock.calls, m.healthWrites);
  }

  it("records one unknown-cost receipt on the selected account and never tries the next", async () => {
    // A complete success is queued, so a second submit would reach it.
    serve(unavailable("30"), happy());
    const response = await route();
    await expectNoReplay(response);
    // The real health writer still cools the account that answered 503.
    expect(m.healthWrites.length).toBeGreaterThan(0);
    expect(steps).toHaveLength(3);
  });

  it("does not replay when the client cancels while the 503 body is stalled", async () => {
    const stalled = stalled503();
    serve(stalled.response, happy());
    const controller = new AbortController();
    const pending = route(controller.signal);
    await stalled.read;
    controller.abort();
    await expectNoReplay(await pending);
    expect(stalled.cancel).toHaveBeenCalled();
  });

  it("does not replay when the 503 body stays stalled", async () => {
    const stalled = stalled503();
    serve(stalled.response, happy());
    await expectNoReplay(await route());
    expect(stalled.cancel).toHaveBeenCalled();
  });

  it("still moves a plain 429 to the next account, with no accepted-job receipt", async () => {
    serve(leaky(429, { "retry-after": "30" }), happy("jobB"));
    const response = await route();
    expect(response.status).toBe(200);
    expect(response.headers.get(ACCEPTED_JOB_HEADER)).toBeNull();
    expect(m.selections).toEqual(["revai-a", "revai-b"]);
    expect(legs()).toEqual(["POST proxyA", "POST proxyB", "GET proxyB", "GET proxyB"]);
    expect(m.save).toHaveBeenCalledTimes(1);
    expect(m.save.mock.calls[0][0]).toMatchObject({ status: "ok", connectionId: "revai-b" });
    expect(m.save.mock.calls[0][0].costSource).not.toBe("accepted-job");
  });
});
