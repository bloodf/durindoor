import { beforeEach, describe, expect, it, vi } from "vitest";
import "../translator/registerAll.js";
import { acquireSlot, getGateStats, releaseSlot, _resetGates } from "../../open-sse/services/concurrencyGate.js";
import { getPayloadAdmissionStats, resetPayloadAdmission } from "../../open-sse/services/payloadAdmission.js";
import { DefaultExecutor } from "../../open-sse/executors/default.js";

const mocks = vi.hoisted(() => ({
  execute: vi.fn(),
  headroom: vi.fn(async () => null),
  pxpipe: vi.fn(async () => null),
  trackPending: vi.fn(),
  finishSession: vi.fn(),
  appendLog: vi.fn(async () => {}),
  refreshCredentials: vi.fn(),
  refreshWithRetry: vi.fn(),
  handleStreamingResponse: vi.fn(),
  detectClientTool: vi.fn(),
  isNativePassthrough: vi.fn(),
}));

vi.mock("../../open-sse/executors/index.js", () => ({
  getExecutor: () => ({
    noAuth: false,
    execute: mocks.execute,
    refreshCredentials: mocks.refreshCredentials,
  }),
}));

vi.mock("../../open-sse/utils/requestLogger.js", () => ({
  createRequestLogger: async () => ({
    logClientRawRequest: vi.fn(),
    logRawRequest: vi.fn(),
    logTargetRequest: vi.fn(),
    logProviderResponse: vi.fn(),
    logConvertedResponse: vi.fn(),
    logError: vi.fn(),
  }),
}));

vi.mock("../../open-sse/utils/clientDetector.js", () => ({
  detectClientTool: mocks.detectClientTool,
  isNativePassthrough: mocks.isNativePassthrough,
  isCodexOriginatedHeaders: vi.fn(() => false),
}));

vi.mock("../../open-sse/utils/bypassHandler.js", () => ({
  handleBypassRequest: vi.fn(() => null),
}));

vi.mock("../../open-sse/utils/stream.js", () => ({
  COLORS: { red: "", reset: "" },
}));

vi.mock("../../open-sse/utils/streamHandler.js", () => ({
  createStreamController: () => ({
    signal: undefined,
    startTime: Date.now(),
    isConnected: () => true,
    handleComplete: vi.fn(),
    handleError: vi.fn(),
    handleDisconnect: vi.fn(),
    abort: vi.fn(),
  }),
}));

// The core refresh module is mocked partially: the app adapter
// (src/sse/services/tokenRefresh.js) binds its public exports — including
// TOKEN_EXPIRY_BUFFER_MS and the refreshRuntime callback contract — at import
// time, so a bare factory mock left those bindings undefined and the suite
// failed during collection before any assertion ran. Keep the real export
// shape and override only the retry wrapper, which stays a test double so no
// real network refresh runs.
vi.mock("../../open-sse/services/tokenRefresh.js", async (importOriginal) => ({
  ...(await importOriginal()),
  refreshWithRetry: mocks.refreshWithRetry,
}));

vi.mock("../../open-sse/handlers/chatCore/streamingHandler.js", () => ({
  buildOnStreamComplete: vi.fn(() => ({
    onStreamComplete: vi.fn(),
    streamDetailId: "thinking-suffix-detail",
  })),
  handleStreamingResponse: mocks.handleStreamingResponse,
}));

vi.mock("../../open-sse/rtk/headroom.js", () => ({
  compressWithHeadroom: mocks.headroom,
  formatHeadroomLog: vi.fn(() => ""),
  formatHeadroomSizeLog: vi.fn(() => ""),
  isHeadroomPhantomSavings: vi.fn(() => false),
  classifyHeadroomDiagnostic: (reason) => reason,
}));

vi.mock("../../open-sse/rtk/pxpipe.js", () => ({
  compressWithPxpipe: mocks.pxpipe,
  normalizePxpipeResult: vi.fn((result, diagnostics) => result || ({
    body: null,
    summary: { applied: false, reason: diagnostics.reason || "skipped" },
  })),
  formatPxpipeLog: vi.fn(() => ""),
}));

