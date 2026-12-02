import { describe, expect, it } from "vitest";
import { sessionDedupEngine } from "../../../open-sse/services/compression/engines/session-dedup/index.js";
import { getEngine } from "../../../open-sse/services/compression/index.js";

const REPEATED_BLOCK = `function expensiveCalc(x) {
  // step 1
  const a = x * 2;
  // step 2
  const b = a + 100;
  // step 3
  return b;
}`;

const makeBody = (messages) => ({ model: "gpt-4", messages });

describe("session-dedup engine", () => {
  it("is registered and exposes the engine contract", () => {
    const engine = getEngine("session-dedup");
    expect(engine.id).toBe("session-dedup");
    expect(typeof engine.apply).toBe("function");
    expect(typeof engine.compress).toBe("function");
    expect(typeof engine.getConfigSchema).toBe("function");
    expect(typeof engine.validateConfig).toBe("function");
    expect(engine.stackable).toBe(true);
    expect(typeof engine.stackPriority).toBe("number");
  });

  it("deduplicates a block appearing verbatim in turn 1 and turn 3", () => {
    const body = makeBody([
      { role: "user", content: `Here is the code:\n${REPEATED_BLOCK}` },
      { role: "assistant", content: "I understand the code." },
      { role: "user", content: `Please review again:\n${REPEATED_BLOCK}` },
    ]);

    const result = sessionDedupEngine.apply(body);
    const messages = result.body.messages;

    expect(result.compressed).toBe(true);
    expect(messages[0].content).toContain(REPEATED_BLOCK); // first occurrence intact
    expect(messages[2].content).not.toContain(REPEATED_BLOCK); // duplicate removed
    expect(messages[2].content).toMatch(/\[dedup:ref sha=[0-9a-f]{24}\]/); // marker
    expect(JSON.stringify(result.body).length).toBeLessThan(JSON.stringify(body).length);
    expect(result.stats).not.toBeNull();
    expect(result.stats.originalTokens).toBeGreaterThan(0);
    expect(result.stats.compressedTokens).toBeLessThan(result.stats.originalTokens);
  });

  it("replaces the longest shared suffix with the sha of that exact block", async () => {
    const { createHash } = await import("node:crypto");
    const body = makeBody([
      { role: "user", content: `Here is the code:\n${REPEATED_BLOCK}` },
      { role: "assistant", content: "ok" },
      { role: "user", content: `Again:\n${REPEATED_BLOCK}` },
    ]);
    const out = sessionDedupEngine.apply(body).body.messages[2].content;
    const sha = createHash("sha256").update(REPEATED_BLOCK).digest("hex").slice(0, 24);
    expect(out).toBe(`Again:\n[dedup:ref sha=${sha}]`);
  });

  it("scans a 100 KB multi-line message across turns in linear time", () => {
    const rows = Array.from({ length: 12_000 }, (_, i) => `row ${i} value=${(i * 7919) % 10007}`);
    const big = rows.join("\n");
    const body = makeBody([
      { role: "user", content: "start" },
      { role: "tool", tool_call_id: "c", content: big },
      { role: "user", content: `again\n${rows.slice(-50).join("\n")}` },
    ]);
    const started = performance.now();
    const result = sessionDedupEngine.apply(body);
    expect(performance.now() - started).toBeLessThan(2_000);
    expect(result.body.messages[1].content).toBe(big);
    expect(result.body.messages[2].content).toMatch(/^again\n\[dedup:ref sha=[0-9a-f]{24}\]$/);
  });

  it("does NOT dedup small/unique blocks (no false positives)", () => {
    const body = makeBody([
      { role: "user", content: "hi" },
      { role: "assistant", content: "hello" },
      { role: "user", content: "bye" },
    ]);
    const result = sessionDedupEngine.apply(body);
    expect(result.compressed).toBe(false);
    expect(result.body.messages.map((m) => m.content)).toEqual(["hi", "hello", "bye"]);
  });

  it("never deduplicates the system prompt", () => {
    const body = makeBody([
      { role: "system", content: REPEATED_BLOCK },
      { role: "user", content: REPEATED_BLOCK },
      { role: "assistant", content: "ok" },
    ]);
    const result = sessionDedupEngine.apply(body);
    expect(result.body.messages[0].content).toContain(REPEATED_BLOCK);
  });

  it("does not corrupt multipart (non-string) content items", () => {
    const body = {
      model: "gpt-4",
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: REPEATED_BLOCK },
            { type: "image_url", image_url: { url: "data:image/png;base64,abc" } },
          ],
        },
        { role: "assistant", content: "ok" },
        { role: "user", content: [{ type: "text", text: REPEATED_BLOCK }] },
      ],
    };
    const result = sessionDedupEngine.apply(body);
    const first = result.body.messages[0].content;
    const image = first.find((c) => c.type === "image_url");
    expect(image).toBeDefined();
    expect(image.image_url).toEqual({ url: "data:image/png;base64,abc" });
  });

  it("getConfigSchema includes minBlockChars + enabled", () => {
    const keys = sessionDedupEngine.getConfigSchema().map((f) => f.key);
    expect(keys).toContain("minBlockChars");
    expect(keys).toContain("enabled");
  });

  it("validateConfig accepts valid and rejects invalid", () => {
    expect(sessionDedupEngine.validateConfig({}).valid).toBe(true);
    expect(sessionDedupEngine.validateConfig({ minBlockChars: 50 }).valid).toBe(true);
    expect(sessionDedupEngine.validateConfig({ minBlockChars: -1 }).valid).toBe(false);
    expect(sessionDedupEngine.validateConfig({ enabled: "yes" }).valid).toBe(false);
  });

  it("fail-open: a malformed body is returned unchanged", () => {
    const body = { model: "gpt-4" }; // no messages array
    expect(() => sessionDedupEngine.apply(body)).not.toThrow();
    const result = sessionDedupEngine.apply(body);
    expect(result.compressed).toBe(false);
  });
});

