import { afterEach, describe, expect, it, vi } from "vitest";
import REGISTRY from "../../open-sse/providers/registry/index.js";
import { PROVIDERS, PROVIDER_MEDIA, PROVIDER_MODELS } from "../../open-sse/providers/index.js";
import { getExecutor, hasSpecializedExecutor } from "../../open-sse/executors/index.js";
import { __setOriginalFetchForTesting } from "../../open-sse/utils/proxyFetch.js";
import { ROLE } from "../../open-sse/translator/schema/index.js";

const providers = [
  ["miapi", "https://api.miapi.uk/v1"],
  ["simplellm", "https://api.simplellm.eu/v1"],
  ["aihubmix", "https://aihubmix.com/v1"],
];
let restore;
afterEach(() => { restore?.(); restore = undefined; });

describe.each(providers)("OmniRoute #22297 %s chat transport", (id, baseUrl) => {
  it("exposes a registered API-key connection with account-specific model discovery", () => {
    const entry = REGISTRY.find(provider => provider.id === id);
    expect(entry).toMatchObject({ category: "apikey", authType: "apikey", passthroughModels: true });
    expect(PROVIDERS[id]).toMatchObject({ baseUrl: `${baseUrl}/chat/completions`, validateUrl: `${baseUrl}/models`, format: "openai" });
    expect(PROVIDER_MEDIA[id].modelsFetcher).toEqual({ url: `${baseUrl}/models`, type: "openai" });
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

it("seeds only the documented MIAPI fallback while other catalogs remain account-discovered", () => {
  expect(PROVIDER_MODELS.miapi).toEqual([expect.objectContaining({ id: "miapi-grounded", name: "MIAPI Grounded" })]);
  expect(PROVIDER_MODELS.simplellm).toEqual([]);
  expect(PROVIDER_MODELS.aihubmix).toEqual([]);
});
