import { describe, expect, it } from "vitest";
import { geminiToOpenAIRequest } from "../../open-sse/translator/request/gemini-to-openai.js";
import { antigravityToOpenAIRequest } from "../../open-sse/translator/request/antigravity-to-openai.js";
import { convertGeminiToInternal } from "../../src/app/api/v1beta/models/[...path]/geminiBridge.js";

describe("Gemini function declarations with parametersJsonSchema", () => {
  const schema = { type: "object", properties: { query: { type: "string" } } };
  const request = { contents: [{ role: "user", parts: [{ text: "search" }] }], tools: [{ functionDeclarations: [{ name: "search", parametersJsonSchema: schema }] }] };
  it("preserves schemas through Gemini, Antigravity, and the v1beta bridge", () => {
    for (const result of [geminiToOpenAIRequest("m", request, false), antigravityToOpenAIRequest("m", { request }, false), convertGeminiToInternal(request, "m", false)]) {
      expect(result.tools[0].function.parameters).toEqual(schema);
    }
  });
  it("prefers parameters when both schema fields exist", () => {
    const body = { ...request, tools: [{ functionDeclarations: [{ name: "search", parameters: { type: "object" }, parametersJsonSchema: schema }] }] };
    expect(convertGeminiToInternal(body, "m", false).tools[0].function.parameters).toEqual({ type: "object" });
  });
});

import * as gemini from "../../open-sse/translator/formats/gemini.js";
import { resolveJsonSchemaRefs, resolveStructuredOutputRefs } from "../../open-sse/translator/formats/gemini/schemaRefs.js";
import { convertOpenAIContentToParts } from "../../open-sse/translator/formats/gemini/content.js";
import { groupGeminiFunctionResponses } from "../../open-sse/translator/formats/gemini/functionResponses.js";
import { liftGeminiNonStringEnums } from "../../open-sse/translator/formats/gemini/schemaTransforms.js";

