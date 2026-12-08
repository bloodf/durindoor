import { describe, expect, it, vi } from "vitest";
import "../translator/registerAll.js";
import { FORMATS } from "../../open-sse/translator/formats.js";
import { MODEL_FALLBACK, ROLE, RESPONSES_ITEM } from "../../open-sse/translator/schema/index.js";
import { createSSEStream } from "../../open-sse/utils/stream.js";

const added = { type: "response.output_item.added", output_index: 0, item: { id: "m1", type: RESPONSES_ITEM.MESSAGE, role: ROLE.ASSISTANT, content: [] } };
const delta = (text) => ({ type: "response.output_text.delta", item_id: "m1", output_index: 0, content_index: 0, delta: text });
const done = { type: "response.completed", response: { id: "r1", status: "completed", output: [], usage: { input_tokens: 1, output_tokens: 2, total_tokens: 3 } } };
async function run(events, model = "requested-fixture") {
  const wire = events.map(event => "data: " + JSON.stringify(event) + "\n\n").join("");
  const output = await new Response(new Response(wire).body.pipeThrough(createSSEStream({
    targetFormat: FORMATS.OPENAI_RESPONSES, sourceFormat: FORMATS.OPENAI,
    provider: "codex", model, runtime: { appendRequestLog: vi.fn(async () => {}) },
  }))).text();
  return output.split("\n").filter(line => line.startsWith("data: {")).map(line => JSON.parse(line.slice(6)));
}
describe("Responses stream model identity (OmniRoute #22225)", () => {
  it("keeps the request model when no event names one", async () => {
    const chunks = await run([added, delta("hello"), done]);
    expect(chunks.length).toBeGreaterThan(1);
    expect([...new Set(chunks.map(chunk => chunk.model))]).toEqual(["requested-fixture"]);
  });
  it("uses the shared unknown fallback when neither side names a model", async () => {
    const chunks = await run([added, delta("hello"), done], null);
    expect(chunks.length).toBeGreaterThan(1);
    expect([...new Set(chunks.map(chunk => chunk.model))]).toEqual([MODEL_FALLBACK]);
  });
  it.each([
    { response: { id: "r1", model: " upstream-fixture " } },
    { model: " upstream-fixture " },
  ])("prefers an upstream model over the request alias: %j", async (fields) => {
    const chunks = await run([{ type: "response.created", ...fields }, added, delta("hello"), done]);
    expect(chunks.length).toBeGreaterThan(1);
    expect([...new Set(chunks.map(chunk => chunk.model))]).toEqual(["upstream-fixture"]);
  });
  it("adopts a late model without rewriting earlier output", async () => {
    const chunks = await run([added, delta("first"), { ...delta("second"), model: "upstream-fixture" }, done]);
    expect(chunks.find(chunk => chunk.choices?.[0]?.delta?.content === "first").model).toBe("requested-fixture");
    expect(chunks.find(chunk => chunk.choices?.[0]?.delta?.content === "second").model).toBe("upstream-fixture");
    expect(chunks.at(-1).model).toBe("upstream-fixture");
  });
  it("ignores invalid model metadata and keeps the first named upstream model", async () => {
    const chunks = await run([{ type: "response.created", response: { model: " " } }, added, delta("first"), { ...delta("second"), model: "upstream-fixture" }, { ...delta("third"), model: 42 }, { ...done, response: { ...done.response, model: "different-fixture" } }]);
    expect(chunks.find(chunk => chunk.choices?.[0]?.delta?.content === "first").model).toBe("requested-fixture");
    expect(chunks.at(-1).model).toBe("upstream-fixture");
  });
});
