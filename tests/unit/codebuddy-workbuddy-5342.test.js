import { afterEach, describe, expect, it, vi } from "vitest";
import { CodeBuddyExecutor } from "../../open-sse/executors/codebuddy-cn.js";
import { CodeBuddyIntlExecutor } from "../../open-sse/executors/codebuddy-intl.js";
import { probeCodeBuddyKey } from "../../open-sse/executors/codebuddy-auth.js";
import { getCodeBuddyCnUsage } from "../../open-sse/services/usage/codebuddy-cn.js";

const mocks = vi.hoisted(() => ({ fetch: vi.fn(), connection: null, proxy: { strict: true }, update: vi.fn() }));
vi.mock("../../open-sse/utils/proxyFetch.js", async (original) => ({
  ...await original(), proxyAwareFetch: (...args) => mocks.fetch(...args),
}));
vi.mock("@/lib/localDb", () => ({
  getProviderConnectionById: async () => mocks.connection,
  updateProviderConnection: (...args) => mocks.update(...args),
  getSettings: async () => ({}), getProviderNodeById: vi.fn(),
}));
vi.mock("@/lib/network/connectionProxy", () => ({ resolveConnectionProxyConfig: async () => mocks.proxy }));
vi.mock("@/lib/network/proxyTest", () => ({ testProxyUrl: vi.fn() }));
import { POST } from "../../src/app/api/providers/validate/route.js";
import { testSingleConnection, __setProviderTestFetchForTesting } from "../../src/app/api/providers/[id]/test/testUtils.js";

const response = (body, status = 200) => new Response(JSON.stringify(body), { status });
afterEach(() => { mocks.fetch.mockReset(); vi.restoreAllMocks(); __setProviderTestFetchForTesting(null); });

