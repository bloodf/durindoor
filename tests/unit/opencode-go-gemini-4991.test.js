import "../translator/registerAll.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FORMATS } from "../../open-sse/translator/formats.js";
import { translateRequest } from "../../open-sse/translator/index.js";
import { OpenCodeGoExecutor } from "../../open-sse/executors/opencode-go.js";
import { getModelSupportedFormats, getModelTargetFormat, isValidModel } from "../../open-sse/config/providerModels.js";
import { resolveRequestTransport } from "../../open-sse/handlers/chatCore.js";
import { resolveTransport } from "../../open-sse/services/provider.js";

const { fetchMock } = vi.hoisted(() => ({ fetchMock: vi.fn() }));
vi.mock("../../open-sse/utils/proxyFetch.js", async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, proxyAwareFetch: (...args) => args[2]?.strictProxy ? actual.proxyAwareFetch(...args) : fetchMock(...args) };
});
const MODEL = "gemini-4-argon-contributor";
const BASE = "https://opencode.ai/inference/go/v1/models";
const credentials = () => Object.freeze({
  apiKey: "mock-key", accessToken: "mock-token", connectionId: "mock-connection",
  rawHeaders: Object.freeze({ "x-opencode-session": "untrusted" }),
  runtimeTransport: Object.freeze({ format: FORMATS.OPENAI, baseUrl: "https://invalid.example/chat" }),
});
const body = () => ({ contents: [{ role: "user", parts: [{ text: "hello" }] }], generationConfig: { maxOutputTokens: 1234 } });

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "ok" }] } }] }), { headers: { "content-type": "application/json" } }));
});

