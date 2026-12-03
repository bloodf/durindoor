import { describe, expect, it } from "vitest";
import {
  decodeMessage,
  decodeField,
  decodeVarint,
  encodeField,
  encodeAgentValue,
  decodeAgentValue,
  encodeMcpToolDefinition,
  encodeMcpTools,
  decodeMcpArgs,
  encodeMcpResultSuccess,
  encodeMcpResultError,
  encodeMcpResultToolNotFound,
} from "../../open-sse/utils/cursorProtobuf.js";
import * as cursorProtobuf from "../../open-sse/utils/cursorProtobuf.js";
import {
  isAgentCapableRequest,
  buildAgentRunFrame,
} from "../../open-sse/executors/cursor.js";

// AgentService (agent.v1) codec tests — validate the production implementation
// in cursorProtobuf.js + the executor's frame builders. Pure round-trip, no network.
// Field numbers verified against Cursor's agent.proto (extracted via @oh-my-pi).

const LEN = 2;
// McpArgs.args map entry { field1: key, field2: Value }
const entry = (k, v) => Buffer.concat([
  Buffer.from(encodeField(2, LEN,
    Buffer.concat([Buffer.from(encodeField(1, LEN, k)), Buffer.from(encodeField(2, LEN, encodeAgentValue(v)))])
  )),
]);

