// #2289 — the headroom stack engine must run with the body's REAL format.
//
// The Headroom proxy speaks OpenAI messages. Claude, Gemini, Kiro and OpenAI
// Responses bodies each need their own translation path in rtk/headroom.js.
// The engine used to resolve EVERY body as "openai", so a Claude or Responses
// body was sent to the proxy as if it were OpenAI and the OpenAI answer
// overwrote the original content.
//
// The proxy transport is the only stubbed layer: the seam, the planner, the
// adaptive resolver and the headroom adapter are the real ones, so these
// assertions cover the format the engine actually resolves.
import { beforeEach, describe, expect, it, vi } from "vitest";

const proxy = vi.hoisted(() => vi.fn());
vi.mock("../../open-sse/rtk/headroom.js", async (original) => ({
  ...(await original()),
  compressWithHeadroom: proxy
}));

import { runCompressionSeam } from "../../open-sse/handlers/chatCore/compressionHook.js";
import { headroomEngine } from "../../open-sse/services/compression/engines/headroomAdapter.js";

const url = "https://compress.test";
const longText = "please summarise the quarterly gateway report ".repeat(40);
const engines = { headroom: { enabled: true, url } };

const openaiBody = () => ({ model: "gpt-test", messages: [{ role: "user", content: longText }] });
const claudeBody = () => ({
  model: "claude-test",
  max_tokens: 32,
  system: "help",
  messages: [{ role: "user", content: longText }]
});
const geminiBody = () => ({ model: "gemini-test", contents: [{ role: "user", parts: [{ text: longText }] }] });
const responsesBody = () => ({
  model: "codex-test",
  input: [{ type: "message", role: "user", content: [{ type: "input_text", text: longText }] }]
});

/** Formats the proxy was called with, in call order. */
const proxyFormats = () => proxy.mock.calls.map((call) => call[1].format);

describe("#2289 headroom stack resolves the real body format", () => {
  beforeEach(() => {
    proxy.mockReset();
    // Stand in for the proxy: shorten the user turn and report the saving.
    proxy.mockImplementation(async (body) => {
      if (Array.isArray(body.messages)) {
        body.messages = body.messages.map((message) =>
          message.role === "user" ? { ...message, content: "short" } : message);
      }
      return { tokens_before: 1000, tokens_after: 100, tokens_saved: 900 };
    });
  });

  it("still compresses an OpenAI body as openai", async () => {
    const body = openaiBody();
    const result = await runCompressionSeam(body, undefined, { enabled: true, engines });
    expect(proxy).toHaveBeenCalledTimes(1);
    expect(proxyFormats()).toEqual(["openai"]);
    expect(result.body.messages[0].content).toBe("short");
    expect(result.headerValue).toMatch(/^headroom\|/);
  });

  it("compresses a Claude body with the claude format, never as openai", async () => {
    const body = claudeBody();
    const result = await runCompressionSeam(body, undefined, { enabled: true, engines });
    expect(proxyFormats()).not.toContain("openai");
    expect(proxyFormats()).toContain("claude");
    expect(result.body.messages[0].content).toBe("short");
  });

  it("keeps a Claude body a no-op when the resolved format is openai", async () => {
    const body = claudeBody();
    const before = structuredClone(body);
    const result = await runCompressionSeam(body, undefined, {
      enabled: true,
      applyOpts: { format: "openai" },
      engines
    });
    expect(proxy).not.toHaveBeenCalled();
    expect(result.body).toBe(body);
    expect(result.headerValue).toBeNull();
    expect(body).toEqual(before);
  });

  it("compresses a Gemini body with the gemini format, never as openai", async () => {
    await runCompressionSeam(geminiBody(), undefined, { enabled: true, engines });
    expect(proxyFormats()).not.toContain("openai");
    expect(proxyFormats()).toContain("gemini");
  });

  it("keeps a Gemini body a no-op when the resolved format is openai", async () => {
    const body = geminiBody();
    const result = await runCompressionSeam(body, undefined, {
      enabled: true,
      applyOpts: { format: "openai" },
      engines
    });
    expect(proxy).not.toHaveBeenCalled();
    expect(result.body).toBe(body);
    expect(result.headerValue).toBeNull();
  });

  it("never sends an OpenAI Responses body to the proxy as openai", async () => {
    const body = responsesBody();
    const before = structuredClone(body);
    const result = await runCompressionSeam(body, undefined, { enabled: true, engines });
    expect(proxyFormats()).not.toContain("openai");
    expect(result.headerValue).toBeNull();
    expect(body).toEqual(before);
  });

  it("compresses an OpenAI Responses body with the responses format", async () => {
    await runCompressionSeam(responsesBody(), undefined, {
      enabled: true,
      applyOpts: { format: "openai-responses" },
      engines
    });
    expect(proxyFormats()).toEqual(["openai-responses"]);
  });

  it("prefers an explicit format over the detected body shape", async () => {
    await runCompressionSeam(openaiBody(), undefined, {
      enabled: true,
      applyOpts: { format: "claude" },
      engines
    });
    expect(proxyFormats()).toEqual(["claude"]);
  });

  it("does not retry a body the legacy headroom stage already compressed", async () => {
    const body = openaiBody();
    const result = await runCompressionSeam(body, undefined, {
      enabled: true,
      applyOpts: { headroomApplied: true },
      engines
    });
    expect(proxy).not.toHaveBeenCalled();
    expect(result.body).toBe(body);
    expect(result.headerValue).toBeNull();
  });
});

describe("#2289 headroom adapter resolves the body format on its own", () => {
  beforeEach(() => {
    proxy.mockReset();
    proxy.mockImplementation(async () => ({ tokens_before: 1000, tokens_after: 100, tokens_saved: 900 }));
  });

  it("resolves the body format when the caller passes none", async () => {
    await headroomEngine.apply(claudeBody(), { config: { enabled: true, url }, stepConfig: {} });
    expect(proxyFormats()).toEqual(["claude"]);
  });

  it("keeps the step format over the detected body shape", async () => {
    await headroomEngine.apply(openaiBody(), {
      config: { enabled: true, url },
      stepConfig: { format: "claude" }
    });
    expect(proxyFormats()).toEqual(["claude"]);
  });

  it("keeps the config format over the detected body shape", async () => {
    await headroomEngine.apply(openaiBody(), {
      config: { enabled: true, url, format: "claude" },
      stepConfig: {}
    });
    expect(proxyFormats()).toEqual(["claude"]);
  });

  it("is a no-op when the engine is disabled", async () => {
    const body = openaiBody();
    const result = await headroomEngine.apply(body, { config: { enabled: false, url }, stepConfig: {} });
    expect(proxy).not.toHaveBeenCalled();
    expect(result.compressed).toBe(false);
    expect(result.body).toBe(body);
  });

  it("is a no-op when the legacy headroom stage already compressed the body", async () => {
    const body = openaiBody();
    const result = await headroomEngine.apply(body, {
      config: { enabled: true, url, headroomApplied: true },
      stepConfig: {}
    });
    expect(proxy).not.toHaveBeenCalled();
    expect(result.compressed).toBe(false);
    expect(result.body).toBe(body);
  });
});
