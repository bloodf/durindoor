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

// Unique text that qualifies as a suffix block (≥80 chars, ≥3 lines) but appears
// only once in the request, so it must never be replaced by a dedup marker.
const UNIQUE_TEXT_A = [
  "Alpha attachment note that appears exactly once in the whole request.",
  "It spans more than one line so it can qualify as a suffix block.",
  "The third line keeps this block above the minimum line count."
].join("\n");

const UNIQUE_TEXT_B = [
  "Bravo attachment note that appears exactly once in the whole request.",
  "It spans more than one line so it can qualify as a suffix block.",
  "The third line keeps this block above the minimum line count."
].join("\n");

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

  // #2782: string messages and multipart text parts shared one key space, so a
  // replacement written for one entry could be applied to a different entry.
  it("keeps unique multipart text when a later string turn is deduplicated", () => {
    const body = makeBody([
      {
        role: "user",
        content: [
          { type: "text", text: UNIQUE_TEXT_A },
          { type: "text", text: UNIQUE_TEXT_B }
        ]
      },
      { role: "assistant", content: REPEATED_BLOCK },
      { role: "user", content: `again\n${REPEATED_BLOCK}` }
    ]);

    const result = sessionDedupEngine.apply(body);
    const messages = result.body.messages;

    expect(result.compressed).toBe(true);
    expect(messages[0].content[0].text).toBe(UNIQUE_TEXT_A);
    expect(messages[0].content[1].text).toBe(UNIQUE_TEXT_B);
    expect(messages[0].content[0].text).not.toMatch(/\[dedup:ref/);
    expect(messages[0].content[1].text).not.toMatch(/\[dedup:ref/);
    expect(messages[1].content).toBe(REPEATED_BLOCK); // first owner stays intact
    expect(messages[2].content).not.toContain(REPEATED_BLOCK);
    expect(messages[2].content).toMatch(/\[dedup:ref sha=[0-9a-f]{24}\]/);
  });

  it("deduplicates a later string turn against an earlier multipart part", () => {
    const body = makeBody([
      { role: "user", content: "start" },
      { role: "user", content: [{ type: "text", text: REPEATED_BLOCK }] },
      { role: "assistant", content: `again\n${REPEATED_BLOCK}` }
    ]);

    const result = sessionDedupEngine.apply(body);
    const messages = result.body.messages;

    expect(result.compressed).toBe(true);
    expect(messages[1].content[0].text).toBe(REPEATED_BLOCK); // first owner stays intact
    expect(messages[2].content).not.toContain(REPEATED_BLOCK);
    expect(messages[2].content).toMatch(/^again\n\[dedup:ref sha=[0-9a-f]{24}\]$/);
  });

  it("deduplicates a later multipart part against an earlier string turn", () => {
    const body = makeBody([
      { role: "user", content: REPEATED_BLOCK },
      { role: "assistant", content: "ok" },
      { role: "user", content: [{ type: "text", text: `again\n${REPEATED_BLOCK}` }] }
    ]);

    const result = sessionDedupEngine.apply(body);
    const messages = result.body.messages;

    expect(result.compressed).toBe(true);
    expect(messages[0].content).toBe(REPEATED_BLOCK); // first owner stays intact
    expect(messages[2].content[0].text).not.toContain(REPEATED_BLOCK);
    expect(messages[2].content[0].text).toMatch(/^again\n\[dedup:ref sha=[0-9a-f]{24}\]$/);
  });

  it("keeps every text part of a multipart turn and dedupes a later turn against it", () => {
    const body = makeBody([
      {
        role: "user",
        content: [
          { type: "text", text: UNIQUE_TEXT_A },
          { type: "text", text: REPEATED_BLOCK },
          { type: "text", text: UNIQUE_TEXT_B }
        ]
      },
      { role: "assistant", content: "ok" },
      { role: "user", content: `again\n${REPEATED_BLOCK}` }
    ]);

    const result = sessionDedupEngine.apply(body);
    const messages = result.body.messages;

    expect(messages[0].content[0].text).toBe(UNIQUE_TEXT_A);
    expect(messages[0].content[1].text).toBe(REPEATED_BLOCK);
    expect(messages[0].content[2].text).toBe(UNIQUE_TEXT_B);
    expect(messages[2].content).not.toContain(REPEATED_BLOCK);
    expect(messages[2].content).toMatch(/^again\n\[dedup:ref sha=[0-9a-f]{24}\]$/);
  });

  it("never replaces system content or non-text parts", () => {
    const body = makeBody([
      { role: "system", content: REPEATED_BLOCK },
      {
        role: "user",
        content: [
          { type: "text", text: REPEATED_BLOCK },
          { type: "image_url", image_url: { url: "data:image/png;base64,abc" } }
        ]
      },
      { role: "assistant", content: "ok" },
      { role: "user", content: REPEATED_BLOCK }
    ]);

    const result = sessionDedupEngine.apply(body);
    const messages = result.body.messages;

    expect(messages[0].content).toBe(REPEATED_BLOCK); // system is never a candidate
    expect(messages[1].content[0].text).toBe(REPEATED_BLOCK); // first owner stays intact
    expect(messages[1].content[1].type).toBe("image_url");
    expect(messages[1].content[1].image_url).toEqual({ url: "data:image/png;base64,abc" });
    expect(messages[3].content).not.toContain(REPEATED_BLOCK);
    expect(messages[3].content).toMatch(/^\[dedup:ref sha=[0-9a-f]{24}\]$/);
  });

  it("does not deduplicate a block repeated inside a single turn", () => {
    const body = makeBody([
      {
        role: "user",
        content: [
          { type: "text", text: REPEATED_BLOCK },
          { type: "text", text: REPEATED_BLOCK }
        ]
      },
      { role: "assistant", content: "ok" }
    ]);

    const result = sessionDedupEngine.apply(body);
    const messages = result.body.messages;

    expect(messages[0].content[0].text).toBe(REPEATED_BLOCK);
    expect(messages[0].content[1].text).toBe(REPEATED_BLOCK);
  });

  it("preserves a bounded run of multipart parts and still dedupes a later turn", () => {
    const partCount = 48;
    const repeatedAt = 17;
    const imageAt = 23;
    const parts = [];
    for (let p = 0; p < partCount; p++) {
      if (p === 0) parts.push({ type: "text", text: UNIQUE_TEXT_A });
      else if (p === repeatedAt) parts.push({ type: "text", text: REPEATED_BLOCK });
      else if (p === imageAt) {
        parts.push({ type: "image_url", image_url: { url: "data:image/png;base64,abc" } });
      } else if (p === partCount - 1) parts.push({ type: "text", text: UNIQUE_TEXT_B });
      else parts.push({ type: "text", text: `unique part ${p}` });
    }

    const body = makeBody([
      { role: "user", content: parts },
      { role: "assistant", content: "ok" },
      { role: "user", content: `again\n${REPEATED_BLOCK}` }
    ]);
    const before = structuredClone(body);
    const result = sessionDedupEngine.apply(body);
    const content = result.body.messages[0].content;

    expect(body).toEqual(before);
    expect(result.compressed).toBe(true);
    expect(content).toHaveLength(partCount);
    expect(content[0].text).toBe(UNIQUE_TEXT_A);
    expect(content[repeatedAt].text).toBe(REPEATED_BLOCK);
    expect(content[imageAt]).toEqual({
      type: "image_url",
      image_url: { url: "data:image/png;base64,abc" }
    });
    expect(content[partCount - 1].text).toBe(UNIQUE_TEXT_B);
    for (let p = 1; p < partCount - 1; p++) {
      if (p === repeatedAt || p === imageAt) continue;
      expect(content[p].text).toBe(`unique part ${p}`);
    }
    expect(JSON.stringify(content)).not.toMatch(/\[dedup:ref/);
    expect(result.body.messages[2].content).toMatch(/^again\n\[dedup:ref sha=[0-9a-f]{24}\]$/);
  });

  it("does not mutate the request body it was given", () => {
    const body = makeBody([
      {
        role: "user",
        content: [
          { type: "text", text: UNIQUE_TEXT_A },
          { type: "text", text: UNIQUE_TEXT_B }
        ]
      },
      { role: "assistant", content: REPEATED_BLOCK },
      { role: "user", content: `again\n${REPEATED_BLOCK}` }
    ]);
    const before = structuredClone(body);

    sessionDedupEngine.apply(body);

    expect(body).toEqual(before);
    expect(body.messages[0].content[1].text).toBe(UNIQUE_TEXT_B);
  });
});
