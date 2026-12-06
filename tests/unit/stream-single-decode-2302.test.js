// Regression for #2302 item 1: a streamed reply is decoded and framed once.
//
// The client bytes used to be decoded and re-framed by every observing stage:
// the empty-terminal guard, the disconnect-aware output tracker and the proxy
// timeline each built their own decoder over the same chunk stream. One
// decode/frame step now owns the client bytes (open-sse/utils/sseFrames.js)
// and the later stages read the frame it parsed.
//
// Stages that touch the same client bytes:
//
//   1. empty-terminal guard (open-sse/utils/emptyStreamTerminal.js) — decodes
//      the client chunk, frames it, and registers the parsed frame for the
//      bytes it forwards.
//   2. disconnect-aware stream (open-sse/utils/streamHandler.js) — reads the
//      registered frame instead of decoding the chunk again, and hands that
//      same frame object to the output tracker and to the client tap.
//   3. proxy timeline (open-sse/handlers/chatCore/timelineFrameObserver.js) —
//      reads the frames carried by the batch the tap received.
//
// The transform stage (open-sse/utils/stream.js) is the only decoder on the
// provider side: it decodes the provider chunk once and forwards the client
// bytes.
//
// This file pins the property and the wire contract it must not change:
//   - every chunk that crosses a stage boundary is decoded exactly once,
//   - the output tracker and the client tap receive the SAME parsed frame,
//   - the client bytes, the usage chunk, the terminal events, the in-band
//     error payload and the request-log counters are unchanged.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../translator/registerAll.js";
import { chatCoreRuntime } from "../../src/sse/services/chatCoreRuntime.js";
import { FORMATS } from "../../open-sse/translator/formats.js";
import {
  createPassthroughStreamWithLogger,
  createSSETransformStreamWithLogger,
} from "../../open-sse/utils/stream.js";
import { createEmptyTerminalGuard } from "../../open-sse/utils/emptyStreamTerminal.js";
import { createDisconnectAwareStream } from "../../open-sse/utils/streamHandler.js";
import { createTerminalTracker } from "../../open-sse/utils/streamTerminal.js";
import { createTimelineFrameObserver } from "../../open-sse/handlers/chatCore/timelineFrameObserver.js";
import { handleStreamingResponse } from "../../open-sse/handlers/chatCore/streamingHandler.js";

const timelineRecords = [];
const timelineBatches = [];
const timelineChunks = [];

// The proxy timeline writes to the request-detail store; the observer behind
// it is the one that has to read the shared frame, so it is kept and only its
// persistence is replaced.
vi.mock("@/lib/usageDb.js", () => ({ saveRequestDetail: vi.fn(() => Promise.resolve()) }));
vi.mock("../../open-sse/handlers/chatCore/proxyTimeline.js", () => ({
  attachClientFrameTap: (_traceId, format) => {
    const observer = createTimelineFrameObserver({ format, onFrame: (frame) => timelineRecords.push(frame) });
    return {
      onClientBytes: (bytes, batch) => { timelineChunks.push(bytes); timelineBatches.push(batch); observer.push(bytes, batch); },
      onClientEnd: (batch) => observer.flush(batch),
      onClientAbort: (batch) => observer.flush(batch),
    };
  },
  finishTrace: vi.fn(),
}));

const encoder = new TextEncoder();
const originalDecode = TextDecoder.prototype.decode;

// One provider chunk per SSE frame: the decode/frame step must see each of
// them exactly once.
const OPENAI_UPSTREAM = [
  'data: {"choices":[{"delta":{"content":"hello"}}]}\n\n',
  'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\n',
  "data: [DONE]\n\n",
];

const CLAUDE_UPSTREAM = [
  'event: message_start\ndata: {"type":"message_start","message":{"id":"msg_1","usage":{"input_tokens":7,"output_tokens":0}}}\n\n',
  'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"hello"}}\n\n',
  'event: message_stop\ndata: {"type":"message_stop"}\n\n',
];

const ERROR_UPSTREAM = [
  'data: {"choices":[{"delta":{"content":"partial"}}]}\n\n',
  'data: {"error":{"message":"upstream exploded","type":"server_error"}}\n\n',
];

// The only values the stream invents on its own are the clock and the ids
// derived from it.
const normalize = (text) => text
  .replace(/"created":\d+/g, '"created":0')
  .replace(/"tokens_per_second":[\d.]+,?/g, "");

