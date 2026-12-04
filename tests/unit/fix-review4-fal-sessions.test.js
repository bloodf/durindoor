// fix-review4-fal-sessions: Review 4 findings on the fal session routes.
// 1. /v1/fal/run never leaves a closed connection registered.
// 2. Session ownership follows resolveResourceOwner (operator / stored key / local).
// 3. /v1/fal/realtime accepts the same endpoint aliases as /v1/fal/run.
// The `ws` client is a synthetic socket: nothing leaves the process and every key is synthetic.
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const isolated = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs");
  const os = process.getBuiltinModule("node:os");
  const path = process.getBuiltinModule("node:path");
  const had = Object.hasOwn(process.env, "DATA_DIR");
  const previous = process.env.DATA_DIR;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fix-review4-fal-"));
  process.env.DATA_DIR = dir;
  return { dir, had, previous };
});

const m = vi.hoisted(() => ({
  sockets: [],
  closeAfterOpen: false,
  credentialCalls: 0,
  policyModels: [],
  recorded: [],
  auth: null,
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
      const closeAfterOpen = m.closeAfterOpen;
      queueMicrotask(() => {
        this.readyState = 1;
        this.emit("open");
        if (closeAfterOpen) {
          this.readyState = 3;
          this.emit("close", 1006, Buffer.alloc(0));
        }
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
    return { connectionId: "conn-1", connectionName: "fal A", apiKey: KEY, providerSpecificData: {} };
  }),
}));
vi.mock("../../src/sse/services/apiKeyPolicy.js", () => ({
  enforceApiKeyModelPolicy: vi.fn(async (_request, model) => { m.policyModels.push(model); return null; }),
  recordAcceptedJobUsage: vi.fn(async (apiKey, usage) => { m.recorded.push({ apiKey, usage }); }),
}));
vi.mock("../../src/sse/utils/logger.js", () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(), request: vi.fn(), maskKey: vi.fn(() => "***") }));

const { POST: RUN } = await import("../../src/app/api/v1/fal/run/route.js");
const { POST: REALTIME } = await import("../../src/app/api/v1/fal/realtime/route.js");
const { POST: JOB, DELETE: JOB_DELETE } = await import("../../src/app/api/v1/fal/jobs/[id]/route.js");
const { falSessionCount } = await import("../../src/lib/fal/sessions.js");

afterAll(() => {
  const fs = process.getBuiltinModule("node:fs");
  fs.rmSync(isolated.dir, { recursive: true, force: true });
  if (isolated.had) process.env.DATA_DIR = isolated.previous;
  else delete process.env.DATA_DIR;
});

const KEY = "SYNTHETIC-fal-key:0005eeee";
const ENDPOINT = "fal-ai/flux/schnell";
const OPENAPI = {
  openapi: "3.0.4",
  components: { schemas: { Input: { type: "object", properties: { prompt: { type: "string" } }, required: ["prompt"] } } },
  paths: {
    [`/${ENDPOINT}`]: { post: { requestBody: { content: { "application/json": { schema: { $ref: "#/components/schemas/Input" } } } } } },
  },
};
const REALTIME_OPENAPI = { "x-fal-realtime": { path: "/realtime", input_schema: { type: "object", properties: { prompt: { type: "string" } }, required: ["prompt"] } } };

const OPERATOR = { ok: true, operator: true, billingEpoch: null };
const KEY_A = { ok: true, stored: true, apiKeyId: "key-a", billingEpoch: null };
const KEY_B = { ok: true, stored: true, apiKeyId: "key-b", billingEpoch: null };
const LOCAL = { ok: true, stored: false, billingEpoch: null };

function post(url, body, signal) {
  return new Request(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal });
}
const params = (id) => ({ params: Promise.resolve({ id }) });
const answers = [];
async function as(auth, fn) {
  m.auth = auth;
  const response = await fn();
  const streaming = response.headers.get("content-type") === "text/event-stream";
  answers.push(`${response.status} ${JSON.stringify([...response.headers])} ${streaming ? "" : await response.clone().text()}`);
  return response;
}
const followUp = (id) => JOB(post(`http://localhost/v1/fal/jobs/${id}`, { input: { prompt: "again" } }), params(id));
const remove = (id) => JOB_DELETE(new Request(`http://localhost/v1/fal/jobs/${id}`, { method: "DELETE" }), params(id));

async function openRun(auth, controller) {
  const response = await as(auth, () => RUN(post("http://localhost/v1/fal/run", { endpoint_id: ENDPOINT, openapi: OPENAPI, input: { prompt: "gate" } }, controller.signal)));
  expect(response.status).toBe(200);
  return { response, id: response.headers.get("x-fal-session-id") };
}

beforeEach(() => {
  m.sockets.length = 0;
  m.recorded.length = 0;
  m.policyModels.length = 0;
  m.credentialCalls = 0;
  m.closeAfterOpen = false;
  m.auth = KEY_A;
});