describe("Gemini format helper boundaries", () => {
  it("reexports the owned helpers without wrappers", () => {
    expect(gemini.convertOpenAIContentToParts).toBe(convertOpenAIContentToParts);
    expect(gemini.groupGeminiFunctionResponses).toBe(groupGeminiFunctionResponses);
    expect(gemini.liftGeminiNonStringEnums).toBe(liftGeminiNonStringEnums);
  });

  it("resolves before flattening and restores nullable state before placeholder paths", () => {
    const schema = {
      $defs: { choice: { anyOf: [{ type: "null" }, { type: "object", nullable: false, properties: {} }] } },
      type: "object", properties: { nested: { $ref: "#/$defs/choice" }, required: { type: "string" } },
      required: ["nested", "required", "absent"],
    };
    const paths = [];
    expect(gemini.cleanJSONSchemaForAntigravity(schema, { preserveNullable: true, placeholderPaths: paths })).toBe(schema);
    expect(schema.$defs).toBeUndefined();
    expect(schema.properties.nested).toEqual({ type: "object", nullable: true,
      properties: { reason: { type: "string", description: gemini.GEMINI_PLACEHOLDER_DESCRIPTION } }, required: ["reason"] });
    expect(schema.properties.required).toEqual({ type: "string" });
    expect(schema.required).toEqual(["nested", "required"]);
    expect(paths).toEqual([[{ property: "nested" }]]);
    const secondPaths = [];
    gemini.cleanJSONSchemaForAntigravity({ type: "object", properties: {} }, { placeholderPaths: secondPaths });
    expect(secondPaths).toEqual([[]]);
  });

  it("keeps tool reference mutation separate from structured-output copying and rejection", () => {
    const raw = { $defs: { value: { type: "string" } }, type: "object", properties: { value: { $ref: "#/$defs/value" } } };
    const saved = structuredClone(raw);
    const copied = gemini.cleanJSONSchemaForAntigravity(raw, { structuredOutput: true });
    expect(raw).toEqual(saved);
    expect(copied).not.toBe(raw);
    expect(copied.properties.value).toEqual({ type: "string" });
    expect(resolveJsonSchemaRefs(raw)).toBeUndefined();
    expect(raw).toEqual(copied);
    const cycle = { $defs: { loop: { $ref: "#/$defs/loop" } }, properties: { value: { $ref: "#/$defs/loop" } } };
    expect(() => resolveStructuredOutputRefs(cycle)).toThrow("Invalid or too complex structured output schema");
    expect(() => resolveJsonSchemaRefs(cycle)).not.toThrow();
  });

  it("builds a copy while retaining tuple/array placeholder ordering and property names", () => {
    const raw = { type: "object", properties: {
      list: { type: "array", prefixItems: [{ type: "object", properties: {} }] },
      value: { type: "string" }, "x-field": { type: "string" },
    } };
    const saved = structuredClone(raw);
    const paths = [];
    const result = gemini.buildGeminiToolParameters(raw, "tool", { placeholderPaths: paths });
    expect(raw).toEqual(saved);
    expect(result).not.toBe(raw);
    expect(result.properties.list.items.type).toBe("object");
    expect(result.properties.value).toEqual({ type: "string" });
    expect(result.properties["x-field"]).toEqual({ type: "string" });
    expect(paths).toEqual([[{ property: "list" }, { items: true }]]);
  });

  it("preserves non-base64 media, alias precedence and part order", () => {
    const content = [
      { type: "text", text: "before" },
      { type: "image_url", image_url: { url: "https://example.org/photo.JPEG?size=1" } },
      { type: "image_url", image_url: { url: "data:image/svg+xml,%3Csvg%3E" } },
      { type: "file", data: "data:application/pdf;base64,AAAA", mime_type: "custom/type", file: { data: "BBBB" } },
      { type: "file", data: "https://example.org/file.pdf" },
    ];
    const saved = structuredClone(content);
    expect(gemini.convertOpenAIContentToParts(content)).toEqual([
      { text: "before" }, { fileData: { fileUri: content[1].image_url.url, mimeType: "image/jpeg" } },
      { inlineData: { mimeType: "image/svg+xml", data: "%3Csvg%3E" } },
      { inlineData: { mimeType: "custom/type", data: "AAAA" } },
    ]);
    expect(content).toEqual(saved);
  });

  it("groups shared-id responses in call order without losing failures, signatures or excess parts", () => {
    const model = { role: "model", parts: [{ thought: true, thoughtSignature: "signature" },
      { functionCall: { id: "same", name: "a" } }, { functionCall: { id: "same", name: "b" } }] };
    const a = { functionResponse: { id: "same", name: "a", response: { error: "failed" } } };
    const b = { function_response: { id: "same", name: "b", response: { output: "ok" } } };
    const extra = { functionResponse: { name: "extra", response: {} } };
    const text = { text: "later" };
    const contents = [model, { role: "function", parts: [b, text] }, { role: "user", parts: [a, extra] }];
    const saved = structuredClone(contents);
    const grouped = gemini.groupGeminiFunctionResponses(contents);
    expect(grouped).toEqual([model, { role: "user", parts: [a, b, extra] }, { role: "user", parts: [text] }]);
    expect(grouped[0]).toBe(model);
    expect(grouped[1].parts[0]).toBe(a);
    expect(contents).toEqual(saved);
    const ordered = [model, { role: "user", parts: [a, b] }];
    expect(gemini.groupGeminiFunctionResponses(ordered)).toBe(ordered);
  });

  it("keeps sanitation depth and Gemini 4 copy boundaries", () => {
    const leaf = { "$ref": "kept at depth limit" };
    expect(gemini.sanitizeFunctionResponseResult(leaf, 32)).toBe(leaf);
    const result = gemini.sanitizeFunctionResponseResult({ "$ref": "rewrite", _ref: "legal", definitions: null });
    expect(result).toEqual({ _ref: "legal", _ref_2: "rewrite", _definitions: null });
    expect(Object.getPrototypeOf(result)).toBeNull();
    const request = { contents: [{ role: "user", parts: [{ functionResponse: { name: "a" } }, { text: "after" }] }] };
    expect(gemini.applyGemini4RequestRules(request, "gemini-2.5-pro")).toBe(request);
    expect(gemini.geminiCliOutputText({ output: "text", error: "keep" })).toBeNull();
  });
});
