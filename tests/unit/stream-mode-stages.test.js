// Wire-level characterization of open-sse/utils/stream.js.
//
// The snapshot pins the bytes createSSEStream emits, the runtime request-log
// entries it records and the completion-callback arguments it hands back, for
// every stream mode the gateway supports. It exists so a later structural
// split of stream.js can prove it changed nothing on the wire.
//
// Nothing here normalizes the output: only the clock and the ids derived from
// it are pinned, because those are the only intrinsically time/random values
// the stream invents.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../translator/registerAll.js";
import { FORMATS } from "../../open-sse/translator/formats.js";
import {
  createPassthroughStreamWithLogger,
  createSSEStream,
  createSSETransformStreamWithLogger,
} from "../../open-sse/utils/stream.js";

const db = vi.hoisted(() => ({
  appendRequestLog: vi.fn(() => Promise.resolve()),
  trackPendingRequest: vi.fn(),
}));
vi.mock("@/lib/usageDb.js", () => db);

const runtime = { appendRequestLog: db.appendRequestLog };

// Map the old positional test-call arguments (index -> name per the former
// signature) onto the factory's options object; unset ones keep their defaults.
const POSITIONAL_FIELDS = {
  13: ["provider", "reqLogger", "toolNameMap", "model", "connectionId", "body", "onStreamComplete", "apiKey", "targetFormat", "onCoherentTerminal", "providerBody", "claudeCloaked", "credentials"],
  16: ["targetFormat", "sourceFormat", "provider", "reqLogger", "toolNameMap", "model", "connectionId", "body", "onStreamComplete", "apiKey", "claudeClassifierCompat", "onCoherentTerminal", "providerBody", "credentials", "claudeCloaked", "nativeGemini"]
};
const withRuntime = (factory, position) => (...args) =>
  factory({ ...Object.fromEntries(POSITIONAL_FIELDS[position].map((name, index) => [name, args[index]])), runtime: runtime });
const passthroughStream = withRuntime(createPassthroughStreamWithLogger, 13);
const translateStream = withRuntime(createSSETransformStreamWithLogger, 16);

// Frozen clock: every timestamp and every id the stream derives from one is pinned.
const FIXED_NOW = 1_700_000_000_000;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

// Byte chunk sizes that land mid-line and mid-UTF-8. They are deliberately not
// aligned with the fixtures' line lengths or character widths.
const CHUNK_SIZES = [1, 4, 2, 7, 3, 11, 5, 1, 9, 2, 13, 6];

/** Whether a byte continues a multi-byte UTF-8 sequence. */
const isContinuationByte = (byte) => (byte & 0xc0) === 0x80;

/** Byte length of the UTF-8 sequence that starts with this byte. */
function utf8SequenceLength(byte) {
  if ((byte & 0x80) === 0) return 1;
  if ((byte & 0xe0) === 0xc0) return 2;
  if ((byte & 0xf0) === 0xe0) return 3;
  if ((byte & 0xf8) === 0xf0) return 4;
  return 1;
}

/**
 * Size of the next chunk. Multi-byte characters are always cut apart, so the
 * decoder has to stitch them back together across chunk boundaries.
 */
function nextChunkSize(bytes, offset, index) {
  // Inside a multi-byte character: take one byte at a time.
  if (offset > 0 && isContinuationByte(bytes[offset])) return 1;
  const pattern = CHUNK_SIZES[index % CHUNK_SIZES.length];
  const characterLength = utf8SequenceLength(bytes[offset]);
  // A chunk that starts on a multi-byte character ends inside it.
  const size = characterLength > 1 ? Math.min(pattern, characterLength - 1) : pattern;
  // A chunk never carries the first byte of a multi-byte character: it stops
  // right before one, so the next chunk starts on it and splits it.
  for (let step = 1; step <= size; step += 1) {
    const candidate = offset + step;
    if (candidate >= bytes.length) break;
    if (utf8SequenceLength(bytes[candidate]) > 1) return step;
  }
  return size;
}

/** Split a payload into byte chunks that cut lines and characters apart. */
function byteChunks(text) {
  const bytes = encoder.encode(text);
  const chunks = [];
  let offset = 0;
  let index = 0;
  while (offset < bytes.length) {
    const size = nextChunkSize(bytes, offset, index);
    chunks.push(bytes.slice(offset, offset + size));
    offset += size;
    index += 1;
  }
  return chunks;
}

