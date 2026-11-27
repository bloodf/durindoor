import "../translator/registerAll.js";
import { translateRequest } from "../../open-sse/translator/index.js";
import { FORMATS } from "../../open-sse/translator/formats.js";
import { convertResponsesStreamToJson } from "../../open-sse/transformer/streamToJsonConverter.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
const stagedGapGpt = JSON.parse(fs.readFileSync(new URL("../../open-sse/providers/staging/gapgpt.json", import.meta.url), "utf8"));
import { PROVIDERS, PROVIDER_MODELS } from "../../open-sse/providers/index.js";
import REGISTRY from "../../open-sse/providers/registry/index.js";
import { getExecutor, hasSpecializedExecutor, REGISTERED_EXECUTOR_IDS } from "../../open-sse/executors/index.js";
import { getUsageForProvider } from "../../open-sse/services/usage.js";
import { buildRegistryProviderProbe, probeRegistryProvider } from "../../src/lib/providerProbe.js";
import { proxyAwareFetch } from "../../open-sse/utils/proxyFetch.js";
vi.mock("../../open-sse/utils/proxyFetch.js", () => ({ proxyAwareFetch: vi.fn(), resolveProxyForRequest: vi.fn() }));
vi.mock("../../open-sse/utils/kimchiUserAgent.js", () => ({ getKimchiUserAgent: () => "kimchi/offline-fixture", updateKimchiUserAgent: vi.fn() }));
// All credentials and account identifiers in this file are made-up fixtures.
const credentials = { accessToken: "made-up-gap-token", apiKey: "made-up-gap-key", connectionId: "made-up-connection", providerSpecificData: { chatgptAccountId: "made-up-chatgpt-account" } };
const proxy = { connectionProxyEnabled: true, connectionProxyUrl: "http://127.0.0.1:19999" };
const sse = () => new Response('event: response.output_text.delta\ndata: {"type":"response.output_text.delta","delta":"hello"}\n\nevent: response.completed\ndata: {"type":"response.completed","response":{"id":"made-up-response","status":"completed","output":[]}}\n\n', { headers: { "Content-Type": "text/event-stream" } });
beforeEach(() => { vi.clearAllMocks(); proxyAwareFetch.mockImplementation(async () => sse()); });
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });
describe("GapGPT #3350", () => {
  it("stages the pinned contract without public provider or catalog registration", () => {
    const p = stagedGapGpt;
    expect(REGISTRY.some(p => p.id === "gapgpt")).toBe(false);
    expect(PROVIDERS.gapgpt).toBeUndefined();
    expect(PROVIDER_MODELS.gapgpt).toBeUndefined();
    expect(p.authModes).toEqual(["oauth"]);
    expect(p.alias).toBe("gg");
    expect(p.transport.baseUrl).toBe("https://api.gapgpt.app/v1/responses");
    expect(p.transport.forceStream).toBe(true);
    expect(getExecutor("gapgpt").provider).toBe("gapgpt");
    expect(getExecutor("gapgpt")).toBe(getExecutor("gapgpt"));
    expect(REGISTERED_EXECUTOR_IDS).not.toContain("gapgpt");
    expect(REGISTERED_EXECUTOR_IDS).not.toContain("gg");
    expect(hasSpecializedExecutor("gapgpt")).toBe(false);
  });
  it("dispatches native Responses with forced streaming, isolated credentials and proxy binding", async () => {
    const body = { instructions: "Keep my agent instructions", input: [{ role: "user", content: "hello" }, { role: "assistant", content: "agent history" }] };
    const original = structuredClone(body);
    const result = await getExecutor("gapgpt").execute({ model: "gpt-5.5", body, stream: false, credentials, proxyOptions: proxy });
    expect(await result.response.text()).toContain('"delta":"hello"');
    const [url, init, route] = proxyAwareFetch.mock.calls[0];
    expect(url).toBe("https://api.gapgpt.app/v1/responses");
    expect(init.redirect).toBe("error");
    expect(init.headers.Authorization).toBe("Bearer made-up-gap-token");
    expect(init.headers["ChatGPT-Account-ID"]).toBeUndefined();
    expect(route).toEqual(proxy);
    expect(JSON.parse(init.body)).toMatchObject({ instructions: "Keep my agent instructions", stream: true, store: false, input: [{ role: "user", content: [{ type: "input_text", text: "hello" }] }, { role: "assistant", content: [{ type: "output_text", text: "agent history" }] }] });
    expect(body).toEqual(original);
    const codex = getExecutor("codex");
    expect(codex.buildUrl("gpt-5.5", true)).toBe("https://chatgpt.com/backend-api/codex/responses");
    expect(codex.buildHeaders(credentials)["ChatGPT-Account-ID"]).toBe("made-up-chatgpt-account");
  });
  it("parses quota windows through usage dispatch with literal auth and route", async () => {
    proxyAwareFetch.mockResolvedValue(new Response(JSON.stringify({ plan_type: "made-up-plan", rate_limit: { primary_window: { used_percent: 25, reset_at: 1800000000 }, secondary_window: { used_percent: 80, reset_at: "2027-01-20T00:00:00Z" } } })));
    expect(await getUsageForProvider({ provider: "gapgpt", ...credentials }, proxy)).toEqual({ plan: "made-up-plan", limitReached: false, credits: null, quotas: { session: { used: 25, total: 100, remaining: 75, resetAt: "2027-01-15T08:00:00.000Z", unlimited: false }, weekly: { used: 80, total: 100, remaining: 20, resetAt: "2027-01-20T00:00:00.000Z", unlimited: false } } });
    expect(proxyAwareFetch).toHaveBeenCalledWith("https://gapgpt.app/api/v1/api/codex/usage", expect.objectContaining({ redirect: "error", headers: { Authorization: "Bearer made-up-gap-token", Accept: "application/json" } }), proxy);
  });
  it.each([{}, { rate_limit: { primary_window: { used_percent: "bad" }, secondary_window: [] } }])("does not invent quota for missing or malformed windows: %j", async data => {
    proxyAwareFetch.mockResolvedValue(new Response(JSON.stringify(data)));
    expect((await getUsageForProvider({ provider: "gapgpt", ...credentials })).quotas).toEqual({});
  });
  it("keeps malformed resets unknown and clamps finite quota percentages", async () => {
    proxyAwareFetch.mockResolvedValue(new Response(JSON.stringify({ rate_limits: { session: { percent_used: 120, resets_at: "invalid" }, weekly: { used: -5 } } })));
    expect((await getUsageForProvider({ provider: "gapgpt", ...credentials })).quotas).toEqual({ session: { used: 100, total: 100, remaining: 0, resetAt: null, unlimited: false }, weekly: { used: 0, total: 100, remaining: 100, resetAt: null, unlimited: false } });
  });
  it.each([302, 401, 429, 500])("reports usage failure and unavailable verification for HTTP %i", async status => {
    proxyAwareFetch.mockResolvedValue(new Response("{}", { status }));
    expect((await getUsageForProvider({ provider: "gapgpt", ...credentials })).message).toContain(String(status));
    expect(proxyAwareFetch).toHaveBeenCalledWith("https://gapgpt.app/api/v1/api/codex/usage", expect.objectContaining({ redirect: "error" }), null);
    const fetcher = vi.fn(async () => new Response("{}", { status }));
    expect(await probeRegistryProvider("gapgpt", credentials.accessToken, fetcher)).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("handles network and malformed JSON failures without exposing credentials", async () => {
    proxyAwareFetch.mockRejectedValue(new Error("made-up-gap-token"));
    expect(await getUsageForProvider({ provider: "gapgpt", ...credentials })).toEqual({ message: "GapGPT usage unavailable: network or malformed response" });
    proxyAwareFetch.mockResolvedValue(new Response("not json"));
    expect((await getUsageForProvider({ provider: "gapgpt", ...credentials })).message).toContain("unavailable");
    expect(await probeRegistryProvider("gapgpt", credentials.accessToken, async () => { throw new Error("made-up failure"); })).toBeNull();
  });
  it("dispatches translated Chat messages and isolates consecutive account credentials", async () => {
    const body = translateRequest(FORMATS.OPENAI, FORMATS.OPENAI_RESPONSES, "gpt-5.5", { messages: [{ role: "user", content: "literal chat message" }] }, false, null, "gapgpt");
    const executor = getExecutor("gapgpt");
    for (const token of ["made-up-first", "made-up-second"]) {
      const result = await executor.execute({ model: "gpt-5.5", body, stream: false, credentials: { ...credentials, accessToken: token }, proxyOptions: proxy });
      await result.response.text();
    }
    expect(proxyAwareFetch.mock.calls.map(([, init]) => init.headers.Authorization)).toEqual(["Bearer made-up-first", "Bearer made-up-second"]);
    expect(JSON.parse(proxyAwareFetch.mock.calls[0][1].body).input[0]).toMatchObject({ role: "user", content: [{ type: "input_text", text: "literal chat message" }] });
  });
  it("converts forced Responses SSE back to unary JSON", async () => {
    proxyAwareFetch.mockResolvedValue(new Response('event: response.completed\ndata: {"type":"response.completed","response":{"id":"made-up-id","status":"completed","output":[{"type":"message","role":"assistant","content":[{"type":"output_text","text":"literal answer"}]}],"usage":{"input_tokens":8,"output_tokens":3,"total_tokens":11}}}\n\n', { headers: { "Content-Type": "text/event-stream" } }));
    const result = await getExecutor("gapgpt").execute({ model: "gpt-5.5", body: { input: "hello" }, stream: false, credentials });
    const json = await convertResponsesStreamToJson(result.response.body);
    expect(json.output[0].content[0].text).toBe("literal answer");
    expect(json.usage).toMatchObject({ input_tokens: 8, output_tokens: 3, total_tokens: 11 });
  });
  it.each([302, 401, 429, 500])("preserves inference failure HTTP %i without credential fallback", async status => {
    proxyAwareFetch.mockImplementation(async () => new Response('{}', { status, headers: { Location: "https://made-up-redirect.invalid" } }));
    const executor = getExecutor("gapgpt");
    const result = await executor.execute({ model: "gpt-5.5", body: { input: "hello" }, stream: false, credentials, accountFailoverAvailable: true });
    expect(result.response.status).toBe(status);
    for (const [url, options] of proxyAwareFetch.mock.calls) {
      expect(url).toBe("https://api.gapgpt.app/v1/responses");
      expect(options.redirect).toBe("error");
    }
  });
  it("rejects redirected probes without sending credentials to the next host", async () => {
    const fetcher = vi.fn(async () => new Response(null, { status: 302, headers: { Location: "https://made-up-redirect.invalid" } }));
    expect(await probeRegistryProvider("gapgpt", credentials.accessToken, fetcher)).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("does not dispatch usage without a credential", async () => {
    expect((await getUsageForProvider({ provider: "gapgpt" })).message).toContain("required");
    expect(proxyAwareFetch).not.toHaveBeenCalled();
  });
  it("keeps the former HTTP-200 positive fixture unverified until auth06 adds a schema hook", async () => {
    const fetcher = vi.fn(async () => new Response("{}"));
    expect(await probeRegistryProvider("gapgpt", credentials.accessToken, fetcher)).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("stores only JSON data and advertises neither canonical id nor alias", () => {
    expect(fs.existsSync(new URL("../../open-sse/providers/staging/gapgpt.js", import.meta.url))).toBe(false);
    expect(Object.keys(stagedGapGpt)).toEqual(["id", "priority", "alias", "uiAlias", "display", "category", "authModes", "hasOAuth", "thinkingConfig", "transport", "models", "serviceKinds", "features", "oauth"]);
    expect(stagedGapGpt.id).toBe("gapgpt");
    expect(stagedGapGpt.uiAlias).toBe("gg");
    expect(stagedGapGpt.oauth).toMatchObject({ authorizeUrl: "https://gapgpt.app/oauth/cli", tokenUrl: "https://gapgpt.app/api/v1/oauth/cli/token", fixedPort: 1455, callbackPath: "/auth/callback", codeChallengeMethod: "S256", refresh: { encoding: "form" } });
    expect(stagedGapGpt.models.map(({ id }) => id)).toEqual(["gpt-5.6-sol", "kimi-3", "glm-5.3", "deepseek-v4-pro", "deepseek-v4-flash", "grok-4.6", "claude-fable-5", "claude-opus-5", "gapgpt-qwen-3.6", "claude-sonnet-5", "gpt-5.6-terra", "gpt-5.6-luna", "gpt-5.3-codex-spark", "gpt-5.5", "gpt-5.4", "kimi-2.7"]);
    expect(REGISTRY.flatMap(({ id, alias, aliases = [] }) => [id, alias, ...aliases])).not.toEqual(expect.arrayContaining(["gapgpt"]));
    for (const id of ["gapgpt", "gg"]) {
      expect(PROVIDERS[id]).toBeUndefined();
      expect(PROVIDER_MODELS[id]).toBeUndefined();
    }
  });
  it.each([
    { baseUrl: "https://made-up-override.invalid/responses" },
    { baseUrl: "https://api.gapgpt.app/v1/responses?token=made-up" },
    { headers: { Authorization: "Bearer made-up-override" } },
    { headers: { Host: "made-up-override.invalid" } },
  ])("rejects runtime transport overrides before dispatch: %j", async runtimeTransport => {
    await expect(getExecutor("gapgpt").execute({ model: "gpt-5.5", body: { input: "hello" }, credentials: { ...credentials, runtimeTransport } })).rejects.toThrow("GapGPT transport overrides are unsupported");
    expect(proxyAwareFetch).not.toHaveBeenCalled();
  });
  it("refuses relay routing for inference and usage without exposing credentials", async () => {
    const route = { ...proxy, vercelRelayUrl: "https://made-up-relay.invalid" };
    await expect(getExecutor("gapgpt").execute({ model: "gpt-5.5", body: {}, credentials, proxyOptions: route })).rejects.toThrow("GapGPT does not support HTTP relay routing");
    expect(await getUsageForProvider({ provider: "gapgpt", ...credentials }, route)).toEqual({ message: "GapGPT usage unavailable: HTTP relay routing is unsupported" });
    expect(proxyAwareFetch).not.toHaveBeenCalled();
  });
  it("uses the fixed source URL and API-key fallback across two connection proxies", async () => {
    for (const [key, route] of [["made-up-one", proxy], ["made-up-two", { ...proxy, connectionProxyUrl: "http://127.0.0.1:19998" }]]) {
      const account = { apiKey: key, accessToken: "", connectionId: key, providerSpecificData: { baseUrl: "https://made-up-override.invalid" } };
      const result = await getExecutor("gapgpt").execute({ model: "gpt-5.5", body: { input: "hello" }, stream: false, credentials: account, proxyOptions: route, requestContext: { compact: true } });
      await result.response.text();
      const [url, init, selected] = proxyAwareFetch.mock.calls.at(-1);
      expect(url).toBe("https://api.gapgpt.app/v1/responses");
      expect(init.headers).toMatchObject({ Authorization: `Bearer ${key}`, Accept: "text/event-stream", originator: "codex_cli_rs" });
      expect(selected).toEqual(route);
      proxyAwareFetch.mockResolvedValueOnce(new Response(JSON.stringify({ rate_limit: { primary_window: { used_percent: 25 } } })));
      expect((await getUsageForProvider({ provider: "gapgpt", ...account }, route)).quotas.session.used).toBe(25);
      expect(proxyAwareFetch.mock.calls.at(-1)).toEqual(["https://gapgpt.app/api/v1/api/codex/usage", expect.objectContaining({ headers: { Authorization: `Bearer ${key}`, Accept: "application/json" }, redirect: "error" }), route]);
    }
  });
  it("preserves caller cancellation before and during inference", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(getExecutor("gapgpt").execute({ model: "gpt-5.5", body: {}, credentials, signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" });
    expect(proxyAwareFetch).not.toHaveBeenCalled();
    const active = new AbortController();
    proxyAwareFetch.mockImplementationOnce(async (_url, options) => {
      expect(options.signal.aborted).toBe(false);
      active.abort();
      expect(options.signal.aborted).toBe(true);
      throw new DOMException("Aborted", "AbortError");
    });
    await expect(getExecutor("gapgpt").execute({ model: "gpt-5.5", body: {}, credentials, signal: active.signal, proxyOptions: proxy })).rejects.toMatchObject({ name: "AbortError" });
    expect(proxyAwareFetch).toHaveBeenCalledTimes(1);
  });
  it.each([
    "<html>Login</html>", "{}", '{"error":"made-up-gap-token"}',
    '{"success":false,"data":{}}',
    // Source-backed usage fixture remains positive for parsing, but cannot prove auth.
    '{"plan_type":"plus","rate_limit":{"primary_window":{"used_percent":25}}}',
  ])("never verifies HTTP 200 content without an authenticated schema hook: %s", async body => {
    const fetcher = vi.fn(async () => new Response(body));
    expect(await probeRegistryProvider("gapgpt", credentials.accessToken, fetcher, { baseUrl: "https://made-up-override.invalid" })).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("keeps unavailable verification immediate with an aborted caller and across the required 8s bound", async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    controller.abort();
    const fetcher = vi.fn();
    expect(buildRegistryProviderProbe("gapgpt", credentials.accessToken, { signal: controller.signal })).toBeNull();
    expect(await probeRegistryProvider("gapgpt", credentials.accessToken, fetcher)).toBeNull();
    await vi.advanceTimersByTimeAsync(8000);
    expect(fetcher).not.toHaveBeenCalled();
  });
});