/** Decode without going through the spied prototype method. */
const decodeText = (bytes) => originalDecode.call(new TextDecoder(), bytes);

/** Request-log counters with the same accounting the real logger keeps. */
function createRequestLogSpy() {
  const provider = { bytes: 0, chunks: 0 };
  const converted = { bytes: 0, chunks: 0 };
  const record = (state, chunk) => {
    state.bytes += encoder.encode(String(chunk)).byteLength;
    state.chunks += 1;
  };
  return {
    provider,
    converted,
    appendProviderChunk(chunk) { record(provider, chunk); },
    appendConvertedChunk(chunk) { record(converted, chunk); },
    appendOpenAIChunk() {},
    flushStreams() {},
  };
}

/** A stream controller stub: the disconnect-aware stream only needs these. */
function createControllerSpy() {
  return {
    isConnected: () => true,
    handleComplete: vi.fn(),
    handleError: vi.fn(),
    handleDisconnect: vi.fn(),
    handleActivity: vi.fn(),
    abort: vi.fn(),
    signal: undefined,
    startTime: Date.now(),
  };
}

const decodedChunks = [];

beforeEach(() => {
  decodedChunks.length = 0;
  TextDecoder.prototype.decode = function (input, options) {
    if (input?.byteLength) decodedChunks.push(input);
    return originalDecode.call(this, input, options);
  };
});

afterEach(() => {
  TextDecoder.prototype.decode = originalDecode;
  vi.restoreAllMocks();
});

/**
 * Build the production-shaped client pipeline and report what each stage did.
 *
 * @param {object} options
 * @param {string[]} options.upstream Provider frames, one per chunk.
 * @param {string} options.clientFormat Format the client receives.
 * @param {string} options.providerFormat Format the provider speaks.
 * @param {boolean} [options.transform] Run the provider→client transform.
 * @param {boolean} [options.guard] Run the empty-terminal guard.
 * @param {boolean} [options.tracker] Run the client output tracker.
 * @param {boolean} [options.tap] Run the client tap (proxy timeline source).
 * @param {boolean} [options.lineTimeline] Frame the client bytes line by line.
 */
async function runPipeline({
  upstream,
  clientFormat = FORMATS.OPENAI,
  providerFormat = FORMATS.OPENAI,
  transform = true,
  guard = true,
  tracker = true,
  tap = true,
  lineTimeline = false,
  body = {},
} = {}) {
  const reqLogger = createRequestLogSpy();
  const requestLogs = [];
  const runtime = { appendRequestLog: (entry) => { requestLogs.push(entry); return Promise.resolve(); } };

  const source = new ReadableStream({
    start(controller) {
      for (const frame of upstream) controller.enqueue(encoder.encode(frame));
      controller.close();
    },
  });

  let stream = source;
  if (transform) {
    const stage = clientFormat === providerFormat
      ? createPassthroughStreamWithLogger({
        provider: "test-provider", targetFormat: clientFormat,
        model: "test-model", connectionId: "conn-1", body, reqLogger, runtime,
      })
      : createSSETransformStreamWithLogger({
        provider: "test-provider", targetFormat: providerFormat, sourceFormat: clientFormat,
        model: "test-model", connectionId: "conn-1", body, reqLogger, runtime,
      });
    stream = stream.pipeThrough(stage);
  }

  // The chunks that leave the transform and enter the next stage.
  const crossed = [];
  stream = stream.pipeThrough(new TransformStream({
    transform(chunk, controller) {
      crossed.push(chunk);
      controller.enqueue(chunk);
    },
  }));

  if (guard) {
    stream = stream.pipeThrough(createEmptyTerminalGuard(clientFormat, () => false, () => ({ content: "answer" })));
  }

  const tracked = [];
  const realTracker = tracker ? createTerminalTracker(clientFormat) : null;
  const trackerSpy = realTracker
    ? {
      ...realTracker,
      observeParsedClientFrame: (frame) => {
        tracked.push(frame);
        realTracker.observeParsedClientFrame(frame);
      },
    }
    : null;

  const clientChunks = [];
  const batches = [];
  const controller = createControllerSpy();
  const readable = createDisconnectAwareStream(
    { readable: stream },
    controller,
    null,
    trackerSpy,
    tap ? (bytes, batch) => { clientChunks.push(bytes); batches.push(batch); } : null,
    null,
    null,
    null,
    0,
    lineTimeline,
  );

  const bytes = new Uint8Array(await new Response(readable).arrayBuffer());
  return {
    bytes,
    text: decodeText(bytes),
    crossed,
    clientChunks,
    batches,
    tracked,
    controller,
    reqLogger,
    requestLogs,
  };
}

