import "../translator/registerAll.js";
import { describe, expect, it, vi } from "vitest";
import { FORMATS } from "../../open-sse/translator/formats.js";
import { createSSEStream } from "../../open-sse/utils/stream.js";

const credentials = { apiKey: "fixture-private-api-key", accessToken: "fixture-private-access-token" };
// The stream boundary needs the injected request-log sink; this fixture has no
// @/lib mocks, so it supplies a local one.
const runtime = { appendRequestLog: vi.fn(async () => {}) };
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

async function run(total, native = false) {
  const onStreamComplete = vi.fn();
  const input = `data: ${JSON.stringify(receipt(total))}\n\ndata: [DONE]\n\n`;
  const stream = createSSEStream({
    mode: native ? "passthrough" : "translate",
    targetFormat: FORMATS.OPENAI_RESPONSES,
    sourceFormat: native ? FORMATS.OPENAI_RESPONSES : FORMATS.OPENAI,
    model: "fixture-model", credentials, onStreamComplete, runtime,
  });
  const wire = await new Response(new Response(input).body.pipeThrough(stream)).text();
  const chunks = wire.split("\n").filter((line) => line.startsWith("data: ") && line !== "data: [DONE]")
    .map((line) => JSON.parse(line.slice(6)));
  expect(wire).not.toContain(credentials.apiKey);
  expect(wire).not.toContain(credentials.accessToken);
  expect(onStreamComplete).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(onStreamComplete.mock.calls)).not.toContain(credentials.apiKey);
  expect(JSON.stringify(onStreamComplete.mock.calls)).not.toContain(credentials.accessToken);
  return { wire, input, chunks, saved: onStreamComplete.mock.calls[0][1] };
}

describe("issue #2698 Responses receipt totals at the real stream boundary", () => {
  it.each([
    ["negative", -1, 2089, 89],
    ["missing", undefined, 2089, 89],
    ["zero", 0, 2089, 89],
    ["valid independent positive", 109, 2109, 109],
    ["normal completed receipt", 89, 2089, 89],
  ])("preserves component counts and accounting for %s totals", async (_label, total, clientTotal, internalTotal) => {
    const { chunks, saved } = await run(total);
    const final = chunks.find((chunk) => chunk.choices?.[0]?.finish_reason === "stop");
    expect(final.usage).toMatchObject({
      prompt_tokens: 2080, completion_tokens: 9, total_tokens: clientTotal,
      prompt_tokens_details: { cached_tokens: 20 },
      completion_tokens_details: { reasoning_tokens: 3 },
    });
    expect(saved).toMatchObject({
      prompt_tokens: 80, completion_tokens: 9, total_tokens: internalTotal,
      prompt_tokens_details: { cached_tokens: 20 },
      completion_tokens_details: { reasoning_tokens: 3 },
    });
    expect(final.usage).not.toHaveProperty("estimated");
  });

  it.each([-1, undefined, 0, 109, 89])("leaves native Responses receipt %s unchanged", async (total) => {
    const { chunks, wire, input } = await run(total, true);
    expect(wire).toBe(input);
    expect(chunks).toEqual([receipt(total)]);
  });
});
