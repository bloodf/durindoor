// register-wave3-fal-http-websocket: the public POST /v1/fal/run and
// /v1/fal/jobs/{id} routes over the registered fal HTTP-over-WebSocket module.
// The `ws` client is replaced by a synthetic socket: nothing leaves the
// process, every key is synthetic, and passing here says nothing about the
// live service.
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const isolated = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs");
  const os = process.getBuiltinModule("node:os");
  const path = process.getBuiltinModule("node:path");
  const had = Object.hasOwn(process.env, "DATA_DIR");
  const previous = process.env.DATA_DIR;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "register-wave3-fal-hws-"));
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

const { POST: RUN } = await import("../../src/app/api/v1/fal/run/route.js");
const { POST: JOB, DELETE: JOB_DELETE } = await import("../../src/app/api/v1/fal/jobs/[id]/route.js");

afterAll(() => {
  const fs = process.getBuiltinModule("node:fs");
  fs.rmSync(isolated.dir, { recursive: true, force: true });
  if (isolated.had) process.env.DATA_DIR = isolated.previous;
  else delete process.env.DATA_DIR;
});

const KEY = "SYNTHETIC-fal-key:0003cccc";
const ENDPOINT = "fal-ai/flux/schnell";
const OPENAPI = {
  openapi: "3.0.4",
  components: { schemas: { Input: { type: "object", properties: { prompt: { type: "string" } }, required: ["prompt"] } } },
  paths: {
    [`/${ENDPOINT}`]: { post: { requestBody: { content: { "application/json": { schema: { $ref: "#/components/schemas/Input" } } } } } },
  },
};

function credentials(extra = {}) {
  return { connectionId: "conn-1", connectionName: "fal A", apiKey: KEY, providerSpecificData: {}, ...extra };
}

