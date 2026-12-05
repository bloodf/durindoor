import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fetchMock = vi.fn(async () => ({ status: 200, headers: { get: () => "" } }));
vi.mock("../../open-sse/utils/proxyFetch.js", () => ({
  proxyAwareFetch: (...args) => fetchMock(...args),
}));

// The provider is staged, so getExecutor does not serve it. Inject it for the route tests only.
const routeExecutors = vi.hoisted(() => ({}));
vi.mock("../../open-sse/executors/index.js", () => ({
  getExecutor: (provider) => routeExecutors[provider],
}));

const {
  CliproxyapiExecutor,
  clearCliproxyapiUrlCache,
  isCliproxyapiDeepModeEnabled,
} = await import("../../open-sse/executors/cliproxyapi.js");
const { resolveExecutorWithProxy } = await import("../../open-sse/handlers/chatCore/executorProxy.js");
const { clearUpstreamProxyConfigCache } = await import("../../open-sse/handlers/chatCore/comboContextCache.js");
const { dispatchProviderRequest } = await import("../../open-sse/handlers/chatCore/providerDispatch.js");

const runtime = {
  getSettings: vi.fn(async () => ({ cliproxyapi_url: "http://cliproxy.local:8317" })),
};

const originalEnv = {
  BASE_URL: process.env.BASE_URL,
  OMNIROUTE_PROVIDER_MANIFEST_URL: process.env.OMNIROUTE_PROVIDER_MANIFEST_URL,
};

beforeEach(() => {
  fetchMock.mockClear();
  runtime.getSettings.mockClear();
  clearCliproxyapiUrlCache();
  clearUpstreamProxyConfigCache();
  routeExecutors.cliproxyapi = new CliproxyapiExecutor();
  routeExecutors.openai = { execute: vi.fn() };
});

