/**
 * #2302 boundary: the extracted Claude usage projection module owns the Claude
 * provider receipt and reaches shared stream state only through live ports.
 * Receipts are built from real Claude frames with the production extractUsage.
 */
import { describe, expect, it } from "vitest";
import { createClaudeUsageProjection } from "../../open-sse/utils/streamStages/claudeUsageProjection.js";
import { extractUsage } from "../../open-sse/utils/usageTracking.js";

function harness() {
  const live = { chars: 0, length: 0, content: [], calls: [] };
  const projection = createClaudeUsageProjection({
    getOutputChars: () => live.chars,
    addContentLength: (n) => { live.calls.push(["length", n]); live.length += n; },
    appendContent: (text) => { live.calls.push(["content", text]); live.content.push(text); }
  });
  return { live, projection };
}

const messageStart = (usage) => extractUsage({ type: "message_start", message: { usage } });
const messageDelta = (usage) => extractUsage({ type: "message_delta", usage });

describe("createClaudeUsageProjection ports", () => {
  it("rejects a missing or non-function port instead of dropping it", () => {
    const ok = { getOutputChars: () => 0, addContentLength: () => {}, appendContent: () => {} };
    expect(() => createClaudeUsageProjection()).toThrow(TypeError);
    for (const name of Object.keys(ok)) {
      expect(() => createClaudeUsageProjection({ ...ok, [name]: undefined })).toThrow(new RegExp(name));
      expect(() => createClaudeUsageProjection({ ...ok, [name]: 1 })).toThrow(TypeError);
    }
    expect(Object.keys(createClaudeUsageProjection(ok)).sort())
      .toEqual(["accumulateClaudeText", "getReceipt", "projectClaudeOutput", "recordReceipt"]);
  });
});

describe("accumulateClaudeText", () => {
  it("saves a non-empty text delta once, length before content", () => {
    const { live, projection } = harness();
    projection.accumulateClaudeText({ type: "content_block_delta", delta: { type: "text_delta", text: "héllo" } });
    projection.accumulateClaudeText({ type: "content_block_delta", delta: { text: " world" } });
    expect(live.calls).toEqual([["length", 5], ["content", "héllo"], ["length", 6], ["content", " world"]]);
    expect(live.length).toBe(11);
    expect(live.content.join("")).toBe("héllo world");
  });

  it("ignores empty, non-string, thinking, partial_json and delta-less frames", () => {
    const { live, projection } = harness();
    for (const parsed of [
      {}, { delta: null }, { delta: { text: "" } }, { delta: { text: 42 } }, { delta: { text: ["x"] } },
      { delta: { thinking: "hmm" } }, { delta: { partial_json: "{\"a\":1}" } }, { type: "message_stop" }
    ]) projection.accumulateClaudeText(parsed);
    expect(live.calls).toEqual([]);
    expect(live.chars).toBe(0);
  });
});

