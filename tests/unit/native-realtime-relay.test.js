import { describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";
import { EventEmitter } from "node:events";

const require = createRequire(import.meta.url);
const { createNativeRealtimeRelay } = require("../../open-sse/handlers/nativeRealtimeRelay.js");

async function fixture(options = {}) {
  const upstream = new EventEmitter();
  Object.assign(upstream, { readyState: 1, OPEN: 1, bufferedAmount: 0, send: vi.fn(), close: vi.fn() });
  const client = new EventEmitter();
  Object.assign(client, { readyState: 1, OPEN: 1, bufferedAmount: 0, send: vi.fn(), close: vi.fn() });
  const relay = await createNativeRealtimeRelay({ client, wsUrl: "wss://api.openai.com/v1/realtime", authorization: ["Bearer", "vendor-fixture"].join(" "), webSocketFactory: () => upstream, ...options });
  upstream.emit("open");
  await relay.opened;
  return { relay, upstream, client };
}

describe("native realtime authorization", () => {
  it("denies an escaped JSON model key instead of bypassing model policy", async () => {
    const { relay, upstream, client } = await fixture({ authorizeModel: async (model) => { if (model === "forbidden-model") throw new Error("denied"); } });
    await relay.handleClientEvent(String.raw`{"type":"session.start","session":{"\u006dodel":"forbidden-model"}}`, false);
    expect(client.close).toHaveBeenCalledWith(4001, "native realtime model access denied");
    expect(upstream.send).not.toHaveBeenCalled();
    relay.dispose();
  });

  it("denies a forbidden delegated Live model before it reaches the provider", async () => {
    const { relay, upstream, client } = await fixture({ authorizeModel: async (model) => { if (model === "expensive-model") throw new Error("denied"); } });
    await relay.handleClientEvent(JSON.stringify({ type: "session.start", session: { model: "allowed-model", delegation: { type: "responses", responses: { model: "expensive-model" } } } }), false);
    expect(client.close).toHaveBeenCalledWith(4001, "native realtime model access denied");
    expect(upstream.send).not.toHaveBeenCalled();
    relay.dispose();
  });
  it("preserves exact JSON numbers while rewriting only authorized model slots", async () => {
    const { relay, upstream } = await fixture({ authorizeModel: async () => {} });
    const event = '{"type":"session.update","session":{"model":"openai/gpt-realtime"},"item_id":9007199254740993}';
    await relay.handleClientEvent(event, false);
    expect(upstream.send).toHaveBeenCalledWith(event.replace("openai/gpt-realtime", "gpt-realtime"), { binary: false });
    relay.dispose();
  });

  it("pins first Gemini setup and rejects later setup or model escapes", async () => {
    const { relay, upstream, client } = await fixture({
      wsUrl: "wss://generativelanguage.googleapis.com/ws?key=fixture", authorization: null, queryAuthParameter: "key", geminiLive: true, pinnedModel: "gemini-3.8-live",
      authorizeModel: vi.fn(async (model) => expect(model).toBe("gemini/gemini-3.8-live"))
    });
    const setup = '{"setup":{"model":"models/gemini-3.8-live","generationConfig":{"temperature":0.25}}}';
    await relay.handleClientEvent(setup, false);
    expect(upstream.send).toHaveBeenCalledWith(setup, { binary: false });
    await relay.handleClientEvent('{"setup":{"model":"models/gemini-3.8-live"}}', false);
    expect(client.close).toHaveBeenCalledWith(4001, "native realtime model access denied");
    relay.dispose();
  });

  it("rejects Gemini setup model mismatch before provider send", async () => {
    const { relay, upstream, client } = await fixture({ wsUrl: "wss://generativelanguage.googleapis.com/ws?key=fixture", authorization: null, queryAuthParameter: "key", geminiLive: true, pinnedModel: "gemini-3.8-live", authorizeModel: vi.fn() });
    await relay.handleClientEvent('{"setup":{"model":"models/gemini-3.5-transcribe-live"}}', false);
    expect(client.close).toHaveBeenCalledWith(4001, "native realtime model access denied");
    expect(upstream.send).not.toHaveBeenCalled();
    relay.dispose();
  });
  it("rejects duplicate or escaped Gemini setup identities", async () => {
    const { relay, upstream, client } = await fixture({ wsUrl: "wss://generativelanguage.googleapis.com/ws?key=fixture", authorization: null, queryAuthParameter: "key", geminiLive: true, pinnedModel: "gemini-3.8-live", authorizeModel: vi.fn() });
    await relay.handleClientEvent('{"\\u0073etup":{"model":"models/gemini-3.8-live"},"setup":{"model":"models/gemini-3.8-live"}}', false);
    expect(client.close).toHaveBeenCalledWith(4001, "native realtime model access denied");
    expect(upstream.send).not.toHaveBeenCalled();
    relay.dispose();
  });

  it("settles observed Live usage once when client relay disposes", async () => {
    const onProviderClose = vi.fn(async () => false);
    const { relay, client } = await fixture({ onProviderClose });
    await relay.dispose();
    expect(onProviderClose).toHaveBeenCalledOnce();
    expect(client.close).toHaveBeenCalledWith(1008, "Usage limit reached");
  });

  it("does not expose terminal provider output when strict accounting throws", async () => {
    const { relay, upstream, client } = await fixture({ onProviderEvent: async () => { throw new Error("disk unavailable"); } });
    upstream.emit("message", '{"type":"response.done","response":{"usage":{"total_tokens":3}}}', false);
    await vi.waitFor(() => expect(client.close).toHaveBeenCalledWith(1008, "Usage limit reached"));
    expect(client.send).not.toHaveBeenCalled();
    relay.dispose();
  });


  it("closes malformed model slot structures instead of forwarding", async () => {
    const { relay, upstream, client } = await fixture({ authorizeModel: async () => {} });
    await relay.handleClientEvent(JSON.stringify({ type: "session.update", session: { tools: {} } }), false);
    expect(client.close).toHaveBeenCalledWith(1007, "invalid native realtime event");
    expect(upstream.send).not.toHaveBeenCalled();
    relay.dispose();
  });
  it("does not forward after relay disposal during authorization", async () => {
    let releaseAuthorization;
    const authorization = new Promise((resolve) => { releaseAuthorization = resolve; });
    const { relay, upstream } = await fixture({ authorizeModel: vi.fn(() => authorization) });
    const handling = relay.handleClientEvent(JSON.stringify({ type: "session.update", session: { model: "allowed-model" } }), false);
    relay.dispose();
    releaseAuthorization();
    await handling;
    expect(upstream.send).not.toHaveBeenCalled();
  });


  it("bounds queued output for a stalled client", async () => {
    const { relay, upstream, client } = await fixture();
    client.bufferedAmount = 1024 * 1024 + 1;
    upstream.emit("message", "output", false);
    expect(client.close).toHaveBeenCalledWith(1013, "native realtime backpressure");
    expect(client.send).not.toHaveBeenCalled();
    relay.dispose();
  });

  it("serializes delayed provider accounting without reordering frames", async () => {
    let release;
    const first = new Promise((resolve) => { release = resolve; });
    const onProviderEvent = vi.fn(async (event) => { if (event.id === 1) await first; return true; });
    const { relay, upstream, client } = await fixture({ onProviderEvent });
    upstream.emit("message", '{"id":1}', false);
    upstream.emit("message", '{"id":2}', false);
    expect(client.send).not.toHaveBeenCalled();
    release();
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));
    expect(client.send.mock.calls.map(([data]) => data)).toEqual(['{"id":1}', '{"id":2}']);
    relay.dispose();
  });

  it("forwards terminal provider frame unchanged before closing exhausted key", async () => {
    const onProviderEvent = vi.fn(async (event) => event.type !== "response.done");
    const { relay, upstream, client } = await fixture({ onProviderEvent });
    const frame = '{"type":"response.done","response":{"usage":{"total_tokens":3}}}';
    upstream.emit("message", Buffer.from(frame), false);
    await new Promise((resolve) => setImmediate(resolve));
    expect(client.send).toHaveBeenCalledWith(Buffer.from(frame), { binary: false });
    expect(onProviderEvent).toHaveBeenCalledWith(JSON.parse(frame));
    expect(client.close).toHaveBeenCalledWith(1008, "Usage limit reached");
    expect(upstream.close).toHaveBeenCalled();
    relay.dispose();
  });

  it("forwards accounted terminal frame before upstream close", async () => {
    let release;
    const accounted = new Promise((resolve) => { release = resolve; });
    const { relay, upstream, client } = await fixture({ onProviderEvent: async () => accounted });
    const frame = '{"type":"response.done"}';
    upstream.emit("message", frame, false);
    upstream.emit("close", 1000);
    release(false);
    await new Promise((resolve) => setImmediate(resolve));
    expect(client.send).toHaveBeenCalledWith(frame, { binary: false });
    expect(client.close).toHaveBeenCalledWith(1008, "Usage limit reached");
    relay.dispose();
  });

  it("rejects configured proxy construction failure instead of connecting direct", async () => {
    const client = Object.assign(new EventEmitter(), { readyState: 1, OPEN: 1 });
    const webSocketFactory = vi.fn();
    await expect(createNativeRealtimeRelay({
      client, wsUrl: "wss://api.openai.com/v1/realtime", authorization: "Bearer vendor-fixture",
      proxy: { enabled: true, url: "http://proxy.invalid", strict: false },
      agentFactory: async () => { throw new Error("missing agent"); }, webSocketFactory
    })).rejects.toThrow("native realtime proxy unavailable");
    expect(webSocketFactory).not.toHaveBeenCalled();
  });

  it("rejects configured proxy without constructed agent instead of connecting direct", async () => {
    const client = Object.assign(new EventEmitter(), { readyState: 1, OPEN: 1 });
    const webSocketFactory = vi.fn();
    await expect(createNativeRealtimeRelay({
      client, wsUrl: "wss://api.openai.com/v1/realtime", authorization: "Bearer vendor-fixture",
      proxy: { enabled: true, url: "http://proxy.invalid" }, agentFactory: async () => null, webSocketFactory
    })).rejects.toThrow("native realtime proxy unavailable");
    expect(webSocketFactory).not.toHaveBeenCalled();
  });

  it("rejects enabled proxy missing its URL instead of connecting direct", async () => {
    const client = Object.assign(new EventEmitter(), { readyState: 1, OPEN: 1 });
    const webSocketFactory = vi.fn();
    await expect(createNativeRealtimeRelay({ client, wsUrl: "wss://api.openai.com/v1/realtime", authorization: "Bearer vendor-fixture", proxy: { enabled: true }, webSocketFactory })).rejects.toThrow("native realtime proxy unavailable");
    expect(webSocketFactory).not.toHaveBeenCalled();
  });

  it("does not construct upstream after client disconnects during proxy load", async () => {
    let releaseAgent;
    const loaded = new Promise((resolve) => { releaseAgent = resolve; });
    const controller = new AbortController();
    const client = Object.assign(new EventEmitter(), { readyState: 1, OPEN: 1, CLOSED: 3 });
    const webSocketFactory = vi.fn();
    const creating = createNativeRealtimeRelay({
      client, wsUrl: "wss://api.openai.com/v1/realtime", authorization: "Bearer vendor-fixture",
      proxy: { enabled: true, url: "http://proxy.invalid" }, signal: controller.signal,
      agentFactory: () => loaded, webSocketFactory
    });
    client.readyState = client.CLOSED;
    controller.abort();
    releaseAgent({});
    await expect(creating).rejects.toThrow("native realtime client disconnected");
    expect(webSocketFactory).not.toHaveBeenCalled();
  });
});