describe("frozen #4991 OpenCode Go Gemini", () => {
  it("recognizes the Google family without changing admission or other providers", () => {
    for (const alias of ["opencode-go", "ocg"]) {
      for (const model of [MODEL, "gemini-future", "GeMiNi-future(max)"]) {
        expect(getModelTargetFormat(alias, model)).toBe(FORMATS.GEMINI);
        expect(getModelSupportedFormats(alias, model)).toEqual([FORMATS.GEMINI]);
      }
      expect(isValidModel(alias, MODEL)).toBe(alias === "opencode-go");
      expect(isValidModel(alias, "gemini-future")).toBe(false);
      expect(isValidModel(alias, "gemini-future", new Set([alias]))).toBe(true);
      expect(isValidModel(alias, "mystery-future")).toBe(false);
    }
    expect(getModelTargetFormat("opencode-zen", "gemini-future")).toBeNull();
    expect(getModelSupportedFormats("opencode-zen", "gemini-future")).toBeNull();
    expect(getModelTargetFormat("openai", "gemini-future")).toBeNull();
  });

  it.each(["longcat-2.5-preview-free", "step-5-preview", "beam-free"])("keeps %s on the chat lane", async (model) => {
    expect(isValidModel("opencode-go", model)).toBe(true);
    expect(getModelSupportedFormats("opencode-go", model)).toEqual([FORMATS.OPENAI]);
    const resolved = resolveRequestTransport({ provider: "opencode-go", alias: "ocg", model, sourceFormat: FORMATS.CLAUDE, credentials: credentials() });
    expect(resolved.targetFormat).toBe(FORMATS.OPENAI);
    expect(resolved.runtimeTransport.baseUrl).toBe("https://opencode.ai/inference/go/openai/v1/chat/completions");
    await new OpenCodeGoExecutor().execute({ model, body: { model, messages: [{ role: "user", content: "hello" }], max_tokens: 1234 }, stream: false, credentials: { ...credentials(), runtimeTransport: resolved.runtimeTransport } });
    expect(fetchMock.mock.lastCall[0]).toBe(resolved.runtimeTransport.baseUrl);
    expect(fetchMock.mock.lastCall[1].headers.Authorization).toBe("Bearer mock-key");
    expect(JSON.parse(fetchMock.mock.lastCall[1].body).max_tokens).toBe(1234);
  });

  it.each([FORMATS.GEMINI, FORMATS.OPENAI, FORMATS.CLAUDE])("resolves %s input to native Google wire", (sourceFormat) => {
    const resolved = resolveRequestTransport({ provider: "opencode-go", alias: "ocg", model: MODEL, sourceFormat, credentials: credentials() });
    expect(resolved.targetFormat).toBe(FORMATS.GEMINI);
    expect(resolved.runtimeTransport).toMatchObject({ baseUrl: BASE, auth: { header: "x-goog-api-key", scheme: "raw" } });
  });

  it.each([false, true])("dispatches real executor with stream=%s and immutable credentials", async (stream) => {
    const executor = new OpenCodeGoExecutor();
    const shared = credentials();
    if (stream) fetchMock.mockResolvedValueOnce(new Response('data: {"candidates":[]}\n\n', { headers: { "content-type": "text/event-stream" } }));
    const result = await executor.execute({ model: MODEL, body: { ...body(), model: MODEL, stream }, stream, credentials: shared, providerSessionId: "conversation", clientTool: "cli" });
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe(`${BASE}/${MODEL}:${stream ? "streamGenerateContent?alt=sse" : "generateContent"}`);
    expect(options.headers["x-goog-api-key"]).toBe("mock-key");
    expect(options.headers.Authorization).toBeUndefined();
    expect(options.headers["x-api-key"]).toBeUndefined();
    expect(options.headers["anthropic-version"]).toBeUndefined();
    expect(options.headers["x-opencode-session"]).toMatch(/^ses_[a-f0-9]{32}$/);
    expect(options.redirect).toBe("error");
    expect(JSON.parse(options.body)).toEqual(body());
    expect(shared.runtimeTransport.baseUrl).toBe("https://invalid.example/chat");
    expect(shared).not.toHaveProperty("_openCodeGoAgentSession");
    expect(result.response.headers.get("content-type")).toBe(stream ? "text/event-stream" : "application/json");
    expect(await result.response.text()).toContain(stream ? "data:" : "candidates");
  });

  it.each([FORMATS.OPENAI, FORMATS.CLAUDE])("translates and dispatches %s text with its token cap", async (sourceFormat) => {
    const input = sourceFormat === FORMATS.OPENAI ? { messages: [{ role: "user", content: "hello" }], max_tokens: 1234 } : { messages: [{ role: "user", content: [{ type: "text", text: "hello" }] }], max_tokens: 1234 };
    const translated = translateRequest(sourceFormat, FORMATS.GEMINI, MODEL, input, false, { ...credentials() }, "opencode-go");
    await new OpenCodeGoExecutor().execute({ model: MODEL, body: translated, stream: false, credentials: credentials() });
    const wire = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(wire.contents).toContainEqual({ role: "user", parts: [{ text: "hello" }] });
    expect(wire.generationConfig.maxOutputTokens).toBe(1234);
    expect(wire.messages).toBeUndefined();
  });

  it("keeps sessions isolated across Google and the existing lanes", async () => {
    const executor = new OpenCodeGoExecutor();
    const sessions = [];
    for (const [model, format, session] of [[MODEL, FORMATS.GEMINI, "a"], ["glm-5.2", FORMATS.OPENAI, "a"], [MODEL, FORMATS.GEMINI, "b"]]) {
      await executor.execute({ model, stream: false, body: model === MODEL ? body() : { messages: [{ role: "user", content: "hello" }] }, credentials: { ...credentials(), runtimeTransport: resolveTransport("opencode-go", format) }, providerSessionId: session, clientTool: "cli" });
      sessions.push(fetchMock.mock.lastCall[1].headers["x-opencode-session"]);
    }
    expect(sessions[0]).toBe(sessions[1]);
    expect(sessions[0]).not.toBe(sessions[2]);
    expect(fetchMock.mock.calls[1][1].headers.Authorization).toBe("Bearer mock-key");
  });

  it.each(["gemini-../secret", "gemini-a?key=x", "gemini-a#fragment", "gemini-a%2fsecret", "gemini-a\\secret", "gemini-a(unknown)"])("rejects unsafe model segment %s", (model) => {
    expect(() => new OpenCodeGoExecutor().buildUrl(model, false)).toThrow("Invalid OpenCode Go Gemini model path");
  });

  it("strips recognized effort only and keeps the pinned origin", () => {
    expect(new OpenCodeGoExecutor().buildUrl(`${MODEL}(max)`, false, 0, credentials())).toBe(`${BASE}/${MODEL}:generateContent`);
  });

  it("enforces the real strict-proxy guard before any outbound dispatch", async () => {
    await expect(new OpenCodeGoExecutor().execute({ model: MODEL, body: body(), stream: false, credentials: credentials(), proxyOptions: { strictProxy: true } })).rejects.toThrow(/Proxy required/);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