/** How many chunk boundaries fall inside a multi-byte UTF-8 sequence. */
function midUtf8BoundaryCount(text) {
  const bytes = encoder.encode(text);
  let offset = 0;
  let index = 0;
  let count = 0;
  while (offset < bytes.length) {
    const size = nextChunkSize(bytes, offset, index);
    const next = offset + size;
    if (next < bytes.length && isContinuationByte(bytes[next])) count += 1;
    offset = next;
    index += 1;
  }
  return count;
}

/** Build an SSE payload from raw frames; every frame ends with a blank line. */
const sse = (frames) => frames.map((frame) => `${frame}\n\n`).join("");

/** Feed a payload through a transform as awkward byte chunks and collect the wire bytes. */
async function drive(transform, text) {
  // Every fixture has to be cut mid-character, or the case would not exercise
  // the decoder stitching a split UTF-8 sequence back together.
  expect(midUtf8BoundaryCount(text)).toBeGreaterThan(0);
  const source = new ReadableStream({
    start(controller) {
      for (const chunk of byteChunks(text)) controller.enqueue(chunk);
      controller.close();
    },
  });
  const output = [];
  let error = null;
  try {
    const reader = source.pipeThrough(transform).getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      output.push(decoder.decode(value, { stream: true }));
    }
  } catch (caught) {
    error = caught;
  }
  output.push(decoder.decode());
  return { output: output.join(""), error };
}

/** Everything the stream tells the host: wire bytes, request log and callbacks. */
function observation(result, onStreamComplete, onCoherentTerminal) {
  return {
    output: result.output,
    requestLog: db.appendRequestLog.mock.calls.map(([entry]) => entry),
    streamComplete: onStreamComplete.mock.calls,
    coherentTerminal: onCoherentTerminal.mock.calls,
    error: result.error
      ? { name: result.error.name, message: result.error.message, code: result.error.code }
      : null,
  };
}

const OPENAI_CHAT_STREAM = sse([
  `data: {"id":"chatcmpl-char-1","object":"chat.completion.chunk","created":1700000000,"model":"gpt-test","choices":[{"index":0,"delta":{"role":"assistant","content":"Hel"},"finish_reason":null}]}`,
  `data: {"id":"chatcmpl-char-1","object":"chat.completion.chunk","created":1700000000,"model":"gpt-test","choices":[{"index":0,"delta":{"content":"lo 🌲"},"finish_reason":null}]}`,
  `data: {"id":"chatcmpl-char-1","object":"chat.completion.chunk","created":1700000000,"model":"gpt-test","choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"call_char_1","type":"function","function":{"name":"get_weather","arguments":"{\\"city\\":"}}]},"finish_reason":null}]}`,
  `data: {"id":"chatcmpl-char-1","object":"chat.completion.chunk","created":1700000000,"model":"gpt-test","choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"function":{"arguments":"\\"Paris\\"}"}}]},"finish_reason":null}]}`,
  `data: {"id":"chatcmpl-char-1","object":"chat.completion.chunk","created":1700000000,"model":"gpt-test","choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}`,
  `data: {"id":"chatcmpl-char-1","object":"chat.completion.chunk","created":1700000000,"model":"gpt-test","choices":[],"usage":{"prompt_tokens":10,"completion_tokens":5,"total_tokens":15}}`,
  "data: [DONE]",
]);

const OPENAI_EMPTY_FRAMES_STREAM = sse([
  // A frame that carries only a field line has no payload: it is dropped whole.
  "id: chatcmpl-char-2",
  // A field line in front of a real payload belongs to that payload's frame.
  `data: {"id":"chatcmpl-char-2","object":"chat.completion.chunk","created":1700000000,"model":"gpt-test","choices":[{"index":0,"delta":{"content":"kept 🌲"},"finish_reason":null}]}`,
  // Another field-only frame, dropped whole.
  "event: only-a-label",
  // A comment frame is relayed so idle upstreams do not stall a proxy.
  ": keepalive",
  // Another field-only frame, dropped whole.
  "retry: 500",
  `data: {"id":"chatcmpl-char-2","object":"chat.completion.chunk","created":1700000000,"model":"gpt-test","choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}`,
  // A provider keepalive block (label plus empty payload) is dropped whole.
  "event: keepalive",
  "data: ",
  "data: [DONE]",
]);

