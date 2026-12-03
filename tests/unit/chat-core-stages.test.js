import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getUsageForProvider: vi.fn(),
  learnRequestCapFromBody: vi.fn(),
}));

const routingMocks = vi.hoisted(() => ({
  handleForcedSSEToJson: vi.fn(),
  handleNonStreamingResponse: vi.fn(),
  handleStreamingResponse: vi.fn(),
  buildOnStreamComplete: vi.fn(),
}));

vi.mock("../../open-sse/services/usage.js", () => ({ getUsageForProvider: mocks.getUsageForProvider }));
vi.mock("../../open-sse/services/learnedRequestCap.js", () => ({ learnRequestCapFromBody: mocks.learnRequestCapFromBody }));
vi.mock("../../open-sse/handlers/chatCore/sseToJsonHandler.js", () => ({ handleForcedSSEToJson: routingMocks.handleForcedSSEToJson }));
vi.mock("../../open-sse/handlers/chatCore/nonStreamingHandler.js", () => ({ handleNonStreamingResponse: routingMocks.handleNonStreamingResponse }));
vi.mock("../../open-sse/handlers/chatCore/streamingHandler.js", () => ({
  handleStreamingResponse: routingMocks.handleStreamingResponse,
  buildOnStreamComplete: routingMocks.buildOnStreamComplete,
}));

const { admitPendingRequest } = await import("../../open-sse/handlers/chatCore/pendingRequestTracking.js");
const { finalizeUpstreamFailure } = await import("../../open-sse/handlers/chatCore/upstreamFailure.js");
const { routeProviderResponse } = await import("../../open-sse/handlers/chatCore/responseRouting.js");
const { FORMATS } = await import("../../open-sse/translator/formats.js");

function fakeRuntime(calls) {
  const record = (name, impl) => vi.fn((...args) => {
    calls.push([name, ...args]);
    return impl?.(...args);
  });
  return {
    trackPendingRequest: record("trackPendingRequest", (_m, _p, _c, started) => (started ? "req-1" : true)),
    finishActiveSession: record("finishActiveSession"),
    appendRequestLog: record("appendRequestLog", async () => {}),
    saveRequestDetail: record("saveRequestDetail", async () => {}),
    saveRequestUsage: record("saveRequestUsage", async () => true),
    updateProviderConnection: record("updateProviderConnection", async () => ({})),
    getSettings: record("getSettings", async () => ({})),
    resolveConnectionTimeoutMs: record("resolveConnectionTimeoutMs"),
    formatRequestLine: record("formatRequestLine", () => ""),
  };
}

describe("admitPendingRequest", () => {
  const base = {
    cleanModel: "gpt-x",
    provider: "openai",
    connectionId: "conn-1",
    requestedUsageEventId: "usage-1",
    sessionSeed: "sess-1",
    apiKeyName: "key-a",
  };

  it("tracks the request as pending, then logs PENDING", () => {
    const calls = [];
    const runtime = fakeRuntime(calls);
    const tracker = admitPendingRequest({
      ...base,
      runtime,
      clientRawRequest: { headers: { "x-real-ip": "10.0.0.1" } },
    });
    expect(tracker.activeSessionRequestId).toBe("req-1");
    expect(calls).toEqual([
      ["trackPendingRequest", "gpt-x", "openai", "conn-1", true, false,
        { requestId: "usage-1", clientId: "10.0.0.1", sessionId: "sess-1" }, "key-a"],
      ["appendRequestLog", { model: "gpt-x", provider: "openai", connectionId: "conn-1", status: "PENDING" }],
    ]);
    expect(tracker.isProviderRequestFinished()).toBe(false);
  });

  it("falls back to the requested usage id and an unknown client, and swallows a log rejection", async () => {
    const calls = [];
    const runtime = fakeRuntime(calls);
    runtime.trackPendingRequest.mockReturnValueOnce(false);
    runtime.appendRequestLog.mockImplementationOnce(() => Promise.reject(new Error("db down")));
    const tracker = admitPendingRequest({ ...base, runtime, clientRawRequest: null });
    expect(tracker.activeSessionRequestId).toBe("usage-1");
    expect(runtime.trackPendingRequest.mock.calls[0][5]).toEqual({ requestId: "usage-1", clientId: "unknown", sessionId: "sess-1" });
    await Promise.resolve();
  });

  it("finishes the provider request and the dashboard session once each", () => {
    const calls = [];
    const runtime = fakeRuntime(calls);
    const tracker = admitPendingRequest({ ...base, runtime, clientRawRequest: {} });
    const release = vi.fn(() => calls.push(["release"]));
    tracker.setReleaseConcurrencySlots(release);
    calls.length = 0;

    tracker.finishProviderRequest();
    tracker.finishProviderRequest();
    tracker.finishActiveDashboardSession("error");
    tracker.finishActiveDashboardSession("done");

    expect(tracker.isProviderRequestFinished()).toBe(true);
    expect(release).toHaveBeenCalledTimes(1);
    expect(calls).toEqual([
      ["trackPendingRequest", "gpt-x", "openai", "conn-1", false, false, { requestId: "req-1" }, "key-a"],
      ["release"],
      ["finishActiveSession", { requestId: "req-1", status: "error" }],
    ]);
  });

  it("finishes safely before any concurrency slot was acquired", () => {
    const calls = [];
    const runtime = fakeRuntime(calls);
    const tracker = admitPendingRequest({ ...base, runtime, clientRawRequest: {} });
    expect(() => tracker.finishProviderRequest()).not.toThrow();
    expect(runtime.trackPendingRequest).toHaveBeenCalledTimes(2);
  });
});

