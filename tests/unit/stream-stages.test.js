// Direct unit coverage for the createSSEStream stages in
// open-sse/utils/streamStages/. Each case calls an exported stage function with
// a hand-built per-request context, so the stage's own contract is asserted
// without a transform stream: the bytes it enqueues and the context values it
// mutates.
//
// The context doubles the collaborators stream.js normally injects
// (recordCompletionData, upstreamTerminal, the translator state and so on).
// Wire expectations are the bytes the pinned characterization snapshot
// (stream-mode-stages.test.js) records for the same frames.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../translator/registerAll.js";
import { FORMATS } from "../../open-sse/translator/formats.js";
import { initState } from "../../open-sse/translator/index.js";
import { processPassthroughLine } from "../../open-sse/utils/streamStages/passthrough.js";
import { processTranslateLine } from "../../open-sse/utils/streamStages/translate.js";

// The translator mints ids from the clock, so it is pinned like the
// characterization test pins it.
const FIXED_NOW = 1_700_000_000_000;
const decoder = new TextDecoder();

const DATA_LINE = `data: {"id":"chatcmpl-stage-1","object":"chat.completion.chunk","created":1700000000,"model":"gpt-test","choices":[{"index":0,"delta":{"role":"assistant","content":"Hello 🌲"},"finish_reason":null}]}`;
const TERMINAL_LINE = "data: [DONE]";
const ERROR_LINE = `data: {"error":{"message":"upstream refused","type":"server_error","code":"refusal"}}`;
// A finish chunk with no usage: OpenAI Chat -> Claude defers it so a trailing
// usage-only frame can still populate the terminal.
const DEFERRED_FINISH_LINE = `data: {"id":"chatcmpl-stage-1","object":"chat.completion.chunk","created":1700000000,"model":"gpt-test","choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}`;

const wireOf = (controller) => controller.enqueue.mock.calls.map(([chunk]) => decoder.decode(chunk)).join("");

const makeController = () => ({ enqueue: vi.fn(), error: vi.fn() });

/** Every collaborator the stages read, with the per-request state they own. */
function makeContext(overrides = {}) {
  const controller = makeController();
  const ctx = {
    mode: "passthrough",
    targetFormat: FORMATS.OPENAI,
    sourceFormat: null,
    provider: "openai",
    reqLogger: { appendConvertedChunk: vi.fn(), appendOpenAIChunk: vi.fn(), appendProviderChunk: vi.fn() },
    toolNameMap: null,
    claudeCloaked: false,
    model: "gpt-test",
    connectionId: "conn-stage",
    body: { model: "gpt-test", messages: [{ role: "user", content: "hi" }] },
    providerBody: null,
    apiKey: null,
    nativeGemini: false,
    runtime: { appendRequestLog: vi.fn(() => Promise.resolve()) },
    onStreamComplete: vi.fn(),
    errorSecrets: [],
    filterEmptyOpenAIFrames: true,
    responsesPassthrough: false,
    filterProviderKeepalive: false,
    backfillResponsesOutput: null,
    responsesReplay: { isReplay: () => false },
    minimaxThinkingState: null,
    extractInlineThinking: false,
    sanitizeMinimaxThinking: false,
    omitStreamReasoning: false,
    dropUnrequestedUsageChunk: false,
    openedToolCalls: new Set(),
    passthroughFinishedChoices: new Set(),
    inlineThinkingStates: new Map(),
    toolCallNames: new Set(),
    state: null,
    upstreamTerminal: { observe: vi.fn(), fail: vi.fn(), finalize: vi.fn(), outcome: null },

    // Values a stage reassigns.
    buffer: "",
    pendingSSEFields: "",
    sseFrameHasData: false,
    sseFrameHasComment: false,
    keepaliveCandidate: [],
    keepaliveFrameStart: true,
    usage: null,
    pendingUsageEstimate: false,
    usageChunkMeta: {},
    totalContentLength: 0,
    ttftAt: null,
    hadToolCalls: false,
    claudeOutputChars: 0,
    sseEmittedCount: 0,
    onStreamCompleteFired: false,
    currentOpenAIResponsesEvent: null,
    currentUpstreamEvent: null,
    openAIResponsesTerminalSeen: false,
    responsesLifecycleTerminalForwarded: false,
    openAIResponsesDoneSent: false,
    streamDoneSent: false,
    dataFrameOpen: false,
    openAIOutputSeen: false,
    claudeTerminalSeen: false,
    upstreamErrorForwarded: false,
    streamErrorPayload: null,
    inlineThinkingChunkMeta: null,
    completionFlushTimer: null,
    pendingClaudeFinish: null,
    releasingClaudeFinish: false,
    measuredChatUsage: null,

    // Helpers stream.js injects.
    recordCompletionData: vi.fn(),
    getAccumulatedCompletion: () => ({ content: "", thinking: "" }),
    appendContent: vi.fn(),
    appendThinking: vi.fn(),
    accumulateClaudeText: vi.fn(),
    estimateStreamUsage: vi.fn(() => ({ prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 })),
    withTps: (usage) => usage,
    completionSummary: vi.fn(),
    projectClaudeOutput: (usage) => usage,
    finalizeTranslatedStream: vi.fn(),
    flushPendingResponsesCompletion: vi.fn(),
    projectResponsesTerminalMargin: (item) => item,
    observeBufferedUpstream: vi.fn(() => null),
    holdSplitData: vi.fn(),
    processLines: vi.fn(),
    selectKeepaliveLines: (lines) => lines,
    emitPendingUsageEstimate: vi.fn(),
    flushInlineThinkingStates: vi.fn(() => ""),
    getInlineThinkingState: vi.fn(),
    appendInlineThinkingReasoning: vi.fn(),
    trackInlineThinkingReasoning: vi.fn(),
    normalizeNativeReasoningAfterInline: (choiceState, value) => value,
    maskedGatewayErrorEnvelope: () => null,
    // The real normalizer only folds typed content arrays and drops a repeated
    // terminal choice; neither applies to the frames used here.
    normalizeOpenAIPassthroughChunk: () => ({ changed: false, keep: true }),
    isOpenAITokenLimitFrame: () => false,
    clearCompletionFlushTimer: vi.fn(),
    ...overrides,
  };
  return { ctx, controller };
}

