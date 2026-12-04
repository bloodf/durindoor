import { describe, expect, it, vi } from "vitest";
import "../translator/registerAll.js";
import { FORMATS } from "../../open-sse/translator/formats.js";
import { ROLE, OPENAI_FINISH, MODEL_FALLBACK } from "../../open-sse/translator/schema/index.js";
import { translateResponse, initState } from "../../open-sse/translator/index.js";
import { translateNonStreamingResponse } from "../../open-sse/handlers/chatCore/nonStreamingHandler.js";
import { translateOpenAIToClaudeIfNeeded } from "../../open-sse/translator/response/openai-to-claude-json.js";
import { canonicalizeUsage, extractUsage, normalizeUsage } from "../../open-sse/utils/usageTracking.js";
import { extractUsageFromResponse, buildRequestDetail } from "../../open-sse/handlers/chatCore/requestDetail.js";
import { createSSETransformStreamWithLogger } from "../../open-sse/utils/stream.js";

// The stream boundary needs the injected request-log sink; this fixture has no
// @/lib mocks, so it supplies a local one.
const runtime = { appendRequestLog: vi.fn(async () => {}) };
// Map the old positional test-call arguments (index -> name per the former
// signature) onto the factory's options object; unset ones keep their defaults.
const POSITIONAL_FIELDS = {
  13: ["provider", "reqLogger", "toolNameMap", "model", "connectionId", "body", "onStreamComplete", "apiKey", "targetFormat", "onCoherentTerminal", "providerBody", "claudeCloaked", "credentials"],
  16: ["targetFormat", "sourceFormat", "provider", "reqLogger", "toolNameMap", "model", "connectionId", "body", "onStreamComplete", "apiKey", "claudeClassifierCompat", "onCoherentTerminal", "providerBody", "credentials", "claudeCloaked", "nativeGemini"]
};
const withRuntime = (factory, position) => (...args) =>
  factory({ ...Object.fromEntries(POSITIONAL_FIELDS[position].map((name, index) => [name, args[index]])), runtime: runtime });
const translateStream = withRuntime(createSSETransformStreamWithLogger, 16);

const body = (usage) => ({
  id: "chatcmpl-2704", object: "chat.completion", model: MODEL_FALLBACK,
  choices: [{ index: 0, message: { role: ROLE.ASSISTANT, content: "OK" }, finish_reason: OPENAI_FINISH.STOP }], usage,
});
const chunk = (usage) => ({ choices: [], usage });
function streamed(usage) {
  const state = initState(FORMATS.CLAUDE);
  for (const event of [
    { choices: [{ index: 0, delta: { content: "OK" }, finish_reason: null }] },
    { choices: [{ index: 0, delta: {}, finish_reason: OPENAI_FINISH.STOP }] }, chunk(usage),
  ]) translateResponse(FORMATS.OPENAI, FORMATS.CLAUDE, event, state);
  return state.usage;
}

