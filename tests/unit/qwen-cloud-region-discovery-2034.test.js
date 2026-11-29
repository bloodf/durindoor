import { beforeEach, describe, expect, it, vi } from "vitest";

// Qwen Cloud (qwc) regional request and model discovery (#2034).
//
// A qwc API key belongs to one of two DashScope regions. The connection's
// selected region picks the origin that receives the key, and inference,
// validation and discovery all have to agree on it. The origins are fixed, so
// a stored region value can never point a key at another host.
//
// Every case below runs the real route, the real resolver and the real
// executor with the network mocked. No live provider call is made, so the
// regional correctness of a real account is not proven here.

const routedFetch = vi.hoisted(() => vi.fn());
const resolveConnectionProxyConfig = vi.hoisted(() => vi.fn());
const cloudflareDiscover = vi.hoisted(() => vi.fn());

vi.mock("@/lib/localDb", () => ({
  getProviderConnectionById: vi.fn(),
}));

vi.mock("@/lib/network/connectionProxy", () => ({
  resolveConnectionProxyConfig,
}));

vi.mock("open-sse/utils/proxyFetch.js", () => ({
  proxyAwareFetch: routedFetch,
}));

vi.mock("@/lib/oauth/constants/oauth", () => ({
  GEMINI_CONFIG: {},
}));

vi.mock("@/sse/services/tokenRefresh", () => ({
  refreshGoogleToken: vi.fn(),
  updateProviderCredentials: vi.fn(),
}));

vi.mock("open-sse/services/kiroModels.js", () => ({ resolveKiroModels: vi.fn() }));
vi.mock("open-sse/services/copilotModels.js", () => ({ resolveCopilotModels: vi.fn() }));
vi.mock("open-sse/services/kimchiModels.js", () => ({ resolveKimchiModels: vi.fn() }));
vi.mock("open-sse/services/qoderModels.js", () => ({ resolveQoderModels: vi.fn() }));

// Another provider's resolver, kept as the control for the shared custom
// resolver path.
vi.mock("open-sse/services/catalogs/cloudflareModels.js", () => ({
  discoverCloudflareModels: cloudflareDiscover,
}));

import { getProviderConnectionById } from "@/lib/localDb";
import { GET } from "../../src/app/api/providers/[id]/models/route.js";
import { fetchConnectionModels } from "../../src/app/api/providers/[id]/models/fetchConnectionModels.js";
import { probeRegistryProvider } from "../../src/lib/providerProbe.js";
import { DefaultExecutor } from "../../open-sse/executors/default.js";
import { PROVIDERS } from "open-sse/config/providers.js";
import { AI_PROVIDERS } from "@/shared/constants/providers";
import {
  QWEN_CLOUD_DEFAULT_REGION,
  QWEN_CLOUD_REGION_ROOTS,
  isDashscopeChatModelId,
} from "../../open-sse/config/qwenCloud.js";
import {
  ALIBABA_DASHSCOPE_CN_ORIGIN,
  ALIBABA_DASHSCOPE_INTL_ORIGIN,
} from "../../open-sse/services/alibabaVideo/job.js";

const GLOBAL_MODELS_URL = "https://dashscope-intl.aliyuncs.com/compatible-mode/v1/models";
const BEIJING_MODELS_URL = "https://dashscope.aliyuncs.com/compatible-mode/v1/models";
const GLOBAL_CHAT_URL = "https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions";
const BEIJING_CHAT_URL = "https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions";

const PROXY_OPTIONS = { disableEnvProxy: true, strictProxy: false };

function jsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: "",
    json: async () => body,
    text: async () => (typeof body === "string" ? body : JSON.stringify(body)),
  };
}

/** A response that answers with an HTML page instead of a catalog. */
function htmlResponse() {
  return {
    ok: true,
    status: 200,
    statusText: "",
    json: async () => {
      throw new SyntaxError("Unexpected token '<'");
    },
    text: async () => "<html><body>login</body></html>",
  };
}

/** A response whose body never arrives until the request is aborted. */
function stalledBodyResponse(signal) {
  return {
    ok: true,
    status: 200,
    json: () =>
      new Promise((_resolve, reject) => {
        const onAbort = () => reject(Object.assign(new Error("The operation was aborted"), { name: "AbortError" }));
        if (signal?.aborted) onAbort();
        else signal?.addEventListener("abort", onAbort, { once: true });
      }),
    text: async () => "",
  };
}

