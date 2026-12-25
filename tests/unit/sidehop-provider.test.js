import { afterEach, describe, expect, it, vi } from "vitest";
import { PROVIDERS, PROVIDER_MEDIA, PROVIDER_MODELS } from "../../open-sse/providers/index.js";
import REGISTRY from "../../open-sse/providers/registry/index.js";
import { getExecutor } from "../../open-sse/executors/index.js";
import { __setOriginalFetchForTesting } from "../../open-sse/utils/proxyFetch.js";
import { probeRegistryProvider } from "../../src/lib/providerProbe.js";
import { ROLE } from "../../open-sse/translator/schema/index.js";

// Every request below is a local mock with a synthetic key.
const CHAT_URL = "https://api.sidehop.com/v1/chat/completions";
const MODELS_URL = "https://api.sidehop.com/v1/models";
const KEY = "synthetic-provider-key";
let restore;
afterEach(() => { restore?.(); restore = undefined; });

describe("Sidehop connection", () => {
  it("registers the chat endpoint, seeded models and live discovery", () => {
    const entry = REGISTRY.find((candidate) => candidate.id === "sidehop");
    expect(entry).toMatchObject({ category: "apikey", authType: "apikey", passthroughModels: true });
    expect(PROVIDERS.sidehop).toMatchObject({
      baseUrl: CHAT_URL,
      format: "openai",
      probeUsesBaseUrl: true,
      quirks: { validationChatFallback: false },
    });
    expect(PROVIDERS.sidehop.validateUrl).toBeUndefined();
    expect(PROVIDER_MODELS.sidehop[0].id).toBe("glm-5.3");
    expect(PROVIDER_MEDIA.sidehop.modelsFetcher.url).toBe(MODELS_URL);
  });

  it("keeps the decisions model out of the discovered chat list", () => {
    const exclude = new RegExp(PROVIDER_MEDIA.sidehop.modelsFetcher.excludeIdPattern, "i");
    expect(exclude.test("jev-1.14")).toBe(true);
    expect(PROVIDER_MODELS.sidehop.some((model) => exclude.test(model.id))).toBe(false);
  });

  it.each([false, true])("dispatches the caller's chat and stream choice (%s)", async (stream) => {
    const body = { model: "glm-5.3", stream, messages: [{ role: ROLE.USER, content: "hello" }] };
    const network = vi.fn(async (url, options) => {
      expect(String(url)).toBe(CHAT_URL);
      expect(options.headers.Authorization).toBe(`Bearer ${KEY}`);
      expect(JSON.parse(options.body)).toMatchObject(body);
      return Response.json({ choices: [] });
    });
    restore = __setOriginalFetchForTesting(network);
    const result = await getExecutor("sidehop").execute({
      model: "glm-5.3",
      body,
      stream,
      credentials: { apiKey: KEY },
      proxyOptions: { disableEnvProxy: true },
    });
    expect(result.response.status).toBe(200);
    expect(network).toHaveBeenCalledTimes(1);
  });

  it.each([200, 401, 403, 404, 503])("validates the key through authenticated chat, not the catalog (%s)", async (status) => {
    const network = vi.fn(async (url, options) => {
      expect(String(url)).toBe(CHAT_URL);
      expect(options).toMatchObject({ method: "POST", redirect: "manual", headers: { Authorization: `Bearer ${KEY}` } });
      expect(JSON.parse(options.body)).toMatchObject({ model: "glm-5.3", max_tokens: 1 });
      return Response.json({}, { status });
    });
    const result = await probeRegistryProvider("sidehop", KEY, network);
    expect(result.valid).toBe(status === 200);
    expect(network).toHaveBeenCalledTimes(1);
  });
});
