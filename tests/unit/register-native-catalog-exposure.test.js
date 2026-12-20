import { describe, expect, it } from "vitest";
import { PROVIDER_MODELS } from "../../open-sse/providers/index.js";
import { ELEVENLABS_MUSIC_CONFIG } from "../../open-sse/services/providerParity/native-elevenlabs-music/config.js";
import { GEMINI_MUSIC_CONFIG } from "../../open-sse/services/providerParity/native-google-music/config.js";

const idsOfKind = (alias, kind) =>
  (PROVIDER_MODELS[alias] || []).filter((m) => m.kind === kind).map((m) => m.id);

describe("register-native catalog exposure", () => {
  it("publishes every ElevenLabs music model as a music row", () => {
    const music = idsOfKind("el", "music");
    expect(music).toEqual(expect.arrayContaining(["music_v1", "music_v2", "music_v2_5"]));
    for (const { id } of ELEVENLABS_MUSIC_CONFIG.models) expect(music).toContain(id);
  });

  it("keeps the existing ElevenLabs STT and TTS rows", () => {
    expect(idsOfKind("el", "stt")).toEqual(expect.arrayContaining(["scribe_v1", "scribe_v2"]));
    expect(idsOfKind("el", "tts")).toContain("eleven_v3");
  });

  it("publishes every Google (Lyria) music model as a music row", () => {
    const music = idsOfKind("gemini", "music");
    expect(GEMINI_MUSIC_CONFIG.models.length).toBeGreaterThan(0);
    for (const { id } of GEMINI_MUSIC_CONFIG.models) expect(music).toContain(id);
  });

  it("makes gemini-3.5-transcribe-live discoverable as STT and keeps its live row", () => {
    expect(idsOfKind("gemini", "stt")).toContain("gemini-3.5-transcribe-live");
    expect(idsOfKind("gemini", "live")).toContain("gemini-3.5-transcribe-live");
    expect(idsOfKind("gemini", "stt")).toContain("gemini-3.5-transcribe");
  });

  it("pins the OpenAI catalog size (98 rows plus gpt-6.3-astra)", () => {
    expect(PROVIDER_MODELS.openai).toHaveLength(99);
  });
});