const conflicts = [
  ["flat before input detail", { cached_tokens: 20, input_tokens_details: { cached_tokens: 7 } }, { input_tokens: 80, output_tokens: 5, cache_read_input_tokens: 20 }, 100, 20],
  ["prompt detail zero before flat", { prompt_tokens_details: { cached_tokens: 0 }, cached_tokens: 20 }, { input_tokens: 100, output_tokens: 5, cache_read_input_tokens: 0 }, 100, 0],
  ["flat zero before Claude", { cached_tokens: 0, cache_read_input_tokens: 20 }, { input_tokens: 100, output_tokens: 5, cache_read_input_tokens: 0 }, 100, 0],
  ["Claude before hit", { cache_read_input_tokens: 11, prompt_cache_hit_tokens: 30 }, { input_tokens: 89, output_tokens: 5, cache_read_input_tokens: 11 }, 111, 11],
  ["hit alone", { prompt_cache_hit_tokens: 30 }, { input_tokens: 70, output_tokens: 5, cache_read_input_tokens: 30 }, 100, 30],
  ["overprompt", { cached_tokens: 130 }, { input_tokens: 0, output_tokens: 5, cache_read_input_tokens: 100 }, 100, 130],
];
const aliases = [
  ["prompt detail", (v) => ({ prompt_tokens_details: { cached_tokens: v } }), 100],
  ["flat", (v) => ({ cached_tokens: v }), 100],
  ["input detail", (v) => ({ input_tokens_details: { cached_tokens: v } }), 100],
  ["Claude", (v) => ({ cache_read_input_tokens: v }), 120],
  ["hit", (v) => ({ prompt_cache_hit_tokens: v }), 100],
];
const rows = [...conflicts];
for (const invalid of [null, -1, "20", NaN, Infinity, -Infinity]) {
  rows.push([`invalid prompt detail falls through: ${String(invalid)}`, { prompt_tokens_details: { cached_tokens: invalid }, cached_tokens: 20 }, { input_tokens: 80, output_tokens: 5, cache_read_input_tokens: 20 }, 100, 20]);
  rows.push([`invalid flat falls through: ${String(invalid)}`, { cached_tokens: invalid, input_tokens_details: { cached_tokens: 7 } }, { input_tokens: 93, output_tokens: 5, cache_read_input_tokens: 7 }, 100, 7]);
  rows.push([`invalid input detail falls through: ${String(invalid)}`, { input_tokens_details: { cached_tokens: invalid }, cache_read_input_tokens: 11 }, { input_tokens: 89, output_tokens: 5, cache_read_input_tokens: 11 }, 111, 11]);
  rows.push([`invalid Claude falls through: ${String(invalid)}`, { cache_read_input_tokens: invalid, prompt_cache_hit_tokens: 30 }, { input_tokens: 70, output_tokens: 5, cache_read_input_tokens: 30 }, 130, 30]);
}
for (const [alias, fields, prompt] of aliases) {
  rows.push([`${alias} positive`, fields(20), { input_tokens: 80, output_tokens: 5, cache_read_input_tokens: 20 }, prompt, 20]);
  rows.push([`${alias} zero`, fields(0), { input_tokens: 100, output_tokens: 5, cache_read_input_tokens: 0 }, 100, 0]);
  for (const value of [null, undefined, -1, "20", NaN, Infinity, -Infinity]) {
    rows.push([`${alias} rejects ${String(value)}`, fields(value), { input_tokens: 100, output_tokens: 5 }, 100, 0]);
  }
}