describe("projectClaudeOutput", () => {
  it("returns the shared usage object itself while no receipt was recorded", () => {
    const { projection } = harness();
    const shared = { prompt_tokens: 3, completion_tokens: 2 };
    expect(projection.projectClaudeOutput(shared)).toBe(shared);
    expect(projection.projectClaudeOutput(shared, true)).toBe(shared);
    expect(projection.projectClaudeOutput(undefined)).toBeUndefined();
    projection.recordReceipt(null);
    projection.recordReceipt(undefined);
    expect(projection.getReceipt()).toBeNull();
    expect(projection.projectClaudeOutput(shared)).toBe(shared);
  });

  it("refreshes a provisional receipt from the live output-char getter, not a snapshot", () => {
    const { live, projection } = harness();
    projection.recordReceipt(messageStart({ input_tokens: 10, output_tokens: 1 }));
    const shared = { prompt_tokens: 10, completion_tokens: 1, cache_read_input_tokens: 7 };

    live.chars = 40;
    const first = projection.projectClaudeOutput(shared);
    expect(first).not.toBe(shared);
    expect(first).toEqual({ prompt_tokens: 10, completion_tokens: 10, cache_read_input_tokens: 7 });
    expect(shared.completion_tokens).toBe(1);

    live.chars = 80;
    expect(projection.projectClaudeOutput(shared).completion_tokens).toBe(20);
    // Repeated live projections never accumulate onto the receipt.
    expect(projection.projectClaudeOutput(shared).completion_tokens).toBe(20);
    expect(projection.getReceipt().completion_tokens).toBe(1);
  });

  it("writes output_tokens and total_tokens only when the shared usage carries them", () => {
    const { live, projection } = harness();
    projection.recordReceipt(messageStart({ input_tokens: 10, output_tokens: 1 }));
    live.chars = 12;
    expect(projection.projectClaudeOutput({ prompt_tokens: 4 })).toEqual({ prompt_tokens: 4, completion_tokens: 3 });
    expect(projection.projectClaudeOutput({ prompt_tokens: 4, output_tokens: 99, total_tokens: 500 }))
      .toEqual({ prompt_tokens: 4, completion_tokens: 3, output_tokens: 3, total_tokens: 7 });
    expect(projection.projectClaudeOutput({ total_tokens: 1 })).toEqual({ total_tokens: 3, completion_tokens: 3 });
    expect(projection.projectClaudeOutput(null)).toEqual({ completion_tokens: 3 });
  });

  it("projects only output; the shared usage keeps its own input and cache-read fields", () => {
    const { projection } = harness();
    projection.recordReceipt(messageStart({ input_tokens: 500, output_tokens: 3, cache_read_input_tokens: 400 }));
    const shared = { prompt_tokens: 100, cache_read_input_tokens: 0, completion_tokens: 0, total_tokens: 100 };
    expect(projection.projectClaudeOutput(shared, true))
      .toEqual({ prompt_tokens: 100, cache_read_input_tokens: 0, completion_tokens: 3, total_tokens: 103 });
  });

  it("keeps cache-read precedence when a later receipt reports cache counts", () => {
    const { projection } = harness();
    projection.recordReceipt(messageStart({ input_tokens: 900, output_tokens: 1 }));
    projection.recordReceipt(messageDelta({ input_tokens: 100, output_tokens: 25, cache_read_input_tokens: 800 }));
    expect(projection.getReceipt()).toMatchObject({ prompt_tokens: 100, cache_read_input_tokens: 800, completion_tokens: 25 });
  });

  it("resolves a provisional EOF total once; later chars and calls are idempotent", () => {
    const { live, projection } = harness();
    projection.recordReceipt(messageStart({ input_tokens: 10, output_tokens: 1 }));
    live.chars = 100;
    const shared = { prompt_tokens: 10, completion_tokens: 1, total_tokens: 11 };
    expect(projection.projectClaudeOutput(shared, true)).toEqual({ prompt_tokens: 10, completion_tokens: 25, total_tokens: 35 });
    const resolved = projection.getReceipt();
    expect(resolved.completion_tokens).toBe(25);

    live.chars = 4000;
    expect(projection.projectClaudeOutput(shared).completion_tokens).toBe(25);
    expect(projection.projectClaudeOutput(shared, true).completion_tokens).toBe(25);
    expect(projection.getReceipt()).toBe(resolved);
    // A later provisional receipt cannot reopen the resolved total.
    projection.recordReceipt(messageStart({ input_tokens: 10, output_tokens: 1 }));
    expect(projection.projectClaudeOutput(shared, true).completion_tokens).toBe(25);
  });

  it("lets a measured final receipt replace the provisional estimate, even when lower", () => {
    const { live, projection } = harness();
    projection.recordReceipt(messageStart({ input_tokens: 10, output_tokens: 1 }));
    live.chars = 400;
    expect(projection.projectClaudeOutput({}).completion_tokens).toBe(100);
    projection.recordReceipt(messageDelta({ output_tokens: 7 }));
    expect(projection.projectClaudeOutput({}).completion_tokens).toBe(7);
    expect(projection.projectClaudeOutput({}, true).completion_tokens).toBe(7);
  });

  it("treats a measured zero output as final, not as missing", () => {
    const { live, projection } = harness();
    projection.recordReceipt(messageStart({ input_tokens: 10, output_tokens: 1 }));
    projection.recordReceipt(messageDelta({ output_tokens: 0 }));
    live.chars = 400;
    expect(projection.projectClaudeOutput({ total_tokens: 0, prompt_tokens: 10 }, true))
      .toEqual({ total_tokens: 10, prompt_tokens: 10, completion_tokens: 0 });
  });

  it("does not finalize on negative or non-finite output receipts; falls back to live chars", () => {
    for (const bad of [-5, Number.NaN, Number.POSITIVE_INFINITY, "12"]) {
      const { live, projection } = harness();
      projection.recordReceipt(messageStart({ input_tokens: 10, output_tokens: 1 }));
      projection.recordReceipt(messageDelta({ output_tokens: bad }));
      live.chars = 20;
      expect(projection.projectClaudeOutput({}, true).completion_tokens).toBe(5);
    }
  });

  it("estimates zero output when a provisional receipt saw no text", () => {
    const { projection } = harness();
    projection.recordReceipt(messageStart({ input_tokens: 10, output_tokens: 1 }));
    expect(projection.projectClaudeOutput({ total_tokens: 0, prompt_tokens: 10 }, true))
      .toEqual({ total_tokens: 10, prompt_tokens: 10, completion_tokens: 0 });
  });

  it("keeps receipt state per instance", () => {
    const a = harness();
    const b = harness();
    a.projection.recordReceipt(messageDelta({ output_tokens: 9 }));
    expect(a.projection.projectClaudeOutput({}).completion_tokens).toBe(9);
    const shared = {};
    expect(b.projection.projectClaudeOutput(shared)).toBe(shared);
    expect(b.projection.getReceipt()).toBeNull();
  });
});