describe("finalizeUpstreamFailure", () => {
  beforeEach(() => {
    mocks.getUsageForProvider.mockReset();
    mocks.learnRequestCapFromBody.mockReset();
  });

  function input(calls, overrides = {}) {
    const runtime = fakeRuntime(calls);
    const step = (name) => vi.fn((...args) => { calls.push([name, ...args]); });
    return {
      runtime,
      log: { warn: vi.fn(), errorLine: vi.fn() },
      reqTag: "#1",
      provider: "openai",
      connectionId: "conn-1",
      cleanModel: "gpt-x",
      requestedModel: "openai/gpt-x",
      credentials: { apiKey: "k" },
      proxyOptions: {},
      parsedError: { statusCode: 500, message: "boom", errorBody: null },
      providerResponse: new Response("x", { status: 500, headers: { "x-up": "1" } }),
      providerUrl: "https://api.example.test/v1/chat",
      claudeRequestScoped: false,
      comboNoLog: false,
      requestStartTime: Date.now() - 5,
      body: { model: "gpt-x", messages: [] },
      stream: false,
      finalBody: { sent: true },
      translatedBody: { translated: true },
      pxpipeSummary: null,
      latestProviderAttemptStartedAt: 42,
      finishProviderRequest: step("finishProviderRequest"),
      finishActiveDashboardSession: step("finishActiveDashboardSession"),
      settleQuota: vi.fn(async (...args) => { calls.push(["settleQuota", ...args]); }),
      finishTimeline: step("finishTimeline"),
      createErrorResult: vi.fn((status, message) => ({ status, message })),
      ...overrides,
    };
  }

  it("releases, settles, logs, saves the detail and returns the error result in order", async () => {
    const calls = [];
    const args = input(calls);
    const result = await finalizeUpstreamFailure(args);

    expect(calls.map(([name]) => name)).toEqual([
      "finishProviderRequest",
      "finishActiveDashboardSession",
      "settleQuota",
      "appendRequestLog",
      "saveRequestDetail",
      "finishTimeline",
    ]);
    expect(calls[1][1]).toBe("error");
    expect(calls.slice(2, 3)).toEqual([["settleQuota", false, "upstream_error"]]);
    expect(calls[3][1]).toEqual({ model: "gpt-x", provider: "openai", connectionId: "conn-1", status: "FAILED 500" });
    expect(calls[4][1]).toMatchObject({
      provider: "openai",
      model: "gpt-x",
      connectionId: "conn-1",
      providerRequest: { sent: true },
      response: { error: "boom", status: 500, thinking: null },
      status: "error",
    });
    expect(calls[5].slice(1, 3)).toEqual(["error", "error"]);
    expect(args.runtime.updateProviderConnection).not.toHaveBeenCalled();
    expect(args.log.errorLine).toHaveBeenCalledTimes(1);
    expect(args.log.errorLine.mock.calls[0][2]).toContain("ERROR 500 · openai/gpt-x");
    expect(args.createErrorResult.mock.calls[0][0]).toBe(500);
    expect(result).toMatchObject({ status: 500, claudeRequestScoped: false, attemptStartedAt: 42 });
    expect(result.headers.get("x-up")).toBe("1");
  });

  it("stores the GitHub rate limit under a provider guard, then learns the 429 cap", async () => {
    const calls = [];
    const args = input(calls, {
      provider: "github",
      parsedError: { statusCode: 429, message: "slow down", errorBody: "cap 10 rpm" },
      providerResponse: new Response("x", { status: 429, headers: { "x-ratelimit-remaining": "0" } }),
    });
    const result = await finalizeUpstreamFailure(args);

    expect(calls.map(([name]) => name)).toEqual([
      "finishProviderRequest",
      "finishActiveDashboardSession",
      "settleQuota",
      "updateProviderConnection",
      "appendRequestLog",
      "saveRequestDetail",
      "finishTimeline",
    ]);
    const [, id, patch, options] = calls[3];
    expect(id).toBe("conn-1");
    expect(patch).toHaveProperty("providerSpecificData.lastRateLimit");
    expect(options.shouldCommitConnection({ provider: "github" })).toBe(true);
    expect(options.shouldCommitConnection({ provider: "openai" })).toBe(false);
    expect(mocks.learnRequestCapFromBody).toHaveBeenCalledWith("conn-1", "cap 10 rpm");
    expect(result.status).toBe(429);
  });

  it("warns and continues when the GitHub rate-limit write fails", async () => {
    const calls = [];
    const args = input(calls, {
      provider: "github",
      parsedError: { statusCode: 429, message: "slow down", errorBody: null },
      providerResponse: new Response("x", { status: 429 }),
    });
    args.runtime.updateProviderConnection.mockImplementationOnce(async () => { throw new Error("cas"); });
    const result = await finalizeUpstreamFailure(args);
    expect(args.log.warn).toHaveBeenCalledWith("RATE_LIMIT", "Could not save GitHub rate limit");
    expect(args.runtime.appendRequestLog).toHaveBeenCalledTimes(1);
    expect(result.status).toBe(429);
  });

  it("derives the Kimi reset deadline from the usage snapshot of the serving provider", async () => {
    const calls = [];
    const resetAt = new Date(Date.now() + 60_000).toISOString();
    mocks.getUsageForProvider.mockResolvedValueOnce({
      quotas: { "5-hour": { used: 100, total: 100, remaining: 0, resetAt }, weekly: { used: 1, total: 100, remaining: 99 } },
    });
    const args = input(calls, {
      provider: "kimi-coding",
      cleanModel: "k3",
      parsedError: { statusCode: 403, message: "5-hour usage limit reached", errorBody: null },
      providerResponse: new Response("x", { status: 403 }),
    });
    await finalizeUpstreamFailure(args);
    expect(mocks.getUsageForProvider).toHaveBeenCalledWith({ apiKey: "k", provider: "kimi-coding" }, args.proxyOptions);
    expect(args.createErrorResult.mock.calls[0][0]).toBe(403);
  });

  it("swallows a failed usage lookup and a rejected request-log write", async () => {
    const calls = [];
    mocks.getUsageForProvider.mockRejectedValueOnce(new Error("usage down"));
    const args = input(calls, {
      provider: "kimi-coding",
      cleanModel: "k3",
      parsedError: { statusCode: 403, message: "billing cycle exhausted", errorBody: null },
      providerResponse: new Response("x", { status: 403 }),
    });
    args.runtime.appendRequestLog.mockImplementationOnce(() => Promise.reject(new Error("db")));
    args.runtime.saveRequestDetail.mockImplementationOnce(() => Promise.reject(new Error("db")));
    const result = await finalizeUpstreamFailure(args);
    expect(args.createErrorResult.mock.calls[0][2]).toBeUndefined();
    expect(result.status).toBe(403);
  });
});

