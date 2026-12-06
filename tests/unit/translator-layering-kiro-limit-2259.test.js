/**
 * Layering guard for the Kiro output-ceiling validator.
 *
 * `validateKiroOutputLimit` lives in
 * `open-sse/translator/concerns/kiroOutputLimit.js`, so the Claude → Kiro
 * request translator no longer imports a sibling request module. The original
 * module keeps a re-export, so every existing importer keeps working and the
 * accept/reject behaviour plus the error text are unchanged for every input.
 */
import { readFileSync } from "node:fs";
import { dirname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import "../translator/registerAll.js";
import { validateKiroOutputLimit } from "../../open-sse/translator/concerns/kiroOutputLimit.js";
import { validateKiroOutputLimit as reExportedValidator } from "../../open-sse/translator/request/openai-to-kiro.js";
import { claudeToKiroRequest } from "../../open-sse/translator/request/claude-to-kiro.js";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const requestDir = resolve(repoRoot, "open-sse/translator/request");
const claudeToKiroPath = resolve(requestDir, "claude-to-kiro.js");
const openaiToKiroPath = resolve(requestDir, "openai-to-kiro.js");
const concernsPath = resolve(repoRoot, "open-sse/translator/concerns/kiroOutputLimit.js");

// Static import/re-export, side-effect import, dynamic import() and require().
const SPECIFIER = /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)["']([^"']+)["']/g;

function specifiers(filePath) {
  return [...readFileSync(filePath, "utf8").matchAll(SPECIFIER)].map(([, specifier]) => specifier);
}

/** Relative specifiers in `filePath` that resolve back into `open-sse/translator/request/`. */
function siblingRequestImports(filePath) {
  return specifiers(filePath)
    .filter((specifier) => specifier.startsWith("."))
    .map((specifier) => resolve(dirname(filePath), specifier))
    .filter((target) => target.startsWith(requestDir + sep));
}

const REJECTED = [
  {
    body: { max_tokens: 100 },
    message: "Kiro cannot enforce max_tokens output ceilings; omit the limit or choose a provider that supports it.",
  },
  {
    body: { max_completion_tokens: 100 },
    message: "Kiro cannot enforce max_completion_tokens output ceilings; omit the limit or choose a provider that supports it.",
  },
  {
    body: { max_tokens: 100, max_completion_tokens: 200 },
    message: "Kiro cannot enforce max_tokens output ceilings; omit the limit or choose a provider that supports it.",
  },
  {
    body: { max_tokens: null, max_completion_tokens: 200 },
    message: "Kiro cannot enforce max_completion_tokens output ceilings; omit the limit or choose a provider that supports it.",
  },
  { body: { max_tokens: 0 }, message: "max_tokens must be a finite positive integer." },
  { body: { max_tokens: -5 }, message: "max_tokens must be a finite positive integer." },
  { body: { max_tokens: 1.5 }, message: "max_tokens must be a finite positive integer." },
  { body: { max_tokens: "100" }, message: "max_tokens must be a finite positive integer." },
  { body: { max_tokens: Infinity }, message: "max_tokens must be a finite positive integer." },
  { body: { max_tokens: NaN }, message: "max_tokens must be a finite positive integer." },
  { body: { max_completion_tokens: 0 }, message: "max_completion_tokens must be a finite positive integer." },
  { body: { max_completion_tokens: -1 }, message: "max_completion_tokens must be a finite positive integer." },
];

const ACCEPTED = [
  {},
  { max_tokens: null },
  { max_completion_tokens: null },
  { max_tokens: undefined },
  { max_tokens: null, max_completion_tokens: null },
  { messages: [{ role: "user", content: "hi" }] },
];

function captureRejection(validator, body) {
  try {
    validator(body);
    return null;
  } catch (error) {
    return { message: error.message, statusCode: error.statusCode, name: error.name };
  }
}

describe("translator layering: Kiro output-limit validator", () => {
  it("keeps the Claude to Kiro translator free of sibling request-module imports", () => {
    expect(siblingRequestImports(claudeToKiroPath)).toEqual([]);
    expect(specifiers(claudeToKiroPath)).toContain("../concerns/kiroOutputLimit.js");
  });

  it("keeps the implementation in the concerns module and re-exports it from the original module", () => {
    expect(readFileSync(concernsPath, "utf8")).toContain("export function validateKiroOutputLimit");
    expect(readFileSync(openaiToKiroPath, "utf8")).not.toContain("Kiro cannot enforce");
    expect(readFileSync(openaiToKiroPath, "utf8")).toContain("../concerns/kiroOutputLimit.js");
    expect(reExportedValidator).toBe(validateKiroOutputLimit);
  });

  it("accepts requests without an explicit output ceiling", () => {
    for (const body of ACCEPTED) {
      expect(captureRejection(validateKiroOutputLimit, body)).toBeNull();
      expect(captureRejection(reExportedValidator, body)).toBeNull();
    }
  });

  it("rejects explicit output ceilings with the unchanged message and status", () => {
    for (const { body, message } of REJECTED) {
      const fromConcerns = captureRejection(validateKiroOutputLimit, body);
      const fromRequestModule = captureRejection(reExportedValidator, body);

      expect(fromConcerns).toEqual({ message, statusCode: 400, name: "Error" });
      expect(fromRequestModule).toEqual(fromConcerns);
    }
  });

  it("still rejects an explicit ceiling on the direct Claude to Kiro route", () => {
    const body = { messages: [{ role: "user", content: "hi" }], max_tokens: 100 };

    expect(() => claudeToKiroRequest("claude-sonnet-4.5", body, false, {})).toThrow(
      "Kiro cannot enforce max_tokens output ceilings; omit the limit or choose a provider that supports it.",
    );
    try {
      claudeToKiroRequest("claude-sonnet-4.5", body, false, {});
      throw new Error("expected the output ceiling to be rejected");
    } catch (error) {
      expect(error.statusCode).toBe(400);
    }
  });
});
