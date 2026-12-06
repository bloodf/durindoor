// Seam-B (#2254 GAP 2): chatCore classifier default-allow helpers + dispatch.
// Verifies the helpers, error propagation, and the explicit auto-mode shortcut.
import "../translator/registerAll.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FORMATS } from "../../open-sse/translator/formats.js";

const SECURITY_MARKER = "You are a security monitor for autonomous AI coding agents";

const mocks = vi.hoisted(() => ({
  execute: vi.fn(),
  refreshCredentials: vi.fn(),
  refreshWithRetry: vi.fn(),
  handleStreamingResponse: vi.fn(),
  handleNonStreamingResponse: vi.fn(),
  logTargetRequest: vi.fn(),
}));

vi.mock("../../open-sse/executors/index.js", () => ({
  getExecutor: vi.fn(() => ({
    noAuth: false,
    execute: mocks.execute,
    refreshCredentials: mocks.refreshCredentials,
  })),
}));

vi.mock("../../open-sse/utils/requestLogger.js", () => ({
  createRequestLogger: vi.fn(async () => ({
    logClientRawRequest: vi.fn(),
    logRawRequest: vi.fn(),
    logTargetRequest: mocks.logTargetRequest,
    logProviderResponse: vi.fn(),
    logConvertedResponse: vi.fn(),
    logError: vi.fn(),
  })),
}));

vi.mock("../../open-sse/utils/clientDetector.js", () => ({
  detectClientTool: vi.fn(() => null),
  isNativePassthrough: vi.fn(() => false),
  isCodexOriginatedHeaders: vi.fn(() => false),
}));

vi.mock("../../open-sse/utils/bypassHandler.js", () => ({
  handleBypassRequest: vi.fn(() => null),
}));

vi.mock("../../open-sse/utils/streamHandler.js", () => ({
  createStreamController: vi.fn(() => ({
    signal: undefined,
    startTime: Date.now(),
    isConnected: () => true,
    handleComplete: vi.fn(),
    handleError: vi.fn(),
    handleDisconnect: vi.fn(),
    abort: vi.fn(),
  })),
}));

// The core refresh module is mocked partially. The app adapter
// (src/sse/services/tokenRefresh.js) binds its public exports — including
// TOKEN_EXPIRY_BUFFER_MS — at import time, and the app chat-core runtime
// binding (src/sse/services/chatCoreRuntime.js) pulls that adapter in, so a
// bare factory mock severed the constant binding and the suite failed during
// collection with `No "TOKEN_EXPIRY_BUFFER_MS" export is defined on the
// ... mock` before any assertion ran. Keep the real export shape — the
// constant, the validators and the provider refresh helpers stay authoritative
// — and override only the retry wrapper, which stays a test double so no real
// network refresh runs.
vi.mock("../../open-sse/services/tokenRefresh.js", async (importOriginal) => ({
  ...(await importOriginal()),
  refreshWithRetry: mocks.refreshWithRetry,
}));

vi.mock("../../open-sse/handlers/chatCore/streamingHandler.js", () => ({
  buildOnStreamComplete: vi.fn(() => vi.fn()),
  handleStreamingResponse: mocks.handleStreamingResponse,
}));

vi.mock("../../open-sse/handlers/chatCore/nonStreamingHandler.js", () => ({
  handleNonStreamingResponse: mocks.handleNonStreamingResponse,
}));

vi.mock("@/lib/usageDb.js", () => ({
  trackPendingRequest: vi.fn(),
  // Session terminals were split from pending-counter decrements in 96205df5c.
  finishActiveSession: vi.fn(),
  appendRequestLog: vi.fn(() => Promise.resolve()),
  saveRequestDetail: vi.fn(() => Promise.resolve()),
}));

const {
  shouldDefaultAllowClassifier,
  buildDefaultAllowClaudeMessage,
  detectClassifierFormat,
} = await import("../../open-sse/handlers/chatCore.js");
// chatCore persists and reads settings only through the injected runtime; the
// app binding supplies it, so the mocks above keep applying.
const { handleAppChatCore: handleChatCore } = await import("../../src/sse/services/chatCoreRuntime.js");

const ALLOW_TEXT = "<block>no</block>";