describe("issue 2704 measured cache-read precedence", () => {
  it.each(rows)("JSON, SSE translator and storage: %s", (_name, fields, expectedClient, prompt, cached) => {
    const usage = { prompt_tokens: 100, completion_tokens: 5, ...fields };
    expect(translateOpenAIToClaudeIfNeeded(body(usage), FORMATS.CLAUDE).usage).toEqual(expectedClient);
    expect(translateNonStreamingResponse(body(usage), FORMATS.OPENAI, FORMATS.CLAUDE).usage).toEqual(expectedClient);
    expect(streamed(usage)).toEqual(expectedClient);
    const stored = { prompt_tokens: prompt, completion_tokens: 5, total_tokens: prompt + 5, cached_tokens: cached, cache_creation_input_tokens: 0 };
    expect(canonicalizeUsage(usage)).toEqual(stored);
    expect(extractUsageFromResponse({ usage })).toEqual(stored);
    expect(canonicalizeUsage(normalizeUsage(usage))).toEqual(stored);
    // Chat streaming extraction already converts flat read aliases to inclusive details.
    expect(canonicalizeUsage(extractUsage(chunk(usage)))).toEqual({ ...stored, prompt_tokens: 100, total_tokens: 105 });
    expect(buildRequestDetail({ providerResponse: { usage }, tokens: stored }).providerResponse).toEqual({ usage });
  });

  it.each(conflicts)("real SSE wire: %s", async (_name, fields, expected, _prompt, cached) => {
    const usage = { prompt_tokens: 100, completion_tokens: 5, ...fields };
    const events = [
      { choices: [{ index: 0, delta: { content: "OK" }, finish_reason: null }] },
      { choices: [{ index: 0, delta: {}, finish_reason: OPENAI_FINISH.STOP }] }, chunk(usage),
    ];
    const source = new ReadableStream({ start(controller) {
      controller.enqueue(new TextEncoder().encode(events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join("") + "data: [DONE]\n\n"));
      controller.close();
    } });
    let saved;
    const wire = await new Response(source.pipeThrough(translateStream(
      FORMATS.OPENAI, FORMATS.CLAUDE, "openai", null, null, MODEL_FALLBACK, null, { messages: [] },
      (_content, receipt) => { saved = receipt; },
    ))).text();
    const receipts = wire.split("\n").filter((line) => line.startsWith("data: {")).map((line) => JSON.parse(line.slice(6)));
    expect(receipts.filter((event) => event.type === "message_delta").at(-1).usage).toMatchObject(expected);
    expect(canonicalizeUsage(saved)).toMatchObject({ prompt_tokens: 100, completion_tokens: 5, cached_tokens: cached });
  });

  it("preserves native Anthropic exclusive input and creation receipts", () => {
    const usage = { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 130, cache_creation_input_tokens: 7 };
    expect(translateNonStreamingResponse({ type: "message", usage }, FORMATS.CLAUDE, FORMATS.CLAUDE).usage).toEqual(usage);
    const expected = { prompt_tokens: 147, completion_tokens: 5, total_tokens: 152, cached_tokens: 130, cache_creation_input_tokens: 7 };
    expect(canonicalizeUsage(usage)).toEqual(expected);
    expect(extractUsageFromResponse({ usage })).toEqual(expected);
    expect(canonicalizeUsage(extractUsage({ type: "message_start", message: { usage } }))).toEqual(expected);
  });

  it("clamps a read against an explicitly zero inclusive prompt without losing storage evidence", () => {
    const usage = { prompt_tokens: 0, completion_tokens: 5, cached_tokens: 20 };
    const expected = { input_tokens: 0, output_tokens: 5, cache_read_input_tokens: 0 };
    expect(translateOpenAIToClaudeIfNeeded(body(usage), FORMATS.CLAUDE).usage).toEqual(expected);
    expect(translateNonStreamingResponse(body(usage), FORMATS.OPENAI, FORMATS.CLAUDE).usage).toEqual(expected);
    expect(streamed(usage)).toEqual(expected);
    expect(canonicalizeUsage(usage)).toEqual({ prompt_tokens: 0, completion_tokens: 5, total_tokens: 5, cached_tokens: 20, cache_creation_input_tokens: 0 });
  });

  it("selects the DeepSeek hit as a Chat fallback with exclusive creation", () => {
    const usage = { prompt_tokens: 100, completion_tokens: 20, cache_creation_input_tokens: 10, prompt_cache_hit_tokens: 40 };
    const expected = { prompt_tokens: 150, completion_tokens: 20, total_tokens: 170, cached_tokens: 40, cache_creation_input_tokens: 10 };
    expect(canonicalizeUsage(usage)).toEqual(expected);
    expect(extractUsageFromResponse({ usage })).toEqual(expected);
  });

  it("ignores the DeepSeek hit alias on native Responses usage", async () => {
    const usage = { input_tokens: 100, output_tokens: 20, total_tokens: 120, prompt_cache_hit_tokens: 40 };
    const expected = { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120, cached_tokens: 0, cache_creation_input_tokens: 0 };
    expect(canonicalizeUsage(usage)).toEqual(expected);
    expect(extractUsageFromResponse({ usage })).toEqual(expected);
    expect(canonicalizeUsage(extractUsage({ type: "response.completed", response: { usage } }))).toEqual(expected);
    const completed = { type: "response.completed", response: { id: "resp_2704", object: "response", status: "completed", output: [], usage } };
    const source = new ReadableStream({ start(controller) {
      controller.enqueue(new TextEncoder().encode(`event: response.completed\ndata: ${JSON.stringify(completed)}\n\n`));
      controller.close();
    } });
    let saved;
    await new Response(source.pipeThrough(translateStream(
      FORMATS.OPENAI_RESPONSES, FORMATS.OPENAI_RESPONSES, "openai", null, null, MODEL_FALLBACK, null, { input: [] },
      (_content, receipt) => { saved = receipt; },
    ))).text();
    expect(canonicalizeUsage(saved)).toEqual(expected);
  });
});
