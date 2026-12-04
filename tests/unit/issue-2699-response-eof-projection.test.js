import "../translator/registerAll.js";
import { describe, expect, it, vi } from "vitest";
import { FORMATS } from "../../open-sse/translator/formats.js";
import { createSSEStream, createSSETransformStreamWithLogger } from "../../open-sse/utils/stream.js";
import { chatCoreRuntime } from "../../src/sse/services/chatCoreRuntime.js";

// Map the old positional test-call arguments (index -> name per the former
// signature) onto the factory's options object; unset ones keep their defaults.
const POSITIONAL_FIELDS = {
  13: ["provider", "reqLogger", "toolNameMap", "model", "connectionId", "body", "onStreamComplete", "apiKey", "targetFormat", "onCoherentTerminal", "providerBody", "claudeCloaked", "credentials"],
  16: ["targetFormat", "sourceFormat", "provider", "reqLogger", "toolNameMap", "model", "connectionId", "body", "onStreamComplete", "apiKey", "claudeClassifierCompat", "onCoherentTerminal", "providerBody", "credentials", "claudeCloaked", "nativeGemini"]
};
const withRuntime = (factory, position) => (...args) =>
  factory({ ...Object.fromEntries(POSITIONAL_FIELDS[position].map((name, index) => [name, args[index]])), runtime: chatCoreRuntime });
const translateStream = withRuntime(createSSETransformStreamWithLogger, 16);

const credentials = { apiKey: "fixture-private-api-key", accessToken: "fixture-private-access-token" };
vi.mock("@/lib/usageDb.js", () => ({
  appendRequestLog: vi.fn(() => Promise.resolve()), trackPendingRequest: vi.fn(),
}));
vi.mock("../../open-sse/providers/pricing.js", () => ({
  getPricingForModel: vi.fn(() => ({ input: 1, output: 2 })),
  calculateCostFromTokens: vi.fn((usage) => (usage.prompt_tokens + 2 * usage.completion_tokens) / 1_000_000),
}));
const receipt = (total) => ({
  type: "response.completed",
  response: {
    id: "resp_2698", model: "fixture-model", status: "completed", output: [],
    usage: {
      input_tokens: 80, output_tokens: 9,
      ...(total === undefined ? {} : { total_tokens: total }),
      input_tokens_details: { cached_tokens: 20 },
      output_tokens_details: { reasoning_tokens: 3 },
    },
  },
});

async function run(total = 109, native = false, ending = "\n\ndata: [DONE]\n\n", bytewise = false, event = receipt(total)) {
  const onStreamComplete = vi.fn();
  const reqLogger = { appendProviderChunk: vi.fn() };
  const input = `data: ${JSON.stringify(event)}${ending}`;
  const stream = native ? createSSEStream({
    mode: "passthrough",
    targetFormat: FORMATS.OPENAI_RESPONSES,
    sourceFormat: native ? FORMATS.OPENAI_RESPONSES : FORMATS.OPENAI,
    model: "fixture-model", credentials, onStreamComplete, reqLogger, runtime: chatCoreRuntime,
  }) : translateStream(
    FORMATS.OPENAI_RESPONSES, FORMATS.OPENAI, null, reqLogger, null,
    "fixture-model", null, null, onStreamComplete, null, "off", null, null, credentials,
  );
  const bytes = new TextEncoder().encode(input);
  const source = new ReadableStream({ start(controller) {
    if (bytewise) for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
    else controller.enqueue(bytes);
    controller.close();
  } });
  const wire = await new Response(source.pipeThrough(stream)).text();
  const chunks = wire.split("\n").filter((line) => line.startsWith("data: ") && line !== "data: [DONE]")
    .map((line) => JSON.parse(line.slice(6)));
  expect(reqLogger.appendProviderChunk.mock.calls.map(([text]) => text).join("")).toBe(input);
  expect(wire).not.toContain(credentials.apiKey);
  expect(wire).not.toContain(credentials.accessToken);
  expect(onStreamComplete).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(onStreamComplete.mock.calls)).not.toContain(credentials.apiKey);
  expect(JSON.stringify(onStreamComplete.mock.calls)).not.toContain(credentials.accessToken);
  return { wire, input, chunks, saved: onStreamComplete.mock.calls[0][1] };
}

describe("issue #2699 Responses EOF projection at the stream boundary", () => {
  it.each(["\n\ndata: [DONE]\n\n", "\n", "", "\r\n"])("projects receipt at ending %j", async (ending) => {
    for (const bytewise of [false, true]) {
      const { chunks, saved, wire } = await run(109, false, ending, bytewise);
      const final = chunks.find((chunk) => chunk.choices?.[0]?.finish_reason === "stop");
      expect(final.usage).toMatchObject({
        prompt_tokens: 2080, completion_tokens: 9, total_tokens: 2109,
        prompt_tokens_details: { cached_tokens: 20 },
        completion_tokens_details: { reasoning_tokens: 3 },
        cost_usd: 0.002098,
        cost_details: { status: "estimated", source: "builtin" },
      });
      expect(saved).toMatchObject({ prompt_tokens: 80, completion_tokens: 9, total_tokens: 109,
        prompt_tokens_details: { cached_tokens: 20 }, completion_tokens_details: { reasoning_tokens: 3 } });
      expect(saved).not.toHaveProperty("cost_usd");
      expect(saved).toEqual((await run(109)).saved);
      expect(chunks.filter((chunk) => chunk.choices?.[0]?.finish_reason === "stop")).toHaveLength(1);
      expect(wire.match(/data: \[DONE\]/g)).toHaveLength(1);
    }
  });
  it("composes with negative-total normalization", async () => {
    const { chunks, saved } = await run(-1, false, "");
    expect(chunks.find((chunk) => chunk.usage).usage).toMatchObject({ prompt_tokens: 2080, completion_tokens: 9, total_tokens: 2089, cost_usd: 0.002098 });
    expect(saved.total_tokens).toBe(89);
  });
  it("keeps native Responses bytes", async () => {
    const native = await run(109, true);
    expect(native.wire).toBe(native.input);
  });
  it("forwards terminal errors without a successful finish", async () => {
    const { wire, chunks } = await run(109, false, "", true, {
      type: "response.failed", response: { status: "failed", error: { type: "server_error", message: "fixture failure" } },
    });
    expect(wire).toContain("fixture failure");
    expect(chunks.some((chunk) => chunk.choices?.[0]?.finish_reason === "stop")).toBe(false);
  });
  it("does not turn partial JSON into success", async () => {
    const onStreamComplete = vi.fn();
    const stream = createSSEStream({ mode: "translate", targetFormat: FORMATS.OPENAI_RESPONSES,
      sourceFormat: FORMATS.OPENAI, model: "fixture-model", onStreamComplete, runtime: chatCoreRuntime });
    const wire = await new Response(new Response('data: {"type":"response.completed","response":').body.pipeThrough(stream)).text();
    expect(wire).toContain("incomplete_upstream_stream");
    expect(wire).not.toContain('"finish_reason":"stop"');
    expect(onStreamComplete).toHaveBeenCalledTimes(1);
  });
});
