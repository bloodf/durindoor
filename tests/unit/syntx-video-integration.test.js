// Synthetic transport fixtures exercise the real core and native adapter; no live qualification.
import { afterEach, describe, expect, it, vi } from "vitest";

const transport = vi.hoisted(() => vi.fn());
vi.mock("../../open-sse/utils/proxyFetch.js", () => ({ proxyAwareFetch: transport }));

import { handleVideoGenerationCore, supportsVideoGeneration } from "../../open-sse/handlers/videoGenerationCore.js";
import { getVideoGenerationAdapter, VIDEO_GENERATION_ADAPTERS } from "../../open-sse/handlers/videoProviders/index.js";
import { syntxVideoAdapter } from "../../open-sse/services/providerParity/native-syntx-media/index.js";

const token = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJTWU5USEVUSUMtYSJ9.U1lOVEhFVElDLXNpZy1h";
const credentials = { accessToken: token, providerSpecificData: { connectionProxyEnabled: false } };
const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });
const input = (provider = "syntx", signal) => ({ provider, model: "kling/kling-2.1", body: { prompt: "synthetic scene" }, credentials, signal });
const chat = "https://api.syntx.ai/api/v1/chats";
const submit = "https://api.syntx.ai/api/v1/video/generate?ai_name=kling";
const poll = `${chat}/chat-1/messages?page_size=50`;

afterEach(() => transport.mockReset());

describe("SYNTX video core dispatch", () => {
  it("registers both identities and preserves the existing fal aliases and prior adapters", () => {
    expect(getVideoGenerationAdapter("syntx")).toBe(syntxVideoAdapter);
    expect(getVideoGenerationAdapter("stx")).toBe(syntxVideoAdapter);
    expect(supportsVideoGeneration("stx")).toBe(true);
    expect(getVideoGenerationAdapter("fal")).toBe(getVideoGenerationAdapter("fal-ai"));
    for (const name of ["kie", "alibaba", "agnes", "vertex", "haiper", "leonardo", "veoaifree-web", "runwayml", "deepinfra", "segmind", "deapi", "novita", "minimax", "openrouter", "xai", "grok-cli", "qwen-cloud", "qwen-cloud-token-plan", "bailian-coding-plan", "uc-direct"]) {
      expect(VIDEO_GENERATION_ADAPTERS[name], name).toBeTruthy();
    }
    expect(transport).not.toHaveBeenCalled();
  });

  it.each(["syntx", "stx"])("routes %s with the selected token and returns native accounting", async (provider) => {
    const calls = [];
    transport.mockImplementation(async (url, init) => {
      calls.push(String(url));
      expect(init.headers.authorization ?? init.headers.Authorization).toBe(`Bearer ${token}`);
      if (url === chat) return json({ uuid: "chat-1" });
      if (url === submit) {
        expect(JSON.parse(init.body)).toMatchObject({ chat_id: "chat-1", prompt: "synthetic scene", settings: { model_type: "kling-2.1" } });
        return json({ ok: true });
      }
      if (url === poll) return json({ messages: [{ author_id: -1, message_object: [{ object_type: "video", object_url: "https://r2.syntx.ai/out/video.mp4", completed: true }] }] });
      throw new Error(`Unexpected request ${url}`);
    });
    const result = await handleVideoGenerationCore(input(provider));
    expect(result.success).toBe(true);
    expect(await result.response.json()).toMatchObject({ data: [{ url: "https://r2.syntx.ai/out/video.mp4", format: "mp4" }] });
    expect(result.accounting).toMatchObject({ cost: null, costStatus: "unknown", nativeUnits: { videos: 1 } });
    expect(calls).toEqual([chat, submit, poll]);
  });

  it.each(["uncertain submit", "cancellation"])("keeps the accepted-job marker and does not replay after %s", async (scenario) => {
    const controller = new AbortController();
    const calls = [];
    transport.mockImplementation(async (url) => {
      calls.push(String(url));
      if (url === chat) return json({ uuid: "chat-1" });
      if (url === submit) {
        if (scenario === "cancellation") { controller.abort(); throw Object.assign(new Error("aborted"), { name: "AbortError" }); }
        throw new TypeError("connection lost");
      }
      throw new Error(`Unexpected request ${url}`);
    });
    const result = await handleVideoGenerationCore(input("syntx", controller.signal));
    expect(result.success).toBe(false);
    expect(result.acceptedJob).toMatchObject({ cost: null, costStatus: "unknown", costSource: "accepted-job", meta: { jobState: "submit-unknown" } });
    expect(calls).toEqual([chat, submit]);
  });
});
