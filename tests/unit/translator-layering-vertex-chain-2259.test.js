import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// Registration side effects must run before any builder is exercised.
import "../translator/registerAll.js";
import { openaiToGeminiRequest } from "../../open-sse/translator/request/openai-to-gemini.js";
import { openaiToClaudeRequestForAntigravity } from "../../open-sse/translator/request/openai-to-claude.js";
import { openaiToVertexRequest } from "../../open-sse/translator/request/openai-to-vertex.js";
import { openaiToGeminiRequest as geminiConcernBuilder } from "../../open-sse/translator/concerns/geminiRequest.js";
import { openaiToClaudeRequestForAntigravity as antigravityClaudeConcernBuilder } from "../../open-sse/translator/concerns/antigravityClaudeRequest.js";
import { DEFAULT_THINKING_AG_SIGNATURE, DEFAULT_THINKING_VERTEX_SIGNATURE } from "../../open-sse/config/defaultThinkingSignature.js";
import { DEFAULT_SAFETY_SETTINGS } from "../../open-sse/translator/formats/gemini.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

const VERTEX_REQUEST = "open-sse/translator/request/openai-to-vertex.js";
const GEMINI_REQUEST = "open-sse/translator/request/openai-to-gemini.js";
const CLAUDE_REQUEST = "open-sse/translator/request/openai-to-claude.js";

/**
 * Every module specifier a file pulls in: static `import`/`export ... from`
 * statements (single- and multi-line) plus dynamic `import()` calls.
 */
function moduleSpecifiers(relativePath) {
  const source = readFileSync(path.join(root, relativePath), "utf8");
  const specifiers = [];
  const staticImport = /(?:^|\n)\s*(?:import|export)\b[^;]*?\bfrom\s*["']([^"']+)["']/g;
  const bareImport = /(?:^|\n)\s*import\s*["']([^"']+)["']/g;
  const dynamicImport = /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g;
  for (const pattern of [staticImport, bareImport, dynamicImport]) {
    let match = pattern.exec(source);
    while (match !== null) {
      specifiers.push(match[1]);
      match = pattern.exec(source);
    }
  }
  return specifiers;
}

/** Sibling request modules inside translator/request/ — the layering this work order removes. */
const siblingRequestImports = (relativePath) =>
  moduleSpecifiers(relativePath).filter((specifier) => /^\.\/openai-to-/.test(specifier));