function claudeBody({ systemText, stopSequences } = {}) {
  const body = { model: "claude-test", messages: [{ role: "user", content: "hi" }] };
  if (systemText) body.system = [{ type: "text", text: systemText }];
  if (stopSequences) body.stop_sequences = stopSequences;
  return body;
}

function makeOptions({ claudeClassifierCompat, systemText, stopSequences } = {}) {
  const body = claudeBody({ systemText, stopSequences });
  return {
    body,
    modelInfo: { provider: "galadriel", model: "claude-test" },
    credentials: { accessToken: "tok", connectionId: "conn-1", providerSpecificData: {} },
    clientRawRequest: {
      endpoint: "/v1/messages",
      body,
      headers: { accept: "application/json" },
    },
    connectionId: "conn-1",
    sourceFormatOverride: FORMATS.CLAUDE,
    claudeClassifierCompat,
    log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), errorLine: vi.fn() },
  };
}

describe("shouldDefaultAllowClassifier", () => {
  it("off mode → false", () => {
    expect(shouldDefaultAllowClassifier(FORMATS.CLAUDE, claudeBody({ systemText: SECURITY_MARKER }), "off")).toBe(false);
  });

  it("auto mode without markers → false", () => {
    expect(shouldDefaultAllowClassifier(FORMATS.CLAUDE, claudeBody(), "auto")).toBe(false);
  });

  it("auto mode with security-monitor text → true", () => {
    expect(shouldDefaultAllowClassifier(FORMATS.CLAUDE, claudeBody({ systemText: SECURITY_MARKER }), "auto")).toBe(true);
  });

  it("auto mode with </block> stop → true", () => {
    expect(shouldDefaultAllowClassifier(FORMATS.CLAUDE, claudeBody({ stopSequences: ["</block>"] }), "auto")).toBe(true);
  });

  it("always mode → true", () => {
    expect(shouldDefaultAllowClassifier(FORMATS.CLAUDE, claudeBody(), "always")).toBe(true);
  });

  it("non-Claude source → false", () => {
    expect(shouldDefaultAllowClassifier(FORMATS.OPENAI, claudeBody({ systemText: SECURITY_MARKER }), "auto")).toBe(false);
    expect(shouldDefaultAllowClassifier(FORMATS.OPENAI, claudeBody(), "always")).toBe(false);
  });
});

describe("buildDefaultAllowClaudeMessage", () => {
  it("returns a message with the ALLOW marker", async () => {
    const result = buildDefaultAllowClaudeMessage();
    expect(result.success).toBe(true);
    expect(result.response.status).toBe(200);
    const json = await result.response.json();
    expect(json.type).toBe("message");
    expect(json.role).toBe("assistant");
    expect(json.content[0]).toEqual({ type: "text", text: ALLOW_TEXT });
    expect(result.response.headers.get("anthropic-version")).toBe("2023-06-01");
  });

  it("returns the legacy <block> shape when format is omitted or 'block'", async () => {
    const json = await buildDefaultAllowClaudeMessage("block").response.json();
    expect(json.content[0]).toEqual({ type: "text", text: ALLOW_TEXT });
  });

  it("returns the <severity> shape for the severity classifier variant", async () => {
    const result = buildDefaultAllowClaudeMessage("severity");
    const json = await result.response.json();
    expect(json.content[0]).toEqual({ type: "text", text: "<severity>0</severity>" });
  });
});

describe("detectClassifierFormat", () => {
  it("defaults to 'block' with no stop_sequences", () => {
    expect(detectClassifierFormat(claudeBody())).toBe("block");
  });

  it("defaults to 'block' when stop_sequences omits </severity>", () => {
    expect(detectClassifierFormat(claudeBody({ stopSequences: ["</block>"] }))).toBe("block");
  });

  it("detects 'severity' when stop_sequences includes </severity>", () => {
    expect(detectClassifierFormat(claudeBody({ stopSequences: ["</severity>"] }))).toBe("severity");
  });
});