/** The client frames, split on the blank line that ends an SSE frame. */
function clientFrames(text) {
  return normalize(text).split("\n\n").filter((frame) => frame.trim()).map((frame) => {
    const data = frame.split("\n").filter((line) => line.startsWith("data:")).map((line) => line.slice(5).trim()).join("\n");
    return { raw: frame, data, event: frame.split("\n").find((line) => line.startsWith("event:"))?.slice(6).trim() ?? null };
  });
}

describe("single decode of a streamed reply", () => {
  it("decodes each client chunk once and hands the output tracker and the tap the same parsed frame", async () => {
    const run = await runPipeline({ upstream: OPENAI_UPSTREAM });

    // The provider chunk is decoded by the transform, every chunk that leaves
    // it is decoded by the guard, and nothing is decoded twice.
    expect(decodedChunks).toHaveLength(run.crossed.length + OPENAI_UPSTREAM.length);
    expect(decodedChunks.filter((chunk) => run.crossed.includes(chunk))).toHaveLength(run.crossed.length);

    // The bytes that reach the client are the guard's forwarded frames; the
    // disconnect-aware stream reads their parsed frame instead of decoding.
    expect(decodedChunks.filter((chunk) => run.clientChunks.includes(chunk))).toHaveLength(0);

    // The output tracker and the client tap read one and the same frame.
    expect(run.tracked.length).toBeGreaterThan(0);
    const tapped = run.batches.flatMap((batch) => batch.frames);
    expect(tapped.length).toBeGreaterThan(0);
    for (const frame of run.tracked) expect(tapped).toContain(frame);
    for (const frame of tapped) expect(run.tracked).toContain(frame);
  });

  it("decodes each client chunk once when the empty-terminal guard is absent", async () => {
    const run = await runPipeline({ upstream: OPENAI_UPSTREAM, guard: false });

    expect(decodedChunks).toHaveLength(run.crossed.length + OPENAI_UPSTREAM.length);
    expect(decodedChunks.filter((chunk) => run.crossed.includes(chunk))).toHaveLength(run.crossed.length);
    expect(run.tracked.length).toBeGreaterThan(0);
  });

  it("decodes each client chunk once on the line-timeline path", async () => {
    const run = await runPipeline({ upstream: OPENAI_UPSTREAM, lineTimeline: true });

    expect(decodedChunks).toHaveLength(run.crossed.length + OPENAI_UPSTREAM.length);
    expect(decodedChunks.filter((chunk) => run.clientChunks.includes(chunk))).toHaveLength(0);
  });

  it("decodes the provider chunk once and the client chunks once in translate mode", async () => {
    const run = await runPipeline({
      upstream: OPENAI_UPSTREAM,
      clientFormat: FORMATS.CLAUDE,
      providerFormat: FORMATS.OPENAI,
    });

    expect(decodedChunks).toHaveLength(run.crossed.length + OPENAI_UPSTREAM.length);
    expect(decodedChunks.filter((chunk) => run.crossed.includes(chunk))).toHaveLength(run.crossed.length);
  });
});