function qwenCloudConnection(overrides = {}) {
  return {
    id: "qwc-1",
    provider: "qwen-cloud",
    apiKey: "qwc-global-key",
    providerSpecificData: {},
    ...overrides,
  };
}

function getRequest(connectionId, signal) {
  return new Request(`http://localhost/api/providers/${connectionId}/models`, { method: "GET", signal });
}

function getParams(connectionId) {
  return Promise.resolve({ id: connectionId });
}

beforeEach(() => {
  vi.clearAllMocks();
  resolveConnectionProxyConfig.mockResolvedValue(PROXY_OPTIONS);
  cloudflareDiscover.mockResolvedValue({ models: [{ id: "cf-live" }] });
});

describe("Qwen Cloud region surface", () => {
  it("declares both regions and keeps the international default origin", () => {
    const entry = AI_PROVIDERS["qwen-cloud"];
    expect(entry.regions.map((region) => region.id)).toEqual(["global-sg", "china-beijing"]);
    expect(entry.defaultRegion).toBe("global-sg");
    expect(QWEN_CLOUD_DEFAULT_REGION).toBe("global-sg");
    // The default transport origin is unchanged, so a connection saved before
    // the region selector existed keeps working.
    expect(PROVIDERS["qwen-cloud"].baseUrl).toBe(GLOBAL_CHAT_URL);
    expect(PROVIDERS["qwen-cloud"].validateUrl).toBe(GLOBAL_MODELS_URL);
  });

  it("uses the same two DashScope origins as the native region pair", () => {
    expect(QWEN_CLOUD_REGION_ROOTS["global-sg"]).toBe(`${ALIBABA_DASHSCOPE_INTL_ORIGIN}/compatible-mode/v1`);
    expect(QWEN_CLOUD_REGION_ROOTS["china-beijing"]).toBe(`${ALIBABA_DASHSCOPE_CN_ORIGIN}/compatible-mode/v1`);
  });

  it("keeps the provider identities apart", () => {
    // qwc is the API-key provider. It is not the token plan entry and not the
    // native DashScope media provider.
    expect(AI_PROVIDERS["qwen-cloud"]).toBeDefined();
    expect(AI_PROVIDERS["qwen-cloud-token-plan"]).toBeDefined();
    expect(AI_PROVIDERS["qwen-cloud-token-plan"].regions).toBeUndefined();
    expect(PROVIDERS["qwen-cloud-token-plan"].baseUrl).toContain("token-plan.");
  });
});

