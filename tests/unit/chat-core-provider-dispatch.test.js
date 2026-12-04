import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  acquireMany: vi.fn(),
  finalizeUpstreamFailure: vi.fn(),
  validateOutboundPayload: vi.fn(),
  applyOpenRouterRouting: vi.fn(),
  parseUpstreamError: vi.fn(),
}));

vi.mock("../../open-sse/services/concurrencyGate.js", async (importOriginal) => ({
  ...(await importOriginal()),
  acquireMany: mocks.acquireMany,
}));
vi.mock("../../open-sse/handlers/chatCore/upstreamFailure.js", () => ({
  finalizeUpstreamFailure: mocks.finalizeUpstreamFailure,
}));
vi.mock("../../open-sse/translator/validate.js", async (importOriginal) => ({
  ...(await importOriginal()),
  validateOutboundPayload: mocks.validateOutboundPayload,
}));
vi.mock("../../open-sse/services/openrouterRouting.js", () => ({
  applyOpenRouterRouting: mocks.applyOpenRouterRouting,
}));
vi.mock("../../open-sse/utils/error.js", async (importOriginal) => ({
  ...(await importOriginal()),
  parseUpstreamError: mocks.parseUpstreamError,
}));

const { dispatchProviderRequest } = await import("../../open-sse/handlers/chatCore/providerDispatch.js");
const { PayloadAdmissionError } = await import("../../open-sse/services/payloadAdmission.js");
const { ConcurrencyGateTimeoutError } = await import("../../open-sse/services/concurrencyGate.js");

const okResponse = (body = "ok") => new Response(body, { status: 200 });
const errResponse = (status = 500) => new Response("err", { status });

/** Build a hand-made per-request context plus the recorded side effects. */
function buildContext(overrides = {}) {
  const calls = [];
  const record = (name, impl) => vi.fn((...args) => {
    calls.push([name, ...args]);
    return impl?.(...args);
  });
  const state = { toolNameMap: undefined, cookieAccepted: false, selectedAccepted: false, recordMinimaxUnknown: null };
  const executor = {
    execute: vi.fn(async () => ({ response: okResponse(), url: "https://up/x", headers: { a: "1" }, transformedBody: { sent: true } })),
    refreshCredentials: vi.fn(async () => null),
    noAuth: false,
  };
  const runtime = {
    appendRequestLog: record("appendRequestLog", async () => {}),
    saveRequestDetail: record("saveRequestDetail", async () => {}),
    saveRequestUsage: record("saveRequestUsage", async () => true),
  };
  const ctx = {
    runtime,
    log: { warn: vi.fn(), info: vi.fn(), debug: vi.fn(), line: vi.fn(), errorLine: vi.fn() },
    reqTag: "[t]",
    routingPolicy: null,
    body: { model: "m", messages: [] },
    stream: false,
    finalFormat: "openai",
    targetFormat: "openai",
    translatedBody: { model: "m", messages: [{ role: "user", content: "hi" }], _internal: 1 },
    provider: "openai",
    connectionId: "conn-1",
    cleanModel: "m",
    cleanUpstreamModel: "m-up",
    requestedModel: "openai/m",
    credentials: { apiKey: "k" },
    apiKey: "sk-x",
    apiKeyId: "key-1",
    billingEpoch: 1,
    comboId: null,
    comboName: null,
    comboNoLog: false,
    clientRawRequest: { endpoint: "/v1/chat/completions" },
    clientTool: null,
    passthrough: false,
    claudeCacheTtl: undefined,
    sessionSeed: "sess",
    executor,
    proxyOptions: {},
    requestContext: {},
    requestStartTime: Date.now(),
    accountFailoverAvailable: false,
    onProviderAttempt: undefined,
    onCredentialsRefreshed: undefined,
    refreshCredentials: undefined,
    quotaReservation: null,
    quotaReservationActive: false,
    globalConcurrentRequests: 0,
    concurrencyLimit: 0,
    pendingRequest: {
      setReleaseConcurrencySlots: record("setReleaseConcurrencySlots"),
      isProviderRequestFinished: vi.fn(() => false),
    },
    activeSessionRequestId: "req-1",
    providerSignal: null,
    streamController: { handleError: record("handleError") },
    reqLogger: { logTargetRequest: record("logTargetRequest") },
    pxpipeSummary: null,
    cookieUnknownProvider: false,
    selectedCookieOutcome: false,
    finishProviderRequest: record("finishProviderRequest"),
    finishActiveDashboardSession: record("finishActiveDashboardSession"),
    finishTimeline: record("finishTimeline"),
    settleQuota: record("settleQuota", async () => {}),
    createErrorResult: (status, message, _r, errorBody) => ({ success: false, status, error: message, errorBody, response: new Response(message, { status }) }),
    quotaUnavailable: (reason) => ({ success: false, status: 503, error: `quota:${reason}` }),
    recordCookieUnknown: record("recordCookieUnknown", async () => {}),
    requestAbortError: (reason) => (reason instanceof Error ? reason : new DOMException("Request aborted", "AbortError")),
    cancelResponseBody: record("cancelResponseBody", async () => {}),
    getToolNameMap: () => state.toolNameMap,
    setToolNameMap: (value) => { state.toolNameMap = value; },
    getCookieAccepted: () => state.cookieAccepted,
    setCookieAccepted: (value) => { state.cookieAccepted = value; },
    setSelectedAccepted: (value) => { state.selectedAccepted = value; },
    bindRecordMinimaxUnknown: (fn) => { state.recordMinimaxUnknown = fn; },
    ...overrides,
  };
  return { ctx, calls, state, executor, runtime };
}