function runRequest(body, signal) {
  return new Request("http://localhost/v1/fal/run", {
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
const text = (socket, value) => socket.emit("message", Buffer.from(typeof value === "string" ? value : JSON.stringify(value)), false);
const answers = [];
async function answer(response) {
  const body = await response.clone().text();
  answers.push(`${response.status} ${JSON.stringify([...response.headers])} ${body}`);
  return response;
}

beforeEach(() => {
  m.sockets.length = 0;
  m.recorded.length = 0;
  m.credentialCalls = 0;
  m.credentials = credentials();
});

describe("POST /v1/fal/run over HTTP-over-WebSockets", () => {
  it("runs one invocation: key only on the upgrade, input sent once, SSE answer, one dispatched record", async () => {
    const response = await RUN(runRequest({ endpoint_id: "flux/schnell", openapi: OPENAPI, input: { prompt: "gate" } }));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/event-stream");
    expect(response.headers.get("cache-control")).toBe("no-store");
    const sessionId = response.headers.get("x-fal-session-id");
    expect(sessionId).toMatch(/^[0-9a-f-]{36}$/);

    expect(m.sockets).toHaveLength(1);
    const [socket] = m.sockets;
    expect(socket.url).toBe(`wss://ws.fal.run/${ENDPOINT}`);
    expect(socket.options).toMatchObject({ headers: { Authorization: `Key ${KEY}` }, followRedirects: false, handshakeTimeout: 15_000 });
    expect(socket.frames).toEqual([JSON.stringify({ prompt: "gate" })]);
    expect(m.recorded).toHaveLength(1);
    expect(m.recorded[0]).toMatchObject({ apiKey: "caller-key", usage: { provider: "fal-ai", model: ENDPOINT, connectionId: "conn-1", endpoint: "/v1/fal/run", modality: "fal" } });

    const reading = drain(response);
    text(socket, { type: "start", request_id: "r1", status: 200, headers: { "content-type": "application/json" } });
    text(socket, '{"images":[{"url":"https://fal.media/x.png"}]}');
    text(socket, { type: "end", request_id: "r1", status: 200 });

    // A follow-up input through the job route reaches the same socket.
    const follow = await answer(await JOB(new Request(`http://localhost/v1/fal/jobs/${sessionId}`, { method: "POST", body: JSON.stringify({ input: { prompt: "again" } }) }), { params: Promise.resolve({ id: sessionId }) }));
    expect(follow.status).toBe(202);
    expect(socket.frames).toHaveLength(2);
    const busy = await answer(await JOB(new Request(`http://localhost/v1/fal/jobs/${sessionId}`, { method: "POST", body: JSON.stringify({ input: { prompt: "third" } }) }), { params: Promise.resolve({ id: sessionId }) }));
    expect(busy.status).toBe(409);
    text(socket, { type: "start", request_id: "r2", status: 200, headers: { "content-type": "application/json" } });
    text(socket, '{"ok":2}');
    text(socket, { type: "end", request_id: "r2", status: 200 });

    const closed = await JOB_DELETE(new Request(`http://localhost/v1/fal/jobs/${sessionId}`, { method: "DELETE" }), { params: Promise.resolve({ id: sessionId }) });
    expect(closed.status).toBe(204);
    expect(socket.terminated).toBe(1);
    const body = await reading;
    answers.push(body);
    const list = events(body);
    expect(list.map((e) => e.event)).toEqual(["http-start", "final", "http-start", "final"]);
    expect(list[1].data).toMatchObject({ output: { images: [{ url: "https://fal.media/x.png" }] }, http: { status: 200 }, partial: false });
    const gone = await answer(await JOB(new Request(`http://localhost/v1/fal/jobs/${sessionId}`, { method: "POST", body: JSON.stringify({ input: { prompt: "late" } }) }), { params: Promise.resolve({ id: sessionId }) }));
    expect(gone.status).toBe(410);
    expect(m.recorded).toHaveLength(1);
  });

  it("forwards an upstream HTTP error as an `error` event with the http field", async () => {
    const response = await RUN(runRequest({ endpoint_id: ENDPOINT, openapi: OPENAPI, input: { prompt: "gate" } }));
    expect(response.status).toBe(200);
    const [socket] = m.sockets;
    const reading = drain(response);
    text(socket, { type: "start", request_id: "r1", status: 422, headers: { "content-type": "application/json" } });
    text(socket, '{"detail":"bad prompt"}');
    text(socket, { type: "end", request_id: "r1", status: 422 });
    socket.emit("close");
    const body = await reading;
    answers.push(body);
    const error = events(body).find((e) => e.event === "error");
    expect(error.data).toMatchObject({ http: { status: 422 }, output: { detail: "bad prompt" } });
  });

  it("refuses a malformed endpoint id with 400 before any key use or socket", async () => {
    for (const endpoint_id of ["fal-ai/../secrets", "no-slash", "a/./b", "x".repeat(301)]) {
      const response = await answer(await RUN(runRequest({ endpoint_id, openapi: OPENAPI, input: { prompt: "gate" } })));
      expect(response.status).toBe(400);
    }
    expect(m.sockets).toHaveLength(0);
    expect(m.credentialCalls).toBe(0);
    expect(m.recorded).toHaveLength(0);
  });

  it("refuses a relay proxy with 409 and opens no socket", async () => {
    m.credentials = credentials({ providerSpecificData: { vercelRelayUrl: "https://relay.example.invalid" } });
    const response = await answer(await RUN(runRequest({ endpoint_id: ENDPOINT, openapi: OPENAPI, input: { prompt: "gate" } })));
    expect(response.status).toBe(409);
    expect(m.sockets).toHaveLength(0);
    expect(m.recorded).toHaveLength(0);
  });

  it("closes the socket when the request is aborted and reports SUBMISSION_UNKNOWN", async () => {
    const controller = new AbortController();
    const response = await RUN(runRequest({ endpoint_id: ENDPOINT, openapi: OPENAPI, input: { prompt: "gate" } }, controller.signal));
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
    expect(answers.length).toBeGreaterThan(5);
    for (const value of answers) expect(value).not.toContain(KEY);
    for (const socket of m.sockets) expect(socket.url).not.toContain(KEY);
  });
});
