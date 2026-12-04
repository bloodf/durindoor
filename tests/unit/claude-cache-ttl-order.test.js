import { describe, expect, it } from "vitest";
import { anchorClaudeCache, normalizeClaudePassthrough } from "../../open-sse/translator/formats/claude.js";
import * as facade from "../../open-sse/translator/formats/claude.js";
import * as cache from "../../open-sse/translator/formats/claude/cache.js";
import * as history from "../../open-sse/translator/formats/claude/history.js";
import * as thinking from "../../open-sse/translator/formats/claude/thinking.js";
import * as serverTools from "../../open-sse/translator/formats/claude/serverTools.js";
import { DEFAULT_THINKING_CLAUDE_SIGNATURE } from "../../open-sse/config/defaultThinkingSignature.js";

const H1 = { type: "ephemeral", ttl: "1h" };
const M5 = { type: "ephemeral" };
const text = (value, marker) => ({ type: "text", text: value, ...(marker ? { cache_control: { ...marker } } : {}) });

// Prefix order Anthropic reads breakpoints in: tools, system, messages.
const markersInOrder = (body) => [
  ...(body.tools ?? []),
  ...(Array.isArray(body.system) ? body.system : []),
  ...body.messages.flatMap((m) => (Array.isArray(m.content) ? m.content : [])),
].filter((b) => b?.cache_control).map((b) => b.cache_control);

const assertValidBreakpoints = (body) => {
  const markers = markersInOrder(body);
  expect(markers.length).toBeLessThanOrEqual(4);
  const firstShort = markers.findIndex((m) => m.ttl !== "1h");
  if (firstShort >= 0) expect(markers.slice(firstShort).every((m) => m.ttl !== "1h")).toBe(true);
};

const passthrough = (body) => {
  normalizeClaudePassthrough(body, body.model, "claude", null, { foldSystemTurns: true });
  return anchorClaudeCache(body, "claude");
};

describe("9router#5860 follow-up: folded 1h marker never lands after a 5m breakpoint", () => {
  it("raises earlier 5m markers to the moved 1h marker's TTL when the cap path returns early", () => {
    const body = {
      model: "claude-sonnet-4-5",
      max_tokens: 1024,
      system: [text("You are an agent.", M5)],
      tools: [{ name: "read", description: "read", input_schema: { type: "object" }, cache_control: { ...M5 } }],
      messages: [
        { role: "user", content: [text("Fix the bug.", M5)] },
        { role: "assistant", content: [text("Reading.", M5)] },
        { role: "user", content: [text("Continue.")] },
        { role: "system", content: [text("reminder", H1)] },
      ],
    };
    passthrough(body);
    assertValidBreakpoints(body);
    expect(markersInOrder(body)).toEqual([H1, H1, H1, H1]);
    expect(body.messages.at(-1).content.at(-1).cache_control).toEqual(H1);
  });

  it("keeps the ordering invariant and four-marker budget on every anchor path", () => {
    let seed = 5860;
    const rand = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32);
    const pick = () => [null, M5, H1][Math.floor(rand() * 3)];
    for (let run = 0; run < 500; run++) {
      const messages = [];
      const turns = 1 + Math.floor(rand() * 5);
      for (let t = 0; t < turns; t++) {
        messages.push({ role: "user", content: [text(`u${t}`, pick()), ...(rand() < 0.3 ? [text(`u${t}b`, pick())] : [])] });
        if (t < turns - 1 || rand() < 0.3) messages.push({ role: "assistant", content: [text(`a${t}`, pick())] });
        if (rand() < 0.25) messages.push({ role: "system", content: [text(`s${t}`, pick())] });
      }
      const body = {
        model: "claude-sonnet-4-5",
        max_tokens: 1024,
        system: [text("sys", pick())],
        tools: rand() < 0.6 ? [{ name: "t", description: "t", input_schema: { type: "object" }, ...(pick() ? { cache_control: { ...pick() ?? M5 } } : {}) }] : undefined,
        messages,
      };
      if (!body.tools) delete body.tools;
      const plain = structuredClone(body);
      plain.messages = plain.messages.filter((m) => m.role !== "system");
      assertValidBreakpoints(passthrough(body));
      assertValidBreakpoints(anchorClaudeCache(plain, "claude"));
    }
  });
});

