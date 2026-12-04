// Synthetic closed transport exercises the native dispatch; it does not qualify SYNTX live.
import { beforeEach, describe, expect, it, vi } from "vitest";

const transport = vi.hoisted(() => ({ calls: [], handler: null }));
vi.mock("../../open-sse/utils/proxyFetch.js", () => ({ proxyAwareFetch: (...args) => { transport.calls.push(args); return transport.handler(...args); } }));
import { handleMusicGenerationCore } from "../../open-sse/handlers/musicGenerationCore.js";

const token = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJzeW50aGV0aWMifQ.c2ln";
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const credentials = { apiKey: token, providerSpecificData: { connectionProxyEnabled: true, connectionProxyUrl: "http://proxy.example:8080" } };
const request = (provider, signal) => ({ provider, model: "suno/chirp-v4", body: { prompt: "synthetic music", instrumental: true }, credentials, signal });

beforeEach(() => { transport.calls = []; transport.handler = null; });

describe("SYNTX music core dispatch", () => {
  it.each(["syntx", "stx"])("routes %s through the native job with selected credentials and signal", async (provider) => {
    const controller = new AbortController();
    transport.handler = async (url, init) => {
      if (url === "https://api.syntx.ai/api/v1/chats") return json({ uuid: "chat-1" });
      if (url === "https://api.syntx.ai/api/v1/audio/generate?ai_name=suno") return json({ ok: true });
      if (url === "https://api.syntx.ai/api/v1/chats/chat-1/messages?page_size=50") return json({ messages: [{ author_id: -1, message_object: [{ object_type: "audio", object_url: "https://r2.syntx.ai/out.mp3", completed: true }] }] });
      throw new Error(`Unexpected request: ${url}`);
    };
    const result = await handleMusicGenerationCore(request(provider, controller.signal));
    expect(result.success).toBe(true);
    expect(await result.response.json()).toMatchObject({ data: [{ url: "https://r2.syntx.ai/out.mp3", format: "mp3" }] });
    expect(result.accounting).toMatchObject({ modality: "music", cost: null, costStatus: "unknown", meta: { chatId: "chat-1", clips: 1 } });
    expect(transport.calls).toHaveLength(3);
    for (const [, init, proxy] of transport.calls) {
      expect(init.headers.authorization).toBe(`Bearer ${token}`);
      expect(init.signal).toBeInstanceOf(AbortSignal);
      expect(proxy).toMatchObject({ connectionProxyEnabled: true, connectionProxyUrl: "http://proxy.example:8080" });
    }
    expect(JSON.parse(transport.calls[1][1].body)).toMatchObject({ chat_uuid: "chat-1", settings: { model_type: "chirp-v4", is_instrumental: true } });
  });

  it("returns the accepted-job marker after a failed submission without replay", async () => {
    transport.handler = async (url) => {
      if (url.endsWith("/chats")) return json({ uuid: "chat-1" });
      if (url.includes("/audio/generate?")) return json({}, 503);
      throw new Error(`Unexpected request: ${url}`);
    };
    const result = await handleMusicGenerationCore(request("syntx", new AbortController().signal));
    expect(result.success).toBe(false);
    expect(result.acceptedJob).toMatchObject({ modality: "music", cost: null, costStatus: "unknown", costSource: "accepted-job", meta: { jobState: "submit-unknown" } });
    expect(transport.calls).toHaveLength(2);
  });

  it("honors a caller signal aborted before dispatch", async () => {
    const controller = new AbortController();
    controller.abort();
    const result = await handleMusicGenerationCore(request("syntx", controller.signal));
    expect(result.success).toBe(false);
    expect(result.acceptedJob).toBeUndefined();
    expect(transport.calls).toHaveLength(0);
  });

  it("rejects public request-id polling before transport", async () => {
    const result = await handleMusicGenerationCore({ ...request("stx"), requestId: "job-1" });
    expect(result.success).toBe(false);
    expect(transport.calls).toHaveLength(0);
  });
});
