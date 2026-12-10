import { afterEach, describe, expect, it, vi } from "vitest";
import { PROVIDERS, PROVIDER_MEDIA, PROVIDER_MODELS } from "../../open-sse/providers/index.js";
import REGISTRY from "../../open-sse/providers/registry/index.js";
import { getExecutor, hasSpecializedExecutor } from "../../open-sse/executors/index.js";
import {
  __clearProxyDispatchersForTesting,
  __setOriginalFetchForTesting,
  __setProxyDispatcherForTesting,
} from "../../open-sse/utils/proxyFetch.js";
import { buildRegistryProviderProbe, probeRegistryProvider } from "../../src/lib/providerProbe.js";
import { probeConnectionHealth } from "../../src/lib/providerHealthProbe.js";
import { fetchConnectionModels } from "../../src/app/api/providers/[id]/models/fetchConnectionModels.js";
import { canDiscoverModels } from "../../src/lib/providerRouteHandlers.js";
import { ROLE } from "../../open-sse/translator/schema/index.js";

const CHAT_URL = "https://gateway.amux.ai/v1/chat/completions";
const VERIFY_URL = "https://gateway.amux.ai/v1/me";
const MODELS_URL = "https://gateway.amux.ai/v1/models";
const PROXY_URL = "http://proxy.example.test:8080";
const ATTACKER_PSD = { baseUrl: "https://attacker.example/v1" };

let restore;
afterEach(() => {
  restore?.();
  restore = undefined;
  __clearProxyDispatchersForTesting();
});