const names = (calls) => calls.map(([name]) => name);

beforeEach(() => {
  vi.clearAllMocks();
  mocks.acquireMany.mockResolvedValue(vi.fn());
  mocks.validateOutboundPayload.mockReturnValue({ ok: true, errors: [] });
  mocks.finalizeUpstreamFailure.mockImplementation(async (input) => ({ success: false, status: input.parsedError.statusCode, handedOff: true }));
  mocks.parseUpstreamError.mockImplementation(async (response) => ({ statusCode: response.status, message: "upstream says no", resetsAtMs: null, rateLimitEvidence: null }));
});

describe("dispatchProviderRequest — main path", () => {
  it("dispatches, binds state back through accessors and strips internal keys", async () => {
    const toolMap = new Map([["a", "b"]]);
    const { ctx, calls, state, executor } = buildContext({ cookieUnknownProvider: true, selectedCookieOutcome: true, onProviderAttempt: () => 5 });
    ctx.getToolNameMap = () => state.toolNameMap;
    state.toolNameMap = new Map([["x", "y"]]);
    executor.execute.mockResolvedValueOnce({
      response: okResponse(), url: "https://up/x", headers: { h: "1" },
      transformedBody: { sent: true, _toolNameMap: toolMap }, terminalProvenance: "upstream",
      responseFormat: "claude", claudeFast: true, attemptStartedAt: 42,
    });

    const out = await dispatchProviderRequest(ctx);

    expect(out.returned).toBe(false);
    expect(out.providerResponse.ok).toBe(true);
    expect(out.providerUrl).toBe("https://up/x");
    expect(out.providerHeaders).toEqual({ h: "1" });
    expect(out.finalBody).toEqual({ sent: true });
    expect(out.terminalProvenance).toBe("upstream");
    expect(out.providerResponseFormat).toBe("claude");
    expect(out.claudeFast).toBe(true);
    expect(out.claudeRequestScoped).toBe(false);
    expect(out.translatedBody).toBe(ctx.translatedBody);
    expect(out.translatedBody._internal).toBeUndefined();
    expect(out.getLatestProviderAttemptStartedAt()).toBe(42);
    expect([...state.toolNameMap]).toEqual([["x", "y"], ["a", "b"]]);
    expect(state.cookieAccepted).toBe(true);
    expect(state.selectedAccepted).toBe(true);
    expect(typeof state.recordMinimaxUnknown).toBe("function");
    expect(names(calls)).toEqual(["setReleaseConcurrencySlots", "logTargetRequest"]);
    expect(mocks.acquireMany).toHaveBeenCalledWith(
      [{ key: "__global__", limit: 0 }, { key: "openai", limit: 0 }], undefined, null,
      { body: ctx.body, stream: false, apiKeyId: "key-1" },
    );
    expect(executor.execute.mock.calls[0][0]).toMatchObject({ model: "m-up", body: ctx.translatedBody, apiKeyId: "key-1", providerSessionId: "sess" });
  });

  it("re-executes through the returned executeProvider with the current body", async () => {
    const { ctx, executor } = buildContext({ onProviderAttempt: () => 5 });
    const out = await dispatchProviderRequest(ctx);
    executor.execute.mockResolvedValueOnce({ response: okResponse("again"), attemptStartedAt: 99 });
    const retry = await out.executeProvider({ canChangeAccount: false });
    expect(await retry.response.text()).toBe("again");
    expect(executor.execute).toHaveBeenLastCalledWith(expect.objectContaining({ body: out.translatedBody, accountFailoverAvailable: false }));
    expect(out.getLatestProviderAttemptStartedAt()).toBe(99);
  });

  it("releases the slot right away when the request already finished", async () => {
    const release = vi.fn();
    mocks.acquireMany.mockResolvedValueOnce(release);
    const { ctx } = buildContext();
    ctx.pendingRequest.isProviderRequestFinished.mockReturnValue(true);
    await dispatchProviderRequest(ctx);
    expect(release).toHaveBeenCalledTimes(1);
  });

  it("records the unknown-outcome receipt through the bound recorder", async () => {
    const { ctx, state, runtime } = buildContext({ provider: "minimax-code" });
    await dispatchProviderRequest(ctx);
    await state.recordMinimaxUnknown();
    expect(runtime.saveRequestUsage).toHaveBeenCalledWith(expect.objectContaining({
      provider: "minimax-code", apiKey: "sk-x", usageEventId: "req-1", costSource: "minimax-unknown-outcome", status: "error",
    }));
  });
});

