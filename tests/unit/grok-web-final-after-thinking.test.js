import { afterEach, describe, expect, it, vi } from "vitest";

// Transport boundary: every provider send leaves the process through
// proxyAwareFetch. The mock is installed before the executor import, so no
// request can reach the network. Credentials are inert placeholders and the
// mocked body is a closed, finite NDJSON transport.
const proxyFetch = vi.hoisted(() => vi.fn());
vi.mock("../../open-sse/utils/proxyFetch.js", () => ({ proxyAwareFetch: proxyFetch }));

import { GrokWebExecutor } from "../../open-sse/executors/grok-web.js";

const executor = new GrokWebExecutor();

// One closed grok.com NDJSON frame.
const frame = (response) => `${JSON.stringify({ result: { response } })}\n`;

// The upstream closes its thinking phase with a marked model response and then
// sends the final answer as an unmarked model response.
const markedThinkingThenFinal =
  frame({ isThinking: true, modelResponse: { message: "dummy-thought" } }) +
  frame({ isThinking: false, modelResponse: { message: "dummy-final" } });

const run = (model, stream, frames) => {
  proxyFetch.mockResolvedValue(new Response(frames));
  return executor.execute({
    model,
    body: { messages: [{ role: "user", content: "input prompt" }] },
    stream,
    credentials: { apiKey: "fake-session" },
  });
};

// The real extractor and the real NDJSON reader run in both modes; only the
// transport is replaced. Both modes expose the same content and reasoning.
const collect = async (response, stream) => {
  if (!stream) {
    const body = await response.json();
    const message = body.choices[0].message;
    return { content: message.content || "", reasoning: message.reasoning_content || "" };
  }
  const text = await response.text();
  const deltas = text
    .split("\n\n")
    .filter((entry) => entry.startsWith("data: {"))
    .map((entry) => JSON.parse(entry.slice(6)))
    .flatMap((chunk) => chunk.choices[0].delta);
  return {
    content: deltas.map((delta) => delta.content || "").join(""),
    reasoning: deltas.map((delta) => delta.reasoning_content || "").join(""),
  };
};

afterEach(() => proxyFetch.mockReset());

describe("Grok Web final answer after a thinking result (#2789)", () => {
  for (const [mode, stream] of [["buffered", false], ["streamed", true]]) {
    it(`keeps the final answer for a non-thinking model in ${mode} mode`, async () => {
      const { response } = await run("grok-4", stream, markedThinkingThenFinal);
      const { content, reasoning } = await collect(response, stream);
      expect(content).toBe("dummy-final");
      expect(reasoning).toBe("");
    });

    it(`separates reasoning from the final answer for a thinking model in ${mode} mode`, async () => {
      const { response } = await run("grok-4-thinking", stream, markedThinkingThenFinal);
      const { content, reasoning } = await collect(response, stream);
      expect(reasoning).toBe("dummy-thought");
      expect(content).toBe("dummy-final");
    });

    it(`hides a marked thinking result from a non-thinking model in ${mode} mode`, async () => {
      const { response } = await run("grok-4", stream,
        frame({ isThinking: true, modelResponse: { message: "dummy-thought" } }));
      const { content, reasoning } = await collect(response, stream);
      expect(content).toBe("");
      expect(reasoning).toBe("");
    });

    it(`keeps an ordinary token answer in ${mode} mode`, async () => {
      const { response } = await run("grok-4", stream, frame({ token: "dummy-answer" }));
      const { content, reasoning } = await collect(response, stream);
      expect(content).toBe("dummy-answer");
      expect(reasoning).toBe("");
    });

    it(`keeps a plain final answer in ${mode} mode`, async () => {
      const { response } = await run("grok-4", stream, frame({ modelResponse: { message: "dummy-answer" } }));
      const { content, reasoning } = await collect(response, stream);
      expect(content).toBe("dummy-answer");
      expect(reasoning).toBe("");
    });
  }
});