describe("Cursor AgentService codec (cursorProtobuf.js)", () => {
  for (const [model, effort, key, value] of [
    ["gpt-5.2", "high", "reasoning", "high"],
    ["claude-4.6-opus", "minimal", "effort", "low"],
    // composer-2.5 ignores client effort since OmniRoute #20171; the -fast route still forwards it.
    ["claude-4.6-sonnet", "ultra", "effort", "max"],
  ]) {
    it(`forwards ${effort} as a RequestedModel parameter for ${model}`, () => {
      const frame = buildAgentRunFrame([{ role: "user", content: "hi" }], model, [], effort);
      const run = decodeMessage(decodeMessage(frame.subarray(5)).get(1)[0].value);
      const requested = decodeMessage(run.get(9)[0].value);
      const parameter = decodeMessage(requested.get(3)[0].value);
      expect(Buffer.from(parameter.get(1)[0].value).toString()).toBe(key);
      expect(Buffer.from(parameter.get(2)[0].value).toString()).toBe(value);
      expect(Buffer.from(requested.get(1)[0].value).toString()).toBe(model);
      expect(run.has(3)).toBe(true);
    });
  }
  for (const effort of [null, "none", ""]) {
    it(`does not invent a RequestedModel parameter for ${String(effort)}`, () => {
      const frame = buildAgentRunFrame([{ role: "user", content: "hi" }], "gpt-5.2", [], effort);
      const run = decodeMessage(decodeMessage(frame.subarray(5)).get(1)[0].value);
      expect(decodeMessage(run.get(9)[0].value).has(3)).toBe(false);
    });
  }
  describe("google.protobuf.Value round-trip", () => {
    const cases = [
      ["null", null],
      ["bool true", true],
      ["bool false", false],
      ["string", "hello"],
      ["integer", 42],
      ["float", 3.14],
      ["empty object", {}],
      ["flat object", { a: 1, b: "x", c: true }],
      ["nested object", { outer: { inner: [1, 2, "three"] } }],
      ["array of mixed", [1, "two", false, null]],
      ["deeply nested", { a: { b: { c: { d: 1 } } } }],
    ];
    for (const [label, value] of cases) {
      it(`encodes/decodes ${label}`, () => {
        expect(decodeAgentValue(encodeAgentValue(value))).toEqual(value);
      });
    }
  });

  describe("McpToolDefinition", () => {
    it("encodes name, description, input_schema (Value), provider, tool_name", () => {
      const schema = { type: "object", properties: { city: { type: "string" } }, required: ["city"] };
      const def = encodeMcpToolDefinition({ function: { name: "get_weather", description: "Get weather", parameters: schema } });
      const msg = decodeMessage(def);
      expect(Buffer.from(msg.get(1)[0].value).toString("utf8")).toBe("get_weather");
      expect(Buffer.from(msg.get(2)[0].value).toString("utf8")).toBe("Get weather");
      expect(Buffer.from(msg.get(4)[0].value).toString("utf8")).toBe("9router");
      expect(Buffer.from(msg.get(5)[0].value).toString("utf8")).toBe("get_weather");
      expect(decodeAgentValue(msg.get(3)[0].value)).toEqual(schema);
    });

    it("preserves nested JSON-schema types", () => {
      const schema = {
        type: "object",
        properties: {
          query: { type: "string", description: "search query" },
          opts: { type: "array", items: { type: "string" } },
        },
        required: ["query"],
      };
      const def = encodeMcpToolDefinition({ function: { name: "search", parameters: schema } });
      const msg = decodeMessage(def);
      expect(decodeAgentValue(msg.get(3)[0].value)).toEqual(schema);
    });

    it("accepts flat tool shape (no .function wrapper)", () => {
      const def = encodeMcpToolDefinition({ name: "noop", description: "d", inputSchema: { type: "object" } });
      const msg = decodeMessage(def);
      expect(Buffer.from(msg.get(1)[0].value).toString("utf8")).toBe("noop");
    });
  });

  describe("encodeMcpTools", () => {
    it("produces empty bytes for no tools", () => {
      expect(encodeMcpTools([]).length).toBe(0);
      expect(encodeMcpTools().length).toBe(0);
    });

    it("wraps multiple tool defs as repeated field 1", () => {
      const tools = [
        { function: { name: "get_weather", parameters: { type: "object" } } },
        { function: { name: "calculate", parameters: { type: "object" } } },
      ];
      const mcpTools = encodeMcpTools(tools);
      const inner = decodeMessage(mcpTools);
      expect(inner.get(1).length).toBe(2);
    });
  });

  describe("McpArgs decode", () => {
    it("decodes name, toolName, toolCallId, and typed args map", () => {
      const argsBytes = Buffer.concat([
        entry("city", "Hanoi"),
        entry("count", 5),
        entry("flag", true),
        entry("nested", { a: [1, 2] }),
      ]);
      const mcpArgs = Buffer.concat([
        Buffer.from(encodeField(1, LEN, "get_weather")),
        argsBytes,
        Buffer.from(encodeField(3, LEN, "call_abc")),
        Buffer.from(encodeField(5, LEN, "get_weather")),
      ]);
      const decoded = decodeMcpArgs(mcpArgs);
      expect(decoded.name).toBe("get_weather");
      expect(decoded.toolName).toBe("get_weather");
      expect(decoded.toolCallId).toBe("call_abc");
      expect(decoded.args).toEqual({ city: "Hanoi", count: 5, flag: true, nested: { a: [1, 2] } });
    });

    it("handles empty args map", () => {
      const mcpArgs = Buffer.concat([
        Buffer.from(encodeField(1, LEN, "noop")),
        Buffer.from(encodeField(5, LEN, "noop")),
      ]);
      expect(decodeMcpArgs(mcpArgs).args).toEqual({});
    });
  });

  describe("McpResult success", () => {
    it("builds success with single text content", () => {
      const bytes = encodeMcpResultSuccess({ textItems: ['{"temp":32}'], isError: false });
      const msg = decodeMessage(bytes); // McpResult level
      expect(msg.has(1)).toBe(true); // success variant
      const success = decodeMessage(msg.get(1)[0].value);
      expect(success.get(1).length).toBe(1);
      expect(success.get(2)[0].value).toBe(0); // is_error=false
      const item = decodeMessage(success.get(1)[0].value);
      const textContent = decodeMessage(item.get(1)[0].value);
      expect(Buffer.from(textContent.get(1)[0].value).toString("utf8")).toBe('{"temp":32}');
    });

    it("builds success with multiple text items", () => {
      const bytes = encodeMcpResultSuccess({ textItems: ["line1", "line2"] });
      const success = decodeMessage(decodeMessage(bytes).get(1)[0].value);
      expect(success.get(1).length).toBe(2);
    });

    it("marks is_error=true", () => {
      const bytes = encodeMcpResultSuccess({ textItems: ["fail"], isError: true });
      const success = decodeMessage(decodeMessage(bytes).get(1)[0].value);
      expect(success.get(2)[0].value).toBe(1);
    });
  });

  describe("McpResult image content", () => {
    it("builds image item with raw bytes + mime type", () => {
      const imgBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
      const bytes = encodeMcpResultSuccess({ imageItems: [{ data: imgBytes, mimeType: "image/png" }] });
      const success = decodeMessage(decodeMessage(bytes).get(1)[0].value);
      const item = decodeMessage(success.get(1)[0].value);
      expect(item.has(2)).toBe(true); // image variant
      const img = decodeMessage(item.get(2)[0].value);
      expect(Buffer.from(img.get(1)[0].value)).toEqual(Buffer.from(imgBytes));
      expect(Buffer.from(img.get(2)[0].value).toString("utf8")).toBe("image/png");
    });

    it("builds mixed text + image content", () => {
      const imgBytes = new Uint8Array([1, 2, 3]);
      const bytes = encodeMcpResultSuccess({ textItems: ["see image"], imageItems: [{ data: imgBytes, mimeType: "image/jpeg" }] });
      const success = decodeMessage(decodeMessage(bytes).get(1)[0].value);
      expect(success.get(1).length).toBe(2);
      expect(decodeMessage(success.get(1)[0].value).has(1)).toBe(true); // text
      expect(decodeMessage(success.get(1)[1].value).has(2)).toBe(true); // image
    });
  });

  describe("McpResult error / toolNotFound", () => {
    it("builds error result (field 2)", () => {
      const bytes = encodeMcpResultError("tool crashed");
      const msg = decodeMessage(bytes);
      expect(msg.has(2)).toBe(true);
      const err = decodeMessage(msg.get(2)[0].value);
      expect(Buffer.from(err.get(1)[0].value).toString("utf8")).toBe("tool crashed");
    });

    it("builds toolNotFound result (field 5)", () => {
      const bytes = encodeMcpResultToolNotFound("missing_tool");
      const msg = decodeMessage(bytes);
      expect(msg.has(5)).toBe(true);
      const tnf = decodeMessage(msg.get(5)[0].value);
      expect(Buffer.from(tnf.get(1)[0].value).toString("utf8")).toBe("missing_tool");
    });
  });

  // #2755: the shared decoder used to read a LEN length through the signed
  // 32-bit varint accumulator. A 5-byte length varint came back negative, the
  // field decoder moved the cursor backwards and decodeMessage re-read the same
  // bytes forever. Malformed input is now rejected deterministically.
  describe("malformed input rejection", () => {
    // Tag bytes are field number << 3 | wire type.
    const TAG_LEN_FIELD_1 = 0x0a;      // field 1, wire type 2 (LEN)
    const TAG_VARINT_FIELD_1 = 0x08;   // field 1, wire type 0 (VARINT)
    const TAG_FIXED64_FIELD_1 = 0x09;  // field 1, wire type 1 (FIXED64)
    const TAG_FIXED32_FIELD_1 = 0x0d;  // field 1, wire type 5 (FIXED32)

    /**
     * Assert that a decoder call rejects malformed input.
     *
     * The error name is asserted instead of an imported class so this
     * regression still fails with a readable assertion (rather than an import
     * error) when it runs against a revision without the hardened decoder.
     */
    const expectDecodeRejection = (fn) => {
      let error = null;
      try {
        fn();
      } catch (err) {
        error = err;
      }
      expect(error, "expected the decoder to reject malformed input").toBeInstanceOf(Error);
      expect(error.name).toBe("CursorProtobufDecodeError");
      expect(error).toBeInstanceOf(cursorProtobuf.CursorProtobufDecodeError);
      return error;
    };

    it("decodes a valid empty LEN field", () => {
      const msg = decodeMessage(Buffer.from([TAG_LEN_FIELD_1, 0x00]));
      expect(msg.has(1)).toBe(true);
      expect(msg.get(1)[0].value.length).toBe(0);

      const encoded = decodeMessage(Buffer.from(encodeField(1, LEN, "")));
      expect(encoded.has(1)).toBe(true);
      expect(encoded.get(1)[0].value.length).toBe(0);
    });

    it("decodes a valid message mixing LEN, VARINT and fixed-width fields", () => {
      const msg = decodeMessage(Buffer.from([
        TAG_LEN_FIELD_1, 0x02, 0x41, 0x42,    // field 1: LEN "AB"
        0x10, 0x07,                           // field 2: VARINT 7
        0x19, 1, 2, 3, 4, 5, 6, 7, 8,         // field 3: FIXED64
        0x25, 1, 2, 3, 4,                     // field 4: FIXED32
      ]));
      expect(Buffer.from(msg.get(1)[0].value).toString("utf8")).toBe("AB");
      expect(msg.get(2)[0].value).toBe(7);
      expect(msg.get(3)[0].value.length).toBe(8);
      expect(msg.get(4)[0].value.length).toBe(4);
    });

    it("keeps signed and 64-bit scalar varint semantics unchanged", () => {
      // The scalar path still folds the varint into the historical 32-bit
      // accumulator, so signed / 64-bit fields keep decoding exactly as before.
      expect(decodeVarint(Buffer.from([0xff, 0xff, 0xff, 0xff, 0x07]), 0)[0]).toBe(2147483647);
      expect(decodeVarint(Buffer.from([0x80, 0x80, 0x80, 0x80, 0x08]), 0)[0]).toBe(-2147483648);
      expect(decodeVarint(Buffer.from([0xff, 0xff, 0xff, 0xff, 0x0f]), 0)[0]).toBe(-1);
      expect(decodeVarint(Buffer.from([0x80, 0x80, 0x80, 0x80, 0x10]), 0)[0]).toBe(0);
      expect(decodeVarint(Buffer.from([
        0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x01,
      ]), 0)[0]).toBe(-1);
    });

    it("rejects a LEN length that overflows the signed 32-bit accumulator", () => {
      // 0x80 0x80 0x80 0x80 0x08 is a 5-byte length varint. The decoder used to
      // read it as -2147483648 and moved the cursor to -2147483642, so
      // decodeMessage re-read the same bytes forever. That byte pattern is
      // asserted through decodeField only: decodeMessage on it could not be
      // exercised safely against the unfixed decoder.
      const bytes = Buffer.from([TAG_LEN_FIELD_1, 0x80, 0x80, 0x80, 0x80, 0x08, 0x41, 0x42]);
      const error = expectDecodeRejection(() => decodeField(bytes, 0));
      expect(error.message).toMatch(/length/);
    });

    it("rejects a LEN length of 0xffffffff instead of rewinding one byte", () => {
      const bytes = Buffer.from([TAG_LEN_FIELD_1, 0xff, 0xff, 0xff, 0xff, 0x0f, 0x41, 0x42]);
      const error = expectDecodeRejection(() => decodeField(bytes, 0));
      expect(error.message).toMatch(/length/);
      expectDecodeRejection(() => decodeMessage(bytes));
    });

    it("rejects a LEN length larger than the remaining bytes", () => {
      const bytes = Buffer.from([TAG_LEN_FIELD_1, 0x10, 0x41, 0x42]);
      const error = expectDecodeRejection(() => decodeField(bytes, 0));
      expect(error.message).toMatch(/remaining bytes/);
      expectDecodeRejection(() => decodeMessage(bytes));
    });

    it("rejects an unterminated length varint", () => {
      const bytes = Buffer.from([TAG_LEN_FIELD_1, 0x80]);
      const error = expectDecodeRejection(() => decodeField(bytes, 0));
      expect(error.message).toMatch(/unterminated/);
      expectDecodeRejection(() => decodeMessage(bytes));
    });

    it("rejects missing, overlong and unsafe length varints in the corrected decoder", () => {
      const malformed = [
        [TAG_LEN_FIELD_1],
        [TAG_LEN_FIELD_1, ...Array(10).fill(0x80), 0x00],
        [TAG_LEN_FIELD_1, ...Array(7).fill(0x80), 0x10], // 2^53
        [TAG_LEN_FIELD_1, ...Array(9).fill(0xff), 0x02], // exceeds uint64
        [TAG_LEN_FIELD_1, 0x80, 0x80, 0x80, 0x80, 0x08, 0x41, 0x42],
      ];
      for (const input of malformed) {
        const bytes = Buffer.from(input);
        expectDecodeRejection(() => decodeField(bytes, 0));
        expectDecodeRejection(() => decodeMessage(bytes));
      }
      expect(decodeMessage(Buffer.alloc(0)).size).toBe(0);
    });

    it("rejects an unterminated scalar varint", () => {
      const bytes = Buffer.from([TAG_VARINT_FIELD_1, 0x80]);
      const error = expectDecodeRejection(() => decodeField(bytes, 0));
      expect(error.message).toMatch(/unterminated/);
      expectDecodeRejection(() => decodeMessage(bytes));
    });

    it("rejects a truncated fixed64 field", () => {
      const bytes = Buffer.from([TAG_FIXED64_FIELD_1, 0x01, 0x02]);
      const error = expectDecodeRejection(() => decodeField(bytes, 0));
      expect(error.message).toMatch(/fixed64/);
      expectDecodeRejection(() => decodeMessage(bytes));
    });

    it("rejects a truncated fixed32 field", () => {
      const bytes = Buffer.from([TAG_FIXED32_FIELD_1, 0x01, 0x02]);
      const error = expectDecodeRejection(() => decodeField(bytes, 0));
      expect(error.message).toMatch(/fixed32/);
      expectDecodeRejection(() => decodeMessage(bytes));
    });

    it("rejects an unsupported wire type", () => {
      const bytes = Buffer.from([0x0b]); // field 1, wire type 3 (START_GROUP)
      const error = expectDecodeRejection(() => decodeField(bytes, 0));
      expect(error.message).toMatch(/wire type/);
      expectDecodeRejection(() => decodeMessage(bytes));
    });

    it("never returns a decode cursor that does not advance", () => {
      const malformed = Buffer.from([TAG_LEN_FIELD_1, 0xff, 0xff, 0xff, 0xff, 0x0f, 0x41, 0x42]);
      expectDecodeRejection(() => decodeField(malformed, 0));

      const valid = Buffer.from([TAG_LEN_FIELD_1, 0x02, 0x41, 0x42, 0x10, 0x07]);
      let cursor = 0;
      while (cursor < valid.length) {
        const [, , , next] = decodeField(valid, cursor);
        expect(next).toBeGreaterThan(cursor);
        expect(next).toBeLessThanOrEqual(valid.length);
        cursor = next;
      }
    });
  });
});

