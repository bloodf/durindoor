import { afterEach, describe, expect, it } from "vitest";
import registry from "../../open-sse/providers/registry/index.js";
import { PROVIDERS, PROVIDER_MODELS } from "../../open-sse/providers/index.js";
import definition from "../../open-sse/providers/registry/syntx.js";
import { getExecutor, hasSpecializedExecutor } from "../../open-sse/executors/index.js";
import { SYNTX_REGISTRY_MODELS } from "../../open-sse/services/providerParity/native-syntx-chat-auth/models.js";

// Synthetic protocol fixture only; it is not evidence of live compatibility.
const jwt = (account) => `${Buffer.from('{"alg":"HS256"}').toString("base64url")}.${Buffer.from(JSON.stringify({ sub: account })).toString("base64url")}.signature`;

describe("SYNTX native chat leaf", () => {
  const executor = getExecutor("syntx");
  const originalFetch = executor.fetchImpl;
  const originalLookup = executor.lookup;
  afterEach(() => { executor.fetchImpl = originalFetch; executor.lookup = originalLookup; });

  it("dispatches selected credentials to the native flow without replay or stream leakage", async () => {
    expect(definition).toMatchObject({ id: "syntx", alias: "stx", authType: "apikey", transport: { executor: "syntx" } });
    // Media capabilities sit beside chat; the chat rows are the exact checkpoint subset and stay first.
    expect(definition.serviceKinds).toEqual(["llm", "image", "video", "tts", "stt", "music"]);
    const chatRows = (models) => models.filter((model) => !model.kind);
    expect(chatRows(definition.models)).toEqual(SYNTX_REGISTRY_MODELS);
    expect(definition.models[0]).toBe(SYNTX_REGISTRY_MODELS[0]);
    expect(registry.filter((entry) => entry.id === "syntx")).toEqual([definition]);
    expect(PROVIDERS.syntx.executor).toBe("syntx");
    expect(chatRows(PROVIDER_MODELS.stx)).toEqual(SYNTX_REGISTRY_MODELS);
    expect(hasSpecializedExecutor("syntx")).toBe(true);
    expect(getExecutor("stx")).toBe(executor);
    const calls = [];
    executor.lookup = async () => { throw new Error("unexpected DNS lookup"); };
    executor.fetchImpl = async (url, init = {}) => {
      const address = String(url);
      calls.push({ address, init });
      if (address === "https://api.syntx.ai/api/v1/chats") return Response.json({ uuid: `synthetic-chat-${calls.length}` });
      if (address.startsWith("https://api.syntx.ai/api/v1/llm/generate?")) return Response.json({ stream_url: "https://sse.syntx.ai/stream/synthetic" });
      if (address === "https://sse.syntx.ai/stream/synthetic") return new Response('data: {"type":"error","message":"synthetic failure"}\n\ndata: [DONE]\n\n', { headers: { "content-type": "text/event-stream" } });
      throw new Error(`Unexpected request: ${address}`);
    };
    const tokens = [jwt("selected-a"), jwt("selected-b")];
    for (const [index, token] of tokens.entries()) {
      const result = await executor.execute({ model: "syntx/claude-sonnet-4-6", body: { messages: [{ role: "user", content: `hello ${index}` }] }, stream: false, credentials: { apiKey: token, connectionId: `synthetic-${index}` } });
      expect(result.acceptedTurn).toMatchObject({ state: "accepted" });
      expect(await result.response.text()).not.toContain(token);
    }
    expect(calls).toHaveLength(6);
    for (const [index, token] of tokens.entries()) {
      const turn = calls.slice(index * 3, index * 3 + 3);
      expect(turn[0].address).toBe("https://api.syntx.ai/api/v1/chats");
      expect(turn[1].address).toMatch(/^https:\/\/api\.syntx\.ai\/api\/v1\/llm\/generate\?/);
      for (const call of turn.slice(0, 2)) expect(new Headers(call.init.headers).get("authorization")).toBe(`Bearer ${token}`);
      expect(new Headers(turn[2].init.headers).get("authorization")).toBeNull();
      expect(JSON.stringify(turn)).not.toContain(tokens[1 - index]);
    }
  });
});