// #2259: formats/claude.js is a facade over owned concern helpers. These assert the
// helper/facade boundary, pass order and the fidelity each concern must keep.

const SIG = Buffer.from([0x12, ...Array(48).fill(7)]).toString("base64");

describe("#2259 claude format facade boundary", () => {
  it("keeps the exact public export set and re-exports helper-owned functions by reference", () => {
    expect(Object.keys(facade).sort()).toEqual([
      "anchorClaudeCache", "dropClaudeCodeIdentitySystem", "enforceClaudeToolChoiceThinking", "ensureTrailingUserTurn",
      "fixToolUseOrdering", "hasValidContent", "hoistToolResultCacheMarkers", "normalizeClaudePassthrough",
      "normalizesToolResultCacheMarkers", "prepareClaudeRequest", "reconcileClaudeThinkingBudget", "removeNamelessOpenAIToolHistory",
    ]);
    expect(facade.anchorClaudeCache).toBe(cache.anchorClaudeCache);
    expect(facade.hoistToolResultCacheMarkers).toBe(cache.hoistToolResultCacheMarkers);
    expect(facade.normalizesToolResultCacheMarkers).toBe(cache.normalizesToolResultCacheMarkers);
    expect(facade.fixToolUseOrdering).toBe(history.fixToolUseOrdering);
    expect(facade.hasValidContent).toBe(history.hasValidContent);
    expect(facade.ensureTrailingUserTurn).toBe(history.ensureTrailingUserTurn);
    expect(facade.removeNamelessOpenAIToolHistory).toBe(history.removeNamelessOpenAIToolHistory);
    expect(facade.reconcileClaudeThinkingBudget).toBe(thinking.reconcileClaudeThinkingBudget);
    expect(facade.enforceClaudeToolChoiceThinking).toBe(thinking.enforceClaudeToolChoiceThinking);
  });
});