const CLAUDE_STREAM = sse([
  `event: message_start\ndata: {"type":"message_start","message":{"id":"msg_char_1","type":"message","role":"assistant","model":"claude-test","content":[],"stop_reason":null,"usage":{"input_tokens":10,"output_tokens":1}}}`,
  `event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}`,
  `event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Hi 🌲"}}`,
  `event: content_block_stop\ndata: {"type":"content_block_stop","index":0}`,
  `event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn","stop_sequence":null},"usage":{"output_tokens":5}}`,
  `event: message_stop\ndata: {"type":"message_stop"}`,
]);

const CLAUDE_NO_USAGE_STREAM = sse([
  `event: message_start\ndata: {"type":"message_start","message":{"id":"msg_char_2","type":"message","role":"assistant","model":"claude-test","content":[],"stop_reason":null}}`,
  `event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}`,
  `event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Hi 🌲"}}`,
  `event: content_block_stop\ndata: {"type":"content_block_stop","index":0}`,
  `event: message_stop\ndata: {"type":"message_stop"}`,
]);

const RESPONSES_STREAM = sse([
  `event: response.created\ndata: {"type":"response.created","response":{"id":"resp_char_1","object":"response","created_at":1700000000,"status":"in_progress","model":"gpt-test","output":[]},"sequence_number":0}`,
  `event: response.output_text.delta\ndata: {"type":"response.output_text.delta","delta":"Hello 🌲","sequence_number":1}`,
  `event: response.completed\ndata: {"type":"response.completed","response":{"id":"resp_char_1","object":"response","created_at":1700000000,"status":"completed","model":"gpt-test","output":[{"type":"message","role":"assistant","content":[{"type":"output_text","text":"Hello 🌲"}]}],"usage":{"input_tokens":10,"output_tokens":5,"total_tokens":15}},"sequence_number":2}`,
]);

const MINIMAX_THINKING_STREAM = sse([
  `data: {"id":"chatcmpl-mm-1","object":"chat.completion.chunk","created":1700000000,"model":"MiniMax-M3","choices":[{"index":0,"delta":{"content":"<think>"},"finish_reason":null}]}`,
  `data: {"id":"chatcmpl-mm-1","object":"chat.completion.chunk","created":1700000000,"model":"MiniMax-M3","choices":[{"index":0,"delta":{"content":"weighing 🌲"},"finish_reason":null}]}`,
  `data: {"id":"chatcmpl-mm-1","object":"chat.completion.chunk","created":1700000000,"model":"MiniMax-M3","choices":[{"index":0,"delta":{"content":"</think>"},"finish_reason":null}]}`,
  `data: {"id":"chatcmpl-mm-1","object":"chat.completion.chunk","created":1700000000,"model":"MiniMax-M3","choices":[{"index":0,"delta":{"content":"answer"},"finish_reason":null}]}`,
  `data: {"id":"chatcmpl-mm-1","object":"chat.completion.chunk","created":1700000000,"model":"MiniMax-M3","choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}`,
  "data: [DONE]",
]);

const OPENAI_SOURCE_STREAM = sse([
  `data: {"id":"chatcmpl-src-1","object":"chat.completion.chunk","created":1700000000,"model":"gpt-test","choices":[{"index":0,"delta":{"role":"assistant","content":"Hello 🌲"},"finish_reason":null}]}`,
  `data: {"id":"chatcmpl-src-1","object":"chat.completion.chunk","created":1700000000,"model":"gpt-test","choices":[{"index":0,"delta":{"content":" world"},"finish_reason":null}]}`,
  `data: {"id":"chatcmpl-src-1","object":"chat.completion.chunk","created":1700000000,"model":"gpt-test","choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}`,
  `data: {"id":"chatcmpl-src-1","object":"chat.completion.chunk","created":1700000000,"model":"gpt-test","choices":[],"usage":{"prompt_tokens":10,"completion_tokens":5,"total_tokens":15}}`,
]);

const CLAUDE_SOURCE_STREAM = sse([
  `event: message_start\ndata: {"type":"message_start","message":{"id":"msg_src_1","type":"message","role":"assistant","model":"claude-test","content":[],"stop_reason":null,"usage":{"input_tokens":10,"output_tokens":1}}}`,
  `event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}`,
  `event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Hello 🌲"}}`,
  `event: content_block_stop\ndata: {"type":"content_block_stop","index":0}`,
  `event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn","stop_sequence":null},"usage":{"output_tokens":5}}`,
  `event: message_stop\ndata: {"type":"message_stop"}`,
]);

