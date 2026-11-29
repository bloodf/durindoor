import { describe, it, expect } from "vitest";
import { CUSTOM_HEADER_MASK } from "../../open-sse/config/customHeaders.js";
import { supportsCustomHeaders, isDenylistedHeader, validateCustomHeader, normalizeCustomHeaders, resolveCustomHeadersForSave, maskCustomHeaders, toMaskedNode, applyHeaderList, applyCustomHeaders, maskCustomHeaderValues } from "../../open-sse/utils/customHeaders.js";

describe("compatible custom header helpers", () => {
  it("normalizes object input and enforces literal boundaries", () => {
    expect(normalizeCustomHeaders({ " X-A ": " value ", Blank: null })).toEqual({ headers: [{ name: "X-A", value: "value" }, { name: "Blank", value: "" }] });
    expect(normalizeCustomHeaders([{ name: " ", value: "ignored" }])).toEqual({ headers: [] });
    expect(normalizeCustomHeaders(Array.from({ length: 20 }, (_, i) => ({ name: `x-${i}`, value: "a" }))).headers).toHaveLength(20);
    expect(normalizeCustomHeaders(Array.from({ length: 21 }, (_, i) => ({ name: `x-${i}`, value: "a" }))).error).toBeTruthy();
    expect(validateCustomHeader("a".repeat(256), "v".repeat(4096))).toBeNull();
    expect(validateCustomHeader("a".repeat(257), "v")).toBeTruthy();
    expect(validateCustomHeader("a", "v".repeat(4097))).toBeTruthy();
    expect(normalizeCustomHeaders([{ name: "X-a", value: "a" }, { name: "x-A", value: "b" }]).error).toBeTruthy();
    expect(isDenylistedHeader("HOST")).toBe(true);
    for (const value of ["a\rb", "a\nb", "a\0b", "\u2022", 3]) expect(validateCustomHeader("x", value)).toBeTruthy();
    expect(validateCustomHeader("bad name", "value")).toBeTruthy();
    expect(normalizeCustomHeaders([{ name: "x", value: "secret\n" }]).error).toBeTruthy();
  });
  it("preserves or clears values and resolves masks only by the same name", () => {
    const stored = [{ name: " X-Key ", value: "secret" }, { name: "Empty", value: "" }];
    expect(resolveCustomHeadersForSave(undefined, stored)).toEqual({ headers: stored });
    expect(resolveCustomHeadersForSave([], stored)).toEqual({ headers: [] });
    expect(resolveCustomHeadersForSave([{ name: "x-key", value: CUSTOM_HEADER_MASK }], stored)).toEqual({ headers: [{ name: "x-key", value: "secret" }] });
    expect(resolveCustomHeadersForSave([{ name: "other", value: CUSTOM_HEADER_MASK }], stored).error).toBeTruthy();
    expect(resolveCustomHeadersForSave([{ name: "x-key", value: CUSTOM_HEADER_MASK }]).error).toBeTruthy();
    expect(maskCustomHeaders(stored)).toEqual([{ name: " X-Key ", value: CUSTOM_HEADER_MASK }, { name: "Empty", value: "" }]);
    expect(toMaskedNode({ customHeaders: stored }).customHeaders[0].value).toBe(CUSTOM_HEADER_MASK);
  });
  it("applies selected keys without mutation and preserves built-in defaults", () => {
    const base = { authorization: "Bearer default", Authorization: "other", Other: "yes" };
    const list = [{ name: "Authorization", value: "Bearer {{API_KEY}}" }];
    expect(applyCustomHeaders(base, list, { apiKey: "one", accessToken: "wrong" }, "openai-compatible-node")).toEqual({ Authorization: "Bearer one", Other: "yes" });
    expect(applyCustomHeaders(base, list, { apiKey: "two" }, "anthropic-compatible-node").Authorization).toBe("Bearer two");
    expect(base.authorization).toBe("Bearer default");
    expect(list[0].value).toBe("Bearer {{API_KEY}}");
    expect(applyCustomHeaders(base, list, {}, "openai")).toBe(base);
    expect(supportsCustomHeaders("custom-embedding-node")).toBe(false);
    expect(supportsCustomHeaders("openai-compatible-")).toBe(false);
    expect(applyHeaderList(base, [{ name: "AUTHORIZATION", value: "" }], {})).toEqual({ Other: "yes" });
    expect(applyHeaderList(base, [{ name: "X-Literal", value: "yes" }], {}).authorization).toBe("Bearer default");
    expect(() => applyHeaderList(base, list, { accessToken: "wrong" })).toThrow("Custom header requires a valid selected API key");
    for (const apiKey of ["bad\nkey", "bad\0key", "\u2022", "x".repeat(4097)]) expect(() => applyHeaderList(base, list, { apiKey })).toThrow("Invalid expanded custom header value");
  });
  it("masks raw and expanded values even under neutral names, without matching empty values", () => {
    const list = [{ name: "X-Key", value: "{{API_KEY}}" }, { name: "Remove", value: "" }];
    const headers = { "x-key": "k", Echo: "prefix k suffix", Raw: "{{API_KEY}}", Remove: "unrelated", Safe: "value" };
    expect(maskCustomHeaderValues(headers, list)).toEqual({ "x-key": CUSTOM_HEADER_MASK, Echo: CUSTOM_HEADER_MASK, Raw: CUSTOM_HEADER_MASK, Remove: "unrelated", Safe: "value" });
    expect(headers.Echo).toBe("prefix k suffix");
  });
});