describe("#2259 cache helper: anchoring, TTL, cap and order", () => {
  it("anchorClaudeCache mutates in place, returns the same body and never shares a marker object", () => {
    const body = {
      system: [text("a", M5), text("b", M5)],
      tools: [{ name: "x", input_schema: { type: "object" } }, { name: "late", defer_loading: true, cache_control: { ...M5 } }],
      messages: [
        { role: "user", content: [text("q", M5)] },
        { role: "assistant", content: [{ type: "thinking", thinking: "t", signature: SIG, cache_control: { ...H1 } }, text("r")] },
        { role: "user", content: "next" },
      ],
    };
    const returned = cache.anchorClaudeCache(body, "claude");
    expect(returned).toBe(body);
    expect(body.system[0].cache_control).toBeUndefined();
    expect(body.system[1].cache_control).toEqual(H1);
    expect(body.tools[0].cache_control).toEqual(H1);
    expect(body.tools[1].cache_control).toBeUndefined();
    expect(body.messages[1].content[0].cache_control).toBeUndefined();
    // The newest client marker (1h, on a thinking block that cannot keep it) is read
    // before stripping, so the re-anchored breakpoint keeps 1h.
    expect(body.messages[1].content[1].cache_control).toEqual(H1);
    expect(body.messages[2].content).toEqual([{ type: "text", text: "next" }]);
    const markers = markersInOrder(body);
    expect(new Set(markers).size).toBe(markers.length);
    expect(markers).not.toContain(cache.CACHE_CONTROL_1H);
    expect(markers).not.toContain(cache.CACHE_CONTROL_5M);
  });

  it("conversationCacheControl lets operator 1h win and otherwise keeps only an explicit client 1h", () => {
    const fiveMin = [{ role: "user", content: [text("x", M5)] }];
    const oneHour = [{ role: "user", content: [text("x", H1)] }, { role: "assistant", content: [text("y")] }];
    expect(cache.conversationCacheControl(fiveMin, "1h")).toEqual(H1);
    expect(cache.conversationCacheControl(fiveMin, "5m")).toEqual(M5);
    expect(cache.conversationCacheControl(oneHour, "5m")).toEqual(H1);
    expect(cache.conversationCacheControl(undefined, undefined)).toEqual(M5);
  });

  it("capCacheControlBlocks keeps system/tool head anchors, then the newest message markers", () => {
    const body = {
      system: [text("s", H1)],
      tools: [{ name: "t", cache_control: { ...H1 } }],
      messages: [1, 2, 3, 4].map((n) => ({ role: n % 2 ? "user" : "assistant", content: [text(`m${n}`, M5)] })),
    };
    cache.capCacheControlBlocks(body);
    expect(cache.countCacheControlBlocks(body)).toBe(4);
    expect(body.system[0].cache_control).toEqual(H1);
    expect(body.tools[0].cache_control).toEqual(H1);
    expect(body.messages.map((m) => Boolean(m.content[0].cache_control))).toEqual([false, false, true, true]);
  });

  it("enforceCacheTtlOrder raises only 5m markers before the newest 1h one", () => {
    const body = {
      tools: [{ name: "t", cache_control: { ...M5 } }],
      system: [text("s", M5)],
      messages: [{ role: "user", content: [text("a", H1), text("b", M5)] }],
    };
    cache.enforceCacheTtlOrder(body);
    expect(markersInOrder(body)).toEqual([H1, H1, H1, M5]);
  });

  it("hoists only the first valid nested tool_result marker, keeps parent precedence and copies parts", () => {
    expect(cache.normalizesToolResultCacheMarkers("claude")).toBe(true);
    expect(cache.normalizesToolResultCacheMarkers("anthropic")).toBe(true);
    expect(cache.normalizesToolResultCacheMarkers("anthropic-compatible-x")).toBe(false);
    const bad = { type: "text", text: "a", cache_control: { type: "ephemeral", ttl: "9d" } };
    const good = { type: "text", text: "b", cache_control: { type: "ephemeral", ttl: "1h" } };
    const later = { type: "text", text: "c", cache_control: { type: "ephemeral" } };
    const result = { type: "tool_result", tool_use_id: "t1", is_error: true, content: [bad, good, later] };
    const body = { messages: [{ role: "user", content: [result] }] };
    cache.hoistToolResultCacheMarkers(body);
    expect(result.cache_control).toEqual(H1);
    expect(result.is_error).toBe(true);
    expect(result.content.every((p) => !("cache_control" in p))).toBe(true);
    expect(good.cache_control).toEqual(H1); // caller-owned part untouched

    const parent = { type: "tool_result", tool_use_id: "t2", cache_control: { ...M5 }, content: [{ type: "text", text: "d", cache_control: { ...H1 } }] };
    cache.hoistToolResultCacheMarkers({ messages: [{ role: "user", content: [parent] }] });
    expect(parent.cache_control).toEqual(M5);
  });
});

describe("#2259 history helper: order, demotion and validity", () => {
  it("demotes an unpaired tool failure to text carrying its own marker reference and pairs the rest first", () => {
    const marker = { ...M5 };
    const messages = [
      { role: "user", content: [text("go")] },
      { role: "assistant", content: [{ type: "tool_use", id: "a", name: "read", input: {} }, text("dropped")] },
      { role: "user", content: [text("note"), { type: "tool_result", tool_use_id: "zz", is_error: true, content: "boom", cache_control: marker }] },
    ];
    const out = history.fixToolUseOrdering(messages);
    expect(out[1].content.map((b) => b.type)).toEqual(["tool_use"]);
    expect(out[2].content[0]).toEqual({ type: "tool_result", tool_use_id: "a", content: "" });
    expect(out[2].content[1]).toEqual(text("note"));
    expect(out[2].content[2].text).toBe("[Unpaired tool result zz]\nboom");
    expect(out[2].content[2].cache_control).toBe(marker);
  });

  it("treats non-base64 images and Anthropic server tools as valid content but not foreign server ids", () => {
    expect(history.hasValidContent({ content: [{ type: "image", source: { type: "url", url: "https://x/y.png" } }] })).toBe(true);
    expect(history.hasValidContent({ content: { type: "server_tool_use", id: "srvtoolu_ok", name: "web_search" } })).toBe(true);
    expect(history.hasValidContent({ content: [{ type: "server_tool_use", id: "call_foreign", name: "web_search" }] })).toBe(false);
    expect(serverTools.hasForeignClaudeServerToolId({ type: "tool_use", id: "call_foreign" })).toBe(false);
    expect(serverTools.serverToolIdKey(1)).not.toBe(serverTools.serverToolIdKey("1"));
  });

  it("ensureTrailingUserTurn restores a user turn only when the client ended on user", () => {
    const msgs = [{ role: "user", content: "q" }, { role: "assistant", content: [text("a")] }];
    expect(history.ensureTrailingUserTurn(msgs, "assistant")).toBe(msgs);
    expect(history.ensureTrailingUserTurn(msgs, "user").at(-1)).toEqual({ role: "user", content: [text("Continue.")] });
  });
});

