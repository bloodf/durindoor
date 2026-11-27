// Issue #2702 (OmniRoute PR #21336, "native Claude" usage accounting):
// an Anthropic `message_start` frame carries `output_tokens: 1` before any
// output exists. That number is a PLACEHOLDER, not a measurement: the real
// cumulative output arrives in a later `message_delta` receipt.
//
// This file reproduces the placeholder handling end to end through the real
// Claude stream transform (`buildTransformStream` -> Claude passthrough /
// Claude->OpenAI translation), the real stream finalizer
// (`buildOnStreamComplete`) and the captured persistence callback
// (`saveRequestUsage`, mocked at the `@/lib/usageDb.js` boundary). No product
// code is changed here.
//
// Established with the current tree (see
// internal/docs/port-reports/review-claude-output-placeholder.md):
//
//   native Claude client path (Claude -> Claude, passthrough)
//     80 observed chars, no receipt   -> persisted output 20   (estimate)
//     no content, no receipt          -> persisted output 1    (placeholder)
//     explicit final receipt 0        -> persisted output 0    (authoritative)
//     explicit final receipt 5        -> persisted output 5    (authoritative)
//     interrupted snapshot            -> snapshot output 20    (estimate)
//
//   OpenAI client path (Claude upstream -> OpenAI client, translated)
//     80 observed chars, no receipt   -> persisted output 1    (placeholder)
//     explicit final receipt 0 / 5    -> persisted output 0 / 5 (authoritative)
//
// A positive provider measurement is authoritative: only the `message_start`
// placeholder is provisional. The failing expectations below are limited to
// the placeholder cases that are demonstrated to persist today.
import { describe, it, expect, vi, beforeEach } from "vitest";

import "../translator/registerAll.js";

vi.mock("@/lib/usageDb.js", () => ({
  trackPendingRequest: vi.fn(async () => {}),
  appendRequestLog: vi.fn(async () => {}),
  saveRequestDetail: vi.fn(async () => {}),
  saveRequestUsage: vi.fn(async () => {}),
}));

const { buildOnStreamComplete, buildTransformStream } = await import("../../open-sse/handlers/chatCore/streamingHandler.js");
const { saveRequestUsage } = await import("@/lib/usageDb.js");
const { FORMATS } = await import("../../open-sse/translator/formats.js");

// A real Anthropic Messages stream: `message_start` carries the input/cache
// counters plus the placeholder output count, `message_delta` carries the
// authoritative cumulative output receipt.
const START = {
  type: "message_start",
  message: {
    id: "msg_2702",
    type: "message",
    role: "assistant",
    model: "claude-probe",
    content: [],
    stop_reason: null,
    stop_sequence: null,
    usage: { input_tokens: 10, output_tokens: 1, cache_read_input_tokens: 2, cache_creation_input_tokens: 3 },
  },
};
const BLOCK_START = { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } };
// 80 observed characters: 80 / 4 = 20 estimated output tokens.
const TEXT = { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "x".repeat(80) } };
const BLOCK_STOP = { type: "content_block_stop", index: 0 };
const STOP = { type: "message_stop" };
const receipt = (output_tokens) => ({
  type: "message_delta",
  delta: { stop_reason: "end_turn", stop_sequence: null },
  usage: { output_tokens },
});

const frame = (event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;

const CONTEXT = {
  provider: "anthropic",
  model: "claude-probe",
  connectionId: "connection-12345678",
  requestStartTime: Date.now(),
  body: { model: "claude-probe", messages: [{ role: "user", content: "hi" }] },
  stream: true,
  clientRawRequest: { endpoint: "/v1/messages" },
};

beforeEach(() => {
  saveRequestUsage.mockClear();
});

/**
 * Drive the real Claude stream transform and finalizer, then return the usage
 * row the persistence callback received.
 */
async function persistedTokens(targetFormat, events) {
  const { onStreamComplete } = buildOnStreamComplete(CONTEXT);
  const { stream } = buildTransformStream({
    provider: "anthropic",
    sourceFormat: FORMATS.CLAUDE,
    targetFormat,
    userAgent: "claude-probe",
    model: CONTEXT.model,
    connectionId: CONTEXT.connectionId,
    body: CONTEXT.body,
    onStreamComplete,
  });
  const payload = events.map(frame).join("");
  const input = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(payload));
      controller.close();
    },
  });
  await new Response(input.pipeThrough(stream)).text();
  expect(saveRequestUsage).toHaveBeenCalledTimes(1);
  return saveRequestUsage.mock.calls[0][0].tokens;
}