describe("Qwen Cloud model discovery", () => {
  it("reads the global region's catalog with that connection's key", async () => {
    getProviderConnectionById.mockResolvedValue(
      qwenCloudConnection({ providerSpecificData: { region: "global-sg" } })
    );
    routedFetch.mockResolvedValue(jsonResponse({ data: [{ id: "qwen3.8-max" }, { id: "glm-5.2" }] }));

    const res = await GET(getRequest("qwc-1"), { params: getParams("qwc-1") });
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.models.map((model) => model.id)).toEqual(["qwen3.8-max", "glm-5.2"]);
    expect(routedFetch).toHaveBeenCalledTimes(1);
    const [url, init, proxyOptions] = routedFetch.mock.calls[0];
    expect(url).toBe(GLOBAL_MODELS_URL);
    expect(init.method).toBe("GET");
    expect(init.headers.Authorization).toBe("Bearer qwc-global-key");
    expect(init.redirect).toBe("manual");
    expect(proxyOptions).toBe(PROXY_OPTIONS);
  });

  it("reads the beijing region's catalog for a beijing account", async () => {
    getProviderConnectionById.mockResolvedValue(
      qwenCloudConnection({
        id: "qwc-2",
        apiKey: "qwc-beijing-key",
        providerSpecificData: { region: "china-beijing" },
      })
    );
    routedFetch.mockResolvedValue(jsonResponse({ data: [{ id: "qwen3.8-max" }] }));

    const res = await GET(getRequest("qwc-2"), { params: getParams("qwc-2") });

    expect(res.status).toBe(200);
    expect(routedFetch.mock.calls[0][0]).toBe(BEIJING_MODELS_URL);
    expect(routedFetch.mock.calls[0][1].headers.Authorization).toBe("Bearer qwc-beijing-key");
  });

  it("keeps a connection without a region on the default origin", async () => {
    getProviderConnectionById.mockResolvedValue(qwenCloudConnection());
    routedFetch.mockResolvedValue(jsonResponse({ data: [{ id: "qwen3.8-max" }] }));

    const res = await GET(getRequest("qwc-1"), { params: getParams("qwc-1") });

    expect(res.status).toBe(200);
    expect(routedFetch.mock.calls[0][0]).toBe(GLOBAL_MODELS_URL);
  });

  it("never turns a region value into an arbitrary origin", async () => {
    getProviderConnectionById.mockResolvedValue(
      qwenCloudConnection({
        providerSpecificData: { region: "https://evil.example.com/compatible-mode/v1" },
      })
    );
    routedFetch.mockResolvedValue(jsonResponse({ data: [] }));

    const res = await GET(getRequest("qwc-1"), { params: getParams("qwc-1") });

    expect(res.status).toBe(200);
    expect(routedFetch.mock.calls[0][0]).toBe(GLOBAL_MODELS_URL);
    expect(routedFetch.mock.calls[0][0]).not.toContain("evil.example.com");
  });

  it("keeps each account's key on its own origin", async () => {
    const globalAccount = qwenCloudConnection({ id: "qwc-global", apiKey: "key-global" });
    const beijingAccount = qwenCloudConnection({
      id: "qwc-beijing",
      apiKey: "key-beijing",
      providerSpecificData: { region: "china-beijing" },
    });

    getProviderConnectionById.mockImplementation(async (id) =>
      id === "qwc-global" ? globalAccount : beijingAccount
    );
    routedFetch.mockResolvedValue(jsonResponse({ data: [] }));

    await GET(getRequest("qwc-global"), { params: getParams("qwc-global") });
    await GET(getRequest("qwc-beijing"), { params: getParams("qwc-beijing") });

    const [globalCall, beijingCall] = routedFetch.mock.calls;
    expect(globalCall[0]).toBe(GLOBAL_MODELS_URL);
    expect(globalCall[1].headers.Authorization).toBe("Bearer key-global");
    expect(beijingCall[0]).toBe(BEIJING_MODELS_URL);
    expect(beijingCall[1].headers.Authorization).toBe("Bearer key-beijing");
  });

  it("drops the non-chat models the region publishes next to the chat ones", async () => {
    getProviderConnectionById.mockResolvedValue(qwenCloudConnection());
    routedFetch.mockResolvedValue(
      jsonResponse({
        data: [
          { id: "qwen3.8-max" },
          { id: "qwen3.7-plus" },
          { id: "glm-5.2" },
          { id: "kimi-k2.7-code" },
          { id: "qwen3-omni-flash" },
          { id: "qwen-vl-max" },
          { id: "qwen3-vl-plus" },
          { id: "wan2.7-t2v" },
          { id: "qwen-image-plus" },
          { id: "qwen3-asr-flash" },
          { id: "qwen3-embedding" },
          { id: "auto" },
        ],
      })
    );

    const res = await GET(getRequest("qwc-1"), { params: getParams("qwc-1") });
    const data = await res.json();

    expect(data.models.map((model) => model.id)).toEqual([
      "qwen3.8-max",
      "qwen3.7-plus",
      "glm-5.2",
      "kimi-k2.7-code",
      "qwen3-omni-flash",
      "qwen-vl-max",
      "qwen3-vl-plus",
    ]);
  });

  it("retains raw metadata on compatible and uncertain chat rows", async () => {
    const rows = [
      { id: "qwen-vl-max", capabilities: { vision: true }, pricing: { input: 0.12 } },
      { id: "qwen3-vl-plus", custom: "provider-value" },
      { id: "qwen3-omni-flash" },
      { id: "qwen-audio-turbo" },
      { id: "future-captioner-chat" },
    ];
    getProviderConnectionById.mockResolvedValue(qwenCloudConnection());
    routedFetch.mockResolvedValue(jsonResponse({ data: rows }));
    const result = await fetchConnectionModels(qwenCloudConnection());
    expect(result.models).toEqual(rows);
    expect(result.source).toBe("provider_api");
  });

  it("does not treat a chat model outside the known vendor prefixes as media", () => {
    expect(isDashscopeChatModelId("abab6.5-chat")).toBe(true);
    expect(isDashscopeChatModelId("qwen3.8-max")).toBe(true);
    expect(isDashscopeChatModelId("qwen3-omni-flash")).toBe(true);
    expect(isDashscopeChatModelId("wan2.7-t2v")).toBe(false);
    expect(isDashscopeChatModelId("qwen-audio-turbo")).toBe(true);
    expect(isDashscopeChatModelId("auto")).toBe(false);
  });

  it("reports an HTML catalog as an upstream failure, not as an empty list", async () => {
    getProviderConnectionById.mockResolvedValue(qwenCloudConnection());
    routedFetch.mockResolvedValue(htmlResponse());

    const res = await GET(getRequest("qwc-1"), { params: getParams("qwc-1") });
    const data = await res.json();

    expect(res.status).toBe(502);
    expect(data.error).toContain("Invalid model catalog response");
    expect(data.models).toBeUndefined();
  });

  it.each([{ code: "InvalidApiKey" }, {}, { data: {} }, { data: [null] }, { data: [{ id: 123 }] }])("rejects an unrecognized discovery catalog %j", async (body) => {
    getProviderConnectionById.mockResolvedValue(qwenCloudConnection());
    routedFetch.mockResolvedValue(jsonResponse(body));
    const res = await GET(getRequest("qwc-1"), { params: getParams("qwc-1") });
    expect(res.status).toBe(502);
    expect(await res.json()).toMatchObject({ error: "Invalid model catalog response from qwen-cloud" });
  });

  it("reports the upstream status of a rejected key", async () => {
    getProviderConnectionById.mockResolvedValue(qwenCloudConnection());
    routedFetch.mockResolvedValue(jsonResponse({ message: "InvalidApiKey" }, 401));

    const res = await GET(getRequest("qwc-1"), { params: getParams("qwc-1") });
    const data = await res.json();

    expect(res.status).toBe(401);
    expect(data.error).toContain("InvalidApiKey");
  });

  it("refuses a redirect instead of following it", async () => {
    getProviderConnectionById.mockResolvedValue(qwenCloudConnection());
    routedFetch.mockResolvedValue(jsonResponse("", 302));

    const res = await GET(getRequest("qwc-1"), { params: getParams("qwc-1") });

    expect(res.status).toBe(302);
    expect(routedFetch).toHaveBeenCalledTimes(1);
    expect(routedFetch.mock.calls[0][1].redirect).toBe("manual");
  });

  it("stops a stalled body when the request is aborted", async () => {
    const controller = new AbortController();
    getProviderConnectionById.mockResolvedValue(qwenCloudConnection());
    routedFetch.mockImplementation(async (_url, init) => stalledBodyResponse(init.signal));

    const pending = GET(getRequest("qwc-1", controller.signal), { params: getParams("qwc-1") });
    controller.abort();
    const res = await pending;
    const data = await res.json();

    expect(res.status).toBe(499);
    expect(data.error).toBe("Model discovery aborted");
    // Discovery never answers with a catalog it could not read.
    expect(data.models).toBeUndefined();
  });

  it("does not run inference to answer a discovery request", async () => {
    getProviderConnectionById.mockResolvedValue(qwenCloudConnection());
    routedFetch.mockResolvedValue(jsonResponse({ data: [{ id: "qwen3.8-max" }] }));

    await GET(getRequest("qwc-1"), { params: getParams("qwc-1") });

    expect(routedFetch).toHaveBeenCalledTimes(1);
    expect(routedFetch.mock.calls[0][0]).not.toContain("chat/completions");
    expect(routedFetch.mock.calls[0][1].method).toBe("GET");
  });

  it("leaves another provider's resolver untouched", async () => {
    getProviderConnectionById.mockResolvedValue({
      id: "cf-1",
      provider: "cloudflare-ai",
      apiKey: "cf-key",
      providerSpecificData: {},
    });
    routedFetch.mockResolvedValue(jsonResponse({ data: [] }));

    const result = await fetchConnectionModels({
      id: "cf-1",
      provider: "cloudflare-ai",
      apiKey: "cf-key",
      providerSpecificData: {},
    });

    expect(result.models.map((model) => model.id)).toEqual(["cf-live"]);
    expect(cloudflareDiscover).toHaveBeenCalledTimes(1);
    expect(cloudflareDiscover.mock.calls[0][0].provider).toBe("cloudflare-ai");
    expect(cloudflareDiscover.mock.calls[0][1].staticModels).toBeDefined();
  });
});