describe("/v1/fal/run closed-before-register", () => {
  it("a socket that closes between open and registration holds no session slot", async () => {
    const before = falSessionCount();
    m.closeAfterOpen = true;
    const response = await as(KEY_A, () => RUN(post("http://localhost/v1/fal/run", { endpoint_id: ENDPOINT, openapi: OPENAPI, input: { prompt: "gate" } })));
    expect(m.sockets).toHaveLength(1);
    expect(response.status).toBe(410);
    expect(response.headers.get("x-fal-session-id")).toBeNull();
    expect(falSessionCount()).toBe(before);
    expect(m.sockets[0].frames).toHaveLength(0);
    expect(m.recorded).toHaveLength(0);
  });
});

describe("fal session ownership follows resolveResourceOwner", () => {
  it("a local caller never reaches an operator or stored-key session; owners and the operator do", async () => {
    const before = falSessionCount();
    const controllers = [new AbortController(), new AbortController(), new AbortController()];
    const operator = await openRun(OPERATOR, controllers[0]);
    const owned = await openRun(KEY_A, controllers[1]);
    const local = await openRun(LOCAL, controllers[2]);
    expect(falSessionCount()).toBe(before + 3);
    const [operatorSocket, ownedSocket, localSocket] = m.sockets;

    // Local caller: 404 on the operator's and the stored key's session, POST and DELETE alike.
    for (const id of [operator.id, owned.id]) {
      expect((await as(LOCAL, () => followUp(id))).status).toBe(404);
      expect((await as(LOCAL, () => remove(id))).status).toBe(404);
    }
    // A stored key never reaches another key's or a local session.
    for (const id of [owned.id, local.id, operator.id]) {
      expect((await as(KEY_B, () => followUp(id))).status).toBe(404);
      expect((await as(KEY_B, () => remove(id))).status).toBe(404);
    }
    // A stored key never reaches a local session either, and unknown ids look the same.
    expect((await as(KEY_A, () => followUp(local.id))).status).toBe(404);
    expect((await as(LOCAL, () => followUp(crypto.randomUUID()))).status).toBe(404);
    expect(operatorSocket.terminated + ownedSocket.terminated + localSocket.terminated).toBe(0);

    // Owners reach their own sessions.
    for (const s of [operatorSocket, ownedSocket]) s.emit("message", Buffer.from(JSON.stringify({ type: "start", request_id: "r1", status: 200, headers: {} })), false);
    expect((await as(OPERATOR, () => remove(operator.id))).status).toBe(204);
    expect(operatorSocket.terminated).toBe(1);
    // The operator may reach any session (allowAllOwners), as for Files/Batches.
    expect((await as(OPERATOR, () => remove(local.id))).status).toBe(204);
    expect(localSocket.terminated).toBe(1);
    expect((await as(KEY_A, () => remove(owned.id))).status).toBe(204);
    expect(ownedSocket.terminated).toBe(1);

    // The 410 tombstone answers only the owner.
    expect((await as(KEY_A, () => followUp(owned.id))).status).toBe(410);
    expect((await as(LOCAL, () => followUp(owned.id))).status).toBe(404);
    expect((await as(KEY_B, () => followUp(owned.id))).status).toBe(404);
    expect((await as(LOCAL, () => followUp(local.id))).status).toBe(410);
    expect((await as(OPERATOR, () => followUp(operator.id))).status).toBe(410);
    expect((await as(LOCAL, () => followUp(operator.id))).status).toBe(404);
    expect(falSessionCount()).toBe(before);
    for (const c of controllers) c.abort();
  });
});

describe("/v1/fal/realtime endpoint aliases", () => {
  it.each([
    ["flux-2-pro", "fal-ai/flux-2-pro"],
    ["flux/dev", "fal-ai/flux/dev"],
  ])("%s connects to the canonical %s with policy on the canonical id", async (alias, canonical) => {
    const before = falSessionCount();
    const controller = new AbortController();
    const response = await as(KEY_A, () => REALTIME(post("http://localhost/v1/fal/realtime", { endpoint_id: alias, openapi: REALTIME_OPENAPI, input: { prompt: "gate" } }, controller.signal)));
    expect(response.status).toBe(200);
    expect(m.sockets).toHaveLength(1);
    expect(m.sockets[0].url).toBe(`wss://fal.run/${canonical}/realtime`);
    expect(m.policyModels).toEqual([`fal-ai/${canonical}`]);
    expect(m.recorded[0].usage.model).toBe(canonical);
    const reader = response.body.getReader();
    controller.abort();
    while (!(await reader.read()).done) { /* drain */ }
    expect(m.sockets[0].terminated).toBe(1);
    expect(falSessionCount()).toBe(before);
  });

  it("still refuses a malformed alias-like id before any key use or socket", async () => {
    const response = await as(KEY_A, () => REALTIME(post("http://localhost/v1/fal/realtime", { endpoint_id: "flux-2-pro/../x", openapi: REALTIME_OPENAPI, input: { prompt: "gate" } })));
    expect(response.status).toBe(400);
    expect(m.sockets).toHaveLength(0);
    expect(m.credentialCalls).toBe(0);
  });

  it("never shows the connection key in any answer", () => {
    expect(answers.length).toBeGreaterThan(10);
    for (const value of answers) expect(value).not.toContain(KEY);
  });
});
