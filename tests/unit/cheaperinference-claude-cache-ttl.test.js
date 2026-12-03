// Cheaper Inference Claude cache TTL on the translated Messages route.
//
// OmniRoute #21262 (cheaper-inference/OmniRoute, head
// bacea4356e06f06e95f6263c79b30ba5ae63ddd0) sends Cheaper Inference's Claude
// models to the gateway's native /v1/messages endpoint. Cheaper Inference is
// NOT a native client pair: NATIVE_PAIRS in open-sse/utils/clientDetector.js
// maps the claude client to claude/anthropic only, so a Claude Code request is
// translated instead of passed through losslessly. The conversation cache TTL
// therefore reaches the wire through the translator's prepareClaudeRequest
// call, with the system/tool head anchors pinned to 1h.
//
// Only the network is mocked. The real routing, executor and translator run,
// and the serialized outbound request is captured where it leaves the process.
import net from "node:net";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const MESSAGES_URL = "https://api.cheaperinference.com/v1/messages";
const MODEL = "claude-sonnet-4.6";
const API_KEY = "test-key";

const upstream = vi.hoisted(() => ({ calls: [] }));
const syntheticUpstream = vi.hoisted(() => async (url, init = {}) => {
  const target = String(url);
  if (!target.startsWith("https://api.cheaperinference.com/")) throw new Error(`unexpected URL: ${target}`);
  upstream.calls.push({ url: target, headers: new Headers(init.headers), body: JSON.parse(init.body) });
  return Response.json({
    id: "msg_1", type: "message", role: "assistant", model: MODEL,
    content: [{ type: "text", text: "pong" }], stop_reason: "end_turn",
    usage: { input_tokens: 3, output_tokens: 1 },
  });
});

vi.mock("../../open-sse/utils/proxyFetch.js", async (importOriginal) => ({
  ...(await importOriginal()),
  proxyAwareFetch: vi.fn(syntheticUpstream),
}));
vi.mock("@/lib/usageDb.js", () => ({
  trackPendingRequest: vi.fn(), finishActiveSession: vi.fn(), saveRequestUsage: vi.fn(async () => {}),
  appendRequestLog: vi.fn(async () => {}), saveRequestDetail: vi.fn(async () => {}),
}));

// runtimeConfig reads CLAUDE_CACHE_TTL once at module initialization, so the
// environment has to be in place before the translator chain is imported. The
// settings store gets its own data directory: the host data dir must not be
// touched by a test run.
vi.stubEnv("CLAUDE_CACHE_TTL", "1h");
vi.stubEnv("DATA_DIR", mkdtempSync(join(tmpdir(), "durindoor-cinf-ttl-")));

await import("../translator/registerAll.js");
const { handleAppChatCore: handleChatCore } = await import("../../src/sse/services/chatCoreRuntime.js");
const { isNativePassthrough } = await import("../../open-sse/utils/clientDetector.js");
const { getSettings, updateSettings } = await import("../../src/lib/db/repos/settingsRepo.js");

vi.stubGlobal("fetch", vi.fn(syntheticUpstream));
const dial = vi.spyOn(net.Socket.prototype, "connect").mockImplementation(() => {
  throw new Error("network dial blocked in test");
});
afterAll(() => {
  dial.mockRestore();
  vi.unstubAllGlobals();
  // The suite does not restore stubbed envs between files: hand the worker back
  // the DATA_DIR and CLAUDE_CACHE_TTL it started with.
  vi.unstubAllEnvs();
});

const claudeBody = () => ({
  model: MODEL, max_tokens: 64, stream: false,
  system: [{ type: "text", text: "Instructions" }],
  messages: [
    { role: "user", content: [{ type: "text", text: "Hello" }] },
    { role: "assistant", content: [{ type: "text", text: "Hi" }] },
    { role: "user", content: [{ type: "text", text: "Continue" }] },
  ],
});

async function send(body, { endpoint = "/v1/messages", headers = {}, ttl } = {}) {
  const result = await handleChatCore({
    body,
    modelInfo: { provider: "cheaperinference", model: body.model },
    credentials: { apiKey: API_KEY, connectionId: "cinf-ttl" },
    clientRawRequest: { endpoint, body, headers },
    connectionId: "cinf-ttl",
    claudeCacheTtl: ttl,
  });
  expect(result.success, result.error).toBe(true);
  expect(upstream.calls).toHaveLength(1);
  expect(dial).not.toHaveBeenCalled();
  return upstream.calls[0];
}

