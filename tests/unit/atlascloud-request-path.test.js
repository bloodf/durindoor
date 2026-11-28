/**
 * Atlas Cloud offline request-path proof (#2034, Refs #1072).
 *
 * The frozen upstream head decolua/9router#4849 (head 8d5a697f2198553d13064f731dde57fe8a688eb8,
 * base 5ae63d22847e07042e235b40e1d926b65e509013, diffSHA256
 * e5453ee4beb47431de0a4d0c19d48954141045809fca7eea52f29e4bfc4c4afc) contributes the Atlas
 * registry entry only — it carries no executor or translator code. The dispatch asserted
 * here is durindoor's own registered executor (open-sse/executors/index.js -> DefaultExecutor)
 * plus the shared translator, driven against a closed mock network.
 *
 * Synthetic fixtures only: no Atlas account, no live network, no real credential.
 * This proves the offline request path for the frozen registry entry. It says nothing
 * about the live Atlas service and nothing about AvalAI services, logo or alias facets.
 */
import "../translator/registerAll.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getExecutor, hasSpecializedExecutor } from "../../open-sse/executors/index.js";
import { FORMATS } from "../../open-sse/translator/formats.js";
import { initState, translateRequest, translateResponse } from "../../open-sse/translator/index.js";
import { translateNonStreamingResponse } from "../../open-sse/handlers/chatCore/nonStreamingHandler.js";

const ATLAS_URL = "https://api.atlascloud.ai/v1/chat/completions";
const ATLAS_KEY = "sk-atlas-synthetic-0049";
const MODEL = "deepseek-ai/deepseek-v4-pro";

function chatCompletion(content = "atlas-ok") {
  return {
    id: "chatcmpl-atlas-1",
    object: "chat.completion",
    created: 1_800_000_000,
    model: MODEL,
    choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }],
    usage: { prompt_tokens: 11, completion_tokens: 5, total_tokens: 16 },
  };
}

function sseResponse(chunks) {
  const body = chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join("") + "data: [DONE]\n\n";
  return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
}

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), { status, headers: { "content-type": "application/json" } });
}

