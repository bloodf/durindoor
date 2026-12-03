import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { handleTtsCore } from "../../open-sse/handlers/ttsCore.js";
import REGISTRY from "../../open-sse/providers/registry/index.js";
import { PROVIDER_MEDIA } from "../../open-sse/providers/index.js";
import { FORMAT_HANDLERS } from "../../open-sse/handlers/ttsProviders/genericFormats.js";
import { AI_PROVIDERS } from "../../src/shared/constants/providers.js";

const AUDIO = new Uint8Array(256).fill(7);

const originalFetch = global.fetch;

function okResponse() {
  return {
    ok: true,
    status: 200,
    headers: new Headers({ "content-type": "audio/mpeg" }),
    arrayBuffer: async () => AUDIO.buffer,
  };
}

describe("Fish Audio TTS provider", () => {
  const entry = REGISTRY.find((e) => e.id === "fish-audio");

  it("is registered as a TTS-only apikey provider", () => {
    expect(entry).toBeDefined();
    expect(entry.category).toBe("apikey");
    expect(entry.serviceKinds).toEqual(["tts"]);
    expect(PROVIDER_MEDIA["fish-audio"]?.ttsConfig?.baseUrl).toBe("https://api.fish.audio/v1/tts");
  });

  it("is visible to the generic dispatcher, which reads AI_PROVIDERS", () => {
    // synthesizeViaConfig() looks the provider up here, not in PROVIDER_MEDIA.
    expect(AI_PROVIDERS["fish-audio"]?.ttsConfig?.format).toBe("fish-audio");
    expect(typeof FORMAT_HANDLERS["fish-audio"]).toBe("function");
  });

  it("exposes the four documented models and the two legacy rows", () => {
    const ids = (entry.ttsConfig.models || []).map((m) => m.id);
    expect(ids).toEqual(["s2.1-pro-free", "s2.1-pro", "s2-pro", "s1", "speech-1.6", "speech-1.5"]);
  });

  it("keeps registry ids and aliases unique", () => {
    const ids = REGISTRY.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    const aliases = REGISTRY.map((e) => e.alias).filter(Boolean);
    expect(new Set(aliases).size).toBe(aliases.length);
  });
});