describe("Cheaper Inference Claude cache TTL on the translated Messages route", () => {
  beforeEach(async () => {
    upstream.calls.length = 0;
    // No persisted TTL: the environment default is the only fallback left.
    await updateSettings({ claudeCacheTtl: undefined });
    expect((await getSettings()).claudeCacheTtl).toBeUndefined();
  });

  it("pins the explicit 5m conversation anchor and the 1h head anchor", async () => {
    const sent = await send(claudeBody(), { ttl: "5m" });
    expect(sent.url).toBe(MESSAGES_URL);
    expect(sent.headers.get("authorization")).toBe(`Bearer ${API_KEY}`);
    expect(sent.headers.get("x-api-key")).toBeNull();
    expect(sent.headers.get("anthropic-version")).toBe("2023-06-01");
    expect(sent.body.model).toBe(MODEL);
    expect(sent.body.max_tokens).toBe(64);
    expect(sent.body.stream).toBe(false);
    expect(sent.body.system).toEqual([
      { type: "text", text: "Instructions", cache_control: { type: "ephemeral", ttl: "1h" } },
    ]);
    expect(sent.body.messages).toEqual([
      { role: "user", content: [{ type: "text", text: "Hello" }] },
      { role: "assistant", content: [{ type: "text", text: "Hi", cache_control: { type: "ephemeral" } }] },
      { role: "user", content: [{ type: "text", text: "Continue" }] },
    ]);
  });

  it("pins the explicit 1h conversation anchor", async () => {
    const sent = await send(claudeBody(), { ttl: "1h" });
    expect(sent.url).toBe(MESSAGES_URL);
    expect(sent.body.system).toEqual([
      { type: "text", text: "Instructions", cache_control: { type: "ephemeral", ttl: "1h" } },
    ]);
    expect(sent.body.messages).toEqual([
      { role: "user", content: [{ type: "text", text: "Hello" }] },
      { role: "assistant", content: [{ type: "text", text: "Hi", cache_control: { type: "ephemeral", ttl: "1h" } }] },
      { role: "user", content: [{ type: "text", text: "Continue" }] },
    ]);
  });

  it("uses the environment default when no TTL is persisted", async () => {
    const settings = await getSettings();
    expect(settings.claudeCacheTtl).toBeUndefined();
    const sent = await send(claudeBody(), { ttl: settings.claudeCacheTtl });
    expect(sent.url).toBe(MESSAGES_URL);
    expect(sent.body.messages[1].content[0].cache_control).toEqual({ type: "ephemeral", ttl: "1h" });
  });

  it("lets the persisted setting win over the environment", async () => {
    await updateSettings({ claudeCacheTtl: "5m" });
    const settings = await getSettings();
    expect(settings.claudeCacheTtl).toBe("5m");
    const sent = await send(claudeBody(), { ttl: settings.claudeCacheTtl });
    expect(sent.url).toBe(MESSAGES_URL);
    expect(sent.body.messages[1].content[0].cache_control).toEqual({ type: "ephemeral" });
  });

  it("keeps an explicit unsupported setting on 5m instead of the environment", async () => {
    const sent = await send(claudeBody(), { ttl: "30m" });
    expect(sent.url).toBe(MESSAGES_URL);
    expect(sent.body.messages[1].content[0].cache_control).toEqual({ type: "ephemeral" });
  });

  it("keeps a Claude Code client on the translated route and honors its own 1h request", async () => {
    // No native pair: the request is translated, never passed through losslessly.
    expect(isNativePassthrough("claude", "cheaperinference")).toBe(false);
    const body = claudeBody();
    body.system = [
      { type: "text", text: "x-anthropic-billing-header: cc_version=1; cch=abc;" },
      { type: "text", text: "Instructions" },
    ];
    body.messages[1].content[0].cache_control = { type: "ephemeral", ttl: "1h" };
    const sent = await send(body, {
      endpoint: "/v1/messages",
      headers: { "user-agent": "claude-cli/2.0.0" },
      ttl: "5m",
    });
    expect(sent.url).toBe(MESSAGES_URL);
    expect(sent.headers.get("authorization")).toBe(`Bearer ${API_KEY}`);
    expect(sent.body.system).toEqual([
      { type: "text", text: "Instructions", cache_control: { type: "ephemeral", ttl: "1h" } },
    ]);
    expect(sent.body.messages).toEqual([
      { role: "user", content: [{ type: "text", text: "Hello" }] },
      { role: "assistant", content: [{ type: "text", text: "Hi", cache_control: { type: "ephemeral", ttl: "1h" } }] },
      { role: "user", content: [{ type: "text", text: "Continue" }] },
    ]);
  });
});
