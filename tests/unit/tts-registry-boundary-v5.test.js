// Core TTS reads ttsConfig from the open-sse registry (PROVIDER_MEDIA), never
// from the app provider list. The transport and the dispatch guard are inert
// spies and every provider/credential below is synthetic: nothing is sent.
import { Buffer } from "node:buffer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ transport: vi.fn(), appReads: [] }));

vi.mock("../../open-sse/utils/proxyFetch.js", async (importOriginal) => ({
  ...(await importOriginal()),
  proxyAwareFetch: m.transport,
}));
// Decoy app metadata: it claims every id is a MiniMax provider on another host.
// Any core read of it would change the URL or let a guard through.
vi.mock("@/shared/constants/providers", () => ({
  AI_PROVIDERS: new Proxy({}, {
    get: (_target, id) => {
      m.appReads.push(id);
      return { ttsConfig: { baseUrl: "https://app-metadata.invalid/tts", authType: "none", format: "minimax-tts" } };
    },
  }),
}));

import { handleTtsCore, MINIMAX_DISPATCH_GUARD } from "../../open-sse/handlers/ttsCore.js";
import { synthesizeViaConfig } from "../../open-sse/handlers/ttsProviders/index.js";
import { PROVIDER_MEDIA } from "../../open-sse/providers/index.js";
import { resolveCredentialProxyOptions } from "../../open-sse/services/oauthCredentialManager.js";

const SYNTHETIC = "synthetic-registry-tts";
const SPEECH_URL = "https://synthetic-tts.invalid/v1/audio/speech";
const AUDIO = Buffer.alloc(200, 7);
const CREDENTIALS = {
  apiKey: "synthetic-key",
  providerSpecificData: { proxyMode: "pool", proxyPoolId: "synthetic-pool" },
};
const synthesize = (provider, extra = {}) =>
  handleTtsCore({ provider, model: "synthetic-model/voice-9", input: "  Speak, friend.  ", credentials: CREDENTIALS, ...extra });
const register = (id, ttsConfig) => { PROVIDER_MEDIA[id] = { ttsConfig }; };
const sentBody = () => JSON.parse(m.transport.mock.calls[0][1].body);

let directFetch;

beforeEach(() => {
  m.appReads.length = 0;
  m.transport.mockReset();
  directFetch = vi.fn(async () => { throw new Error("unexpected direct fetch"); });
  vi.stubGlobal("fetch", directFetch);
  register(SYNTHETIC, {
    baseUrl: SPEECH_URL,
    authType: "apikey",
    format: "openai",
    defaultVoice: "voice-default",
    models: [{ id: "synthetic-model" }],
  });
});

afterEach(() => {
  delete PROVIDER_MEDIA[SYNTHETIC];
  expect(m.appReads).toEqual([]);
  expect(directFetch).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});

describe("generic synthesis uses registry ttsConfig", () => {
  beforeEach(() => {
    m.transport.mockImplementation(async () => new Response(AUDIO, { headers: { "content-type": "audio/mpeg" } }));
  });

  it("forwards URL, credential, model, voice and proxy policy, and returns the audio", async () => {
    const result = await synthesize(SYNTHETIC);

    expect(result.success).toBe(true);
    expect(result.response.headers.get("content-type")).toBe("audio/mpeg");
    expect(Buffer.from(await result.response.arrayBuffer())).toEqual(AUDIO);
    expect(m.transport).toHaveBeenCalledTimes(1);
    const [url, init, proxyOptions] = m.transport.mock.calls[0];
    expect(url).toBe(SPEECH_URL);
    expect(init.headers.Authorization).toBe("Bearer synthetic-key");
    expect(sentBody()).toMatchObject({ model: "synthetic-model", voice: "voice-9", input: "Speak, friend." });
    expect(proxyOptions).toEqual(resolveCredentialProxyOptions(CREDENTIALS));
  });

  it("applies the configured default model and voice, and formats a JSON response", async () => {
    const result = await synthesize(SYNTHETIC, { model: "", responseFormat: "json" });

    expect(sentBody()).toMatchObject({ model: "synthetic-model", voice: "voice-default" });
    expect(await result.response.json()).toEqual({ audio: AUDIO.toString("base64"), format: "mp3" });
  });

  it("requires a credential unless the registry config says authType none", async () => {
    const refused = await synthesize(SYNTHETIC, { credentials: {} });
    expect(refused.success).toBe(false);
    expect(refused.error).toBe(`${SYNTHETIC} API key required`);
    expect(m.transport).not.toHaveBeenCalled();

    PROVIDER_MEDIA[SYNTHETIC].ttsConfig.authType = "none";
    expect((await synthesize(SYNTHETIC, { credentials: {} })).success).toBe(true);
    expect(m.transport.mock.calls[0][1].headers).not.toHaveProperty("Authorization");
  });
});

