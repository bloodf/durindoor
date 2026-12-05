import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSettings: vi.fn(),
  getApiKeyByKey: vi.fn(),
  getApiKeyUsageLimitStatus: vi.fn(),
  getApiKeyUsageTotals: vi.fn(),
  getComboModels: vi.fn(),
  getModelInfo: vi.fn(),
  getProviderCredentials: vi.fn(),
  handleChatCore: vi.fn(),
  enforceApiKeyModelPolicy: vi.fn(),
}));

vi.mock("@/lib/localDb", () => ({
  getSettings: mocks.getSettings,
  getApiKeyByKey: mocks.getApiKeyByKey,
  getApiKeyUsageLimitStatus: mocks.getApiKeyUsageLimitStatus,
  getApiKeyUsageTotals: mocks.getApiKeyUsageTotals,
}));
vi.mock("../../src/sse/services/model.js", async (importOriginal) => ({
  ...(await importOriginal()),
  getComboModels: mocks.getComboModels,
  getModelInfo: mocks.getModelInfo,
  loadCustomCapabilities: async () => null,
}));
vi.mock("../../src/sse/services/auth.js", () => ({
  getProviderCredentials: mocks.getProviderCredentials,
  getProviderCredentialsWithQuotaPreflight: mocks.getProviderCredentials,
  markAccountUnavailable: vi.fn(),
  clearAccountError: vi.fn(),
  extractApiKey: vi.fn(() => "sk-test"),
  evaluateApiKeyAuth: vi.fn(async () => ({ ok: true, stored: true })),
  resolveClientApiKey: vi.fn(async () => ({ apiKey: "sk-test", auth: { ok: true, stored: true } })),
}));
vi.mock("../../src/sse/services/apiKeyPolicy.js", () => ({
  enforceApiKeyModelPolicy: mocks.enforceApiKeyModelPolicy,
}));
// The app token-refresh adapter keeps its real public surface. The chat
// runtime binding (src/sse/services/chatCoreRuntime.js) reads `refreshRuntime`
// at module scope, so a two-export stub broke collection with
// `No "refreshRuntime" export is defined on the ... mock` and this whole file
// never ran a case. The partial mock below preserves every real export
// (TOKEN_EXPIRY_BUFFER_MS, refreshRuntime, runtimeOptions, ...) and stubs only
// the two entrypoints this suite must not execute: the proactive refresh,
// which would reach the provider token endpoint, and the durable credential
// write, which would touch localDb. The real adapter is import-side-effect
// free — its app callbacks load lazily on first use — so loading it here
// performs no credential or network access, and the app-owned Codex claim,
// xAI exchange and Antigravity lease callbacks stay bound and offline.
vi.mock("../../src/sse/services/tokenRefresh.js", async (importOriginal) => ({
  ...(await importOriginal()),
  checkAndRefreshToken: vi.fn(async (_provider, credentials) => credentials),
  updateProviderCredentials: vi.fn(),
}));
vi.mock("../../open-sse/handlers/chatCore.js", () => ({
  handleChatCore: mocks.handleChatCore,
}));
vi.mock("../../open-sse/services/projectId.js", () => ({
  getProjectIdForConnection: vi.fn(),
}));

const { handleChat } = await import("../../src/sse/handlers/chat.js");

function chatRequest(content, overrides = {}) {
  return new Request("http://localhost/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer sk-test",
    },
    body: JSON.stringify({
      model: "openai/gpt-4o",
      messages: [{ role: "user", content }],
      stream: false,
      ...overrides,
    }),
  });
}

function responsesRequest(input, { accept = "application/json", stream } = {}) {
  const body = { model: "openai/gpt-4o", input };
  if (stream !== undefined) body.stream = stream;
  return new Request("http://localhost/v1/responses", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer sk-test",
      Accept: accept,
    },
    body: JSON.stringify(body),
  });
}

