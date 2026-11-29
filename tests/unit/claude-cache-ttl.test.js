import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import "../translator/registerAll.js";
import { parseClaudeCacheTtl } from "../../open-sse/config/runtimeConfig.js";
import { anchorClaudeCache, prepareClaudeRequest } from "../../open-sse/translator/formats/claude.js";
import { translateRequest } from "../../open-sse/translator/index.js";
import { FORMATS } from "../../open-sse/translator/formats.js";

const short = { type: "ephemeral" };
const long = { type: "ephemeral", ttl: "1h" };
const text = (text) => ({ type: "text", text });
const fixture = () => ({
  model: "claude-sonnet-4-5", max_tokens: 1024,
  system: [text("Instructions")],
  tools: [{ name: "read", input_schema: { type: "object", properties: {} } }],
  messages: [
    { role: "user", content: [text("Hello")] },
    { role: "assistant", content: [text("Hi")] },
    { role: "user", content: [text("Continue")] },
  ],
});
const markers = (body) => [...(body.tools ?? []), ...(body.system ?? []),
  ...body.messages.flatMap((m) => Array.isArray(m.content) ? m.content : [])]
  .filter((b) => b.cache_control).map((b) => b.cache_control);
const prepare = (body, ttl) => prepareClaudeRequest(body, "claude", null, null, null, null, null, null, false, { messageCacheTtl: ttl });

describe("Claude conversation cache TTL", () => {
  it.each([undefined, null, "", "60m", "5m", "bogus"])("defaults unsupported parser input %s to 5m", (raw) => {
    expect(parseClaudeCacheTtl(raw)).toBe("5m");
  });
  it.each(["1h", " 1H "])("parses %s", (raw) => expect(parseClaudeCacheTtl(raw)).toBe("1h"));
  it.each(["1h", "5m", undefined])("threads %s through passthrough and preparation", (ttl) => {
    const expected = ttl === "1h" ? long : short;
    for (const out of [anchorClaudeCache(fixture(), "claude", { messageCacheTtl: ttl }), prepare(fixture(), ttl)]) {
      expect(markers(out)).toEqual([long, long, expected]);
    }
  });
  it.each([FORMATS.OPENAI, FORMATS.CLAUDE])("threads TTL through translator source %s", (source) => {
    const body = source === FORMATS.CLAUDE ? fixture() : { messages: [
      { role: "system", content: "Instructions" }, { role: "user", content: "Hello" },
      { role: "assistant", content: "Hi" }, { role: "user", content: "Continue" },
    ] };
    const original = structuredClone(body);
    const out = translateRequest(source, FORMATS.CLAUDE, "claude-sonnet-4-5", body, false, null, "claude", null, [], null, null, { claudeCacheTtl: "1h" });
    expect(out.messages[1].content.at(-1).cache_control).toEqual(long);
    expect(body).toEqual(original);
  });
  it.each(["1h", "5m"])("handles a full marker budget with %s", (ttl) => {
    const body = fixture();
    body.messages[0].content[0].cache_control = short;
    body.messages[1].content[0].cache_control = short;
    const out = anchorClaudeCache(body, "claude", { messageCacheTtl: ttl });
    expect(markers(out)).toEqual([long, long, ttl === "1h" ? long : short, ttl === "1h" ? long : short]);
  });
  it("raises preserved translated markers within the four-marker budget", () => {
    const body = fixture();
    body.messages[0].content[0].cache_control = short;
    body.messages[1].content[0].cache_control = short;
    const out = prepareClaudeRequest(body, "claude", null, null, null, null, null, null, true, { messageCacheTtl: "1h" });
    expect(markers(out)).toEqual([long, long, long, long]);
  });
  it("preserves native opaque thinking and signatures while anchoring text", () => {
    const body = fixture();
    const thinking = { type: "thinking", thinking: "reason", signature: "opaque-client-signature" };
    const redacted = { type: "redacted_thinking", data: "opaque-data" };
    body.messages[1].content.unshift(thinking, redacted);
    const out = anchorClaudeCache(body, "claude", { messageCacheTtl: "1h" });
    expect(out.messages[1].content).toEqual([thinking, redacted, { type: "text", text: "Hi", cache_control: long }]);
  });
  it("preserves explicit client 1h and unrelated image/tool shapes", () => {
    const body = fixture();
    body.messages[1].content.push({ type: "image", source: { type: "base64", media_type: "image/png", data: "AA==" }, cache_control: long });
    const image = structuredClone(body.messages[1].content[1]);
    const tool = structuredClone(body.tools[0]);
    const out = prepare(body, "5m");
    expect(out.messages[1].content[1]).toEqual(image);
    expect(out.tools[0]).toEqual({ ...tool, cache_control: long });
  });
  it.each(["1h", "5m"])("uses %s on tool-use anchors without changing tool results", (ttl) => {
    const body = fixture();
    body.messages[1].content = [{ type: "tool_use", id: "call1", name: "read", input: { path: "a" } }];
    body.messages[2].content = [{ type: "tool_result", tool_use_id: "call1", content: [{ type: "text", text: "file" }] }];
    for (const out of [anchorClaudeCache(structuredClone(body), "claude", { messageCacheTtl: ttl }), prepare(structuredClone(body), ttl)]) {
      expect(out.messages[2].content[0]).toEqual(body.messages[2].content[0]);
      expect(out.messages[1].content[0].cache_control).toEqual(ttl === "1h" ? long : short);
      expect(markers(out)).toHaveLength(3);
    }
  });
  it("leaves unrelated OpenAI same-format requests unchanged", () => {
    const body = { model: "gpt-4o", messages: [{ role: "user", content: "Hello" }], temperature: 0.4 };
    const original = structuredClone(body);
    const out = translateRequest(FORMATS.OPENAI, FORMATS.OPENAI, "gpt-4o", body, false, null, "openai", null, [], null, null, { claudeCacheTtl: "1h" });
    expect(out.messages).toEqual(original.messages);
    expect(out.temperature).toBe(0.4);
    expect(body).toEqual(original);
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });
  it("uses env only for an absent setting and never seeds a persisted default", async () => {
    vi.stubEnv("CLAUDE_CACHE_TTL", " 1H ");
    vi.stubEnv("DATA_DIR", mkdtempSync(join(tmpdir(), "durindoor-ttl-")));
    vi.resetModules();
    const { resolveClaudeCacheTtl } = await import("../../open-sse/config/runtimeConfig.js");
    const { DEFAULT_SETTINGS_SCHEMA, validateSettingsPatch } = await import("../../src/lib/settings/settingsSchema.js");
    expect(validateSettingsPatch({ claudeCacheTtl: "1h" })).toEqual([]);
    expect(DEFAULT_SETTINGS_SCHEMA).not.toHaveProperty("claudeCacheTtl");
    expect(resolveClaudeCacheTtl(undefined)).toBe("1h");
    expect(resolveClaudeCacheTtl("5m")).toBe("5m");
    expect(resolveClaudeCacheTtl(null)).toBe("5m");
    expect(resolveClaudeCacheTtl("bad")).toBe("5m");
    const { getSettings, updateSettings } = await import("../../src/lib/db/repos/settingsRepo.js");
    expect(await getSettings()).not.toHaveProperty("claudeCacheTtl");
    await updateSettings({ claudeCacheTtl: "5m" });
    expect(resolveClaudeCacheTtl((await getSettings()).claudeCacheTtl)).toBe("5m");
    await updateSettings({ claudeCacheTtl: "1h" });
    expect(resolveClaudeCacheTtl((await getSettings()).claudeCacheTtl)).toBe("1h");
  });
});