/** The closed mock network: only the Atlas chat endpoint answers. */
function installNetwork(handler) {
  const fetchMock = vi.fn(async (url, init) => {
    if (url !== ATLAS_URL) throw new Error(`unexpected request to ${url}`);
    return handler(init);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const credentials = () => ({ apiKey: ATLAS_KEY, connectionId: "conn-atlas-synthetic" });

describe("Atlas Cloud offline request path (#2034)", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("routes the registry entry to the default executor and the Atlas endpoint", () => {
    // Control: the frozen registry entry selects the shared executor, not a bespoke one.
    expect(hasSpecializedExecutor("atlascloud")).toBe(false);
    const executor = getExecutor("atlascloud");
    expect(executor.getProvider()).toBe("atlascloud");
    expect(executor.buildUrl(MODEL, false)).toBe(ATLAS_URL);
  });

  it("POSTs to the Atlas chat endpoint with the bearer credential, model and messages", async () => {
    const fetchMock = installNetwork(async () => jsonResponse(chatCompletion()));
    const body = { model: MODEL, messages: [{ role: "user", content: "ping" }] };

    const result = await getExecutor("atlascloud").execute({
      model: MODEL,
      body,
      stream: false,
      credentials: credentials(),
      proxyOptions: { disableEnvProxy: true },
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(ATLAS_URL);
    expect(init.method).toBe("POST");
    expect(init.headers.Authorization).toBe(`Bearer ${ATLAS_KEY}`);
    expect(init.headers["Content-Type"]).toBe("application/json");
    const sent = JSON.parse(init.body);
    expect(sent.model).toBe(MODEL);
    expect(sent.messages).toEqual([{ role: "user", content: "ping" }]);
    expect(result.url).toBe(ATLAS_URL);
    expect(result.response.status).toBe(200);
  });

  it("maps the buffered Atlas response onto the client's requested format", async () => {
    installNetwork(async () => jsonResponse(chatCompletion("atlas-buffered")));
    const result = await getExecutor("atlascloud").execute({
      model: MODEL,
      body: { model: MODEL, messages: [{ role: "user", content: "ping" }] },
      stream: false,
      credentials: credentials(),
      proxyOptions: { disableEnvProxy: true },
    });

    const upstream = await result.response.json();
    expect(upstream.choices[0].message.content).toBe("atlas-buffered");
    // A Claude client against an OpenAI-wire upstream gets the Anthropic Messages shape.
    const claude = translateNonStreamingResponse(upstream, FORMATS.OPENAI, FORMATS.CLAUDE, { model: MODEL });
    expect(claude.type).toBe("message");
    expect(claude.role).toBe("assistant");
    expect(claude.content).toEqual([{ type: "text", text: "atlas-buffered" }]);
  });

  it("maps streamed Atlas SSE chunks onto client stream events", async () => {
    const fetchMock = installNetwork(async () => sseResponse([
      { id: "chatcmpl-atlas-2", object: "chat.completion.chunk", created: 1_800_000_000, model: MODEL, choices: [{ index: 0, delta: { role: "assistant", content: "atlas-" }, finish_reason: null }] },
      { id: "chatcmpl-atlas-2", object: "chat.completion.chunk", created: 1_800_000_000, model: MODEL, choices: [{ index: 0, delta: { content: "stream" }, finish_reason: null }] },
      { id: "chatcmpl-atlas-2", object: "chat.completion.chunk", created: 1_800_000_000, model: MODEL, choices: [{ index: 0, delta: {}, finish_reason: "stop" }] },
    ]));

    const result = await getExecutor("atlascloud").execute({
      model: MODEL,
      body: { model: MODEL, messages: [{ role: "user", content: "ping" }], stream: true },
      stream: true,
      credentials: credentials(),
      proxyOptions: { disableEnvProxy: true },
    });

    const [, init] = fetchMock.mock.calls[0];
    expect(init.headers.Accept).toBe("text/event-stream");
    expect(JSON.parse(init.body).stream).toBe(true);

    const raw = await result.response.text();
    const frames = raw.split("\n\n").filter((frame) => frame.startsWith("data: ") && !frame.includes("[DONE]"))
      .map((frame) => JSON.parse(frame.slice(6)));
    expect(frames).toHaveLength(3);

    // The chunk arrives in the upstream (OpenAI) format; the translator projects it
    // onto the format the client asked for (Claude here).
    const state = initState(FORMATS.OPENAI);
    const events = frames.flatMap((frame) => translateResponse(FORMATS.OPENAI, FORMATS.CLAUDE, frame, state) || []);
    const text = events.filter((event) => event?.type === "content_block_delta").map((event) => event.delta?.text).join("");
    expect(text).toBe("atlas-stream");
    const types = events.map((event) => event?.type);
    expect(types[0]).toBe("message_start");
    expect(types).toContain("content_block_delta");
    expect(types).toContain("message_delta");
    expect(types.at(-1)).toBe("message_stop");
  });

  it("translates a Claude-format request onto the Atlas OpenAI wire", async () => {
    const fetchMock = installNetwork(async () => jsonResponse(chatCompletion()));
    const claudeBody = {
      model: MODEL,
      max_tokens: 64,
      system: "be terse",
      messages: [{ role: "user", content: [{ type: "text", text: "ping" }] }],
    };
    const translated = translateRequest(FORMATS.CLAUDE, FORMATS.OPENAI, MODEL, claudeBody, false, credentials(), "atlascloud");
    expect(translated).toBeTruthy();

    await getExecutor("atlascloud").execute({
      model: MODEL,
      body: { ...translated, model: MODEL },
      stream: false,
      credentials: credentials(),
      proxyOptions: { disableEnvProxy: true },
    });

    const [, init] = fetchMock.mock.calls[0];
    const sent = JSON.parse(init.body);
    expect(sent.model).toBe(MODEL);
    expect(sent.messages.some((message) => message.role === "system" && message.content === "be terse")).toBe(true);
    expect(sent.messages.at(-1)).toEqual({ role: "user", content: "ping" });
  });

  it("does not mutate the Atlas credentials during dispatch", async () => {
    installNetwork(async () => jsonResponse(chatCompletion()));
    const creds = credentials();
    const before = JSON.stringify(creds);

    await getExecutor("atlascloud").execute({
      model: MODEL,
      body: { model: MODEL, messages: [{ role: "user", content: "ping" }] },
      stream: false,
      credentials: creds,
      proxyOptions: { disableEnvProxy: true },
    });

    expect(JSON.stringify(creds)).toBe(before);
  });

  it("surfaces an upstream rejection instead of reporting success", async () => {
    const fetchMock = installNetwork(async () => jsonResponse({ error: { message: "invalid api key" } }, 401));

    const result = await getExecutor("atlascloud").execute({
      model: MODEL,
      body: { model: MODEL, messages: [{ role: "user", content: "ping" }] },
      stream: false,
      credentials: credentials(),
      proxyOptions: { disableEnvProxy: true },
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.response.ok).toBe(false);
    expect(result.response.status).toBe(401);
    expect((await result.response.json()).error.message).toBe("invalid api key");
  });

  it("refuses to leave the process when the connection demands a strict proxy", async () => {
    const fetchMock = installNetwork(async () => jsonResponse(chatCompletion()));

    await expect(getExecutor("atlascloud").execute({
      model: MODEL,
      body: { model: MODEL, messages: [{ role: "user", content: "ping" }] },
      stream: false,
      credentials: credentials(),
      proxyOptions: { strictProxy: true },
      // One transport attempt: the guard is proven, without the retry ladder.
      requestPolicy: { maxTransportAttempts: 1 },
    })).rejects.toThrow(/Proxy required but unavailable/);

    expect(fetchMock).not.toHaveBeenCalled();
  });
});
