import { describe, it, expect } from "vitest";
import "../translator/registerAll.js";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, relative, resolve, sep } from "node:path";
import { claudeDocumentToOpenAIPart } from "../../open-sse/translator/concerns/claudeDocument.js";
import { claudeDocumentToOpenAIPart as claudeDocumentToOpenAIPartReExport } from "../../open-sse/translator/request/claude-to-openai.js";
import { claudeToGeminiRequest } from "../../open-sse/translator/request/claude-to-gemini.js";

// Layering: the Claude document converter is a shared concern, so no module in
// translator/request/ may import a sibling request module to reach it.
const REQUEST_DIR = fileURLToPath(new URL("../../open-sse/translator/request/", import.meta.url));
const GEMINI_REQUEST_PATH = fileURLToPath(new URL("../../open-sse/translator/request/claude-to-gemini.js", import.meta.url));

function relativeImportsOf(filePath) {
  const source = readFileSync(filePath, "utf8");
  const specifiers = [];
  for (const match of source.matchAll(/\bfrom\s*["'](\.[^"']*)["']/g)) specifiers.push(match[1]);
  for (const match of source.matchAll(/\bimport\s*\(?\s*["'](\.[^"']*)["']/g)) specifiers.push(match[1]);
  return specifiers;
}

// True when the resolved specifier lands inside translator/request/.
function importsSiblingRequestModule(filePath) {
  const base = dirname(filePath);
  return relativeImportsOf(filePath).filter((specifier) => {
    const target = resolve(base, specifier);
    const rel = relative(REQUEST_DIR, target);
    return rel !== "" && !rel.startsWith("..") && !rel.startsWith(sep) || rel === "";
  });
}

// Golden outputs captured from the pre-move implementation. Every case pins the
// exact shape the helper produced before the extraction.
const CASES = [
  ["text source", { type: "document", source: { type: "text", data: "hello world" } },
    { type: "text", text: "hello world" }],
  ["text source with a title", { type: "document", title: "Report", source: { type: "text", data: "hello world" } },
    { type: "text", text: "[Report]\nhello world" }],
  ["text source with an empty title", { type: "document", title: "", source: { type: "text", data: "hello world" } },
    { type: "text", text: "hello world" }],
  ["text source with a non-string title", { type: "document", title: 42, source: { type: "text", data: "hello world" } },
    { type: "text", text: "[42]\nhello world" }],
  ["text source with unicode content", { type: "document", title: "Ünïcødé", source: { type: "text", data: "héllo → 🌍" } },
    { type: "text", text: "[Ünïcødé]\nhéllo → 🌍" }],
  ["url source", { type: "document", source: { type: "url", url: "https://example.com/a.pdf" } },
    { type: "text", text: "[Document] https://example.com/a.pdf" }],
  ["url source over http", { type: "document", source: { type: "url", url: "http://example.com/a.pdf" } },
    { type: "text", text: "[Document] http://example.com/a.pdf" }],
  ["url source with a title", { type: "document", title: "Doc", source: { type: "url", url: "https://example.com/a.pdf" } },
    { type: "text", text: "[Document: Doc] https://example.com/a.pdf" }],
  ["base64 pdf source", { type: "document", source: { type: "base64", media_type: "application/pdf", data: "aGVsbG8=" } },
    { type: "file", file: { file_data: "data:application/pdf;base64,aGVsbG8=" } }],
  ["base64 pdf source without a media type", { type: "document", source: { type: "base64", data: "aGVsbG8=" } },
    { type: "file", file: { file_data: "data:application/pdf;base64,aGVsbG8=" } }],
  ["base64 pdf source with a title", { type: "document", title: "f.pdf", source: { type: "base64", media_type: "application/pdf", data: "aGVsbG8=" } },
    { type: "file", file: { file_data: "data:application/pdf;base64,aGVsbG8=", filename: "f.pdf" } }],
  ["base64 pdf source with a non-string title", { type: "document", title: 7, source: { type: "base64", media_type: "application/pdf", data: "aGVsbG8=" } },
    { type: "file", file: { file_data: "data:application/pdf;base64,aGVsbG8=" } }],
  ["base64 pdf source with padding", { type: "document", source: { type: "base64", media_type: "application/pdf", data: "aGVsbG8gd29ybGQ=" } },
    { type: "file", file: { file_data: "data:application/pdf;base64,aGVsbG8gd29ybGQ=" } }]
];

const REJECTED_CASES = [
  ["empty text data", { type: "document", source: { type: "text", data: "" } }],
  ["non-string text data", { type: "document", source: { type: "text", data: 123 } }],
  ["non-string url", { type: "document", source: { type: "url", url: 42 } }],
  ["non-http url scheme", { type: "document", source: { type: "url", url: "ftp://example.com/a.pdf" } }],
  ["empty url", { type: "document", source: { type: "url", url: "" } }],
  ["non-pdf media type", { type: "document", source: { type: "base64", media_type: "image/png", data: "aGVsbG8=" } }],
  ["invalid base64 characters", { type: "document", source: { type: "base64", media_type: "application/pdf", data: "not!base64" } }],
  ["empty base64 data", { type: "document", source: { type: "base64", media_type: "application/pdf", data: "" } }],
  ["non-string base64 data", { type: "document", source: { type: "base64", media_type: "application/pdf", data: 5 } }],
  ["truncated base64 data", { type: "document", source: { type: "base64", media_type: "application/pdf", data: "a" } }],
  ["unsupported source type", { type: "document", source: { type: "image", data: "x" } }],
  ["missing source", { type: "document" }],
  ["null source", { type: "document", source: null }],
  ["missing source key", {}]
];

describe("translator layering: Claude document concern (#2259)", () => {
  it("keeps claude-to-gemini.js free of sibling request-module imports", () => {
    expect(importsSiblingRequestModule(GEMINI_REQUEST_PATH)).toEqual([]);
    // The helper now comes from the shared concern, not a sibling request file.
    expect(relativeImportsOf(GEMINI_REQUEST_PATH)).toContain("../concerns/claudeDocument.js");
  });

  it("re-exports the helper from its original module", () => {
    expect(claudeDocumentToOpenAIPartReExport).toBe(claudeDocumentToOpenAIPart);
  });

  it.each(CASES)("keeps the output for a %s", (_name, block, expected) => {
    expect(claudeDocumentToOpenAIPart(block)).toEqual(expected);
  });

  it.each(REJECTED_CASES)("keeps rejecting a %s", (_name, block) => {
    expect(claudeDocumentToOpenAIPart(block)).toBeUndefined();
  });

  it("still converts a Claude document into a Gemini part", () => {
    const result = claudeToGeminiRequest("gemini-2.5-pro", {
      messages: [{
        role: "user",
        content: [{ type: "document", source: { type: "text", data: "hello world" } }]
      }]
    }, false);
    expect(result.contents[0].parts).toEqual([{ text: "hello world" }]);
  });

  it("still converts a Claude PDF document into Gemini inline data", () => {
    const result = claudeToGeminiRequest("gemini-2.5-pro", {
      messages: [{
        role: "user",
        content: [{ type: "document", source: { type: "base64", media_type: "application/pdf", data: "aGVsbG8=" } }]
      }]
    }, false);
    expect(result.contents[0].parts).toEqual([{ inlineData: { mimeType: "application/pdf", data: "aGVsbG8=" } }]);
  });
});