describe("frozen 9router #5342 WorkBuddy API-key contract", () => {
  it.each([["codebuddy-cn", CodeBuddyExecutor, "copilot.tencent.com"], ["codebuddy-intl", CodeBuddyIntlExecutor, "www.codebuddy.ai"]])(
    "%s executes the existing chat URL with local trimming and isolated identities", async (provider, Executor, host) => {
      const executor = new Executor();
      const credentials = Object.freeze({ apiKey: "  synthetic-key-12345678\n" });
      const body = Object.freeze({ session_id: "private-client-session", messages: [] });
      let sent;
      const outbound = async (url, init) => { sent = init; expect(url).toBe(`https://${host}/v2/chat/completions`); return response({}, 401); };
      mocks.fetch.mockImplementation(outbound);
      await executor.execute({ model: "test", body, stream: false, credentials,
        directFetch: outbound,
        requestPolicy: { maxTransportAttempts: 1 },
      });
      expect(sent.headers).toMatchObject({
        Authorization: "Bearer synthetic-key-12345678", "X-API-Key": "synthetic-key-12345678",
        "X-User-Id": "anonymous_12345678", "X-Product": "SaaS",
        "X-IDE-Type": "WorkBuddy", "X-IDE-Name": "WorkBuddy", "X-IDE-Version": "5.9.3",
        "X-Agent-Intent": "craft", "X-Agent-Purpose": "conversation", "X-Agent-Type": "main", "X-Agent-Runtime": "local-agent",
      });
      expect(sent.headers["X-Domain"]).toBeUndefined();
      expect(sent.headers["X-Root-Request-ID"]).toBe(sent.headers["X-Request-ID"]);
      expect(JSON.parse(sent.body).stream).toBe(true);
      const first = executor.buildHeaders(credentials, true, null, "test", body);
      const other = executor.buildHeaders({ apiKey: "second-key" }, true, null, "test", body);
      expect(first["X-Conversation-ID"]).toBe(sent.headers["X-Conversation-ID"]);
      expect(other["X-Conversation-ID"]).not.toBe(first["X-Conversation-ID"]);
      expect(first["X-Conversation-ID"]).not.toBe(body.session_id);
      expect(credentials.apiKey).toBe("  synthetic-key-12345678\n");
      expect(body).toEqual({ session_id: "private-client-session", messages: [] });
      const token = `header.${Buffer.from(JSON.stringify({ sub: "oauth-user", enterprise_id: "tenant" })).toString("base64url")}.signature`;
      const oauth = executor.buildHeaders({ accessToken: token }, true, null, "test", body);
      const mixed = executor.buildHeaders({ accessToken: token, apiKey: "ignored" }, true, null, "test", body);
      expect(mixed.Authorization).toBe(`Bearer ${token}`);
      expect(mixed["X-API-Key"]).toBeUndefined();
      expect(mixed["X-User-Id"]).toBe("oauth-user");
      expect(mixed["X-Enterprise-Id"]).toBe("tenant");
      expect(mixed["X-Domain"]).toBe(host);
      expect(mixed["User-Agent"]).toMatch(/^CLI\//);
      expect(oauth["X-Conversation-ID"]).toBe(mixed["X-Conversation-ID"]);
    });

  it.each([null, [], {}, "secret HTML", { code: 123, msg: "secret upstream" }, { code: "0" }].map((value) => [value]))(
    "rejects malformed or unsuccessful config safely: %j", async (payload) => {
      expect(await probeCodeBuddyKey("codebuddy-cn", "key", async () => response(payload)))
        .toEqual({ valid: false, error: "CodeBuddy config response rejected." });
    });
  it.each([401, 403, 429, 500])("rejects config status %s", async (status) => {
    const result = await probeCodeBuddyKey("codebuddy-cn", "key", async () => response({ secret: "key" }, status));
    expect(result.valid).toBe(false);
    expect(result.error).not.toContain("secret");
  });
  it.each([{}, [], null, "", " \n", "secret\r\nInjected: value"].map((value) => [value]))("rejects malformed key without transport: %j", async (key) => {
    const transport = vi.fn();
    expect((await probeCodeBuddyKey("codebuddy-cn", key, transport)).valid).toBe(false);
    expect(transport).not.toHaveBeenCalled();
  });
  it("does not leak parsing or transport exceptions", async () => {
    for (const transport of [
      async () => new Response("<html>secret</html>"),
      async () => { throw new Error("secret proxy key"); },
    ]) {
      expect(await probeCodeBuddyKey("codebuddy-cn", "key", transport))
        .toEqual({ valid: false, error: "CodeBuddy config request failed." });
    }
  });
  it("probes usage with the selected proxy and reports no invented balance", async () => {
    mocks.fetch.mockResolvedValueOnce(response({ code: 0 }));
    expect(await getCodeBuddyCnUsage(null, " key ", {}, mocks.proxy)).toEqual({
      plan: "API Key", quotas: {}, message: "WorkBuddy API key active. Credit balance is not reported via API key.",
    });
    expect(mocks.fetch).toHaveBeenCalledWith("https://copilot.tencent.com/v3/config", expect.objectContaining({
      method: "GET", headers: expect.objectContaining({ Authorization: "Bearer key", "X-API-Key": "key" }),
    }), mocks.proxy);
    mocks.fetch.mockResolvedValueOnce(response({ code: 0, data: { Response: { Data: {} } } }));
    await getCodeBuddyCnUsage("oauth", "ignored", {}, mocks.proxy);
    expect(mocks.fetch.mock.calls[1][0]).toContain("/billing/");
    expect(mocks.fetch.mock.calls[1][1].headers.Authorization).toBe("Bearer oauth");
  });
  it.each(["codebuddy-cn", "codebuddy-intl"])("%s validates both real routes via config and strict proxy", async (provider) => {
    const host = provider === "codebuddy-cn" ? "copilot.tencent.com" : "www.codebuddy.ai";
    mocks.fetch.mockImplementation(async (url, options, proxy) => {
      expect(url).toBe(`https://${host}/v3/config`);
      expect(options.method).toBe("GET");
      expect(options.headers["X-API-Key"]).toBe("key");
      expect(proxy).toBe(mocks.proxy);
      return response({ code: 0 });
    });
    const result = await POST(new Request("http://localhost/api/providers/validate", {
      method: "POST", body: JSON.stringify({ provider, apiKey: " key ", providerSpecificData: { strict: true } }),
    }));
    expect(await result.json()).toMatchObject({ valid: true });
    mocks.connection = { id: "fixture", provider, authType: "apikey", apiKey: " key " };
    __setProviderTestFetchForTesting((...args) => mocks.fetch(...args));
    expect(await testSingleConnection("fixture")).toMatchObject({ valid: true });
    expect(mocks.connection.apiKey).toBe(" key ");
    for (const payload of [null, [], {}, { code: 99, msg: "secret upstream key" }]) {
      mocks.fetch.mockImplementation(async () => response(payload));
      const invalid = await POST(new Request("http://localhost/api/providers/validate", {
        method: "POST", body: JSON.stringify({ provider, apiKey: "key" }),
      }));
      expect(await invalid.json()).toEqual({ valid: false, error: "CodeBuddy config response rejected." });
      expect(await testSingleConnection("fixture")).toMatchObject({ valid: false, error: "CodeBuddy config response rejected." });
    }
    mocks.fetch.mockRejectedValue(new Error("secret proxy failed"));
    const failed = await POST(new Request("http://localhost/api/providers/validate", {
      method: "POST", body: JSON.stringify({ provider, apiKey: "key" }),
    }));
    expect(await failed.json()).toEqual({ valid: false, error: "CodeBuddy config request failed." });
  });
  it.each(["oauth", "mixed", "auth_token"])("preserves the CN billing validation path for %s", async (mode) => {
    mocks.connection = {
      id: "billing-fixture", provider: "codebuddy-cn",
      authType: mode === "oauth" ? "oauth" : mode === "mixed" ? "apikey" : "auth_token",
      apiKey: mode === "auth_token" ? "staged-token" : "ignored-key",
      ...(mode === "auth_token" ? {} : { accessToken: "oauth-token" }),
      expiresAt: "2099-01-01T00:00:00.000Z",
    };
    const before = structuredClone(mocks.connection);
    mocks.fetch.mockResolvedValue(response({ code: 0 }));
    __setProviderTestFetchForTesting((...args) => mocks.fetch(...args));
    expect(await testSingleConnection("billing-fixture")).toMatchObject({ valid: true });
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
    expect(mocks.fetch).toHaveBeenCalledWith(
      "https://copilot.tencent.com/v2/billing/meter/get-user-resource",
      expect.objectContaining({ method: "POST", body: "{}", headers: expect.objectContaining({
        Authorization: `Bearer ${mode === "auth_token" ? "staged-token" : "oauth-token"}`,
      }) }), mocks.proxy,
    );
    expect(mocks.fetch.mock.calls[0][1].headers["X-API-Key"]).toBeUndefined();
    expect(mocks.connection).toEqual(before);
  });

});
