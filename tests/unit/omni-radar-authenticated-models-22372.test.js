import { afterEach, describe, expect, it, vi } from "vitest";
import { PROVIDERS, PROVIDER_MEDIA, PROVIDER_MODELS } from "../../open-sse/providers/index.js";
import REGISTRY from "../../open-sse/providers/registry/index.js";
import { getExecutor } from "../../open-sse/executors/index.js";
import { __setOriginalFetchForTesting } from "../../open-sse/utils/proxyFetch.js";
import { probeRegistryProvider } from "../../src/lib/providerProbe.js";
import { ROLE } from "../../open-sse/translator/schema/index.js";
const providers = [["apimart", "https://api.apimart.ai/v1"], ["crazyrouter", "https://api.crazyrouter.com/v1"], ["siliconflow-cn", "https://api.siliconflow.cn/v1"]];
let restore;
afterEach(() => { restore?.(); restore = undefined; });
describe.each(providers)("%s authenticated connection", (provider, base) => {
it("registers documented chat and authenticated model discovery endpoints", () => {
  expect(PROVIDERS[provider]).toMatchObject({ baseUrl: `${base}/chat/completions`, validateUrl: `${base}/models`, format: "openai", quirks: { validationChatFallback: false } });
  expect(PROVIDER_MODELS[provider]).toEqual([]);
expect(REGISTRY.find(entry => entry.id === provider).passthroughModels).toBe(true);
expect(PROVIDER_MEDIA[provider].modelsFetcher).toEqual({ url: `${base}/models`, type: "openai" });
});
it.each([false, true])("dispatches the caller's chat and stream choice (%s)", async stream => {
  const network = vi.fn(async (url, options) => {
    expect(String(url)).toBe(`${base}/chat/completions`);
    expect(options.headers.Authorization).toBe("Bearer synthetic-provider-key");
    expect(options.redirect).toBe("error");
    expect(JSON.parse(options.body)).toMatchObject({ model: "account-model", stream, messages: [{ role: ROLE.USER, content: "hello" }] });
    return Response.json({ choices: [] });
  });
  restore = __setOriginalFetchForTesting(network);
  const result = await getExecutor(provider).execute({ model: "account-model", body: { model: "account-model", stream, messages: [{ role: ROLE.USER, content: "hello" }] }, stream, credentials: { apiKey: "synthetic-provider-key" }, proxyOptions: { disableEnvProxy: true } });
  expect(result.response.status).toBe(200);
  expect(network).toHaveBeenCalledTimes(1);
});
it.each([200, 401, 403, 302, 404, 503])("validates through authenticated models without inference fallback (%s)", async status => {
  const network = vi.fn(async (url, options) => {
    expect(String(url)).toBe(`${base}/models`);
    expect(new Request(String(url), options).method).toBe("GET");
    expect(options.body).toBeUndefined();
    expect(options).toMatchObject({ redirect: "manual", headers: { Authorization: "Bearer synthetic-provider-key" } });
    return Response.json({}, { status });
  });
  const result = await probeRegistryProvider(provider, "synthetic-provider-key", network);
  expect(result.valid).toBe(status === 200);
  expect(network).toHaveBeenCalledTimes(1);
});

});
