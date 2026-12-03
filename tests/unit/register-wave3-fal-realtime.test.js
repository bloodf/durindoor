// register-wave3-fal-realtime: the public POST /v1/fal/realtime route over the
// registered native fal realtime module (MessagePack over wss://fal.run).
// The `ws` client is replaced by a synthetic socket: nothing leaves the
// process, every key is synthetic, and passing here says nothing about the
// live service.
import { readFileSync } from "node:fs";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const isolated = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs");
  const os = process.getBuiltinModule("node:os");
  const path = process.getBuiltinModule("node:path");
  const had = Object.hasOwn(process.env, "DATA_DIR");
  const previous = process.env.DATA_DIR;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "register-wave3-fal-rt-"));
  process.env.DATA_DIR = dir;
  return { dir, had, previous };
});

const m = vi.hoisted(() => ({
  sockets: [],
  credentials: null,
  credentialCalls: 0,
  recorded: [],
  auth: { ok: true, apiKeyId: "caller-id", billingEpoch: null },
}));

vi.mock("ws", () => {
  const { EventEmitter: Emitter } = process.getBuiltinModule("node:events");
  class SyntheticWebSocket extends Emitter {
    constructor(url, options) {
      super();
      this.url = url;
      this.options = options;
      this.readyState = 0;
      this.bufferedAmount = 0;
      this.frames = [];
      this.terminated = 0;
      m.sockets.push(this);
      queueMicrotask(() => {
        this.readyState = 1;
        this.emit("open");
      });
    }
    send(data, _options, callback) {
      this.frames.push(data);
      callback?.();
    }
    pause() {}
    resume() {}
    terminate() {
      this.terminated++;
      this.readyState = 3;
    }
  }
  return { WebSocket: SyntheticWebSocket, default: SyntheticWebSocket };
});
vi.mock("@/lib/localDb", () => ({ getSettings: vi.fn(async () => ({})) }));
vi.mock("../../src/sse/services/auth.js", () => ({
  resolveClientApiKey: vi.fn(async () => ({ apiKey: "caller-key", auth: m.auth })),
  getProviderCredentialsWithQuotaPreflight: vi.fn(async () => {
    m.credentialCalls++;
    return m.credentials;
  }),
}));
vi.mock("../../src/sse/services/apiKeyPolicy.js", () => ({
  enforceApiKeyModelPolicy: vi.fn(async () => null),
  recordAcceptedJobUsage: vi.fn(async (apiKey, usage) => { m.recorded.push({ apiKey, usage }); }),
}));
vi.mock("../../src/sse/utils/logger.js", () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(), request: vi.fn(), maskKey: vi.fn(() => "***") }));

const { POST: REALTIME } = await import("../../src/app/api/v1/fal/realtime/route.js");
const { POST: JOB, DELETE: JOB_DELETE } = await import("../../src/app/api/v1/fal/jobs/[id]/route.js");
const { decodeMsgpack, encodeMsgpack } = await import("../../open-sse/services/providerParity/native-fal-realtime/msgpack.js");
const { default: falRegistry } = await import("../../open-sse/providers/registry/fal-ai.js");

afterAll(() => {
  const fs = process.getBuiltinModule("node:fs");
  fs.rmSync(isolated.dir, { recursive: true, force: true });
  if (isolated.had) process.env.DATA_DIR = isolated.previous;
  else delete process.env.DATA_DIR;
});

const KEY = "SYNTHETIC-fal-key:0004dddd";
const ENDPOINT = "fal-ai/fast-lcm-diffusion";

function credentials(extra = {}) {
  return { connectionId: "conn-1", connectionName: "fal A", apiKey: KEY, providerSpecificData: {}, ...extra };
}

function realtimeRequest(body, signal) {
  return new Request("http://localhost/v1/fal/realtime", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Bearer caller-key" },
    body: JSON.stringify(body),
    signal,
  });
}

const decoder = new TextDecoder();
async function drain(response) {
  const reader = response.body.getReader();
  let text = "";
  for (;;) {
    const chunk = await reader.read();
    if (chunk.done) return text;
    text += decoder.decode(chunk.value);
  }
}
function events(text) {
  return text.split("\n\n").filter(Boolean).map((block) => {
    const lines = block.split("\n");
    const event = lines[0].startsWith("event: ") ? lines.shift().slice(7) : "message";
    return { event, data: JSON.parse(lines.join("\n").slice(6)) };
  });
}
const frame = (socket, value) => socket.emit("message", Buffer.from(encodeMsgpack(value)), true);
const answers = [];
async function answer(response) {
  const body = await response.clone().text();
  answers.push(`${response.status} ${JSON.stringify([...response.headers])} ${body}`);
  return response;
}
const params = (id) => ({ params: Promise.resolve({ id }) });

