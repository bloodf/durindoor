// Closed synthetic transports only; generated registry indexing is a later unit.
import { afterEach, describe, expect, it, vi } from "vitest";
import { getExecutor } from "../../open-sse/executors/index.js";
import uc from "../../open-sse/providers/registry/uc.js";
import { createUcAttachmentChatExecutor, UC_CHAT_REGISTRY_MODELS } from "../../open-sse/services/providerParity/native-uc-chat/index.js";

const ENV = { DURINDOOR_UC_CONSUMER_SIGNIN: "1" };
const COOKIE = "SYNTHETIC-client-secret";
const JWT = "SYNTHETIC-scoped-token";
const credentials = { connectionId: "synthetic-uc", providerSpecificData: {
  ucClientCookie: COOKIE, ucSid: "sess_synthetic", ucUid: "user-synthetic",
  ucCookies: { __client: COOKIE }, ucAuthSource: "cookie-import",
  ucSignedInAt: "2026-11-01T00:00:00.000Z",
} };
const input = { model: UC_CHAT_REGISTRY_MODELS[0].id, body: { messages: [{ role: "user", content: "hello" }] }, stream: false, credentials };

function harness(frames) {
  const sent = [];
  const sockets = [];
  class Socket {
    constructor(url, options) {
      sockets.push({ url, options });
      queueMicrotask(() => this.onopen?.());
    }
    on() {}
    send(data) {
      sent.push(JSON.parse(data));
      queueMicrotask(() => {
        for (const frame of frames) this.onmessage?.({ data: JSON.stringify(frame) });
      });
    }
    close() {}
    terminate() {}
  }
  const sessions = { getSessionToken: vi.fn(async () => ({ ok: true, jwt: JWT })), forget: vi.fn() };
  const executor = createUcAttachmentChatExecutor({ env: ENV, sessionController: sessions, WebSocketImpl: Socket });
  return { executor, sessions, sent, sockets };
}

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("register-wave3-uc-chat", () => {
  it("shares the registered executor and refuses disabled chat before fetch", async () => {
    vi.stubEnv("DURINDOOR_UC_CONSUMER_SIGNIN", "0");
    const fetch = vi.fn(() => { throw new Error("unexpected fetch"); });
    vi.stubGlobal("fetch", fetch);
    expect(getExecutor("ucn")).toBe(getExecutor("uc"));
    const result = await getExecutor("uc").execute(input);
    expect(result.response.status).toBe(403);
    expect((await result.response.json()).error.code).toBe("uc_disabled");
    expect(fetch).not.toHaveBeenCalled();
    // register-wave3-uc-tts appends its tts row and kind behind the chat ones.
    expect(uc.models.slice(0, UC_CHAT_REGISTRY_MODELS.length)).toEqual(UC_CHAT_REGISTRY_MODELS);
    expect(uc.models.filter((m) => m.kind !== "tts")).toHaveLength(19);
    expect(uc.serviceKinds).toEqual(["llm", "tts"]);
    expect(uc.transport.executor).toBe("uc");
  });

  it("completes one mocked persona turn with the catalog id and Origin only", async () => {
    const h = harness([{ message_type: "text", text: "Hello" }, { message_type: "text", end_of_stream: true, raw_text: "Hello" }]);
    const result = await h.executor.execute(input);
    expect(result.response.status).toBe(200);
    expect((await result.response.json()).choices[0].message.content).toBe("Hello");
    expect(h.sessions.getSessionToken).toHaveBeenCalledOnce();
    expect(h.sent).toHaveLength(1);
    expect(h.sent[0].model).toBe(input.model);
    expect(h.sockets[0].options.headers).toEqual({ Origin: "https://uncensored.com" });
    expect(JSON.stringify({ url: result.url, headers: result.headers })).not.toContain(JWT);
  });

  it("keeps a pre-send challenge plain and never echoes credentials", async () => {
    const h = harness([]);
    h.sessions.getSessionToken.mockResolvedValue({ ok: false, kind: "needs_operator", message: COOKIE });
    const result = await h.executor.execute(input);
    expect(result.response.status).toBe(403);
    expect(result.acceptedTurn).toBeUndefined();
    const body = await result.response.text();
    expect(JSON.parse(body).error.code).toBe("uc_auth_challenge");
    expect(body).not.toContain(COOKIE);
    expect(h.sent).toEqual([]);
    expect(h.sockets).toEqual([]);
  });

  it.each([
    ["message_limit_exceeded", 429, "uc_message_limit_exceeded"],
    ["paywall_exceeded", 429, "uc_paywall_exceeded"],
    ["rate_limit_exceeded", 429, "uc_rate_limit_exceeded"],
    ["unauthorized", 401, "uc_auth_error"],
  ])("preserves post-send %s accounting without replay or secret leakage", async (code, status, expectedCode) => {
    const h = harness([{ type: "error", code, message: `${COOKIE} ${JWT}` }]);
    const result = await h.executor.execute(input);
    expect(result.response.status).toBe(status);
    expect(result.acceptedTurn).toEqual({ state: "accepted", outcome: "upstream-error" });
    const body = await result.response.text();
    expect(JSON.parse(body).error.code).toBe(expectedCode);
    expect(body).not.toContain(COOKIE);
    expect(body).not.toContain(JWT);
    expect(h.sent).toHaveLength(1);
    expect(h.sockets).toHaveLength(1);
    expect(h.sessions.forget).toHaveBeenCalledTimes(status === 401 ? 1 : 0);
  });
});
