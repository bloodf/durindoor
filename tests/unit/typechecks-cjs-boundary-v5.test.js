import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * The CommonJS predicates live in open-sse; src/shared/utils/typeChecks.cjs only
 * re-exports them. Everything below loads from a private copy of just the three
 * files involved, so nothing can resolve back into the checkout and no service
 * or provider code is loaded.
 */
const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const CORE = "open-sse/utils/typeChecks.cjs";
const SHIM = "src/shared/utils/typeChecks.cjs";
const SLOTS = "open-sse/handlers/nativeModelSlots.cjs";
const CONSUMERS = [
  "open-sse/executors/cursor.js",
  SLOTS,
  "open-sse/handlers/nativeRealtimeRelay.js",
  "open-sse/handlers/realtimeCore.js",
];
const PREDICATES = [
  "isString", "isNumber", "isBoolean", "isFunction", "isObject",
  "isUndefined", "isSymbol", "isBigInt", "isBrowser", "runtimeTypeName",
];

let staged;
let stagedRequire;

function stage(files) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "typechecks-boundary-")));
  fs.writeFileSync(path.join(dir, "package.json"), "{}");
  for (const file of files) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.copyFileSync(path.join(ROOT, file), path.join(dir, file));
  }
  return dir;
}

beforeAll(() => {
  staged = stage([CORE, SHIM, SLOTS]);
  stagedRequire = createRequire(path.join(staged, "package.json"));
});

afterAll(() => {
  fs.rmSync(staged, { recursive: true, force: true });
});

describe("CommonJS predicate boundary in a copied package", () => {
  it("points every core CommonJS consumer at the core helper", () => {
    for (const file of CONSUMERS) {
      const source = fs.readFileSync(path.join(ROOT, file), "utf8");
      expect(source, file).toContain('require("../utils/typeChecks.cjs")');
      expect(source, file).not.toContain("src/shared/utils/typeChecks.cjs");
      const resolved = createRequire(path.join(ROOT, file)).resolve("../utils/typeChecks.cjs");
      expect(resolved, file).toBe(path.join(ROOT, CORE));
    }
  });

  it("resolves the compatibility path to the copied core module", () => {
    const shim = stagedRequire(`./${SHIM}`);
    const core = stagedRequire(`./${CORE}`);

    expect(shim).toBe(core);
    expect(Object.keys(core).sort()).toEqual([...PREDICATES].sort());
    for (const name of PREDICATES) expect(shim[name], name).toBe(core[name]);
    expect(stagedRequire.cache[path.join(staged, SHIM)].children.map((child) => child.id))
      .toEqual([path.join(staged, CORE)]);
  });

  it("resolves the model-slot import inside the copied core", () => {
    stagedRequire(`./${SLOTS}`);

    expect(stagedRequire.cache[path.join(staged, SLOTS)].children.map((child) => child.id))
      .toEqual([path.join(staged, CORE)]);
  });

  it("cannot load the compatibility path without the core helper", () => {
    const incomplete = stage([SHIM]);
    try {
      const load = createRequire(path.join(incomplete, "package.json"));
      expect(() => load(`./${SHIM}`)).toThrow(/Cannot find module.*open-sse/);
    } finally {
      fs.rmSync(incomplete, { recursive: true, force: true });
    }
  });

  it("keeps the predicate edge cases", () => {
    const checks = stagedRequire(`./${CORE}`);

    expect(checks.isString("")).toBe(true);
    expect(checks.isString(new String("boxed"))).toBe(false);
    expect(checks.isNumber(NaN)).toBe(true);
    expect(checks.isNumber(Infinity)).toBe(true);
    expect(checks.isNumber(new Number(1))).toBe(false);
    expect(checks.isBoolean(false)).toBe(true);
    expect(checks.isBoolean(new Boolean(false))).toBe(false);
    for (const fn of [() => {}, async () => {}, function* () {}, async function* () {}, class Shape {}]) {
      expect(checks.isFunction(fn)).toBe(true);
      expect(checks.isObject(fn)).toBe(false);
    }
    for (const value of [null, [], {}, new Date(0), new String("boxed")]) {
      expect(checks.isObject(value)).toBe(true);
    }
    expect(checks.isObject("text")).toBe(false);
    expect(checks.isUndefined(undefined)).toBe(true);
    expect(checks.isUndefined(null)).toBe(false);
    expect(checks.isSymbol(Symbol("s"))).toBe(true);
    expect(checks.isBigInt(1n)).toBe(true);
    expect(checks.isBrowser()).toBe(!(globalThis.window === undefined));
    expect(
      [null, [], "a", 1, true, () => {}, Symbol("s"), 1n, undefined, {}].map(checks.runtimeTypeName)
    ).toEqual(["object", "array", "string", "number", "boolean", "function", "symbol", "bigint", "undefined", "object"]);
  });

  it("collects real native model slots from the copied core", () => {
    const { collectNativeModelSlots } = stagedRequire(`./${SLOTS}`);
    const body = {
      model: "primary",
      tools: [
        { type: "advisor_1", model: "advisor" },
        { type: "function", model: "ignored", input_schema: { model: "ignored" } },
      ],
      messages: [{ model: "ignored" }],
      session: { type: "transcription", audio: { input: { transcription: { model: "transcribe" } } } },
    };
    const slots = collectNativeModelSlots(body);

    expect(slots.map(({ path: slotPath, primary }) => [slotPath.join("."), primary])).toEqual([
      ["model", true],
      ["session.audio.input.transcription.model", true],
      ["tools.0.model", false],
    ]);
    expect(slots[0].holder).toBe(body);
    expect(slots[2].holder).toBe(body.tools[0]);

    const batch = { requests: [{ params: { model: "batched" } }] };
    expect(collectNativeModelSlots(batch, "batches").map((slot) => slot.path.join("."))).toEqual(["requests.0.params.model"]);

    expect(collectNativeModelSlots(null)).toEqual([]);
    expect(collectNativeModelSlots("text")).toEqual([]);
    expect(collectNativeModelSlots({ model: new String("boxed") })).toEqual([]);
    expect(() => collectNativeModelSlots({ tools: {} })).toThrow(TypeError);
    expect(() => collectNativeModelSlots({ requests: {} }, "batches")).toThrow(TypeError);
  });
});