vi.mock("@/lib/usageDb.js", () => ({
  trackPendingRequest: mocks.trackPending,
  finishActiveSession: mocks.finishSession,
  appendRequestLog: mocks.appendLog,
  saveRequestDetail: vi.fn(async () => {}),
}));

const { handleAppChatCore: handleChatCore } = await import("../../src/sse/services/chatCoreRuntime.js");

describe("thinking suffix at the chatCore provider boundary", () => {
  beforeEach(() => {
    _resetGates();
    resetPayloadAdmission();
    vi.clearAllMocks();
    mocks.execute.mockReset();
    mocks.execute.mockRejectedValue(new Error("stop after boundary capture"));
    mocks.detectClientTool.mockReturnValue(null);
    mocks.isNativePassthrough.mockReturnValue(false);
    mocks.handleStreamingResponse.mockImplementation(async ({ providerResponse }) => ({
      success: true,
      response: providerResponse,
    }));
  });

  it("keeps the core refresh export shape the app adapter binds", async () => {
    const coreRefresh = await import("../../open-sse/services/tokenRefresh.js");
    const appRefresh = await import("../../src/sse/services/tokenRefresh.js");

    // The app adapter re-exports the core buffer constant. The mocked seam
    // must not sever that binding, and the core value must be the real one
    // rather than an undefined placeholder.
    expect(coreRefresh.TOKEN_EXPIRY_BUFFER_MS).toBe(5 * 60 * 1000);
    expect(appRefresh.TOKEN_EXPIRY_BUFFER_MS).toBe(coreRefresh.TOKEN_EXPIRY_BUFFER_MS);
    // The frozen app runtime contract stays bound for chatCore.
    expect(typeof appRefresh.refreshRuntime).toBe("object");
    // The retry wrapper remains the test double: no real network refresh runs.
    expect(coreRefresh.refreshWithRetry).toBe(mocks.refreshWithRetry);
  });

  it.each([true, false])("passes conversation TTL to the actual Claude executor, passthrough=%s", async (passthrough) => {
    mocks.detectClientTool.mockReturnValue(passthrough ? "claude" : null);
    mocks.isNativePassthrough.mockReturnValue(passthrough);
    await handleChatCore({
      body: { model: "claude-sonnet-4-5", stream: true, max_tokens: 1024,
        messages: [{ role: "user", content: "Hello" }, { role: "assistant", content: "Hi" }, { role: "user", content: "Continue" }] },
      modelInfo: { provider: "claude", model: "claude-sonnet-4-5" },
      credentials: { apiKey: "test-key", providerSpecificData: {} },
      claudeCacheTtl: "1h",
      connectionId: "ttl-boundary",
      clientRawRequest: { endpoint: passthrough ? "/v1/messages" : "/v1/chat/completions", headers: {}, body: {} },
      log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    });
    expect(mocks.execute).toHaveBeenCalledOnce();
    const sent = mocks.execute.mock.calls[0][0].body;
    expect(sent.messages[1].content.at(-1).cache_control).toEqual({ type: "ephemeral", ttl: "1h" });
  });

  it("clears pending state when an aborted request is waiting for a concurrency slot", async () => {
    await acquireSlot("kiro", 1);
    const controller = new AbortController();
    const pending = handleChatCore({
      body: {
        model: "claude-sonnet-4.5",
        stream: true,
        messages: [{ role: "user", content: "hello" }],
      },
      modelInfo: { provider: "kiro", model: "claude-sonnet-4.5" },
      credentials: { accessToken: "test-token", providerSpecificData: {} },
      connectionId: "connection-gate-abort",
      clientRawRequest: { endpoint: "/v1/chat/completions", body: {}, headers: { accept: "text/event-stream" } },
      providerConcurrencyLimit: { kiro: 1 },
      abortSignal: controller.signal,
      log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    });
    await vi.waitFor(() => expect(getGateStats().kiro?.queued).toBe(1));
    controller.abort();
    await expect(pending).resolves.toMatchObject({ success: false, status: 499 });
    expect(mocks.execute).not.toHaveBeenCalled();
    // 96205df5c reconciles two lifecycles: pending counters decrement once,
    // while the request-id session receives its independent error terminal.
    expect(mocks.trackPending).toHaveBeenCalledWith(
      "claude-sonnet-4.5",
      "kiro",
      "connection-gate-abort",
      false,
      false,
      { requestId: expect.any(String) },
      "Local (No API Key)",
    );
    expect(mocks.finishSession).toHaveBeenCalledWith(expect.objectContaining({
      requestId: expect.any(String),
      status: "error",
    }));
    expect(getGateStats().kiro).toEqual({ current: 1, queued: 0 });
    releaseSlot("kiro");
  });

  it("enforces payload admission with concurrency limits disabled before dispatch", async () => {
    const result = await handleChatCore({
      body: { model: "gpt-4o", messages: [{ role: "user", content: "hello" }], metadata: { padding: "x".repeat(17 * 1024 * 1024) } },
      modelInfo: { provider: "openai", model: "gpt-4o" },
      credentials: { apiKey: "test-key", providerSpecificData: {} },
      log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    });
    expect(result).toMatchObject({ success: false, status: 413, localAdmissionRejected: true });
    expect(mocks.execute).not.toHaveBeenCalled();
    expect(getPayloadAdmissionStats()).toEqual({ activeBytes: 0, activeStreams: 0, activeRequests: 0, queuedRequests: 0 });
  });

  it("marks an actual concurrency timeout as local admission and rolls back payload capacity", async () => {
    vi.useFakeTimers();
    await acquireSlot("codex", 1);
    try {
      const pending = handleChatCore({
        ...abortOptions(undefined),
        providerConcurrencyLimit: { codex: 1 },
      });
      await vi.waitFor(() => expect(getGateStats().codex?.queued).toBe(1));
      await vi.advanceTimersByTimeAsync(120_000);
      const result = await pending;
      expect(result).toMatchObject({ success: false, status: 503, localAdmissionRejected: true });
      expect(result.response.status).toBe(503);
      expect(mocks.execute).not.toHaveBeenCalled();
      expect(getGateStats().codex).toEqual({ current: 1, queued: 0 });
      expect(getPayloadAdmissionStats()).toEqual({ activeBytes: 0, activeStreams: 0, activeRequests: 0, queuedRequests: 0 });
    } finally {
      releaseSlot("codex");
      vi.useRealTimers();
    }
  });

  it("dispatches a native Kiro envelope with clean routing and accounting IDs", async () => {
    const onPxpipeEvent = vi.fn();
    await handleChatCore({
      body: {
        model: "claude-sonnet-4.5(high)",
        stream: true,
        messages: [{ role: "user", content: "hello" }],
      },
      modelInfo: { provider: "kiro", model: "claude-sonnet-4.5(high)" },
      credentials: {
        accessToken: "test-token",
        rawHeaders: { "x-session-id": "chatcore-session-144" },
        providerSpecificData: {},
      },
      connectionId: "connection-144",
      clientRawRequest: {
        endpoint: "/v1/chat/completions",
        body: {},
        headers: { accept: "text/event-stream", "x-session-id": "chatcore-session-144" },
      },
      headroomEnabled: true,
      pxpipeEnabled: true,
      pxpipeAllowedModels: ["claude-sonnet-4.5"],
      onPxpipeEvent,
      log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    });

    expect(mocks.execute).toHaveBeenCalledTimes(1);
    const call = mocks.execute.mock.calls[0][0];
    expect(call.model).toBe("claude-sonnet-4.5");
    expect(call.body.model).toBeUndefined();
    expect(call.body.messages).toBeUndefined();
    expect(call.body.conversationState.conversationId).toBe("chatcore-session-144");
    expect(call.body.conversationState.currentMessage.userInputMessage.modelId).toBe(
      "claude-sonnet-4.5",
    );
    expect(call.body.conversationState.currentMessage.userInputMessage.content).toContain(
      "<max_thinking_length>24576</max_thinking_length>",
    );
    expect(JSON.stringify(call.body)).not.toContain("(high)");
    expect(Reflect.ownKeys(call.body).filter((key) => String(key).startsWith("_"))).toEqual([]);

    expect(mocks.headroom.mock.calls[0][1].model).toBe("claude-sonnet-4.5");
    expect(mocks.pxpipe.mock.calls[0][1].model).toBe("claude-sonnet-4.5");
    expect(mocks.pxpipe.mock.calls[0][1].allowedModels).toEqual(["claude-sonnet-4.5"]);
    expect(onPxpipeEvent).toHaveBeenCalledWith(expect.objectContaining({
      provider: "kiro",
      model: "claude-sonnet-4.5",
    }));
    // Sessions metadata extends, rather than replaces, clean routing/accounting IDs.
    expect(mocks.trackPending).toHaveBeenCalledWith(
      "claude-sonnet-4.5",
      "kiro",
      "connection-144",
      true,
      false,
      expect.objectContaining({ requestId: expect.any(String), sessionId: "chatcore-session-144" }),
      "Local (No API Key)",
    );
    expect(mocks.appendLog).toHaveBeenCalledWith(expect.objectContaining({
      model: "claude-sonnet-4.5",
      provider: "kiro",
    }));
  });

  it("keeps clean model and immutable request context across a credential refresh retry", async () => {
    mocks.execute
      .mockResolvedValueOnce({
        response: new Response("unauthorized", { status: 401 }),
        url: "https://kiro.test/first",
        headers: {},
        transformedBody: null,
      })
      .mockResolvedValueOnce({
        response: new Response("data: [DONE]\n\n", {
          status: 200,
          headers: { "content-type": "text/event-stream" },
        }),
        url: "https://kiro.test/retry",
        headers: {},
        transformedBody: null,
      });
    const refreshCredentials = vi.fn().mockResolvedValue({ accessToken: "new-token" });

    const body = {
      model: "claude-sonnet-4.5(8192)",
      stream: true,
      messages: [{ role: "user", content: "hello" }],
    };
    await handleChatCore({
      body,
      modelInfo: { provider: "kiro", model: "claude-sonnet-4.5(8192)" },
      credentials: { accessToken: "old-token", providerSpecificData: {} },
      refreshCredentials,
      connectionId: "retry-connection-144",
      clientRawRequest: {
        endpoint: "/v1/chat/completions",
        body,
        headers: { accept: "text/event-stream" },
      },
      log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    });

    expect(mocks.execute).toHaveBeenCalledTimes(2);
    expect(refreshCredentials).toHaveBeenCalledTimes(1);
    const first = mocks.execute.mock.calls[0][0];
    const retry = mocks.execute.mock.calls[1][0];
    expect(first.model).toBe("claude-sonnet-4.5");
    expect(retry.model).toBe("claude-sonnet-4.5");
    expect(first.body).toBe(retry.body);
    expect(first.requestContext).toBe(retry.requestContext);
    expect(Object.isFrozen(first.requestContext)).toBe(true);
    expect(JSON.stringify(first.body)).not.toContain("(8192)");
    expect(first.body.conversationState.currentMessage.userInputMessage.content).toContain(
      "<max_thinking_length>8192</max_thinking_length>",
    );
  });

  it("reconciles a native Claude suffix budget before executor dispatch", async () => {
    mocks.detectClientTool.mockReturnValue("claude");
    mocks.isNativePassthrough.mockReturnValue(true);

    const body = {
      model: "claude-haiku-4-5(8192)",
      max_tokens: 4096,
      stream: true,
      messages: [{ role: "user", content: "hello" }],
    };
    await handleChatCore({
      body,
      modelInfo: { provider: "claude", model: "claude-haiku-4-5(8192)" },
      credentials: { accessToken: "claude-token", providerSpecificData: {} },
      connectionId: "claude-connection-144",
      clientRawRequest: {
        endpoint: "/v1/messages",
        body,
        headers: { accept: "text/event-stream", "anthropic-version": "2023-06-01" },
      },
      log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    });

    expect(mocks.execute).toHaveBeenCalledTimes(1);
    const call = mocks.execute.mock.calls[0][0];
    expect(call.model).toBe("claude-haiku-4-5");
    expect(call.body.model).toBe("claude-haiku-4-5");
    expect(call.body.thinking).toEqual({ type: "enabled", budget_tokens: 8192 });
    expect(call.body.max_tokens).toBe(9216);
    expect(call.body.thinking.budget_tokens).toBeLessThan(call.body.max_tokens);
  });

  it("folds and anchors only native Claude passthrough bodies", async () => {
    mocks.detectClientTool.mockReturnValue("claude");
    mocks.isNativePassthrough.mockReturnValue(true);
    const body = {
      model: "claude-haiku-4-5",
      max_tokens: 1024,
      stream: true,
      messages: [
        { role: "system", content: [{ type: "text", text: "mid-turn instructions" }] },
        { role: "user", content: [{ type: "text", text: "hello" }] },
      ],
    };

    await handleChatCore({
      body,
      modelInfo: { provider: "claude", model: "claude-haiku-4-5" },
      credentials: { accessToken: "claude-token", providerSpecificData: {} },
      connectionId: "claude-native-fold-anchor",
      clientRawRequest: { endpoint: "/v1/messages", body, headers: { "anthropic-version": "2023-06-01" } },
      log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    });

    const dispatched = mocks.execute.mock.calls[0][0].body;
    expect(dispatched.messages).toEqual([{
      role: "user",
      content: [
        { type: "text", text: "hello" },
        { type: "text", text: "mid-turn instructions", cache_control: { type: "ephemeral" } },
      ],
    }]);
  });

  it("does not fold or anchor translated non-Claude requests", async () => {
    const body = {
      model: "claude-haiku-4-5",
      stream: true,
      messages: [
        { role: "system", content: "instructions" },
        { role: "user", content: "hello" },
      ],
    };

    await handleChatCore({
      body,
      modelInfo: { provider: "claude", model: "claude-haiku-4-5" },
      credentials: { accessToken: "claude-token", providerSpecificData: {} },
      connectionId: "claude-translated-no-fold-anchor",
      clientRawRequest: { endpoint: "/v1/chat/completions", body, headers: {} },
      log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    });

    const dispatched = mocks.execute.mock.calls[0][0].body;
    expect(dispatched.system).toEqual([
      { type: "text", text: "You are Claude Code, Anthropic's official CLI for Claude." },
      { type: "text", text: "instructions", cache_control: { type: "ephemeral", ttl: "1h" } },
    ]);
    expect(dispatched.messages).toEqual([{ role: "user", content: [{ type: "text", text: "hello" }] }]);
  });

  it("re-anchors native Claude recovery bodies before signature retry", async () => {
    mocks.detectClientTool.mockReturnValue("claude");
    mocks.isNativePassthrough.mockReturnValue(true);
    mocks.execute
      .mockResolvedValueOnce({
        response: new Response(JSON.stringify({ error: { message: "Invalid signature in thinking block" } }), { status: 400 }),
        url: "https://claude.test/first",
        headers: {},
        transformedBody: null,
      })
      .mockResolvedValueOnce({
        response: new Response("data: [DONE]\n\n", { status: 200, headers: { "content-type": "text/event-stream" } }),
        url: "https://claude.test/retry",
        headers: {},
        transformedBody: null,
      });
    const body = {
      model: "claude-haiku-4-5",
      anthropic_version: "2023-06-01",
      max_tokens: 1024,
      stream: true,
      messages: [
        { role: "assistant", content: [{ type: "thinking", thinking: "old", signature: "Eg==" }] },
        { role: "user", content: [{ type: "text", text: "hello" }] },
      ],
    };

    await handleChatCore({
      body,
      modelInfo: { provider: "claude", model: "claude-haiku-4-5" },
      credentials: { accessToken: "claude-token", providerSpecificData: {} },
      connectionId: "claude-signature-reanchor",
      clientRawRequest: { endpoint: "/v1/messages", body, headers: { "anthropic-version": "2023-06-01" } },
      log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    });

    expect(mocks.execute).toHaveBeenCalledTimes(2);
    const retryBody = mocks.execute.mock.calls[1][0].body;
    expect(retryBody.messages).toEqual([
      { role: "assistant", content: [] },
      { role: "user", content: [{ type: "text", text: "hello", cache_control: { type: "ephemeral" } }] },
    ]);
  });
  for (const [alias, expectedThinking, expectedEffort] of [
    ["deepseek-v4-pro-max", "enabled", "max"],
    ["deepseek-v4-pro-none", "disabled", undefined],
  ]) {
    it(`preserves ${alias} through upstream-id rewrite to the DeepSeek wire body`, async () => {
      const executor = new DefaultExecutor("deepseek");
      let wireModel;
      let wireBody;
      mocks.execute.mockImplementationOnce(({ model, body, stream, credentials, requestContext }) => {
        wireModel = model;
        wireBody = executor.transformRequest(model, structuredClone(body), stream, credentials, requestContext);
        throw new Error("stop after wire capture");
      });

      await handleChatCore({
        body: { model: alias, stream: true, messages: [{ role: "user", content: "hello" }] },
        modelInfo: { provider: "deepseek", model: alias },
        credentials: { accessToken: "deepseek-token", providerSpecificData: {} },
        connectionId: `alias-${alias}`,
        clientRawRequest: {
          endpoint: "/v1/chat/completions",
          body: {},
          headers: { accept: "text/event-stream" },
        },
        log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      });

      expect(mocks.execute).toHaveBeenCalledOnce();
      expect(wireModel).toBe("deepseek-v4-pro");
      expect(wireBody.model).toBe("deepseek-v4-pro");
      expect(wireBody.extra_body.thinking.type).toBe(expectedThinking);
      expect(wireBody.reasoning_effort).toBe(expectedEffort);
    });
  }

  for (const [alias, expectedThinking] of [
    ["deepseek-v4-pro-max", "enabled"],
    ["deepseek-v4-pro-none", "disabled"],
  ]) {
    it(`uses native Claude thinking for ${alias} after chatCore upstream-id rewrite`, async () => {
      const executor = new DefaultExecutor("deepseek");
      let wireModel;
      let wireBody;
      mocks.execute.mockImplementationOnce(({ model, body, stream, credentials, requestContext }) => {
        wireModel = model;
        wireBody = executor.transformRequest(model, structuredClone(body), stream, credentials, requestContext);
        throw new Error("stop after wire capture");
      });

      await handleChatCore({
        body: { model: alias, stream: true, max_tokens: 128, messages: [{ role: "user", content: [{ type: "text", text: "hello" }] }] },
        modelInfo: { provider: "deepseek", model: alias },
        sourceFormatOverride: "claude",
        credentials: { accessToken: "deepseek-token", providerSpecificData: {} },
        connectionId: `claude-alias-${alias}`,
        clientRawRequest: {
          endpoint: "/v1/chat/completions",
          body: {},
          headers: { accept: "text/event-stream" },
        },
        log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      });

      expect(mocks.execute).toHaveBeenCalledOnce();
      expect(wireModel).toBe("deepseek-v4-pro");
      expect(wireBody.model).toBe("deepseek-v4-pro");
      expect(wireBody.thinking.type).toBe(expectedThinking);
      expect(wireBody.reasoning_effort).toBeUndefined();
      expect(wireBody.extra_body).toBeUndefined();
      expect(wireBody.messages[0].reasoning_content).toBeUndefined();
    });
  }

  function abortOptions(signal, refreshCredentials = undefined) {
    return {
      body: { model: "gpt-5.4", stream: true, messages: [{ role: "user", content: "hello" }] },
      modelInfo: { provider: "codex", model: "gpt-5.4" },
      credentials: { accessToken: "old-token", providerSpecificData: {} },
      connectionId: "abort-connection",
      abortSignal: signal,
      refreshCredentials,
      clientRawRequest: {
        endpoint: "/v1/chat/completions",
        body: {},
        headers: { accept: "text/event-stream" },
      },
      log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    };
  }

  it.each([false, undefined])("reserves forced upstream streams when client stream is %s", async (bodyStream) => {
    let activeStreams;
    mocks.execute.mockImplementationOnce(async () => {
      activeStreams = getPayloadAdmissionStats().activeStreams;
      throw new Error("stop after admission capture");
    });
    const options = abortOptions(undefined);
    options.body.stream = bodyStream;
    await handleChatCore(options);
    expect(activeStreams).toBe(1);
    expect(getPayloadAdmissionStats().activeStreams).toBe(0);
  });

  it("does not reserve a stream for a hard non-streaming model override", async () => {
    let activeStreams;
    mocks.execute.mockImplementationOnce(async () => {
      activeStreams = getPayloadAdmissionStats().activeStreams;
      throw new Error("stop after admission capture");
    });
    const options = abortOptions(undefined);
    options.modelInfo = { provider: "openai", model: "o3-pro" };
    options.body.model = "o3-pro";
    await handleChatCore(options);
    expect(activeStreams).toBe(0);
    expect(getPayloadAdmissionStats().activeRequests).toBe(0);
  });

  it("propagates caller abort through the initial provider dispatch", async () => {
    const controller = new AbortController();
    mocks.execute.mockImplementationOnce(({ signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true });
    }));
    const pending = handleChatCore(abortOptions(controller.signal));
    await vi.waitFor(() => expect(mocks.execute).toHaveBeenCalledOnce());
    controller.abort();
    await expect(pending).resolves.toMatchObject({ success: false, status: 499 });
    expect(mocks.refreshCredentials).not.toHaveBeenCalled();
  });

  it("propagates caller abort through the one reactive credential refresh", async () => {
    const controller = new AbortController();
    mocks.execute.mockResolvedValueOnce({
      response: new Response("unauthorized", { status: 401 }),
      url: "https://codex.test/first",
      headers: {},
      transformedBody: null,
    });
    const refreshCredentials = vi.fn(({ signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true });
    }));
    const pending = handleChatCore(abortOptions(controller.signal, refreshCredentials));
    await vi.waitFor(() => expect(refreshCredentials).toHaveBeenCalledOnce());
    controller.abort();
    await expect(pending).resolves.toMatchObject({ success: false, status: 499 });
    expect(mocks.execute).toHaveBeenCalledOnce();
  });

  it("does not swallow abort during the single post-refresh retry", async () => {
    const controller = new AbortController();
    mocks.execute
      .mockResolvedValueOnce({
        response: new Response("unauthorized", { status: 401 }),
        url: "https://codex.test/first",
        headers: {},
        transformedBody: null,
      })
      .mockImplementationOnce(({ signal }) => new Promise((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true });
      }));
    const refreshCredentials = vi.fn().mockResolvedValue({ accessToken: "new-token" });
    const pending = handleChatCore(abortOptions(controller.signal, refreshCredentials));
    await vi.waitFor(() => expect(mocks.execute).toHaveBeenCalledTimes(2));
    controller.abort();
    await expect(pending).resolves.toMatchObject({ success: false, status: 499 });
    expect(refreshCredentials).toHaveBeenCalledOnce();
    expect(mocks.execute).toHaveBeenCalledTimes(2);
  });

  it("holds the concurrency slot through deferred upstream error-body parsing", async () => {
    let bodyController;
    const body = new ReadableStream({ start(controller) { bodyController = controller; } });
    mocks.execute.mockResolvedValueOnce({
      response: new Response(body, { status: 429, headers: { "content-type": "application/json" } }),
      url: "https://codex.test/rate-limit",
      headers: {},
      transformedBody: null,
      attemptStartedAt: 1234,
      terminalProvenance: "upstream",
    });

    const pending = handleChatCore({
      ...abortOptions(undefined),
      providerConcurrencyLimit: { codex: 1 },
    });
    await vi.waitFor(() => expect(mocks.execute).toHaveBeenCalledOnce());
    expect(getGateStats().codex?.current).toBe(1);
    expect(getPayloadAdmissionStats().activeRequests).toBe(1);

    bodyController.enqueue(new TextEncoder().encode(JSON.stringify({
      error: { message: "rate limited", retry_after: 1 },
    })));
    bodyController.close();
    const result = await pending;

    expect(result).toMatchObject({ success: false, status: 429 });
    expect(getGateStats().codex).toBeUndefined();
    expect(getPayloadAdmissionStats().activeRequests).toBe(0);
  });
});