describe("Qwen Cloud validation probe", () => {
  it("asks the selected region's model list, without inferring", async () => {
    const fetcher = vi.fn(async () => jsonResponse({ data: [{ id: "qwen-plus" }] }));

    const result = await probeRegistryProvider(
      "qwen-cloud",
      "qwc-key",
      fetcher,
      { region: "china-beijing" }
    );

    expect(result.valid).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(1);
    const [url, init] = fetcher.mock.calls[0];
    expect(url).toBe(BEIJING_MODELS_URL);
    expect(init.headers.Authorization).toBe("Bearer qwc-key");
    expect(init.redirect).toBe("manual");
    expect(url).not.toContain("chat/completions");
  });

  it.each([{ code: "InvalidApiKey" }, { error: { message: "bad key" } }, {}, { data: {} }, { data: [null] }, { data: [{ id: 123 }] }])("does not verify an invalid catalog %j", async (body) => {
    const result = await probeRegistryProvider("qwen-cloud", "qwc-key", vi.fn(async () => jsonResponse(body)));
    expect(result).toMatchObject({ valid: false, unavailable: true, status: 502 });
  });

  it("does not verify an HTML 200", async () => {
    const result = await probeRegistryProvider("qwen-cloud", "qwc-key", vi.fn(async () => htmlResponse()));
    expect(result).toMatchObject({ valid: false, unavailable: true, status: 502 });
  });

  it("bounds even an uncooperative stalled body by the existing eight-second signal", async () => {
    const controller = new AbortController();
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(controller.signal);
    try {
      const fetcher = vi.fn(async () => {
        queueMicrotask(() => controller.abort());
        return { ok: true, status: 200, json: () => new Promise(() => {}) };
      });
      const result = await probeRegistryProvider("qwen-cloud", "qwc-key", fetcher);
      expect(timeout).toHaveBeenCalledWith(8000);
      expect(result).toMatchObject({ valid: false, unavailable: true, status: 502 });
    } finally {
      timeout.mockRestore();
    }
  });

  it.each([{ data: [] }, { models: [] }])("accepts a recognized empty catalog %j", async (body) => {
    const result = await probeRegistryProvider("qwen-cloud", "qwc-key", vi.fn(async () => jsonResponse(body)));
    expect(result).toEqual({ valid: true, status: 200 });
  });

  it.each([401, 403])("rejects a key the selected region refuses with %i", async (status) => {
    const fetcher = vi.fn(async () => ({ ok: false, status }));

    const result = await probeRegistryProvider("qwen-cloud", "bad-key", fetcher, { region: "global-sg" });

    expect(result.valid).toBe(false);
    expect(result.status).toBe(status);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0][0]).toBe(GLOBAL_MODELS_URL);
  });

  it("keeps an unknown region on the default origin", async () => {
    const fetcher = vi.fn(async () => jsonResponse({ data: [{ id: "qwen-plus" }] }));

    await probeRegistryProvider("qwen-cloud", "qwc-key", fetcher, { region: "not-a-region" });

    expect(fetcher.mock.calls[0][0]).toBe(GLOBAL_MODELS_URL);
  });
});

describe("Qwen Cloud inference", () => {
  it("sends the request to the origin of the selected region", () => {
    const executor = new DefaultExecutor("qwen-cloud");

    expect(executor.buildUrl("qwen3.8-max", false, 0, { providerSpecificData: { region: "global-sg" } })).toBe(GLOBAL_CHAT_URL);
    expect(executor.buildUrl("qwen3.8-max", false, 0, { providerSpecificData: { region: "china-beijing" } })).toBe(BEIJING_CHAT_URL);
  });

  it("keeps a connection without a region on the default origin", () => {
    const executor = new DefaultExecutor("qwen-cloud");

    expect(executor.buildUrl("qwen3.8-max", false, 0, { providerSpecificData: {} })).toBe(GLOBAL_CHAT_URL);
  });

  it("does not let a stored value replace the regional origin", () => {
    const executor = new DefaultExecutor("qwen-cloud");

    const url = executor.buildUrl("qwen3.8-max", false, 0, {
      providerSpecificData: { region: "china-beijing", baseUrl: "https://evil.example.com/v1/chat/completions" },
    });

    expect(url).toBe(BEIJING_CHAT_URL);
  });
});