describe("dispatchProviderRequest — pre-dispatch exits", () => {
  it("returns 400 when the outbound validation gate fails", async () => {
    mocks.validateOutboundPayload.mockReturnValueOnce({ ok: false, errors: [{ path: "messages", message: "bad" }] });
    const { ctx, calls, executor } = buildContext();
    const out = await dispatchProviderRequest(ctx);
    expect(out.returned).toBe(true);
    expect(out.result.status).toBe(400);
    expect(out.result.error).toBe("Outbound validation failed for openai: messages: bad");
    expect(names(calls)).toEqual(["finishProviderRequest", "finishActiveDashboardSession", "appendRequestLog", "saveRequestDetail", "finishTimeline"]);
    expect(calls[2][1]).toEqual({ model: "m", provider: "openai", connectionId: "conn-1", status: "FAILED 400" });
    expect(executor.execute).not.toHaveBeenCalled();
    expect(mocks.acquireMany).not.toHaveBeenCalled();
  });

  it("returns 400 on an OpenRouter routing conflict", async () => {
    mocks.applyOpenRouterRouting.mockImplementationOnce(() => { throw new Error("conflict"); });
    const { ctx, calls } = buildContext({ provider: "openrouter" });
    const out = await dispatchProviderRequest(ctx);
    expect(out.result).toMatchObject({ status: 400, error: "conflict" });
    expect(names(calls)).toEqual(["finishActiveDashboardSession", "finishTimeline"]);
  });

  it("applies OpenRouter routing with the client provider/models fields", async () => {
    mocks.applyOpenRouterRouting.mockImplementationOnce((b) => ({ ...b, routed: true }));
    const { ctx } = buildContext({ provider: "openrouter", body: { provider: { order: ["x"] }, models: ["a"] } });
    const out = await dispatchProviderRequest(ctx);
    expect(mocks.applyOpenRouterRouting.mock.calls[0][0]).toMatchObject({ provider: { order: ["x"] }, models: ["a"] });
    expect(out.translatedBody.routed).toBe(true);
  });

  it("returns the admission error with localAdmissionRejected and settles quota", async () => {
    mocks.acquireMany.mockRejectedValueOnce(new PayloadAdmissionError("too_big", "payload too large", 413));
    const { ctx, calls } = buildContext();
    const out = await dispatchProviderRequest(ctx);
    expect(out.result).toMatchObject({ status: 413, localAdmissionRejected: true, errorBody: { error: { type: "admission_error", code: "too_big" } } });
    expect(names(calls)).toEqual(["finishProviderRequest", "finishActiveDashboardSession", "finishTimeline", "settleQuota"]);
    expect(calls[3]).toEqual(["settleQuota", false, "admission_rejected"]);
  });

  it("returns 503 on a concurrency gate timeout", async () => {
    mocks.acquireMany.mockRejectedValueOnce(new ConcurrencyGateTimeoutError("openai", 1, 10));
    const { ctx } = buildContext();
    const out = await dispatchProviderRequest(ctx);
    expect(out.result).toMatchObject({ status: 503, localAdmissionRejected: true });
  });

  it("returns 499 when the gate wait is aborted", async () => {
    mocks.acquireMany.mockRejectedValueOnce(new DOMException("x", "AbortError"));
    const { ctx, calls } = buildContext();
    const out = await dispatchProviderRequest(ctx);
    expect(out.result.status).toBe(499);
    expect(calls.at(-1)).toEqual(["finishTimeline", "aborted", "abort", "concurrency gate aborted"]);
  });

  it("rethrows an unexpected gate failure", async () => {
    mocks.acquireMany.mockRejectedValueOnce(new Error("boom"));
    const { ctx } = buildContext();
    await expect(dispatchProviderRequest(ctx)).rejects.toThrow("boom");
  });
});