describe("routeProviderResponse", () => {
  beforeEach(() => {
    for (const fn of Object.values(routingMocks)) fn.mockReset();
  });

  // The cookie wrapper decides one microtask after onStreamComplete runs.
  const flushMicrotasks = () => new Promise((resolve) => { setTimeout(resolve, 0); });

  function streamCallbacks() {
    return {
      onStreamComplete: vi.fn(),
      onStreamAbandoned: vi.fn(),
      onCoherentTerminal: vi.fn(),
      streamDetailId: "detail-1",
    };
  }

  function input(calls, overrides = {}) {
    const runtime = fakeRuntime(calls);
    const flags = { cookieAccepted: false, selectedAccepted: false, cookieCompleted: false };
    return {
      runtime,
      sharedCtx: { provider: "openai", model: "gpt-x", body: { model: "gpt-x" }, stream: true, log: { warn: vi.fn() }, runtime },
      providerResponse: new Response("data: {}\n\n", { status: 200, headers: { "content-type": "text/event-stream" } }),
      providerResponseFormat: FORMATS.OPENAI_RESPONSES,
      sourceFormat: FORMATS.OPENAI,
      clientRawRequest: { endpoint: "/v1/chat/completions" },
      isCompactRequest: false,
      clientRequestedStreaming: false,
      clientRequestedNonStreaming: false,
      providerRequiresStreaming: false,
      streamWasOmitted: false,
      stream: true,
      userAgent: "ua/1",
      reqLogger: { id: "req-log" },
      toolNameMap: new Map([["read_file", "Read"]]),
      claudeCloaked: false,
      streamController: { signal: "controller-signal" },
      credentials: { apiKey: "k" },
      providerSignal: "provider-signal",
      provider: "openai",
      log: { warn: vi.fn() },
      claudeFast: false,
      trackDone: vi.fn(() => { calls.push(["trackDone"]); }),
      appendLog: vi.fn((extra) => { calls.push(["appendLog", extra]); return Promise.resolve(); }),
      finalizeBufferedResult: vi.fn(async (result) => ({ buffered: result })),
      finalizeResponse: vi.fn(async (result) => ({ finalized: result })),
      failPostResponseHandling: vi.fn(async (error) => ({
        status: error?.name === "AbortError" ? 499 : 502,
        response: {},
        error,
      })),
      recordCookieUnknown: vi.fn(() => { calls.push(["recordCookieUnknown"]); return Promise.resolve(); }),
      settleQuota: vi.fn(async (...args) => { calls.push(["settleQuota", ...args]); }),
      getCookieAccepted: () => flags.cookieAccepted,
      getSelectedAccepted: () => flags.selectedAccepted,
      getCookieCompleted: () => flags.cookieCompleted,
      setAbandonStreamingDetail: vi.fn((abandon) => { calls.push(["setAbandonStreamingDetail", abandon]); }),
      flags,
      ...overrides,
    };
  }

  it("converts a forced SSE response to JSON and finalizes it in order", async () => {
    const calls = [];
    const args = input(calls, { providerRequiresStreaming: true, clientRequestedStreaming: false, stream: true });
    const converted = { success: true, response: new Response("{}") };
    routingMocks.handleForcedSSEToJson.mockResolvedValueOnce(converted);

    const result = await routeProviderResponse(args);

    expect(routingMocks.handleForcedSSEToJson).toHaveBeenCalledTimes(1);
    const ctx = routingMocks.handleForcedSSEToJson.mock.calls[0][0];
    expect(ctx.runtime).toBe(args.runtime);
    expect(ctx.provider).toBe("openai");
    expect(ctx.model).toBe("gpt-x");
    expect(ctx.providerResponse).toBe(args.providerResponse);
    expect(ctx.sourceFormat).toBe(FORMATS.OPENAI);
    expect(ctx.targetFormat).toBe(FORMATS.OPENAI_RESPONSES);
    expect(ctx.toolNameMap).toBe(args.toolNameMap);
    expect(ctx.trackDone).toBe(args.trackDone);
    expect(ctx.appendLog).toBe(args.appendLog);
    expect(ctx.signal).toBe("provider-signal");
    expect(ctx.credentials).toBe(args.credentials);
    expect(args.finalizeBufferedResult).toHaveBeenCalledWith(converted);
    expect(result).toEqual({ finalized: { buffered: converted } });
    expect(routingMocks.handleNonStreamingResponse).not.toHaveBeenCalled();
    expect(routingMocks.handleStreamingResponse).not.toHaveBeenCalled();
    expect(routingMocks.buildOnStreamComplete).not.toHaveBeenCalled();
  });

  it("downgrades to the non-streaming handler when a stream-only provider answered a JSON client with JSON", async () => {
    const calls = [];
    const args = input(calls, {
      providerRequiresStreaming: true,
      clientRequestedStreaming: false,
      streamWasOmitted: true,
      stream: true,
      clientRawRequest: { endpoint: "/v1/chat/completions?beta=1" },
      providerResponse: new Response("{}", { status: 200, headers: { "content-type": "Application/JSON; charset=utf-8" } }),
    });
    routingMocks.handleForcedSSEToJson.mockResolvedValueOnce(null);
    const buffered = { success: true, response: new Response("{}") };
    routingMocks.handleNonStreamingResponse.mockResolvedValueOnce(buffered);

    const result = await routeProviderResponse(args);

    expect(routingMocks.handleNonStreamingResponse).toHaveBeenCalledTimes(1);
    const ctx = routingMocks.handleNonStreamingResponse.mock.calls[0][0];
    expect(ctx.stream).toBe(false);
    expect(ctx.streamToClient).toBe(false);
    expect(ctx.runtime).toBe(args.runtime);
    expect(ctx.reqLogger).toBe(args.reqLogger);
    expect(ctx.claudeCloaked).toBe(false);
    expect(ctx.trackDone).toBe(args.trackDone);
    expect(ctx.appendLog).toBe(args.appendLog);
    expect(result).toEqual({ finalized: { buffered: buffered } });
    expect(routingMocks.handleStreamingResponse).not.toHaveBeenCalled();
    // The downgrade belongs to the stage; the caller's flag is untouched.
    expect(args.stream).toBe(true);
  });

  it("keeps the streaming path when the empty conversion is not a JSON chat completion", async () => {
    const calls = [];
    const args = input(calls, {
      providerRequiresStreaming: true,
      clientRequestedStreaming: false,
      streamWasOmitted: true,
      stream: true,
      sourceFormat: FORMATS.CLAUDE,
      clientRawRequest: { endpoint: "/v1/messages" },
    });
    routingMocks.handleForcedSSEToJson.mockResolvedValueOnce(null);
    routingMocks.buildOnStreamComplete.mockReturnValueOnce(streamCallbacks());
    routingMocks.handleStreamingResponse.mockResolvedValueOnce({ success: true, response: new Response("") });

    await routeProviderResponse(args);

    expect(routingMocks.handleNonStreamingResponse).not.toHaveBeenCalled();
    expect(routingMocks.handleStreamingResponse).toHaveBeenCalledTimes(1);
  });

  it("routes a true non-streaming response and synthesizes SSE for a streaming client", async () => {
    const calls = [];
    const args = input(calls, { stream: false, clientRequestedStreaming: true });
    const buffered = { success: true, response: new Response("{}") };
    routingMocks.handleNonStreamingResponse.mockResolvedValueOnce(buffered);

    const result = await routeProviderResponse(args);

    expect(routingMocks.handleForcedSSEToJson).not.toHaveBeenCalled();
    expect(routingMocks.handleNonStreamingResponse).toHaveBeenCalledTimes(1);
    const ctx = routingMocks.handleNonStreamingResponse.mock.calls[0][0];
    expect(ctx.stream).toBe(false);
    expect(ctx.streamToClient).toBe(true);
    expect(ctx.sourceFormat).toBe(FORMATS.OPENAI);
    expect(ctx.targetFormat).toBe(FORMATS.OPENAI_RESPONSES);
    expect(ctx.signal).toBe("provider-signal");
    expect(ctx.credentials).toBe(args.credentials);
    expect(result).toEqual({ finalized: { buffered: buffered } });
    expect(args.finalizeResponse).toHaveBeenCalledTimes(1);
  });

  it("routes a streaming response, registers the abandon hook and returns the finalized result", async () => {
    const calls = [];
    const args = input(calls, { stream: true, clientRequestedStreaming: true });
    const callbacks = streamCallbacks();
    routingMocks.buildOnStreamComplete.mockReturnValueOnce(callbacks);
    const streamed = { success: true, response: new Response("") };
    routingMocks.handleStreamingResponse.mockResolvedValueOnce(streamed);

    const result = await routeProviderResponse(args);

    expect(routingMocks.buildOnStreamComplete).toHaveBeenCalledTimes(1);
    const buildCtx = routingMocks.buildOnStreamComplete.mock.calls[0][0];
    expect(buildCtx.runtime).toBe(args.runtime);
    expect(buildCtx.credentials).toBe(args.credentials);
    expect(buildCtx.model).toBe("gpt-x");

    expect(routingMocks.handleStreamingResponse).toHaveBeenCalledTimes(1);
    const ctx = routingMocks.handleStreamingResponse.mock.calls[0][0];
    expect(ctx.runtime).toBe(args.runtime);
    expect(ctx.providerResponse).toBe(args.providerResponse);
    expect(ctx.sourceFormat).toBe(FORMATS.OPENAI);
    expect(ctx.targetFormat).toBe(FORMATS.OPENAI_RESPONSES);
    expect(ctx.userAgent).toBe("ua/1");
    expect(ctx.reqLogger).toBe(args.reqLogger);
    expect(ctx.toolNameMap).toBe(args.toolNameMap);
    expect(ctx.claudeCloaked).toBe(false);
    expect(ctx.streamController).toBe(args.streamController);
    expect(ctx.onCoherentTerminal).toBe(callbacks.onCoherentTerminal);
    expect(ctx.streamDetailId).toBe("detail-1");
    expect(ctx.signal).toBe("provider-signal");
    expect(ctx.credentials).toBe(args.credentials);
    // The abandon hook the caller reads back is the one the handler receives.
    expect(args.setAbandonStreamingDetail).toHaveBeenCalledTimes(1);
    expect(args.setAbandonStreamingDetail.mock.calls[0][0]).toBe(ctx.onStreamAbandoned);

    expect(result).toEqual({ finalized: streamed });
    expect(result.finalized).toBe(streamed);
    expect(args.settleQuota).not.toHaveBeenCalled();
    expect(args.recordCookieUnknown).not.toHaveBeenCalled();
  });

  it("keeps the abort status when the streaming handler throws", async () => {
    const calls = [];
    const args = input(calls, { stream: true, clientRequestedStreaming: true });
    routingMocks.buildOnStreamComplete.mockReturnValueOnce(streamCallbacks());
    const abortError = Object.assign(new Error("Request aborted"), { name: "AbortError" });
    routingMocks.handleStreamingResponse.mockRejectedValueOnce(abortError);

    const result = await routeProviderResponse(args);

    expect(args.failPostResponseHandling).toHaveBeenCalledTimes(1);
    expect(args.failPostResponseHandling.mock.calls[0][0]).toBe(abortError);
    expect(result.status).toBe(499);
    expect(result.error).toBe(abortError);
    expect(args.finalizeResponse).not.toHaveBeenCalled();
    expect(args.settleQuota).not.toHaveBeenCalled();
    // The disconnect/error callbacks must still own the placeholder row.
    expect(args.setAbandonStreamingDetail).toHaveBeenCalledTimes(1);
  });

  it("keeps the bad-gateway status when the non-streaming handler throws", async () => {
    const calls = [];
    const args = input(calls, { stream: false });
    const failure = new Error("provider response handling failed");
    routingMocks.handleNonStreamingResponse.mockRejectedValueOnce(failure);

    const result = await routeProviderResponse(args);

    expect(args.failPostResponseHandling.mock.calls[0][0]).toBe(failure);
    expect(result.status).toBe(502);
    expect(args.finalizeBufferedResult).not.toHaveBeenCalled();
    expect(args.finalizeResponse).not.toHaveBeenCalled();
  });

  it("reads the cookie flags live and settles a failed accepted stream", async () => {
    const calls = [];
    const args = input(calls, { stream: true, clientRequestedStreaming: true });
    args.flags.cookieAccepted = true;
    const callbacks = streamCallbacks();
    routingMocks.buildOnStreamComplete.mockReturnValueOnce(callbacks);
    const streamed = { success: false, response: {} };
    routingMocks.handleStreamingResponse.mockImplementationOnce(async (ctx) => {
      // The flush calls onStreamComplete first and only then fires the
      // coherent-terminal success that completes the cookie.
      ctx.onStreamComplete({ usage: { total_tokens: 7 } });
      args.flags.cookieCompleted = true;
      return streamed;
    });

    const result = await routeProviderResponse(args);

    expect(streamed.upstreamPartialOutput).toBe(true);
    expect(streamed.response.upstreamPartialOutput).toBe(true);
    expect(args.recordCookieUnknown).toHaveBeenCalledTimes(1);
    expect(args.settleQuota).toHaveBeenCalledWith(false, "stream_error");
    expect(result).toEqual({ finalized: streamed });

    await flushMicrotasks();
    // cookieCompleted was still false when onStreamComplete ran; the deferred
    // decision must see the later value and keep the ordinary usage row.
    expect(callbacks.onStreamComplete).toHaveBeenCalledWith({ usage: { total_tokens: 7 } });
    expect(callbacks.onStreamAbandoned).not.toHaveBeenCalled();
  });

  it("records one unknown receipt and drops the usage estimate when an accepted cookie stream is abandoned", async () => {
    const calls = [];
    const args = input(calls, { stream: true, clientRequestedStreaming: true });
    args.flags.cookieAccepted = true;
    const callbacks = streamCallbacks();
    routingMocks.buildOnStreamComplete.mockReturnValueOnce(callbacks);
    routingMocks.handleStreamingResponse.mockResolvedValueOnce({ success: true, response: new Response("") });

    await routeProviderResponse(args);
    const ctx = routingMocks.handleStreamingResponse.mock.calls[0][0];
    ctx.onStreamAbandoned("client_disconnected", { usage: { total_tokens: 7 }, text: "partial" });

    expect(args.recordCookieUnknown).toHaveBeenCalledTimes(1);
    expect(callbacks.onStreamAbandoned).toHaveBeenCalledWith("client_disconnected", { text: "partial", usage: null });
  });

  it("passes an abandoned snapshot through untouched when no cookie receipt is open", async () => {
    const calls = [];
    const args = input(calls, { stream: true, clientRequestedStreaming: true });
    const callbacks = streamCallbacks();
    routingMocks.buildOnStreamComplete.mockReturnValueOnce(callbacks);
    routingMocks.handleStreamingResponse.mockResolvedValueOnce({ success: true, response: new Response("") });

    await routeProviderResponse(args);
    const ctx = routingMocks.handleStreamingResponse.mock.calls[0][0];
    const snapshot = { usage: { total_tokens: 7 }, text: "partial" };
    ctx.onStreamAbandoned("client_disconnected", snapshot);

    expect(args.recordCookieUnknown).not.toHaveBeenCalled();
    expect(callbacks.onStreamAbandoned).toHaveBeenCalledWith("client_disconnected", snapshot);
  });

  it("treats an in-band upstream error on a selected provider as the single unknown receipt", async () => {
    const calls = [];
    const args = input(calls, { stream: true, clientRequestedStreaming: true });
    args.flags.selectedAccepted = true;
    const callbacks = streamCallbacks();
    routingMocks.buildOnStreamComplete.mockReturnValueOnce(callbacks);
    routingMocks.handleStreamingResponse.mockResolvedValueOnce({ success: true, response: new Response("") });

    await routeProviderResponse(args);
    const ctx = routingMocks.handleStreamingResponse.mock.calls[0][0];
    ctx.onStreamComplete({ upstreamError: { message: "in-band" } });

    expect(args.recordCookieUnknown).toHaveBeenCalledTimes(1);
    expect(callbacks.onStreamAbandoned).toHaveBeenCalledWith("unknown_outcome");
    expect(callbacks.onStreamComplete).not.toHaveBeenCalled();
  });

  it("marks a claude fast-path stream failure as request scoped", async () => {
    const calls = [];
    const args = input(calls, { stream: true, clientRequestedStreaming: true, claudeFast: true });
    routingMocks.buildOnStreamComplete.mockReturnValueOnce(streamCallbacks());
    const streamed = { success: false, response: {} };
    routingMocks.handleStreamingResponse.mockResolvedValueOnce(streamed);

    const result = await routeProviderResponse(args);

    expect(args.finalizeResponse.mock.calls[0][0]).toEqual({
      success: false,
      response: {},
      claudeFast: true,
      claudeRequestScoped: true,
    });
    expect(result.finalized.claudeFast).toBe(true);
    expect(args.settleQuota).toHaveBeenCalledWith(false, "stream_error");
  });
});
