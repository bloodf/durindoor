import { describe, expect, it } from "vitest";

import { getCapabilitiesForModel, PROVIDER_CAPABILITIES } from "../../open-sse/providers/capabilities.js";
import { ensureToolCallIds } from "../../open-sse/translator/concerns/toolCall.js";
import * as facade from "../../open-sse/translator/concerns/toolCall.js";
import * as names from "../../open-sse/translator/concerns/toolCall/names.js";
import * as schema from "../../open-sse/translator/concerns/toolCall/schema.js";
import * as ids from "../../open-sse/translator/concerns/toolCall/ids.js";
import * as pairing from "../../open-sse/translator/concerns/toolCall/pairing.js";
import * as orphans from "../../open-sse/translator/concerns/toolCall/orphans.js";
import * as claudeToolType from "../../open-sse/translator/concerns/toolCall/claudeToolType.js";
import { applyThinking } from "../../open-sse/translator/concerns/thinkingUnified.js";
import { openaiToGeminiRequest } from "../../open-sse/translator/request/openai-to-gemini.js";

function normalizeArguments(value, includeArguments = true) {
  const fn = { name: "probe_tool" };
  if (includeArguments) fn.arguments = value;
  const body = {
    messages: [{
      role: "assistant",
      tool_calls: [{ id: "call_probe", type: "function", function: fn }],
    }],
  };

  ensureToolCallIds(body);
  return fn.arguments;
}

/** Regression coverage for decolua/9router#3310 tool-call argument normalization. */
describe("ensureToolCallIds function arguments", () => {
  it.each([
    ["missing", undefined, false],
    ["null", null, true],
    ["empty string", "", true],
    ["empty object", {}, true],
  ])("normalizes %s arguments to an empty JSON object string", (_label, value, include) => {
    expect(normalizeArguments(value, include)).toBe("{}");
  });

  it("serializes object arguments without losing their values", () => {
    expect(normalizeArguments({ query: "nine router" })).toBe('{"query":"nine router"}');
  });

  it("preserves an existing valid JSON string", () => {
    expect(normalizeArguments('{"query":"nine router"}')).toBe('{"query":"nine router"}');
  });
});

/** Regression coverage for decolua/9router#3765 malformed tool-call entries. */
describe("ensureToolCallIds malformed entries", () => {
  it("skips a null message before regenerating a later valid call's ID", () => {
    const body = {
      messages: [
        null,
        { role: "assistant", tool_calls: [{ id: "!!!", function: { name: "probe" } }] },
      ],
    };

    expect(() => ensureToolCallIds(body)).not.toThrow();
    expect(body.messages[1].tool_calls[0].id).toBe("call_msg1_tc0_probe");
  });

  it("skips a null tool call before regenerating a later valid call's ID", () => {
    const body = {
      messages: [{
        role: "assistant",
        tool_calls: [null, { id: "!!!", function: { name: "probe" } }],
      }],
    };

    expect(() => ensureToolCallIds(body)).not.toThrow();
    expect(body.messages[0].tool_calls[1].id).toBe("call_msg0_tc1_probe");
  });

  it("skips a null content block before regenerating a later tool_use block's ID", () => {
    const body = {
      messages: [{
        role: "assistant",
        content: [
          null,
          { type: "tool_use", id: "!!!", name: "probe" },
        ],
      }],
    };

    expect(() => ensureToolCallIds(body)).not.toThrow();
    expect(body.messages[0].content[1].id).toBe("call_msg0_tc1_probe");
  });

  it("uses a name-free fallback ID for a numeric function name", () => {
    const body = {
      messages: [{ role: "assistant", tool_calls: [{ id: "!!!", function: { name: 123 } }] }],
    };

    expect(() => ensureToolCallIds(body)).not.toThrow();
    expect(body.messages[0].tool_calls[0].id).toBe("call_msg0_tc0");
  });

  it("skips malformed lookahead entries before matching a later tool result", () => {
    const body = {
      messages: [
        { role: "assistant", tool_calls: [{ id: "!!!", function: { name: "probe" } }] },
        null,
        { role: "tool", content: "result" },
      ],
    };

    expect(() => ensureToolCallIds(body)).not.toThrow();
    expect(body.messages[2].tool_call_id).toBe("call_msg0_tc0_probe");
  });
});