describe("dispatchProviderRequest — execution failures", () => {
  it("returns quota-unavailable with the attempt stamp", async () => {
    const { ctx, executor } = buildContext({ onProviderAttempt: () => 7 });
    executor.execute.mockRejectedValueOnce(Object.assign(new Error("q"), { code: "QUOTA_DISPATCH_UNAVAILABLE", reason: "full" }));
    const out = await dispatchProviderRequest(ctx);
    expect(out.result).toEqual({ success: false, status: 503, error: "quota:full", attemptStartedAt: 7 });
  });

  it("returns a local schema 400 marked on the response", async () => {
    const { ctx, calls, executor } = buildContext();
    executor.execute.mockRejectedValueOnce(Object.assign(new Error("schema bad"), { localSchemaError: true, statusCode: 400 }));
    const out = await dispatchProviderRequest(ctx);
    expect(out.result).toMatchObject({ status: 400, localSchemaError: true });
    expect(out.result.response[Symbol.for("durindoor.localSchemaError")]).toBe(true);
    expect(calls.find(([n]) => n === "settleQuota")).toEqual(["settleQuota", false, "pre_dispatch"]);
  });

  it("classifies a transport failure as 502 with provenance", async () => {
    const { ctx, calls, executor } = buildContext();
    executor.execute.mockRejectedValueOnce(Object.assign(new Error("socket hang up"), { errorKind: "network" }));
    const out = await dispatchProviderRequest(ctx);
    expect(out.result).toMatchObject({ status: 502, transportFailure: "network", localProgrammingError: false, antigravityPreResponseTimeout: false });
    expect(calls.find(([n]) => n === "appendRequestLog")[1].status).toBe("FAILED 502");
    expect(ctx.log.errorLine).toHaveBeenCalled();
  });

  it("maps a codex connect timeout to 504", async () => {
    const { ctx, executor } = buildContext({ provider: "codex" });
    executor.execute.mockRejectedValueOnce(Object.assign(new Error("t"), { errorKind: "connect_timeout" }));
    const out = await dispatchProviderRequest(ctx);
    expect(out.result.status).toBe(504);
  });

  it("returns 499 for a client abort and signals the stream controller", async () => {
    const controller = new AbortController();
    controller.abort();
    const { ctx, calls, executor } = buildContext();
    executor.execute.mockImplementationOnce(async () => {
      ctx.providerSignal = controller.signal;
      throw new DOMException("aborted", "AbortError");
    });
    const out = await dispatchProviderRequest(ctx);
    expect(out.result.status).toBe(499);
    expect(names(calls)).toContain("handleError");
    expect(calls.find(([n]) => n === "appendRequestLog")[1].status).toBe("FAILED 499");
  });
});