describe("native realtime app-side frame authorization (#2814)", () => {
  const MINIMAX = { wsUrl: "wss://api.minimax.io/ws/v1/t2a_v2", requireClientFrameAuthorization: true };
  const tick = () => new Promise((resolve) => setImmediate(resolve));

  it("fails closed before connecting when a required callback is missing", async () => {
    const client = Object.assign(new EventEmitter(), { readyState: 1, OPEN: 1 });
    const webSocketFactory = vi.fn();
    await expect(createNativeRealtimeRelay({ client, ...MINIMAX, authorization: "Bearer vendor-fixture", webSocketFactory })).rejects.toThrow("missing native realtime frame authorization");
    await expect(createNativeRealtimeRelay({ client, ...MINIMAX, authorization: "Bearer vendor-fixture", authorizeClientFrame: "not-a-function", webSocketFactory })).rejects.toThrow("missing native realtime frame authorization");
    expect(webSocketFactory).not.toHaveBeenCalled();
  });

  it("passes the raw outgoing text after model authorization and forwards the original bytes", async () => {
    const order = [];
    const authorizeModel = vi.fn(async (model) => { order.push(`model:${model}`); });
    const authorizeClientFrame = vi.fn(async (text, { signal }) => { order.push("frame"); expect(signal.aborted).toBe(false); });
    const { relay, upstream } = await fixture({ ...MINIMAX, authorizeModel, authorizeClientFrame });
    upstream.send.mockImplementation(() => order.push("send"));
    const raw = String.raw`{"event":"task_start","model":"speech-2.8-hd","n":9007199254740993,"voice_setting":{"voice_id":"voice-a","voice_id":"voice-b","VOICE_ID":"voice-a"}}`;
    const frame = Buffer.from(raw);
    await relay.handleClientEvent(frame, false);
    expect(order).toEqual(["model:speech-2.8-hd", "frame", "send"]);
    expect(authorizeClientFrame).toHaveBeenCalledWith(raw, { signal: expect.any(AbortSignal) });
    expect(upstream.send).toHaveBeenCalledWith(frame, { binary: false });
    relay.dispose();
  });

  it("authorizes the rewritten provider text when a prefixed model slot is stripped", async () => {
    const authorizeClientFrame = vi.fn(async () => {});
    const { relay, upstream } = await fixture({ ...MINIMAX, authorizeModel: async () => {}, authorizeClientFrame });
    await relay.handleClientEvent('{"event":"task_start","model":"minimax/speech-2.8-hd","voice_setting":{"voice_id":"voice-a"}}', false);
    const sent = '{"event":"task_start","model":"speech-2.8-hd","voice_setting":{"voice_id":"voice-a"}}';
    expect(authorizeClientFrame.mock.calls[0][0]).toBe(sent);
    expect(upstream.send).toHaveBeenCalledWith(sent, { binary: false });
    relay.dispose();
  });

  it.each([
    [{ status: 403 }, 4001, "native realtime voice access denied"],
    [{ status: 400 }, 1007, "invalid native realtime event"],
    [{ status: 502 }, 1011, "native realtime voice catalog unavailable"],
    [new Error("unexpected"), 4001, "native realtime voice access denied"],
  ])("closes without forwarding when frame authorization rejects %#", async (failure, code, reason) => {
    const { relay, upstream, client } = await fixture({ ...MINIMAX, authorizeClientFrame: async () => { throw failure; } });
    await relay.handleClientEvent('{"event":"task_continue","text":"hi"}', false);
    expect(client.close).toHaveBeenCalledWith(code, reason);
    expect(upstream.send).not.toHaveBeenCalled();
    relay.dispose();
  });

  it("refuses binary frames and does not consult model authorization after a denial", async () => {
    const authorizeClientFrame = vi.fn(async () => {});
    const { relay, upstream, client } = await fixture({ ...MINIMAX, authorizeClientFrame });
    await relay.handleClientEvent(Buffer.from('{"voice_setting":{"voice_id":"voice-a"}}'), true);
    expect(client.close).toHaveBeenCalledWith(1007, "invalid native realtime event");
    expect(authorizeClientFrame).not.toHaveBeenCalled();
    expect(upstream.send).not.toHaveBeenCalled();
    relay.dispose();
  });

  it("keeps frame order while the first guard is stalled", async () => {
    let release;
    const stalled = new Promise((resolve) => { release = resolve; });
    const authorizeClientFrame = vi.fn(async (text) => { if (text.includes('"first"')) await stalled; });
    const { relay, upstream } = await fixture({ ...MINIMAX, authorizeClientFrame });
    const first = relay.handleClientEvent('{"event":"first"}', false);
    const second = relay.handleClientEvent('{"event":"second"}', false);
    await tick();
    expect(authorizeClientFrame).toHaveBeenCalledTimes(1);
    expect(upstream.send).not.toHaveBeenCalled();
    release();
    await Promise.all([first, second]);
    expect(upstream.send.mock.calls.map(([data]) => data)).toEqual(['{"event":"first"}', '{"event":"second"}']);
    relay.dispose();
  });

  it("aborts the guard signal and drops queued frames on dispose", async () => {
    let seen;
    let release;
    const stalled = new Promise((resolve) => { release = resolve; });
    const authorizeClientFrame = vi.fn(async (_text, { signal }) => { seen = signal; await stalled; });
    const { relay, upstream } = await fixture({ ...MINIMAX, authorizeClientFrame });
    const first = relay.handleClientEvent('{"event":"first"}', false);
    const second = relay.handleClientEvent('{"event":"second"}', false);
    await tick();
    await relay.dispose();
    expect(seen.aborted).toBe(true);
    release();
    await Promise.all([first, second]);
    expect(authorizeClientFrame).toHaveBeenCalledTimes(1);
    expect(upstream.send).not.toHaveBeenCalled();
  });

  it("propagates client-socket cancellation to the guard signal", async () => {
    const controller = new AbortController();
    let seen;
    const { relay } = await fixture({ ...MINIMAX, signal: controller.signal, authorizeClientFrame: async (_text, { signal }) => { seen = signal; } });
    await relay.handleClientEvent('{"event":"task_continue"}', false);
    expect(seen.aborted).toBe(false);
    controller.abort();
    expect(seen.aborted).toBe(true);
    relay.dispose();
  });

  it("bounds queued client frames behind a stalled guard", async () => {
    const authorizeClientFrame = vi.fn(() => new Promise(() => {}));
    const { relay, upstream, client } = await fixture({ ...MINIMAX, authorizeClientFrame });
    for (let index = 0; index < 32; index++) void relay.handleClientEvent(`{"n":${index}}`, false);
    expect(client.close).not.toHaveBeenCalled();
    await relay.handleClientEvent('{"n":32}', false);
    expect(client.close).toHaveBeenCalledWith(1013, "native realtime client buffer exceeded");
    expect(upstream.send).not.toHaveBeenCalled();
    relay.dispose();
  });

  it("bounds queued client bytes behind a stalled guard", async () => {
    const { relay, client } = await fixture({ ...MINIMAX, authorizeClientFrame: () => new Promise(() => {}) });
    void relay.handleClientEvent('{"n":0}', false);
    await relay.handleClientEvent(JSON.stringify({ text: "x".repeat(1024 * 1024) }), false);
    expect(client.close).toHaveBeenCalledWith(1013, "native realtime client buffer exceeded");
    relay.dispose();
  });
});

