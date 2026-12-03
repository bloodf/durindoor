// #2814: the realtime upgrade owner must forward the app-side MiniMax voice
// callback from the in-process handoff to the relay. The real
// `realtime-upgrade.cjs` source is evaluated in an inert VM wrapper with stubbed
// `ws`, handshake, control-proof and handoff modules plus a stubbed `fetch`.
// Nothing listens, binds or reaches a provider: the upstream socket is an
// EventEmitter handed to the real relay through `webSocketFactory`.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, "../..");
const SOURCE = path.join(ROOT, "realtime-upgrade.cjs");
const rootRequire = createRequire(SOURCE);
const { createNativeRealtimeRelay } = require("../../open-sse/handlers/nativeRealtimeRelay.js");

const MINIMAX_URL = "/v1/native/minimax/ws/v1/t2a_v2?model=minimax%2Fspeech-2.8-hd";

function loadUpgrade({ native, fetchImpl }) {
  const state = { client: null, consumed: [] };
  const stubs = {
    ws: { WebSocketServer: class { handleUpgrade(_req, _socket, _head, callback) { callback(state.client); } } },
    "./web-login-host-boundary.cjs": { denyIsolatedUpgrade: () => false },
    "./src/shared/utils/wsHandshake": {
      extractRealtimeBrowserContext: () => ({}), extractRealtimeKey: () => ({ key: "gateway-key" }),
      isRealtimePath: () => true, loopbackAuthUrl: () => "http://127.0.0.1:9/auth", loopbackChatUrl: () => "http://127.0.0.1:9/chat",
      loopbackNativeRealtimeUrl: () => "http://127.0.0.1:9/api/v1/realtime/native", modelFromUrl: () => "minimax/speech-2.8-hd",
      probeApiKey: async () => ({ ok: true }), selectProtocol: () => false, REALTIME_HOST_HEADER: "x-9r-realtime-host",
    },
    "./src/mitm/controlProof.js": { createRealtimeOperatorProof: () => "operator-proof-fixture" },
    "./open-sse/handlers/realtimeCore": { createRealtimeSession: () => { throw new Error("chat fallback must not run"); }, publicSession: () => ({}) },
    "./open-sse/handlers/nativeRealtimeHandoff.cjs": { consumeNativeRealtimeHandoff: (id) => { state.consumed.push(id); return native; } },
  };
  const moduleRequire = (specifier) => Object.hasOwn(stubs, specifier) ? stubs[specifier] : rootRequire(specifier);
  const wrapper = vm.runInThisContext(`(function (require, module, exports, __filename, __dirname, fetch) {${fs.readFileSync(SOURCE, "utf8")}\n})`, { filename: SOURCE });
  const module = { exports: {} };
  wrapper(moduleRequire, module, module.exports, SOURCE, ROOT, fetchImpl);
  return { upgrade: module.exports, state };
}

function socketPair() {
  const client = Object.assign(new EventEmitter(), { readyState: 1, OPEN: 1, bufferedAmount: 0, send: vi.fn(), close: vi.fn() });
  const upstream = Object.assign(new EventEmitter(), { readyState: 1, OPEN: 1, bufferedAmount: 0, send: vi.fn(), close: vi.fn() });
  return { client, upstream };
}

function controlFetch(order) {
  return vi.fn(async (_url, init) => {
    const body = JSON.parse(init.body);
    if (body.authorizeModel) { order.push(`model:${body.authorizeModel}`); return { status: 204 }; }
    order.push("handoff");
    return { status: 200, json: async () => ({ handoffId: "handoff-fixture" }) };
  });
}

async function connect({ native, url = MINIMAX_URL, beforeReady = [] }) {
  const order = [];
  const fetchImpl = controlFetch(order);
  const { upgrade, state } = loadUpgrade({ native, fetchImpl });
  const { client, upstream } = socketPair();
  state.client = client;
  const relayOptions = [];
  const webSocketFactory = vi.fn(() => {
    setImmediate(() => upstream.emit("open"));
    return upstream;
  });
  const relayFactory = vi.fn(async (options) => {
    relayOptions.push(options);
    return createNativeRealtimeRelay({ ...options, webSocketFactory });
  });
  upgrade.handleRealtimeUpgrade({ url, headers: {} }, { remoteAddress: "127.0.0.1", destroy: vi.fn() }, Buffer.alloc(0), { port: 9, relayFactory });
  for (const frame of beforeReady) client.emit("message", Buffer.from(frame), false);
  return { order, fetchImpl, client, upstream, relayFactory, relayOptions, webSocketFactory, state };
}