describe("Claude stream: message_start output placeholder (#2702)", () => {
  describe("native Claude client path (Claude -> Claude)", () => {
    it("persists the observed-content estimate when no final receipt arrives", async () => {
      const tokens = await persistedTokens(FORMATS.CLAUDE, [START, BLOCK_START, TEXT, BLOCK_STOP, STOP]);
      // 80 observed characters estimate 20 output tokens; the placeholder is gone.
      expect(tokens).toMatchObject({
        prompt_tokens: 15,
        completion_tokens: 20,
        cached_tokens: 2,
        cache_creation_input_tokens: 3,
      });
    });

    it("persists the authoritative final output receipt (0) and keeps the input and cache counters", async () => {
      const tokens = await persistedTokens(FORMATS.CLAUDE, [START, BLOCK_START, TEXT, BLOCK_STOP, receipt(0), STOP]);
      // An explicit zero is a measurement, not a missing receipt.
      expect(tokens).toMatchObject({
        prompt_tokens: 15,
        completion_tokens: 0,
        cached_tokens: 2,
        cache_creation_input_tokens: 3,
      });
    });

    it("persists the authoritative final output receipt (5) and keeps the input and cache counters", async () => {
      const tokens = await persistedTokens(FORMATS.CLAUDE, [START, BLOCK_START, TEXT, BLOCK_STOP, receipt(5), STOP]);
      // A positive provider measurement is authoritative, not a placeholder.
      expect(tokens).toMatchObject({
        prompt_tokens: 15,
        completion_tokens: 5,
        cached_tokens: 2,
        cache_creation_input_tokens: 3,
      });
    });

    it.fails("does not persist the message_start placeholder as measured output without content or a receipt", async () => {
      const tokens = await persistedTokens(FORMATS.CLAUDE, [START, STOP]);
      // Today this persists completion_tokens 1: the `message_start` placeholder.
      // With no content observed and no final receipt, the output count is unknown.
      expect(tokens.completion_tokens).toBeNull();
    });

    it("keeps the observed-content estimate in an interrupted snapshot", async () => {
      const { stream } = buildTransformStream({
        provider: "anthropic",
        sourceFormat: FORMATS.CLAUDE,
        targetFormat: FORMATS.CLAUDE,
        userAgent: "claude-probe",
        model: CONTEXT.model,
        connectionId: CONTEXT.connectionId,
        body: CONTEXT.body,
        onStreamComplete: vi.fn(),
      });
      const payload = [START, BLOCK_START, TEXT, BLOCK_STOP].map(frame).join("");
      const input = new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(payload));
        },
      });
      const reader = input.pipeThrough(stream).getReader();
      await reader.read();
      // The interrupted path refreshes the placeholder to the observed estimate.
      expect(stream.getStreamSnapshot().usage).toMatchObject({
        prompt_tokens: 10,
        completion_tokens: 20,
        cache_read_input_tokens: 2,
        cache_creation_input_tokens: 3,
      });
      void reader.cancel();
    });
  });

  describe("OpenAI client path (Claude upstream -> OpenAI client)", () => {
    it.fails("does not persist the message_start placeholder when content was observed", async () => {
      const tokens = await persistedTokens(FORMATS.OPENAI, [START, BLOCK_START, TEXT, BLOCK_STOP, STOP]);
      // Today this persists completion_tokens 1 even though 80 characters
      // arrived; the translated finalizer does not refresh the placeholder.
      expect(tokens.completion_tokens).toBe(20);
    });

    it.each([0, 5])("persists the authoritative final output receipt (%i)", async (output_tokens) => {
      const tokens = await persistedTokens(FORMATS.OPENAI, [START, BLOCK_START, TEXT, BLOCK_STOP, receipt(output_tokens), STOP]);
      expect(tokens.completion_tokens).toBe(output_tokens);
    });
  });
});
