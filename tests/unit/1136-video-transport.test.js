import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

import { handleVideoProxyCore } from "open-sse/handlers/videoCore.js";
import { supportsVideoGeneration, handleVideoGenerationCore } from "open-sse/handlers/videoGenerationCore.js";
import { mediaTransportSupport } from "../../src/sse/services/mediaTransport.js";

const readFixture = (name) => JSON.parse(readFileSync(new URL(`../fixtures/media/${name}`, import.meta.url), "utf8"));
const jsonResponse = (body) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });

afterEach(() => vi.unstubAllGlobals());

describe("#1136 video transport evidence", () => {
  it("keeps synthetic fixtures explicit and pins synchronous discovery shape", () => {
    const fixture = readFixture("veoaifree-web.video-sync.json");
    expect(fixture).toMatchObject({ synthetic: true, verifiedLive: false, kind: "video", transport: "synchronous" });
    expect(fixture.liveGap).toMatch(/No live verification/);
    expect(supportsVideoGeneration(fixture.vendor)).toBe(true);
    expect(fixture.request.body.actionType).toBe("full-video-generate");
    expect(fixture.response.body.data[0].type).toBe("video");
  });

  it("matches MiniMax async submission and polling to the synthetic fixture", async () => {
    const fixture = readFixture("minimax.video-async.json");
    expect(fixture).toMatchObject({ synthetic: true, verifiedLive: false, kind: "video", transport: "asynchronous" });
    expect(fixture.liveGap).toMatch(/No live verification/);
    expect(fixture.model).toBe("MiniMax-H3");
    const fetch = vi.fn().mockResolvedValueOnce(jsonResponse({ task_id: "fixture-task" })).mockResolvedValueOnce(jsonResponse(fixture.response.poll.body));
    vi.stubGlobal("fetch", fetch);
    const created = await handleVideoProxyCore({ provider: "minimax", action: "generations", rawBody: JSON.stringify({ model: fixture.model, prompt: "A lantern over a lake", resolution: "2K", duration: 5, aspect_ratio: "16:9" }), contentType: "application/json", credentials: { apiKey: "fixture-key" } });
    expect(fetch.mock.calls[0][0]).toBe(fixture.request.url);
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual(fixture.request.body);
    expect(await created.response.json()).toEqual(fixture.response.submit.normalized);
    const polled = await handleVideoProxyCore({ provider: "minimax", requestId: "fixture-task", credentials: { apiKey: "fixture-key" } });
    expect(await polled.response.json()).toEqual(fixture.response.poll.normalized);
  });

  it("names the async endpoint when a job-only provider is called synchronously", async () => {
    // minimax-cn serves video as async jobs only, so the synchronous endpoint
    // must point the caller at /v1/videos instead of refusing video outright.
    const asyncOnSync = await handleVideoGenerationCore({ provider: "minimax-cn", model: "MiniMax-Hailuo-02", body: { prompt: "test" }, credentials: {} });
    expect(asyncOnSync.success).toBe(false);
    expect(asyncOnSync.status).toBe(400);
    expect(asyncOnSync.error).toMatch(/does not support synchronous video generation on \/v1\/video\/generations/);
    expect(asyncOnSync.error).toMatch(/Use \/v1\/videos for asynchronous video jobs/);
  });

  it("refuses an unknown xAI model in the native catalog before the transport check", async () => {
    // xAI has a native synchronous adapter, so an unknown model id is refused
    // by the provider's own catalog (400) instead of the endpoint mismatch error.
    const unknownModel = await handleVideoGenerationCore({ provider: "xai", model: "unknown-future-video-model", body: { prompt: "test" }, credentials: {} });
    expect(unknownModel.success).toBe(false);
    expect(unknownModel.status).toBe(400);
    expect(unknownModel.error).toMatch(/^Unsupported xAI video model: unknown-future-video-model\./);
    expect(unknownModel.error).not.toMatch(/Use \/v1\/videos for asynchronous video jobs/);
    expect(supportsVideoGeneration("xai")).toBe(true);
  });

  it("keeps unknown provider ids unknown at the transport layer", () => {
    // The registry does not describe a custom node, so the transport layer
    // leaves the request dispatchable and lets the endpoint decide.
    expect(supportsVideoGeneration("custom-video-node")).toBe(false);
    expect(mediaTransportSupport("video", "custom-video-node")).toBe("unknown");
  });
});