/** The translator state createSSEStream builds for an OpenAI provider / Claude client. */
function translateState(body) {
  return {
    ...initState(FORMATS.CLAUDE, body),
    requestedModel: "gpt-test",
    searchEnabled: false,
    provider: "openai",
    toolNameMap: null,
    clientTools: null,
    providerBody: null,
    model: "gpt-test",
    dsmlModel: "gpt-test",
    signatureNamespace: "conn-stage",
    sessionId: null,
  };
}

const runPassthrough = (line, overrides) => {
  const { ctx, controller } = makeContext(overrides);
  processPassthroughLine(ctx, line, line.trim(), true, controller);
  return { ctx, controller, wire: wireOf(controller) };
};

const runTranslate = (line, overrides = {}) => {
  const { ctx, controller } = makeContext({
    mode: "translate",
    sourceFormat: FORMATS.CLAUDE,
    body: { model: "gpt-test", max_tokens: 100, messages: [{ role: "user", content: "hi" }] },
    state: translateState({ model: "gpt-test", max_tokens: 100, messages: [{ role: "user", content: "hi" }] }),
    ...overrides,
  });
  processTranslateLine(ctx, line, line.trim(), true, [line], 0, controller);
  return { ctx, controller, wire: wireOf(controller) };
};

describe("streamStages passthrough line stage", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(FIXED_NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("forwards a data line unchanged and opens its frame", () => {
    const { ctx, controller, wire } = runPassthrough(DATA_LINE);

    expect(wire).toBe(`${DATA_LINE}\n`);
    expect(ctx.reqLogger.appendConvertedChunk).toHaveBeenCalledWith(`${DATA_LINE}\n`);
    // The frame now carries data, so the blank line that ends it is forwarded.
    expect(ctx.sseFrameHasData).toBe(true);
    expect(ctx.dataFrameOpen).toBe(true);
    expect(ctx.currentUpstreamEvent).toBeNull();
    expect(ctx.streamDoneSent).toBe(false);
    expect(ctx.upstreamTerminal.observe).toHaveBeenCalledWith({ chunk: expect.objectContaining({ id: "chatcmpl-stage-1" }), eventName: null });
    // Accounting runs once for the summary and once for content.
    expect(ctx.recordCompletionData).toHaveBeenCalledTimes(2);
    expect(ctx.recordCompletionData).toHaveBeenLastCalledWith(expect.any(Object), { summary: false, trackUsage: false, content: true });
  });

  it("emits the terminator once and settles the stream on the terminal line", () => {
    const { ctx, controller, wire } = runPassthrough(TERMINAL_LINE);

    expect(wire).toBe("data: [DONE]\n");
    expect(ctx.streamDoneSent).toBe(true);
    expect(ctx.sseFrameHasData).toBe(true);
    expect(ctx.dataFrameOpen).toBe(true);
    expect(ctx.upstreamTerminal.observe).toHaveBeenCalledWith({ rawDone: true, eventName: null });
    // Inline-thinking and usage-estimate tails are settled before the sentinel.
    expect(ctx.flushInlineThinkingStates).toHaveBeenCalledTimes(1);
    expect(ctx.emitPendingUsageEstimate).toHaveBeenCalledWith(controller);
  });

  it("does not repeat a terminator it already sent", () => {
    const { ctx, wire } = runPassthrough(TERMINAL_LINE, { streamDoneSent: true });

    expect(wire).toBe("");
    expect(ctx.streamDoneSent).toBe(true);
    expect(ctx.upstreamTerminal.observe).not.toHaveBeenCalled();
  });

  it("re-serializes an error frame and records the raw upstream error", () => {
    const { ctx, wire } = runPassthrough(ERROR_LINE);

    expect(wire).toBe(`${ERROR_LINE}\n`);
    expect(ctx.streamErrorPayload).toEqual({ message: "upstream refused", type: "server_error", code: "refusal" });
    expect(ctx.dataFrameOpen).toBe(true);
    expect(ctx.sseFrameHasData).toBe(true);
    expect(ctx.streamDoneSent).toBe(false);
    expect(ctx.upstreamTerminal.observe).toHaveBeenCalledWith({ chunk: expect.objectContaining({ error: expect.any(Object) }), eventName: null });
  });
});