describe("#2259 thinking helper and passthrough sequencing", () => {
  it("reconcileClaudeThinkingBudget keeps budget below max_tokens and returns the same body", () => {
    const body = { model: "claude-sonnet-4-5", max_tokens: 2000, thinking: { type: "enabled", budget_tokens: 5000 } };
    expect(thinking.reconcileClaudeThinkingBudget(body, "claude")).toBe(body);
    expect(body.thinking.budget_tokens).toBe(5000);
    expect(body.max_tokens).toBe(6024);
    const tight = { model: "claude-sonnet-4-5", max_tokens: 2000, thinking: { type: "enabled", budget_tokens: 5000 } };
    thinking.reconcileClaudeThinkingBudget(tight, "claude", 3000);
    expect(tight.max_tokens).toBe(3000);
    expect(tight.thinking.budget_tokens).toBeLessThan(tight.max_tokens);
  });

  it("buildThinkingPlaceholder signs for Claude but leaves DeepSeek unsigned", () => {
    expect(thinking.buildThinkingPlaceholder("claude")).toEqual({ type: "thinking", thinking: ".", signature: DEFAULT_THINKING_CLAUDE_SIGNATURE });
    expect(thinking.buildThinkingPlaceholder("deepseek")).toEqual({ type: "thinking", thinking: "." });
  });

  it("passthrough downgrades adaptive thinking before tool_choice enforcement and keeps signed thinking byte-exact", () => {
    const signed = { type: "thinking", thinking: "plan", signature: SIG };
    const body = {
      model: "claude-3-5-haiku",
      max_tokens: 4096,
      thinking: { type: "adaptive" },
      tool_choice: { type: "tool", name: "read", disable_parallel_tool_use: true },
      tools: [{ type: "web_search_20250305", name: "web_search", model: "cc/claude-sonnet-4-5" }],
      messages: [
        { role: "user", content: [text("go")] },
        { role: "assistant", content: [signed, { type: "server_tool_use", id: "call_x", name: "web_search", input: {} }, { type: "tool_use", id: "t1", name: "read", input: {} }] },
        { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "ok" }, { type: "web_search_tool_result", tool_use_id: "call_x", content: [] }] },
      ],
    };
    normalizeClaudePassthrough(body, body.model, "claude");
    expect(body.thinking.type).toBe("enabled");
    expect(body.tool_choice).toEqual({ type: "auto", disable_parallel_tool_use: true });
    expect(body.tools[0].model).toBe("claude-sonnet-4-5");
    expect(body.messages[1].content[0]).toBe(signed);
    expect(body.messages[1].content.map((b) => b.type)).toEqual(["thinking", "tool_use"]);
    expect(body.messages[2].content[0]).toEqual({ type: "tool_result", tool_use_id: "t1", content: "ok" });
    expect(body.messages[2].content[1].type).toBe("text");
    expect(body.messages[2].content[1].text).toMatch(/^\[Unpaired tool result call_x\]/);
  });

  it("prepareClaudeRequest owns combo-shared messages and anchors one fresh marker on the last assistant", () => {
    const shared = text("answer", M5);
    const source = [{ role: "user", content: [text("q")] }, { role: "assistant", content: [shared] }, { role: "user", content: [text("more")] }];
    const body = facade.prepareClaudeRequest({ model: "claude-sonnet-4-5", max_tokens: 1024, system: [text("sys")], messages: source }, "claude");
    expect(shared.cache_control).toEqual(M5);
    expect(body.messages[1].content[0]).not.toBe(shared);
    expect(body.messages[1].content[0].cache_control).toEqual(M5);
    expect(body.system.at(-1).cache_control).toEqual(H1);
    assertValidBreakpoints(body);
  });
});