describe("Cursor AgentService executor helpers (cursor.js)", () => {
  describe("isAgentCapableRequest", () => {
    it("accepts plain text content", () => {
      expect(isAgentCapableRequest({ messages: [{ role: "user", content: "hi" }] })).toBe(true);
    });

    it("accepts array text content", () => {
      expect(isAgentCapableRequest({ messages: [{ role: "user", content: [{ type: "text", text: "hi" }] }] })).toBe(true);
    });

    it("accepts request with tools declared", () => {
      expect(isAgentCapableRequest({ messages: [{ role: "user", content: "hi" }], tools: [{ function: { name: "t" } }] })).toBe(true);
    });

    it("accepts history with assistant tool_calls + tool results", () => {
      expect(isAgentCapableRequest({
        messages: [
          { role: "user", content: "weather?" },
          { role: "assistant", content: null, tool_calls: [{ id: "c1", type: "function", function: { name: "get_weather", arguments: "{}" } }] },
          { role: "tool", tool_call_id: "c1", content: "sunny" },
          { role: "user", content: "thanks" },
        ],
      })).toBe(true);
    });

    it("rejects non-text (image) content", () => {
      expect(isAgentCapableRequest({ messages: [{ role: "user", content: [{ type: "image_url" }] }] })).toBe(false);
    });

    it("rejects missing messages", () => {
      expect(isAgentCapableRequest({})).toBe(false);
      expect(isAgentCapableRequest(null)).toBe(false);
    });
  });

  describe("buildAgentRunFrame", () => {
    // buildAgentRunFrame returns a wrapped Connect-RPC frame (5-byte header + AgentClientMessage).
    const unwrap = (frame) => frame.subarray(5);

    it("encodes a text-only run request with system + model", () => {
      const frame = unwrap(buildAgentRunFrame(
        [{ role: "system", content: "be brief" }, { role: "user", content: "hi" }],
        "gpt-5.2",
      ));
      const clientMsg = decodeMessage(frame);
      expect(clientMsg.has(1)).toBe(true); // run_request
      const run = decodeMessage(clientMsg.get(1)[0].value);
      expect(run.has(2)).toBe(true); // action
      expect(run.has(9)).toBe(true); // requested_model
      // custom_system_prompt (field 8) makes AgentService return an empty turn.
      expect(run.has(8)).toBe(false);
      expect(run.has(3)).toBe(true); // ModelDetails — required for thinking variants
      const action = decodeMessage(run.get(2)[0].value);
      const userAction = decodeMessage(action.get(1)[0].value);
      const userMessage = decodeMessage(userAction.get(1)[0].value);
      const userText = Buffer.from(userMessage.get(1)[0].value).toString("utf8");
      expect(userText).toContain("be brief");
      expect(userText).toContain("hi");
    });

    it("encodes mcp_tools (field 4) when tools are provided", () => {
      const tools = [{ function: { name: "get_weather", description: "weather", parameters: { type: "object", properties: { city: { type: "string" } } } } }];
      const frame = unwrap(buildAgentRunFrame([{ role: "user", content: "weather?" }], "gpt-5.2", tools));
      const run = decodeMessage(decodeMessage(frame).get(1)[0].value);
      expect(run.has(4)).toBe(true); // mcp_tools
      const mcpTools = decodeMessage(run.get(4)[0].value);
      expect(mcpTools.get(1).length).toBe(1);
    });

    it("omits mcp_tools when no tools provided", () => {
      const frame = unwrap(buildAgentRunFrame([{ role: "user", content: "hi" }], "gpt-5.2", []));
      const run = decodeMessage(decodeMessage(frame).get(1)[0].value);
      expect(run.has(4)).toBe(false);
    });

    it("includes prior turns and tool calls/results in the current user text", () => {
      const messages = [
        { role: "user", content: "weather in Tokyo?" },
        { role: "assistant", content: null, tool_calls: [{ id: "c1", type: "function", function: { name: "get_weather", arguments: '{"city":"Tokyo"}' } }] },
        { role: "tool", tool_call_id: "c1", content: "18C cloudy" },
        { role: "user", content: "thanks" },
      ];
      const frame = unwrap(buildAgentRunFrame(messages, "gpt-5.2", []));
      const run = decodeMessage(decodeMessage(frame).get(1)[0].value);
      const action = decodeMessage(run.get(2)[0].value);
      const userAction = decodeMessage(action.get(1)[0].value);
      expect(userAction.has(7)).toBe(false);
      const userMessage = decodeMessage(userAction.get(1)[0].value);
      const text = Buffer.from(userMessage.get(1)[0].value).toString("utf8");
      for (const value of ["weather in Tokyo?", "get_weather", "18C cloudy", "thanks"]) {
        expect(text).toContain(value);
      }
    });
  });
});
