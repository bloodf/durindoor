import { readdirSync, readFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import "../translator/registerAll.js";
import * as canonical from "../../open-sse/utils/typeChecks.js";
import * as compat from "../../src/shared/utils/typeChecks.js";
import { translateRequest, translateResponse } from "../../open-sse/translator/index.js";
import { FORMATS } from "../../open-sse/translator/formats.js";
import { ensureToolCallIds } from "../../open-sse/translator/concerns/toolCall.js";
import { safeParseJSON } from "../../open-sse/translator/concerns/json.js";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const translatorRoot = resolve(repoRoot, "open-sse/translator");
const canonicalPath = resolve(repoRoot, "open-sse/utils/typeChecks.js");
const applicationPath = resolve(repoRoot, "src/shared/utils/typeChecks.js");

// Static import/re-export, side-effect import, dynamic import() and require().
const SPECIFIER = /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)["']([^"']*typeChecks(?:\.js)?)["']/g;

function typeCheckImports() {
  const files = readdirSync(translatorRoot, { recursive: true }).filter((file) => /\.[cm]?js$/.test(file));
  return files.flatMap((file) => {
    const path = resolve(translatorRoot, file);
    return [...readFileSync(path, "utf8").matchAll(SPECIFIER)].map(([, specifier]) => ({
      file: relative(repoRoot, path),
      specifier,
      target: specifier.startsWith("@/")
        ? resolve(repoRoot, "src", specifier.slice(2))
        : resolve(dirname(path), specifier),
    }));
  });
}

describe("translator typeChecks layering", () => {
  it("resolves every translator typeChecks import to the open-sse layer", () => {
    const imports = typeCheckImports();
    // Guard against a vacuous pass, including the nested decomposition helpers.
    expect(imports.map(({ file }) => file)).toEqual(expect.arrayContaining([
      "open-sse/translator/index.js",
      "open-sse/translator/concerns/toolCall/ids.js",
      "open-sse/translator/formats/gemini/schemaRefs.js",
      "open-sse/translator/response/openai-responses/inboundEvents.js",
    ]));
    expect(imports.filter(({ target }) => target === applicationPath)).toEqual([]);
    expect(imports.filter(({ target }) => target !== canonicalPath)).toEqual([]);
  });

  it("keeps the application module as an identity-preserving re-export", () => {
    expect(Object.keys(compat).sort()).toEqual(Object.keys(canonical).sort());
    for (const name of Object.keys(canonical)) expect(compat[name]).toBe(canonical[name]);
  });
});

describe("translator behavior through migrated entry points", () => {
  it("keeps tool IDs and error status on the direct Claude to Kiro route", () => {
    const body = {
      tools: [{ name: "f", description: "fn", input_schema: { type: "object", properties: {} } }],
      messages: [
        { role: "user", content: "go" },
        { role: "assistant", content: [{ type: "tool_use", id: "toolu_direct_1", name: "f", input: { a: 1 } }] },
        { role: "user", content: [{ type: "tool_result", tool_use_id: "toolu_direct_1", content: "boom", is_error: true }] },
      ],
    };

    const out = translateRequest(FORMATS.CLAUDE, FORMATS.KIRO, "claude-sonnet-4.5", body, true, null, "kiro");

    const { history, currentMessage } = out.conversationState;
    const toolUses = history.flatMap((turn) => turn.assistantResponseMessage?.toolUses ?? []);
    expect(toolUses).toEqual([{ toolUseId: "toolu_direct_1", name: "f", input: { a: 1 } }]);
    expect(currentMessage.userInputMessage.userInputMessageContext.toolResults).toEqual([
      { toolUseId: "toolu_direct_1", status: "error", content: [{ text: "boom" }] },
    ]);
  });

  it("pairs a sanitized tool call with its result from OpenAI to Claude", () => {
    const body = {
      messages: [
        { role: "user", content: "go" },
        { role: "assistant", content: null, tool_calls: [{ id: "call:1", function: { name: "f", arguments: { a: 1 } } }] },
        { role: "tool", tool_call_id: "call:1", content: "done" },
      ],
    };

    const out = translateRequest(FORMATS.OPENAI, FORMATS.CLAUDE, "claude-sonnet-4.5", body, true, null, "claude");

    const blocks = out.messages.flatMap((message) => (Array.isArray(message.content) ? message.content : []));
    expect(blocks.find((block) => block.type === "tool_use")).toMatchObject({ id: "call1", input: { a: 1 } });
    expect(blocks.find((block) => block.type === "tool_result")).toMatchObject({ tool_use_id: "call1", content: "done" });
    expect(body.messages[1].content).toBeNull();
  });

  it("streams a Kiro text chunk back as Claude events", () => {
    const events = translateResponse(FORMATS.KIRO, FORMATS.CLAUDE, {
      id: "chatcmpl-1",
      object: "chat.completion.chunk",
      model: "claude-sonnet-4.5",
      choices: [{ index: 0, delta: { role: "assistant", content: "Hi" }, finish_reason: null }],
    }, {});

    expect(events.map((event) => event.type)).toEqual(["message_start", "content_block_start", "content_block_delta"]);
    expect(events[2].delta).toEqual({ type: "text_delta", text: "Hi" });
  });

  it("keeps facade and leaf helpers working on the migrated predicates", () => {
    const body = { messages: [null, { role: "assistant", tool_calls: [{ function: { name: "f", arguments: { a: 1 } } }] }] };
    ensureToolCallIds(body);
    expect(body.messages[1].tool_calls[0]).toEqual({
      id: "call_msg1_tc0_f",
      type: "function",
      function: { name: "f", arguments: '{"a":1}' },
    });
    expect(safeParseJSON('{"a":1}', null)).toEqual({ a: 1 });
    expect(safeParseJSON("{", null)).toBeNull();
    const parsed = { a: 1 };
    expect(safeParseJSON(parsed, null)).toBe(parsed);
  });
});