describe("translator layering: vertex → gemini → claude request chain", () => {
  it("openai-to-vertex.js no longer imports a sibling request module", () => {
    expect(siblingRequestImports(VERTEX_REQUEST)).toEqual([]);
    expect(moduleSpecifiers(VERTEX_REQUEST)).toContain("../concerns/geminiRequest.js");
  });

  it("openai-to-gemini.js no longer imports a sibling request module", () => {
    expect(siblingRequestImports(GEMINI_REQUEST)).toEqual([]);
    expect(moduleSpecifiers(GEMINI_REQUEST)).toContain("../concerns/antigravityClaudeRequest.js");
  });

  it("openai-to-claude.js takes the Antigravity builder from the concerns layer", () => {
    expect(siblingRequestImports(CLAUDE_REQUEST)).toEqual([]);
    expect(moduleSpecifiers(CLAUDE_REQUEST)).toContain("../concerns/antigravityClaudeRequest.js");
  });

  it("keeps the original export names bound to the concerns implementation", () => {
    expect(openaiToGeminiRequest).toBe(geminiConcernBuilder);
    expect(openaiToClaudeRequestForAntigravity).toBe(antigravityClaudeConcernBuilder);
    // The Vertex builder reuses the Gemini finalize hook.
    expect(openaiToVertexRequest.finalize).toBe(openaiToGeminiRequest.finalize);
  });

  describe("openaiToGeminiRequest keeps producing the same body", () => {
    const chatBody = {
      model: "gemini-3-pro",
      temperature: 0.5,
      max_tokens: 100,
      messages: [
        { role: "system", content: "Be brief." },
        { role: "user", content: "Hello" }
      ]
    };

    it("translates a plain conversation", () => {
      expect(openaiToGeminiRequest("gemini-3-pro", chatBody, false)).toEqual({
        model: "gemini-3-pro",
        contents: [{ role: "user", parts: [{ text: "Hello" }] }],
        generationConfig: { temperature: 0.5, maxOutputTokens: 100 },
        safetySettings: DEFAULT_SAFETY_SETTINGS,
        systemInstruction: { role: "user", parts: [{ text: "Be brief." }] }
      });
    });

    it("translates tool declarations and tool_choice", () => {
      const body = {
        model: "gemini-3-pro",
        messages: [{ role: "user", content: "Look it up" }],
        tools: [{
          type: "function",
          function: {
            name: "lookup",
            description: "Look things up",
            parameters: { type: "object", properties: { q: { type: "string" } }, required: ["q"] }
          }
        }],
        tool_choice: "auto"
      };
      expect(openaiToGeminiRequest("gemini-3-pro", body, false)).toEqual({
        model: "gemini-3-pro",
        contents: [{ role: "user", parts: [{ text: "Look it up" }] }],
        generationConfig: {},
        safetySettings: DEFAULT_SAFETY_SETTINGS,
        tools: [{
          functionDeclarations: [{
            name: "lookup",
            description: "Look things up",
            parameters: { type: "object", properties: { q: { type: "string" } }, required: ["q"] }
          }]
        }],
        toolConfig: { functionCallingConfig: { mode: "AUTO" } }
      });
    });

    it("translates a tool call and its result", () => {
      const body = {
        model: "gemini-3-pro",
        messages: [
          { role: "user", content: "Look it up" },
          {
            role: "assistant",
            content: "",
            tool_calls: [{ id: "call_layering_2259_a", type: "function", function: { name: "lookup", arguments: "{\"q\":\"x\"}" } }]
          },
          { role: "tool", tool_call_id: "call_layering_2259_a", content: "42" }
        ]
      };
      expect(openaiToGeminiRequest("gemini-3-pro", body, false)).toEqual({
        model: "gemini-3-pro",
        contents: [
          { role: "user", parts: [{ text: "Look it up" }] },
          {
            role: "model",
            parts: [{
              functionCall: { id: "call_layering_2259_a", name: "lookup", args: { q: "x" } },
              thoughtSignature: DEFAULT_THINKING_AG_SIGNATURE
            }]
          },
          {
            role: "user",
            parts: [{
              functionResponse: {
                id: "call_layering_2259_a",
                name: "lookup",
                response: { result: 42 }
              }
            }]
          }
        ],
        generationConfig: {},
        safetySettings: DEFAULT_SAFETY_SETTINGS
      });
    });
  });

  describe("openaiToClaudeRequestForAntigravity keeps producing the same body", () => {
    it("translates a conversation and repairs the trailing assistant prefill", () => {
      const body = {
        messages: [
          { role: "user", content: "Hello" },
          { role: "assistant", content: "partial" }
        ]
      };
      expect(openaiToClaudeRequestForAntigravity("claude-opus-4-6", body, false)).toEqual({
        model: "claude-opus-4-6",
        max_tokens: 64000,
        stream: false,
        messages: [
          { role: "user", content: [{ type: "text", text: "Hello" }] },
          { role: "assistant", content: [{ type: "text", text: "partial", cache_control: { type: "ephemeral" } }] },
          { role: "user", content: [{ type: "text", text: "Continue from the assistant response above without repeating it." }] }
        ]
      });
    });

    it("translates tool declarations and tool calls", () => {
      const body = {
        messages: [
          { role: "user", content: "Hello" },
          {
            role: "assistant",
            content: "",
            tool_calls: [{ id: "call_layering_2259_b", type: "function", function: { name: "lookup", arguments: "{\"q\":\"x\"}" } }]
          }
        ],
        tools: [{
          type: "function",
          function: { name: "lookup", parameters: { type: "object", properties: { q: { type: "string" } } } }
        }]
      };
      expect(openaiToClaudeRequestForAntigravity("claude-opus-4-6", body, false)).toEqual({
        model: "claude-opus-4-6",
        max_tokens: 64000,
        stream: false,
        messages: [
          { role: "user", content: [{ type: "text", text: "Hello" }] },
          {
            role: "assistant",
            content: [{ type: "tool_use", id: "call_layering_2259_b", name: "lookup", input: { q: "x" }, cache_control: { type: "ephemeral" } }]
          },
          {
            role: "user",
            content: [{
              type: "tool_result",
              tool_use_id: "call_layering_2259_b",
              is_error: true,
              content: "Tool execution was not completed before this request continued."
            }]
          }
        ],
        tools: [{
          name: "lookup",
          description: "",
          input_schema: { type: "object", properties: { q: { type: "string" } } },
          cache_control: { type: "ephemeral", ttl: "1h" }
        }],
        _toolNameMap: new Map([["lookup", "lookup"]])
      });
    });
  });

  it("the Vertex builder still applies its own post-processing over the Gemini body", () => {
    const body = {
      model: "gemini-3-pro",
      messages: [
        { role: "user", content: "Look it up" },
        {
          role: "assistant",
          content: "",
          tool_calls: [{ id: "call_layering_2259_c", type: "function", function: { name: "lookup", arguments: "{\"q\":\"x\"}" } }]
        },
        { role: "tool", tool_call_id: "call_layering_2259_c", content: "42" }
      ]
    };
    expect(openaiToVertexRequest("gemini-3-pro", body, false, null)).toEqual({
      model: "gemini-3-pro",
      contents: [
        { role: "user", parts: [{ text: "Look it up" }] },
        {
          role: "model",
          parts: [{
            functionCall: { name: "lookup", args: { q: "x" } },
            thoughtSignature: DEFAULT_THINKING_VERTEX_SIGNATURE
          }]
        },
        {
          role: "user",
          parts: [{
            functionResponse: { name: "lookup", response: { result: 42 } }
          }]
        }
      ],
      generationConfig: {},
      safetySettings: DEFAULT_SAFETY_SETTINGS
    });
  });
});