describe("streamStages translate line stage", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(FIXED_NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("translates a data line into the client's frames and counts the output", () => {
    const { ctx, wire } = runTranslate(DATA_LINE);

    expect(wire).toBe([
      `event: message_start\ndata: {"type":"message_start","message":{"id":"msg_1700000000000","type":"message","role":"assistant","model":"gpt-test","content":[],"stop_reason":null,"stop_sequence":null,"usage":{"input_tokens":0,"output_tokens":0}}}\n\n`,
      `event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}\n\n`,
      `event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Hello 🌲"}}\n\n`,
    ].join(""));
    expect(ctx.sseEmittedCount).toBe(3);
    expect(ctx.totalContentLength).toBe("Hello 🌲".length);
    expect(ctx.appendContent).toHaveBeenCalledWith("Hello 🌲");
    expect(ctx.currentUpstreamEvent).toBeNull();
    expect(ctx.currentOpenAIResponsesEvent).toBeNull();
    expect(ctx.streamDoneSent).toBe(false);
    expect(ctx.upstreamTerminal.observe).toHaveBeenCalledWith({ chunk: expect.objectContaining({ id: "chatcmpl-stage-1" }), eventName: null, rawDone: false });
  });

  it("swallows the upstream sentinel and marks the stream terminated", () => {
    const { ctx, controller, wire } = runTranslate(TERMINAL_LINE);

    expect(wire).toBe("");
    expect(ctx.streamDoneSent).toBe(true);
    expect(ctx.openAIResponsesDoneSent).toBe(false);
    expect(ctx.flushPendingResponsesCompletion).toHaveBeenCalledWith(controller);
    expect(ctx.upstreamTerminal.observe).toHaveBeenCalledWith({ chunk: expect.objectContaining({ done: true }), eventName: null, rawDone: true });
  });

  it("defers a finish chunk that carries no usage", () => {
    const { ctx, wire } = runTranslate(DEFERRED_FINISH_LINE);

    expect(wire).toBe("");
    expect(ctx.pendingClaudeFinish).toEqual(expect.objectContaining({ id: "chatcmpl-stage-1" }));
    expect(ctx.completionFlushTimer).not.toBeNull();
    expect(ctx.recordCompletionData).not.toHaveBeenCalled();
  });

  it("ends an error line with the client's error terminal", () => {
    const { ctx, wire } = runTranslate(ERROR_LINE);

    expect(wire).toBe(`event: error\ndata: {"type":"error","error":{"message":"upstream refused","type":"server_error","code":"refusal"}}\n\n`);
    expect(ctx.upstreamErrorForwarded).toBe(true);
    expect(ctx.streamDoneSent).toBe(true);
    expect(ctx.streamErrorPayload).toEqual({ message: "upstream refused", type: "server_error", code: "refusal" });
    expect(ctx.clearCompletionFlushTimer).toHaveBeenCalledTimes(1);
    expect(ctx.reqLogger.appendConvertedChunk).toHaveBeenCalledWith(wire);
  });
});