beforeEach(() => {
  m.sockets.length = 0;
  m.recorded.length = 0;
  m.credentialCalls = 0;
  m.credentials = credentials();
});

describe("fal-ai registry wiring", () => {
  it("adds the realtime kind and realtimeConfig while keeping every existing kind and config", () => {
    expect(falRegistry.serviceKinds).toEqual(["image", "video", "music", "realtime"]);
    expect(falRegistry.realtimeConfig).toEqual({ baseUrl: "wss://fal.run" });
    expect(falRegistry.httpWebsocketConfig).toBeDefined();
    expect(falRegistry.imageConfig).toEqual({ baseUrl: "https://queue.fal.run" });
    const registration = JSON.parse(readFileSync(new URL("../../open-sse/services/providerParity/native-fal-realtime/registration.json", import.meta.url), "utf8"));
    expect(registration).toMatchObject({ status: "registered", registeredBy: "register-wave3-fal-realtime" });
  });
});

describe("POST /v1/fal/realtime", () => {
  it("runs one session: key only on the upgrade, MessagePack in and out, SSE answer, one dispatched record", async () => {
    const response = await REALTIME(realtimeRequest({ endpoint_id: ENDPOINT, input: { prompt: "gate" } }));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/event-stream");
    expect(response.headers.get("cache-control")).toBe("no-store");
    const sessionId = response.headers.get("x-fal-session-id");
    expect(sessionId).toMatch(/^[0-9a-f-]{36}$/);

    expect(m.sockets).toHaveLength(1);
    const [socket] = m.sockets;
    expect(socket.url).toBe(`wss://fal.run/${ENDPOINT}/realtime`);
    expect(socket.options).toMatchObject({ headers: { Authorization: `Key ${KEY}` }, followRedirects: false, handshakeTimeout: 15_000 });
    expect(socket.frames).toHaveLength(1);
    expect(decodeMsgpack(socket.frames[0])).toEqual({ prompt: "gate" });
    expect(m.recorded).toHaveLength(1);
    expect(m.recorded[0]).toMatchObject({
      apiKey: "caller-key",
      usage: { provider: "fal-ai", model: ENDPOINT, connectionId: "conn-1", endpoint: "/v1/fal/realtime", modality: "fal", meta: { transport: "realtime", jobState: "accepted" } },
    });

    const reading = drain(response);
    frame(socket, { images: [{ content: new Uint8Array([1, 2, 3]), content_type: "image/jpeg" }], seed: 7 });

    // A follow-up input goes through the session's own validated send.
    const follow = await answer(await JOB(new Request(`http://localhost/v1/fal/jobs/${sessionId}`, { method: "POST", body: JSON.stringify({ input: { prompt: "again" } }) }), params(sessionId)));
    expect(follow.status).toBe(202);
    expect(socket.frames).toHaveLength(2);
    expect(decodeMsgpack(socket.frames[1])).toEqual({ prompt: "again" });
    const refused = await answer(await JOB(new Request(`http://localhost/v1/fal/jobs/${sessionId}`, { method: "POST", body: JSON.stringify({ input: { unknown: 1 } }) }), params(sessionId)));
    expect(refused.status).toBe(400);
    expect(socket.frames).toHaveLength(2);
    frame(socket, { seed: 8 });

    const closed = await JOB_DELETE(new Request(`http://localhost/v1/fal/jobs/${sessionId}`, { method: "DELETE" }), params(sessionId));
    expect(closed.status).toBe(204);
    expect(socket.terminated).toBe(1);
    const body = await reading;
    answers.push(body);
    const list = events(body);
    expect(list.map((e) => e.event)).toEqual(["message", "message"]);
    expect(list[0].data.artifacts[0]).toMatchObject({ path: "$.images[0]", content_type: "image/jpeg", url: "data:image/jpeg;base64,AQID" });
    expect(list[0].data.output).toMatchObject({ seed: 7, images: [{ content: { binary_base64: "AQID" } }] });
    expect(list[1].data.output).toEqual({ seed: 8 });
    const gone = await answer(await JOB(new Request(`http://localhost/v1/fal/jobs/${sessionId}`, { method: "POST", body: JSON.stringify({ input: { prompt: "late" } }) }), params(sessionId)));
    expect(gone.status).toBe(410);
    expect(m.recorded).toHaveLength(1);
  });

  it("forwards a socket failure as an `error` event and ends the stream", async () => {
    const response = await REALTIME(realtimeRequest({ endpoint_id: ENDPOINT, input: { prompt: "gate" } }));
    expect(response.status).toBe(200);
    const [socket] = m.sockets;
    const reading = drain(response);
    frame(socket, { seed: 1 });
    socket.emit("error", new Error(`upstream detail with ${KEY}`));
    const body = await reading;
    answers.push(body);
    const list = events(body);
    expect(list.at(-1)).toEqual({ event: "error", data: { error: "Fal WebSocket connection failed", status: "FAILED" } });
    expect(socket.terminated).toBe(1);
    expect(m.recorded).toHaveLength(1);
  });

  it("refuses an undocumented, path-only or malformed realtime path with 400 before any key use or socket", async () => {
    const cases = [
      { endpoint_id: "fal-ai/flux/schnell", input: { prompt: "gate" } },
      { endpoint_id: "fal-ai/flux/schnell", openapi: { "x-fal-realtime": { path: "/realtime" } }, input: { prompt: "gate" } },
      { endpoint_id: "fal-ai/flux/schnell", openapi: { "x-fal-realtime": { path: "//evil", input_schema: { type: "object", properties: { prompt: { type: "string" } } } } }, input: { prompt: "gate" } },
      { endpoint_id: "fal-ai/flux/schnell", openapi: { "x-fal-realtime": { path: "/x?y=1", input_schema: { type: "object", properties: { prompt: { type: "string" } } } } }, input: { prompt: "gate" } },
      { endpoint_id: "fal-ai/../secrets", input: { prompt: "gate" } },
      { endpoint_id: ENDPOINT, input: { unknown: "field" } },
      { endpoint_id: ENDPOINT, transport: "http-websocket", input: { prompt: "gate" } },
    ];
    for (const body of cases) {
      const response = await answer(await REALTIME(realtimeRequest(body)));
      expect(response.status).toBe(400);
    }
    expect(m.sockets).toHaveLength(0);
    expect(m.credentialCalls).toBe(0);
    expect(m.recorded).toHaveLength(0);
  });

  it("serves a registered x-fal-realtime schema on its own path", async () => {
    const openapi = { "x-fal-realtime": { path: "/ws/live", input_schema: { type: "object", properties: { prompt: { type: "string" } }, required: ["prompt"] } } };
    const controller = new AbortController();
    const response = await REALTIME(realtimeRequest({ endpoint_id: "owner/app", openapi, input: { prompt: "gate" } }, controller.signal));
    expect(response.status).toBe(200);
    expect(m.sockets[0].url).toBe("wss://fal.run/owner/app/ws/live");
    const reading = drain(response);
    frame(m.sockets[0], { ok: true });
    controller.abort();
    answers.push(await reading);
  });

  it("refuses a relay proxy with 409 and opens no socket", async () => {
    m.credentials = credentials({ providerSpecificData: { vercelRelayUrl: "https://relay.example.invalid" } });
    const response = await answer(await REALTIME(realtimeRequest({ endpoint_id: ENDPOINT, input: { prompt: "gate" } })));
    expect(response.status).toBe(409);
    expect(m.sockets).toHaveLength(0);
    expect(m.recorded).toHaveLength(0);
  });

  it("closes the socket when the request is aborted and reports SUBMISSION_UNKNOWN", async () => {
    const controller = new AbortController();
    const response = await REALTIME(realtimeRequest({ endpoint_id: ENDPOINT, input: { prompt: "gate" } }, controller.signal));
    expect(response.status).toBe(200);
    const [socket] = m.sockets;
    const reading = drain(response);
    controller.abort();
    const body = await reading;
    answers.push(body);
    expect(socket.terminated).toBe(1);
    expect(events(body).at(-1)).toMatchObject({ event: "error", data: { status: "SUBMISSION_UNKNOWN" } });
    expect(m.recorded).toHaveLength(1);
  });

  it("never shows the connection key in any answer", () => {
    expect(answers.length).toBeGreaterThan(8);
    for (const value of answers) expect(value).not.toContain(KEY);
    for (const socket of m.sockets) expect(socket.url).not.toContain(KEY);
  });
});
