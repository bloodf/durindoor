/**
 * Unit tests for open-sse/utils/stream.js — passthrough tool-name decloaking
 *
 * claude→claude streaming passthrough forwards provider SSE bytes without
 * running translateResponse (which is where TRANSLATE mode applies
 * `toolNameMap`). Without decloaking, a client that had its tools cloaked
 * for OAuth anti-ban (see claudeCloaking.js) sees the internal suffixed
 * tool name (e.g. "Execute_ide") instead of the tool it actually asked for.
 */

import { describe, it, expect, vi } from "vitest";
import { createPassthroughStreamWithLogger } from "../../open-sse/utils/stream.js";
import { decloakToolNames } from "../../open-sse/utils/claudeCloaking.js";
import { FORMATS } from "../../open-sse/translator/formats.js";

// The stream layer persists its request log only through the injected runtime.
// This suite mocks no @/lib module, so it supplies a local runtime of spies.
const runtime = {
  trackPendingRequest: vi.fn(),
  finishActiveSession: vi.fn(),
  appendRequestLog: vi.fn(async () => {}),
  saveRequestDetail: vi.fn(async () => {}),
  saveRequestUsage: vi.fn(async () => {}),
  updateProviderConnection: vi.fn(async () => null),
  getSettings: vi.fn(async () => ({})),
  resolveConnectionTimeoutMs: vi.fn(() => undefined),
  formatRequestLine: vi.fn(() => ""),
};

async function runPassthrough(toolNameMap, chunks, targetFormat = null, claudeCloaked = true) {
  const stream = createPassthroughStreamWithLogger(
    "claude",           // provider
    null,               // reqLogger
    toolNameMap,        // toolNameMap
    "claude-opus-4",    // model
    "conn-1",           // connectionId
    {},                 // body
    null,               // onStreamComplete
    "sk-ant-oat-test",  // apiKey
    targetFormat,
    null,               // onCoherentTerminal
    null,               // providerBody
    claudeCloaked,
    null,               // credentials
    runtime
  );

  const writer = stream.writable.getWriter();
  const reader = stream.readable.getReader();
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();

  const readAll = (async () => {
    let out = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      out += decoder.decode(value);
    }
    return out;
  })();

  for (const chunk of chunks) {
    await writer.write(encoder.encode(chunk));
  }
  const [closeResult, readResult] = await Promise.allSettled([writer.close(), readAll]);
  if (closeResult.status === "rejected") throw closeResult.reason;
  if (readResult.status === "rejected") throw readResult.reason;
  return readResult.value;
}

describe("claude→claude passthrough tool-name decloaking", () => {
  it("decloaks a cloaked tool_use name in content_block_start", async () => {
    const toolNameMap = new Map([["Execute_ide", "Execute"]]);
    const sseChunk =
      `data: ${JSON.stringify({
        type: "content_block_start",
        index: 1,
        content_block: { type: "tool_use", id: "toolu_01", name: "Execute_ide", input: {} }
      })}\n\n`;

    const output = await runPassthrough(toolNameMap, [sseChunk]);

    expect(output).not.toContain("Execute_ide");
    expect(output).toContain('"name":"Execute"');
  });

  it("leaves non-tool_use content_block_start events untouched", async () => {
    const toolNameMap = new Map([["Execute_ide", "Execute"]]);
    const sseChunk =
      `data: ${JSON.stringify({
        type: "content_block_start",
        index: 0,
        content_block: { type: "text", text: "" }
      })}\n\n`;

    const output = await runPassthrough(toolNameMap, [sseChunk]);

    expect(output).toContain('"type":"text"');
  });

  it("is a no-op when toolNameMap is null (non-cloaked route)", async () => {
    const sseChunk =
      `data: ${JSON.stringify({
        type: "content_block_start",
        index: 1,
        content_block: { type: "tool_use", id: "toolu_01", name: "Execute", input: {} }
      })}\n\n`;

    const output = await runPassthrough(null, [sseChunk]);

    expect(output).toContain('"name":"Execute"');
  });

  it("strips the cloak suffix when the map misses the name (stale/partial map)", async () => {
    const toolNameMap = new Map([["Other_ide", "Other"]]);
    const sseChunk =
      `data: ${JSON.stringify({
        type: "content_block_start",
        index: 1,
        content_block: { type: "tool_use", id: "toolu_01", name: "Execute_ide", input: {} }
      })}\n\n`;

    const output = await runPassthrough(toolNameMap, [sseChunk]);

    expect(output).not.toContain("Execute_ide");
    expect(output).toContain('"name":"Execute"');
  });

  it("strips the cloak suffix when the map was lost entirely (retry/reconnect)", async () => {
    const sseChunk =
      `data: ${JSON.stringify({
        type: "content_block_start",
        index: 1,
        content_block: { type: "tool_use", id: "toolu_01", name: "Execute_ide", input: {} }
      })}\n\n`;

    const output = await runPassthrough(null, [sseChunk]);

    expect(output).toContain('"name":"Execute"');
  });

  it("never strips reserved CC decoy names", async () => {
    const sseChunk =
      `data: ${JSON.stringify({
        type: "content_block_start",
        index: 1,
        content_block: { type: "tool_use", id: "toolu_01", name: "Bash", input: {} }
      })}\n\n`;

    const output = await runPassthrough(null, [sseChunk]);

    expect(output).toContain('"name":"Bash"');
  });

  it("preserves native Claude data frames and ends at message_stop without OpenAI DONE", async () => {
    const frames = [
      ["message_start", { type: "message_start", message: { id: "msg_ollama_123", usage: { input_tokens: 3 } } }],
      ["content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "hello" } }],
      ["message_delta", { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 1 } }],
      ["message_stop", { type: "message_stop" }],
    ];
    const input = frames.map(([event, data]) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`).join("");

    const output = await runPassthrough(null, [input], FORMATS.CLAUDE);

    for (const [event, data] of frames) {
      expect(output).toContain(`event: ${event}`);
      expect(output).toContain(JSON.stringify(data));
    }
    expect(output).not.toContain("data: [DONE]");
  });

  it("non-streaming decloakToolNames: map hit wins, lost/missed map strips suffix, decoys untouched", () => {
    const body = { content: [
      { type: "text", text: "Execute_ide" },
      { type: "tool_use", id: "1", name: "Execute_ide", input: {} },
      { type: "tool_use", id: "2", name: "Bash", input: {} },
      { type: "tool_use", id: "3", name: "run_ide", input: {} },
    ] };
    const names = (b) => b.content.map((c) => c.name ?? c.text);
    expect(names(decloakToolNames(body, null, true))).toEqual(["Execute_ide", "Execute", "Bash", "run"]);
    expect(names(decloakToolNames(body, new Map([["Other_ide", "Other"]]), true))).toEqual(["Execute_ide", "Execute", "Bash", "run"]);
    expect(names(decloakToolNames(body, new Map([["run_ide", "run_ide"], ["Execute_ide", "Exec"]]), true))).toEqual(["Execute_ide", "Exec", "Bash", "run_ide"]);
  });

  it("fails closed when a native Claude stream ends before message_stop", async () => {
    const incomplete = `event: content_block_delta\ndata: ${JSON.stringify({
      type: "content_block_delta",
      index: 0,
      delta: { type: "text_delta", text: "partial" },
    })}\n\n`;

    await expect(runPassthrough(null, [incomplete], FORMATS.CLAUDE))
      .rejects.toThrow("ended before message_stop");
  });
});
