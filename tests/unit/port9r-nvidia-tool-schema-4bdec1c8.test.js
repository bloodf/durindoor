import { describe, expect, it } from "vitest";
import { stripUnsupportedParams } from "../../open-sse/translator/concerns/paramSupport.js";

const bodyWith = (parameters) => ({ tools: [{ type: "function", function: { name: "lookup", parameters } }] });

describe("NVIDIA NIM request compatibility (9Router 4bdec1c827)", () => {
  it("normalizes numeric constraints only in schema positions", () => {
    const schema = { type: "object", minProperties: "1", properties: {
      rows: { type: "array", maxItems: "12", items: { type: "number", minimum: "-2", multipleOf: "0.5" } },
      value: { anyOf: [{ type: "string", minLength: "2" }, { $ref: "#/$defs/amount" }] },
      minimum: { type: "string", default: "12" },
    }, $defs: { amount: { type: "number", maximum: "20" } },
    default: { minimum: "9", nested: { maxItems: "7" } }, examples: [{ minimum: "5" }],
    enum: [{ maxItems: "4" }], const: { maximum: "3" } };
    const body = bodyWith(schema);
    expect(stripUnsupportedParams("nvidia", "z-ai/glm-5.4", body)).toBe(body);
    expect(schema.minProperties).toBe(1);
    expect(schema.properties.rows.maxItems).toBe(12);
    expect(schema.properties.rows.items).toMatchObject({ minimum: -2, multipleOf: 0.5 });
    expect(schema.properties.value.anyOf[0].minLength).toBe(2);
    expect(schema.$defs.amount.maximum).toBe(20);
    expect(schema.properties.minimum.default).toBe("12");
    expect(schema.default).toEqual({ minimum: "9", nested: { maxItems: "7" } });
    expect(schema.examples).toEqual([{ minimum: "5" }]);
    expect(schema.enum).toEqual([{ maxItems: "4" }]);
    expect(schema.const).toEqual({ maximum: "3" });
  });

  it("leaves invalid values and draft-dependent exclusive constraints untouched", () => {
    const schema = { minimum: "", maximum: "Infinity", minItems: true, maxItems: "oops",
      minLength: 3, maxLength: null, exclusiveMinimum: true, exclusiveMaximum: "5" };
    const original = structuredClone(schema);
    stripUnsupportedParams("nvidia", "m", bodyWith(schema));
    expect(schema).toEqual(original);
  });

  it("keeps other providers untouched", () => {
    const body = { ...bodyWith({ maxItems: "12" }), thinking: { type: "enabled" } };
    const original = structuredClone(body);
    stripUnsupportedParams("openai", "gpt-4.1", body);
    expect(body).toEqual(original);
  });

  it("drops the unsupported thinking object only for NVIDIA MiniMax", () => {
    const minimax = { thinking: { type: "enabled" }, reasoning_effort: "high" };
    stripUnsupportedParams("nvidia", "minimaxai/minimax-m3.1-flash", minimax);
    expect(minimax).toEqual({ reasoning_effort: "high" });
    const glm = { thinking: { type: "enabled" } };
    stripUnsupportedParams("nvidia", "z-ai/glm-5.4", glm);
    expect(glm.thinking).toEqual({ type: "enabled" });
  });
});
