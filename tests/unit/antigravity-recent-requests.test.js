import "../translator/registerAll.js";
import { describe, expect, it, vi } from "vitest";
import { FORMATS } from "../../open-sse/translator/formats.js";
import { GEMINI_FINISH, GEMINI_ROLE } from "../../open-sse/translator/schema/index.js";
import { handleStreamingResponse } from "../../open-sse/handlers/chatCore/streamingHandler.js";
import {
  createPassthroughStreamWithLogger,
  createSSETransformStreamWithLogger,
} from "../../open-sse/utils/stream.js";
import { createStreamController } from "../../open-sse/utils/streamHandler.js";
import { chatCoreRuntime } from "../../src/sse/services/chatCoreRuntime.js";

vi.mock("@/lib/usageDb.js", () => ({
  trackPendingRequest: vi.fn(),
  appendRequestLog: vi.fn(() => Promise.resolve()),
  saveRequestDetail: vi.fn(async () => {}),
  saveRequestUsage: vi.fn(async () => {}),
}));

async function writeAndCollect(transform, chunks) {
  const writer = transform.writable.getWriter();
  const reader = transform.readable.getReader();
  const readAll = (async () => {
    const out = [];
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      out.push(value);
    }
    return out;
  })();

  for (const chunk of chunks) {
    await writer.write(new TextEncoder().encode(chunk));
  }
  await writer.close();
  return await readAll;
}