describe("Fish Audio TTS request shape", () => {
  const handler = FORMAT_HANDLERS["fish-audio"];
  let fetchMock;

  beforeEach(() => {
    fetchMock = vi.fn(async () => okResponse());
    global.fetch = fetchMock;
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  const callArgs = () => {
    const [url, init] = fetchMock.mock.calls.at(-1);
    return { url, init, body: JSON.parse(init.body) };
  };

  it("sends the model as an HTTP header, not in the body", async () => {
    await handler({
      baseUrl: "https://api.fish.audio/v1/tts",
      apiKey: "sk-test",
      text: "xin chào",
      modelId: "s1",
      voiceId: "",
    });

    const { url, init, body } = callArgs();
    expect(url).toBe("https://api.fish.audio/v1/tts");
    expect(init.headers.model).toBe("s1");
    expect(init.headers.Authorization).toBe("Bearer sk-test");
    expect(body).toEqual({ text: "xin chào", format: "mp3" });
  });

  it("maps the voice onto reference_id, and omits it when unset", async () => {
    await handler({ baseUrl: "u", apiKey: "k", text: "t", modelId: "s1", voiceId: "voice-abc" });
    expect(callArgs().body.reference_id).toBe("voice-abc");

    await handler({ baseUrl: "u", apiKey: "k", text: "t", modelId: "s1", voiceId: "" });
    expect(callArgs().body).not.toHaveProperty("reference_id");
  });

  it("defaults to the free model when none is given", async () => {
    await handler({ baseUrl: "u", apiKey: "k", text: "t", modelId: "", voiceId: "" });
    expect(callArgs().init.headers.model).toBe("s2.1-pro-free");
  });

  it("returns base64 audio with its format", async () => {
    const out = await handler({ baseUrl: "u", apiKey: "k", text: "t", modelId: "s1", voiceId: "" });
    expect(out.format).toBe("mp3");
    expect(typeof out.base64).toBe("string");
    expect(out.base64.length).toBeGreaterThan(0);
  });

  it("surfaces the upstream error message", async () => {
    global.fetch = vi.fn(async () => ({
      ok: false,
      status: 402,
      text: async () => JSON.stringify({ message: "Insufficient credit" }),
    }));

    await expect(
      handler({ baseUrl: "u", apiKey: "k", text: "t", modelId: "s1", voiceId: "" }),
    ).rejects.toThrow("Insufficient credit");
  });
});

// handleTtsCore now dispatches fish-audio to the registered native adapter
// (register-native-06-tts); FORMAT_HANDLERS["fish-audio"] above stays the
// generic fallback and is no longer reached for this provider.
describe("Fish Audio TTS core", () => {
  const MP3 = Buffer.concat([Buffer.from("ID3"), Buffer.alloc(253, 7)]);
  const mp3Response = () => new Response(MP3, { status: 200, headers: { "content-type": "audio/mpeg" } });

  beforeEach(() => {
    global.fetch = vi.fn(async () => mp3Response());
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it("synthesizes through handleTtsCore", async () => {
    const result = await handleTtsCore({
      provider: "fish-audio",
      model: "s1/voice-abc",
      input: "xin chào",
      credentials: { apiKey: "fish-key" },
      responseFormat: "json",
    });

    expect(result.success).toBe(true);
    expect(global.fetch).toHaveBeenCalledWith(
      "https://api.fish.audio/v1/tts",
      expect.objectContaining({ headers: expect.objectContaining({ model: "s1", Authorization: "Bearer fish-key" }), redirect: "manual" }),
    );
    expect(JSON.parse(global.fetch.mock.calls[0][1].body)).toEqual({
      text: "xin chào",
      format: "mp3",
      reference_id: "voice-abc",
    });
    await expect(result.response.json()).resolves.toMatchObject({ format: "mp3", audio: MP3.toString("base64") });
  });

  it("treats a catalog model without a slash as the model, not a voice", async () => {
    const result = await handleTtsCore({
      provider: "fish-audio",
      model: "s2.1-pro",
      input: "xin chào",
      credentials: { apiKey: "fish-key" },
    });

    expect(result.success).toBe(true);
    const [, init] = global.fetch.mock.calls[0];
    expect(init.headers.model).toBe("s2.1-pro");
    expect(JSON.parse(init.body)).not.toHaveProperty("reference_id");
  });

  it("fails closed instead of bypassing a strict connection proxy", async () => {
    const result = await handleTtsCore({
      provider: "fish-audio",
      model: "s1",
      input: "xin chào",
      credentials: {
        apiKey: "fish-key",
        providerSpecificData: {
          oauthProxy: { mode: "strict-pool", poolId: "fish-pool" },
        },
      },
    });

    expect(result).toMatchObject({ success: false, status: 502, error: expect.stringContaining("could not connect") });
    // Nothing was sent, so nothing is recorded as possibly billed work.
    expect(result.acceptedJob).toBeUndefined();
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("rejects missing credentials before fetching", async () => {
    const result = await handleTtsCore({
      provider: "fish-audio",
      model: "s1",
      input: "xin chào",
      credentials: {},
    });

    expect(result).toMatchObject({ success: false, status: 401, error: expect.stringContaining("Fish Audio") });
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("never echoes the API key or Fish Audio's own error text", async () => {
    const apiKey = "fish-secret-sentinel";
    global.fetch = vi.fn(async () => new Response(JSON.stringify({ message: `Fish rejected ${apiKey}` }), {
      status: 402,
      headers: { "content-type": "application/json" },
    }));

    const result = await handleTtsCore({
      provider: "fish-audio",
      model: "s1",
      input: "xin chào",
      credentials: { apiKey },
    });

    expect(result).toMatchObject({ success: false, status: 402 });
    expect(result.error).not.toContain(apiKey);
    expect(result.error).not.toContain("Fish rejected");
    await expect(result.response.text()).resolves.not.toContain(apiKey);
  });
});
