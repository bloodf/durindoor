import { describe, it, expect } from "vitest";

import { getConversationCacheKey as comboGetConversationCacheKey } from "../../open-sse/services/combo.js";
import {
  collectText,
  getConversationCacheKey,
  normalizeFingerprintText
} from "../../open-sse/services/combo/conversationKey.js";

/**
 * #2314: the conversation-fingerprint cluster moved from combo.js into
 * combo/conversationKey.js. The key derivation must stay byte-identical, and
 * the historical combo.js import path must keep working.
 */

const SYSTEM = "You are a concise assistant.";

const TOOLS = [
  {
    type: "function",
    function: {
      name: "lookup_weather",
      description: "Look up the weather for a city.",
      parameters: {
        type: "object",
        properties: { city: { type: "string" } },
        required: ["city"]
      }
    }
  }
];

function body(overrides = {}) {
  return {
    system: SYSTEM,
    messages: [{ role: "user", content: "What is the weather in Paris?" }],
    tools: TOOLS,
    ...overrides
  };
}

describe("combo conversation cache key (#2314)", () => {
  it("derives the same key for an identical system prompt, first user turn and tools", () => {
    const first = getConversationCacheKey(body());
    const second = getConversationCacheKey(body());

    expect(first).toBe(second);
    expect(first).toMatch(/^[0-9a-f]{24}$/);
  });

  it("derives the same key when tool object properties are reordered", () => {
    const reordered = [
      {
        function: {
          parameters: {
            required: ["city"],
            type: "object",
            properties: { city: { type: "string" } }
          },
          description: "Look up the weather for a city.",
          name: "lookup_weather"
        },
        type: "function"
      }
    ];

    const key = getConversationCacheKey(body());
    const reorderedKey = getConversationCacheKey(body({ tools: reordered }));

    expect(reorderedKey).toBe(key);
  });

  it("derives a different key for a different first user turn", () => {
    const key = getConversationCacheKey(body());
    const otherKey = getConversationCacheKey(body({
      messages: [{ role: "user", content: "What is the weather in Berlin?" }]
    }));

    expect(otherKey).not.toBe(key);
    expect(otherKey).toMatch(/^[0-9a-f]{24}$/);
  });

  it("re-exports the same function from combo.js", () => {
    expect(comboGetConversationCacheKey).toBe(getConversationCacheKey);
  });

  it("keeps the moved text helpers on the module surface", () => {
    expect(normalizeFingerprintText("  a \n b  ")).toBe("a b");
    expect(collectText([{ text: "x" }, { content: "y" }])).toEqual(["x", "y"]);
  });

  it("ignores appended turns and folds the tool fingerprint into the key", () => {
    const key = getConversationCacheKey(body());
    const appendedKey = getConversationCacheKey(body({
      messages: [
        { role: "user", content: "What is the weather in Paris?" },
        { role: "assistant", content: "It is sunny." },
        { role: "user", content: "And tomorrow?" }
      ]
    }));
    const noToolsKey = getConversationCacheKey(body({ tools: [] }));

    expect(appendedKey).toBe(key);
    expect(noToolsKey).not.toBe(key);
  });
});
