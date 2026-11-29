// #2788: streaming cleanup must follow the cleaned cursor. The builder used to
// clean the cumulative raw answer and slice at the previous raw length, so a
// removed citation shortened the prefix and later characters were skipped.
// These cases drive the real executor with inert upstream frames. Transport
// is replaced before the executor import and never leaves the process.
const transport = vi.hoisted(() => {
  const state = { next: null, calls: [] };
  const fetchImpl = vi.fn(async (url, options) => {
    state.calls.push({ url: String(url), headers: options?.headers });
    if (!state.next) throw new Error("closed transport");
    return state.next();
  });
  vi.stubGlobal("fetch", fetchImpl);
  return { state, fetchImpl };
});

vi.mock("../../open-sse/utils/proxyFetch.js", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    proxyAwareFetch: (url, options, proxyOptions) => transport.fetchImpl(url, options, proxyOptions),
  };
});

import { beforeEach, describe, expect, it, vi } from "vitest";
import { PerplexityWebExecutor, cleanResponse } from "../../open-sse/executors/perplexity-web.js";
import { isString } from "../../src/shared/utils/typeChecks.js";

beforeEach(() => {
  transport.state.calls.length = 0;
  transport.state.next = null;
});

async function streamCleaned(cumulative) {
  let releaseSecond = () => {};
  const gate = new Promise((resolve) => { releaseSecond = resolve; });
  let pulled = 0;
  const encoder = new TextEncoder();
  const payloads = cumulative.map((text, index) => {
    const event = { text, status: index === cumulative.length - 1 ? "COMPLETED" : "PENDING" };
    return `data: ${JSON.stringify(event)}\n\n`;
  });
  payloads.push("data: [DONE]\n\n");
  transport.state.next = () => new Response(new ReadableStream({
    async pull(controller) {
      if (pulled === 1) await gate;
      if (pulled >= payloads.length) {
        controller.close();
        return;
      }
      controller.enqueue(encoder.encode(payloads[pulled]));
      pulled += 1;
    },
  }), { status: 200, headers: { "Content-Type": "text/event-stream" } });

  const { response } = await new PerplexityWebExecutor().execute({
    model: "pplx-auto",
    body: { messages: [{ role: "user", content: "inert" }], stream: true },
    stream: true,
    credentials: {},
  });
  expect(response.status).toBe(200);
  const call = transport.state.calls.at(-1);
  expect(call.url).toContain("perplexity");
  expect(call.headers?.Authorization).toBeUndefined();
  expect(call.headers?.Cookie).toBeUndefined();

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let raw = "";
  const readBounded = () => Promise.race([
    reader.read(),
    new Promise((resolve) => setTimeout(() => resolve(null), 1000)),
  ]);
  let early = false;
  try {
    while (!raw.includes("\"content\":")) {
      const chunk = await readBounded();
      if (!chunk || chunk.done) break;
      raw += decoder.decode(chunk.value, { stream: true });
    }
    early = pulled === 1 && raw.includes("\"content\":");
  } finally {
    releaseSecond();
  }
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    raw += decoder.decode(chunk.value, { stream: true });
  }
  expect(early).toBe(true);

  const contents = [];
  for (const line of raw.split("\n")) {
    if (!line.startsWith("data: {")) continue;
    const content = JSON.parse(line.slice(6)).choices[0].delta.content;
    if (isString(content)) contents.push(content);
  }
  expect(contents.length).toBeGreaterThan(1);
  expect(contents.join("")).toBe(cleanResponse(cumulative.at(-1), false));
  return contents;
}

// A markdown block carries the answer without the trimming the plain text
// event applies, so the scanner sees exactly the characters under test.
async function streamMarkdownText(text) {
  const payloads = [
    `data: ${JSON.stringify({
      blocks: [{ intended_usage: "markdown", markdown_block: { chunks: [text], progress: "DONE" } }],
      status: "COMPLETED",
    })}\n\n`,
    "data: [DONE]\n\n",
  ];
  let index = 0;
  const encoder = new TextEncoder();
  transport.state.next = () => new Response(new ReadableStream({
    async pull(controller) {
      if (index >= payloads.length) {
        controller.close();
        return;
      }
      controller.enqueue(encoder.encode(payloads[index]));
      index += 1;
    },
  }), { status: 200, headers: { "Content-Type": "text/event-stream" } });

  const { response } = await new PerplexityWebExecutor().execute({
    model: "pplx-auto",
    body: { messages: [{ role: "user", content: "inert" }], stream: true },
    stream: true,
    credentials: {},
  });
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let raw = "";
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    raw += decoder.decode(chunk.value, { stream: true });
  }
  const contents = [];
  for (const line of raw.split("\n")) {
    if (!line.startsWith("data: {")) continue;
    const content = JSON.parse(line.slice(6)).choices[0].delta.content;
    if (isString(content)) contents.push(content);
  }
  return contents;
}