const GEMINI_SOURCE_STREAM = sse([
  `data: {"candidates":[{"index":0,"content":{"role":"model","parts":[{"text":"Hello 🌲"}]},"finishReason":null}],"modelVersion":"gemini-test","usageMetadata":{"promptTokenCount":10,"candidatesTokenCount":5,"totalTokenCount":15}}`,
  `data: {"candidates":[{"index":0,"content":{"role":"model","parts":[{"text":" world"}]},"finishReason":"STOP"}],"modelVersion":"gemini-test","usageMetadata":{"promptTokenCount":10,"candidatesTokenCount":5,"totalTokenCount":15}}`,
]);

const MID_STREAM_ERROR_STREAM = sse([
  `data: {"id":"chatcmpl-err-1","object":"chat.completion.chunk","created":1700000000,"model":"gpt-test","choices":[{"index":0,"delta":{"content":"partial 🌲"},"finish_reason":null}]}`,
  `data: {"error":{"message":"upstream refused","type":"server_error","code":"refusal"}}`,
  `data: {"id":"chatcmpl-err-1","object":"chat.completion.chunk","created":1700000000,"model":"gpt-test","choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}`,
  "data: [DONE]",
]);

const EOF_WITHOUT_TERMINAL_STREAM = sse([
  `data: {"id":"chatcmpl-eof-1","object":"chat.completion.chunk","created":1700000000,"model":"gpt-test","choices":[{"index":0,"delta":{"content":"truncated 🌲"},"finish_reason":null}]}`,
]);