describe("dispatchProviderRequest — upstream errors", () => {
  it("hands a non-OK response to the upstream-failure stage", async () => {
    const { ctx, executor } = buildContext();
    executor.execute.mockResolvedValueOnce({ response: errResponse(500) });
    const out = await dispatchProviderRequest(ctx);
    expect(out).toEqual({ returned: true, result: { success: false, status: 500, handedOff: true } });
    expect(mocks.finalizeUpstreamFailure.mock.calls[0][0]).toMatchObject({ provider: "openai", parsedError: { statusCode: 500 }, runtime: ctx.runtime });
  });

  it("returns 499 when parsing the error body aborts", async () => {
    const { ctx, calls, executor } = buildContext();
    executor.execute.mockResolvedValueOnce({ response: errResponse(500) });
    mocks.parseUpstreamError.mockRejectedValueOnce(new DOMException("a", "AbortError"));
    const out = await dispatchProviderRequest(ctx);
    expect(out.result.status).toBe(499);
    expect(calls.at(-1)).toEqual(["finishTimeline", "aborted", "abort", "error-body parse aborted"]);
  });

  it("refreshes credentials on 401 and retries once", async () => {
    const refreshCredentials = vi.fn(async () => ({ accessToken: "new" }));
    const { ctx, calls, executor } = buildContext({ refreshCredentials });
    executor.execute
      .mockResolvedValueOnce({ response: errResponse(401) })
      .mockResolvedValueOnce({ response: okResponse(), url: "https://up/retry", transformedBody: { retried: true } });
    const out = await dispatchProviderRequest(ctx);
    expect(out.returned).toBe(false);
    expect(out.providerUrl).toBe("https://up/retry");
    expect(out.finalBody).toEqual({ retried: true });
    expect(refreshCredentials).toHaveBeenCalledWith({ signal: null, force: true });
    expect(ctx.credentials.accessToken).toBe("new");
    expect(names(calls)).toContain("cancelResponseBody");
  });

  it("surfaces the 401 when the refresh yields nothing", async () => {
    const { ctx, executor } = buildContext({ refreshCredentials: vi.fn(async () => null) });
    executor.execute.mockResolvedValueOnce({ response: errResponse(401) });
    const out = await dispatchProviderRequest(ctx);
    expect(out.result.handedOff).toBe(true);
    expect(executor.execute).toHaveBeenCalledTimes(1);
    expect(ctx.log.warn).toHaveBeenCalledWith("TOKEN", "OPENAI | refresh failed");
  });

  it("skips the refresh when the executor declines it", async () => {
    const refreshCredentials = vi.fn();
    const { ctx, executor } = buildContext({ refreshCredentials });
    executor.shouldRefreshAfterAuthFailure = () => false;
    executor.execute.mockResolvedValueOnce({ response: errResponse(403) });
    const out = await dispatchProviderRequest(ctx);
    expect(out.result.handedOff).toBe(true);
    expect(refreshCredentials).not.toHaveBeenCalled();
  });

  it("returns quota-unavailable when the refreshed retry cannot dispatch", async () => {
    const { ctx, executor } = buildContext({ refreshCredentials: vi.fn(async () => ({ accessToken: "n" })) });
    executor.execute
      .mockResolvedValueOnce({ response: errResponse(401) })
      .mockRejectedValueOnce(Object.assign(new Error("q"), { code: "QUOTA_DISPATCH_UNAVAILABLE", reason: "r" }));
    const out = await dispatchProviderRequest(ctx);
    expect(out.result.error).toBe("quota:r");
  });

  it("returns 499 when the refresh aborts", async () => {
    const { ctx, calls, executor } = buildContext({ refreshCredentials: vi.fn(async () => { throw new DOMException("a", "AbortError"); }) });
    executor.execute.mockResolvedValueOnce({ response: errResponse(401) });
    const out = await dispatchProviderRequest(ctx);
    expect(out.result.status).toBe(499);
    expect(calls.at(-1)).toEqual(["finishTimeline", "aborted", "abort", "token refresh aborted"]);
  });

  it("recovers an Anthropic thinking-signature 400 by stripping thinking", async () => {
    const translatedBody = {
      messages: [
        { role: "assistant", content: [{ type: "thinking", thinking: "t", signature: "s" }, { type: "text", text: "a" }] },
        { role: "user", content: "next" },
      ],
      thinking: { type: "enabled", budget_tokens: 1024 },
    };
    const { ctx, executor } = buildContext({ provider: "claude", translatedBody });
    executor.execute
      .mockResolvedValueOnce({ response: errResponse(400) })
      .mockResolvedValueOnce({ response: okResponse() });
    mocks.parseUpstreamError.mockResolvedValueOnce({ statusCode: 400, message: "messages.0.content.0: Invalid `signature` in `thinking` block", resetsAtMs: null });
    const out = await dispatchProviderRequest(ctx);
    expect(out.returned).toBe(false);
    expect(out.providerResponse.ok).toBe(true);
    expect(out.translatedBody).not.toBe(translatedBody);
    expect(executor.execute).toHaveBeenCalledTimes(2);
    expect(executor.execute.mock.calls[1][0].body).toBe(out.translatedBody);
  });
});