describe("perplexity streamed cleanup #2788", () => {
  it("emits the cleaned delta after a raw citation and later text", async () => {
    const contents = await streamCleaned(["See [1] ok", "See [1] ok now"]);
    expect(contents).toEqual(["See  ok", " now"]);
    expect(contents.join("")).toBe("See  ok now");
  });

  it("holds split citation and tag delimiters until they resolve", async () => {
    expect(await streamCleaned(["See [", "See [1] ok"])).toEqual(["See ", " ok"]);
    expect(await streamCleaned([
      "Hi <resp",
      "Hi <response>there</response>!",
    ])).toEqual(["Hi ", "there!"]);
    expect(await streamCleaned([
      "X <gro",
      "X <grok:a>z</grok:a> Y",
    ])).toEqual(["X ", " Y"]);
  });

  it("removes several citations and tags without dropping later text", async () => {
    const full = "A [1] B <?xml version=\"1.0\"?> C <grok:z>no</grok:z> D [2] E";
    const contents = await streamCleaned([
      "A [1] B <?xml version=\"1.0\"?> C ",
      full,
    ]);
    // text events are trimmed, so the first frame's trailing space is not raw yet.
    expect(contents[0]).toBe("A  B  C");
    expect(contents.join("")).toBe("A  B  C  D  E");
    expect(contents.at(-1)).toContain("E");
    expect(contents[0].includes("E")).toBe(false);
  });

  it("delivers ordinary text unchanged and in pieces", async () => {
    expect(await streamCleaned(["Hello", "Hello, world"])).toEqual(["Hello", ", world"]);
  });

  it("keeps fenced, inline, and tool brackets while stripping prose citations", async () => {
    const fenced = await streamCleaned([
      "```py\nz = c[7]",
      "```py\nz = c[7]\n``` tail [3] x",
    ]);
    expect(fenced.join("")).toBe("```py\nz = c[7]\n``` tail  x");
    expect(fenced[0]).toContain("c[7]");

    const inline = await streamCleaned(["Use `arr[1]", "Use `arr[1]` now"]);
    expect(inline).toEqual(["Use `arr", "[1]` now"]);
    expect(inline.join("")).toContain("arr[1]");

    const tool = await streamCleaned([
      "<tool>write_file{arr[0]",
      "<tool>write_file{arr[0] + m[12]}</tool> [4] ok",
    ]);
    expect(tool.join("")).toBe("<tool>write_file{arr[0] + m[12]}</tool>  ok");
    expect(tool.join("")).toContain("m[12]");
  });

  it("strips unsplit grok, xml, and response controls and keeps a literal less-than", async () => {
    const raw = "Go <?xml version=\"1.0\"?><grok:note>hidden</grok:note><grok:x/><response>Keep</response> on";
    const contents = await streamCleaned([
      "Go ",
      "Go <?xml version=\"1.0\"?><grok:note>hidden</grok:note><grok:x/><response>Keep</response>",
      raw,
    ]);
    expect(contents).toEqual(["Go", " Keep", " on"]);
    expect(contents.join("")).toBe("Go Keep on");
    expect(await streamCleaned(["1 < 2", "1 < 2 ok"])).toEqual(["1 < 2", " ok"]);
  });

  // A literal extended keyword is prose, not a control: the character behind
  // "response" is a word character, so no word boundary follows it and the
  // scanner must not hold it back. The first chunk therefore reaches the
  // client right away instead of waiting for a delimiter that never comes.
  it("keeps a literal extended response keyword and emits the first chunk at once", async () => {
    const extra = await streamCleaned([
      "Keep </response_extra> literal",
      "Keep </response_extra> literal now",
    ]);
    expect(extra[0]).toBe("Keep </response_extra> literal");
    expect(extra.join("")).toBe("Keep </response_extra> literal now");

    const suffixed = await streamCleaned([
      "Keep </responsex> literal",
      "Keep </responsex> literal now",
    ]);
    expect(suffixed[0]).toBe("Keep </responsex> literal");
    expect(suffixed.join("")).toBe("Keep </responsex> literal now");
  });

  // The response scan must not re-case the rest of the answer for every
  // literal "<" it meets, which made the inspected characters grow with the
  // square of the answer length. "1 < 2 " repeated 8/16/32 times is 48/96/192
  // characters; the scan inspects 80/168/344 of them now, against 200/784/3104
  // before. The bound below is an upper limit only, so an implementation that
  // compares case-insensitively without lowercasing the answer still passes.
  it("inspects a bounded prefix per literal less-than", async () => {
    for (const repeats of [8, 16, 32]) {
      const text = "1 < 2 ".repeat(repeats);
      const spy = vi.spyOn(String.prototype, "toLowerCase");
      let inspected = 0;
      try {
        await streamMarkdownText(text);
        for (const context of spy.mock.contexts) inspected += String(context ?? "").length;
      } finally {
        spy.mockRestore();
      }
      expect(inspected).toBeLessThanOrEqual(4 * text.length);
    }
  });
});