describe("createSSEStream wire characterization", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(FIXED_NOW);
    // The client-facing usage buffer is an env-driven setting; pin it so the
    // recorded token counts do not depend on the host environment.
    vi.stubEnv("USAGE_BUFFER_TOKENS", "2000");
    db.appendRequestLog.mockClear();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it("characterizes the passthrough OpenAI chat wire output", async () => {
    const onStreamComplete = vi.fn();
    const onCoherentTerminal = vi.fn();
    const transform = passthroughStream(
      "openai", null, null, "gpt-test", "conn-openai",
      {
        model: "gpt-test",
        messages: [{ role: "user", content: "hi" }],
        stream_options: { include_usage: true },
      },
      onStreamComplete, null, FORMATS.OPENAI, onCoherentTerminal,
    );

    const result = await drive(transform, OPENAI_CHAT_STREAM);

    expect(result.error).toBeNull();
    expect(result.output).toContain("Hel");
    expect(result.output).toContain("lo 🌲");
    expect(result.output).toContain("get_weather");
    expect(result.output).toContain("data: [DONE]");
    expect(observation(result, onStreamComplete, onCoherentTerminal)).toMatchSnapshot();
  });

  it("characterizes the passthrough OpenAI wire output with empty frames and keepalive comments", async () => {
    const onStreamComplete = vi.fn();
    const onCoherentTerminal = vi.fn();
    const transform = passthroughStream(
      "openai", null, null, "gpt-test", "conn-empty",
      { model: "gpt-test", messages: [{ role: "user", content: "hi" }] },
      onStreamComplete, null, FORMATS.OPENAI, onCoherentTerminal,
    );

    const result = await drive(transform, OPENAI_EMPTY_FRAMES_STREAM);

    expect(result.error).toBeNull();
    expect(result.output).toContain("kept 🌲");
    expect(result.output).toContain(": keepalive");
    expect(result.output).not.toContain("only-a-label");
    expect(result.output).not.toContain("retry: 500");
    expect(result.output).not.toContain("event: keepalive");
    expect(observation(result, onStreamComplete, onCoherentTerminal)).toMatchSnapshot();
  });

  it("characterizes the passthrough Claude wire output", async () => {
    const onStreamComplete = vi.fn();
    const onCoherentTerminal = vi.fn();
    const transform = passthroughStream(
      "claude", null, null, "claude-test", "conn-claude",
      { model: "claude-test", messages: [{ role: "user", content: "hi" }] },
      onStreamComplete, null, FORMATS.CLAUDE, onCoherentTerminal,
    );

    const result = await drive(transform, CLAUDE_STREAM);

    expect(result.error).toBeNull();
    expect(result.output).toContain("event: message_start");
    expect(result.output).toContain("Hi 🌲");
    expect(result.output).toContain("event: message_stop");
    expect(observation(result, onStreamComplete, onCoherentTerminal)).toMatchSnapshot();
  });

  it("characterizes the passthrough Claude wire output when the upstream reports no usage", async () => {
    const onStreamComplete = vi.fn();
    const onCoherentTerminal = vi.fn();
    const transform = passthroughStream(
      "claude", null, null, "claude-test", "conn-claude-nousage",
      { model: "claude-test", messages: [{ role: "user", content: "hi" }] },
      onStreamComplete, null, FORMATS.CLAUDE, onCoherentTerminal,
    );

    const result = await drive(transform, CLAUDE_NO_USAGE_STREAM);

    expect(result.error).toBeNull();
    expect(result.output).toContain("Hi 🌲");
    expect(observation(result, onStreamComplete, onCoherentTerminal)).toMatchSnapshot();
  });

  it("characterizes the passthrough Responses wire output", async () => {
    const onStreamComplete = vi.fn();
    const onCoherentTerminal = vi.fn();
    const transform = passthroughStream(
      "codex", null, null, "gpt-test", "conn-responses",
      { model: "gpt-test", input: "hi" },
      onStreamComplete, null, FORMATS.OPENAI_RESPONSES, onCoherentTerminal,
    );

    const result = await drive(transform, RESPONSES_STREAM);

    expect(result.error).toBeNull();
    expect(result.output).toContain("event: response.created");
    expect(result.output).toContain("Hello 🌲");
    expect(result.output).toContain("event: response.completed");
    expect(observation(result, onStreamComplete, onCoherentTerminal)).toMatchSnapshot();
  });

  it("characterizes the passthrough MiniMax inline thinking wire output", async () => {
    const onStreamComplete = vi.fn();
    const onCoherentTerminal = vi.fn();
    const transform = passthroughStream(
      "minimax", null, null, "MiniMax-M3", "conn-minimax",
      { model: "MiniMax-M3", messages: [{ role: "user", content: "hi" }] },
      onStreamComplete, null, FORMATS.OPENAI, onCoherentTerminal,
    );

    const result = await drive(transform, MINIMAX_THINKING_STREAM);

    expect(result.error).toBeNull();
    expect(result.output).toContain("weighing 🌲");
    expect(result.output).toContain("answer");
    expect(result.output).not.toContain("<think>");
    expect(observation(result, onStreamComplete, onCoherentTerminal)).toMatchSnapshot();
  });

  it("characterizes the translated OpenAI to Claude wire output", async () => {
    const onStreamComplete = vi.fn();
    const onCoherentTerminal = vi.fn();
    // The first format is the provider's, the second the client's.
    const transform = translateStream(
      FORMATS.OPENAI, FORMATS.CLAUDE, "openai", null, null, "gpt-test", "conn-o2c",
      { model: "gpt-test", max_tokens: 100, messages: [{ role: "user", content: "hi" }] },
      onStreamComplete, null, "off", onCoherentTerminal,
    );

    const result = await drive(transform, OPENAI_SOURCE_STREAM);

    expect(result.error).toBeNull();
    expect(result.output).toContain("event: message_start");
    expect(result.output).toContain("Hello 🌲");
    expect(observation(result, onStreamComplete, onCoherentTerminal)).toMatchSnapshot();
  });

  it("characterizes the translated Claude to OpenAI wire output", async () => {
    const onStreamComplete = vi.fn();
    const onCoherentTerminal = vi.fn();
    const transform = translateStream(
      FORMATS.CLAUDE, FORMATS.OPENAI, "claude", null, null, "claude-test", "conn-c2o",
      { model: "claude-test", messages: [{ role: "user", content: "hi" }] },
      onStreamComplete, null, "off", onCoherentTerminal,
    );

    const result = await drive(transform, CLAUDE_SOURCE_STREAM);

    expect(result.error).toBeNull();
    expect(result.output).toContain("Hello 🌲");
    expect(result.output).toContain("data: [DONE]");
    expect(observation(result, onStreamComplete, onCoherentTerminal)).toMatchSnapshot();
  });

  it("characterizes the translated Gemini to OpenAI wire output", async () => {
    const onStreamComplete = vi.fn();
    const onCoherentTerminal = vi.fn();
    const transform = translateStream(
      FORMATS.GEMINI, FORMATS.OPENAI, "gemini", null, null, "gemini-test", "conn-g2o",
      { model: "gemini-test", messages: [{ role: "user", content: "hi" }] },
      onStreamComplete, null, "off", onCoherentTerminal,
    );

    const result = await drive(transform, GEMINI_SOURCE_STREAM);

    expect(result.error).toBeNull();
    expect(result.output).toContain("Hello 🌲");
    expect(result.output).toContain("data: [DONE]");
    expect(observation(result, onStreamComplete, onCoherentTerminal)).toMatchSnapshot();
  });

  it("characterizes the translated OpenAI to Responses wire output", async () => {
    const onStreamComplete = vi.fn();
    const onCoherentTerminal = vi.fn();
    const transform = translateStream(
      FORMATS.OPENAI, FORMATS.OPENAI_RESPONSES, "openai", null, null, "gpt-test", "conn-o2r",
      { model: "gpt-test", input: "hi" },
      onStreamComplete, null, "off", onCoherentTerminal,
    );

    const result = await drive(transform, OPENAI_SOURCE_STREAM);

    expect(result.error).toBeNull();
    expect(result.output).toContain("Hello 🌲");
    expect(observation(result, onStreamComplete, onCoherentTerminal)).toMatchSnapshot();
  });

  it("characterizes a mid-stream upstream error in passthrough mode", async () => {
    const onStreamComplete = vi.fn();
    const onCoherentTerminal = vi.fn();
    const transform = createSSEStream({
      mode: "passthrough",
      targetFormat: FORMATS.OPENAI,
      provider: "openai",
      model: "gpt-test",
      connectionId: "conn-error",
      body: { model: "gpt-test", messages: [{ role: "user", content: "hi" }] },
      onStreamComplete,
      onCoherentTerminal,
      runtime,
    });

    const result = await drive(transform, MID_STREAM_ERROR_STREAM);

    expect(result.output).toContain("partial 🌲");
    expect(result.output).toContain("upstream refused");
    expect(observation(result, onStreamComplete, onCoherentTerminal)).toMatchSnapshot();
  });

  it("characterizes a mid-stream upstream error in translate mode", async () => {
    const onStreamComplete = vi.fn();
    const onCoherentTerminal = vi.fn();
    // The first format is the provider's, the second the client's.
    const transform = translateStream(
      FORMATS.OPENAI, FORMATS.CLAUDE, "openai", null, null, "gpt-test", "conn-error-translate",
      { model: "gpt-test", max_tokens: 100, messages: [{ role: "user", content: "hi" }] },
      onStreamComplete, null, "off", onCoherentTerminal,
    );

    const result = await drive(transform, MID_STREAM_ERROR_STREAM);

    expect(result.output).toContain("upstream refused");
    expect(observation(result, onStreamComplete, onCoherentTerminal)).toMatchSnapshot();
  });

  it("characterizes a stream that ends before any terminal", async () => {
    const onStreamComplete = vi.fn();
    const onCoherentTerminal = vi.fn();
    const transform = passthroughStream(
      "openai", null, null, "gpt-test", "conn-eof",
      { model: "gpt-test", messages: [{ role: "user", content: "hi" }] },
      onStreamComplete, null, FORMATS.OPENAI, onCoherentTerminal,
    );

    const result = await drive(transform, EOF_WITHOUT_TERMINAL_STREAM);

    expect(result.output).toContain("truncated 🌲");
    expect(observation(result, onStreamComplete, onCoherentTerminal)).toMatchSnapshot();
  });

  it("characterizes a consumer that cancels mid-stream", async () => {
    const onStreamComplete = vi.fn();
    const onCoherentTerminal = vi.fn();
    const transform = passthroughStream(
      "openai", null, null, "gpt-test", "conn-cancel",
      { model: "gpt-test", messages: [{ role: "user", content: "hi" }] },
      onStreamComplete, null, FORMATS.OPENAI, onCoherentTerminal,
    );

    // The upstream keeps sending; the consumer takes one frame and walks away.
    const source = new ReadableStream({
      start(controller) {
        for (const chunk of byteChunks(OPENAI_CHAT_STREAM)) controller.enqueue(chunk);
        controller.close();
      },
    });
    const piped = source.pipeTo(transform.writable).then(() => null, (error) => error);
    const reader = transform.readable.getReader();
    const first = await reader.read();

    const cancelReason = new Error("client disconnected");
    await reader.cancel(cancelReason);
    const pipeError = await piped;

    expect(first.done).toBe(false);
    expect(decoder.decode(first.value)).toContain("chatcmpl-char-1");

    const result = {
      output: decoder.decode(first.value),
      error: pipeError ? { name: pipeError.name, message: pipeError.message } : null,
    };
    expect(observation(result, onStreamComplete, onCoherentTerminal)).toMatchSnapshot();
  });
});