describe("client bytes, usage and terminal events", () => {
  it("keeps the OpenAI passthrough bytes, the usage chunk and the [DONE] terminal", async () => {
    const run = await runPipeline({ upstream: OPENAI_UPSTREAM });

    expect(normalize(run.text)).toBe([
      'data: {"choices":[{"delta":{"content":"hello"}}],"object":"chat.completion.chunk","created":0}',
      "",
      'data: {"choices":[{"delta":{},"finish_reason":"stop"}],"object":"chat.completion.chunk","created":0,"usage":{"prompt_tokens":2001,"completion_tokens":1,"total_tokens":2002,"estimated":true}}',
      "",
      "data: [DONE]",
      "",
      "",
    ].join("\n"));

    expect(clientFrames(run.text).map((frame) => frame.data)).toEqual([
      '{"choices":[{"delta":{"content":"hello"}}],"object":"chat.completion.chunk","created":0}',
      '{"choices":[{"delta":{},"finish_reason":"stop"}],"object":"chat.completion.chunk","created":0,"usage":{"prompt_tokens":2001,"completion_tokens":1,"total_tokens":2002,"estimated":true}}',
      "[DONE]",
    ]);
    expect(run.controller.handleComplete).toHaveBeenCalledTimes(1);
    expect(run.controller.handleError).not.toHaveBeenCalled();
  });

  it("keeps the Claude terminal events and their usage", async () => {
    const run = await runPipeline({
      upstream: CLAUDE_UPSTREAM,
      clientFormat: FORMATS.CLAUDE,
      providerFormat: FORMATS.CLAUDE,
    });

    const frames = clientFrames(run.text);
    expect(frames.map((frame) => frame.event)).toEqual([
      "message_start",
      "content_block_delta",
      "message_stop",
    ]);
    expect(frames[1].data).toContain('"text":"hello"');
    expect(run.controller.handleComplete).toHaveBeenCalledTimes(1);
    expect(run.controller.handleError).not.toHaveBeenCalled();
  });

  it("keeps the in-band error payload on the wire", async () => {
    const run = await runPipeline({ upstream: ERROR_UPSTREAM });

    expect(run.text).toContain('"error":{"message":"upstream exploded","type":"server_error"}');
    expect(clientFrames(run.text).map((frame) => frame.data)).toEqual([
      '{"choices":[{"delta":{"content":"partial"}}],"object":"chat.completion.chunk","created":0}',
      '{"error":{"message":"upstream exploded","type":"server_error"}}',
    ]);
  });
});

describe("request-log counters", () => {
  it("counts the provider and the converted stream exactly once per chunk", async () => {
    const run = await runPipeline({ upstream: OPENAI_UPSTREAM });

    // One provider chunk per frame; one converted chunk per emitted line.
    expect(run.reqLogger.provider.chunks).toBe(OPENAI_UPSTREAM.length);
    expect(run.reqLogger.provider.bytes).toBe(OPENAI_UPSTREAM.reduce((total, frame) => total + encoder.encode(frame).byteLength, 0));
    expect(run.reqLogger.converted.chunks).toBe(6);
    expect(run.reqLogger.converted.bytes).toBe(run.text.length);
    expect(run.requestLogs).toHaveLength(0);
  });
});

describe("the wired chat pipeline", () => {
  it("decodes the provider chunk and the client chunks once, and keeps the client bytes", async () => {
    timelineRecords.length = 0;
    timelineBatches.length = 0;
    timelineChunks.length = 0;

    const providerResponse = new Response(OPENAI_UPSTREAM.join(""), {
      headers: { "content-type": "text/event-stream" },
    });
    const streamController = {
      isConnected: () => true,
      handleComplete: vi.fn(),
      handleError: vi.fn(),
      handleDisconnect: vi.fn(),
      handleActivity: vi.fn(),
      abort: vi.fn(),
      signal: undefined,
      startTime: Date.now(),
    };

    const result = await handleStreamingResponse({
      runtime: chatCoreRuntime,
      providerResponse,
      provider: "test-provider",
      model: "test-model",
      sourceFormat: FORMATS.OPENAI,
      targetFormat: FORMATS.OPENAI,
      body: { messages: [] },
      stream: true,
      requestStartTime: Date.now(),
      streamController,
      traceId: "trace-single-decode",
    });
    const bytes = new Uint8Array(await result.response.arrayBuffer());
    const text = decodeText(bytes);

    // The provider chunk is decoded by the transform and every chunk that
    // leaves it is decoded by the guard; no chunk is decoded twice.
    expect(new Set(decodedChunks).size).toBe(decodedChunks.length);

    // The client frames are the guard's forwarded bytes; the disconnect-aware
    // stream reads their parsed frame instead of decoding them again.
    expect(timelineChunks.length).toBeGreaterThan(0);
    expect(decodedChunks.filter((chunk) => timelineChunks.includes(chunk))).toHaveLength(0);

    expect(normalize(text)).toContain('"delta":{"content":"hello"}');
    expect(normalize(text)).toContain("data: [DONE]");
    expect(timelineRecords).toContain("data: [DONE]");
    expect(streamController.handleError).not.toHaveBeenCalled();
  });
});
