import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getUsageForProvider: vi.fn(),
  learnRequestCapFromBody: vi.fn(),
}));

vi.mock("../../open-sse/services/usage.js", () => ({ getUsageForProvider: mocks.getUsageForProvider }));
vi.mock("../../open-sse/services/learnedRequestCap.js", () => ({ learnRequestCapFromBody: mocks.learnRequestCapFromBody }));

const { admitPendingRequest } = await import("../../open-sse/handlers/chatCore/pendingRequestTracking.js");
const { finalizeUpstreamFailure } = await import("../../open-sse/handlers/chatCore/upstreamFailure.js");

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
