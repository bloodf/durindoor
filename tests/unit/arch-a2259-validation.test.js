import { describe, expect, it } from "vitest";
import * as legacy from "../../open-sse/translator/validate.js";
import * as responses from "../../open-sse/translator/http-responses.js";

describe("translator HTTP response helpers", () => {
  it("keeps the original exports as synchronous aliases", () => {
    for (const name of ["jsonNotFoundResponse", "headOkResponse", "headNotFoundResponse"]) {
      expect(legacy[name]).toBe(responses[name]);
    }
  });

  it("returns the pathname in the JSON 404 without query or fragment", async () => {
    const response = legacy.jsonNotFoundResponse(new Request("https://example.com/v1/missing?key=value#fragment"));
    expect(response).toBeInstanceOf(Response);
    expect(response.status).toBe(404);
    expect(response.headers.get("content-type")).toBe("application/json");
    expect(await response.json()).toEqual({
      error: {
        message: "Unknown API route: /v1/missing",
        type: "not_found",
        code: "unknown_route",
        path: "/v1/missing",
      },
    });
  });

  it.each([["headOkResponse", 200], ["headNotFoundResponse", 404]])(
    "%s returns headers and no body",
    async (name, status) => {
      const response = legacy[name]();
      expect(response).toBeInstanceOf(Response);
      expect(response.status).toBe(status);
      expect(response.headers.get("content-type")).toBe("application/json");
      expect(response.headers.get("access-control-allow-origin")).toBe("*");
      expect(response.body).toBeNull();
      expect(await response.text()).toBe("");
    }
  );
});


describe("validation ownership boundaries", () => {
  it("keeps helper exports as facade aliases", async () => {
    const modules = await Promise.all([
      import("../../open-sse/translator/validation/formatPredicates.js"),
      import("../../open-sse/translator/validation/payloadNormalization.js"),
      import("../../open-sse/translator/validation/httpRequests.js"),
    ]);
    for (const module of modules) for (const [name, value] of Object.entries(module)) {
      expect(legacy[name]).toBe(value);
    }
  });

  it("detects leaks before shape errors and strips only root metadata in place", () => {
    const nested = { _signature: "keep", is_error: true };
    const body = { messages: [], nested, _unknown: "remove" };
    Object.defineProperty(body, "_kiroUpstreamModel", { value: "private", configurable: true });
    const before = legacy.validateOutboundPayload("openai", body);
    expect(before.errors).toEqual([
      { path: "_kiroUpstreamModel", message: 'internal key "_kiroUpstreamModel" must not leak upstream' },
      { path: "model", message: "model is required for openai target" },
      { path: "messages", message: "messages[] is required and must be non-empty for openai target" },
    ]);
    expect(Object.getOwnPropertyNames(body)).toContain("_kiroUpstreamModel");
    expect(legacy.stripInternalKeys(body)).toBe(body);
    expect(Object.getOwnPropertyNames(body)).toEqual(["messages", "nested"]);
    expect(body.nested).toBe(nested);
    expect(nested).toEqual({ _signature: "keep", is_error: true });
    expect(legacy.validateOutboundPayload("openai", body).errors).toEqual(before.errors.slice(1));
  });

  it("normalizes both tool shapes without changing nested schema references", () => {
    const nested = { type: null };
    const schema = { type: null, properties: { nested } };
    const combinator = { type: null, anyOf: [{ type: "string" }] };
    const body = { tools: [{ function: { parameters: schema } }, { parameters: combinator }] };
    expect(legacy.normalizeToolSchemaRoots(body)).toBe(body);
    expect(body.tools[0].function.parameters).toBe(schema);
    expect(schema).toEqual({ type: "object", properties: { nested: { type: null } } });
    expect(schema.properties.nested).toBe(nested);
    expect(combinator).toEqual({ anyOf: [{ type: "string" }] });
  });

  it("short-circuits inbound failures in messages, model, scalar order", async () => {
    const body = { messages: [], model: false, temperature: "bad" };
    for (const message of ["messages: at least one message is required", "model: Expected string, received boolean", "temperature: must be a number"]) {
      const response = legacy.validateChatRequestBody(body);
      expect(response.status).toBe(400);
      expect(response.headers.get("content-type")).toBe("application/json");
      expect(response.headers.get("access-control-allow-origin")).toBeNull();
      expect(await response.json()).toEqual({ error: { message, type: "invalid_request_error" } });
      if (body.messages.length === 0) body.messages.push({ role: "user", content: "hi" });
      else body.model = "valid";
    }
    expect(legacy.validateChatRequestBody({ input: "", model: null })).toBeNull();
    const response = legacy.requireJsonContentType(new Request("https://example.com", { method: "POST" }));
    expect(response.status).toBe(415);
    expect(await response.json()).toEqual({ error: { message: "Content-Type must be application/json", type: "invalid_request_error", code: "unsupported_media_type" } });
  });

  it("guards audio before Claude preprocessing without touching supported rich blocks", () => {
    const body = { messages: [{ content: [{ type: "input_audio" }, { type: "image", source: { type: "url", url: "https://example.com/image" } }, { type: "thinking", signature: "sig" }, { type: "tool_result", is_error: true }] }] };
    const snapshot = structuredClone(body);
    expect(legacy.usesClaudeRequestFormat("antigravity", "Claude-Model")).toBe(true);
    expect(legacy.validateInputAudio(body, "openai", "claude", "model")).toBe("OpenAI input_audio is not supported by the Claude request format. Use text or an image instead.");
    expect(legacy.validateInputAudio(body, "claude", "kiro", "model")).toBeNull();
    expect(body).toEqual(snapshot);
  });
});