describe("unsupported configuration", () => {
  it.each(["synthetic-unregistered", "constructor", "__proto__", SYNTHETIC.toUpperCase()])(
    "refuses %s without sending",
    async (provider) => {
      const result = await synthesize(provider);

      expect(result.status).toBe(400);
      expect(result.error).toBe(`Provider '${provider}' does not support TTS via this route.`);
      expect(m.transport).not.toHaveBeenCalled();
    },
  );

  it("returns null for a missing ttsConfig or an unknown format", async () => {
    PROVIDER_MEDIA[SYNTHETIC] = { serviceKinds: ["tts"] };
    expect(await synthesizeViaConfig(SYNTHETIC, "hello", "", CREDENTIALS)).toBeNull();
    register(SYNTHETIC, { baseUrl: SPEECH_URL, format: "synthetic-unknown" });
    expect(await synthesizeViaConfig(SYNTHETIC, "hello", "", CREDENTIALS)).toBeNull();
    expect(m.transport).not.toHaveBeenCalled();
  });
});

describe("MiniMax dispatch guard", () => {
  const minimaxReply = async () => new Response(JSON.stringify({ data: { audio: AUDIO.toString("hex") } }));

  beforeEach(() => {
    m.transport.mockImplementation(minimaxReply);
  });

  it("accepts a registry minimax-tts config and checks the exact body before sending", async () => {
    register(SYNTHETIC, { baseUrl: SPEECH_URL, authType: "apikey", format: "minimax-tts" });
    const guard = vi.fn(async () => { expect(m.transport).not.toHaveBeenCalled(); });
    const result = await synthesize(SYNTHETIC, { responseFormat: "json", [MINIMAX_DISPATCH_GUARD]: guard });

    expect(result.success).toBe(true);
    expect(guard).toHaveBeenCalledTimes(1);
    expect(m.transport.mock.calls[0][0]).toBe(SPEECH_URL);
    expect(guard.mock.calls[0][0]).toBe(m.transport.mock.calls[0][1].body);
  });

  it.each(["minimax", "minimax-cn"])("reaches the registered %s endpoint", async (provider) => {
    const guard = vi.fn(async () => {});
    const result = await synthesize(provider, { [MINIMAX_DISPATCH_GUARD]: guard });

    expect(result.success).toBe(true);
    expect(guard).toHaveBeenCalledTimes(1);
    expect(m.transport.mock.calls[0][0]).toBe(PROVIDER_MEDIA[provider].ttsConfig.baseUrl);
  });

  it("sends nothing when the guard rejects", async () => {
    const guard = vi.fn(async () => { throw Object.assign(new Error("voice not owned"), { status: 403 }); });
    const result = await synthesize("minimax", { [MINIMAX_DISPATCH_GUARD]: guard });

    expect(result.status).toBe(403);
    expect(m.transport).not.toHaveBeenCalled();
  });

  // openai has an adapter, which takes precedence over its registry config.
  it.each([SYNTHETIC, "together", "openai", "synthetic-unregistered", "__proto__"])(
    "fails closed for %s",
    async (provider) => {
      const guard = vi.fn();
      const result = await synthesize(provider, { [MINIMAX_DISPATCH_GUARD]: guard });

      expect(result.status).toBe(500);
      expect(result.error).toBe("TTS dispatch guard is not supported for this provider");
      expect(guard).not.toHaveBeenCalled();
      expect(m.transport).not.toHaveBeenCalled();
    },
  );

  it("fails closed for a guard that is not a function", async () => {
    const result = await synthesize("minimax", { [MINIMAX_DISPATCH_GUARD]: "synthetic" });

    expect(result.status).toBe(500);
    expect(m.transport).not.toHaveBeenCalled();
  });
});