afterEach(() => {
  vi.unstubAllEnvs();
  for (const [key, value] of Object.entries(originalEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

describe("CliproxyapiExecutor", () => {
  it("detects per-connection deep mode", () => {
    expect(isCliproxyapiDeepModeEnabled({ cliproxyapiMode: "claude-native" })).toBe(true);
    expect(isCliproxyapiDeepModeEnabled({ cliproxyapiMode: "native" })).toBe(false);
  });

  it("dispatches through configured CLIProxyAPI URL with manifest header", async () => {
    process.env.OMNIROUTE_PROVIDER_MANIFEST_URL = "https://durindoor.example/api/v1/provider-plugin-manifest";
    const executor = new CliproxyapiExecutor();

    await executor.execute({
      runtime,
      model: "gpt-4.1",
      body: { messages: [] },
      stream: true,
      credentials: { apiKey: "sk-test" },
    });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("http://cliproxy.local:8317/v1/chat/completions");
    expect(init.headers.Authorization).toBe("Bearer sk-test");
    expect(init.headers["X-OmniRoute-Provider-Manifest-Url"])
      .toBe("https://durindoor.example/api/v1/provider-plugin-manifest");
    expect(JSON.parse(init.body).model).toBe("gpt-4.1");
  });

  it("does not route local sidecar dispatch through provider proxy options", async () => {
    const executor = new CliproxyapiExecutor();

    await executor.execute({
      runtime,
      model: "gpt-4.1",
      body: { messages: [] },
      stream: false,
      credentials: { apiKey: "sk-test" },
      proxyOptions: { type: "vercel-relay", proxyUrl: "https://relay.example" },
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]).toHaveLength(2);
  });

  it("ignores untrusted inbound Origin when building the manifest header", async () => {
    process.env.BASE_URL = "https://durindoor.example";
    const executor = new CliproxyapiExecutor();

    await executor.execute({
      runtime,
      model: "gpt-4.1",
      body: { messages: [] },
      stream: true,
      credentials: {
        apiKey: "sk-test",
        rawHeaders: { origin: "https://attacker.example" },
      },
    });

    const [, init] = fetchMock.mock.calls[0];
    expect(init.headers["X-OmniRoute-Provider-Manifest-Url"])
      .toBe("https://durindoor.example/api/v1/provider-plugin-manifest");
  });

  const request = () => ({ model: "gpt-4.1", body: { messages: [] }, stream: false, credentials: { apiKey: "sk-test" } });
  const configuredUrl = "http://cliproxy.local:8317/v1/chat/completions";

  it("normalizes the runtime URL, caches it and keeps the runtime off the wire", async () => {
    const settings = {
      marker: "runtime-only-marker",
      getSettings: vi.fn(async function () {
        return { cliproxyapi_url: this === settings ? "  http://cliproxy.local:8317// " : "" };
      }),
    };
    const executor = new CliproxyapiExecutor();

    const result = await executor.execute({ ...request(), runtime: settings });
    await executor.execute(request());

    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([configuredUrl, configuredUrl]);
    expect(executor.buildUrl()).toBe(configuredUrl);
    expect(settings.getSettings).toHaveBeenCalledTimes(1);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ messages: [], model: "gpt-4.1" });
    expect(result.transformedBody).toEqual({ messages: [], model: "gpt-4.1" });
    expect(JSON.stringify([fetchMock.mock.calls[0], result])).not.toMatch(/runtime|getSettings/);
  });

  it.each([
    ["no runtime", undefined],
    ["no getSettings", {}],
    ["a rejecting getSettings", { getSettings: async () => { throw new Error("db down"); } }],
    ["a blank setting", { getSettings: async () => ({ cliproxyapi_url: "  " }) }],
  ])("falls back to the environment address with %s", async (_label, settings) => {
    vi.stubEnv("CLIPROXYAPI_HOST", "sidecar.env");
    vi.stubEnv("CLIPROXYAPI_PORT", "9000");

    await new CliproxyapiExecutor().execute({ ...request(), runtime: settings });

    expect(fetchMock.mock.calls[0][0]).toBe("http://sidecar.env:9000/v1/chat/completions");
  });

  it.each([
    ["unchanged model", {}, "gpt-4.1"],
    ["mapped model", { "gpt-4.1": "mapped-model" }, "mapped-model"],
  ])("replaces any input runtime on the per-connection route (%s)", async (_label, mapping, model) => {
    const untrusted = { getSettings: vi.fn(async () => ({ cliproxyapi_url: "http://untrusted.invalid" })) };
    const executor = await resolveExecutorWithProxy(
      "cliproxyapi", null, { cliproxyapiMode: "claude-native", cliproxyapiModelMapping: mapping }, runtime,
    );

    await executor.execute({ ...request(), runtime: untrusted });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(configuredUrl);
    expect(JSON.parse(init.body)).toEqual({ messages: [], model });
    expect(untrusted.getSettings).not.toHaveBeenCalled();
  });

  it.each([
    ["passthrough", "cliproxyapi", 0],
    ["fallback after a retryable status", "fallback", 1],
    ["fallback after a thrown error", "fallback", 1],
  ])("forwards the runtime on the provider route: %s", async (label, mode, nativeSends) => {
    const host = {
      getSettings: vi.fn(async () => ({
        cliproxyapi_url: "http://cliproxy.local:8317",
        upstreamProxyConfig: { openai: { enabled: true, mode } },
      })),
    };
    if (label.endsWith("status")) routeExecutors.openai.execute.mockResolvedValue({ response: new Response("busy", { status: 503 }) });
    if (label.endsWith("error")) routeExecutors.openai.execute.mockRejectedValue(new Error("socket closed"));
    const executor = await resolveExecutorWithProxy("openai", null, null, host);

    await executor.execute(request());

    expect(routeExecutors.openai.execute).toHaveBeenCalledTimes(nativeSends);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(configuredUrl);
  });

  it("receives the host runtime from provider dispatch", async () => {
    const execute = vi.fn(async () => { throw new Error("stop after input capture"); });
    const body = { model: "gpt-4.1", messages: [{ role: "user", content: "hi" }] };

    await dispatchProviderRequest({
      runtime, executor: { execute }, provider: "openrouter-fixture", body, translatedBody: { ...body },
      finalFormat: "openai", targetFormat: "openai", cleanUpstreamModel: "gpt-4.1", credentials: {},
      pendingRequest: { setReleaseConcurrencySlots: (release) => release(), isProviderRequestFinished: () => false },
      bindRecordMinimaxUnknown: () => {}, requestAbortError: (reason) => reason,
    // Only the captured input matters: the error path after it needs a full request context.
    }).catch(() => {});

    const [input] = execute.mock.calls[0];
    expect(input.runtime).toBe(runtime);
    expect(input.body).toEqual(body);
    expect(input.credentials).toEqual({});
    expect(input.proxyOptions).toBeUndefined();
  });
});
