import "./registerAll.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FORMATS } from "../../open-sse/translator/formats.js";
import { ROLE } from "../../open-sse/translator/schema/roles.js";

// Only provider network I/O is replaced. Validation, translation, executor
// selection, Codex normalization, and response handling are production code.
const network = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock("../../open-sse/utils/proxyFetch.js", async (importOriginal) => ({
  ...await importOriginal(),
  proxyAwareFetch: (...args) => network.fetch(...args),
}));
const { handleAppChatCore: handleChatCore } = await import("../../src/sse/services/chatCoreRuntime.js");
afterEach(() => network.fetch.mockReset());

async function route(source, tool) {
  const requests = [];
  network.fetch.mockImplementation(async (url, options) => {
    // Refuse unexpected network destinations rather than answering ancillary I/O.
    expect(new URL(url).hostname).toBe("chatgpt.com");
    requests.push(JSON.parse(options.body));
    const message = { id: "msg_offline", type: "message", role: ROLE.ASSISTANT,
      status: "completed", content: [{ type: "output_text", text: "Offline answer", annotations: [] }] };
    const response = { id: "resp_offline", object: "response", status: "completed",
      model: "gpt-5", output: [message], usage: { input_tokens: 2, output_tokens: 2, total_tokens: 4 } };
    const events = [
      { type: "response.created", response: { ...response, status: "in_progress", output: [] } },
      { type: "response.output_item.added", output_index: 0, item: { ...message, content: [] } },
      { type: "response.output_text.delta", output_index: 0, content_index: 0, delta: "Offline answer" },
      { type: "response.output_item.done", output_index: 0, item: message },
      { type: "response.completed", response },
    ];
    return new Response(events.map(event => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(""),
      { status: 200, headers: { "content-type": "text/event-stream" } });
  });
  const body = { model: "gpt-5", stream: false, tools: [tool],
    ...(source === FORMATS.CLAUDE
      ? { max_tokens: 100, messages: [{ role: ROLE.USER, content: "Find it" }] }
      : { input: [{ role: ROLE.USER, content: "Find it" }] }) };
  const result = await handleChatCore({ body, modelInfo: { provider: "codex", model: "gpt-5" },
    credentials: { accessToken: "synthetic-offline-token" }, sourceFormatOverride: source });
  const responseBody = await result.response.text();
  return { status: result.response.status, responseBody, json: JSON.parse(responseBody), requests };
}

const dated = { type: "web_search_20260209" };
describe("Codex search fidelity through handleChatCore", () => {
  it("dispatches plain Claude dated search as native hosted search", async () => {
    const result = await route(FORMATS.CLAUDE, { type: "web_search_20250305", name: "web_search" });
    expect(result.status, `Synthetic handler response: ${result.responseBody.replaceAll("synthetic-offline-token", "[redacted]")}`).toBe(200);
    expect(result.json.content).toContainEqual(expect.objectContaining({ type: "text", text: "Offline answer" }));
    expect(result.json.error).toBeUndefined();
    expect(result.requests).toHaveLength(1);
    expect(result.requests[0].tools).toEqual([{ type: "web_search" }]);
  });

  it.each([
    [{ ...dated, name: "web_search" }, "Native Anthropic web search is not supported on the codex route."],
    ...[{ allowed_domains: ["example.test"] }, { blocked_domains: ["example.test"] }, { max_uses: 2 }]
      .map(control => [{ type: "web_search_20250305", name: "web_search", ...control },
        "Codex native search cannot enforce the requested search controls."]),
  ])("rejects unsupported Claude type/controls before dispatch: %j", async (tool, message) => {
    const result = await route(FORMATS.CLAUDE, tool);
    expect(result.status).toBe(400);
    expect(result.json.error.message).toBe(message);
    expect(result.requests).toEqual([]);
  });

  it("records the actual Responses dated-search status, JSON body, error and wire tools", async () => {
    const result = await route(FORMATS.OPENAI_RESPONSES, dated);
    expect(result.status, `Synthetic handler response: ${result.responseBody.replaceAll("synthetic-offline-token", "[redacted]")}`).toBe(200);
    // stream:false returns accumulated JSON, not the upstream SSE event name.
    expect(result.json).toMatchObject({ status: "completed", output: [
      { type: "message", content: [{ type: "output_text", text: "Offline answer" }] },
    ] });
    expect(result.json.error).toBeUndefined();
    expect(result.requests).toHaveLength(1);
    expect(result.requests[0].tools).toEqual([]);
  });

  it("keeps supported Responses hosted filters unchanged through dispatch", async () => {
    const tool = { type: "web_search", filters: { allowed_domains: ["example.test"] } };
    const result = await route(FORMATS.OPENAI_RESPONSES, tool);
    expect(result.status, `Synthetic handler response: ${result.responseBody.replaceAll("synthetic-offline-token", "[redacted]")}`).toBe(200);
    expect(result.json.status).toBe("completed");
    expect(result.json.error).toBeUndefined();
    expect(result.requests).toHaveLength(1);
    expect(result.requests[0].tools).toEqual([tool]);
  });
});
