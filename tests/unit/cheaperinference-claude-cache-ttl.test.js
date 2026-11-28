import net from "node:net";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const upstream = vi.hoisted(() => ({ calls: [] }));
const syntheticUpstream = vi.hoisted(() => async (url, init = {}) => {
  if (!String(url).startsWith("https://api.cheaperinference.com/")) throw new Error(`unexpected URL: ${url}`);
  upstream.calls.push({ url: String(url), headers: new Headers(init.headers), body: JSON.parse(init.body) });
  return Response.json({ id: "msg_1", type: "message", role: "assistant", model: "claude-sonnet-4.6", content: [{ type: "text", text: "pong" }], stop_reason: "end_turn", usage: { input_tokens: 3, output_tokens: 1 } });
});
vi.mock("../../open-sse/utils/proxyFetch.js", async (importOriginal) => ({ ...(await importOriginal()), proxyAwareFetch: vi.fn(syntheticUpstream) }));

// runtimeConfig reads the environment at module initialization.
vi.stubEnv("CLAUDE_CACHE_TTL", "1h");
await import("../translator/registerAll.js");
const { handleChatCore } = await import("../../open-sse/handlers/chatCore.js");
const { getSettings, updateSettings } = await import("../../src/lib/db/repos/settingsRepo.js");
vi.stubGlobal("fetch", vi.fn(syntheticUpstream));
const dial = vi.spyOn(net.Socket.prototype, "connect").mockImplementation(() => { throw new Error("network dial blocked in test"); });
afterAll(() => { dial.mockRestore(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
beforeEach(() => { upstream.calls.length = 0; });

async function send(ttl, endpoint = "/v1/chat/completions") {
  const body = endpoint === "/v1/messages" ? {
    model: "claude-sonnet-4.6", max_tokens: 64, stream: false,
    system: [{ type: "text", text: "Instructions" }],
    messages: [{ role: "user", content: "Hello" }, { role: "assistant", content: [{ type: "text", text: "Hi" }] }, { role: "user", content: "Continue" }],
  } : {
    model: "claude-sonnet-4.6", max_tokens: 64, stream: false,
    messages: [{ role: "system", content: "Instructions" }, { role: "user", content: "Hello" }, { role: "assistant", content: "Hi" }, { role: "user", content: "Continue" }],
  };
  const result = await handleChatCore({ body, modelInfo: { provider: "cheaperinference", model: body.model }, credentials: { apiKey: "test-key", connectionId: "cinf-ttl" }, clientRawRequest: { endpoint, body, headers: {} }, connectionId: "cinf-ttl", claudeCacheTtl: ttl });
  expect(result.success, result.error).toBe(true);
  expect(upstream.calls).toHaveLength(1);
  expect(dial).not.toHaveBeenCalled();
  const sent = upstream.calls[0];
  expect(sent.url).toBe("https://api.cheaperinference.com/v1/messages");
  expect(sent.headers.get("authorization")).toBe("Bearer test-key");
  expect(sent.headers.get("anthropic-version")).toBe("2023-06-01");
  expect(sent.body.model).toBe("claude-sonnet-4.6");
  expect(sent.body.max_tokens).toBe(64);
  expect(sent.body.stream).toBe(false);
  expect(sent.body.system.at(-1)).toEqual({ type: "text", text: "Instructions", cache_control: { type: "ephemeral", ttl: "1h" } });
  expect(sent.body.messages[0]).toEqual({ role: "user", content: [{ type: "text", text: "Hello" }] });
  expect(sent.body.messages[2]).toEqual({ role: "user", content: [{ type: "text", text: "Continue" }] });
  return sent.body.messages[1];
}

describe("CheaperInference Claude translated cache TTL", () => {
  it.each([
    ["5m", { type: "ephemeral" }],
    ["1h", { type: "ephemeral", ttl: "1h" }],
  ])("uses explicit %s for the conversation anchor", async (ttl, marker) => {
    expect(await send(ttl)).toEqual({ role: "assistant", content: [{ type: "text", text: "Hi", cache_control: marker }] });
  });
  it("uses the environment when the setting is absent", async () => {
    expect(await send(undefined)).toEqual({ role: "assistant", content: [{ type: "text", text: "Hi", cache_control: { type: "ephemeral", ttl: "1h" } }] });
  });
  it("uses the persisted 5m setting over the 1h environment", async () => {
    await updateSettings({ claudeCacheTtl: "5m" });
    const settings = await getSettings();
    expect(settings.claudeCacheTtl).toBe("5m");
    expect(await send(settings.claudeCacheTtl)).toEqual({ role: "assistant", content: [{ type: "text", text: "Hi", cache_control: { type: "ephemeral" } }] });
  });
  it("applies 5m to a Claude Messages client through translation", async () => {
    expect(await send("5m", "/v1/messages")).toEqual({ role: "assistant", content: [{ type: "text", text: "Hi", cache_control: { type: "ephemeral" } }] });
  });
});
