import { describe, expect, it, vi } from "vitest";
import { CodexExecutor } from "../../open-sse/executors/codex.js";
import { proxyAwareFetch } from "../../open-sse/utils/proxyFetch.js";

vi.mock("../../open-sse/utils/proxyFetch.js", () => ({ proxyAwareFetch: vi.fn() }));

describe("frozen #5834 existing Codex tool contract", () => {
  it.each([false, true])("serializes sanitized function and namespace schemas with lite=%s", async (lite) => {
    const parameters = {
      type: "object",
      properties: {
        uniqueItems: { type: "array", uniqueItems: true, items: { type: "array", uniqueItems: false, items: { type: "string" } } },
        choice: { anyOf: [{ type: "array", uniqueItems: true, items: { type: "string" } }, { allOf: [{ type: "array", uniqueItems: false }] }] },
      },
      $defs: { uniqueItems: { type: "array", uniqueItems: true } },
      enum: [{ uniqueItems: true, nested: { uniqueItems: false } }],
      default: { uniqueItems: true },
    };
    const expected = {
      type: "object",
      properties: {
        uniqueItems: { type: "array", items: { type: "array", items: { type: "string" } } },
        choice: { anyOf: [{ type: "array", items: { type: "string" } }, { allOf: [{ type: "array" }] }] },
      },
      $defs: { uniqueItems: { type: "array" } },
      enum: [{ uniqueItems: true, nested: { uniqueItems: false } }],
      default: { uniqueItems: true },
    };
    const body = {
      model: "gpt-5.5",
      input: [{ type: "message", role: "user", content: [{ type: "input_text", text: "probe" }] }],
      tools: [
        { type: "function", name: "probe", parameters },
        { type: "namespace", name: "agent", tools: [{ type: "function", name: "nested", parameters }] },
      ],
    };
    const before = structuredClone(body);
    const fetchMock = vi.mocked(proxyAwareFetch).mockResolvedValue(new Response("", { status: 200 }));
    try {
      const executor = new CodexExecutor();
      executor.config = { ...executor.config, baseUrl: "https://api.openai.test/v1/responses", baseUrls: undefined };
      await executor.execute({
        model: "gpt-5.5", body, stream: true, credentials: { apiKey: "fixture" },
        requestContext: { clientHeaders: lite ? { "x-openai-internal-codex-responses-lite": "true" } : {} },
      });
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [, request] = fetchMock.mock.calls[0];
      const sent = JSON.parse(request.body);
      expect(sent.tools).toEqual([
        { type: "function", name: "probe", parameters: expected },
        { type: "namespace", name: "agent", tools: [{ type: "function", name: "nested", parameters: expected }] },
      ]);
      expect(request.headers["x-openai-internal-codex-responses-lite"]).toBe(lite ? "true" : undefined);
      expect(body).toEqual(before);
    } finally {
      fetchMock.mockReset();
    }
  });
});
