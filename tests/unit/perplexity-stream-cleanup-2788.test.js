// Issue #2788: buildStreamingResponse sliced the cleaned cumulative answer by
// the previous RAW answer length. Once a citation or tag had been removed,
// the cleaned text was shorter than the raw prefix, so each later delta lost
// its first characters ("See [1] ok" + " now" streamed "See  ok" + "w").
// The executor now tracks the cleaned prefix it already emitted and holds
// back only an ambiguous marker tail until it resolves.
//
// Every case drives PerplexityWebExecutor.execute() with stream=true against
// a closed, in-memory synthetic Perplexity SSE body (global fetch stub); no
// network or provider is contacted.
import { afterEach, describe, expect, it, vi } from "vitest";
import { PerplexityWebExecutor, cleanResponse } from "../../open-sse/executors/perplexity-web.js";

const originalFetch = global.fetch;

afterEach(() => {
  global.fetch = originalFetch;
  vi.restoreAllMocks();
});

function markdownEvent(chunk) {
  return {
    blocks: [{
      intended_usage: "ask_text_0_markdown",
      markdown_block: { progress: "IN_PROGRESS", chunks: [chunk] }
    }]
  };
}

function upstream(events) {
  const body = events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join("");
  return new Response(new Blob([body]).stream(), {
    status: 200,
    headers: { "Content-Type": "text/event-stream" }
  });
}

async function streamDeltas(events) {
  global.fetch = vi.fn(async () => upstream(events));
  const { response } = await new PerplexityWebExecutor().execute({
    model: "pplx-auto",
    body: { messages: [{ role: "user", content: "q" }], stream: true },
    stream: true,
    credentials: { apiKey: "synthetic-cookie" }
  });
  expect(response.status).toBe(200);
  const text = await response.text();
  const content = [];
  const reasoning = [];
  let finish = null;
  let sawDone = false;
  for (const line of text.split("\n")) {
    if (!line.startsWith("data: ")) continue;
    const data = line.slice(6);
    if (data === "[DONE]") {sawDone = true;continue;}
    const choice = JSON.parse(data).choices[0];
    if (choice.delta.content) content.push(choice.delta.content);
    if (choice.delta.reasoning_content) reasoning.push(choice.delta.reasoning_content);
    if (choice.finish_reason) finish = choice.finish_reason;
  }
  expect(finish).toBe("stop");
  expect(sawDone).toBe(true);
  return { content, joined: content.join(""), reasoning };
}

async function expectStreamed(chunks, expected) {
  const out = await streamDeltas([...chunks.map(markdownEvent), { final: true }]);
  expect(out.joined).toBe(expected);
  expect(out.joined).toBe(cleanResponse(chunks.join(""), false));
  return out;
}

describe("issue #2788 — perplexity-web streaming cleanup keeps later text", () => {
  it("does not drop text after a removed citation (original report)", async () => {
    const { content } = await expectStreamed(["See [1] ok", " now"], "See  ok now");
    expect(content).toEqual(["See  ok", " now"]);
  });

  it("unsplit control produces the same cleaned text", async () => {
    await expectStreamed(["See [1] ok now"], "See  ok now");
  });

  it("streams ordinary text chunk by chunk without holding it back", async () => {
    const { content } = await expectStreamed(["Hello", " there,", " world."], "Hello there, world.");
    expect(content).toEqual(["Hello", " there,", " world."]);
  });

  it("strips a citation split across chunks without leaking its pieces", async () => {
    const { joined } = await expectStreamed(["Fact [", "1", "2] stays", " true [3", "]"], "Fact  stays true ");
    expect(joined).not.toMatch(/\[|\]/);
  });

  it("strips grok tags and response wrappers split across chunks", async () => {
    const { joined } = await expectStreamed(
      ["<resp", "onse>A <gr", "ok:render type=\"x\">", "hidden</grok:", "render> B <grok:cite/", "> C</response>", " D"],
      "A  B  C D"
    );
    expect(joined).not.toMatch(/grok|response|hidden|</);
  });

  it("strips an UPPERCASE response wrapper split across chunks", async () => {
    const { joined } = await expectStreamed(["<RESP", "ONSE>Hello</RESPONSE>", " world"], "Hello world");
    expect(joined).not.toMatch(/response|</i);
  });

  it("strips a mixed-case response wrapper split across chunks", async () => {
    const { joined } = await expectStreamed(["<ReS", "pOnSe>Hello</Resp", "onse>", " world"], "Hello world");
    expect(joined).not.toMatch(/response|</i);
  });

  it("strips an XML declaration split across chunks", async () => {
    await expectStreamed(["<?x", "ml version=\"1.0\"", "?>Body [1] text"], "Body  text");
  });

  it("keeps subscripts inside a fenced block that arrives in pieces", async () => {
    await expectStreamed(["Code [1]:\n``", "`py\nx = a[0]", "\nb[1]\n``", "`\nafter [2] end"], "Code :\n```py\nx = a[0]\nb[1]\n```\nafter  end");
  });

  it("keeps subscripts inside an inline span whose closing backtick arrives later", async () => {
    await expectStreamed(["Use `arr[0]", "` then [4] go", " on"], "Use `arr[0]` then  go on");
  });

  it("keeps citation-shaped literals inside a <tool> payload split across chunks", async () => {
    await expectStreamed(
      ["Run [1] <to", "ol>write{\"c\":\"m[1", "2] + n[3]\"}</tool>", " done [5]"],
      "Run  <tool>write{\"c\":\"m[12] + n[3]\"}</tool> done "
    );
  });

  it("flushes a held-back tail at end of stream", async () => {
    const { content } = await expectStreamed(["Price is a < b and [", "x"], "Price is a < b and [x");
    expect(content.at(-1).endsWith("[x")).toBe(true);
    const tail = await expectStreamed(["Ends with [7", "]"], "Ends with ");
    expect(tail.joined).toBe("Ends with ");
    const literal = await expectStreamed(["array [", "9"], "array [9");
    expect(literal.joined).toBe("array [9");
  });

  it("keeps reasoning separate and cleans the answer after it", async () => {
    const out = await streamDeltas([
      { blocks: [{ intended_usage: "plan", plan_block: { goals: [{ description: "Look it up" }] } }] },
      markdownEvent("Answer [1] is"),
      markdownEvent(" 42 [2]."),
      { final: true }
    ]);
    expect(out.reasoning).toEqual(["Look it up\n"]);
    expect(out.joined).toBe("Answer  is 42 .");
  });
});