/** Regression coverage for decolua/9router#3310 Xiaomi Token Plan capabilities. */
describe("Xiaomi Token Plan chat capabilities", () => {
  const openAiModels = ["mimo-v2.5-pro", "mimo-v2.5"];
  const textModalities = {
    vision: false,
    audioInput: false,
    videoInput: false,
  };

  it.each(["xiaomi-tokenplan", "xmtp"])("marks V2.5 chat models text-only through %s", (provider) => {
    for (const model of openAiModels) {
      expect(getCapabilitiesForModel(provider, model), `${provider}/${model}`).toMatchObject({
        ...textModalities,
        reasoning: true,
        thinkingFormat: "deepseek",
        thinkingCanDisable: false,
        contextWindow: 1048576,
        maxOutput: 131072,
      });
    }

    expect(getCapabilitiesForModel(provider, "mimo-v2.5-pro-claude")).toMatchObject({
      ...textModalities,
      reasoning: true,
      thinkingFormat: "claude-budget",
      thinkingCanDisable: true,
      contextWindow: 200000,
      maxOutput: 64000,
    });
  });

  it("keeps each V2.5 model capability row independent", () => {
    const rows = PROVIDER_CAPABILITIES["xiaomi-tokenplan"];
    expect(new Set([rows["mimo-v2.5-pro"], rows["mimo-v2.5-pro-claude"], rows["mimo-v2.5"]]).size).toBe(3);
  });

  it("keeps Claude budget tokens on the Claude-native alias wire", () => {
    const body = { thinking: { type: "enabled", budget_tokens: 12000 } };
    applyThinking("claude", "mimo-v2.5-pro-claude", body, "xiaomi-tokenplan", { mode: "level", level: "high" });

    expect(body.thinking).toEqual({ type: "enabled", budget_tokens: 24576 });
    expect(body.reasoning_effort).toBeUndefined();
  });

  it("keeps the same MiMo family multimodal under another provider", () => {
    expect(getCapabilitiesForModel("xiaomi-mimo", "mimo-v2.5-pro").vision).toBe(true);
  });
});

/** Guard the stacked decolua/9router#3055 Gemini terminal-turn behavior. */
describe("stacked Gemini turn normalization", () => {
  it("keeps the terminal model continuation added by the predecessor", () => {
    const result = openaiToGeminiRequest("gemini-test", {
      messages: [
        { role: "user", content: "Hello" },
        { role: "assistant", content: "Hi" },
      ],
    }, false);

    expect(result.contents.at(-1)).toEqual({
      role: "user",
      parts: [{ text: "Continue" }],
    });
  });
});

/**
 * Boundary coverage for the toolCall.js decomposition (#2259): the facade
 * re-exports each owned layer unchanged, and each layer keeps its ordering,
 * mutation and fidelity contract.
 */
