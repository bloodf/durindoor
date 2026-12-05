// boundary-core-wire (v5): chatCore.js runs the extracted response-finalizer
// factory and the classifier-compatibility module instead of local copies.
// Every case drives the real `handleAppChatCore -> runChatCore ->
// routeProviderResponse -> createChatResponseFinalizers` path; only the
// executor, terminal handlers, stream controller and persistence are synthetic.
import "../translator/registerAll.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FORMATS } from "../../open-sse/translator/formats.js";

const SECURITY_MARKER = "You are a security monitor for autonomous AI coding agents";

const h = vi.hoisted(() => ({
  events: [],
  execute: vi.fn(),
  handleNonStreamingResponse: vi.fn(),
  handleStreamingResponse: vi.fn(),
  controllers: [],
  factoryInputs: [],
  factoryOutputs: [],
  appendRequestLog: vi.fn(() => Promise.resolve()),
  saveRequestUsage: vi.fn(() => Promise.resolve()),
}));

vi.mock("../../open-sse/executors/index.js", () => ({
  getExecutor: vi.fn(() => ({ noAuth: true, execute: h.execute, refreshCredentials: vi.fn() })),
}));

vi.mock("../../open-sse/utils/requestLogger.js", () => ({
  createRequestLogger: vi.fn(async () => ({
    logClientRawRequest: vi.fn(), logRawRequest: vi.fn(), logTargetRequest: vi.fn(),
    logProviderResponse: vi.fn(), logConvertedResponse: vi.fn(), logError: vi.fn(),
  })),
}));

vi.mock("../../open-sse/utils/clientDetector.js", () => ({
  detectClientTool: vi.fn(() => null),
  isNativePassthrough: vi.fn(() => false),
  isCodexOriginatedHeaders: vi.fn(() => false),
}));

vi.mock("../../open-sse/utils/bypassHandler.js", () => ({ handleBypassRequest: vi.fn(() => null) }));

vi.mock("../../open-sse/utils/streamHandler.js", () => ({
  createStreamController: vi.fn(() => {
    const controller = {
      signal: undefined,
      startTime: Date.now(),
      isConnected: () => true,
      handleComplete: vi.fn(() => h.events.push("controller:complete")),
      handleError: vi.fn(() => h.events.push("controller:error")),
      handleDisconnect: vi.fn(),
      abort: vi.fn(),
    };
    h.controllers.push(controller);
    return controller;
  }),
}));

vi.mock("../../open-sse/handlers/chatCore/streamingHandler.js", () => ({
  buildOnStreamComplete: vi.fn(() => vi.fn()),
  handleStreamingResponse: h.handleStreamingResponse,
}));

vi.mock("../../open-sse/handlers/chatCore/nonStreamingHandler.js", () => ({
  handleNonStreamingResponse: h.handleNonStreamingResponse,
}));

// Real finalizer factory, observed: the wrapper records what chatCore wires in
// and the closures it hands to the routing stage.
vi.mock("../../open-sse/handlers/chatCore/responseFinalizers.js", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    createChatResponseFinalizers: (input) => {
      h.factoryInputs.push(input);
      const output = actual.createChatResponseFinalizers(input);
      h.factoryOutputs.push(output);
      return output;
    },
  };
});

// Real echo/masking services, observed for ordering.
vi.mock("../../open-sse/services/responseModelEcho.js", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    applyResponseModelEcho: async (result, model) => {
      h.events.push("echo:codex");
      return actual.applyResponseModelEcho(result, model);
    },
    applyClaudeResponseModelEcho: (result, model) => {
      h.events.push("echo:claude");
      return actual.applyClaudeResponseModelEcho(result, model);
    },
  };
});
vi.mock("../../open-sse/services/responseMasking.js", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    applyResponseMasking: async (result, setting, log) => {
      h.events.push("masking");
      return actual.applyResponseMasking(result, setting, log);
    },
  };
});

vi.mock("@/lib/usageDb.js", () => ({
  trackPendingRequest: vi.fn(),
  finishActiveSession: vi.fn(),
  appendRequestLog: h.appendRequestLog,
  saveRequestDetail: vi.fn(() => Promise.resolve()),
  saveRequestUsage: h.saveRequestUsage,
}));

const chatCore = await import("../../open-sse/handlers/chatCore.js");
const classifier = await import("../../open-sse/handlers/chatCore/classifierCompatibility.js");
const finalizers = await import("../../open-sse/handlers/chatCore/responseFinalizers.js");
const { handleAppChatCore } = await import("../../src/sse/services/chatCoreRuntime.js");

function deferred() {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
}

