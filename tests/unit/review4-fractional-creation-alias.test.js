import { chatCoreRuntime } from "../../src/sse/services/chatCoreRuntime.js";
import "../translator/registerAll.js";
import { describe, expect, it, vi } from "vitest";
import { toResponsesUsage } from "../../open-sse/translator/concerns/usage.js";
import { initState, translateResponse } from "../../open-sse/translator/index.js";
import { FORMATS } from "../../open-sse/translator/formats.js";
import { createSSEStream } from "../../open-sse/utils/stream.js";
import { canonicalizeUsage, extractUsage, normalizeUsage } from "../../open-sse/utils/usageTracking.js";

vi.mock("@/lib/usageDb.js", () => ({
  appendRequestLog: vi.fn(async () => {}),
  trackPendingRequest: vi.fn(),
}));

const exclusive = { prompt_tokens: 100, completion_tokens: 5, cache_read_input_tokens: 20 };
const inclusive = { prompt_tokens: 100, completion_tokens: 5, cached_tokens: 20 };
const counts = (usage) => ({ input: usage.input_tokens ?? usage.prompt_tokens,
  output: usage.output_tokens ?? usage.completion_tokens, total: usage.total_tokens });

async function translatedReceipt(usage, sourceFormat) {
  const complete = vi.fn();
  const frames = [
    { choices: [{ index: 0, delta: { content: "Hi" } }] },
    { choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage },
  ];
  const input = new ReadableStream({ start(controller) {
    for (const frame of frames) controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(frame)}\n\n`));
    controller.enqueue(new TextEncoder().encode("data: [DONE]\n\n"));
    controller.close();
  } });
  const stream = createSSEStream({ runtime: chatCoreRuntime, targetFormat: FORMATS.OPENAI, sourceFormat,
    body: { messages: [{ role: "user", content: "Hi" }] }, onStreamComplete: complete });
  const text = await new Response(input.pipeThrough(stream)).text();
  const events = [...text.matchAll(/^data: (\{.*\})$/gm)].map((match) => JSON.parse(match[1]));
  expect(complete).toHaveBeenCalledTimes(1);
  return { events, stored: canonicalizeUsage(complete.mock.calls[0][1]) };
}

describe("top-level creation alias integer contract", () => {
  it("matches direct Claude-shaped client and storage counts", () => {
    const raw = { input_tokens: 100, output_tokens: 5, cache_read_input_tokens: 20, cache_creation_tokens: 2.5 };
    expect(counts(toResponsesUsage(raw))).toEqual({ input: 120, output: 5, total: 125 });
    expect(counts(canonicalizeUsage(raw))).toEqual({ input: 120, output: 5, total: 125 });
  });

  it.each([2.5, 0.5, "30", NaN, Infinity, -Infinity, -1])("rejects invalid exclusive alias %s at direct accounting boundary", (alias) => {
    const raw = { ...exclusive, cache_creation_tokens: alias };
    const client = toResponsesUsage(raw);
    expect(counts(client)).toEqual({ input: 120, output: 5, total: 125 });
    expect(client.cache_creation_input_tokens).toBeUndefined();
    for (const receipt of [raw, normalizeUsage(raw)]) {
      const stored = canonicalizeUsage(receipt);
      expect(counts(stored)).toEqual({ input: 120, output: 5, total: 125 });
      expect(counts(stored)).toEqual(counts(client));
      expect(stored.cache_creation_input_tokens).toBe(0);
    }
  });

  it.each([[2.5, 120, 125, 0], [30, 150, 155, 30]])("matches registered Responses translation and storage for alias %s", (alias, input, total, creation) => {
    const raw = { ...exclusive, cache_creation_tokens: alias };
    const state = initState(FORMATS.OPENAI_RESPONSES);
    const events = translateResponse(FORMATS.OPENAI, FORMATS.OPENAI_RESPONSES, {
      choices: [{ index: 0, delta: { content: "Hi" }, finish_reason: "stop" }], usage: raw,
    }, state);
    const client = events.find((event) => event.event === "response.completed").data.response.usage;
    const stored = canonicalizeUsage(normalizeUsage(raw));
    expect(counts(client)).toEqual({ input, output: 5, total });
    expect(counts(stored)).toEqual({ input, output: 5, total });
    expect(counts(stored)).toEqual(counts(client));
    expect(stored.cache_creation_input_tokens).toBe(creation);
    expect(client.cache_creation_input_tokens ?? 0).toBe(creation);
    expect(canonicalizeUsage(stored)).toEqual(stored);
    expect(counts(toResponsesUsage(client))).toEqual(counts(client));
  });

  it.each([[2.5, 80, 0], [30, 50, 30]])("rejects only invalid inclusive alias %s in Claude translation", async (alias, input, creation) => {
    const raw = { ...inclusive, cache_creation_tokens: alias };
    const { events, stored } = await translatedReceipt(raw, FORMATS.CLAUDE);
    const client = events.find((event) => event.type === "message_delta").usage;
    expect(client).toEqual({ input_tokens: input, output_tokens: 5, cache_read_input_tokens: 20,
      ...(creation ? { cache_creation_input_tokens: creation } : {}) });
    expect(stored).toMatchObject({ prompt_tokens: 100, completion_tokens: 5, total_tokens: 105,
      cached_tokens: 20, cache_creation_input_tokens: creation });
    for (const receipt of [raw, normalizeUsage(raw), extractUsage({ usage: raw })]) {
      expect(canonicalizeUsage(receipt)).toEqual(stored);
    }
  });

  it.each([[0, 0, 120], [null, 30, 150], [2.5, 2.5, 122.5], ["2.5", 2.5, 122.5]])("preserves canonical creation %s and nullish alias precedence", (canonical, creation, input) => {
    const raw = { ...exclusive, cache_creation_input_tokens: canonical, cache_creation_tokens: 30 };
    for (const receipt of [raw, normalizeUsage(raw)]) {
      expect(canonicalizeUsage(receipt)).toMatchObject({ prompt_tokens: input, completion_tokens: 5,
        total_tokens: input + 5, cache_creation_input_tokens: creation });
    }
  });

  it("preserves genuine nested provider measurements and canonical compatibility", () => {
    expect(normalizeUsage({ ...inclusive, cache_write_tokens: 2.5 })).toEqual(inclusive);
    for (const extra of [{ prompt_tokens_details: { cache_creation_tokens: 2.5 } },
      { cache_creation_input_tokens: "2.5" }]) {
      expect(normalizeUsage({ ...inclusive, ...extra }).cache_creation_input_tokens).toBe(2.5);
    }
  });
});
