import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../translator/registerAll.js";
import { FORMATS } from "../../open-sse/translator/formats.js";
import { ROLE, OPENAI_FINISH } from "../../open-sse/translator/schema/index.js";
import { createSSEStream } from "../../open-sse/utils/stream.js";
import { geminiToOpenAIResponse } from "../../open-sse/translator/response/gemini-to-openai.js";

beforeEach(() => vi.stubEnv("USAGE_BUFFER_TOKENS", "0"));
afterEach(() => vi.unstubAllEnvs());

const firstUsage = { promptTokenCount: 7, candidatesTokenCount: 2, totalTokenCount: 9 };
const lastUsage = { promptTokenCount: 8, candidatesTokenCount: 4, totalTokenCount: 12 };
const frame = (parts, usageMetadata = lastUsage) => ({
  responseId: "duplicate-finish-fixture", modelVersion: "gemini-fixture",
  candidates: [{ index: 0, content: { role: ROLE.MODEL, parts }, finishReason: "STOP" }],
  usageMetadata,
});
async function stream(frames, includeUsage = true, suffix = "\n\n") {
  const input = frames.map(value => `data: ${JSON.stringify(value)}`).join("\n\n") + suffix;
  const onStreamComplete = vi.fn();
  const output = await new Response(new Response(input).body.pipeThrough(createSSEStream({
    targetFormat: FORMATS.GEMINI, sourceFormat: FORMATS.OPENAI,
    provider: "gemini", model: "gemini-fixture",
    body: includeUsage === null ? {} : { stream_options: { include_usage: includeUsage } },
    providerBody: { contents: [] },
    runtime: { appendRequestLog: vi.fn(async () => {}) }, onStreamComplete,
  }))).text();
  const chunks = output.split("\n").filter(line => line.startsWith("data: {")).map(line => JSON.parse(line.slice(6)));
  return { chunks, onStreamComplete, output };
}
const finishes = chunks => chunks.flatMap(chunk => chunk.choices || []).map(choice => choice.finish_reason).filter(Boolean);

describe("OmniRoute #22210 Gemini repeated terminal frames", () => {
  it("emits one finish and one unchanged usage receipt", async () => {
    const { chunks, output } = await stream([frame([{ text: "hello" }]), frame([]), frame([])]);
    expect(finishes(chunks)).toEqual([OPENAI_FINISH.STOP]);
    expect(chunks.filter(chunk => chunk.usage)).toHaveLength(1);
    expect(output.match(/data: \[DONE\]/g)).toHaveLength(1);
  });
  it("delivers changed trailing usage without a second finish", async () => {
    const { chunks, onStreamComplete } = await stream([frame([{ text: "hello" }], firstUsage), frame([])]);
    expect(finishes(chunks)).toEqual([OPENAI_FINISH.STOP]);
    expect(chunks.at(-1)).toMatchObject({ choices: [], usage: { prompt_tokens: 8, completion_tokens: 4, total_tokens: 12 } });
    expect(onStreamComplete.mock.calls[0][1]).toMatchObject({ prompt_tokens: 8, completion_tokens: 4, total_tokens: 12 });
  });
  it.each(["\n\n", ""])("applies the client buffer once, retaining raw accounting (suffix %j)", async suffix => {
    vi.stubEnv("USAGE_BUFFER_TOKENS", "2000");
    const { chunks, onStreamComplete } = await stream([frame([{ text: "hello" }], firstUsage), frame([])], true, suffix);
    expect(chunks.filter(chunk => chunk.choices?.length === 0)).toHaveLength(1);
    expect(chunks.at(-1).usage).toMatchObject({ prompt_tokens: 2008, completion_tokens: 4, total_tokens: 2012 });
    expect(onStreamComplete.mock.calls[0][1]).toMatchObject({ prompt_tokens: 8, completion_tokens: 4, total_tokens: 12 });
  });
  it.each([false, null])("requires an explicit usage-only opt-in (%j)", async includeUsage => {
    const { chunks } = await stream([frame([{ text: "hello" }], firstUsage), frame([])], includeUsage);
    expect(finishes(chunks)).toEqual([OPENAI_FINISH.STOP]);
    expect(chunks.filter(chunk => chunk.choices?.length === 0)).toHaveLength(0);
  });
  it.each(["\n\n", ""])("recovers usage absent from the first terminal (suffix %j)", async suffix => {
    const withoutUsage = frame([{ text: "hello" }]); delete withoutUsage.usageMetadata;
    const { chunks, onStreamComplete } = await stream([withoutUsage, frame([])], true, suffix);
    expect(finishes(chunks)).toEqual([OPENAI_FINISH.STOP]);
    expect(chunks.filter(chunk => chunk.choices?.length === 0)).toHaveLength(1);
    expect(chunks.at(-1)).toMatchObject({ choices: [], usage: { prompt_tokens: 8, completion_tokens: 4, total_tokens: 12 } });
    expect(onStreamComplete.mock.calls[0][1]).toMatchObject({ prompt_tokens: 8, completion_tokens: 4, total_tokens: 12 });
  });
  it("deduplicates an unterminated repeated trailer", async () => {
    const { chunks } = await stream([frame([{ text: "hello" }]), frame([])], true, "");
    expect(finishes(chunks)).toEqual([OPENAI_FINISH.STOP]);
    expect(chunks.filter(chunk => chunk.usage)).toHaveLength(1);
  });
  it("honors usage opt-out on an unterminated changed trailer", async () => {
    const { chunks } = await stream([frame([{ text: "hello" }], firstUsage), frame([])], false, "");
    expect(finishes(chunks)).toEqual([OPENAI_FINISH.STOP]);
    expect(chunks.filter(chunk => chunk.choices?.length === 0)).toHaveLength(0);
  });
  it("keeps one tool-call finish", async () => {
    const { chunks } = await stream([frame([{ functionCall: { name: "lookup", args: { q: "x" } } }]), frame([])]);
    expect(finishes(chunks)).toEqual([OPENAI_FINISH.TOOL_CALLS]);
    expect(chunks.flatMap(chunk => chunk.choices?.[0]?.delta?.tool_calls || [])).toHaveLength(1);
  });
  it("does not emit a repeated finish without usage and resets with a fresh state", () => {
    const state = { toolCalls: new Map() };
    expect(finishes(geminiToOpenAIResponse(frame([{ text: "hello" }]), state))).toHaveLength(1);
    const withoutUsage = frame([]); delete withoutUsage.usageMetadata;
    expect(geminiToOpenAIResponse(withoutUsage, state)).toBeNull();
    expect(finishes(geminiToOpenAIResponse(frame([]), { toolCalls: new Map() }))).toHaveLength(1);
  });
});