describe("Antigravity Recent Requests usage", () => {
  it("does not append OpenAI DONE sentinels for agy native passthrough streams", async () => {
    const stream = createPassthroughStreamWithLogger({
      provider: "agy",
      reqLogger: null,
      toolNameMap: null,
      model: "gemini-3.1-flash-image",
      connectionId: "conn-1",
      body: { request: { contents: [{ role: "user", parts: [{ text: "draw" }] }] } },
      onStreamComplete: null,
      apiKey: null,
      targetFormat: null,
      onCoherentTerminal: null,
      providerBody: null,
      claudeCloaked: false,
      credentials: null,
      runtime: chatCoreRuntime
    });

    const event = {
      response: {
        candidates: [{
          content: {
            role: "model",
            parts: [{ text: "AGY_NATIVE_OK" }],
          },
          finishReason: "STOP",
        }],
      },
    };

    const chunks = await writeAndCollect(stream, [`data: ${JSON.stringify(event)}\n\n`]);
    const output = chunks.map((chunk) => new TextDecoder().decode(chunk)).join("");

    expect(output).toContain("AGY_NATIVE_OK");
    expect(output).not.toContain("[DONE]");
  });

  it("finalizes native Antigravity usage when the final chunk arrives before stream close", async () => {
    let completed = null;
    const stream = createPassthroughStreamWithLogger({
      provider: "antigravity",
      reqLogger: null,
      toolNameMap: null,
      model: "claude-opus-4-6-thinking",
      connectionId: "conn-1",
      body: { request: { contents: [{ role: "user", parts: [{ text: "hello" }] }] } },
      onStreamComplete: (content, usage) => {
        completed = { content, usage };
      },
      apiKey: null,
      targetFormat: null,
      onCoherentTerminal: null,
      providerBody: null,
      claudeCloaked: false,
      credentials: null,
      runtime: chatCoreRuntime
    });

    const writer = stream.writable.getWriter();
    const reader = stream.readable.getReader();
    const readOne = reader.read();

    const event = {
      response: {
        candidates: [{
          content: {
            role: "model",
            parts: [{ text: "AG_NATIVE_USAGE_OK" }],
          },
          finishReason: "STOP",
        }],
        usageMetadata: {
          promptTokenCount: 18,
          candidatesTokenCount: 12,
          totalTokenCount: 30,
        },
      },
    };

    await writer.write(new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`));
    await readOne;

    expect(completed?.content?.content).toBe("AG_NATIVE_USAGE_OK");
    expect(completed?.usage).toMatchObject({
      prompt_tokens: 18,
      completion_tokens: 12,
      total_tokens: 30,
    });

    await writer.abort();
    await reader.cancel().catch(() => {});
  });

  // Matches the #2927 deferred-finalization contract: translated Antigravity
  // streams defer onStreamComplete until EOF or finalizeReceivedTerminal() on
  // client disconnect so trailing usageMetadata updates are not dropped.
  it("finalizes translated Responses API Antigravity usage when the final chunk arrives before stream close", async () => {
    let completed = null;
    const onStreamComplete = vi.fn((content, usage) => {
      completed = { content, usage };
    });
    const stream = createSSETransformStreamWithLogger({
      targetFormat: FORMATS.ANTIGRAVITY,
      sourceFormat: FORMATS.OPENAI_RESPONSES,
      provider: "antigravity",
      reqLogger: null,
      toolNameMap: null,
      model: "gemini-pro-agent",
      connectionId: "conn-1",
      body: { input: "hello", stream: true },
      onStreamComplete,
      apiKey: null,
      claudeClassifierCompat: "off",
      onCoherentTerminal: null,
      providerBody: null,
      credentials: null,
      claudeCloaked: false,
      nativeGemini: false,
      runtime: chatCoreRuntime
    });

    const writer = stream.writable.getWriter();
    const reader = stream.readable.getReader();
    const decoder = new TextDecoder();

    const event = {
      response: {
        candidates: [{
          content: {
            role: GEMINI_ROLE.MODEL,
            parts: [{ text: "AG_RESPONSES_USAGE_OK" }],
          },
          finishReason: GEMINI_FINISH.STOP,
        }],
        usageMetadata: {
          promptTokenCount: 21,
          candidatesTokenCount: 13,
          totalTokenCount: 34,
        },
      },
    };

    try {
      const writeDone = writer.write(new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`));
      let wire = "";
      while (!wire.includes("event: response.completed")) {
        const { value, done } = await reader.read();
        expect(done).toBe(false);
        wire += decoder.decode(value, { stream: true });
      }
      await writeDone;

      expect(completed).toBeNull();
      expect(onStreamComplete).not.toHaveBeenCalled();

      expect(stream.finalizeReceivedTerminal()).toBe(true);
      expect(stream.finalizeReceivedTerminal()).toBe(true);
      expect(onStreamComplete).toHaveBeenCalledTimes(1);

      expect(completed?.content?.content).toBe("AG_RESPONSES_USAGE_OK");
      expect(completed?.usage).toMatchObject({
        prompt_tokens: 21,
        completion_tokens: 13,
        total_tokens: 34,
      });
    } finally {
      await writer.abort().catch(() => {});
      await reader.cancel().catch(() => {});
    }
  });

  it("finalizes translated Responses API Antigravity usage once on real HTTP bridge client disconnect", async () => {
    const onStreamComplete = vi.fn();
    const onStreamAbandoned = vi.fn();
    const finishTimelineTrace = vi.fn();
    const bridgeRuntime = {
      ...chatCoreRuntime,
      saveRequestDetail: vi.fn(async () => {}),
      saveRequestUsage: vi.fn(async () => {}),
      finishTimelineTrace,
      recordTimelineEvent: vi.fn(),
    };

    const event = {
      response: {
        candidates: [{
          content: {
            role: GEMINI_ROLE.MODEL,
            parts: [{ text: "AG_RESPONSES_USAGE_OK" }],
          },
          finishReason: GEMINI_FINISH.STOP,
        }],
        usageMetadata: {
          promptTokenCount: 21,
          candidatesTokenCount: 13,
          totalTokenCount: 34,
        },
      },
    };

    const upstream = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`));
      },
    });
    const streamController = createStreamController({});
    const result = await handleStreamingResponse({
      providerResponse: new Response(upstream, { headers: { "content-type": "text/event-stream" } }),
      provider: "antigravity",
      model: "gemini-pro-agent",
      targetFormat: FORMATS.ANTIGRAVITY,
      sourceFormat: FORMATS.OPENAI_RESPONSES,
      body: { input: "hello", stream: true },
      stream: true,
      requestStartTime: Date.now(),
      streamController,
      onStreamComplete,
      onStreamAbandoned,
      runtime: bridgeRuntime,
      traceId: "fixture-ag-responses-disconnect",
    });

    const reader = result.response.body.getReader();
    const decoder = new TextDecoder();
    try {
      let wire = "";
      while (!wire.includes("event: response.completed")) {
        const { value, done } = await reader.read();
        expect(done).toBe(false);
        wire += decoder.decode(value, { stream: true });
      }
      expect(onStreamComplete).not.toHaveBeenCalled();

      await reader.cancel();

      expect(onStreamComplete).toHaveBeenCalledTimes(1);
      expect(onStreamComplete.mock.calls[0][0]?.content).toBe("AG_RESPONSES_USAGE_OK");
      expect(onStreamComplete.mock.calls[0][1]).toMatchObject({
        prompt_tokens: 21,
        completion_tokens: 13,
        total_tokens: 34,
      });
      expect(onStreamAbandoned).not.toHaveBeenCalled();
      expect(finishTimelineTrace).toHaveBeenCalledWith("fixture-ag-responses-disconnect", { status: "ok" });
    } finally {
      await reader.cancel().catch(() => {});
      reader.releaseLock();
      streamController.abort("fixture cleanup");
    }
  });

  it("captures trailing Antigravity usage metadata updates for translated Responses API streams", async () => {
    const onStreamComplete = vi.fn();
    const stream = createSSETransformStreamWithLogger({
      targetFormat: FORMATS.ANTIGRAVITY,
      sourceFormat: FORMATS.OPENAI_RESPONSES,
      provider: "antigravity",
      reqLogger: null,
      toolNameMap: null,
      model: "gemini-pro-agent",
      connectionId: "conn-1",
      body: { input: "hello", stream: true },
      onStreamComplete,
      apiKey: null,
      claudeClassifierCompat: "off",
      onCoherentTerminal: null,
      providerBody: null,
      credentials: null,
      claudeCloaked: false,
      nativeGemini: false,
      runtime: chatCoreRuntime,
    });

    const terminalEvent = {
      response: {
        candidates: [{
          content: {
            role: GEMINI_ROLE.MODEL,
            parts: [{ text: "AG_RESPONSES_USAGE_OK" }],
          },
          finishReason: GEMINI_FINISH.STOP,
        }],
        usageMetadata: {
          promptTokenCount: 21,
          candidatesTokenCount: 13,
          totalTokenCount: 34,
        },
      },
    };
    const usageTrailer = {
      response: {
        usageMetadata: {
          promptTokenCount: 21,
          candidatesTokenCount: 24,
          totalTokenCount: 45,
        },
      },
    };

    const writer = stream.writable.getWriter();
    const reader = stream.readable.getReader();
    const decoder = new TextDecoder();

    try {
      const writeTerminal = writer.write(new TextEncoder().encode(`data: ${JSON.stringify(terminalEvent)}\n\n`));
      let wire = "";
      while (!wire.includes("event: response.completed")) {
        const { value, done } = await reader.read();
        expect(done).toBe(false);
        wire += decoder.decode(value, { stream: true });
      }
      await writeTerminal;
      expect(onStreamComplete).not.toHaveBeenCalled();

      // Start draining the readable side (TransformStream default readable HWM is 0)
      // while keeping the writer open after the metadata trailer to verify completion waits for EOF.
      const drain = (async () => {
        while (!(await reader.read()).done) {}
      })();
      await writer.write(new TextEncoder().encode(`data: ${JSON.stringify(usageTrailer)}\n\n`));
      expect(onStreamComplete).not.toHaveBeenCalled();

      await writer.close();
      await drain;

      expect(onStreamComplete).toHaveBeenCalledTimes(1);
      expect(onStreamComplete.mock.calls[0][0]?.content).toBe("AG_RESPONSES_USAGE_OK");
      expect(onStreamComplete.mock.calls[0][1]).toMatchObject({
        prompt_tokens: 21,
        completion_tokens: 24,
        total_tokens: 45,
      });
    } finally {
      await writer.abort().catch(() => {});
      await reader.cancel().catch(() => {});
    }
  });

  it("estimates usage for Antigravity passthrough content when upstream omits usageMetadata", async () => {
    let completed = null;
    const stream = createPassthroughStreamWithLogger({
      provider: "antigravity",
      reqLogger: null,
      toolNameMap: null,
      model: "gemini-pro-agent",
      connectionId: "conn-1",
      body: { request: { contents: [{ role: "user", parts: [{ text: "hello" }] }] } },
      onStreamComplete: (content, usage) => {
        completed = { content, usage };
      },
      apiKey: null,
      targetFormat: null,
      onCoherentTerminal: null,
      providerBody: null,
      claudeCloaked: false,
      credentials: null,
      runtime: chatCoreRuntime
    });

    const event = {
      response: {
        candidates: [{
          content: {
            role: "model",
            parts: [{ text: "A useful Antigravity response." }],
          },
          finishReason: "STOP",
        }],
      },
    };

    await writeAndCollect(stream, [`data: ${JSON.stringify(event)}\n\n`]);

    expect(completed?.content?.content).toBe("A useful Antigravity response.");
    expect(completed?.usage?.prompt_tokens).toBeGreaterThan(0);
    expect(completed?.usage?.completion_tokens).toBeGreaterThan(0);
    expect(completed?.usage?.estimated).toBe(true);
  });

  it("estimates usage for translated Antigravity wrapped content when upstream omits usageMetadata", async () => {
    let completed = null;
    const stream = createSSETransformStreamWithLogger({
      targetFormat: FORMATS.ANTIGRAVITY,
      sourceFormat: FORMATS.OPENAI,
      provider: "antigravity",
      reqLogger: null,
      toolNameMap: null,
      model: "claude-opus-4-6-thinking",
      connectionId: "conn-1",
      body: { messages: [{ role: "user", content: "hello" }] },
      onStreamComplete: (content, usage) => {
        completed = { content, usage };
      },
      apiKey: null,
      claudeClassifierCompat: "off",
      onCoherentTerminal: null,
      providerBody: null,
      credentials: null,
      claudeCloaked: false,
      nativeGemini: false,
      runtime: chatCoreRuntime
    });

    const event = {
      response: {
        candidates: [{
          content: {
            role: "model",
            parts: [{ text: "Translated Antigravity response." }],
          },
          finishReason: "STOP",
        }],
      },
    };

    await writeAndCollect(stream, [`data: ${JSON.stringify(event)}\n\n`]);

    expect(completed?.content?.content).toBe("Translated Antigravity response.");
    expect(completed?.usage?.prompt_tokens).toBeGreaterThan(0);
    expect(completed?.usage?.completion_tokens).toBeGreaterThan(0);
    expect(completed?.usage?.estimated).toBe(true);
  });
});

describe("passthrough terminal events", () => {
  it("waits for OpenAI include_usage chunk before completing", async () => {
    let completed = null;
    const stream = createPassthroughStreamWithLogger({
      provider: "openai-compatible",
      reqLogger: null,
      toolNameMap: null,
      model: "model",
      connectionId: "conn-1",
      body: { stream_options: { include_usage: true } },
      onStreamComplete: (content, usage) => { completed = { content, usage }; },
      apiKey: null,
      targetFormat: null,
      onCoherentTerminal: null,
      providerBody: null,
      claudeCloaked: false,
      credentials: null,
      runtime: chatCoreRuntime
    });
    const writer = stream.writable.getWriter();
    const reader = stream.readable.getReader();
    const readAll = (async () => { while (!(await reader.read()).done) {} })();

    await writer.write(new TextEncoder().encode(`data: ${JSON.stringify({
      choices: [{ delta: { content: "answer" }, finish_reason: "stop" }],
    })}\n\n`));
    expect(completed).toBeNull();

    await writer.write(new TextEncoder().encode(`data: ${JSON.stringify({
      choices: [], usage: { prompt_tokens: 2, completion_tokens: 1, total_tokens: 3 },
    })}\n\n`));
    await writer.close();
    await readAll;

    expect(completed?.content?.content).toBe("answer");
    expect(completed?.usage?.estimated).not.toBe(true);
    expect(completed?.usage?.completion_tokens).toBe(1);
  });
  it("waits for translated OpenAI include_usage chunk before completing", async () => {
    let completed = null;
    const stream = createSSETransformStreamWithLogger({
      targetFormat: FORMATS.OPENAI,
      sourceFormat: FORMATS.OPENAI,
      provider: "openai-compatible",
      reqLogger: null,
      toolNameMap: null,
      model: "model",
      connectionId: "conn-1",
      body: { stream: true, stream_options: { include_usage: true } },
      onStreamComplete: (content, usage) => { completed = { content, usage }; },
      apiKey: null,
      claudeClassifierCompat: "off",
      onCoherentTerminal: null,
      providerBody: null,
      credentials: null,
      claudeCloaked: false,
      nativeGemini: false,
      runtime: chatCoreRuntime
    });
    const writer = stream.writable.getWriter();
    const reader = stream.readable.getReader();
    const readAll = (async () => { while (!(await reader.read()).done) {} })();

    await writer.write(new TextEncoder().encode(`data: ${JSON.stringify({
      choices: [{ delta: { content: "translated answer" }, finish_reason: "stop" }],
    })}\n\n`));
    expect(completed).toBeNull();

    await writer.write(new TextEncoder().encode(`data: ${JSON.stringify({
      choices: [], usage: { prompt_tokens: 7, completion_tokens: 4, total_tokens: 11 },
    })}\n\n`));
    await writer.close();
    await readAll;

    expect(completed?.content?.content).toBe("translated answer");
    expect(completed?.usage).toMatchObject({ prompt_tokens: 7, completion_tokens: 4 });
    expect(completed?.usage?.estimated).not.toBe(true);
  });
});

describe("Gemini raw thought passthrough", () => {
  it("keeps thought parts out of completed visible content", async () => {
    let completed = null;
    const stream = createPassthroughStreamWithLogger({
      provider: "antigravity",
      reqLogger: null,
      toolNameMap: null,
      model: "model",
      connectionId: "conn-1",
      body: {},
      onStreamComplete: (content) => { completed = content; },
      apiKey: null,
      targetFormat: null,
      onCoherentTerminal: null,
      providerBody: null,
      claudeCloaked: false,
      credentials: null,
      runtime: chatCoreRuntime
    });
    await writeAndCollect(stream, [`data: ${JSON.stringify({ response: {
      candidates: [{ content: { parts: [
        { thought: true, text: "private thought" },
        { text: "visible answer" },
      ] }, finishReason: "STOP" }],
    } })}\n\n`]);

    expect(completed).toEqual({ content: "visible answer", thinking: "private thought" });
  });
});
