import { describe, expect, it } from "vitest";
import { normalizeConnectionProxyInput } from "../../src/lib/providers/connectionProxyInput.js";

describe("normalizeConnectionProxyInput (#2314)", () => {
  it("reports no proxy field when none is sent, with stored-safe defaults", () => {
    const result = normalizeConnectionProxyInput({ name: "label only" });

    expect(result.hasAnyProxyField).toBe(false);
    expect(result.error).toBeUndefined();
    expect(result.connectionProxyEnabled).toBe(false);
    expect(result.connectionProxyUrl).toBe("");
    expect(result.connectionNoProxy).toBe("");
  });

  it("treats an empty body the same as one with no proxy field", () => {
    expect(normalizeConnectionProxyInput().hasAnyProxyField).toBe(false);
    expect(normalizeConnectionProxyInput({}).hasAnyProxyField).toBe(false);
  });

  it("flags a proxy field as present even when its value is false", () => {
    const result = normalizeConnectionProxyInput({ connectionProxyEnabled: false });

    expect(result.hasAnyProxyField).toBe(true);
    expect(result.connectionProxyEnabled).toBe(false);
  });

  it("returns the existing error when enabled without a URL", () => {
    const result = normalizeConnectionProxyInput({
      connectionProxyEnabled: true,
      connectionProxyUrl: "   ",
    });

    expect(result.hasAnyProxyField).toBe(true);
    expect(result.error).toBe("Connection proxy URL is required when connection proxy is enabled");
    expect(result.connectionProxyUrl).toBeUndefined();
  });

  it("trims the URL and the no-proxy list", () => {
    const result = normalizeConnectionProxyInput({
      connectionProxyEnabled: true,
      connectionProxyUrl: "  http://proxy.internal:3128  ",
      connectionNoProxy: "  localhost,127.0.0.1  ",
    });

    expect(result).toEqual({
      hasAnyProxyField: true,
      connectionProxyEnabled: true,
      connectionProxyUrl: "http://proxy.internal:3128",
      connectionNoProxy: "localhost,127.0.0.1",
    });
  });

  it("coerces non-string URL and no-proxy values to empty strings", () => {
    const result = normalizeConnectionProxyInput({
      connectionProxyEnabled: false,
      connectionProxyUrl: 8080,
      connectionNoProxy: ["localhost"],
    });

    expect(result.connectionProxyUrl).toBe("");
    expect(result.connectionNoProxy).toBe("");
    expect(result.connectionProxyEnabled).toBe(false);
  });

  it("only treats a strict true as enabled", () => {
    const result = normalizeConnectionProxyInput({
      connectionProxyEnabled: "true",
      connectionProxyUrl: "http://proxy.internal:3128",
    });

    expect(result.connectionProxyEnabled).toBe(false);
    expect(result.error).toBeUndefined();
  });
});
