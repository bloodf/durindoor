import { afterEach, describe, expect, it, vi } from "vitest";
import REGISTRY from "../../open-sse/providers/registry/index.js";
import { PROVIDERS, PROVIDER_MEDIA, PROVIDER_MODELS } from "../../open-sse/providers/index.js";
import { getExecutor, hasSpecializedExecutor } from "../../open-sse/executors/index.js";
import { __setOriginalFetchForTesting } from "../../open-sse/utils/proxyFetch.js";
import { buildRegistryProviderProbe, probeRegistryProvider } from "../../src/lib/providerProbe.js";
import { ROLE } from "../../open-sse/translator/schema/index.js";

const providers = [
  ["miapi", "https://api.miapi.uk/v1"],
  ["simplellm", "https://api.simplellm.eu/v1"],
  ["aihubmix", "https://aihubmix.com/v1"],
];
let restore;
afterEach(() => { restore?.(); restore = undefined; });

describe.each(providers)("OmniRoute #22297 %s chat transport", (id, baseUrl) => {
  it("exposes a registered API-key connection with explicit validation and discovery contracts", () => {
    const entry = REGISTRY.find(provider => provider.id === id);
    expect(entry).toMatchObject({ category: "apikey", authType: "apikey", passthroughModels: true });
    expect(PROVIDERS[id]).toMatchObject({ baseUrl: `${baseUrl}/chat/completions`, format: "openai" });
    if (id === "miapi") expect(PROVIDER_MEDIA[id]?.modelsFetcher).toBeUndefined();
    else expect(PROVIDER_MEDIA[id].modelsFetcher).toEqual({ url: `${baseUrl}/models`, type: "openai" });
    expect(hasSpecializedExecutor(id)).toBe(false);
  });
  it.each([false, true])("dispatches chat with the account key and caller model (stream=%s)", async stream => {
    const network = vi.fn(async (url, options) => {
      expect(String(url)).toBe(`${baseUrl}/chat/completions`);
      expect(options.headers.Authorization).toBe("Bearer synthetic-provider-key");
      const request = JSON.parse(options.body);
      expect(request).toMatchObject({ model: "vendor/account-model", stream, messages: [{ role: ROLE.USER, content: "hello" }] });
      return Response.json({ choices: [] });
    });
    restore = __setOriginalFetchForTesting(network);
    const result = await getExecutor(id).execute({ model: "vendor/account-model", body: { model: "vendor/account-model", stream, messages: [{ role: ROLE.USER, content: "hello" }] }, stream, credentials: { apiKey: "synthetic-provider-key" }, proxyOptions: { disableEnvProxy: true } });
    expect(result.response.status).toBe(200);
    expect(network).toHaveBeenCalledTimes(1);
  });
});

it("seeds MIAPI Grounded and the public AIHubMix auto model", () => {
  expect(PROVIDER_MODELS.miapi).toEqual([expect.objectContaining({ id: "miapi-grounded", name: "MIAPI Grounded" })]);
  expect(PROVIDER_MODELS.simplellm).toEqual([]);
  expect(PROVIDER_MODELS.aihubmix).toEqual([expect.objectContaining({ id: "auto" })]);
});


describe.each(providers)("%s key validation", (id, baseUrl) => {
  it.each([200, 401, 403, 302, 503])("uses the authenticated endpoint (HTTP %s)", async status => {
    const url = `${baseUrl}/${id === "simplellm" ? "models" : "chat/completions"}`;
    const probe = buildRegistryProviderProbe(id, "synthetic-invalid-key");
    expect(probe.url).toBe(url);
    if (id !== "simplellm") {
      expect(probe.options.method).toBe("POST");
      expect(JSON.parse(probe.options.body)).toMatchObject({ model: id === "miapi" ? "miapi-grounded" : "auto", max_tokens: 1 });
    }
    const network = vi.fn(async requested => {
      // A public catalog must never validate an AIHubMix key.
      if (id === "aihubmix" && String(requested).endsWith("/models")) return Response.json({ data: [] });
      const expected = id === "simplellm" && network.mock.calls.length === 2
        ? `${baseUrl}/chat/completions` : url;
      expect(String(requested)).toBe(expected);
      return Response.json({}, { status });
    });
    const result = await probeRegistryProvider(id, "synthetic-invalid-key", network);
    expect(result.valid).toBe(status === 200);
    const fallsBack = id === "simplellm" && [302, 503].includes(status);
    expect(network).toHaveBeenCalledTimes(fallsBack ? 2 : 1);
    expect(network.mock.calls[0][1]).toMatchObject({ headers: { Authorization: "Bearer synthetic-invalid-key" }, redirect: "manual" });
  });
});
