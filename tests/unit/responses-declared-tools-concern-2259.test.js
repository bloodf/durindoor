/**
 * Issue #2259: declared-tool helpers live in concerns/toolCall/declaredTools.js.
 * formats/responsesApi.js keeps re-exporting the public ones so existing
 * importers keep working unchanged.
 */
import { describe, it, expect, vi } from "vitest";
import {
  buildDeclaredToolTypes,
  resolveDeclaredCustom,
  coerceResponsesArguments,
} from "../../open-sse/translator/concerns/toolCall/declaredTools.js";
import * as responsesApi from "../../open-sse/translator/formats/responsesApi.js";

describe("declared tools concern (#2259)", () => {
  it("registers namespace custom subtools under the dotted name as custom", () => {
    const declared = buildDeclaredToolTypes([
      {
        type: "namespace",
        name: "browser",
        tools: [
          { type: "custom", name: "click" },
          { type: "function", name: "ignored" },
        ],
      },
    ]);

    expect(declared.get("browser.click")).toBe("custom");
    expect(declared.has("browser.ignored")).toBe(false);
    expect(resolveDeclaredCustom(declared, "browser.click")).toBe(true);
  });

  it("resolves a padded tool name to its trimmed declaration", () => {
    const declared = buildDeclaredToolTypes([{ type: "custom", name: "  exec_tool  " }]);

    expect(resolveDeclaredCustom(declared, "exec_tool")).toBe(true);
    expect(resolveDeclaredCustom(declared, "  exec_tool ")).toBe(true);
    expect(resolveDeclaredCustom(declared, "missing")).toBeUndefined();
  });

  it("wraps non-JSON text from a declared custom tool as { input }", () => {
    const raw = "*** Begin Patch\n*** End Patch";
    const out = coerceResponsesArguments(raw, "freeform", true);

    expect(JSON.parse(out)).toEqual({ input: raw });
  });

  it("falls back to apply_patch legacy wrapping when the tool is undeclared", () => {
    const raw = "*** Begin Patch\n*** End Patch";

    expect(JSON.parse(coerceResponsesArguments(raw, "apply_patch", undefined))).toEqual({ input: raw });
    expect(JSON.parse(coerceResponsesArguments(raw, "apply_patch", true))).toEqual({ input: raw });
  });

  it("does not apply the apply_patch fallback when apply_patch is declared as a function", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      expect(coerceResponsesArguments("not json", "apply_patch", false)).toBe("{}");
    } finally {
      warn.mockRestore();
    }
  });

  it("re-exports the same function objects from formats/responsesApi.js", () => {
    expect(responsesApi.buildDeclaredToolTypes).toBe(buildDeclaredToolTypes);
    expect(responsesApi.resolveDeclaredCustom).toBe(resolveDeclaredCustom);
    expect(responsesApi.coerceResponsesArguments).toBe(coerceResponsesArguments);
  });
});