describe("MiniMax realtime upgrade forwards the voice guard (#2814)", () => {
  afterEach(() => vi.restoreAllMocks());

  it("forwards the handoff callback and required flag, then guards every frame before the provider send", async () => {
    const order = [];
    const authorizeClientFrame = vi.fn(async (text) => {
      order.push(`frame:${text}`);
      if (text.includes("voice-foreign")) throw Object.assign(new Error("Forbidden"), { status: 403 });
    });
    const native = { wsUrl: "wss://api.minimax.io/ws/v1/t2a_v2", authorization: "Bearer minimax-fixture", proxy: null, authorizeClientFrame, requireClientFrameAuthorization: true };
    const held = '{"event":"task_start","model":"speech-2.8-hd","voice_setting":{"voice_id":"voice-a"}}';
    const ctx = await connect({ native, beforeReady: [held] });
    ctx.upstream.send.mockImplementation((data) => order.push(`send:${data}`));
    await vi.waitFor(() => expect(ctx.upstream.send).toHaveBeenCalledTimes(1));
    expect(ctx.relayOptions[0]).toMatchObject({ authorizeClientFrame, requireClientFrameAuthorization: true, signal: expect.any(AbortSignal) });
    expect(ctx.order).toEqual(["handoff", "model:speech-2.8-hd"]);

    const live = '{"event":"task_continue","text":"hi","n":9007199254740993}';
    ctx.client.emit("message", Buffer.from(live), false);
    await vi.waitFor(() => expect(ctx.upstream.send).toHaveBeenCalledTimes(2));
    expect(order).toEqual([`frame:${held}`, `send:${held}`, `frame:${live}`, `send:${live}`]);
    expect(authorizeClientFrame.mock.calls.every(([, options]) => options.signal instanceof AbortSignal && !options.signal.aborted)).toBe(true);

    ctx.client.emit("message", Buffer.from('{"event":"task_continue","voice_setting":{"voice_id":"voice-foreign"}}'), false);
    await vi.waitFor(() => expect(ctx.client.close).toHaveBeenCalledWith(4001, "native realtime voice access denied"));
    expect(ctx.upstream.send).toHaveBeenCalledTimes(2);
    ctx.client.emit("close");
    expect(authorizeClientFrame.mock.calls.at(-1)[1].signal.aborted).toBe(true);
  });

  it("fails closed when a MiniMax handoff lacks the callback even without the flag", async () => {
    const native = { wsUrl: "wss://api.minimax.io/ws/v1/t2a_v2", authorization: "Bearer minimax-fixture", proxy: null };
    const stderr = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    const ctx = await connect({ native });
    await vi.waitFor(() => expect(ctx.client.close).toHaveBeenCalledWith(1011, "internal error"));
    expect(ctx.relayOptions[0]).toMatchObject({ authorizeClientFrame: null, requireClientFrameAuthorization: true });
    expect(ctx.webSocketFactory).not.toHaveBeenCalled();
    expect(ctx.upstream.send).not.toHaveBeenCalled();
    expect(stderr).toHaveBeenCalledWith(expect.stringContaining("missing native realtime frame authorization"));
  });

  it("does not require the guard for non-MiniMax native sockets", async () => {
    const native = { wsUrl: "wss://api.x.ai/v1/stt?model=grok-stt", authorization: "Bearer xai-fixture", proxy: null, binaryAudio: true };
    const ctx = await connect({ native, url: "/v1/native/xai/v1/stt?model=xai%2Fstt" });
    await vi.waitFor(() => expect(ctx.webSocketFactory).toHaveBeenCalledOnce());
    expect(ctx.relayOptions[0]).toMatchObject({ authorizeClientFrame: null, requireClientFrameAuthorization: false });
    ctx.client.emit("close");
  });
});
