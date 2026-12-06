import { describe, expect, it } from "vitest";
import "../translator/registerAll.js";
import { readFileSync } from "node:fs";
import { dirname, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import {
  applyGeminiStopSequences,
  applyGeminiToolChoice,
  geminiTurnRole,
} from "../../open-sse/translator/concerns/geminiTurn.js";
import {
  applyGeminiStopSequences as reexportedApplyGeminiStopSequences,
  applyGeminiToolChoice as reexportedApplyGeminiToolChoice,
  geminiTurnRole as reexportedGeminiTurnRole,
} from "../../open-sse/translator/request/gemini-to-openai.js";
import { OPENAI_BLOCK, ROLE } from "../../open-sse/translator/schema/index.js";
import { antigravityToOpenAIRequest } from "../../open-sse/translator/request/antigravity-to-openai.js";
import { geminiToOpenAIRequest } from "../../open-sse/translator/request/gemini-to-openai.js";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const requestDir = resolve(repoRoot, "open-sse/translator/request");
const antigravityPath = resolve(requestDir, "antigravity-to-openai.js");
const geminiRequestPath = resolve(requestDir, "gemini-to-openai.js");

/** Every static import specifier of a source file. */
const importSpecifiers = (source) =>
  [...source.matchAll(/(?:\bfrom\s*|\bimport\s*|\bexport\s*\*\s*from\s*|\bimport\s*\(\s*)["']([^"']+)["']/g)]
    .map((match) => match[1]);

const isInside = (parent, child) => {
  const rel = relative(parent, child);
  return rel === "" || (!rel.startsWith("..") && !rel.startsWith(sep));
};

const toolList = (...names) => names.map((name) => ({
  type: OPENAI_BLOCK.FUNCTION,
  function: { name },
}));

describe("translator layering: gemini turn concerns (#2259)", () => {
  it("keeps the antigravity request translator free of sibling request imports", () => {
    const source = readFileSync(antigravityPath, "utf8");
    const specifiers = importSpecifiers(source);

    const siblingImports = specifiers
      .filter((specifier) => specifier.startsWith("./") || specifier.startsWith("../"))
      .map((specifier) => resolve(dirname(antigravityPath), specifier))
      .filter((target) => isInside(requestDir, target));

    expect(siblingImports).toEqual([]);
    expect(source).not.toMatch(/from\s*["']\.\/gemini-to-openai\.js["']/);
  });

  it("imports the gemini turn helpers from the concerns module", () => {
    const source = readFileSync(antigravityPath, "utf8");
    expect(source).toMatch(/from\s*["']\.\.\/concerns\/geminiTurn\.js["']/);
    expect(source).toMatch(/applyGeminiStopSequences/);
    expect(source).toMatch(/applyGeminiToolChoice/);
    expect(source).toMatch(/geminiTurnRole/);
  });

  it("no longer defines the gemini turn helpers in the request module", () => {
    const source = readFileSync(geminiRequestPath, "utf8");
    expect(source).not.toMatch(/export\s+function\s+applyGeminiStopSequences/);
    expect(source).not.toMatch(/export\s+function\s+applyGeminiToolChoice/);
    expect(source).not.toMatch(/export\s+function\s+geminiTurnRole/);
    expect(source).toMatch(/export\s*\{[^}]*applyGeminiStopSequences[^}]*applyGeminiToolChoice[^}]*geminiTurnRole[^}]*\}/);
  });

  it("re-exports the very same helpers from the original request module", () => {
    expect(reexportedApplyGeminiStopSequences).toBe(applyGeminiStopSequences);
    expect(reexportedApplyGeminiToolChoice).toBe(applyGeminiToolChoice);
    expect(reexportedGeminiTurnRole).toBe(geminiTurnRole);
  });

  it("keeps applyGeminiStopSequences output unchanged", () => {
    const cases = [
      { config: { stopSequences: ["a", "b", "c", "d", "e"] }, expected: ["a", "b", "c", "d"] },
      { config: { stopSequences: ["a", "", 5, "b", null] }, expected: ["a", "b"] },
      { config: { stopSequences: ["only"] }, expected: ["only"] },
      { config: { stopSequences: [] }, expected: undefined },
      { config: { stopSequences: ["", 7] }, expected: undefined },
      { config: { stopSequences: "not-an-array" }, expected: undefined },
      { config: {}, expected: undefined },
      { config: undefined, expected: undefined },
    ];

    for (const { config, expected } of cases) {
      const result = {};
      applyGeminiStopSequences(result, config);
      expect(result.stop).toEqual(expected);
      expect(Object.hasOwn(result, "stop")).toBe(expected !== undefined);

      const reexported = {};
      reexportedApplyGeminiStopSequences(reexported, config);
      expect(reexported).toEqual(result);
    }
  });

  it("keeps applyGeminiToolChoice output unchanged", () => {
    const cases = [
      {
        tools: toolList("a"),
        toolConfig: { functionCallingConfig: { mode: "NONE" } },
        expected: "none",
        expectedTools: ["a"],
      },
      {
        tools: toolList("a"),
        toolConfig: { functionCallingConfig: { mode: "AUTO" } },
        expected: "auto",
        expectedTools: ["a"],
      },
      {
        tools: toolList("a"),
        toolConfig: { functionCallingConfig: { mode: "VALIDATED" } },
        expected: "auto",
        expectedTools: ["a"],
      },
      {
        tools: toolList("a"),
        toolConfig: { functionCallingConfig: { mode: "ANY", allowedFunctionNames: ["a"] } },
        expected: { type: OPENAI_BLOCK.FUNCTION, function: { name: "a" } },
        expectedTools: ["a"],
      },
      {
        tools: toolList("a", "b"),
        toolConfig: { functionCallingConfig: { mode: "ANY", allowedFunctionNames: ["a"] } },
        expected: { type: OPENAI_BLOCK.FUNCTION, function: { name: "a" } },
        expectedTools: ["a"],
      },
      {
        tools: toolList("a", "b"),
        toolConfig: { functionCallingConfig: { mode: "ANY", allowedFunctionNames: ["a", "b"] } },
        expected: "required",
        expectedTools: ["a", "b"],
      },
      {
        tools: toolList("a", "b"),
        toolConfig: { functionCallingConfig: { mode: "ANY", allowedFunctionNames: [] } },
        expected: "required",
        expectedTools: ["a", "b"],
      },
      {
        tools: toolList("a"),
        toolConfig: { functionCallingConfig: { mode: "ANY", allowedFunctionNames: ["z"] } },
        expected: "required",
        expectedTools: ["a"],
      },
      {
        tools: toolList("a"),
        toolConfig: { functionCallingConfig: { mode: "ANY" } },
        expected: "required",
        expectedTools: ["a"],
      },
      {
        tools: [],
        toolConfig: { functionCallingConfig: { mode: "ANY", allowedFunctionNames: ["a"] } },
        expected: undefined,
        expectedTools: [],
      },
      {
        tools: toolList("a"),
        toolConfig: undefined,
        expected: undefined,
        expectedTools: ["a"],
      },
      {
        tools: toolList("a"),
        toolConfig: {},
        expected: undefined,
        expectedTools: ["a"],
      },
      {
        tools: toolList("a"),
        toolConfig: { functionCallingConfig: {} },
        expected: undefined,
        expectedTools: ["a"],
      },
    ];

    for (const { tools, toolConfig, expected, expectedTools } of cases) {
      const result = { tools };
      applyGeminiToolChoice(result, toolConfig);
      expect(result.tool_choice).toEqual(expected);
      expect(Object.hasOwn(result, "tool_choice")).toBe(expected !== undefined);
      expect(result.tools.map((tool) => tool.function.name)).toEqual(expectedTools);

      const reexported = { tools };
      reexportedApplyGeminiToolChoice(reexported, toolConfig);
      expect(reexported).toEqual(result);
    }
  });

  it("keeps geminiTurnRole output unchanged", () => {
    const cases = [
      { content: { role: "user" }, expected: ROLE.USER },
      { content: { role: "USER" }, expected: ROLE.USER },
      { content: { role: "  user  " }, expected: ROLE.USER },
      { content: { role: "function" }, expected: ROLE.USER },
      { content: { role: "tool" }, expected: ROLE.USER },
      { content: { role: "model" }, expected: ROLE.ASSISTANT },
      { content: { role: "assistant" }, expected: ROLE.ASSISTANT },
      { content: { role: 42 }, expected: ROLE.USER },
      { content: {}, expected: ROLE.USER },
      { content: { parts: [{ text: "hi" }] }, expected: ROLE.USER },
      { content: { parts: [{ functionCall: { name: "run" } }] }, expected: ROLE.ASSISTANT },
      { content: { parts: [{ thought: true }] }, expected: ROLE.ASSISTANT },
      { content: { parts: [{ thought: false }] }, expected: ROLE.USER },
      { content: { parts: "not-an-array" }, expected: ROLE.USER },
      { content: undefined, expected: ROLE.USER },
    ];

    for (const { content, expected } of cases) {
      expect(geminiTurnRole(content)).toBe(expected);
      expect(reexportedGeminiTurnRole(content)).toBe(expected);
    }
  });

  it("keeps the antigravity translator output unchanged at the helper call sites", () => {
    const result = antigravityToOpenAIRequest("gemini-test", {
      request: {
        generationConfig: { stopSequences: ["one", "two", "three", "four", "five"] },
        contents: [
          { role: "user", parts: [{ text: "Hello" }] },
          { parts: [{ functionCall: { name: "run", args: {} } }] },
        ],
        tools: [{ functionDeclarations: [{ name: "run", parameters: { type: "object", properties: {} } }] }],
        toolConfig: { functionCallingConfig: { mode: "ANY", allowedFunctionNames: ["run"] } },
      },
    }, false);

    expect(result.stop).toEqual(["one", "two", "three", "four"]);
    expect(result.tool_choice).toEqual({ type: OPENAI_BLOCK.FUNCTION, function: { name: "run" } });
    expect(result.messages[0]).toEqual({ role: ROLE.USER, content: "Hello" });
    expect(result.messages[1]).toEqual({
      role: ROLE.ASSISTANT,
      tool_calls: [{
        id: "call_run",
        type: OPENAI_BLOCK.FUNCTION,
        function: { name: "run", arguments: "{}" },
      }],
    });
  });

  it("keeps the gemini translator output unchanged at the helper call sites", () => {
    const result = geminiToOpenAIRequest("gemini-test", {
      generationConfig: { stopSequences: ["one", "two"] },
      contents: [{ role: "user", parts: [{ text: "Hello" }] }],
      tools: [{ functionDeclarations: [{ name: "run", parameters: { type: "object", properties: {} } }] }],
      toolConfig: { functionCallingConfig: { mode: "NONE" } },
    }, false);

    expect(result.stop).toEqual(["one", "two"]);
    expect(result.tool_choice).toBe("none");
    expect(result.messages[0]).toEqual({ role: ROLE.USER, content: "Hello" });
  });
});