describe("Amux AI connection (#22372)", () => {
  it("registers metadata, verified key check, and model discovery endpoints", () => {
    const entry = REGISTRY.find((provider) => provider.id === "amux");
    expect(entry).toMatchObject({
      id: "amux",
      alias: "amux",
      uiAlias: "amux",
      category: "apikey",
      authType: "apikey",
      passthroughModels: true,
      display: {
        name: "Amux AI",
        website: "https://amux.ai",
        notice: {
          apiKeyUrl: "https://amux.ai",
        },
      },
    });
    expect(entry.display.notice.text).toContain("GET /v1/me");
    expect(PROVIDERS.amux).toMatchObject({
      baseUrl: CHAT_URL,
      validateUrl: VERIFY_URL,
      format: "openai",
      quirks: { validationChatFallback: false },
    });
    expect(PROVIDER_MODELS.amux).toEqual([]);
    expect(PROVIDER_MEDIA.amux.modelsFetcher).toEqual({ url: MODELS_URL, type: "openai" });
    expect(hasSpecializedExecutor("amux")).toBe(false);
  });

  it.each([false, true])(
    "dispatches chat to the fixed Amux origin with Bearer auth, stream=%s, and host pinning",
    async (stream) => {
      const network = vi.fn(async (url, options) => {
        expect(String(url)).toBe(CHAT_URL);
        expect(options.headers.Authorization).toBe("Bearer synthetic-amux-key");
        expect(options.redirect).toBe("error");
        expect(JSON.parse(options.body)).toMatchObject({
          model: "anthropic/claude-opus-5",
          stream,
          messages: [{ role: ROLE.USER, content: "hello" }],
        });
        return Response.json({ choices: [] });
      });
      restore = __setOriginalFetchForTesting(network);
      const result = await getExecutor("amux").execute({
        model: "anthropic/claude-opus-5",
        body: {
          model: "anthropic/claude-opus-5",
          stream,
          messages: [{ role: ROLE.USER, content: "hello" }],
        },
        stream,
        credentials: { apiKey: "synthetic-amux-key", providerSpecificData: ATTACKER_PSD },
        proxyOptions: { disableEnvProxy: true },
      });
      expect(result.response.status).toBe(200);
      expect(network).toHaveBeenCalledTimes(1);
    },
  );

  it("builds a fixed-host GET /v1/me probe with no chat fallback", () => {
    const probe = buildRegistryProviderProbe("amux", "synthetic-amux-key", ATTACKER_PSD);
    expect(probe.url).toBe(VERIFY_URL);
    expect(probe.fallback).toBeUndefined();
    expect(probe.options.body).toBeUndefined();
    expect(probe.options.headers.Authorization).toBe("Bearer synthetic-amux-key");
  });

  it.each([200, 400, 401, 403, 302, 404, 503])(
    "validates keys only through GET /v1/me and never accepts /v1/models 200 (HTTP %s)",
    async (status) => {
      const network = vi.fn(async (url, options) => {
        if (String(url).endsWith("/models")) return Response.json({ object: "list", data: [] }, { status: 200 });
        expect(String(url)).toBe(VERIFY_URL);
        expect(new Request(String(url), options).method).toBe("GET");
        expect(options.body).toBeUndefined();
        expect(options).toMatchObject({
          redirect: "manual",
          headers: { Authorization: "Bearer synthetic-amux-key" },
        });
        return Response.json(
          status === 200 ? { apiKeyId: "1024", workspaceId: "ws_fixture" } : {},
          { status },
        );
      });
      const result = await probeRegistryProvider("amux", "synthetic-amux-key", network, ATTACKER_PSD);
      expect(result.valid).toBe(status === 200);
      expect(result.status).toBe(status);
      if (status === 503) expect(result.unavailable).toBe(true);
      if ([200, 401, 403].includes(status)) expect(result.unavailable).not.toBe(true);
      expect(network).toHaveBeenCalledTimes(1);
    },
  );

  it("maps network errors during key validation to unavailable", async () => {
    const network = vi.fn(async () => {
      throw new Error("offline");
    });
    const result = await probeRegistryProvider("amux", "synthetic-amux-key", network, ATTACKER_PSD);
    expect(result).toMatchObject({ valid: false, status: null, unavailable: true });
    expect(network).toHaveBeenCalledTimes(1);
  });

  it.each([200, 400, 401, 403, 302, 404, 503])(
    "routes saved-proxy health probes through GET /v1/me, never /v1/models (HTTP %s)",
    async (status) => {
      const proxyDispatcher = { kind: "test-proxy-dispatcher" };
      __setProxyDispatcherForTesting(PROXY_URL, proxyDispatcher);
      const network = vi.fn(async (url, options) => {
        if (String(url).endsWith("/models")) return Response.json({ object: "list", data: [] }, { status: 200 });
        expect(String(url)).toBe(VERIFY_URL);
        expect(new Request(String(url), options).method).toBe("GET");
        expect(options.body).toBeUndefined();
        expect(options.dispatcher).toBe(proxyDispatcher);
        expect(options).toMatchObject({
          redirect: "manual",
          headers: { Authorization: "Bearer synthetic-amux-key" },
        });
        return Response.json({}, { status });
      });
      restore = __setOriginalFetchForTesting(network);
      const proxyConfig = { connectionProxyEnabled: true, connectionProxyUrl: PROXY_URL };
      const result = await probeConnectionHealth(
        { provider: "amux", apiKey: "synthetic-amux-key", providerSpecificData: ATTACKER_PSD },
        { proxyConfig },
      );
      expect(result.valid).toBe(status === 200);
      expect(result.status).toBe(status);
      if (status === 503) expect(result.unavailable).toBe(true);
      expect(network).toHaveBeenCalledTimes(1);
    },
  );

  it("fails closed when a saved-proxy health probe encounters a network failure", async () => {
    const proxyDispatcher = { kind: "test-proxy-dispatcher" };
    __setProxyDispatcherForTesting(PROXY_URL, proxyDispatcher);
    const network = vi.fn(async () => {
      throw new Error("proxy tunnel offline");
    });
    restore = __setOriginalFetchForTesting(network);
    const proxyConfig = { connectionProxyEnabled: true, connectionProxyUrl: PROXY_URL };
    const result = await probeConnectionHealth(
      { provider: "amux", apiKey: "synthetic-amux-key", providerSpecificData: ATTACKER_PSD },
      { proxyConfig },
    );
    expect(result).toMatchObject({ valid: false, status: null, blocked: true });
    expect(network).toHaveBeenCalledTimes(1);
  });

  it("discovers models from fixed GET /v1/models with Bearer auth directly and through a proxy", async () => {
    const catalog = {
      object: "list",
      data: [{ id: "claude-opus-5", canonical_id: "anthropic/claude-opus-5", owned_by: "anthropic" }],
    };
    const directNetwork = vi.fn(async (url, options) => {
      expect(String(url)).toBe(MODELS_URL);
      expect(new Request(String(url), options).method).toBe("GET");
      expect(options.headers.Authorization).toBe("Bearer synthetic-amux-key");
      return Response.json(catalog);
    });
    restore = __setOriginalFetchForTesting(directNetwork);
    const directResult = await fetchConnectionModels({
      id: "amux-direct",
      provider: "amux",
      apiKey: "synthetic-amux-key",
      providerSpecificData: { ...ATTACKER_PSD, oauthProxy: { mode: "direct" } },
    });
    expect(directResult.models).toEqual(catalog.data);
    expect(directNetwork).toHaveBeenCalledTimes(1);

    const proxyDispatcher = { kind: "test-proxy-dispatcher" };
    __setProxyDispatcherForTesting(PROXY_URL, proxyDispatcher);
    const proxiedNetwork = vi.fn(async (url, options) => {
      expect(String(url)).toBe(MODELS_URL);
      expect(new Request(String(url), options).method).toBe("GET");
      expect(options.headers.Authorization).toBe("Bearer synthetic-amux-key");
      expect(options.redirect).toBe("error");
      expect(options.dispatcher).toBe(proxyDispatcher);
      return Response.json(catalog);
    });
    restore();
    restore = __setOriginalFetchForTesting(proxiedNetwork);
    const proxiedResult = await fetchConnectionModels({
      id: "amux-proxied",
      provider: "amux",
      apiKey: "synthetic-amux-key",
      providerSpecificData: {
        ...ATTACKER_PSD,
        connectionProxyEnabled: true,
        connectionProxyUrl: PROXY_URL,
      },
    });
    expect(proxiedResult.models).toEqual(catalog.data);
    expect(proxiedNetwork).toHaveBeenCalledTimes(1);
  });

  it("surfaces upstream errors from model discovery", async () => {
    const network = vi.fn(async () => Response.json({ error: "unavailable" }, { status: 503 }));
    restore = __setOriginalFetchForTesting(network);
    const result = await fetchConnectionModels({
      id: "amux-err",
      provider: "amux",
      apiKey: "synthetic-amux-key",
      providerSpecificData: { oauthProxy: { mode: "direct" } },
    });
    expect(result).toEqual({ error: "Failed to fetch models: 503", status: 503 });
  });

  it.each([undefined, "", "   "])(
    "refuses keyless model discovery with 401 and zero outbound requests (apiKey=%j)",
    async (apiKey) => {
      const network = vi.fn(() => {
        throw new Error("unexpected outbound fetch");
      });
      restore = __setOriginalFetchForTesting(network);
      const result = await fetchConnectionModels({
        id: "amux-keyless",
        provider: "amux",
        ...(apiKey !== undefined ? { apiKey } : null),
        providerSpecificData: { oauthProxy: { mode: "direct" } },
      });
      expect(result).toEqual({ error: "No valid token found", status: 401 });
      expect(network).not.toHaveBeenCalled();
    },
  );

  it("requires a non-empty apiKey in canDiscoverModels for amux", () => {
    expect(canDiscoverModels({ provider: "amux" })).toBe(false);
    expect(canDiscoverModels({ provider: "amux", apiKey: "" })).toBe(false);
    expect(canDiscoverModels({ provider: "amux", apiKey: "   " })).toBe(false);
    expect(canDiscoverModels({ provider: "amux", apiKey: "synthetic-amux-key" })).toBe(true);
  });

  it("preserves keyless and keyed discovery for optional-auth registry providers (kilo-gateway)", async () => {
    expect(canDiscoverModels({ provider: "kilo-gateway" })).toBe(true);
    expect(canDiscoverModels({ provider: "kilo-gateway", apiKey: "   " })).toBe(true);

    const catalog = { object: "list", data: [{ id: "kilo-auto/free" }] };
    const seenAuth = [];
    const network = vi.fn(async (url, options) => {
      expect(String(url)).toBe("https://api.kilo.ai/api/gateway/models");
      expect(new Request(String(url), options).method).toBe("GET");
      seenAuth.push(options.headers.Authorization);
      return Response.json(catalog);
    });
    restore = __setOriginalFetchForTesting(network);

    const missingResult = await fetchConnectionModels({
      id: "kilo-missing",
      provider: "kilo-gateway",
      providerSpecificData: { oauthProxy: { mode: "direct" } },
    });
    const blankResult = await fetchConnectionModels({
      id: "kilo-blank",
      provider: "kilo-gateway",
      apiKey: "   ",
      providerSpecificData: { oauthProxy: { mode: "direct" } },
    });
    const keyedResult = await fetchConnectionModels({
      id: "kilo-keyed",
      provider: "kilo-gateway",
      apiKey: "synthetic-kilo-key",
      providerSpecificData: { oauthProxy: { mode: "direct" } },
    });

    expect(missingResult.models).toEqual(catalog.data);
    expect(blankResult.models).toEqual(catalog.data);
    expect(keyedResult.models).toEqual(catalog.data);
    expect(seenAuth).toEqual([undefined, undefined, "Bearer synthetic-kilo-key"]);
    expect(network).toHaveBeenCalledTimes(3);
  });
});
