import { afterEach, describe, expect, it } from "vitest";
import * as canonical from "../../open-sse/utils/typeChecks.js";
import * as compat from "../../src/shared/utils/typeChecks.js";

const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");

afterEach(() => {
  if (originalWindow) Object.defineProperty(globalThis, "window", originalWindow);
  else delete globalThis.window;
});

describe("pure type checks layer", () => {
  it("preserves the complete named export surface and function identities", () => {
    const names = ["isBigInt", "isBoolean", "isBrowser", "isFunction", "isNumber", "isObject", "isRecord", "isString", "isSymbol", "isUndefined", "runtimeTypeName"];
    expect(Object.keys(canonical).sort()).toEqual(names);
    expect(Object.keys(compat).sort()).toEqual(names);
    for (const name of names) expect(compat[name]).toBe(canonical[name]);
  });

  it("distinguishes primitive and boxed values while retaining tag semantics", () => {
    for (const [predicate, primitive, boxed] of [
      [canonical.isString, "x", new String("x")],
      [canonical.isNumber, NaN, new Number(1)],
      [canonical.isBoolean, false, new Boolean(false)],
    ]) {
      expect(predicate(primitive)).toBe(true);
      expect(predicate(boxed)).toBe(false);
      expect(canonical.isObject(boxed)).toBe(true);
    }
    expect(canonical.isNumber(Infinity)).toBe(true);
    expect(canonical.isSymbol(Symbol())).toBe(true);
    expect(canonical.isSymbol(Object(Symbol()))).toBe(true);
    expect(canonical.isBigInt(1n)).toBe(true);
    expect(canonical.isBigInt(Object(1n))).toBe(true);
    expect(canonical.isUndefined(undefined)).toBe(true);
    expect(canonical.isUndefined(null)).toBe(false);
    expect(canonical.runtimeTypeName(Object(Symbol()))).toBe("symbol");
    expect(canonical.runtimeTypeName(Object(1n))).toBe("bigint");
  });

  it("handles null, arrays, records and function variants", () => {
    expect(canonical.isObject(null)).toBe(true);
    expect(canonical.isRecord(null)).toBe(false);
    expect(canonical.isObject([])).toBe(true);
    expect(canonical.isRecord([])).toBe(false);
    expect(canonical.isRecord({})).toBe(true);
    expect(canonical.runtimeTypeName(null)).toBe("object");
    expect(canonical.runtimeTypeName([])).toBe("array");
    for (const fn of [() => {}, async () => {}, function* () {}, async function* () {}]) {
      expect(canonical.isFunction(fn)).toBe(true);
      expect(canonical.isObject(fn)).toBe(false);
      expect(canonical.runtimeTypeName(fn)).toBe("function");
    }
  });

  it("detects browser presence through globalThis, including SSR", () => {
    delete globalThis.window;
    expect(canonical.isBrowser()).toBe(false);
    globalThis.window = {};
    expect(compat.isBrowser()).toBe(true);
    globalThis.window = undefined;
    expect(canonical.isBrowser()).toBe(false);
    globalThis.window = null;
    expect(compat.isBrowser()).toBe(true);
  });
});