describe("Ponytail route integration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getSettings.mockResolvedValue({
      requireApiKey: true,
      ccFilterNaming: false,
      comboStrategy: "fallback",
      comboStickyRoundRobinLimit: 1,
    });
    mocks.getApiKeyByKey.mockResolvedValue({
      id: "key-id",
      name: "test key",
      allowedCombos: [],
    });
    mocks.getApiKeyUsageLimitStatus.mockResolvedValue({
      exceeded: false,
      usedTokens: 0,
      limitTokens: 0,
    });
    mocks.getApiKeyUsageTotals.mockResolvedValue({
      totalRequests: 4,
      totalTokens: 250,
      totalCost: 0.5,
    });
    mocks.getComboModels.mockResolvedValue(null);
    mocks.getModelInfo.mockResolvedValue({ provider: "openai", model: "gpt-4o" });
    mocks.enforceApiKeyModelPolicy.mockResolvedValue(null);
  });

  it("returns scoped gain totals before model or provider account lookup", async () => {
    const response = await handleChat(chatRequest("/ponytail-gain"));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.choices[0].message.content).toContain("lifetime (this API key)");
    expect(body.choices[0].message.content).toContain("total tokens: 250");
    expect(mocks.getApiKeyUsageTotals).toHaveBeenCalledOnce();
    expect(mocks.getApiKeyUsageTotals).toHaveBeenCalledWith("key-id");
    expect(mocks.getModelInfo).not.toHaveBeenCalled();
    expect(mocks.getProviderCredentials).not.toHaveBeenCalled();
    expect(mocks.handleChatCore).not.toHaveBeenCalled();
  });

  it("passes an ordinary request through to provider dispatch unchanged", async () => {
    mocks.getProviderCredentials.mockResolvedValue({
      connectionId: "connection-1",
      connectionName: "test account",
      accessToken: "token",
    });
    mocks.handleChatCore.mockResolvedValue({
      success: true,
      response: new Response("upstream", { status: 200 }),
    });

    const requestBody = {
      messages: [
        { role: "tool", tool_call_id: "call_1", content: "/ponytail-help" },
        { role: "user", content: "hello" },
      ],
      tools: [{ type: "function", function: { name: "lookup", parameters: { type: "object" } } }],
      stream: true,
      temperature: 0.25,
      metadata: { trace: "keep-me" },
    };
    const response = await handleChat(chatRequest("unused", requestBody));

    expect(await response.text()).toBe("upstream");
    expect(mocks.getApiKeyUsageTotals).not.toHaveBeenCalled();
    expect(mocks.getProviderCredentials).toHaveBeenCalledOnce();
    expect(mocks.handleChatCore).toHaveBeenCalledOnce();
    expect(mocks.handleChatCore.mock.calls[0][0].body).toEqual({
      model: "openai/gpt-4o",
      ...requestBody,
    });
  });

  it("bypasses Ponytail command interception on X-DurinDoor-Token-Saver: off", async () => {
    mocks.getProviderCredentials.mockResolvedValue({
      connectionId: "connection-1",
      connectionName: "test account",
      accessToken: "token",
    });
    mocks.handleChatCore.mockResolvedValue({
      success: true,
      response: new Response(JSON.stringify({
        choices: [{ message: { role: "assistant", content: "upstream" } }],
      }), { status: 200, headers: { "content-type": "application/json" } }),
    });

    const response = await handleChat(new Request("http://localhost/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer sk-test",
        "X-DurinDoor-Token-Saver": "off",
      },
      body: JSON.stringify({
        model: "openai/gpt-4o",
        messages: [{ role: "user", content: "/ponytail-help" }],
        stream: false,
      }),
    }));

    const body = await response.json();
    expect(body.choices[0].message.content).toBe("upstream");
    expect(mocks.getApiKeyUsageTotals).not.toHaveBeenCalled();
    expect(mocks.getProviderCredentials).toHaveBeenCalledOnce();
    expect(mocks.handleChatCore).toHaveBeenCalledOnce();
    expect(mocks.handleChatCore.mock.calls[0][0].body.messages).toEqual([
      { role: "user", content: "/ponytail-help" },
    ]);
  });

  it("returns native Responses JSON by default on the direct Next route", async () => {
    const response = await handleChat(responsesRequest([{
      type: "message",
      role: "user",
      content: [{ type: "input_text", text: "/ponytail-help" }],
    }]));
    const body = await response.json();

    expect(response.headers.get("Content-Type")).toBe("application/json");
    expect(body).toMatchObject({
      object: "response",
      model: "openai/gpt-4o",
      status: "completed",
      output: [{ content: [{ type: "output_text" }] }],
    });
    expect(body.choices).toBeUndefined();
    expect(mocks.getProviderCredentials).not.toHaveBeenCalled();
  });

  it("honors Accept SSE with ordered native events on the direct Responses route", async () => {
    const response = await handleChat(responsesRequest("/ponytail-help", {
      accept: "text/event-stream",
    }));
    const text = await response.text();
    const events = text.split("\n").filter((line) => line.startsWith("event: ")).map((line) => line.slice(7));

    expect(response.headers.get("Content-Type")).toBe("text/event-stream");
    expect(events).toEqual([
      "response.created",
      "response.in_progress",
      "response.output_item.added",
      "response.content_part.added",
      "response.output_text.delta",
      "response.output_text.done",
      "response.content_part.done",
      "response.output_item.done",
      "response.completed",
    ]);
    expect(events.filter((event) => event === "response.completed")).toHaveLength(1);
    expect(text).not.toContain('"choices"');
    expect(text).not.toContain("[DONE]");
    expect(mocks.getProviderCredentials).not.toHaveBeenCalled();
  });

  it("binds the real app refresh runtime into the chat core runtime", async () => {
    mocks.getProviderCredentials.mockResolvedValue({
      connectionId: "connection-1",
      connectionName: "test account",
      accessToken: "token",
    });
    mocks.handleChatCore.mockResolvedValue({
      success: true,
      response: new Response("upstream", { status: 200 }),
    });

    const response = await handleChat(chatRequest("hello"));
    expect(response.status).toBe(200);

    const { refreshRuntime, runtimeOptions, TOKEN_EXPIRY_BUFFER_MS } =
      await import("../../src/sse/services/tokenRefresh.js");
    const runtime = mocks.handleChatCore.mock.calls[0][0].runtime;

    // Identity: the chat core must receive the adapter's own frozen runtime
    // object — not a copy, a noop or undefined. A mock seam that satisfied
    // "refreshRuntime is defined" with an empty object would fail here.
    expect(runtime.refreshRuntime).toBe(refreshRuntime);
    expect(Object.isFrozen(runtime.refreshRuntime)).toBe(true);

    // The three app-owned callback ports survive the mock seam, so the
    // dispatch executor-refresh fallback still reaches the Codex claim, the
    // xAI exchange and the Antigravity lease instead of failing closed.
    expect(Object.keys(runtime.refreshRuntime).sort()).toEqual([
      "claimCodexRefreshAttempt",
      "exchangeAntigravityRefresh",
      "refreshXaiAccessToken",
    ]);
    for (const callback of Object.values(runtime.refreshRuntime)) {
      expect(typeof callback).toBe("function");
    }

    // The rest of the adapter's public surface stays real as well, so the
    // refresh-lead buffer and the shared runtime options keep their real
    // values instead of collapsing to undefined.
    expect(runtimeOptions.runtime).toBe(refreshRuntime);
    expect(Object.isFrozen(runtimeOptions)).toBe(true);
    expect(TOKEN_EXPIRY_BUFFER_MS).toBe(5 * 60 * 1000);
  });
});
