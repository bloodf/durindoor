// tests/unit/mitm-utf8-model-2784.test.js
// Defends MITM model extraction for valid UTF-8 JSON bodies (#2784):
//  - CJK/emoji text early in a JSON body must not trip the binary-body heuristic
//  - genuine binary, invalid UTF-8, invalid JSON, and no-model bodies keep their fallbacks
// Uses the real exported extractor; importing src/mitm/server.js is inert (startup is
// gated on require.main / MITM_ENTRY_ARG), so no listener, DNS, TLS, or proxy runs.
import { describe, it, expect } from "vitest";

const { extractModel } = require("../../src/mitm/server.js");

const CJK = "你好世界，请帮我总结这段很长的中文文本内容。".repeat(3);
const EMOJI = "😀🚀🎉🔥✨".repeat(6);

const body = (obj) => Buffer.from(JSON.stringify(obj), "utf8");
// Same JSON with every non-ASCII char \u-escaped, i.e. a pure-ASCII equivalent.
const asciiBody = (obj) =>
  Buffer.from(JSON.stringify(obj).replace(/[\u007f-￿]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`), "ascii");

describe("extractModel UTF-8 JSON bodies (#2784)", () => {
  it("fixture puts >30% high bytes in the first 100 bytes", () => {
    for (const text of [CJK, EMOJI]) {
      const buf = body({ messages: [{ role: "user", content: text }], model: "gpt-4o" });
      const sample = buf.subarray(0, 100);
      const high = [...sample].filter((b) => b > 0x7e).length;
      expect(high / sample.length).toBeGreaterThan(0.3);
    }
  });

  it("keeps the OpenAI/Anthropic body model with CJK or emoji up front", () => {
    for (const text of [CJK, EMOJI]) {
      const obj = { messages: [{ role: "user", content: text }], model: "claude-sonnet-4-5" };
      expect(extractModel("/v1/messages", body(obj))).toBe("claude-sonnet-4-5");
      expect(extractModel("/v1/messages", asciiBody(obj))).toBe("claude-sonnet-4-5");
    }
  });

  it("keeps the Kiro conversationState modelId with UTF-8 content", () => {
    const obj = {
      conversationState: {
        history: [{ userInputMessage: { content: EMOJI + CJK } }],
        currentMessage: { userInputMessage: { content: CJK, modelId: "claude-opus-4" } },
      },
    };
    expect(extractModel("/generateAssistantResponse", body(obj))).toBe("claude-opus-4");
    expect(extractModel("/generateAssistantResponse", asciiBody(obj))).toBe("claude-opus-4");
  });

  it("keeps Gemini URL-derived and tiered thinking-level models", () => {
    const plain = body({ contents: [{ parts: [{ text: CJK }] }] });
    expect(extractModel("/v1beta/models/gemini-2.5-pro:generateContent", plain)).toBe("gemini-2.5-pro");
    const tiered = body({ prompt: EMOJI, generationConfig: { thinkingConfig: { thinkingLevel: "LOW" } } });
    expect(extractModel("/v1/models/gemini-3.8-flash-tiered:generateContent", tiered)).toBe("gemini-3.8-flash-low");
    const nested = body({ text: CJK, request: { generationConfig: { thinkingConfig: { thinkingLevel: "bogus" } } } });
    expect(extractModel("/v1/models/gemini-3.6-flash-tiered:streamGenerateContent", nested)).toBe("gemini-3.6-flash-medium");
  });

  it("still treats genuine binary bodies as binary", () => {
    const frame = Buffer.alloc(64);
    frame.writeUInt32BE(64, 0);
    frame.writeUInt32BE(32, 4);
    for (let i = 8; i < 64; i++) frame[i] = (i * 37) & 0xff;
    expect(extractModel("/generateAssistantResponse", frame)).toBeNull();
    expect(extractModel("/v1/models/gemini-2.5-pro:generateContent", frame)).toBe("gemini-2.5-pro");
  });

  it("does not trust invalid UTF-8 as text", () => {
    // Latin-1 encoded JSON: high bytes are not valid UTF-8 sequences.
    const latin1 = Buffer.from(JSON.stringify({ content: "é".repeat(60), model: "gpt-4o" }), "latin1");
    expect(extractModel("/v1/chat/completions", latin1)).toBeNull();
    const lone = Buffer.concat([Buffer.from('{"model":"gpt-4o","x":"'), Buffer.alloc(60, 0xff), Buffer.from('"}')]);
    expect(extractModel("/v1/chat/completions", lone)).toBeNull();
  });

  it("falls back on invalid JSON and missing model", () => {
    expect(extractModel("/v1/chat/completions", Buffer.from(`{"model": "gpt-4o", ${CJK}`))).toBeNull();
    expect(extractModel("/v1/models/gemini-2.5-pro:generateContent", Buffer.from(`not json ${EMOJI}`))).toBe("gemini-2.5-pro");
    expect(extractModel("/v1/chat/completions", body({ messages: [{ content: CJK }] }))).toBeNull();
    expect(extractModel("/v1/chat/completions", Buffer.alloc(0))).toBeNull();
  });
});
