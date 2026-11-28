// Frozen upstream #5132 (decolua/9router f39d8f07…7e6c7aec): the international
// gateway carries its own conversation-message id instead of reusing the request
// id. The fork keeps its own account/session conversation derivation, its
// request/root-request relationship and the unchanged CN and WorkBuddy contracts.
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock("../../open-sse/utils/proxyFetch.js", async (original) => ({
  ...await original(), proxyAwareFetch: (...args) => mocks.fetch(...args),
}));

import { getExecutor } from "../../open-sse/executors/index.js";

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const ACCOUNTS = [
  { connectionId: "account-a", apiKey: "account-a-key-12345678" },
  { connectionId: "account-b", apiKey: "account-b-key-87654321" },
];
const SESSIONS = ["session-a", "session-b"];
const BODY = { messages: [{ role: "user", content: "hi" }] };

const headersFor = (provider, { credentials, session, body = BODY } = {}) =>
  getExecutor(provider).buildHeaders(
    credentials ?? ACCOUNTS[0],
    true,
    { clientHeaders: session ? { "x-session-id": session } : {} },
    "glm-5.2",
    body,
  );

describe("CodeBuddy Intl conversation-message identity (#5132)", () => {
  it("keeps one conversation per account and session pair across turns", () => {
    const conversations = new Set();
    for (const credentials of ACCOUNTS) {
      for (const session of SESSIONS) {
        const first = headersFor("codebuddy-intl", { credentials, session });
        const second = headersFor("codebuddy-intl", { credentials, session });
        expect(second["X-Conversation-ID"]).toBe(first["X-Conversation-ID"]);
        conversations.add(first["X-Conversation-ID"]);
      }
    }
    // Two accounts x two sessions: no pair may share a conversation.
    expect(conversations.size).toBe(ACCOUNTS.length * SESSIONS.length);
  });

  it("mints a fresh conversation when the request carries no session", () => {
    const first = headersFor("codebuddy-intl", { credentials: ACCOUNTS[0] });
    const second = headersFor("codebuddy-intl", { credentials: ACCOUNTS[0] });
    expect(first["X-Conversation-ID"]).not.toBe(second["X-Conversation-ID"]);
  });

  it("mints a fresh request id and a distinct conversation-message id per dispatch", () => {
    const requestIds = new Set();
    const messageIds = new Set();
    for (const credentials of ACCOUNTS) {
      for (const session of SESSIONS) {
        for (let turn = 0; turn < 2; turn += 1) {
          const headers = headersFor("codebuddy-intl", { credentials, session });
          expect(headers["X-Request-ID"]).toMatch(UUID_V4);
          expect(headers["X-Conversation-Message-ID"]).toMatch(UUID_V4);
          // The message id is its own id, never the request id.
          expect(headers["X-Conversation-Message-ID"]).not.toBe(headers["X-Request-ID"]);
          // The request/root-request relationship survives unchanged.
          expect(headers["X-Conversation-Request-ID"]).toBe(headers["X-Request-ID"]);
          expect(headers["X-Root-Request-ID"]).toBe(headers["X-Request-ID"]);
          requestIds.add(headers["X-Request-ID"]);
          messageIds.add(headers["X-Conversation-Message-ID"]);
        }
      }
    }
    expect(requestIds.size).toBe(ACCOUNTS.length * SESSIONS.length * 2);
    expect(messageIds.size).toBe(ACCOUNTS.length * SESSIONS.length * 2);
  });

  it("leaves the CN gateway's shared request and message id alone", () => {
    const headers = headersFor("codebuddy-cn", { credentials: ACCOUNTS[0], session: "session-a" });
    expect(headers["X-Conversation-Message-ID"]).toBe(headers["X-Request-ID"]);
    expect(headers["X-Conversation-Request-ID"]).toBe(headers["X-Request-ID"]);
    expect(headers["X-Root-Request-ID"]).toBe(headers["X-Request-ID"]);
  });
});

describe("CodeBuddy Intl dispatched request (#5132)", () => {
  const sse = 'data: {"choices":[{"index":0,"delta":{"content":"hello"},"finish_reason":""}]}\n\ndata: {"choices":[{"index":0,"delta":{},"finish_reason":"stop"}],"usage":{"prompt_tokens":2,"completion_tokens":1}}\n\ndata: [DONE]\n\n';
  const proxyOptions = { strictProxy: true, proxyUrl: "http://proxy.invalid:8080" };
  beforeEach(() => { mocks.fetch.mockReset(); });

  it.each([
    ["apikey", { apiKey: "synthetic-key-12345678" }],
    ["oauth", { accessToken: "synthetic-oauth" }],
    ["mixed", { accessToken: "synthetic-oauth", apiKey: "ignored-key" }],
  ])("keeps the %s identity, channel, proxy, body and SSE contract", async (mode, credentials) => {
    let captured;
    mocks.fetch.mockImplementation(async (url, options, proxy) => {
      captured = { url, headers: options.headers, body: options.body, proxy };
      return options.directFetch(url, options);
    });

    const result = await getExecutor("codebuddy-intl").execute({
      model: "hy3",
      body: { model: "hy3", messages: [{ role: "user", content: "hi" }] },
      stream: true,
      credentials: { ...credentials, connectionId: "account-a" },
      requestContext: { clientHeaders: { "x-session-id": "session-a" } },
      proxyOptions,
      requestPolicy: { maxTransportAttempts: 1 },
      directFetch: async () => new Response(sse, { headers: { "content-type": "text/event-stream" } }),
    });

    expect(captured.url).toBe("https://www.codebuddy.ai/v2/chat/completions");
    // The selected connection's proxy binding is still the egress route.
    expect(captured.proxy).toBe(proxyOptions);
    expect(mocks.fetch).toHaveBeenCalledTimes(1);

    // Authentication and channel identity are unchanged by the message id.
    expect(captured.headers.Authorization).toBe(
      mode === "apikey" ? "Bearer synthetic-key-12345678" : "Bearer synthetic-oauth",
    );
    expect(captured.headers["X-API-Key"]).toBe(mode === "apikey" ? "synthetic-key-12345678" : undefined);
    expect(captured.headers["x-codebuddy-request"]).toBe("1");
    expect(captured.headers["X-IDE-Type"]).toBe(mode === "apikey" ? "WorkBuddy" : "CLI");
    expect(captured.headers["X-Root-Request-ID"]).toBe(captured.headers["X-Request-ID"]);
    expect(captured.headers["X-Conversation-Request-ID"]).toBe(captured.headers["X-Request-ID"]);
    expect(captured.headers["X-Conversation-Message-ID"]).not.toBe(captured.headers["X-Request-ID"]);
    expect(captured.headers["X-Conversation-Message-ID"]).toMatch(UUID_V4);

    const sent = JSON.parse(captured.body);
    expect(sent.stream).toBe(true);
    expect(sent.messages[0].role).toBe("system");

    expect(result.response.headers.has("content-length")).toBe(false);
    const output = await result.response.text();
    expect(output).toContain("hello");
    expect(output).toContain("[DONE]");
  });
});