// Issue #2782: multipart text parts and plain string messages must get collision-free
// replacement identities, while ownership ("first seen in a strictly earlier turn")
// compares ORIGINAL message indices.
describe("session-dedup multipart identity (#2782)", () => {
  const UNIQUE_A = `alpha unique paragraph line one with padding text\nalpha line two keeps going\nalpha line three ends here ok`;
  const UNIQUE_B = `bravo unique paragraph line one with padding text\nbravo line two keeps going\nbravo line three ends here ok`;
  const DUP = `delta duplicate block line one with padding text!\ndelta duplicate line two continues\ndelta duplicate line three is the end`;
  const IMAGE = { type: "image_url", image_url: { url: "data:image/png;base64,abc" } };

  const sha = async (text) => {
    const { createHash } = await import("node:crypto");
    return createHash("sha256").update(text).digest("hex").slice(0, 24);
  };

  it("fixture blocks meet the minimum chars/lines thresholds", () => {
    for (const block of [UNIQUE_A, UNIQUE_B, DUP]) {
      expect(block.length).toBeGreaterThan(80);
      expect(block.split("\n").length).toBeGreaterThanOrEqual(3);
    }
  });

  it("never replaces unique text parts of an earlier multipart message", async () => {
    const body = makeBody([
      { role: "user", content: [{ type: "text", text: UNIQUE_A }, { type: "text", text: UNIQUE_B }] },
      { role: "assistant", content: `first:\n${DUP}` },
      { role: "user", content: `again:\n${DUP}` },
    ]);
    const original = structuredClone(body);
    const result = sessionDedupEngine.apply(body);
    const messages = result.body.messages;

    expect(result.compressed).toBe(true);
    expect(messages[0].content).toEqual([{ type: "text", text: UNIQUE_A }, { type: "text", text: UNIQUE_B }]);
    expect(messages[1].content).toBe(`first:\n${DUP}`);
    expect(messages[2].content).toBe(`again:\n[dedup:ref sha=${await sha(DUP)}]`);
    expect(body).toEqual(original);
  });

  it("dedups an earlier multipart text part against a later string message", async () => {
    const body = makeBody([
      { role: "user", content: [{ type: "text", text: UNIQUE_A }, IMAGE, { type: "text", text: `ctx:\n${DUP}` }] },
      { role: "assistant", content: "ok" },
      { role: "user", content: `later:\n${DUP}` },
    ]);
    const original = structuredClone(body);
    const result = sessionDedupEngine.apply(body);
    const messages = result.body.messages;

    expect(messages[0].content).toEqual(original.messages[0].content);
    expect(messages[1].content).toBe("ok");
    expect(messages[2].content).toBe(`later:\n[dedup:ref sha=${await sha(DUP)}]`);
    expect(body).toEqual(original);
  });

  it("dedups an earlier string message against later multipart text parts, preserving other parts", async () => {
    const body = makeBody([
      { role: "user", content: `ctx:\n${DUP}` },
      { role: "assistant", content: "ok" },
      {
        role: "user",
        content: [{ type: "text", text: UNIQUE_B }, IMAGE, { type: "text", text: `repeat:\n${DUP}` }, { type: "custom", data: { x: 1 } }],
      },
    ]);
    const original = structuredClone(body);
    const result = sessionDedupEngine.apply(body);
    const messages = result.body.messages;

    expect(messages[0].content).toBe(`ctx:\n${DUP}`);
    expect(messages[2].content).toEqual([
      { type: "text", text: UNIQUE_B },
      IMAGE,
      { type: "text", text: `repeat:\n[dedup:ref sha=${await sha(DUP)}]` },
      { type: "custom", data: { x: 1 } },
    ]);
    expect(body).toEqual(original);
  });

  it("handles several text parts mixed with string messages and skips system", async () => {
    const body = makeBody([
      { role: "system", content: DUP },
      { role: "user", content: [{ type: "text", text: UNIQUE_A }, { type: "text", text: `one:\n${DUP}` }] },
      { role: "assistant", content: `two:\n${UNIQUE_A}` },
      { role: "user", content: [IMAGE, { type: "text", text: `three:\n${DUP}` }, { type: "text", text: UNIQUE_B }] },
      { role: "assistant", content: `four:\n${UNIQUE_B}` },
    ]);
    const original = structuredClone(body);
    const result = sessionDedupEngine.apply(body);
    const messages = result.body.messages;

    expect(messages[0].content).toBe(DUP);
    expect(messages[1].content).toEqual(original.messages[1].content);
    expect(messages[2].content).toBe(`two:\n[dedup:ref sha=${await sha(UNIQUE_A)}]`);
    expect(messages[3].content).toEqual([
      IMAGE,
      { type: "text", text: `three:\n[dedup:ref sha=${await sha(DUP)}]` },
      { type: "text", text: UNIQUE_B },
    ]);
    expect(messages[4].content).toBe(`four:\n[dedup:ref sha=${await sha(UNIQUE_B)}]`);
    expect(body).toEqual(original);
  });

  it("does not dedup text parts within the same turn", () => {
    const body = makeBody([
      { role: "user", content: [{ type: "text", text: `a:\n${DUP}` }, { type: "text", text: `b:\n${DUP}` }] },
      { role: "assistant", content: "ok" },
    ]);
    const result = sessionDedupEngine.apply(body);
    expect(result.compressed).toBe(false);
    expect(result.body).toBe(body);
  });

  it("disabled config returns the body untouched", () => {
    const body = makeBody([
      { role: "user", content: [{ type: "text", text: UNIQUE_A }, { type: "text", text: UNIQUE_B }] },
      { role: "assistant", content: DUP },
      { role: "user", content: DUP },
    ]);
    const result = sessionDedupEngine.apply(body, { stepConfig: { enabled: false } });
    expect(result).toEqual({ body, compressed: false, stats: null });
  });
});