function quotaReservation({ gate } = {}) {
  return {
    tracked: true,
    heartbeat: vi.fn(),
    settle: vi.fn(async ({ success, reason }) => {
      h.events.push(`settle:start:${success}:${reason}`);
      if (gate) await gate;
      h.events.push(`settle:done:${reason}`);
      return { changed: true };
    }),
  };
}

function options({ provider = "galadriel", claudeClassifierCompat = "off", systemText, stopSequences, reservation = null } = {}) {
  const body = { model: "claude-test", messages: [{ role: "user", content: "hi" }] };
  if (systemText) body.system = [{ type: "text", text: systemText }];
  if (stopSequences) body.stop_sequences = stopSequences;
  return {
    body,
    modelInfo: { provider, model: "claude-test" },
    credentials: { accessToken: "tok", connectionId: "conn-1", providerSpecificData: {} },
    clientRawRequest: { endpoint: "/v1/messages", body, headers: { accept: "application/json" } },
    connectionId: "conn-1",
    sourceFormatOverride: FORMATS.CLAUDE,
    claudeClassifierCompat,
    quotaReservation: reservation,
    log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), errorLine: vi.fn() },
  };
}

function upstreamOk() {
  h.execute.mockResolvedValueOnce({
    response: new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } }),
    url: "https://upstream.test",
    headers: {},
    transformedBody: {},
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  h.events.length = 0;
  h.controllers.length = 0;
  h.factoryInputs.length = 0;
  h.factoryOutputs.length = 0;
});

describe("classifier compatibility is the wired module", () => {
  it("chatCore re-exports the module functions by identity", () => {
    expect(chatCore.buildDefaultAllowClaudeMessage).toBe(classifier.buildDefaultAllowClaudeMessage);
    expect(chatCore.detectClassifierFormat).toBe(classifier.detectClassifierFormat);
    expect(chatCore.shouldDefaultAllowClassifier).toBe(classifier.shouldDefaultAllowClassifier);
    expect(chatCore.withCompressionHeader).toBeTypeOf("function");
  });

  it("auto + marker short-circuits before dispatch and before the finalizer stage", async () => {
    const reservation = quotaReservation();
    const result = await handleAppChatCore(options({
      claudeClassifierCompat: "auto", systemText: SECURITY_MARKER, stopSequences: ["</severity>"], reservation,
    }));

    expect(h.execute).not.toHaveBeenCalled();
    expect(h.factoryInputs).toHaveLength(0);
    expect(result.success).toBe(true);
    expect((await result.response.json()).content[0]).toEqual({ type: "text", text: "<severity>0</severity>" });
    expect(h.appendRequestLog).toHaveBeenCalledWith(expect.objectContaining({
      provider: "galadriel", connectionId: "conn-1", status: "ALLOWED (compat short-circuit)",
    }));
  });

  it("always mode never short-circuits: the request reaches the wired finalizers", async () => {
    upstreamOk();
    h.handleNonStreamingResponse.mockImplementationOnce(async ({ providerResponse }) => ({ success: true, response: providerResponse }));

    const result = await handleAppChatCore(options({ claudeClassifierCompat: "always", systemText: SECURITY_MARKER }));

    expect(h.execute).toHaveBeenCalledTimes(1);
    expect(h.factoryInputs).toHaveLength(1);
    expect(result.success).toBe(true);
  });
});