describe("toolCall facade and helper-layer boundaries", () => {
  const layers = { names, schema, ids, pairing, orphans, claudeToolType };

  it("keeps exactly the original public surface on the facade", () => {
    expect(Object.keys(facade).sort()).toEqual([
      "EMPTY_TOOL_RESULT_TEXT", "composeToolNameMaps", "createGeminiToolNameAliaser", "createToolNameAliaser",
      "defaultClaudeToolType", "ensureToolCallIds", "fallbackToolCallId", "fixMissingToolResponses",
      "generateToolCallId", "getToolCallIds", "hasToolResults", "normalizeNvidiaToolCallIds",
      "normalizeOpenAIToolNames", "normalizeOpenRouterToolSchemas", "nvidiaToolCallId",
      "rejectsClaudeCustomToolType", "repairDisplacedToolResults", "resolveToolCallSlot",
      "restoreClaudeToolNames", "restoreGeminiToolNames", "restoreOpenAIToolNames",
      "salvageOrphanedToolResults", "shouldDefaultClaudeToolType", "stripClaudeCustomToolType",
      "stripOrphanedToolResults",
    ].sort());
  });

  it("re-exports each layer's binding by reference, with no name owned twice", () => {
    const owners = new Map();
    for (const [layer, mod] of Object.entries(layers)) {
      for (const key of Object.keys(mod)) {
        expect(owners.has(key), `${key} exported by ${owners.get(key)} and ${layer}`).toBe(false);
        owners.set(key, layer);
      }
    }
    for (const key of Object.keys(facade)) {
      expect(owners.has(key), `${key} has no owning layer`).toBe(true);
      expect(facade[key]).toBe(layers[owners.get(key)][key]);
    }
    // Layer-private helpers stay private.
    expect(owners.size).toBe(Object.keys(facade).length);
  });

  it("names: alias allocation is traversal-order independent and round-trips through restore", () => {
    const build = (tools) => ({
      tools: tools.map((name) => ({ type: "function", function: { name } })),
      messages: [{ role: "assistant", tool_calls: [{ id: "c1", type: "function", function: { name: "ns.read file", arguments: "{}" } }] }],
    });
    const forward = build(["ns.read file", "ok_tool"]);
    const reverse = build(["ok_tool", "ns.read file"]);
    const forwardAliases = names.normalizeOpenAIToolNames(forward);
    const reverseAliases = names.normalizeOpenAIToolNames(reverse);

    const alias = forward.tools[0].function.name;
    expect(alias).toMatch(/^[a-zA-Z0-9_-]{1,64}$/);
    expect(alias).not.toBe("ns.read file");
    expect(reverse.tools[1].function.name).toBe(alias);
    expect(forward.messages[0].tool_calls[0].function.name).toBe(alias);
    expect(forward.tools[1].function.name).toBe("ok_tool");
    expect([...forwardAliases]).toEqual([[alias, "ns.read file"]]);
    expect([...reverseAliases]).toEqual([...forwardAliases]);

    const chunk = { choices: [{ delta: { tool_calls: [{ index: 0, function: { name: alias } }] } }] };
    expect(facade.restoreOpenAIToolNames(chunk, forwardAliases)).toBe(true);
    expect(chunk.choices[0].delta.tool_calls[0].function.name).toBe("ns.read file");
  });

  it("names: composed maps resolve an outer alias to the client's original name", () => {
    const composed = facade.composeToolNameMaps(new Map([["inner_a", "orig.a"]]), new Map([["outer_a", "inner_a"], ["outer_b", "plain"]]));
    expect(composed.get("outer_a")).toBe("orig.a");
    expect(composed.get("outer_b")).toBe("plain");
    expect(composed.get("inner_a")).toBe("orig.a");
  });

  it("names: Claude passthrough blocks get canonical casing by copy, not in-place mutation", () => {
    const block = { type: "tool_use", id: "toolu_1", name: "read", input: {} };
    const event = { type: "content_block_start", index: 0, content_block: block };
    expect(facade.restoreOpenAIToolNames(event, undefined)).toBe(true);
    expect(event.content_block.name).toBe("Read");
    expect(event.content_block).not.toBe(block);
    expect(block.name).toBe("read");
  });

  it("schema: drops only malformed patterns, keeps data keywords and property names, never mutates input", () => {
    const parameters = {
      type: "object",
      properties: { pattern: { type: "string", pattern: "[" }, ok: { type: "string", pattern: "^a+$", enum: ["["] } },
    };
    const tools = [{ type: "function", function: { name: "f", parameters } }];
    const snapshot = structuredClone(tools);
    const out = facade.normalizeOpenRouterToolSchemas("openrouter", tools);

    expect(tools).toEqual(snapshot);
    expect(out[0]).not.toBe(tools[0]);
    expect(out[0].function.parameters.properties.pattern).toEqual({ type: "string" });
    expect(out[0].function.parameters.properties.ok).toEqual({ type: "string", pattern: "^a+$", enum: ["["] });
    expect(facade.normalizeOpenRouterToolSchemas("openai", tools)).toBe(tools);
  });

  it("ids: explicit result IDs reserve their call before ID-less results claim in encounter order", () => {
    const body = {
      messages: [
        { role: "assistant", tool_calls: ["a", "b", "c"].map((id) => ({ id, function: { name: "f", arguments: "{}" } })) },
        { role: "tool", content: "first" },
        { role: "tool", tool_call_id: "b", content: "explicit" },
        { role: "tool", content: "third" },
      ],
    };
    const refs = [...body.messages];
    expect(facade.ensureToolCallIds(body)).toBe(body);
    expect(body.messages.map((m) => m.tool_call_id)).toEqual([undefined, "a", "b", "c"]);
    body.messages.forEach((m, i) => expect(m).toBe(refs[i]));
  });

  it("ids: deterministic sanitized and positional IDs, with duplicate call IDs left for pairing", () => {
    const body = {
      messages: [
        { role: "user", content: "go" },
        { role: "assistant", tool_calls: [{ id: "bad id!", function: { name: "f" } }, { function: { name: "do.it" } }] },
        { role: "assistant", tool_calls: [{ id: "dup", function: { name: "f" } }] },
        { role: "assistant", tool_calls: [{ id: "dup", function: { name: "f" } }] },
        { role: "user", content: [{ type: "tool_result", content: "x" }] },
      ],
    };
    facade.ensureToolCallIds(body);
    expect(body.messages[1].tool_calls.map((tc) => tc.id)).toEqual(["badid", "call_msg1_tc1_doit"]);
    expect(body.messages[1].tool_calls.map((tc) => tc.type)).toEqual(["function", "function"]);
    expect(body.messages[2].tool_calls[0].id).toBe("dup");
    expect(body.messages[3].tool_calls[0].id).toBe("dup");
    // The ID-less result binds to the latest assistant turn's pending call.
    expect(body.messages[4].content[0].tool_use_id).toBe("dup");
    expect(facade.generateToolCallId(4, 0)).toBe("call_msg4_tc0");
  });

  it("ids: CommandCode keeps malformed arguments for its own validation while other targets coerce", () => {
    const makeBody = () => ({ messages: [{ role: "assistant", tool_calls: [{ id: "c1", function: { name: "f", arguments: "{\"half\":" } }] }] });
    const own = facade.ensureToolCallIds(makeBody(), "commandcode");
    expect(own.messages[0].tool_calls[0].function.arguments).toBe("{\"half\":");
    const coerced = facade.ensureToolCallIds(makeBody(), "openai");
    expect(coerced.messages[0].tool_calls[0].function.arguments).toBe("{}");
  });

  it("ids: streamed slot remap moves a reused index to a free slot and follows later fragments", () => {
    const state = { toolCalls: new Map([[0, { id: "a" }]]), toolArgBuffers: new Map([[0, "{\"x\":1}"]]) };
    expect(facade.resolveToolCallSlot(state, { index: 0, id: "b", function: { name: "g" } })).toBe(1);
    state.toolCalls.set(1, { id: "b" });
    expect(facade.resolveToolCallSlot(state, { index: 0, function: { arguments: "{}" } })).toBe(1);
    expect(state.toolIndexRemap.get(0)).toBe(1);
  });

  it("ids: NVIDIA IDs are compact, deterministic, paired and idempotent", () => {
    const body = {
      messages: [
        { role: "assistant", tool_calls: [{ id: "call_very_long_opaque_identifier", function: { name: "f", arguments: "{}" } }] },
        { role: "tool", tool_call_id: "call_very_long_opaque_identifier", content: "ok" },
      ],
    };
    facade.normalizeNvidiaToolCallIds(body);
    const id = body.messages[0].tool_calls[0].id;
    expect(id).toMatch(/^[0-9a-f]{9}$/);
    expect(id).toBe(facade.nvidiaToolCallId("call_very_long_opaque_identifier"));
    expect(body.messages[1].tool_call_id).toBe(id);
    facade.normalizeNvidiaToolCallIds(body);
    expect(body.messages[0].tool_calls[0].id).toBe(id);
  });

  it("order: ID normalization before pairing binds an ID-less result instead of synthesizing", () => {
    const makeBody = () => ({
      messages: [
        { role: "assistant", tool_calls: [{ id: "c1", function: { name: "f", arguments: "{}" } }] },
        { role: "tool", content: "real" },
      ],
    });
    const ordered = facade.fixMissingToolResponses(facade.ensureToolCallIds(makeBody()));
    expect(ordered.messages.slice(1)).toEqual([{ role: "tool", tool_call_id: "c1", content: "real" }]);

    const unordered = facade.fixMissingToolResponses(makeBody());
    expect(unordered.messages.slice(1)).toEqual([
      { role: "tool", content: "real" },
      { role: "tool", tool_call_id: "c1", content: facade.EMPTY_TOOL_RESULT_TEXT },
    ]);
  });

  it("pairing: hoists a displaced result without mutating caller messages", () => {
    const assistant = { role: "assistant", tool_calls: [{ id: "c1" }, { id: "c2" }] };
    const r1 = { role: "tool", tool_call_id: "c1", content: "one" };
    const user = { role: "user", content: "interrupt" };
    const r2 = { role: "tool", tool_call_id: "c2", content: "two", is_error: true };
    const original = [assistant, r1, user, r2];
    const body = { messages: original };
    facade.repairDisplacedToolResults(body);
    expect(body.messages).not.toBe(original);
    expect(original).toEqual([assistant, r1, user, r2]);
    expect(body.messages).toEqual([assistant, r1, r2, user]);
    expect(body.messages[2]).toBe(r2);
  });

  it("pairing: a reused call ID keeps its own result and the unanswered turn gets a synthetic", () => {
    const first = { role: "tool", tool_call_id: "dup", content: "first", is_error: true };
    const body = {
      messages: [
        { role: "assistant", tool_calls: [{ id: "dup" }] },
        first,
        { role: "user", content: "again" },
        { role: "assistant", tool_calls: [{ id: "dup" }] },
      ],
    };
    facade.fixMissingToolResponses(body);
    expect(body.messages[1]).toBe(first);
    expect(body.messages).toHaveLength(5);
    expect(body.messages[4]).toEqual({ role: "tool", tool_call_id: "dup", content: "[No response received]" });
  });

  it("pairing: Claude-shaped synthetics carry tool_result blocks", () => {
    const body = { system: "s", messages: [{ role: "assistant", content: [{ type: "tool_use", id: "t1", name: "f", input: {} }] }] };
    facade.fixMissingToolResponses(body);
    expect(body.messages[1]).toEqual({ role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: facade.EMPTY_TOOL_RESULT_TEXT }] });
  });

  it("orphans: salvage keeps tool failures as text, merges by clone and drops image-only orphans", () => {
    const question = { role: "user", content: "q" };
    const body = {
      messages: [
        question,
        { role: "tool", tool_call_id: "gone", content: " boom ", is_error: true },
        { role: "user", content: [{ type: "tool_result", tool_use_id: "gone2", content: [{ type: "image", source: { type: "url", url: "https://example.invalid/a.png" } }] }] },
      ],
    };
    facade.salvageOrphanedToolResults(body);
    expect(body.messages).toEqual([{ role: "user", content: "q\n[Tool error: boom]" }]);
    expect(question.content).toBe("q");
  });

  it("orphans: strip removes only unmatched results and reports the count", () => {
    const body = {
      messages: [
        { role: "assistant", tool_calls: [{ id: "live" }] },
        { role: "tool", tool_call_id: "live", content: "ok" },
        { role: "tool", tool_call_id: "gone", content: "stale" },
        { role: "user", content: [{ type: "tool_result", tool_use_id: "gone2", content: "x" }] },
      ],
    };
    expect(facade.stripOrphanedToolResults(body)).toBe(3);
    expect(body.messages.map((m) => m.tool_call_id ?? m.role)).toEqual(["assistant", "live"]);
  });

  it("claudeToolType: typed tools keep their reference and only custom is stripped", () => {
    const typed = { type: "web_search_20250305", name: "web_search" };
    const bare = { name: "f", input_schema: {} };
    const defaulted = facade.defaultClaudeToolType([typed, bare]);
    expect(defaulted[0]).toBe(typed);
    expect(defaulted[1]).toEqual({ ...bare, type: "custom" });
    expect(bare.type).toBeUndefined();
    const stripped = facade.stripClaudeCustomToolType(defaulted);
    expect(stripped[0]).toBe(typed);
    expect(stripped[1]).toEqual(bare);
    expect(facade.rejectsClaudeCustomToolType("deepseek", { DURINDOOR_CLAUDE_TOOL_TYPE_REJECTING_PROVIDERS: " x, deepseek " })).toBe(true);
    expect(facade.shouldDefaultClaudeToolType("minimax", "claude", [], { minimax: { quirks: { requireClaudeToolType: true } } })).toBe(true);
    expect(facade.shouldDefaultClaudeToolType("deepseek", "claude", [], { deepseek: {} })).toBe(false);
  });
});