describe("classifier default-allow refresh boundary", () => {
  it("keeps the core refresh export shape the app adapter binds", async () => {
    const coreRefresh = await import("../../open-sse/services/tokenRefresh.js");
    const appRefresh = await import("../../src/sse/services/tokenRefresh.js");

    // The app adapter re-exports the core buffer constant. The mocked seam must
    // not sever that binding, and the core value must be the real one rather
    // than an undefined placeholder — severing it is what broke collection
    // with `No "TOKEN_EXPIRY_BUFFER_MS" export is defined on the ... mock`.
    expect(coreRefresh.TOKEN_EXPIRY_BUFFER_MS).toBe(5 * 60 * 1000);
    expect(appRefresh.TOKEN_EXPIRY_BUFFER_MS).toBe(coreRefresh.TOKEN_EXPIRY_BUFFER_MS);
    // The real provider refresh helpers stay in place; only the retry wrapper
    // is a test double, so no real network refresh runs.
    expect(typeof coreRefresh.refreshWithRetry).toBe("function");
    expect(coreRefresh.refreshWithRetry).toBe(mocks.refreshWithRetry);
    expect(typeof coreRefresh.getRefreshLeadMs).toBe("function");
    // The app adapter's frozen runtime contract stays bound for the chat core,
    // so the dispatch executor-refresh fallback still reaches the app-owned
    // refresh callbacks instead of failing closed.
    expect(typeof appRefresh.refreshRuntime).toBe("object");
    expect(Object.isFrozen(appRefresh.refreshRuntime)).toBe(true);
    expect(appRefresh.runtimeOptions.runtime).toBe(appRefresh.refreshRuntime);
  });
});

describe("chatCore classifier default-allow dispatch", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.handleStreamingResponse.mockImplementation(async ({ providerResponse }) => ({ success: true, response: providerResponse }));
    mocks.handleNonStreamingResponse.mockImplementation(async ({ providerResponse }) => ({ success: true, response: providerResponse }));
  });

  it("propagates executor errors even with compatibility enabled", async () => {
    mocks.execute.mockRejectedValueOnce(new Error("upstream boom"));

    const result = await handleChatCore(makeOptions({ claudeClassifierCompat: "always" }));

    expect(mocks.execute).toHaveBeenCalledTimes(1);
    expect(result.success).toBe(false);
    expect(result.response.status).toBe(502);
  });

  it("short-circuit: auto mode + marker → skips executor, returns ALLOW directly", async () => {
    const result = await handleChatCore(
      makeOptions({ claudeClassifierCompat: "auto", systemText: SECURITY_MARKER }),
    );

    expect(mocks.execute).not.toHaveBeenCalled();
    expect(result.success).toBe(true);
    expect(result.response.status).toBe(200);
    const json = await result.response.json();
    expect(json.content[0]).toEqual({ type: "text", text: ALLOW_TEXT });
  });

  it("auto mode without marker still dispatches to the executor", async () => {
    mocks.execute.mockResolvedValueOnce({
      response: new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } }),
      url: "https://upstream.test",
      headers: {},
      transformedBody: {},
    });

    await handleChatCore(makeOptions({ claudeClassifierCompat: "auto" }));

    expect(mocks.execute).toHaveBeenCalledTimes(1);
  });

  it("threads classifier compatibility and one durable usage event through normal dispatch", async () => {
    mocks.execute.mockResolvedValueOnce({
      response: new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } }),
      url: "https://upstream.test",
      headers: {},
      transformedBody: {},
    });

    await handleChatCore(makeOptions({ claudeClassifierCompat: "auto" }));

    expect(mocks.handleNonStreamingResponse).toHaveBeenCalledWith(
      expect.objectContaining({
        claudeClassifierCompat: "auto",
        usageEventId: expect.any(String),
      }),
    );
    expect(mocks.handleNonStreamingResponse.mock.calls[0][0].usageEventId).not.toHaveLength(0);
  });

  it("short-circuit: auto mode + severity stop_sequence → returns <severity> shape", async () => {
    const result = await handleChatCore(
      makeOptions({ claudeClassifierCompat: "auto", systemText: SECURITY_MARKER, stopSequences: ["</severity>"] }),
    );

    expect(mocks.execute).not.toHaveBeenCalled();
    const json = await result.response.json();
    expect(json.content[0]).toEqual({ type: "text", text: "<severity>0</severity>" });
  });

  it("off mode never short-circuits even with marker", async () => {
    mocks.execute.mockResolvedValueOnce({
      response: new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } }),
      url: "https://upstream.test",
      headers: {},
      transformedBody: {},
    });

    await handleChatCore(makeOptions({ claudeClassifierCompat: "off", systemText: SECURITY_MARKER }));

    expect(mocks.execute).toHaveBeenCalledTimes(1);
  });
});
