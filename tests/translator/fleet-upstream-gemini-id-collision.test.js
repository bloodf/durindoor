import { expect, it } from "vitest";
import "./registerAll.js";
import { translateRequest } from "../../open-sse/translator/index.js";
import { FORMATS } from "../../open-sse/translator/formats.js";
import { encodeToolCallIdWithSignature } from "../../open-sse/translator/concerns/signatureTransport.js";

it("keeps generated Gemini call IDs unique and paired without changing overlap repair", () => {
  const call = (id, name) => ({
    role: "assistant",
    tool_calls: [{ id, type: "function", function: { name, arguments: "{}" } }],
  });
  const response = (id, n) => ({ role: "tool", tool_call_id: id, content: JSON.stringify({ n }) });
  const translate = (messages) => translateRequest(
    FORMATS.OPENAI, FORMATS.GEMINI, "gemini-2.5-pro", { messages }, false, null, null,
  ).contents.flatMap((turn) => turn.parts);

  for (const ids of [["x", "x", "x_1"], ["x_1", "x", "x"], ["x", "x", "x_1", "x_2", "x"]]) {
    const parts = translate(ids.flatMap((id, n) => [call(id, `tool_${n}`), response(id, n)]));
    const calls = parts.filter((part) => part.functionCall).map((part) => part.functionCall);
    const responses = parts.filter((part) => part.functionResponse).map((part) => part.functionResponse);
    expect(new Set(calls.map((entry) => entry.id)).size).toBe(ids.length);
    expect(responses).toEqual(calls.map((entry, n) => ({
      id: entry.id,
      name: `tool_${n}`,
      response: { result: { n } },
    })));
    expect(calls.map((entry) => entry.name)).toEqual(ids.map((_, n) => `tool_${n}`));
    ids.forEach((id, n) => {
      if (ids.indexOf(id) === n) expect(calls[n].id).toBe(id);
    });
  }

  const overlap = translate([
    call("x", "first"), { role: "user", content: "next" }, call("x", "second"), response("x", 2),
  ]);
  expect(overlap.filter((part) => part.functionResponse).map((part) => part.functionResponse)).toEqual([
    { id: "x", name: "first", response: { result: "[No response received]" } },
    { id: "x_1", name: "second", response: { result: { n: 2 } } },
  ]);
});

it("pairs Claude-backed Antigravity collisions using decoded original IDs and signatures", () => {
  for (const rawIds of [["x", "x", "x_1"], ["x_1", "x", "x"], ["x", "x", "x_1", "x_2", "x"]]) {
    for (const signed of [false, true]) {
      const messages = rawIds.flatMap((rawId, n) => {
        const id = signed ? encodeToolCallIdWithSignature(rawId, `signature_${n}`) : rawId;
        return [
          { role: "assistant", tool_calls: [{ id, type: "function", function: { name: `tool_${n}`, arguments: "{}" } }] },
          { role: "tool", tool_call_id: id, content: JSON.stringify({ n }) },
        ];
      });
      const out = translateRequest(FORMATS.OPENAI, FORMATS.ANTIGRAVITY, "claude-opus-4-6", { messages }, false, { projectId: "isolated" });
      const parts = out.request.contents.flatMap((turn) => turn.parts);
      const calls = parts.filter((part) => part.functionCall);
      const responses = parts.filter((part) => part.functionResponse).map((part) => part.functionResponse);
      expect(new Set(calls.map((part) => part.functionCall.id)).size).toBe(rawIds.length);
      rawIds.forEach((id, n) => {
        if (rawIds.indexOf(id) === n) expect(calls[n].functionCall.id).toBe(id);
      });
      expect(calls.map((part) => part.functionCall.name)).toEqual(rawIds.map((_, n) => `tool_${n}`));
      expect(responses).toEqual(calls.map((part, n) => ({
        id: part.functionCall.id, name: `tool_${n}`, response: { result: { n } },
      })));
      if (signed) expect(calls.map((part) => part.thoughtSignature)).toEqual(rawIds.map((_, n) => `signature_${n}`));
    }
  }
});

/**
 * #2752 — Gemini has no native call id on a functionResponse, so the
 * translator pairs results with the calls of the current turn through a
 * per-name queue. A result that carries an explicit id answers exactly one
 * queued call: that entry must be consumed, otherwise a later idless result
 * hands the same id out twice and the two results collide on one call.
 */
describe("Gemini explicit and idless tool results (#2752)", () => {
  const translate = (contents) => translateRequest(
    FORMATS.GEMINI, FORMATS.OPENAI, "gemini-2.5-pro", { contents }, false, null, null,
  ).messages;
  const toolResults = (contents) => translate(contents)
    .filter((message) => message.role === "tool")
    .map((message) => [message.tool_call_id, message.content]);

  const calls = (ids) => ({
    role: "model",
    parts: ids.map((id) => ({
      functionCall: id ? { id, name: "run", args: {} } : { name: "run", args: {} },
    })),
  });

  it("does not reuse an answered call id for a later idless result", () => {
    expect(toolResults([
      calls(["a", "b"]),
      {
        role: "user",
        parts: [
          { functionResponse: { id: "a", name: "run", response: { result: "first" } } },
          { functionResponse: { name: "run", response: { result: "second" } } },
        ],
      },
    ])).toEqual([["a", "first"], ["b", "second"]]);
  });

  it("keeps explicit-only results paired with their own call", () => {
    expect(toolResults([
      calls(["a", "b"]),
      {
        role: "user",
        parts: [
          { functionResponse: { id: "b", name: "run", response: { result: "second" } } },
          { functionResponse: { id: "a", name: "run", response: { result: "first" } } },
        ],
      },
    ])).toEqual([["b", "second"], ["a", "first"]]);
  });

  it("keeps idless-only results on the queued FIFO order", () => {
    expect(toolResults([
      calls([null, null]),
      {
        role: "user",
        parts: [
          { functionResponse: { name: "run", response: { result: "first" } } },
          { functionResponse: { name: "run", response: { result: "second" } } },
        ],
      },
    ])).toEqual([["call_run", "first"], ["call_run_2", "second"]]);
  });

  it("matches an out-of-order explicit result to its own call", () => {
    expect(toolResults([
      calls(["a", "b"]),
      {
        role: "user",
        parts: [
          { functionResponse: { id: "b", name: "run", response: { result: "second" } } },
          { functionResponse: { name: "run", response: { result: "first" } } },
        ],
      },
    ])).toEqual([["b", "second"], ["a", "first"]]);
  });

  it("sanitizes an explicit result id the same way on both sides of the pair", () => {
    expect(toolResults([
      calls(["a.b", "c"]),
      {
        role: "user",
        parts: [
          { functionResponse: { id: "a.b", name: "run", response: { result: "first" } } },
          { functionResponse: { name: "run", response: { result: "second" } } },
        ],
      },
    ])).toEqual([["a_b_69f6642c", "first"], ["c", "second"]]);
  });
});