describe("response finalizers are the wired factory", () => {
  it("passes request scope, the request controller and live accepted getters", async () => {
    upstreamOk();
    h.handleNonStreamingResponse.mockImplementationOnce(async ({ providerResponse }) => ({ success: true, response: providerResponse }));

    await handleAppChatCore(options());

    expect(h.factoryInputs).toHaveLength(1);
    const input = h.factoryInputs[0];
    expect(input).toMatchObject({ cleanModel: "claude-test", provider: "galadriel", connectionId: "conn-1", claudeFast: false });
    expect(input.streamController).toBe(h.controllers[0]);
    expect(input.withCompressionHeader).toBe(chatCore.withCompressionHeader);
    expect(input.getCookieAccepted()).toBe(false);
    expect(input.getSelectedAccepted()).toBe(false);
    // The routing stage received exactly the factory's closures.
    const routed = h.handleNonStreamingResponse.mock.calls[0][0];
    expect(routed.trackDone).toBe(h.factoryOutputs[0].trackDone);
    expect(routed.appendLog).toBe(h.factoryOutputs[0].appendLog);
    expect(finalizers.createChatResponseFinalizers).toBeTypeOf("function");
  });

  it("success path: durable settle before controller completion, then echo -> echo -> masking", async () => {
    upstreamOk();
    h.handleNonStreamingResponse.mockImplementationOnce(async ({ providerResponse }) => ({ success: true, response: providerResponse }));

    const result = await handleAppChatCore(options({ reservation: quotaReservation() }));

    expect(result.success).toBe(true);
    expect(h.events).toEqual([
      "settle:start:false:malformed_terminal",
      "settle:done:malformed_terminal",
      "controller:complete",
      "echo:codex",
      "echo:claude",
      "masking",
    ]);
  });

  it("buffered terminal failure: settle resolves before the handler result resolves", async () => {
    upstreamOk();
    const gate = deferred();
    const reservation = quotaReservation({ gate: gate.promise });
    h.handleNonStreamingResponse.mockImplementationOnce(async () => ({
      success: false,
      quotaTerminalReason: "timeout",
      response: new Response("{}", { status: 504 }),
    }));

    let settled = false;
    const pending = handleAppChatCore(options({ reservation })).then((r) => { settled = true; return r; });
    await vi.waitFor(() => expect(reservation.settle).toHaveBeenCalledTimes(1));
    await new Promise((r) => setTimeout(r, 10));
    expect(settled).toBe(false);
    expect(h.controllers[0].handleError).not.toHaveBeenCalled();

    gate.resolve();
    const result = await pending;
    expect(result.success).toBe(false);
    expect(reservation.settle).toHaveBeenCalledTimes(1);
    expect(reservation.settle).toHaveBeenCalledWith({ success: false, reason: "timeout" });
    expect(h.events.slice(0, 3)).toEqual(["settle:start:false:timeout", "settle:done:timeout", "controller:error"]);
    expect(h.controllers[0].handleError.mock.calls[0][0].name).toBe("TimeoutError");
    expect(result.upstreamPartialOutput).toBeUndefined();
  });

  it("handler throw: 502, one durable settle (CAS) before the controller error", async () => {
    upstreamOk();
    const reservation = quotaReservation();
    h.handleNonStreamingResponse.mockRejectedValueOnce(new Error("converter exploded"));

    const result = await handleAppChatCore(options({ reservation }));

    expect(result.success).toBe(false);
    expect(result.response.status).toBe(502);
    expect(reservation.settle).toHaveBeenCalledTimes(1);
    expect(reservation.settle).toHaveBeenCalledWith({ success: false, reason: "stream_error" });
    expect(h.events).toEqual(["settle:start:false:stream_error", "settle:done:stream_error", "controller:error"]);
    expect(h.events).not.toContain("masking");
    expect(result.upstreamPartialOutput).toBeUndefined();
  });

  it("handler abort: 499 with the abort quota reason", async () => {
    upstreamOk();
    const reservation = quotaReservation();
    const abort = new Error("client went away");
    abort.name = "AbortError";
    h.handleNonStreamingResponse.mockRejectedValueOnce(abort);

    const result = await handleAppChatCore(options({ reservation }));

    expect(result.response.status).toBe(499);
    expect(reservation.settle).toHaveBeenCalledWith({ success: false, reason: "abort" });
  });

  it("settlement persistence failure fails closed without replacing the error result", async () => {
    upstreamOk();
    const reservation = { tracked: true, heartbeat: vi.fn(), settle: vi.fn(async () => { throw new Error("db down"); }) };
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    h.handleNonStreamingResponse.mockRejectedValueOnce(new Error("converter exploded"));

    const result = await handleAppChatCore(options({ reservation }));

    expect(result.response.status).toBe(502);
    expect(h.controllers[0].handleError).toHaveBeenCalledTimes(1);
    expect(consoleError).toHaveBeenCalledWith("[QUOTA] reservation settlement failed");
    consoleError.mockRestore();
  });

  it("selected provider accepted live flag: failure records one unknown receipt and marks partial output", async () => {
    upstreamOk();
    h.handleNonStreamingResponse.mockRejectedValueOnce(new Error("converter exploded"));

    const result = await handleAppChatCore(options({ provider: "blackbox-web" }));

    // The dispatch stage flips the flag inside runChatCore; the factory only
    // sees it through the live getter.
    expect(h.factoryInputs[0].getSelectedAccepted()).toBe(true);
    expect(result.success).toBe(false);
    expect(result.upstreamPartialOutput).toBe(true);
    expect(result.response.upstreamPartialOutput).toBe(true);
    const unknown = h.saveRequestUsage.mock.calls.filter(([row]) => row?.meta?.outcome === "unknown");
    expect(unknown).toHaveLength(1);
    expect(unknown[0][0]).toMatchObject({ provider: "blackbox-web", apiKey: null, costStatus: "unknown" });
  });
});
