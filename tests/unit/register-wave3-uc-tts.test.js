// register-wave3-uc-tts: the opt-in UC consumer speech adapter through
// TTS_ADAPTERS and handleTtsCore. Closed mocks only: the Clerk mint is a mocked
// fetch, the speech socket is a synthetic class, every credential is synthetic.
// Generated registry indexing is a later unit.
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getTtsAdapter } from "../../open-sse/handlers/ttsProviders/index.js";
import { handleTtsCore } from "../../open-sse/handlers/ttsCore.js";
import uc from "../../open-sse/providers/registry/uc.js";
import { UC_CHAT_REGISTRY_MODELS } from "../../open-sse/services/providerParity/native-uc-chat/index.js";
import { __setUcTtsWebSocketForTesting, ucTtsAdapter } from "../../open-sse/services/providerParity/native-uc-tts/index.js";

const REGISTRATION = JSON.parse(readFileSync(new URL(
  "../../open-sse/services/providerParity/native-uc-tts/registration.json", import.meta.url), "utf8"));
const TTS_HANDLER = readFileSync(new URL("../../src/sse/handlers/tts.js", import.meta.url), "utf8");

const b64url = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
const UID = "0a1b2c3d-0000-4000-8000-00000000000a";
const SID = "sess_SYNTHETICaaaa";
const COOKIE = "SYNTHETIC-client-cookie-aaaa";
const JWT = `${b64url({ alg: "RS256" })}.${b64url({ uid: UID, sid: "a", exp: 9_999_999_999 })}.SYNTHETICsig`;
const credentials = { connectionId: "synthetic-uc", providerSpecificData: { ucClientCookie: COOKIE, ucSid: SID, ucUid: UID } };
const MP3 = Buffer.concat([Buffer.from("ID3"), Buffer.alloc(200, 7)]);

let fetchCalls;
let sockets;
let restoreSocket;

function serveFetch(...responses) {
  vi.stubGlobal("fetch", vi.fn(async (url, init) => {
    fetchCalls.push({ url: String(url), init });
    const next = responses.shift();
    if (!next) throw new Error(`Unexpected request: ${url}`);
    return next;
  }));
}
const minted = () => new Response(JSON.stringify({ object: "token", jwt: JWT }), { status: 200, headers: { "content-type": "application/json" } });

function socketClass(script) {
  return class Socket {
    constructor(url, options) {
      this.url = url;
      this.options = options;
      this.sent = [];
      this.listeners = {};
      sockets.push(this);
      queueMicrotask(() => script?.(this));
    }
    on(event, handler) { this.listeners[event] = handler; }
    send(data) { this.sent.push(JSON.parse(data)); }
    close() {}
    terminate() {}
  };
}
const answers = (...frames) => (socket) => {
  socket.onopen?.();
  for (const frame of frames) socket.onmessage?.({ data: frame });
  socket.onclose?.({ code: 1000 });
};

beforeEach(() => {
  fetchCalls = [];
  sockets = [];
  serveFetch();
  restoreSocket = __setUcTtsWebSocketForTesting(socketClass(null));
});
afterEach(() => {
  restoreSocket();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("register-wave3-uc-tts", () => {
  it("registers speech behind the chat rows and answers 403 with no mint or socket while disabled", async () => {
    expect(REGISTRATION.status).toBe("registered");
    expect(REGISTRATION.registeredBy).toBe("register-wave3-uc-tts");
    expect(getTtsAdapter("uc")).toBe(ucTtsAdapter);
    expect(getTtsAdapter("ucn")).toBe(ucTtsAdapter);
    expect(uc.serviceKinds).toEqual(["llm", "tts"]);
    expect(uc.models.slice(0, UC_CHAT_REGISTRY_MODELS.length)).toEqual(UC_CHAT_REGISTRY_MODELS);
    expect(uc.models.at(-1)).toEqual({ id: "jade", name: "UC Voice (Jade)", kind: "tts" });
    expect(TTS_HANDLER).toMatch(/NAMED_FORMAT_PROVIDERS = new Set\(\[[^\]]*"uc", "ucn"\]\)/);

    for (const value of [undefined, "0", "true"]) {
      if (value === undefined) vi.stubEnv("DURINDOOR_UC_CONSUMER_SIGNIN", undefined);
      else vi.stubEnv("DURINDOOR_UC_CONSUMER_SIGNIN", value);
      const result = await handleTtsCore({ provider: "uc", model: "jade", input: "hello", credentials });
      expect(result.success).toBe(false);
      expect(result.status).toBe(403);
      expect((await result.response.json()).error.message).toBe("UC speech is not enabled");
    }
    expect(fetchCalls).toEqual([]);
    expect(sockets).toEqual([]);
  });

  it("synthesizes one mocked mp3 through handleTtsCore with input-character accounting", async () => {
    vi.stubEnv("DURINDOOR_UC_CONSUMER_SIGNIN", "1");
    serveFetch(minted());
    restoreSocket();
    restoreSocket = __setUcTtsWebSocketForTesting(socketClass(answers(
      JSON.stringify({ type: "usage_update", usage_percent: 3, threshold_crossed: false }),
      JSON.stringify({ data: MP3.toString("base64") }),
    )));
    const result = await handleTtsCore({ provider: "ucn", model: "jade", input: "hello there", credentials, requestedResponseFormat: "mp3" });
    expect(result.success).toBe(true);
    expect(Buffer.from(await result.response.arrayBuffer())).toEqual(MP3);
    expect(result.accounting.nativeUnits.characters).toBe(11);
    expect(fetchCalls).toHaveLength(1);
    expect(fetchCalls[0].url).toBe(`https://clerk.uncensored.com/v1/client/sessions/${SID}/tokens?_clerk_js_version=5.127.1`);
    expect(fetchCalls[0].init.redirect).toBe("manual");
    expect(sockets).toHaveLength(1);
    expect(sockets[0].url).toBe(`wss://tts-stream.chatuncensored.ai/${UID}?token=${encodeURIComponent(JWT)}`);
    expect(sockets[0].options.headers).toEqual({ Origin: "https://uncensored.com" });
    expect(sockets[0].sent).toHaveLength(1);
    expect(sockets[0].sent[0]).toMatchObject({ message_type: "start", text: "hello there", model: "jade", voice: "jade", token: JWT });
  });

  it("maps an upstream mint refusal to 401 without echoing the body or opening a socket", async () => {
    vi.stubEnv("DURINDOOR_UC_CONSUMER_SIGNIN", "1");
    serveFetch(new Response(JSON.stringify({ errors: [{ message: `upstream echo ${COOKIE}` }] }), { status: 401 }));
    const result = await handleTtsCore({ provider: "uc", model: "jade", input: "hello", credentials });
    expect(result.status).toBe(401);
    expect(result.acceptedJob).toBeUndefined();
    const text = await result.response.text();
    expect(text).not.toContain(COOKIE);
    expect(text).not.toContain("upstream echo");
    expect(sockets).toEqual([]);
  });

  it.each([
    ["oversize input", { input: "x".repeat(4097) }],
    ["a named container other than mp3", { requestedResponseFormat: "wav" }],
  ])("refuses %s with 400 before the mint", async (_label, overrides) => {
    vi.stubEnv("DURINDOOR_UC_CONSUMER_SIGNIN", "1");
    const result = await handleTtsCore({ provider: "uc", model: "jade", input: "hello", credentials, ...overrides });
    expect(result.status).toBe(400);
    expect(fetchCalls).toEqual([]);
    expect(sockets).toEqual([]);
  });
});
