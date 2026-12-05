import { describe, expect, it } from "vitest";
import "../translator/registerAll.js";
import { FORMATS } from "../../open-sse/translator/formats.js";
import { createSSEStream } from "../../open-sse/utils/stream.js";
import { STREAM_MODE } from "../../open-sse/utils/streamStages/shared.js";
import { createProviderSummary } from "../../open-sse/utils/streamStages/providerSummary.js";

const openai = (model = "req-model") =>
  createProviderSummary({ mode: STREAM_MODE.PASSTHROUGH, targetFormat: FORMATS.OPENAI, sourceFormat: FORMATS.OPENAI, model });
const claude = () =>
  createProviderSummary({ mode: STREAM_MODE.PASSTHROUGH, targetFormat: FORMATS.CLAUDE, sourceFormat: FORMATS.CLAUDE, model: "req-claude" });

describe("createProviderSummary", () => {
  it("returns undefined before any chunk and ignores non-object chunks", () => {
    const summary = openai();
    summary.ingest(null);
    summary.ingest([1]);
    summary.ingest({});
    expect(summary.finalize({ prompt_tokens: 1 })).toBeUndefined();
    expect(summary.hasClaudeTokenLimitReason()).toBe(false);
  });

  it("keeps interleaved accumulators independent per stream", () => {
    const a = openai("model-a");
    const b = openai("model-b");
    a.ingest({ choices: [{ delta: { content: "A1" } }] });
    b.ingest({ choices: [{ delta: { content: "B1", tool_calls: [{ index: 0, id: "call_b", type: "function", function: { name: "lookup", arguments: "{\"q\":" } }] } }] });
    a.ingest({ choices: [{ delta: { content: "A2" }, finish_reason: "stop" }] });
    b.ingest({ choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: "1}" } }] }, finish_reason: "tool_calls" }] });

    const ra = a.finalize().providerResponse;
    const rb = b.finalize().providerResponse;
    expect(ra).toEqual({ object: "chat.completion", model: "model-a", choices: [{ finish_reason: "stop", message: { content: "A1A2" } }] });
    expect(rb.model).toBe("model-b");
    expect(rb.choices[0].message.content).toBe("B1");
    expect(rb.choices[0].message.tool_calls).toEqual([
      { index: 0, id: "call_b", type: "function", function: { name: "lookup", arguments: "{\"q\":1}" } }
    ]);
  });

  it("bounds text and tool accumulators", () => {
    const summary = openai();
    const big = "x".repeat(40 * 1024);
    summary.ingest({ choices: [{ delta: { content: big } }] });
    summary.ingest({ choices: [{ delta: { content: big } }] });
    summary.ingest({ choices: [{ delta: { content: big } }] });
    for (let i = 0; i < 100; i++) {
      summary.ingest({ choices: [{ delta: { tool_calls: [{ index: i, id: `c${i}`, function: { name: "t", arguments: "y".repeat(20 * 1024) } }] } }] });
    }
    const message = summary.finalize().providerResponse.choices[0].message;
    expect(message.content.length).toBe(64 * 1024);
    expect(message.tool_calls.length).toBe(64);
    expect(message.tool_calls[0].function.arguments.length).toBe(16 * 1024);
  });

  it("uses finalUsage only when chunks carried no usage", () => {
    const noUsage = openai();
    noUsage.ingest({ choices: [{ delta: { content: "hi" } }] });
    expect(noUsage.finalize({ prompt_tokens: 3, completion_tokens: 1 }).providerResponse.usage)
      .toEqual({ prompt_tokens: 3, completion_tokens: 1 });

    const withUsage = openai();
    withUsage.ingest({ choices: [], usage: { prompt_tokens: 7, completion_tokens: 2 } });
    expect(withUsage.finalize({ prompt_tokens: 99 }).providerResponse.usage)
      .toEqual({ prompt_tokens: 7, completion_tokens: 2 });
  });

  it("reports the Claude token-limit reason only after start and stop", () => {
    const summary = claude();
    summary.ingest({ type: "message_start", message: { id: "msg_1", model: "claude-x", role: "assistant", content: [] } });
    summary.ingest({ type: "message_delta", delta: { stop_reason: "max_tokens" } });
    expect(summary.hasClaudeTokenLimitReason()).toBe(false);
    summary.ingest({ type: "message_stop" });
    expect(summary.hasClaudeTokenLimitReason()).toBe(true);
    expect(claude().hasClaudeTokenLimitReason()).toBe(false);
  });
});

describe("createSSEStream provider summary wiring", () => {
  const frame = (type, fields) => `event: ${type}\ndata: ${JSON.stringify({ type, ...fields })}\n\n`;
  const wire = [
    frame("message_start", { message: { id: "msg_wire", type: "message", role: "assistant", model: "claude-wire", content: [], usage: { input_tokens: 5, output_tokens: 1 } } }),
    frame("content_block_start", { index: 0, content_block: { type: "text", text: "" } }),
    frame("content_block_delta", { index: 0, delta: { type: "text_delta", text: "Hello " } }),
    frame("content_block_delta", { index: 0, delta: { type: "text_delta", text: "world" } }),
    frame("content_block_stop", { index: 0 }),
    frame("message_delta", { delta: { stop_reason: "max_tokens", stop_sequence: null }, usage: { output_tokens: 4 } }),
    frame("message_stop", {})
  ].join("");

  async function run(chunks) {
    const completions = [];
    const transform = createSSEStream({
      mode: STREAM_MODE.PASSTHROUGH,
      targetFormat: FORMATS.CLAUDE,
      sourceFormat: FORMATS.CLAUDE,
      provider: "anthropic",
      model: "req-claude",
      body: { messages: [{ role: "user", content: "hi" }] },
      onStreamComplete: (...args) => completions.push(args),
      runtime: { appendRequestLog: () => Promise.resolve() }
    });
    const encoder = new TextEncoder();
    const readable = new ReadableStream({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
        controller.close();
      }
    }).pipeThrough(transform);
    const bytes = [];
    const reader = readable.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes.push(...value);
    }
    return { bytes: Uint8Array.from(bytes), completions };
  }

  it("emits identical bytes, one completion and token-limit evidence for fragmented frames", async () => {
    const whole = await run([wire]);
    const fragments = [];
    for (let i = 0; i < wire.length; i += 7) fragments.push(wire.slice(i, i + 7));
    const fragmented = await run(fragments);

    expect(whole.bytes.length).toBeGreaterThan(0);
    expect(new TextDecoder().decode(whole.bytes)).toContain("\"stop_reason\":\"max_tokens\"");
    expect(fragmented.bytes).toEqual(whole.bytes);
    expect(whole.completions).toHaveLength(1);
    expect(fragmented.completions).toHaveLength(1);

    for (const { completions } of [whole, fragmented]) {
      const summary = completions[0][3];
      expect(summary.hasTokenLimitTerminal).toBe(true);
      expect(summary.providerResponse).toMatchObject({
        id: "msg_wire",
        type: "message",
        role: "assistant",
        model: "claude-wire",
        content: [{ type: "text", text: "Hello world" }],
        stop_reason: "max_tokens",
        usage: { input_tokens: 5, output_tokens: 4 }
      });
    }
  });
});
